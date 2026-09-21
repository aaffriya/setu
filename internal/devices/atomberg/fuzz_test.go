package atomberg

import (
	"encoding/hex"
	"testing"

	"setu/internal/resolver"
)

func FuzzBeaconAndStatePackets(f *testing.F) {
	for _, raw := range []string{"020000000001_R1", "PROXY TCP4 1 2 3 4 020000000001_I1", hex.EncodeToString([]byte(`{"device_id":"020000000001","state_string":"1"}`)), ""} {
		f.Add(raw)
	}
	f.Fuzz(func(t *testing.T, raw string) {
		if len(raw) > 4096 {
			t.Skip()
		}
		body := stripProxy([]byte(raw))
		if b, ok := parseBeacon(body); ok {
			if _, err := resolver.NormalizeMAC(b.MAC); err != nil || b.Model == "" {
				t.Fatalf("invented beacon %+v", b)
			}
		}
		if msg, state, err := parseState(body); state && err == nil {
			if msg.DeviceID == "" || msg.StateString == "" {
				t.Fatal("incomplete state accepted")
			}
			_, _ = decodeStateString(msg.StateString)
		}
	})
}
