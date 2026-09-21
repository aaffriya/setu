package api

import (
	"io"
	"log/slog"
	"testing"
	"time"

	"setu/internal/device"
	"setu/internal/events"
	"setu/internal/manager"
)

func TestCommandAndSingleRefreshShareTheSameBucket(t *testing.T) {
	bus := events.NewBus()
	d := &refreshDevice{}
	mgr := manager.New(bus, []device.Device{d})
	defer mgr.Close()
	s := New(Options{Manager: mgr, Bus: bus, Token: "admin-token", Logger: slog.New(slog.NewTextHandler(io.Discard, nil))})
	now := time.Unix(100, 0)
	s.commands.now = func() time.Time { return now }
	handler := s.Handler()
	for n := 0; n < 20; n++ {
		path, body := "/api/devices/refreshable/command", `{"action":"off"}`
		if n%2 == 1 {
			path = "/api/devices/refreshable/refresh"
			body = ""
		}
		if w := as(t, handler, "admin-token", "POST", path, body); w.Code != 200 {
			t.Fatalf("request %d: %d %s", n, w.Code, w.Body)
		}
	}
	for _, path := range []string{"/api/devices/refreshable/command", "/api/devices/refreshable/refresh"} {
		if w := as(t, handler, "admin-token", "POST", path, `{"action":"on"}`); w.Code != 429 {
			t.Fatalf("exhausted bucket: %d %s", w.Code, w.Body)
		}
	}
	if d.on.Load() || d.polls.Load() != 10 {
		t.Fatalf("rate limited request reached hardware: on=%v polls=%d", d.on.Load(), d.polls.Load())
	}
	now = now.Add(199 * time.Millisecond)
	if w := as(t, handler, "admin-token", "POST", "/api/devices/refreshable/refresh", ""); w.Code != 429 {
		t.Fatalf("refilled early: %d", w.Code)
	}
	now = now.Add(time.Millisecond)
	if w := as(t, handler, "admin-token", "POST", "/api/devices/refreshable/command", `{"action":"on"}`); w.Code != 200 {
		t.Fatalf("no refill at boundary: %d", w.Code)
	}
	if !d.on.Load() {
		t.Fatal("refilled command never executed")
	}
}
