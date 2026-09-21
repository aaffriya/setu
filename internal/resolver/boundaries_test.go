package resolver

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestARPRejectsMalformedRowsKeepsFirstAddressAndPropagatesReadFailure(t *testing.T) {
	old := arpTablePath
	arpTablePath = filepath.Join(t.TempDir(), "arp")
	t.Cleanup(func() { arpTablePath = old })
	if _, err := NewARPResolver().Neighbours(); err == nil {
		t.Fatal("missing table accepted")
	}
	raw := "header\n192.168.1.1 0x1 0x2 02:00:00:00:00:01 * eth0\n192.168.1.2 0x1 0x2 02:00:00:00:00:01 * eth1\nbad-ip 0x1 0x2 02:00:00:00:00:02 * eth0\n192.168.1.3 0x1 0x0 02:00:00:00:00:03 * eth0\n192.168.1.4 0x1 0x2 invalid * eth0\nshort\n"
	if err := os.WriteFile(arpTablePath, []byte(raw), 0600); err != nil {
		t.Fatal(err)
	}
	table, err := NewARPResolver().Neighbours()
	if err != nil {
		t.Fatal(err)
	}
	if len(table) != 1 || table["020000000001"].String() != "192.168.1.1" {
		t.Fatalf("table=%v", table)
	}
	if err := os.WriteFile(arpTablePath, []byte("header\n"+strings.Repeat("x", 70*1024)), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := NewARPResolver().Neighbours(); err == nil {
		t.Fatal("truncated scanner read reported success")
	}
}

func FuzzMACNormalization(f *testing.F) {
	for _, mac := range []string{"02:00:00:00:00:01", "AABB.CCDD.EEFF", "aabbccddeeff", "", "not-a-mac", "01:02:03:04:05:06:07:08"} {
		f.Add(mac)
	}
	f.Fuzz(func(t *testing.T, raw string) {
		if len(raw) > 1024 {
			t.Skip()
		}
		norm, err := NormalizeMAC(raw)
		if err != nil {
			if FormatMAC(raw) != raw {
				t.Fatal("display lost invalid input")
			}
			return
		}
		if len(norm) != 12 || norm != strings.ToLower(norm) {
			t.Fatalf("bad normalized MAC=%q", norm)
		}
		again, err := NormalizeMAC(FormatMAC(norm))
		if err != nil || again != norm {
			t.Fatal("MAC round trip changed identity")
		}
	})
}
