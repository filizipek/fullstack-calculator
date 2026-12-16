package httpapi_test

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/filizipek/calculator/backend/internal/service"
	"github.com/filizipek/calculator/backend/internal/transport/httpapi"
)

// --- helpers ---------------------------------------------------------------

func do(t *testing.T, h http.Handler, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func decodeMap(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &m); err != nil {
		t.Fatalf("response is not a JSON object: %v (body %q)", err, rec.Body.String())
	}
	return m
}

func requireJSONHeaders(t *testing.T, rec *httptest.ResponseRecorder) {
	t.Helper()
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "application/json") {
		t.Errorf("Content-Type = %q, want application/json", ct)
	}
	if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Errorf("X-Content-Type-Options = %q, want nosniff", got)
	}
}

// errorCode extracts error.code from the envelope and checks the message is set.
func errorCode(t *testing.T, rec *httptest.ResponseRecorder) string {
	t.Helper()
	envelope, ok := decodeMap(t, rec)["error"].(map[string]any)
	if !ok {
		t.Fatalf("missing error envelope in %q", rec.Body.String())
	}
	if msg, _ := envelope["message"].(string); msg == "" {
		t.Errorf("error message is empty in %q", rec.Body.String())
	}
	code, _ := envelope["code"].(string)
	return code
}

// --- end to end with the real service ---------------------------------------

func TestEndpointsWithRealService(t *testing.T) {
	h := httpapi.New(service.New(), nil)
	long := strings.Repeat("9", 257)

	tests := []struct {
		name   string
		path   string
		body   string
		status int
		result string // expected "result" for 200 responses
		code   string // expected error code otherwise
	}{
		{"add", "/v1/add", `{"a":"0.1","b":"0.2"}`, 200, "0.3", ""},
		{"subtract", "/v1/subtract", `{"a":"0.3","b":"0.1"}`, 200, "0.2", ""},
		{"multiply", "/v1/multiply", `{"a":"0.1","b":"0.2"}`, 200, "0.02", ""},
		{"percentage", "/v1/percentage", `{"a":"15","b":"200"}`, 200, "30", ""},
		{"divide, default precision", "/v1/divide", `{"a":"1","b":"3"}`, 200, "0." + strings.Repeat("3", 16), ""},
		{"divide, explicit precision", "/v1/divide", `{"a":"1","b":"3","precision":4}`, 200, "0.3333", ""},
		{"divide, precision zero", "/v1/divide", `{"a":"2","b":"3","precision":0}`, 200, "1", ""},
		{"power", "/v1/power", `{"base":"2","exponent":"10"}`, 200, "1024", ""},
		{"power, negative exponent", "/v1/power", `{"base":"2","exponent":"-2"}`, 200, "0.25", ""},
		{"sqrt", "/v1/sqrt", `{"a":"2","precision":10}`, 200, "1.4142135624", ""},

		{"division by zero", "/v1/divide", `{"a":"1","b":"0"}`, 422, "", "division_by_zero"},
		{"negative sqrt", "/v1/sqrt", `{"a":"-1"}`, 422, "", "negative_sqrt"},
		{"fractional exponent", "/v1/power", `{"base":"2","exponent":"0.5"}`, 422, "", "non_integer_exponent"},
		{"exponent too large", "/v1/power", `{"base":"2","exponent":"1001"}`, 422, "", "exponent_too_large"},
		{"zero to negative power", "/v1/power", `{"base":"0","exponent":"-1"}`, 422, "", "zero_to_negative_power"},
		{"result too large", "/v1/power", `{"base":"12345678901","exponent":"1000"}`, 422, "", "result_too_large"},

		{"scientific notation", "/v1/add", `{"a":"1e5","b":"1"}`, 400, "", "invalid_operand"},
		{"missing operand", "/v1/add", `{"a":"1"}`, 400, "", "invalid_operand"},
		{"operand too long", "/v1/add", `{"a":"` + long + `","b":"1"}`, 400, "", "operand_too_long"},
		{"precision above maximum", "/v1/divide", `{"a":"1","b":"3","precision":101}`, 400, "", "invalid_precision"},
		{"negative precision", "/v1/sqrt", `{"a":"4","precision":-1}`, 400, "", "invalid_precision"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			rec := do(t, h, http.MethodPost, tc.path, tc.body)
			if rec.Code != tc.status {
				t.Fatalf("status = %d, want %d (body %s)", rec.Code, tc.status, rec.Body)
			}
			requireJSONHeaders(t, rec)
			if tc.status == http.StatusOK {
				if got := decodeMap(t, rec)["result"]; got != tc.result {
					t.Errorf("result = %v, want %q", got, tc.result)
				}
				return
			}
			if got := errorCode(t, rec); got != tc.code {
				t.Errorf("code = %q, want %q", got, tc.code)
			}
		})
	}
}

// --- request decoding ---------------------------------------------------------

