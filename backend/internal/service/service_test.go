package service_test

import (
	"errors"
	"math"
	"strings"
	"testing"

	"github.com/filizipek/calculator/backend/internal/domain"
	"github.com/filizipek/calculator/backend/internal/service"
)

func ptr(i int) *int { return &i }

// requireCode fails unless err is a *service.Error with the wanted code.
func requireCode(t *testing.T, err error, want service.Code) {
	t.Helper()
	var svcErr *service.Error
	if !errors.As(err, &svcErr) {
		t.Fatalf("error = %v (%T), want *service.Error with code %q", err, err, want)
	}
	if svcErr.Code != want {
		t.Fatalf("code = %q, want %q (message: %s)", svcErr.Code, want, svcErr.Message)
	}
	if svcErr.Message == "" {
		t.Errorf("error %q has an empty message", want)
	}
}

func requireValue(t *testing.T, got string, err error, want string) {
	t.Helper()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if got != want {
		t.Errorf("result = %q, want %q", got, want)
	}
}

// --- Operand validation -----------------------------------------------------

var badOperands = []struct {
	name string
	in   string
	code service.Code
}{
	{"empty", "", service.CodeInvalidOperand},
	{"leading space", " 1", service.CodeInvalidOperand},
	{"trailing space", "1 ", service.CodeInvalidOperand},
	{"trailing newline", "1\n", service.CodeInvalidOperand},
	{"plus sign", "+1", service.CodeInvalidOperand},
	{"no leading digit", ".5", service.CodeInvalidOperand},
	{"no trailing digit", "5.", service.CodeInvalidOperand},
	{"lone minus", "-", service.CodeInvalidOperand},
	{"double minus", "--1", service.CodeInvalidOperand},
	{"two decimal points", "1.2.3", service.CodeInvalidOperand},
	{"scientific notation", "1e5", service.CodeInvalidOperand},
	{"scientific notation, upper case", "1E5", service.CodeInvalidOperand},
	{"scientific notation, negative exponent", "1e-5", service.CodeInvalidOperand},
	{"scientific notation, huge exponent", "1e999999999", service.CodeInvalidOperand},
	{"NaN", "NaN", service.CodeInvalidOperand},
	{"Inf", "Inf", service.CodeInvalidOperand},
	{"hexadecimal", "0x10", service.CodeInvalidOperand},
	{"thousands separator", "1,000", service.CodeInvalidOperand},
	{"letters", "abc", service.CodeInvalidOperand},
	{"non-ASCII digits", "١٢٣", service.CodeInvalidOperand},
	{"257 digits", strings.Repeat("9", 257), service.CodeOperandTooLong},
	{"length is checked before format", strings.Repeat("x", 257), service.CodeOperandTooLong},
}

// operandSlots invokes every operation with the given operand in every operand
// position, using a harmless value for the others.
func operandSlots(s *service.Service) map[string]func(x string) error {
	return map[string]func(string) error{
		"Add/a":        func(x string) error { _, err := s.Add(x, "1"); return err },
		"Add/b":        func(x string) error { _, err := s.Add("1", x); return err },
		"Sub/a":        func(x string) error { _, err := s.Sub(x, "1"); return err },
		"Sub/b":        func(x string) error { _, err := s.Sub("1", x); return err },
		"Mul/a":        func(x string) error { _, err := s.Mul(x, "1"); return err },
		"Mul/b":        func(x string) error { _, err := s.Mul("1", x); return err },
		"Percentage/a": func(x string) error { _, err := s.Percentage(x, "1"); return err },
		"Percentage/b": func(x string) error { _, err := s.Percentage("1", x); return err },
		"Divide/a":     func(x string) error { _, err := s.Divide(x, "1", nil); return err },
		"Divide/b":     func(x string) error { _, err := s.Divide("1", x, nil); return err },
		"Power/base":   func(x string) error { _, err := s.Power(x, "2", nil); return err },
		"Power/exp":    func(x string) error { _, err := s.Power("2", x, nil); return err },
		"Sqrt/a":       func(x string) error { _, err := s.Sqrt(x, nil); return err },
	}
}

