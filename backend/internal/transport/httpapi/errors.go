package httpapi

import (
	"errors"
	"net/http"

	"github.com/filizipek/calculator/backend/internal/service"
)

// apiError is a failure that originates in the transport layer itself.
type apiError struct {
	status  int
	code    string
	message string
}

func (e *apiError) Error() string { return e.message }

func badRequest(message string) *apiError {
	return &apiError{status: http.StatusBadRequest, code: "invalid_request", message: message}
}

// errorBody is the JSON envelope for every error response.
type errorBody struct {
	Error errorDetail `json:"error"`
}

type errorDetail struct {
	Code      string `json:"code"`
	Message   string `json:"message"`
	RequestID string `json:"request_id"`
}

func newErrorBody(r *http.Request, code, message string) errorBody {
	return errorBody{Error: errorDetail{Code: code, Message: message, RequestID: requestID(r)}}
}

// statusByCode is the single place where service error codes meet HTTP.
// 400: the input itself is unacceptable. 422: well-formed input that cannot
// be computed (mathematically impossible or beyond policy limits).
// Codes missing from this table are treated as internal errors.
var statusByCode = map[service.Code]int{
	service.CodeInvalidOperand:      http.StatusBadRequest,
	service.CodeOperandTooLong:      http.StatusBadRequest,
	service.CodeInvalidPrecision:    http.StatusBadRequest,
	service.CodeDivisionByZero:      http.StatusUnprocessableEntity,
	service.CodeNegativeSqrt:        http.StatusUnprocessableEntity,
	service.CodeNonIntegerExponent:  http.StatusUnprocessableEntity,
	service.CodeExponentTooLarge:    http.StatusUnprocessableEntity,
	service.CodeZeroToNegativePower: http.StatusUnprocessableEntity,
	service.CodeResultTooLarge:      http.StatusUnprocessableEntity,
}

func (a *api) writeError(w http.ResponseWriter, r *http.Request, err error) {
	var apiErr *apiError
	var svcErr *service.Error
	switch {
	case errors.As(err, &apiErr):
		writeJSON(w, apiErr.status, newErrorBody(r, apiErr.code, apiErr.message))
	case errors.As(err, &svcErr):
		status, known := statusByCode[svcErr.Code]
		if !known {
			a.internalError(w, r, err)
			return
		}
		writeJSON(w, status, newErrorBody(r, string(svcErr.Code), svcErr.Message))
	default:
		a.internalError(w, r, err)
	}
}

// internalError logs the real cause and returns a generic message, so
// internals are never exposed to clients.
func (a *api) internalError(w http.ResponseWriter, r *http.Request, err error) {
	a.logger.Error("internal error", "request_id", requestID(r), "error", err)
	writeInternalError(w, r)
}

func writeInternalError(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusInternalServerError,
		newErrorBody(r, string(service.CodeInternal), "internal server error"))
}
