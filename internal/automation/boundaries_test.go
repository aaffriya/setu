package automation

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"setu/internal/device"
	"setu/internal/events"
	"setu/internal/manager"
)

func portableRule() Rule {
	return Rule{ID: "fixture", Name: "Fixture", Enabled: false, Trigger: Trigger{Type: TriggerSchedule, Schedule: &Schedule{Time: "12:00", Weekdays: []int{1}}}, Actions: []Action{{DeviceID: "lamp", Action: "on"}}}
}

func TestValidationLimitsAcceptBoundaryAndRejectAdjacentValues(t *testing.T) {
	mgr := manager.New(events.NewBus(), nil)
	defer mgr.Close()
	for _, tc := range []struct {
		name     string
		min, max int
		set      func(*Rule, int)
	}{
		{"cooldown", 0, 3600, func(r *Rule, n int) { r.CooldownSeconds = n }},
		{"action delay", 0, 60, func(r *Rule, n int) { r.Actions[0].DelaySeconds = n }},
		{"schedule offset", 0, 1439, func(r *Rule, n int) {
			r.Actions = append(r.Actions, Action{DeviceID: "lamp", Action: "off", OffsetMinutes: n})
		}},
		{"timezone", -720, 840, func(r *Rule, n int) { r.Trigger.Schedule.UTCOffsetMinutes = n }},
		{"state stable", 0, 300, func(r *Rule, n int) {
			r.Trigger = Trigger{Type: TriggerDeviceState, Device: &DeviceTrigger{DeviceID: "lamp", StableSeconds: n}}
		}},
		{"presence stable", 0, 900, func(r *Rule, n int) {
			r.Trigger = Trigger{Type: TriggerPresence, Presence: &Presence{MAC: "02:00:00:00:00:01", StableSeconds: n}}
		}},
		{"offline minutes", 1, 1440, func(r *Rule, n int) {
			r.Trigger = Trigger{Type: TriggerDeviceOffline, Offline: &OfflineTrigger{DeviceID: "lamp", Minutes: n}}
		}},
		{"recovery minutes", 1, 1440, func(r *Rule, n int) {
			r.Trigger = Trigger{Type: TriggerDeviceOnline, Online: &OnlineTrigger{DeviceID: "lamp", Minutes: n, Operator: OpEquals}}
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			for _, n := range []int{tc.min - 1, tc.min, tc.max, tc.max + 1} {
				r := portableRule()
				tc.set(&r, n)
				err := validateState(State{Version: FormatVersion, Items: []Rule{r}}, mgr, true)
				want := n >= tc.min && n <= tc.max
				if (err == nil) != want {
					t.Errorf("value=%d accepted=%v want=%v err=%v", n, err == nil, want, err)
				}
			}
		})
	}
}

func TestValidationCollectionLimitsAndUnsafeActions(t *testing.T) {
	mgr := manager.New(events.NewBus(), nil)
	defer mgr.Close()
	for _, tc := range []struct {
		name  string
		limit int
		build func(int) State
	}{
		{"rules", 64, func(n int) State {
			s := State{Version: 1}
			for i := 0; i < n; i++ {
				r := portableRule()
				r.ID = fmt.Sprintf("r%d", i)
				s.Items = append(s.Items, r)
			}
			return s
		}},
		{"actions", 16, func(n int) State {
			r := portableRule()
			r.Actions = nil
			for i := 0; i < n; i++ {
				r.Actions = append(r.Actions, Action{DeviceID: "lamp", Action: "on"})
			}
			return State{Version: 1, Items: []Rule{r}}
		}},
		{"conditions", 4, func(n int) State {
			r := portableRule()
			for i := 0; i < n; i++ {
				r.Conditions = append(r.Conditions, Condition{DeviceID: fmt.Sprintf("d%d", i)})
			}
			return State{Version: 1, Items: []Rule{r}}
		}},
		{"action conditions", 4, func(n int) State {
			r := portableRule()
			for i := 0; i < n; i++ {
				r.Actions[0].When = append(r.Actions[0].When, Condition{DeviceID: fmt.Sprintf("d%d", i)})
			}
			return State{Version: 1, Items: []Rule{r}}
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if err := validateState(tc.build(tc.limit), mgr, true); err != nil {
				t.Fatalf("at limit: %v", err)
			}
			if err := validateState(tc.build(tc.limit+1), mgr, true); err == nil {
				t.Fatal("limit+1 accepted")
			}
		})
	}
	for _, action := range []string{"key", "key_down", "key_up", "send_text", "volume_up", "volume_down", "mute", "unknown"} {
		t.Run(action, func(t *testing.T) {
			r := portableRule()
			r.Actions[0].Action = action
			if err := validateState(State{Version: 1, Items: []Rule{r}}, mgr, true); err == nil {
				t.Fatal("non-idempotent or unknown automatic action accepted")
			}
		})
	}
}

func TestEveryNumericMetricUsesStrictComparisonAndSuppressesOfflineReadings(t *testing.T) {
	for _, metric := range []string{MetricBrightness, MetricSpeed, MetricVolume, MetricColorTemp, MetricTimerHours} {
		for _, op := range []string{OpAbove, OpBelow, OpEquals} {
			t.Run(metric+"/"+op, func(t *testing.T) {
				trigger := DeviceTrigger{Metric: metric, Operator: op, Value: 3}
				for _, value := range []int{2, 3, 4} {
					for _, online := range []bool{false, true} {
						state := device.State{Online: online, Brightness: value, Speed: value, Volume: value, ColorTemp: value, TimerHours: value}
						want := online && ((op == OpAbove && value > 3) || (op == OpBelow && value < 3) || (op == OpEquals && value == 3))
						if got := trigger.matches(state); got != want {
							t.Fatalf("value=%d online=%v matches=%v want=%v", value, online, got, want)
						}
					}
				}
			})
		}
	}
}

func TestRecoveryUsesCompletedMinutesAtThresholdEdges(t *testing.T) {
	for _, op := range []string{OpAbove, OpBelow, OpEquals} {
		for _, duration := range []time.Duration{9*time.Minute + 59*time.Second, 10 * time.Minute, 10*time.Minute + 59*time.Second, 11 * time.Minute} {
			trigger := OnlineTrigger{Operator: op, Minutes: 10}
			minutes := int(duration / time.Minute)
			want := (op == OpAbove && minutes > 10) || (op == OpBelow && minutes < 10) || (op == OpEquals && minutes == 10)
			if trigger.matches(duration) != want {
				t.Fatalf("%s duration=%v", op, duration)
			}
		}
	}
}

func FuzzPortableAutomationValidation(f *testing.F) {
	f.Add(`{"version":1,"items":[]}`)
	raw, _ := json.Marshal(State{Version: 1, Items: []Rule{portableRule()}})
	f.Add(string(raw))
	f.Fuzz(func(t *testing.T, raw string) {
		if len(raw) > 32*1024 {
			t.Skip()
		}
		var state State
		if json.Unmarshal([]byte(raw), &state) != nil {
			return
		}
		// Disabled rules validate their portable schema without looking up devices.
		for i := range state.Items {
			state.Items[i].Enabled = false
		}
		if err := validateState(state, nil, true); err == nil {
			if len(state.Items) > 64 {
				t.Fatal("unbounded rule collection accepted")
			}
			for _, rule := range state.Items {
				if len(rule.Actions) > 16 || len(rule.Actions) == 0 || strings.TrimSpace(rule.ID) == "" {
					t.Fatal("invalid rule accepted")
				}
			}
		}
	})
}
