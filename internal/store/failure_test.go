package store

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func TestRejectedStateNeverRunsMutationOrRewritesTheFile(t *testing.T) {
	for _, raw := range []string{
		`null`, `{}`, `{"version":2,"unknown":true}`, `{"version":2} {}`,
		`{"version":2,"devices":[{"unknown":true}]}`, `{"version":1,"devices":[{"driver":"new"}]}`,
		strings.Repeat(" ", MaxBytes+1),
	} {
		t.Run(fmt.Sprintf("%.50s", raw), func(t *testing.T) {
			file, path := tempStore(t)
			if err := os.WriteFile(path, []byte(raw), 0600); err != nil {
				t.Fatal(err)
			}
			called := false
			if err := file.Update(func(*State) error { called = true; return nil }); err == nil {
				t.Fatal("invalid state accepted")
			}
			if called {
				t.Fatal("mutation ran on damaged state")
			}
			after, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			if string(after) != raw {
				t.Fatal("damaged state was overwritten")
			}
		})
	}
}

func TestSaveEncodingAndSizeFailuresPreservePreviousBytes(t *testing.T) {
	for _, raw := range []json.RawMessage{json.RawMessage(`{`), json.RawMessage(`"` + strings.Repeat("x", MaxBytes) + `"`)} {
		file, path := tempStore(t)
		if err := file.Update(func(s *State) error { s.Users = json.RawMessage(`{"keep":true}`); return nil }); err != nil {
			t.Fatal(err)
		}
		before, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if err := file.Update(func(s *State) error { s.Automations = raw; return nil }); err == nil {
			t.Fatal("bad payload saved")
		}
		after, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(before, after) {
			t.Fatal("failed save changed state")
		}
		temps, err := filepath.Glob(filepath.Join(filepath.Dir(path), ".setu-state-*"))
		if err != nil || len(temps) != 0 {
			t.Fatalf("temporary files=%v err=%v", temps, err)
		}
	}
}

func TestRenameFailureRemovesTemporaryState(t *testing.T) {
	file, path := tempStore(t)
	if err := os.Mkdir(path, 0700); err != nil {
		t.Fatal(err)
	}
	err := file.save(State{Version: FormatVersion})
	if err == nil || !strings.Contains(err.Error(), "replace state") {
		t.Fatalf("save=%v", err)
	}
	entries, err := os.ReadDir(filepath.Dir(path))
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name() != stateFileName || !entries[0].IsDir() {
		t.Fatalf("rename failure leaked files: %v", entries)
	}
}

func TestConcurrentSectionUpdatesDoNotLoseEachOther(t *testing.T) {
	file, path := tempStore(t)
	start := make(chan struct{})
	errs := make(chan error, 2)
	var wg sync.WaitGroup
	for _, users := range []bool{true, false} {
		wg.Add(1)
		go func(users bool) {
			defer wg.Done()
			<-start
			for n := 1; n <= 20; n++ {
				err := file.Update(func(s *State) error {
					raw := json.RawMessage(fmt.Sprintf(`{"revision":%d}`, n))
					if users {
						s.Users = raw
					} else {
						s.Automations = raw
					}
					return nil
				})
				if err != nil {
					errs <- err
					return
				}
			}
		}(users)
	}
	close(start)
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatal(err)
	}
	got, err := New(path).Load()
	if err != nil {
		t.Fatal(err)
	}
	if string(got.Users) != `{"revision":20}` || string(got.Automations) != `{"revision":20}` {
		t.Fatalf("lost section update: %+v", got)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0600 {
		t.Fatalf("state permissions=%o", info.Mode().Perm())
	}
}

func TestStateByteLimitIncludesEncodedNewline(t *testing.T) {
	file, _ := tempStore(t)
	state := State{Version: FormatVersion, Users: json.RawMessage(`""`)}
	var encoded bytes.Buffer
	if err := json.NewEncoder(&encoded).Encode(state); err != nil {
		t.Fatal(err)
	}
	state.Users = json.RawMessage(`"` + strings.Repeat("x", MaxBytes-encoded.Len()) + `"`)
	if err := file.save(state); err != nil {
		t.Fatalf("at limit: %v", err)
	}
	if _, err := file.Load(); err != nil {
		t.Fatalf("reload at limit: %v", err)
	}
	state.Users = append(state.Users[:len(state.Users)-1], 'x', '"')
	if err := file.save(state); err == nil {
		t.Fatal("limit+1 was accepted")
	}
}

func FuzzDecodeStoredJSON(f *testing.F) {
	for _, seed := range []string{`{"version":2,"devices":[]}`, `null`, `{"version":2} {}`, `{"version":2,"users":{"items":[]}}`} {
		f.Add(seed)
	}
	f.Fuzz(func(t *testing.T, raw string) {
		if len(raw) > MaxBytes {
			t.Skip()
		}
		var s State
		if err := decodeExactly([]byte(raw), &s); err == nil {
			encoded, err := json.Marshal(s)
			if err != nil {
				t.Fatal(err)
			}
			var again State
			if err := decodeExactly(encoded, &again); err != nil {
				t.Fatalf("accepted state cannot round trip: %v", err)
			}
		}
	})
}
