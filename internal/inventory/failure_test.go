package inventory

import (
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"setu/internal/config"
	"setu/internal/device"
	"setu/internal/events"
	"setu/internal/manager"
	"setu/internal/store"
	"setu/internal/users"
)

func TestFailedInventoryWritePreservesInstancesAndGrants(t *testing.T) {
	for _, operation := range []string{"add", "rename", "remove", "restore"} {
		t.Run(operation, func(t *testing.T) {
			dir := filepath.Join(t.TempDir(), "state")
			file := store.New(filepath.Join(dir, "setu.json"))
			bus := events.NewBus()
			mgr := manager.New(bus, nil)
			defer mgr.Close()
			registry, err := users.New(file)
			if err != nil {
				t.Fatal(err)
			}
			factory := config.NewFactory()
			var built []*closableDevice
			factory.Register("Light", "test", "lamp", "Lamp", func(spec config.DeviceSpec, _ config.Deps) (device.Device, error) {
				closed := false
				d := &closableDevice{fakeDevice: fakeDevice{spec: spec}, closed: &closed}
				built = append(built, d)
				return d, nil
			})
			inv, err := New(file, factory, config.Deps{}, mgr, registry, slog.New(slog.NewTextHandler(io.Discard, nil)))
			if err != nil {
				t.Fatal(err)
			}
			if _, err := inv.Add(spec("lamp", "02:00:00:00:00:01"), ""); err != nil {
				t.Fatal(err)
			}
			user, token, err := registry.Create("Guest", users.RoleModify, []string{"lamp"})
			if err != nil {
				t.Fatal(err)
			}
			before := inv.Specs()
			live, _ := mgr.Device("lamp")
			if err := os.Rename(dir, dir+"-saved"); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(dir, []byte("blocked"), 0600); err != nil {
				t.Fatal(err)
			}
			switch operation {
			case "add":
				_, err = inv.Add(spec("new", "02:00:00:00:00:02"), user.ID)
			case "rename":
				_, err = inv.Update("lamp", Labels{Name: ptr("Renamed")})
			case "remove":
				err = inv.Remove("lamp")
			case "restore":
				_, err = inv.Replace([]config.DeviceSpec{spec("new", "02:00:00:00:00:02")})
			}
			if err == nil {
				t.Fatal("failed persistence reported success")
			}
			if !reflect.DeepEqual(inv.Specs(), before) {
				t.Fatal("failed write changed inventory")
			}
			current, _ := mgr.Device("lamp")
			if current != live || *built[0].closed {
				t.Fatal("failed write replaced or closed original driver")
			}
			for _, d := range built[1:] {
				if !*d.closed {
					t.Fatal("failed write leaked a provisional driver")
				}
			}
			if got, ok := registry.Authenticate(token); !ok || !got.CanSee("lamp") || got.CanSee("new") {
				t.Fatalf("failed write changed grants: %+v", got)
			}
			if err := os.Remove(dir); err != nil {
				t.Fatal(err)
			}
			if err := os.Rename(dir+"-saved", dir); err != nil {
				t.Fatal(err)
			}
			stored, err := file.Load()
			if err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(stored.Devices, before) {
				t.Fatal("failed write changed persisted inventory")
			}
		})
	}
}
