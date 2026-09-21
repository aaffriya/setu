package control

import (
	"encoding/json"
	"errors"
	"reflect"
	"setu/internal/device"
	"testing"
)

type dispatchCall struct {
	action string
	value  any
}
type dispatchRecorder struct {
	calls []dispatchCall
	err   error
}

func (*dispatchRecorder) ID() string             { return "test" }
func (*dispatchRecorder) Name() string           { return "Test" }
func (*dispatchRecorder) Brand() string          { return "test" }
func (*dispatchRecorder) Driver() string         { return "test" }
func (*dispatchRecorder) Model() string          { return "" }
func (*dispatchRecorder) MAC() string            { return "02:00:00:00:00:01" }
func (*dispatchRecorder) Capabilities() []string { return nil }
func (*dispatchRecorder) State() device.State    { return device.State{} }
func (d *dispatchRecorder) record(action string, value any) error {
	d.calls = append(d.calls, dispatchCall{action, value})
	return d.err
}

type dispatchSwitch struct{ *dispatchRecorder }

func (d dispatchSwitch) On() error  { return d.record("on", nil) }
func (d dispatchSwitch) Off() error { return d.record("off", nil) }

type dispatchBrightness struct{ *dispatchRecorder }

func (d dispatchBrightness) SetBrightness(v int) error { return d.record("set_brightness", v) }

type dispatchColor struct{ *dispatchRecorder }

func (d dispatchColor) SetColor(v device.Color) error { return d.record("set_color", v) }

type dispatchTemp struct{ *dispatchRecorder }

func (d dispatchTemp) SetColorTemp(v int) error { return d.record("set_color_temp", v) }

type dispatchScene struct{ *dispatchRecorder }

func (d dispatchScene) SetScene(v int) error      { return d.record("set_scene", v) }
func (d dispatchScene) SetSceneSpeed(v int) error { return d.record("set_scene_speed", v) }

type dispatchSpeed struct{ *dispatchRecorder }

func (d dispatchSpeed) SetSpeed(v int) error { return d.record("set_speed", v) }

type dispatchSleep struct{ *dispatchRecorder }

func (d dispatchSleep) SetSleep(v bool) error { return d.record("set_sleep", v) }

type dispatchLight struct{ *dispatchRecorder }

func (d dispatchLight) SetLight(v bool) error { return d.record("set_light", v) }

type dispatchTimer struct{ *dispatchRecorder }

func (d dispatchTimer) SetTimer(v int) error { return d.record("set_timer", v) }

type dispatchVolume struct{ *dispatchRecorder }

func (d dispatchVolume) VolumeUp() error   { return d.record("volume_up", nil) }
func (d dispatchVolume) VolumeDown() error { return d.record("volume_down", nil) }
func (d dispatchVolume) ToggleMute() error { return d.record("mute", nil) }

type dispatchAbsoluteVolume struct{ *dispatchRecorder }

func (d dispatchAbsoluteVolume) SetVolume(v int) error { return d.record("set_volume", v) }

type dispatchKey struct{ *dispatchRecorder }

func (d dispatchKey) SendKey(v string) error { return d.record("key", v) }

type dispatchHold struct{ *dispatchRecorder }

func (d dispatchHold) PressKey(v string) error   { return d.record("key_down", v) }
func (d dispatchHold) ReleaseKey(v string) error { return d.record("key_up", v) }

type dispatchText struct{ *dispatchRecorder }

func (d dispatchText) SendText(v string) error { return d.record("send_text", v) }

type dispatchApp struct{ *dispatchRecorder }

func (d dispatchApp) LaunchApp(v string) error { return d.record("launch_app", v) }

type dispatchWake struct{ *dispatchRecorder }

func (d dispatchWake) Wake() error { return d.record("wake", nil) }

func (dispatchTemp) ColorTempRange() (int, int) { return 2700, 6500 }
func (dispatchScene) Scenes() []device.Scene {
	return []device.Scene{{ID: 11, Name: "Warm"}, {ID: 4, Name: "Dynamic", Dynamic: true}}
}
func (dispatchSpeed) SpeedRange() (int, int) { return 1, 6 }
func (dispatchTimer) TimerOptions() []int    { return []int{0, 1, 2, 4, 8} }
func (dispatchApp) Apps() []device.App       { return []device.App{{ID: "youtube", Name: "YouTube"}} }

