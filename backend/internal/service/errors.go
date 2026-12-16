package service

// Code is a stable, machine-readable identifier for a failure. The HTTP layer
// maps codes to status codes and exposes them to API clients.
type Code string

const (
	CodeInvalidOperand      Code = "invalid_operand"
	CodeOperandTooLong      Code = "operand_too_long"
	CodeInvalidPrecision    Code = "invalid_precision"
	CodeDivisionByZero      Code = "division_by_zero"
	CodeNegativeSqrt        Code = "negative_sqrt"
	CodeNonIntegerExponent  Code = "non_integer_exponent"
	CodeExponentTooLarge    Code = "exponent_too_large"
	CodeZeroToNegativePower Code = "zero_to_negative_power"
	CodeResultTooLarge      Code = "result_too_large"
	CodeInternal            Code = "internal_error"
)

// Error is the only error type the service returns. Use errors.As to obtain
// it and errors.Is to reach the wrapped domain sentinel, if any.
type Error struct {
	Code    Code
	Message string
	cause   error
}

func (e *Error) Error() string { return string(e.Code) + ": " + e.Message }

// Unwrap exposes the underlying domain error, if there is one.
func (e *Error) Unwrap() error { return e.cause }

func newError(code Code, message string, cause error) *Error {
	return &Error{Code: code, Message: message, cause: cause}
}
