// Package service validates raw string input, applies policy (limits and
// defaults) and delegates the arithmetic to the domain layer.
package service

import (
	"errors"
	"fmt"
	"regexp"

	"github.com/shopspring/decimal"

	"github.com/filizipek/calculator/backend/internal/domain"
)

const (
	// DefaultPrecision is used when the client omits a precision.
	DefaultPrecision int32 = 16
	// MaxOperandLength is the maximum length in bytes of an operand string.
	MaxOperandLength = 256
	// MaxPowerDigits bounds digits(base) * |exponent| for Power. It is an
	// estimate of the size of the result, computed before doing any work.
	MaxPowerDigits = 10_000
)

var (
	// operandPattern is the only accepted number syntax: an optional minus
	// sign, digits, and an optional fractional part. No exponent notation.
	operandPattern = regexp.MustCompile(`^-?[0-9]+(\.[0-9]+)?$`)
	maxExponent    = decimal.NewFromInt(domain.MaxExponent)
)

// domainErrors is the single place where domain sentinels are translated to
// the service's public error codes.
var domainErrors = []struct {
	sentinel error
	code     Code
}{
	{domain.ErrDivisionByZero, CodeDivisionByZero},
	{domain.ErrNegativeSqrt, CodeNegativeSqrt},
	{domain.ErrInvalidPrecision, CodeInvalidPrecision},
	{domain.ErrNonIntegerExponent, CodeNonIntegerExponent},
	{domain.ErrExponentTooLarge, CodeExponentTooLarge},
	{domain.ErrZeroToNegativePower, CodeZeroToNegativePower},
}

// Service exposes one method per calculator operation. Operands and results
// are decimal strings; precision is optional (nil means DefaultPrecision).
type Service struct{}

func New() *Service { return &Service{} }

func (s *Service) Add(a, b string) (string, error)        { return binary(a, b, domain.Add) }
func (s *Service) Sub(a, b string) (string, error)        { return binary(a, b, domain.Sub) }
func (s *Service) Mul(a, b string) (string, error)        { return binary(a, b, domain.Mul) }
func (s *Service) Percentage(a, b string) (string, error) { return binary(a, b, domain.Percentage) }

// Divide returns a / b rounded to precision decimal places.
func (s *Service) Divide(a, b string, precision *int) (string, error) {
	x, y, err := parseOperands(a, b)
	if err != nil {
		return "", err
	}
	prec, err := resolvePrecision(precision)
	if err != nil {
		return "", err
	}
	res, err := domain.Div(x, y, prec)
	if err != nil {
		return "", fromDomain(err)
	}
	return res.String(), nil
}

// Sqrt returns the square root of a rounded to precision decimal places.
func (s *Service) Sqrt(a string, precision *int) (string, error) {
	x, err := parseOperand(a)
	if err != nil {
		return "", err
	}
	prec, err := resolvePrecision(precision)
	if err != nil {
		return "", err
	}
	res, err := domain.Sqrt(x, prec)
	if err != nil {
		return "", fromDomain(err)
	}
	return res.String(), nil
}

// Power returns base raised to an integer exponent.
func (s *Service) Power(base, exp string, precision *int) (string, error) {
	b, e, err := parseOperands(base, exp)
	if err != nil {
		return "", err
	}
	prec, err := resolvePrecision(precision)
	if err != nil {
		return "", err
	}
	if err := guardPowerSize(base, e); err != nil {
		return "", err
	}
	res, err := domain.Pow(b, e, prec)
	if err != nil {
		return "", fromDomain(err)
	}
	return res.String(), nil
}

// binary runs an operation that cannot fail once its operands are valid.
func binary(a, b string, op func(x, y decimal.Decimal) decimal.Decimal) (string, error) {
	x, y, err := parseOperands(a, b)
	if err != nil {
		return "", err
	}
	return op(x, y).String(), nil
}

// parseOperand validates before parsing: length first (cheapest, and it
// bounds all later work), then syntax, then conversion.
func parseOperand(s string) (decimal.Decimal, error) {
	if len(s) > MaxOperandLength {
		return decimal.Zero, newError(CodeOperandTooLong,
			fmt.Sprintf("operand exceeds %d characters", MaxOperandLength), nil)
	}
	if !operandPattern.MatchString(s) {
		return decimal.Zero, newError(CodeInvalidOperand,
			"operand must be a plain decimal number such as -12.5", nil)
	}
	d, err := decimal.NewFromString(s)
	if err != nil {
		return decimal.Zero, newError(CodeInvalidOperand, "operand could not be parsed", err)
	}
	return d, nil
}

func parseOperands(a, b string) (decimal.Decimal, decimal.Decimal, error) {
	x, err := parseOperand(a)
	if err != nil {
		return decimal.Zero, decimal.Zero, err
	}
	y, err := parseOperand(b)
	if err != nil {
		return decimal.Zero, decimal.Zero, err
	}
	return x, y, nil
}

// resolvePrecision applies the default. The range is checked on the plain int
// so that huge values cannot overflow the int32 used by the domain layer.
func resolvePrecision(p *int) (int32, error) {
	if p == nil {
		return DefaultPrecision, nil
	}
	if *p < 0 || *p > int(domain.MaxPrecision) {
		return 0, newError(CodeInvalidPrecision,
			fmt.Sprintf("precision must be between 0 and %d", domain.MaxPrecision),
			domain.ErrInvalidPrecision)
	}
	return int32(*p), nil
}

// guardPowerSize rejects requests whose result would be huge. The estimate is
// the number of digit characters in the base times |exponent|, which also
// bounds the scale of fractional bases. It only applies to exponents the
// domain would accept, so more specific domain errors are reported first.
func guardPowerSize(base string, exp decimal.Decimal) error {
	abs := exp.Abs()
	if !exp.IsInteger() || abs.Cmp(maxExponent) > 0 {
		return nil
	}
	if digitCount(base)*abs.IntPart() > MaxPowerDigits {
		return newError(CodeResultTooLarge,
			fmt.Sprintf("result would exceed the size limit of about %d digits", MaxPowerDigits), nil)
	}
	return nil
}

func digitCount(s string) int64 {
	var n int64
	for i := 0; i < len(s); i++ {
		if s[i] >= '0' && s[i] <= '9' {
			n++
		}
	}
	return n
}

// fromDomain translates a domain error into a service error. Unknown errors
// become internal_error so no raw error ever crosses the boundary.
func fromDomain(err error) error {
	for _, m := range domainErrors {
		if errors.Is(err, m.sentinel) {
			return newError(m.code, m.sentinel.Error(), err)
		}
	}
	return newError(CodeInternal, "unexpected internal error", err)
}
