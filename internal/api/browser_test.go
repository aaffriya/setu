package api

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http/httptest"
	"os"
	"os/signal"
	"path/filepath"
	"sync"
	"syscall"
	"testing"

	"setu/internal/automation"
	"setu/internal/config"
	"setu/internal/device"
	"setu/internal/events"
	"setu/internal/inventory"
	"setu/internal/manager"
	"setu/internal/store"
	"setu/internal/users"
	"setu/web"
)

// This peer is compiled only by `go test -c`. The browser reaches the real API,
// inventory, users, command dispatcher, event bus and embedded production UI.
// No simulator, flag or test-only route enters the shipping application.
type browserLamp struct {
	spec  config.DeviceSpec
	bus   *events.Bus
	mu    sync.Mutex
	state device.State
}

func (d *browserLamp) ID() string     { return d.spec.ID }
func (d *browserLamp) Name() string   { return d.spec.Name }
func (d *browserLamp) Brand() string  { return d.spec.Brand }
func (d *browserLamp) Driver() string { return d.spec.Driver }
func (d *browserLamp) Model() string  { return d.spec.Model }
func (d *browserLamp) MAC() string    { return d.spec.MAC }
func (d *browserLamp) Capabilities() []string {
	return []string{device.CapSwitch, device.CapBrightness, device.CapColorTemp, device.CapScene}
}
func (d *browserLamp) State() device.State         { d.mu.Lock(); defer d.mu.Unlock(); return d.state }
func (d *browserLamp) Poll() (device.State, error) { return d.State(), nil }
func (d *browserLamp) ReportsReachability() bool   { return true }
func (d *browserLamp) change(change func(*device.State)) error {
	d.mu.Lock()
	change(&d.state)
	s := d.state
	d.mu.Unlock()
	d.bus.Publish(events.Event{Type: events.StateChanged, DeviceID: d.ID(), State: s})
	return nil
}
func (d *browserLamp) On() error  { return d.change(func(s *device.State) { s.On = true }) }
func (d *browserLamp) Off() error { return d.change(func(s *device.State) { s.On = false }) }
func (d *browserLamp) SetBrightness(n int) error {
	return d.change(func(s *device.State) { s.Brightness = n; s.On = n > 0; s.Scene = 0 })
}
func (d *browserLamp) ColorTempRange() (int, int) { return 2700, 6500 }
func (d *browserLamp) SetColorTemp(n int) error {
	return d.change(func(s *device.State) { s.ColorTemp = n; s.Scene = 0; s.On = true })
}
func (d *browserLamp) Scenes() []device.Scene {
	return []device.Scene{{ID: 11, Name: "Warm White", BrightnessLocked: true}}
}
func (d *browserLamp) SetScene(n int) error {
	return d.change(func(s *device.State) { s.Scene = n; s.ColorTemp = 0; s.On = true })
}
func (d *browserLamp) SetSceneSpeed(n int) error {
	return d.change(func(s *device.State) { s.SceneSpeed = n })
}

func TestBrowserHarness(t *testing.T) {
	if os.Getenv("SETU_TEST_BROWSER") != "1" {
		t.Skip("helper process for bun run test:e2e")
	}
	dir := os.Getenv("SETU_TEST_STATE_DIR")
	if dir == "" {
		t.Fatal("isolated state directory required")
	}
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	bus := events.NewBus()
	mgr := manager.New(bus, nil)
	defer mgr.Close()
	file := store.New(filepath.Join(dir, "setu.json"))
	registry, err := users.New(file)
	if err != nil {
		t.Fatal(err)
	}
	factory := config.NewFactory()
	factory.Register("Light", "Fixture", "white", "Test White Lamp", func(spec config.DeviceSpec, deps config.Deps) (device.Device, error) {
		return &browserLamp{spec: spec, bus: deps.Bus, state: device.State{Online: true, Brightness: 30, ColorTemp: 2700}}, nil
	})
	inv, err := inventory.New(file, factory, config.Deps{Bus: bus}, mgr, registry, log)
	if err != nil {
		t.Fatal(err)
	}
	engine, err := automation.New(mgr, bus, automation.NewStore(file), nil, log)
	if err != nil {
		t.Fatal(err)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	ready := make(chan struct{})
	close(ready)
	done := make(chan struct{})
	go func() { defer close(done); engine.Run(ctx, ready) }()
	server := httptest.NewServer(New(Options{Manager: mgr, Bus: bus, Inventory: inv, Users: registry, Automation: engine, Token: "browser-test-admin", Dist: web.Dist(), Logger: log}).Handler())
	fmt.Println("SETU_TEST_ORIGIN=" + server.URL)
	<-ctx.Done()
	server.Close()
	<-done
}