type dispatchCase struct {
	action     string
	makeDevice func(*dispatchRecorder) device.Device
	valid      []any
	invalid    []string
}

func dispatchCases() []dispatchCase {
	return []dispatchCase{
		{"on", func(r *dispatchRecorder) device.Device { return dispatchSwitch{r} }, []any{nil}, []string{}},
		{"off", func(r *dispatchRecorder) device.Device { return dispatchSwitch{r} }, []any{nil}, []string{}},
		{"set_brightness", func(r *dispatchRecorder) device.Device { return dispatchBrightness{r} }, []any{0, 1, 100}, []string{`-1`, `101`, `0.5`, `true`, `"10"`, `{}`, `[]`}},
		{"set_color", func(r *dispatchRecorder) device.Device { return dispatchColor{r} }, []any{device.Color{R: 0, G: 255, B: 127}, device.Color{}}, []string{`{"r":256,"g":0,"b":0}`, `{"r":-1,"g":0,"b":0}`, `{"r":0.5,"g":0,"b":0}`, `true`, `[]`, `"red"`}},
		{"set_color_temp", func(r *dispatchRecorder) device.Device { return dispatchTemp{r} }, []any{2700, 6500}, []string{`2699`, `6501`, `true`, `"2700"`, `[]`}},
		{"set_scene", func(r *dispatchRecorder) device.Device { return dispatchScene{r} }, []any{11, 4}, []string{`0`, `12`, `1.5`, `"11"`, `{}`}},
		{"set_scene_speed", func(r *dispatchRecorder) device.Device { return dispatchScene{r} }, []any{10, 200}, []string{`9`, `201`, `true`, `"100"`, `{}`}},
		{"set_speed", func(r *dispatchRecorder) device.Device { return dispatchSpeed{r} }, []any{1, 6}, []string{`0`, `7`, `1.5`, `true`, `"1"`}},
		{"set_sleep", func(r *dispatchRecorder) device.Device { return dispatchSleep{r} }, []any{true, false}, []string{`0`, `1`, `"true"`, `{}`, `[]`}},
		{"set_light", func(r *dispatchRecorder) device.Device { return dispatchLight{r} }, []any{true, false}, []string{`0`, `1`, `"false"`, `{}`, `[]`}},
		{"set_timer", func(r *dispatchRecorder) device.Device { return dispatchTimer{r} }, []any{0, 1, 8}, []string{`-1`, `3`, `9`, `1.5`, `true`, `"1"`}},
		{"volume_up", func(r *dispatchRecorder) device.Device { return dispatchVolume{r} }, []any{nil}, []string{}},
		{"volume_down", func(r *dispatchRecorder) device.Device { return dispatchVolume{r} }, []any{nil}, []string{}},
		{"mute", func(r *dispatchRecorder) device.Device { return dispatchVolume{r} }, []any{nil}, []string{}},
		{"set_volume", func(r *dispatchRecorder) device.Device { return dispatchAbsoluteVolume{r} }, []any{0, 100}, []string{`-1`, `101`, `0.5`, `true`, `"50"`}},
		{"key", func(r *dispatchRecorder) device.Device { return dispatchKey{r} }, []any{"KEY_HOME"}, []string{`1`, `true`, `{}`, `[]`}},
		{"key_down", func(r *dispatchRecorder) device.Device { return dispatchHold{r} }, []any{"KEY_RIGHT"}, []string{`1`, `true`, `{}`, `[]`}},
		{"key_up", func(r *dispatchRecorder) device.Device { return dispatchHold{r} }, []any{"KEY_RIGHT"}, []string{`1`, `true`, `{}`, `[]`}},
		{"send_text", func(r *dispatchRecorder) device.Device { return dispatchText{r} }, []any{"नमस्ते 🌉"}, []string{`""`, `true`, `1`, `{}`, `[]`}},
		{"launch_app", func(r *dispatchRecorder) device.Device { return dispatchApp{r} }, []any{"youtube"}, []string{`"unknown"`, `""`, `1`, `true`, `{}`}},
		{"wake", func(r *dispatchRecorder) device.Device { return dispatchWake{r} }, []any{nil}, []string{}},
	}
}