func TestRequestDecoding(t *testing.T) {
	h := httpapi.New(service.New(), nil)
	tooBig := `{"a":"` + strings.Repeat("a", 5000) + `"}`

	tests := []struct {
		name   string
		path   string
		body   string
		status int
		code   string
	}{
		{"empty body", "/v1/add", ``, 400, "invalid_request"},
		{"not JSON", "/v1/add", `hello`, 400, "invalid_request"},
		{"truncated JSON", "/v1/add", `{"a":"1"`, 400, "invalid_request"},
		{"array instead of object", "/v1/add", `[]`, 400, "invalid_request"},
		{"numeric operands", "/v1/add", `{"a":1,"b":2}`, 400, "invalid_request"},
		{"unknown field", "/v1/add", `{"a":"1","b":"2","c":"3"}`, 400, "invalid_request"},
		{"misspelled precision is not silently ignored", "/v1/divide", `{"a":"1","b":"3","persicion":4}`, 400, "invalid_request"},
		{"second JSON value", "/v1/add", `{"a":"1","b":"2"} {}`, 400, "invalid_request"},
		{"trailing garbage", "/v1/add", `{"a":"1","b":"2"}x`, 400, "invalid_request"},
		{"fractional precision", "/v1/divide", `{"a":"1","b":"3","precision":2.5}`, 400, "invalid_request"},
		{"string precision", "/v1/divide", `{"a":"1","b":"3","precision":"2"}`, 400, "invalid_request"},
		{"null body reaches validation", "/v1/add", `null`, 400, "invalid_operand"},
		{"body above the size cap", "/v1/add", tooBig, 413, "request_too_large"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			rec := do(t, h, http.MethodPost, tc.path, tc.body)
			if rec.Code != tc.status {
				t.Fatalf("status = %d, want %d (body %s)", rec.Code, tc.status, rec.Body)
			}
			requireJSONHeaders(t, rec)
			if got := errorCode(t, rec); got != tc.code {
				t.Errorf("code = %q, want %q", got, tc.code)
			}
		})
	}
}

func TestBodyWithTrailingWhitespaceIsAccepted(t *testing.T) {
	h := httpapi.New(service.New(), nil)
	rec := do(t, h, http.MethodPost, "/v1/add", "{\"a\":\"1\",\"b\":\"2\"}\n\n")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200 (body %s)", rec.Code, rec.Body)
	}
}

// --- routing -------------------------------------------------------------------

func TestRouting(t *testing.T) {
	h := httpapi.New(service.New(), nil)

	tests := []struct {
		name, method, path string
		status             int
		allow              string
		code               string
	}{
		{"unknown path", http.MethodPost, "/nope", 404, "", "not_found"},
		{"root", http.MethodGet, "/", 404, "", "not_found"},
		{"GET on an operation", http.MethodGet, "/v1/add", 405, "POST", "method_not_allowed"},
		{"DELETE on an operation", http.MethodDelete, "/v1/divide", 405, "POST", "method_not_allowed"},
		{"POST on health", http.MethodPost, "/healthz", 405, "GET", "method_not_allowed"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			rec := do(t, h, tc.method, tc.path, "")
			if rec.Code != tc.status {
				t.Fatalf("status = %d, want %d", rec.Code, tc.status)
			}
			requireJSONHeaders(t, rec)
			if got := rec.Header().Get("Allow"); got != tc.allow {
				t.Errorf("Allow = %q, want %q", got, tc.allow)
			}
			if got := errorCode(t, rec); got != tc.code {
				t.Errorf("code = %q, want %q", got, tc.code)
			}
		})
	}
}

