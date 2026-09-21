package wiz

import (
	"encoding/json"
	"errors"
	"net"
	"reflect"
	"sync/atomic"
	"testing"
	"time"

	"setu/internal/device"
	"setu/internal/events"
)

type wireRequest struct {
	Method string         `json:"method"`
	Params map[string]any `json:"params"`
}

func wireBulb(t *testing.T, reply string) (*ColorBulb, <-chan wireRequest) {
	t.Helper()
	conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	requests := make(chan wireRequest, 10)
	done := make(chan struct{})
	go func() {
		defer close(done)
		for {
			buf := make([]byte, 4096)
			n, addr, err := conn.ReadFromUDP(buf)
			if err != nil {
				return
			}
			var req wireRequest
			if err := json.Unmarshal(buf[:n], &req); err != nil {
				t.Error(err)
				return
			}
			requests <- req
			if reply != "" {
				if _, err := conn.WriteToUDP([]byte(reply), addr); err != nil {
					t.Error(err)
					return
				}
			}
		}
	}()
	t.Cleanup(func() { _ = conn.Close(); <-done })
	b := &ColorBulb{base: base{id: "fixture", mac: "02:00:00:00:00:01", ip: net.IPv4(127, 0, 0, 1), port: conn.LocalAddr().(*net.UDPAddr).Port, timeout: 100 * time.Millisecond, bus: events.NewBus(), state: device.State{Online: true, Scene: 1, SceneSpeed: 60, ColorTemp: 4000}}}
	return b, requests
}

func TestCommandsUseUDPAndApplyExclusiveLightModes(t *testing.T) {
	for _, tc := range []struct {
		name   string
		call   func(*ColorBulb) error
		params map[string]any
		check  func(device.State) bool
	}{
		{"on", (*ColorBulb).On, map[string]any{"state": true}, func(s device.State) bool { return s.On }},
		{"off", (*ColorBulb).Off, map[string]any{"state": false}, func(s device.State) bool { return !s.On }},
		{"brightness floor", func(b *ColorBulb) error { return b.SetBrightness(1) }, map[string]any{"state": true, "dimming": float64(10)}, func(s device.State) bool { return s.On && s.Brightness == 10 && s.Scene == 0 && s.SceneSpeed == 0 }},
		{"RGB", func(b *ColorBulb) error { return b.SetColor(device.Color{R: 12, G: 34, B: 56}) }, map[string]any{"state": true, "r": float64(12), "g": float64(34), "b": float64(56)}, func(s device.State) bool {
			return s.Color == (device.Color{R: 12, G: 34, B: 56}) && s.ColorTemp == 0 && s.Scene == 0 && s.SceneSpeed == 0
		}},
		{"white", func(b *ColorBulb) error { return b.SetColorTemp(2700) }, map[string]any{"state": true, "temp": float64(2700)}, func(s device.State) bool { return s.ColorTemp == 2700 && s.Scene == 0 && s.SceneSpeed == 0 }},
		{"static white scene", func(b *ColorBulb) error { return b.SetScene(11) }, map[string]any{"state": true, "sceneId": float64(11)}, func(s device.State) bool { return s.Scene == 11 && s.ColorTemp == 0 && s.SceneSpeed == 0 }},
		{"dynamic speed", func(b *ColorBulb) error { return b.SetSceneSpeed(200) }, map[string]any{"speed": float64(200)}, func(s device.State) bool { return s.SceneSpeed == 200 }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			b, requests := wireBulb(t, `{"method":"setPilot","result":{"success":true}}`)
			stream, unsub := b.bus.Subscribe()
			defer unsub()
			if err := tc.call(b); err != nil {
				t.Fatal(err)
			}
			req := <-requests
			if req.Method != "setPilot" || !reflect.DeepEqual(req.Params, tc.params) {
				t.Fatalf("wire=%+v want=%v", req, tc.params)
			}
			if !tc.check(b.State()) || !b.State().Online {
				t.Fatalf("state=%+v", b.State())
			}
			select {
			case ev := <-stream:
				if ev.State != b.State() || ev.DeviceID != "fixture" {
					t.Fatalf("event=%+v", ev)
				}
			default:
				t.Fatal("command published no state")
			}
		})
	}
}

