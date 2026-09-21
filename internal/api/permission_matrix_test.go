package api

import (
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"setu/internal/users"
)

type observedBody struct{ reads int }

func (b *observedBody) Read([]byte) (int, error) { b.reads++; return 0, io.EOF }
func (*observedBody) Close() error               { return nil }

func TestRoutePermissionsRejectBeforeReadingOrMutating(t *testing.T) {
	routes := []struct{ method, path, level string }{
		{"GET", "/api/session", "auth"}, {"GET", "/api/devices", "auth"}, {"GET", "/api/diagnostics", "auth"},
		{"POST", "/api/activity", "auth"}, {"POST", "/api/devices/lamp/command", "auth"}, {"POST", "/api/devices/lamp/refresh", "auth"},
		{"GET", "/api/device-types", "auth"}, {"GET", "/api/devices/unusable", "modify"},
		{"POST", "/api/devices", "modify"}, {"PATCH", "/api/devices/lamp", "modify"}, {"POST", "/api/discovery/scan", "modify"},
		{"DELETE", "/api/devices/lamp", "admin"}, {"GET", "/api/devices/export", "admin"}, {"PUT", "/api/devices", "admin"},
		{"GET", "/api/users", "admin"}, {"POST", "/api/users", "admin"}, {"PATCH", "/api/users/guest", "admin"},
		{"DELETE", "/api/users/guest", "admin"}, {"POST", "/api/users/guest/token", "admin"},
	}
	handler, registry, mgr := accessServer(t, lamp("lamp", "02:00:00:00:00:01"))
	_, read, err := registry.Create("Reader", users.RoleRead, []string{"lamp"})
	if err != nil {
		t.Fatal(err)
	}
	_, modify, err := registry.Create("Modifier", users.RoleModify, []string{"lamp"})
	if err != nil {
		t.Fatal(err)
	}
	beforeUsers, beforeDevices := registry.List(), mgr.Snapshot()
	for _, principal := range []struct{ name, token string }{{"missing", ""}, {"invalid", "bad"}, {"read", read}, {"modify", modify}} {
		for _, route := range routes {
			if (principal.name == "read" && route.level == "auth") || (principal.name == "modify" && route.level != "admin") {
				continue
			}
			t.Run(principal.name+" "+route.method+" "+route.path, func(t *testing.T) {
				body := &observedBody{}
				req := httptest.NewRequest(route.method, route.path, body)
				if principal.token != "" {
					req.Header.Set("Authorization", "Bearer "+principal.token)
				}
				w := httptest.NewRecorder()
				handler.ServeHTTP(w, req)
				want := http.StatusForbidden
				if principal.name == "invalid" || principal.name == "missing" {
					want = http.StatusUnauthorized
				}
				if w.Code != want {
					t.Fatalf("status=%d want=%d: %s", w.Code, want, w.Body)
				}
				if body.reads != 0 {
					t.Fatalf("denied request read body %d times", body.reads)
				}
				if !strings.HasPrefix(w.Header().Get("Content-Type"), "application/json") {
					t.Fatal("denial is not JSON")
				}
				if !reflect.DeepEqual(registry.List(), beforeUsers) || !reflect.DeepEqual(mgr.Snapshot(), beforeDevices) {
					t.Fatal("denied request changed installation")
				}
			})
		}
	}
}

func TestAutomationRoutePermissionsDoNotMutateRulesOrSecrets(t *testing.T) {
	handler, registry, engine := scopedServer(t)
	seedRules(t, engine, rule("lamp-rule", "lamp"))
	_, read, err := registry.Create("Reader", users.RoleRead, []string{"lamp"})
	if err != nil {
		t.Fatal(err)
	}
	_, modify, err := registry.Create("Modifier", users.RoleModify, []string{"lamp"})
	if err != nil {
		t.Fatal(err)
	}
	before := engine.Export()
	for _, tc := range []struct {
		token, method, path string
		want                int
	}{
		{"bad", "GET", "/api/automations", 401}, {"bad", "PUT", "/api/automations", 401},
		{"bad", "GET", "/api/automations/export", 401}, {"bad", "POST", "/api/automations/lamp-rule/run", 401},
		{"bad", "POST", "/api/automations/lamp-rule/token", 401},
		{read, "PUT", "/api/automations", 403}, {read, "POST", "/api/automations/lamp-rule/token", 403},
		{read, "GET", "/api/automations/export", 403}, {modify, "GET", "/api/automations/export", 403},
	} {
		t.Run(tc.method+tc.path+tc.token[:3], func(t *testing.T) {
			body := &observedBody{}
			req := httptest.NewRequest(tc.method, tc.path, body)
			req.Header.Set("Authorization", "Bearer "+tc.token)
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, req)
			if w.Code != tc.want || body.reads != 0 {
				t.Fatalf("status=%d reads=%d body=%s", w.Code, body.reads, w.Body)
			}
			if !reflect.DeepEqual(engine.Export(), before) {
				t.Fatal("denial changed rules or webhook secret")
			}
		})
	}
}
