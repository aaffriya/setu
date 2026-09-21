package device

import "testing"

type cachedDevice struct{}

func (cachedDevice) ID() string             { return "fixture" }
func (cachedDevice) Name() string           { return "Fixture" }
func (cachedDevice) Brand() string          { return "fixture" }
func (cachedDevice) Driver() string         { return "fixture" }
func (cachedDevice) Model() string          { return "" }
func (cachedDevice) MAC() string            { return "02:00:00:00:00:01" }
func (cachedDevice) Capabilities() []string { return nil }
func (cachedDevice) State() State           { panic("helpers must use the supplied manager state") }

type pollOnly struct{ cachedDevice }

func (pollOnly) Poll() (State, error) { panic("reachability must never poll") }

type reporting struct {
	pollOnly
	optIn bool
}

func (d reporting) ReportsReachability() bool { return d.optIn }

type separate struct {
	reporting
	live  bool
	reads *int
}

func (d separate) Reachable() bool { *d.reads++; return d.live }

type nonPollingReporter struct{ cachedDevice }

func (nonPollingReporter) ReportsReachability() bool { return true }
func (nonPollingReporter) Reachable() bool           { panic("unpollable signal is not trusted") }

func TestReachabilityRequiresPollingAndExplicitOptIn(t *testing.T) {
	for _, tc := range []struct {
		name string
		dev  Device
		want bool
	}{
		{"plain", cachedDevice{}, false}, {"poll only", pollOnly{}, false},
		{"reporter without poll", nonPollingReporter{}, false},
		{"opted out", reporting{optIn: false}, false}, {"opted in", reporting{optIn: true}, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := ReportsReachability(tc.dev); got != tc.want {
				t.Fatalf("ReportsReachability = %v, want %v", got, tc.want)
			}
			for _, online := range []bool{false, true} {
				if got := LiveOnline(tc.dev, State{Online: online}); got != online {
					t.Fatalf("LiveOnline = %v, manager state = %v", got, online)
				}
			}
		})
	}
}

func TestSeparateReachabilityOverridesWakeAvailabilityOnlyWhenTrusted(t *testing.T) {
	for _, optIn := range []bool{false, true} {
		for _, live := range []bool{false, true} {
			for _, online := range []bool{false, true} {
				reads := 0
				dev := separate{reporting: reporting{optIn: optIn}, live: live, reads: &reads}
				want := online
				if optIn {
					want = live
				}
				if got := LiveOnline(dev, State{Online: online}); got != want {
					t.Errorf("optIn=%v live=%v online=%v: got %v", optIn, live, online, got)
				}
				expectedReads := 0
				if optIn {
					expectedReads = 1
				}
				if reads != expectedReads {
					t.Errorf("separate signal reads=%d, want %d", reads, expectedReads)
				}
			}
		}
	}
}