func TestOperandValidation(t *testing.T) {
	s := service.New()
	for slot, call := range operandSlots(s) {
		for _, bad := range badOperands {
			t.Run(slot+"/"+bad.name, func(t *testing.T) {
				requireCode(t, call(bad.in), bad.code)
			})
		}
	}
}

func TestValidOperandsAreAccepted(t *testing.T) {
	s := service.New()
	tests := []struct{ name, in, want string }{
		{"negative decimal", "-12.5", "-12.5"},
		{"zero", "0", "0"},
		{"negative zero", "-0", "0"},
		{"leading zeros", "007", "7"},
		{"trailing zeros", "3.1400", "3.14"},
		{"zero with fraction", "0.000", "0"},
		{"256 characters", strings.Repeat("9", 256), strings.Repeat("9", 256)},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := s.Add(tc.in, "0")
			requireValue(t, got, err, tc.want)
		})
	}
}

func TestValidationHappensBeforePrecisionAndDomainChecks(t *testing.T) {
	s := service.New()
	_, err := s.Divide("x", "1", ptr(-1))
	requireCode(t, err, service.CodeInvalidOperand)
	_, err = s.Divide("x", "0", nil)
	requireCode(t, err, service.CodeInvalidOperand)
	_, err = s.Divide("1", "0", ptr(-1))
	requireCode(t, err, service.CodeInvalidPrecision)
}

// --- Exact arithmetic ---------------------------------------------------------

func TestExactArithmetic(t *testing.T) {
	s := service.New()
	tests := []struct {
		name string
		op   func(a, b string) (string, error)
		a, b string
		want string
	}{
		{"add fractions", s.Add, "0.1", "0.2", "0.3"},
		{"add negative", s.Add, "-5", "3", "-2"},
		{"add beyond 256 digits", s.Add, strings.Repeat("9", 256), "1", "1" + strings.Repeat("0", 256)},
		{"subtract fractions", s.Sub, "0.3", "0.1", "0.2"},
		{"subtract to negative", s.Sub, "1", "2", "-1"},
		{"multiply fractions", s.Mul, "0.1", "0.2", "0.02"},
		{"multiply by zero", s.Mul, "-7", "0", "0"},
		{"percentage of a number", s.Percentage, "15", "200", "30"},
		{"fractional percentage", s.Percentage, "0.5", "200", "1"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := tc.op(tc.a, tc.b)
			requireValue(t, got, err, tc.want)
		})
	}
}

// --- Divide ---------------------------------------------------------------------

func TestDivide(t *testing.T) {
	s := service.New()
	tests := []struct {
		name string
		a, b string
		prec *int
		want string
	}{
		{"exact", "10", "4", nil, "2.5"},
		{"default precision is 16", "1", "3", nil, "0." + strings.Repeat("3", 16)},
		{"explicit precision", "1", "3", ptr(4), "0.3333"},
		{"precision zero is honoured, not defaulted", "2", "3", ptr(0), "1"},
		{"maximum precision", "1", "3", ptr(100), "0." + strings.Repeat("3", 100)},
		{"ties round away from zero", "-1", "8", ptr(2), "-0.13"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := s.Divide(tc.a, tc.b, tc.prec)
			requireValue(t, got, err, tc.want)
		})
	}
}

func TestDivideErrors(t *testing.T) {
	s := service.New()
	tests := []struct {
		name string
		a, b string
		prec *int
		code service.Code
	}{
		{"division by zero", "1", "0", nil, service.CodeDivisionByZero},
		{"zero by zero", "0", "0", nil, service.CodeDivisionByZero},
		{"negative precision", "1", "3", ptr(-1), service.CodeInvalidPrecision},
		{"precision above maximum", "1", "3", ptr(101), service.CodeInvalidPrecision},
		{"precision beyond int32", "1", "3", ptr(math.MaxInt), service.CodeInvalidPrecision},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			_, err := s.Divide(tc.a, tc.b, tc.prec)
			requireCode(t, err, tc.code)
		})
	}
}

// --- Sqrt -------------------------------------------------------------------------

func TestSqrt(t *testing.T) {
	s := service.New()
	tests := []struct {
		name string
		a    string
		prec *int
		want string
	}{
		{"perfect square", "4", nil, "2"},
		{"irrational, default precision", "2", nil, "1.414213562373095"},
		{"irrational, explicit precision", "2", ptr(10), "1.4142135624"},
		{"precision zero is honoured", "3", ptr(0), "2"},
		{"zero", "0", nil, "0"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := s.Sqrt(tc.a, tc.prec)
			requireValue(t, got, err, tc.want)
		})
	}
}

