package samsung

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
	"setu/internal/device"
	"setu/internal/events"
)

type loopbackTransport struct {
	origin    *url.URL
	transport http.RoundTripper
}

func (tr loopbackTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	copy := req.Clone(req.Context())
	u := *req.URL
	u.Scheme = tr.origin.Scheme
	u.Host = tr.origin.Host
	copy.URL = &u
	return tr.transport.RoundTrip(copy)
}

// The driver's own HTTP/WS client speaks to a real TLS peer on an ephemeral
// loopback port. No production URL, resolver or protocol method is mocked.
func protocolTV(t *testing.T, handler http.HandlerFunc) *TV {
	t.Helper()
	server := httptest.NewTLSServer(handler)
	t.Cleanup(server.Close)
	origin, err := url.Parse(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	client := server.Client()
	client.Transport = loopbackTransport{origin, client.Transport}
	tv := &TV{base: base{id: "fixture", mac: "02:00:00:00:00:01", ip: net.ParseIP("127.0.0.1"), http: client, timeout: time.Second, tokenPath: filepath.Join(t.TempDir(), "token"), bus: events.NewBus()}}
	t.Cleanup(func() { _ = tv.Close(); client.CloseIdleConnections() })
	return tv
}

func TestUPnPVolumeAndMuteUseSOAPAndPublishAcknowledgedState(t *testing.T) {
	var actions []string
	tv := protocolTV(t, func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
			return
		}
		action := r.Header.Get("SOAPACTION")
		if r.Method != "POST" || r.URL.Path != "/upnp/control/RenderingControl1" || !strings.Contains(string(body), "<InstanceID>0</InstanceID><Channel>Master</Channel>") {
			t.Errorf("bad SOAP request: %s %s %s", r.Method, r.URL.Path, body)
		}
		if !strings.Contains(r.Header.Get("Content-Type"), "text/xml") {
			t.Error("missing SOAP content type")
		}
		actions = append(actions, action)
		switch {
		case strings.Contains(action, "#SetVolume"):
			if !strings.Contains(string(body), "<DesiredVolume>42</DesiredVolume>") {
				t.Errorf("wrong volume: %s", body)
			}
			fmt.Fprint(w, `<SetVolumeResponse/>`)
		case strings.Contains(action, "#GetMute"):
			fmt.Fprint(w, `<CurrentMute>1</CurrentMute>`)
		case strings.Contains(action, "#SetMute"):
			if !strings.Contains(string(body), "<DesiredMute>0</DesiredMute>") {
				t.Errorf("wrong mute: %s", body)
			}
			fmt.Fprint(w, `<SetMuteResponse/>`)
		default:
			t.Errorf("unexpected action %s", action)
		}
	})
	stream, unsub := tv.bus.Subscribe()
	defer unsub()
	if err := tv.SetVolume(42); err != nil {
		t.Fatal(err)
	}
	if ev := <-stream; ev.State.Volume != 42 || !ev.State.On || !ev.State.Online {
		t.Fatalf("volume event=%+v", ev)
	}
	if err := tv.ToggleMute(); err != nil {
		t.Fatal(err)
	}
	if ev := <-stream; ev.State.Muted || ev.State.Volume != 42 {
		t.Fatalf("mute event=%+v", ev)
	}
	want := []string{`"urn:schemas-upnp-org:service:RenderingControl:1#SetVolume"`, `"urn:schemas-upnp-org:service:RenderingControl:1#GetMute"`, `"urn:schemas-upnp-org:service:RenderingControl:1#SetMute"`}
	if !reflect.DeepEqual(actions, want) {
		t.Fatalf("SOAP action order=%v", actions)
	}
}

func TestUPnPFailureDoesNotInventSuccessfulState(t *testing.T) {
	for _, tc := range []struct {
		name, body string
		status     int
	}{{"HTTP error", "failure", 500}, {"malformed volume", "<broken>", 200}} {
		t.Run(tc.name, func(t *testing.T) {
			tv := protocolTV(t, func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(tc.status); fmt.Fprint(w, tc.body) })
			tv.state = device.State{Online: true, Volume: 17}
			if tc.status == 500 {
				if err := tv.SetVolume(60); err == nil {
					t.Fatal("HTTP error accepted")
				}
			} else {
				if _, err := tv.upnpVolume(context.Background()); err == nil {
					t.Fatal("malformed volume accepted")
				}
			}
			if tv.State().Volume != 17 {
				t.Fatal("failed request changed volume")
			}
		})
	}
}

