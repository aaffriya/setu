package users

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"setu/internal/store"
)

func TestPersistenceFailureKeepsAccountsTokensAndGrants(t *testing.T) {
	for _, operation := range []string{"create", "update", "delete", "rotate", "grant", "forget", "restore"} {
		t.Run(operation, func(t *testing.T) {
			dir := filepath.Join(t.TempDir(), "state")
			file := store.New(filepath.Join(dir, "setu.json"))
			r, err := New(file)
			if err != nil {
				t.Fatal(err)
			}
			user, token, err := r.Create("Guest", RoleRead, []string{"lamp"})
			if err != nil {
				t.Fatal(err)
			}
			before := r.List()
			// A path collision works on privileged runners too, unlike chmod(000).
			if err := os.Rename(dir, dir+"-saved"); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(dir, []byte("blocked directory"), 0600); err != nil {
				t.Fatal(err)
			}
			name := "Changed"
			switch operation {
			case "create":
				_, _, err = r.Create("New", RoleRead, nil)
			case "update":
				_, err = r.Update(user.ID, Patch{Name: &name})
			case "delete":
				err = r.Delete(user.ID)
			case "rotate":
				_, _, err = r.RotateToken(user.ID)
			case "grant":
				err = r.Grant(user.ID, "tv")
			case "forget":
				err = r.ForgetDevice("lamp")
			case "restore":
				err = r.RetainDevicesAndUpdateState(nil, func(s *store.State) error { s.Devices = nil; return nil })
			}
			if err == nil {
				t.Fatal("persistence failure reported success")
			}
			if !reflect.DeepEqual(r.List(), before) {
				t.Fatalf("failed operation changed users: %+v", r.List())
			}
			if authenticated, ok := r.Authenticate(token); !ok || !authenticated.CanSee("lamp") {
				t.Fatalf("lost original token/grant: %+v %v", authenticated, ok)
			}
			if err := os.Remove(dir); err != nil {
				t.Fatal(err)
			}
			if err := os.Rename(dir+"-saved", dir); err != nil {
				t.Fatal(err)
			}
			reloaded, err := New(file)
			if err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(reloaded.List(), before) {
				t.Fatal("failed operation changed persisted users")
			}
		})
	}
}

func TestReturnedUsersCannotMutateStoredGrants(t *testing.T) {
	r, _ := newRegistry(t)
	created, token, err := r.Create("Guest", RoleRead, []string{"lamp"})
	if err != nil {
		t.Fatal(err)
	}
	got, _ := r.Get(created.ID)
	authenticated, _ := r.Authenticate(token)
	for _, copy := range []User{created, got, authenticated, r.List()[0]} {
		copy.Devices[0] = "secret"
	}
	current, _ := r.Authenticate(token)
	if !current.CanSee("lamp") || current.CanSee("secret") {
		t.Fatalf("caller mutated grants: %v", current.Devices)
	}
}

func TestLoadEnforcesUserCountBound(t *testing.T) {
	r, file := newRegistry(t)
	if _, _, err := r.Create("Guest", RoleRead, nil); err != nil {
		t.Fatal(err)
	}
	base := r.items[0]
	for _, count := range []int{MaxUsers, MaxUsers + 1} {
		items := make([]User, count)
		for i := range items {
			items[i] = base
			items[i].ID = fmt.Sprintf("guest-%d", i)
			items[i].TokenHash = fmt.Sprintf("%064x", i)
		}
		raw, err := json.Marshal(State{Version: FormatVersion, Items: items})
		if err != nil {
			t.Fatal(err)
		}
		if err := file.Update(func(s *store.State) error { s.Users = raw; return nil }); err != nil {
			t.Fatal(err)
		}
		loaded, err := New(file)
		if count == MaxUsers {
			if err != nil || loaded.Count() != count {
				t.Fatalf("at limit: %v", err)
			}
		} else if err == nil {
			t.Fatal("editable state bypassed the authentication work bound")
		}
	}
}
