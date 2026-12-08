package manager

import (
	"context"
	"log/slog"
	"sync"
	"time"
)

// Poller periodically re-reads the state of every device.Pollable device and
// publishes a StateChanged event when it detects a change. This catches
// out-of-band changes (e.g. a physical switch) the app didn't initiate. Devices
// that don't implement device.Pollable are skipped.
//
// It is wired generically over whatever devices the registry holds, so it needs
// no per-brand knowledge.
type Poller struct {
	mgr      *Manager
	interval time.Duration
	log      *slog.Logger

	activity  chan struct{}
	refresh   chan chan struct{}
	ready     chan struct{}
	readyOnce sync.Once
}

const (
	activeWindow       = 2 * time.Minute
	idleFive           = 15 * time.Minute
	idleTen            = time.Hour
	idleThirty         = 6 * time.Hour
	idleHour           = 24 * time.Hour
	refreshReuseWindow = 5 * time.Second
)

// NewPoller creates a Poller. A non-positive interval disables scheduled
// polling; Refresh still performs a user-requested one-shot poll.
func NewPoller(mgr *Manager, interval time.Duration, log *slog.Logger) *Poller {
	return &Poller{
		mgr:      mgr,
		interval: interval,
		log:      log,
		activity: make(chan struct{}, 1),
		refresh:  make(chan chan struct{}, 1),
		ready:    make(chan struct{}),
	}
}

// Ready closes after the initial hardware baseline has completed, or
// immediately when scheduled polling is disabled. State-triggered automation
// uses it to avoid treating startup discovery as a real transition.
func (p *Poller) Ready() <-chan struct{} { return p.ready }

// Run polls until ctx is cancelled. The configured interval is the active
// cadence. With no app activity or physical state changes, it progressively
// backs off to 5m, 10m, 30m, 1h, then 6h. Activity and manual refreshes reset it
// to the active cadence.
func (p *Poller) Run(ctx context.Context) {
	lastActivity := time.Now()
	var timer *time.Timer
	var timerC <-chan time.Time
	var nextPoll time.Time
	var lastPollAt time.Time

	if p.interval > 0 {
		changed := p.pollOnce() // prime state before the first client connects
		lastPollAt = time.Now()
		if changed {
			lastActivity = lastPollAt
		}
		timer = time.NewTimer(p.interval)
		timerC = timer.C
		nextPoll = time.Now().Add(p.interval)
		defer timer.Stop()
	} else {
		// Keep the coordinator alive: scheduled polling is disabled, but an end
		// user must still be able to request a one-shot hardware refresh.
		p.log.Info("scheduled state polling disabled (SETU_POLL_INTERVAL <= 0)")
	}
	p.readyOnce.Do(func() { close(p.ready) })

	for {
		select {
		case <-ctx.Done():
			return
		case <-p.activity:
			now := time.Now()
			lastActivity = now
			// Wake an idle/backed-off timer, but never postpone a sooner active
			// poll. Continuous interaction must not starve polling indefinitely.
			if timer != nil && nextPoll.After(now.Add(p.interval)) {
				resetTimer(timer, p.interval)
				nextPoll = now.Add(p.interval)
			}
		case reply := <-p.refresh:
			now := time.Now()
			if lastPollAt.IsZero() || now.Sub(lastPollAt) > refreshReuseWindow {
				p.pollOnce()
				now = time.Now()
				lastPollAt = now
			}
			lastActivity = now
			if reply != nil {
				reply <- struct{}{}
			}
			if timer != nil {
				resetTimer(timer, p.interval)
				nextPoll = now.Add(p.interval)
			}
		case <-timerC:
			changed := p.pollOnce()
			now := time.Now()
			lastPollAt = now
			if changed {
				// A physical/out-of-band change is useful activity too: stay fresh
				// briefly in case more changes follow.
				lastActivity = now
			}
			next := adaptiveInterval(p.interval, now.Sub(lastActivity))
			resetTimer(timer, next)
			nextPoll = now.Add(next)
		}
	}
}

// Activity records real app use without touching any device. Calls are
// coalesced, so pointer/key bursts never build an unbounded queue.
func (p *Poller) Activity() {
	select {
	case p.activity <- struct{}{}:
	default:
	}
}

// RefreshSoon asks for the same poll as Refresh without waiting. A poll
// already queued satisfies the request, so a burst uses at most one slot.
func (p *Poller) RefreshSoon() {
	select {
	case p.refresh <- nil:
	default:
	}
}

// Refresh runs one hardware poll and returns once it has finished. Requests
// arriving during or just after a cycle reuse that recent result, preventing a
// startup or multi-client burst from polling every device again. It works even
// when scheduled polling is disabled. Every read state is already in the
// manager's read model by then, so the caller reads it from there — a snapshot
// taken afterwards is never older than this poll.
func (p *Poller) Refresh(ctx context.Context) error {
	reply := make(chan struct{}, 1)
	select {
	case p.refresh <- reply:
	case <-ctx.Done():
		return ctx.Err()
	}
	select {
	case <-reply:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func resetTimer(timer *time.Timer, interval time.Duration) {
	if !timer.Stop() {
		select {
		case <-timer.C:
		default:
		}
	}
	timer.Reset(interval)
}

// adaptiveInterval returns the next delay for the time since meaningful app or
// device activity. The configured interval remains a floor, so a deliberately
// slower installation is never sped up by the adaptive schedule.
func adaptiveInterval(base, idle time.Duration) time.Duration {
	var next time.Duration
	switch {
	case idle < activeWindow:
		next = base
	case idle < idleFive:
		next = 5 * time.Minute
	case idle < idleTen:
		next = 10 * time.Minute
	case idle < idleThirty:
		next = 30 * time.Minute
	case idle < idleHour:
		next = time.Hour
	default:
		next = 6 * time.Hour
	}
	if next < base {
		return base
	}
	return next
}

// pollOnce polls every Pollable device once, publishes any changes, and reports
// whether any device changed.
//
// Devices are polled concurrently, NOT in sequence: a Poll on an unreachable
// device runs to its full network timeout (an off TV is ~4s of REST connect
// timeout per cycle; an unplugged WiZ bulb ~3.5s of discovery + rpc), and done
// serially one slow device would delay every other device's state freshness to
// its own worst case. One goroutine per device per cycle is bounded and cheap.
// The coordinator and final Wait keep cycles from overlapping, so a device is
// never polled twice at once; the next delay starts after the cycle completes.
func (p *Poller) pollOnce() bool {
	var wg sync.WaitGroup
	var resultMu sync.Mutex
	changedAny := false
	for _, d := range p.mgr.Devices() {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, pollable, changed, err := p.mgr.Poll(d.ID())
			if !pollable {
				return
			}
			if err != nil {
				p.log.Debug("poll failed", "device", d.ID(), "err", err)
				return
			}
			resultMu.Lock()
			if changed {
				changedAny = true
			}
			resultMu.Unlock()
		}()
	}
	wg.Wait()
	return changedAny
}