func TestOffInNetworkStandbyNeverSendsPowerToggle(t *testing.T) {
	var requests atomic.Int32
	tv := protocolTV(t, func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		if r.Method != "GET" || r.URL.Path != "/api/v2/" {
			t.Errorf("unexpected power request: %s %s", r.Method, r.URL.Path)
		}
		fmt.Fprint(w, `{"device":{"PowerState":"standby"}}`)
	})
	tv.state = device.State{Online: true, On: true, TextActive: true, TextValue: "old"}
	if err := tv.Off(); err != nil {
		t.Fatal(err)
	}
	if requests.Load() != 1 || tv.State().On {
		t.Fatalf("standby off requests=%d state=%+v", requests.Load(), tv.State())
	}
}

func TestRemoteTLSFramesPairReuseHoldReleaseAndUnicodeText(t *testing.T) {
	frames := make(chan map[string]any, 20)
	connections := atomic.Int32{}
	tv := protocolTV(t, func(w http.ResponseWriter, r *http.Request) {
		connections.Add(1)
		if r.URL.Path != "/api/v2/channels/samsung.remote.control" {
			t.Errorf("remote path=%s", r.URL.Path)
		}
		if decoded, err := base64.StdEncoding.DecodeString(r.URL.Query().Get("name")); err != nil || string(decoded) != "Setu" {
			t.Errorf("client name=%s err=%v", decoded, err)
		}
		c, err := websocket.Accept(w, r, nil)
		if err != nil {
			t.Error(err)
			return
		}
		defer c.CloseNow()
		ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
		defer cancel()
		if err := c.Write(ctx, websocket.MessageText, []byte(`{"event":"ms.channel.connect","data":{"token":"synthetic-pairing"}}`)); err != nil {
			t.Error(err)
			return
		}
		for {
			_, body, err := c.Read(ctx)
			if err != nil {
				return
			}
			var frame map[string]any
			if err := json.Unmarshal(body, &frame); err != nil {
				t.Error(err)
				return
			}
			frames <- frame
		}
	})
	for _, send := range []func() error{
		func() error { return tv.SendKey("KEY_HOME") }, func() error { return tv.PressKey("KEY_RIGHT") },
		func() error { return tv.PressKey("KEY_LEFT") }, func() error { return tv.ReleaseKey("KEY_LEFT") },
		func() error { return tv.SendText("नमस्ते 📺") }, func() error { return tv.PressKey("KEY_UP") }, tv.Close,
	} {
		if err := send(); err != nil {
			t.Fatal(err)
		}
	}
	for i, want := range []map[string]any{
		{"Cmd": "Click", "DataOfCmd": "KEY_HOME", "Option": "false", "TypeOfRemote": "SendRemoteKey"},
		{"Cmd": "Press", "DataOfCmd": "KEY_RIGHT", "Option": "false", "TypeOfRemote": "SendRemoteKey"},
		{"Cmd": "Release", "DataOfCmd": "KEY_RIGHT", "Option": "false", "TypeOfRemote": "SendRemoteKey"},
		{"Cmd": "Press", "DataOfCmd": "KEY_LEFT", "Option": "false", "TypeOfRemote": "SendRemoteKey"},
		{"Cmd": "Release", "DataOfCmd": "KEY_LEFT", "Option": "false", "TypeOfRemote": "SendRemoteKey"},
		{"Cmd": base64.StdEncoding.EncodeToString([]byte("नमस्ते 📺")), "DataOfCmd": "base64", "TypeOfRemote": "SendInputString"},
		{"TypeOfRemote": "SendInputEnd"},
		{"Cmd": "Press", "DataOfCmd": "KEY_UP", "Option": "false", "TypeOfRemote": "SendRemoteKey"},
		{"Cmd": "Release", "DataOfCmd": "KEY_UP", "Option": "false", "TypeOfRemote": "SendRemoteKey"},
	} {
		select {
		case got := <-frames:
			if got["method"] != "ms.remote.control" || !reflect.DeepEqual(got["params"], want) {
				t.Fatalf("frame %d=%v want=%v", i, got, want)
			}
		case <-time.After(time.Second):
			t.Fatalf("missing frame %d", i)
		}
	}
	if err := tv.SendKey("KEY_HOME"); err == nil {
		t.Fatal("closed driver reconnected")
	}
	if connections.Load() != 1 {
		t.Fatalf("connections=%d, expected reuse", connections.Load())
	}
	if tv.holdTimer != nil || tv.heldKey != "" {
		t.Fatal("close leaked held key watchdog")
	}
	token, err := os.ReadFile(tv.tokenPath)
	if err != nil || string(token) != "synthetic-pairing" {
		t.Fatalf("pairing persistence=%q %v", token, err)
	}
	info, err := os.Stat(tv.tokenPath)
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatalf("token mode=%v %v", info, err)
	}
}

