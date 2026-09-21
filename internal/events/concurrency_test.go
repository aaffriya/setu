package events

import (
	"sync"
	"testing"
)

func TestSubscriberChurnAndConcurrentPublishLeaveNoSubscriptions(t *testing.T) {
	b := NewBus()
	start := make(chan struct{})
	var wg sync.WaitGroup
	for worker := 0; worker < 8; worker++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			for n := 0; n < 100; n++ {
				_, _, unsub := b.SubscribeRecoverable()
				b.Publish(Event{Type: StateChanged, DeviceID: "lamp"})
				unsub()
				unsub()
			}
		}()
	}
	close(start)
	wg.Wait()
	b.mu.RLock()
	defer b.mu.RUnlock()
	if len(b.subs) != 0 {
		t.Fatalf("leaked %d subscribers", len(b.subs))
	}
}

func TestSlowSubscriberCannotBlockAnActiveSubscriber(t *testing.T) {
	b := NewBus()
	slow, resync, stopSlow := b.SubscribeRecoverable()
	defer stopSlow()
	fast, stopFast := b.Subscribe()
	defer stopFast()
	for n := 0; n < 100; n++ {
		b.Publish(Event{Type: StateChanged, DeviceID: "lamp"})
		select {
		case <-fast:
		default:
			t.Fatal("active subscriber lost event")
		}
	}
	if len(slow) != 16 || len(resync) != 1 {
		t.Fatalf("unbounded backlog: state=%d recovery=%d", len(slow), len(resync))
	}
}