// Each fake implements exactly one capability family. A giant fake would hide
// accidental dispatch through a related but unsupported capability.
func TestCommandDispatchMatrix(t *testing.T) {
	for _, tc := range dispatchCases() {
		t.Run(tc.action, func(t *testing.T) {
			for _, value := range tc.valid {
				for _, transportError := range []bool{false, true} {
					raw, err := json.Marshal(value)
					if err != nil {
						t.Fatal(err)
					}
					t.Run(string(raw)+"/transport="+map[bool]string{false: "ok", true: "error"}[transportError], func(t *testing.T) {
						r := &dispatchRecorder{}
						if transportError {
							r.err = errors.New("synthetic transport failure")
						}
						dev := tc.makeDevice(r)
						req := Request{Action: tc.action, Value: raw}
						if err := Validate(dev, req); err != nil {
							t.Fatalf("Validate: %v", err)
						}
						if len(r.calls) != 0 {
							t.Fatal("validation executed transport")
						}
						if err := Execute(dev, req); !errors.Is(err, r.err) {
							t.Fatalf("Execute error = %v, want %v", err, r.err)
						}
						if want := []dispatchCall{{tc.action, value}}; !reflect.DeepEqual(r.calls, want) {
							t.Fatalf("calls = %#v, want %#v", r.calls, want)
						}
					})
				}
			}
			for _, raw := range tc.invalid {
				t.Run("invalid/"+raw, func(t *testing.T) {
					r := &dispatchRecorder{}
					dev := tc.makeDevice(r)
					for _, check := range []func(device.Device, Request) error{Validate, Execute} {
						var input InputError
						if err := check(dev, Request{Action: tc.action, Value: json.RawMessage(raw)}); !errors.As(err, &input) {
							t.Fatalf("%s accepted %s: %v", tc.action, raw, err)
						}
					}
					if len(r.calls) != 0 {
						t.Fatalf("invalid input reached transport: %+v", r.calls)
					}
				})
			}
			unsupported := &dispatchRecorder{}
			for _, check := range []func(device.Device, Request) error{Validate, Execute} {
				var input InputError
				if err := check(unsupported, Request{Action: tc.action, Value: json.RawMessage(`null`)}); !errors.As(err, &input) {
					t.Fatalf("unsupported capability returned %v", err)
				}
			}
			if len(unsupported.calls) != 0 {
				t.Fatal("unsupported capability performed I/O")
			}
		})
	}
}

func TestUnknownAndEngineOnlyActionsNeverDispatch(t *testing.T) {
	for _, action := range []string{"", "ON", "unknown", "run_automation"} {
		r := &dispatchRecorder{}
		dev := dispatchSwitch{r}
		for _, check := range []func(device.Device, Request) error{Validate, Execute} {
			var input InputError
			if err := check(dev, Request{Action: action}); !errors.As(err, &input) {
				t.Fatalf("%q returned %v", action, err)
			}
		}
		if len(r.calls) != 0 {
			t.Fatal("unknown action executed")
		}
	}
}

func TestCommandValuesRequireJSONValuesRatherThanNullOrMissing(t *testing.T) {
	for _, tc := range dispatchCases() {
		if tc.valid[0] == nil {
			continue
		}
		for _, raw := range []string{"", "null"} {
			t.Run(tc.action+"/"+raw, func(t *testing.T) {
				r := &dispatchRecorder{}
				dev := tc.makeDevice(r)
				for _, check := range []func(device.Device, Request) error{Validate, Execute} {
					var input InputError
					if err := check(dev, Request{Action: tc.action, Value: json.RawMessage(raw)}); !errors.As(err, &input) {
						t.Errorf("expected input error for %q, got %v", raw, err)
					}
				}
				if len(r.calls) != 0 {
					t.Errorf("missing value executed transport: %+v", r.calls)
				}
			})
		}
	}
}

func TestRGBRequiresThreeNumericChannels(t *testing.T) {
	for _, raw := range []string{`{}`, `{"r":1}`, `{"r":1,"g":2}`, `{"r":1,"g":2,"b":null}`} {
		t.Run(raw, func(t *testing.T) {
			r := &dispatchRecorder{}
			dev := dispatchColor{r}
			for _, check := range []func(device.Device, Request) error{Validate, Execute} {
				var input InputError
				if err := check(dev, Request{Action: "set_color", Value: json.RawMessage(raw)}); !errors.As(err, &input) {
					t.Errorf("accepted partial RGB: %v", err)
				}
			}
			if len(r.calls) != 0 {
				t.Errorf("partial RGB reached hardware: %+v", r.calls)
			}
		})
	}
}