func TestSqrtErrors(t *testing.T) {
	s := service.New()
	_, err := s.Sqrt("-1", nil)
	requireCode(t, err, service.CodeNegativeSqrt)
	_, err = s.Sqrt("4", ptr(101))
	requireCode(t, err, service.CodeInvalidPrecision)
	_, err = s.Sqrt("4", ptr(-1))
	requireCode(t, err, service.CodeInvalidPrecision)
}

// --- Power ------------------------------------------------------------------------

func TestPower(t *testing.T) {
	s := service.New()
	tests := []struct {
		name      string
		base, exp string
		prec      *int
		want      string
	}{
		{"positive exponent", "2", "10", nil, "1024"},
		{"negative exponent, exact", "2", "-2", nil, "0.25"},
		{"negative exponent, explicit precision", "3", "-2", ptr(4), "0.1111"},
		{"negative exponent, default precision", "3", "-2", nil, "0." + strings.Repeat("1", 16)},
		{"exponent zero", "-5", "0", nil, "1"},
		{"integer-valued decimal exponent", "3", "2.0", nil, "9"},
		{"result exactly at the size limit is allowed", "1000000000", "1000", nil, "1" + strings.Repeat("0", 9000)},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := s.Power(tc.base, tc.exp, tc.prec)
			requireValue(t, got, err, tc.want)
		})
	}
}

func TestPowerErrors(t *testing.T) {
	s := service.New()
	tests := []struct {
		name      string
		base, exp string
		prec      *int
		code      service.Code
	}{
		{"fractional exponent", "2", "0.5", nil, service.CodeNonIntegerExponent},
		{"exponent above cap", "2", "1001", nil, service.CodeExponentTooLarge},
		{"exponent below negative cap", "2", "-1001", nil, service.CodeExponentTooLarge},
		{"zero to a negative power", "0", "-1", nil, service.CodeZeroToNegativePower},
		{"precision above maximum", "2", "2", ptr(101), service.CodeInvalidPrecision},
		{"result too large", "12345678901", "1000", nil, service.CodeResultTooLarge},
		{"result too large, negative exponent", "12345678901", "-1000", nil, service.CodeResultTooLarge},
		// The size guard only applies to exponents the domain would accept, so
		// the more specific domain error is reported instead.
		{"large base, exponent above cap", "12345678901", "1001", nil, service.CodeExponentTooLarge},
		{"large base, fractional exponent", "12345678901", "0.5", nil, service.CodeNonIntegerExponent},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			_, err := s.Power(tc.base, tc.exp, tc.prec)
			requireCode(t, err, tc.code)
		})
	}
}

// --- Error wrapping ----------------------------------------------------------------

func TestErrorsWrapDomainSentinels(t *testing.T) {
	s := service.New()
	tests := []struct {
		name     string
		call     func() error
		sentinel error
	}{
		{"division by zero", func() error { _, err := s.Divide("1", "0", nil); return err }, domain.ErrDivisionByZero},
		{"negative sqrt", func() error { _, err := s.Sqrt("-1", nil); return err }, domain.ErrNegativeSqrt},
		{"non-integer exponent", func() error { _, err := s.Power("2", "0.5", nil); return err }, domain.ErrNonIntegerExponent},
		{"exponent too large", func() error { _, err := s.Power("2", "1001", nil); return err }, domain.ErrExponentTooLarge},
		{"zero to negative power", func() error { _, err := s.Power("0", "-1", nil); return err }, domain.ErrZeroToNegativePower},
		{"invalid precision", func() error { _, err := s.Divide("1", "3", ptr(101)); return err }, domain.ErrInvalidPrecision},
		{"precision beyond int32", func() error { _, err := s.Divide("1", "3", ptr(math.MaxInt)); return err }, domain.ErrInvalidPrecision},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if err := tc.call(); !errors.Is(err, tc.sentinel) {
				t.Fatalf("errors.Is(%v, %v) = false, want true", err, tc.sentinel)
			}
		})
	}
}
