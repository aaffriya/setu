package wol

import (
	"reflect"
	"strings"
	"testing"

	"setu/internal/config"
	"setu/internal/device"
)

func TestFactoryBuildsOnlyWakeCapabilityWithNoFabricatedPowerState(t *testing.T) {
	factory := config.NewFactory()
	Register(factory)
	d, err := factory.Build(config.DeviceSpec{ID: "nas", Brand: "WoL", Driver: "device", Name: "NAS", Model: "Custom", MAC: "02:00:00:00:00:01"}, config.Deps{})
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := d.(device.WakeOnLAN); !ok {
		t.Fatal("wake capability missing")
	}
	if _, ok := d.(device.Pollable); ok {
		t.Fatal("wake-only device became pollable")
	}
	if _, ok := d.(device.Switchable); ok {
		t.Fatal("wake-only device claims power control")
	}
	if !reflect.DeepEqual(d.Capabilities(), []string{device.CapWoL}) || d.State() != (device.State{Online: true}) {
		t.Fatalf("capabilities/state=%v %+v", d.Capabilities(), d.State())
	}
	if device.ReportsReachability(d) {
		t.Fatal("wake availability mistaken for live contact")
	}
	types := factory.Types()
	if len(types) != 1 || types[0].Label != "Wake-on-LAN Target" {
		t.Fatalf("catalog=%v", types)
	}
}

func TestWakeRejectsInvalidMACBeforeAnyBroadcast(t *testing.T) {
	if _, err := New(config.DeviceSpec{ID: "empty"}, config.Deps{}); err == nil {
		t.Fatal("missing MAC accepted")
	}
	d := &Device{id: "nas", mac: "not-a-mac"}
	if err := d.Wake(); err == nil || !strings.Contains(err.Error(), "wol nas:") {
		t.Fatalf("wake error=%v", err)
	}
	if d.State() != (device.State{Online: true}) {
		t.Fatal("failed wake invented live state")
	}
}
