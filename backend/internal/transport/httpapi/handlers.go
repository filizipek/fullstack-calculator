package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
)

// maxBodyBytes bounds request bodies. A valid request is well under 1 KiB
// (three fields of at most 256 characters), so this leaves ample headroom.
const maxBodyBytes = 4 << 10

type binaryRequest struct {
	A string `json:"a"`
	B string `json:"b"`
}

type divideRequest struct {
	A         string `json:"a"`
	B         string `json:"b"`
	Precision *int   `json:"precision"`
}

type powerRequest struct {
	Base      string `json:"base"`
	Exponent  string `json:"exponent"`
	Precision *int   `json:"precision"`
}

type sqrtRequest struct {
	A         string `json:"a"`
	Precision *int   `json:"precision"`
}

type resultResponse struct {
	Result string `json:"result"`
}

// handle builds a handler for one operation: decode the request into Req,
// run the computation, and write either the result or the mapped error.
func handle[Req any](a *api, compute func(Req) (string, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req Req
		if err := decodeJSON(w, r, &req); err != nil {
			a.writeError(w, r, err)
			return
		}
		result, err := compute(req)
		if err != nil {
			a.writeError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, resultResponse{Result: result})
	}
}

// decodeJSON strictly decodes exactly one JSON object from the request body.
func decodeJSON(w http.ResponseWriter, r *http.Request, dst any) error {
	r.Body = http.MaxBytesReader(w, r.Body, maxBodyBytes)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()

	if err := dec.Decode(dst); err != nil {
		return decodeError(err)
	}
	// Anything after the first value (other than whitespace) is an error.
	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			return decodeError(err)
		}
		return badRequest("request body must contain a single JSON object")
	}
	return nil
}

// decodeError turns a decoding failure into a client-facing error without
// leaking Go type names.
func decodeError(err error) *apiError {
	var (
		maxErr  *http.MaxBytesError
		typeErr *json.UnmarshalTypeError
	)
	switch {
	case errors.As(err, &maxErr):
		return &apiError{
			status:  http.StatusRequestEntityTooLarge,
			code:    "request_too_large",
			message: fmt.Sprintf("request body exceeds %d bytes", maxBodyBytes),
		}
	case errors.Is(err, io.EOF):
		return badRequest("request body must not be empty")
	case errors.As(err, &typeErr):
		if typeErr.Field == "" {
			return badRequest("request body must be a JSON object")
		}
		return badRequest(fmt.Sprintf("field %q has the wrong type", typeErr.Field))
	case strings.HasPrefix(err.Error(), "json: unknown field"):
		return badRequest(err.Error())
	default:
		return badRequest("request body is not valid JSON")
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v) // nothing useful to do if the client went away
}
