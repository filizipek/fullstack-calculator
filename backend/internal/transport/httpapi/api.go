// Package httpapi exposes the calculator service over HTTP and JSON.
// It owns HTTP semantics only: routing, decoding, status codes and the error
// envelope. All arithmetic and policy live in the layers below.
package httpapi

import (
	"io"
	"log/slog"
	"net/http"

	"github.com/filizipek/calculator/backend/internal/service"
)

// Calculator is the behaviour the handlers need. It is declared here, on the
// consumer side, so tests can substitute a fake. *service.Service satisfies it.
type Calculator interface {
	Add(a, b string) (string, error)
	Sub(a, b string) (string, error)
	Mul(a, b string) (string, error)
	Percentage(a, b string) (string, error)
	Divide(a, b string, precision *int) (string, error)
	Power(base, exp string, precision *int) (string, error)
	Sqrt(a string, precision *int) (string, error)
}

var _ Calculator = (*service.Service)(nil)

type api struct {
	logger *slog.Logger
}

// New returns the HTTP handler for the calculator API. A nil logger discards logs.
func New(calc Calculator, logger *slog.Logger) http.Handler {
	if logger == nil {
		logger = slog.New(slog.NewTextHandler(io.Discard, nil))
	}
	a := &api{logger: logger}

	mux := http.NewServeMux()
	routes := map[string]string{} // path -> allowed method, for 405 responses
	route := func(method, path string, h http.Handler) {
		mux.Handle(method+" "+path, h)
		routes[path] = method
	}

	route(http.MethodGet, "/healthz", http.HandlerFunc(a.health))

	route(http.MethodPost, "/v1/add", handle(a, func(r binaryRequest) (string, error) {
		return calc.Add(r.A, r.B)
	}))
	route(http.MethodPost, "/v1/subtract", handle(a, func(r binaryRequest) (string, error) {
		return calc.Sub(r.A, r.B)
	}))
	route(http.MethodPost, "/v1/multiply", handle(a, func(r binaryRequest) (string, error) {
		return calc.Mul(r.A, r.B)
	}))
	route(http.MethodPost, "/v1/percentage", handle(a, func(r binaryRequest) (string, error) {
		return calc.Percentage(r.A, r.B)
	}))
	route(http.MethodPost, "/v1/divide", handle(a, func(r divideRequest) (string, error) {
		return calc.Divide(r.A, r.B, r.Precision)
	}))
	route(http.MethodPost, "/v1/power", handle(a, func(r powerRequest) (string, error) {
		return calc.Power(r.Base, r.Exponent, r.Precision)
	}))
	route(http.MethodPost, "/v1/sqrt", handle(a, func(r sqrtRequest) (string, error) {
		return calc.Sqrt(r.A, r.Precision)
	}))

	// Fallback: JSON 404/405 instead of the mux's plain-text responses.
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if method, ok := routes[r.URL.Path]; ok {
			w.Header().Set("Allow", method)
			writeJSON(w, http.StatusMethodNotAllowed, newErrorBody(r, "method_not_allowed",
				"this endpoint only accepts "+method))
			return
		}
		writeJSON(w, http.StatusNotFound, newErrorBody(r, "not_found", "no such endpoint"))
	})

	return withRequestID(securityHeaders(a.logRequests(a.recoverPanic(mux))))
}

func (a *api) health(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}
