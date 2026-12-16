package httpapi_test

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/filizipek/calculator/backend/internal/transport/httpapi"
)

type panicCalc struct{ fakeCalc }

func (*panicCalc) Add(string, string) (string, error) { panic("private panic") }

func TestMiddleware(t *testing.T) {
	var logs bytes.Buffer
	h := httpapi.New(&panicCalc{}, slog.New(slog.NewJSONHandler(&logs, nil)))
	seen := map[string]bool{}
	for _, tc := range []struct {
		method, path, body string
		status             int
	}{
		{"GET", "/healthz", "", 200},
		{"GET", "/missing", "", 404},
		{"GET", "/v1/add", "", 405},
		{"POST", "/v1/add", "bad", 400},
		{"POST", "/v1/add", `{"a":"private operand","b":"2"}`, 500},
	} {
		t.Run(tc.path, func(t *testing.T) {
			logs.Reset()
			r := httptest.NewRequest(tc.method, tc.path+"?private=query", strings.NewReader(tc.body))
			r.Header.Set("X-Request-ID", "caller")
			w := httptest.NewRecorder()
			h.ServeHTTP(w, r)
			if w.Code != tc.status {
				t.Fatalf("status %d, want %d", w.Code, tc.status)
			}
			headers := w.Result().Header
			id := headers.Get("X-Request-ID")
			if id == "" || id == "caller" || seen[id] {
				t.Fatalf("invalid request ID %q", id)
			}
			seen[id] = true
			for k, v := range map[string]string{"Cache-Control": "no-store", "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'"} {
				if headers.Get(k) != v {
					t.Errorf("%s = %q", k, headers.Get(k))
				}
			}
			if tc.status >= 400 {
				code := errorCode(t, w)
				if decodeMap(t, w)["error"].(map[string]any)["request_id"] != id {
					t.Error("error request ID mismatch")
				}
				if tc.status == 500 && code != "internal_error" {
					t.Error(code)
				}
			}
			if strings.Contains(w.Body.String(), "private") || strings.Contains(logs.String(), "private") {
				t.Fatal("leaked request or panic data")
			}
			dec := json.NewDecoder(&logs)
			if tc.status == 500 {
				var event map[string]any
				if err := dec.Decode(&event); err != nil || event["request_id"] != id || event["level"] != "ERROR" {
					t.Fatalf("panic log %v", event)
				}
			}
			var event map[string]any
			if err := dec.Decode(&event); err != nil {
				t.Fatal(err)
			}
			if event["request_id"] != id || event["method"] != tc.method || event["path"] != tc.path || event["status"] != float64(tc.status) || event["duration_ms"] == nil {
				t.Errorf("request log %v", event)
			}
		})
	}
}
