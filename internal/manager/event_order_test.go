package manager

import (
	"testing"

	"setu/internal/control"
	"setu/internal/device"
	"setu/internal/events"
)

// Deliver the real poll event only after the command commits its read model.
// This is the scheduler interleaving behind an intermittent hardware-refresh
// regression; channel handoff makes it fail deterministically without sleeps.
func TestQueuedPollEventCannotRewindCompletedCommand(t *testing.T) {
	bus := events.NewBus()
	release := make(chan struct{})
	close(release)
	d := &stalePollDevice{state: device.State{Online: true}, pollStarted: make(chan struct{}), releasePoll: release}
	m := New(bus, []device.Device{d})
	defer m.Close()
	m.unsubscribe() // replace the automatic consumer with explicitly delayed delivery
	stream, unsubscribe := bus.Subscribe()
	m.mu.Lock()
	m.latest[d.ID()] = device.State{Online: true, On: true}
	m.mu.Unlock()
	if _, _, changed, err := m.Poll(d.ID()); err != nil || !changed {
		t.Fatalf("poll changed=%v err=%v", changed, err)
	}
	if view, found, err := m.Command(d.ID(), control.Request{Action: "on"}); err != nil || !found || !view.State.On {
		t.Fatalf("command view=%+v err=%v", view, err)
	}
	unsubscribe() // closes the stream after its already-buffered event
	m.consume(stream, nil)
	if !m.Snapshot()[0].State.On {
		t.Fatal("queued poll event rewound a completed command")
	}
}

func TestLabelUpdatePreservesLiveInstanceAndCachedState(t *testing.T) {
	bus := events.NewBus()
	d := &lifecycleDevice{id: "lamp"}
	m := New(bus, []device.Device{d})
	defer m.Close()
	m.mu.Lock()
	m.latest[d.ID()] = device.State{Online: true, On: true, Brightness: 77}
	m.mu.Unlock()
	if ok := m.UpdateLabels(d.ID(), "Renamed", "Model"); !ok {
		t.Fatal("rename failed")
	}
	live, ok := m.Device(d.ID())
	if !ok || live != d {
		t.Fatal("rename rebuilt the live instance")
	}
	view, ok := m.View(d.ID())
	if !ok || view.Name != "Renamed" || view.Model != "Model" || view.State.Brightness != 77 || !view.State.On {
		t.Fatalf("rename lost state/labels: %+v", view)
	}
	if d.closed {
		t.Fatal("rename closed its connection")
	}
}
