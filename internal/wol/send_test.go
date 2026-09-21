package wol

import (
	"bytes"
	"errors"
	"net"
	"reflect"
	"testing"
	"time"
)

func TestDirectedBroadcastsDeduplicateAndIgnoreUnusableInterfaces(t *testing.T) {
	addrs := []net.Addr{
		&net.IPNet{IP: net.ParseIP("192.168.1.40"), Mask: net.CIDRMask(24, 32)},
		&net.IPNet{IP: net.ParseIP("192.168.1.50"), Mask: net.CIDRMask(24, 32)},
		&net.IPNet{IP: net.ParseIP("10.20.4.1"), Mask: net.CIDRMask(16, 32)},
		&net.IPNet{IP: net.ParseIP("127.0.0.1"), Mask: net.CIDRMask(8, 32)},
		&net.IPNet{IP: net.ParseIP("2001:db8::1"), Mask: net.CIDRMask(64, 128)},
		&net.IPNet{IP: net.IPv4(10, 0, 0, 1), Mask: net.IPMask{255, 255}},
		&net.IPAddr{IP: net.IPv4(1, 2, 3, 4)},
	}
	var got []string
	for _, ip := range interfaceBroadcastIPs(addrs) {
		got = append(got, ip.String())
	}
	if !reflect.DeepEqual(got, []string{"255.255.255.255", "192.168.1.255", "10.20.255.255"}) {
		t.Fatalf("broadcasts=%v", got)
	}
}

func TestMagicPacketSendPolicyIsBoundedAndAllowsPartialSuccess(t *testing.T) {
	for _, success := range []bool{false, true} {
		packet, err := magicPacket("02:00:00:00:00:01")
		if err != nil {
			t.Fatal(err)
		}
		var targets []string
		var pauses []time.Duration
		err = sendPackets(packet, []net.IP{net.IPv4bcast, net.IPv4(192, 168, 1, 255)}, func(body []byte, addr *net.UDPAddr) (int, error) {
			if !bytes.Equal(body, packet) {
				t.Fatal("wrong bytes handed to socket")
			}
			targets = append(targets, addr.String())
			if success && len(targets) == 2 {
				return len(body), nil
			}
			return 0, errors.New("no route")
		}, func(delay time.Duration) { pauses = append(pauses, delay) })
		if (err == nil) != success {
			t.Fatalf("partial success=%v err=%v", success, err)
		}
		round := []string{"255.255.255.255:9", "255.255.255.255:7", "192.168.1.255:9", "192.168.1.255:7"}
		want := append(append(append([]string{}, round...), round...), round...)
		if !reflect.DeepEqual(targets, want) || !reflect.DeepEqual(pauses, []time.Duration{20 * time.Millisecond, 20 * time.Millisecond}) {
			t.Fatalf("targets=%v pauses=%v", targets, pauses)
		}
	}
}