func TestUDPFailuresDoNotConfirmCommandAndInvalidateTransport(t *testing.T) {
	for _, tc := range []struct {
		name, reply string
		invalidate  bool
	}{
		{"timeout", "", true}, {"malformed", "{", true}, {"error", `{"error":{"code":1,"message":"refused"}}`, true},
		{"negative acknowledgement", `{"method":"setPilot","result":{"success":false}}`, false},
		{"empty reply", `{}`, true}, {"wrong method", `{"method":"getPilot","result":{"success":true}}`, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			b, _ := wireBulb(t, tc.reply)
			if err := b.On(); err == nil {
				t.Fatal("invalid reply confirmed power-on")
			}
			if b.State().On {
				t.Fatal("failed command invented power state")
			}
			if tc.invalidate && b.ip != nil {
				t.Fatal("failed transport kept stale address")
			}
		})
	}
}

func TestPollUsesGetPilotWithoutPublishingADuplicateEvent(t *testing.T) {
	b, requests := wireBulb(t, `{"method":"getPilot","result":{"state":true,"dimming":45,"sceneId":11,"temp":2700}}`)
	stream, unsub := b.bus.Subscribe()
	defer unsub()
	state, err := b.Poll()
	if err != nil {
		t.Fatal(err)
	}
	if req := <-requests; req.Method != "getPilot" || len(req.Params) != 0 {
		t.Fatalf("poll request=%+v", req)
	}
	if !state.Online || !state.On || state.Brightness != 45 || state.Scene != 11 || state.ColorTemp != 0 {
		t.Fatalf("polled mode=%+v", state)
	}
	select {
	case ev := <-stream:
		t.Fatalf("poll must leave publication to manager: %+v", ev)
	default:
	}
}

func TestPollTimeoutReturnsMeaningfulOfflineState(t *testing.T) {
	b, _ := wireBulb(t, "")
	state, err := b.Poll()
	if !errors.Is(err, device.ErrPollNoResponse) || state.Online || b.ip != nil {
		t.Fatalf("timeout state=%+v err=%v", state, err)
	}
}

type countedResolver struct{ calls atomic.Int32 }

func (r *countedResolver) Lookup(string) (net.IP, error) {
	r.calls.Add(1)
	return net.IPv4(127, 0, 0, 1), nil
}
func TestNextCommandResolvesAgainAfterMalformedReply(t *testing.T) {
	b, _ := wireBulb(t, "{")
	r := &countedResolver{}
	b.arp = r
	for range 2 {
		if err := b.On(); err == nil {
			t.Fatal("bad reply accepted")
		}
	}
	if r.calls.Load() != 1 {
		t.Fatalf("cached first request, fresh second resolution: calls=%d", r.calls.Load())
	}
}

func TestSceneCatalogMetadataAndUnsupportedWhiteSceneDoNoIO(t *testing.T) {
	b := &TunableWhiteBulb{}
	if err := b.SetScene(1); err == nil {
		t.Fatal("white-only bulb accepted RGB scene")
	}
	if err := b.SetSceneSpeed(100); err != nil {
		t.Fatal(err)
	}
	wantNames := []string{"Wake up", "Bedtime", "Warm White", "Daylight", "Cool white", "Night light", "Focus", "Relax"}
	for i, scene := range b.Scenes() {
		if scene.ID != 9+i || scene.Name != wantNames[i] || scene.Dynamic || !scene.BrightnessLocked {
			t.Fatalf("white catalog %d=%+v", i, scene)
		}
	}
	if len(b.Scenes()) != 8 || len((&ColorBulb{}).Scenes()) != 32 {
		t.Fatal("scene catalog missing entries")
	}
}

func FuzzPilotReply(f *testing.F) {
	f.Add(`{"method":"getPilot","result":{"state":true,"r":-1,"g":500,"b":20,"sceneId":11,"temp":2700}}`)
	f.Add(`{"result":null}`)
	f.Fuzz(func(t *testing.T, raw string) {
		if len(raw) > 2048 {
			t.Skip()
		}
		var reply pilotResponse
		if json.Unmarshal([]byte(raw), &reply) != nil {
			return
		}
		s := device.State{}
		applyPilotResult(&s, reply.Result)
		if s.Scene != 0 && s.ColorTemp != 0 {
			t.Fatal("two active color modes")
		}
	})
}