func TestHealth(t *testing.T) {
	rec := do(t, httpapi.New(service.New(), nil), http.MethodGet, "/healthz", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	requireJSONHeaders(t, rec)
	if got := decodeMap(t, rec)["status"]; got != "ok" {
		t.Errorf("status field = %v, want ok", got)
	}
}

// --- handlers pass arguments to the service correctly ----------------------------

type fakeCalc struct {
	method string
	args   []string
	prec   *int
	result string
	err    error
}

func (f *fakeCalc) record(method string, p *int, args ...string) (string, error) {
	f.method, f.args, f.prec = method, args, p
	return f.result, f.err
}

func (f *fakeCalc) Add(a, b string) (string, error)        { return f.record("Add", nil, a, b) }
func (f *fakeCalc) Sub(a, b string) (string, error)        { return f.record("Sub", nil, a, b) }
func (f *fakeCalc) Mul(a, b string) (string, error)        { return f.record("Mul", nil, a, b) }
func (f *fakeCalc) Percentage(a, b string) (string, error) { return f.record("Percentage", nil, a, b) }
func (f *fakeCalc) Divide(a, b string, p *int) (string, error) {
	return f.record("Divide", p, a, b)
}
func (f *fakeCalc) Power(base, exp string, p *int) (string, error) {
	return f.record("Power", p, base, exp)
}
func (f *fakeCalc) Sqrt(a string, p *int) (string, error) { return f.record("Sqrt", p, a) }

func intPtr(i int) *int { return &i }

func TestHandlersPassArgumentsToService(t *testing.T) {
	tests := []struct {
		name   string
		path   string
		body   string
		method string
		args   []string
		prec   *int
	}{
		{"add", "/v1/add", `{"a":"1","b":"2"}`, "Add", []string{"1", "2"}, nil},
		{"subtract", "/v1/subtract", `{"a":"5","b":"3"}`, "Sub", []string{"5", "3"}, nil},
		{"multiply", "/v1/multiply", `{"a":"4","b":"6"}`, "Mul", []string{"4", "6"}, nil},
		{"percentage", "/v1/percentage", `{"a":"15","b":"200"}`, "Percentage", []string{"15", "200"}, nil},
		{"divide with precision", "/v1/divide", `{"a":"1","b":"3","precision":5}`, "Divide", []string{"1", "3"}, intPtr(5)},
		{"divide without precision", "/v1/divide", `{"a":"1","b":"3"}`, "Divide", []string{"1", "3"}, nil},
		{"divide with precision zero", "/v1/divide", `{"a":"1","b":"3","precision":0}`, "Divide", []string{"1", "3"}, intPtr(0)},
		{"power", "/v1/power", `{"base":"2","exponent":"10","precision":3}`, "Power", []string{"2", "10"}, intPtr(3)},
		{"sqrt without precision", "/v1/sqrt", `{"a":"9"}`, "Sqrt", []string{"9"}, nil},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			fake := &fakeCalc{result: "42"}
			rec := do(t, httpapi.New(fake, nil), http.MethodPost, tc.path, tc.body)
			if rec.Code != http.StatusOK {
				t.Fatalf("status = %d, want 200 (body %s)", rec.Code, rec.Body)
			}
			if got := decodeMap(t, rec)["result"]; got != "42" {
				t.Errorf("result = %v, want the fake's value", got)
			}
			if fake.method != tc.method {
				t.Errorf("called %s, want %s", fake.method, tc.method)
			}
			if strings.Join(fake.args, ",") != strings.Join(tc.args, ",") {
				t.Errorf("args = %v, want %v", fake.args, tc.args)
			}
			switch {
			case tc.prec == nil && fake.prec != nil:
				t.Errorf("precision = %d, want nil", *fake.prec)
			case tc.prec != nil && (fake.prec == nil || *fake.prec != *tc.prec):
				t.Errorf("precision = %v, want %d", fake.prec, *tc.prec)
			}
		})
	}
}

// --- status mapping ----------------------------------------------------------------

func TestServiceErrorsMapToStatuses(t *testing.T) {
	tests := []struct {
		code   service.Code
		status int
	}{
		{service.CodeInvalidOperand, 400},
		{service.CodeOperandTooLong, 400},
		{service.CodeInvalidPrecision, 400},
		{service.CodeDivisionByZero, 422},
		{service.CodeNegativeSqrt, 422},
		{service.CodeNonIntegerExponent, 422},
		{service.CodeExponentTooLarge, 422},
		{service.CodeZeroToNegativePower, 422},
		{service.CodeResultTooLarge, 422},
		{service.CodeInternal, 500},
	}
	for _, tc := range tests {
		t.Run(string(tc.code), func(t *testing.T) {
			fake := &fakeCalc{err: &service.Error{Code: tc.code, Message: "details"}}
			rec := do(t, httpapi.New(fake, nil), http.MethodPost, "/v1/add", `{"a":"1","b":"2"}`)
			if rec.Code != tc.status {
				t.Fatalf("status = %d, want %d", rec.Code, tc.status)
			}
			if got := errorCode(t, rec); got != string(tc.code) {
				t.Errorf("code = %q, want %q", got, tc.code)
			}
		})
	}
}

func TestWrappedServiceErrorsAreMapped(t *testing.T) {
	wrapped := fmt.Errorf("context: %w", &service.Error{Code: service.CodeDivisionByZero, Message: "m"})
	fake := &fakeCalc{err: wrapped}
	rec := do(t, httpapi.New(fake, nil), http.MethodPost, "/v1/add", `{"a":"1","b":"2"}`)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("status = %d, want 422", rec.Code)
	}
}

func TestInternalErrorsDoNotLeakDetails(t *testing.T) {
	tests := []struct {
		name string
		err  error
	}{
		{"service internal error", &service.Error{Code: service.CodeInternal, Message: "secret detail"}},
		{"unknown service code", &service.Error{Code: "brand_new_code", Message: "secret detail"}},
		{"plain error", errors.New("secret detail")},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			fake := &fakeCalc{err: tc.err}
			rec := do(t, httpapi.New(fake, nil), http.MethodPost, "/v1/add", `{"a":"1","b":"2"}`)
			if rec.Code != http.StatusInternalServerError {
				t.Fatalf("status = %d, want 500", rec.Code)
			}
			if got := errorCode(t, rec); got != "internal_error" {
				t.Errorf("code = %q, want internal_error", got)
			}
			if strings.Contains(rec.Body.String(), "secret") {
				t.Errorf("response leaks internal details: %s", rec.Body)
			}
		})
	}
}
