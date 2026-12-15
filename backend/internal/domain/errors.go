package domain

import "errors"

// Sentinel errors returned by the domain layer. Callers should compare
// with errors.Is so the errors can be wrapped with extra context later.
var (
	ErrDivisionByZero      = errors.New("division by zero")
	ErrNegativeSqrt        = errors.New("square root of a negative number")
	ErrInvalidPrecision    = errors.New("precision out of range")
	ErrNonIntegerExponent  = errors.New("exponent must be an integer")
	ErrExponentTooLarge    = errors.New("exponent magnitude exceeds limit")
	ErrZeroToNegativePower = errors.New("zero cannot be raised to a negative power")
)