func TestRemoteRefusesAnUnacceptedPairingBeforeSendingCommands(t *testing.T) {
	for _, greeting := range []string{`{"event":"ms.channel.unauthorized"}`, `{broken`, `{"event":"ms.remote.imeStart"}`, "EOF"} {
		t.Run(greeting, func(t *testing.T) {
			var frames atomic.Int32
			tv := protocolTV(t, func(w http.ResponseWriter, r *http.Request) {
				c, err := websocket.Accept(w, r, nil)
				if err != nil {
					t.Error(err)
					return
				}
				defer c.CloseNow()
				if greeting == "EOF" {
					return
				}
				ctx, cancel := context.WithTimeout(r.Context(), time.Second)
				defer cancel()
				if err := c.Write(ctx, websocket.MessageText, []byte(greeting)); err != nil {
					return
				}
				if _, _, err := c.Read(ctx); err == nil {
					frames.Add(1)
				}
			})
			if err := tv.SendKey("KEY_HOME"); err == nil {
				t.Error("unaccepted pairing was reported as a successful command")
			}
			_ = tv.Close()
			if frames.Load() != 0 {
				t.Fatal("remote frame sent before successful pairing")
			}
			if tv.getToken() != "" || tv.State().TextActive {
				t.Fatal("bad greeting changed token or IME state")
			}
		})
	}
}

func TestRemoteInvalidInputAndUnpairedBackgroundPollDoNoIO(t *testing.T) {
	calls := atomic.Int32{}
	tv := protocolTV(t, func(w http.ResponseWriter, r *http.Request) { calls.Add(1); w.WriteHeader(500) })
	for _, key := range []string{"", "KEY_FACTORY", "KEY_HOME\n", "key_home", "KEY_A B"} {
		for _, send := range []func(string) error{tv.SendKey, tv.PressKey, tv.ReleaseKey} {
			if err := send(key); err == nil {
				t.Errorf("unsafe key %q accepted", key)
			}
		}
	}
	if err := tv.SendText(strings.Repeat("x", maxTextLen+1)); err == nil {
		t.Fatal("oversized text accepted")
	}
	if err := tv.LaunchApp("unknown"); err == nil {
		t.Fatal("unknown app accepted")
	}
	tv.ensureEvents(context.Background())
	if calls.Load() != 0 {
		t.Fatalf("invalid input or unpaired background work made %d calls", calls.Load())
	}
}

func TestAppLaunchFallbackAndLearnedIDPrecedence(t *testing.T) {
	var paths []string
	tv := protocolTV(t, func(w http.ResponseWriter, r *http.Request) {
		paths = append(paths, r.URL.Path)
		if strings.HasSuffix(r.URL.Path, "3201907018807") {
			w.WriteHeader(404)
		} else {
			w.WriteHeader(201)
		}
	})
	if err := tv.LaunchApp("3201907018807"); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(paths, []string{"/api/v2/applications/3201907018807", "/api/v2/applications/11101200001"}) {
		t.Fatalf("fallback=%v", paths)
	}
	paths = nil
	tv.rememberID("3201907018807", "learned.netflix")
	if err := tv.LaunchApp("3201907018807"); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(paths, []string{"/api/v2/applications/learned.netflix"}) {
		t.Fatalf("learned precedence=%v", paths)
	}
	if !tv.State().On || !tv.State().Online {
		t.Fatalf("launch state=%+v", tv.State())
	}
	if got := matchInstalled(map[string]string{"netflix": "exact", "netflix kids": "partial"}, " Netflix "); got != "exact" {
		t.Fatalf("exact app match=%s", got)
	}
}

func TestIMEEventsDecodeTextAndClearOnEnd(t *testing.T) {
	tv := &TV{}
	tv.handleEvent([]byte(`{"event":"ms.remote.imeStart"}`))
	if !tv.State().TextActive || tv.State().TextValue != "" {
		t.Fatal("IME did not start")
	}
	tv.handleEvent([]byte(`{"event":"ms.remote.imeUpdate","data":"` + base64.StdEncoding.EncodeToString([]byte("日本語")) + `"}`))
	if tv.State().TextValue != "日本語" {
		t.Fatal("Unicode IME text lost")
	}
	for _, bad := range []string{`{`, `{"event":"ms.remote.imeUpdate","data":42}`, `{"event":"ms.remote.imeUpdate","data":"!!"}`} {
		tv.handleEvent([]byte(bad))
		if tv.State().TextValue != "日本語" {
			t.Fatal("malformed event changed text")
		}
	}
	tv.handleEvent([]byte(`{"event":"ms.remote.imeEnd"}`))
	if tv.State().TextActive || tv.State().TextValue != "" {
		t.Fatal("IME end retained text")
	}
}
