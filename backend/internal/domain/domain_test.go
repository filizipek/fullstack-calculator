package domain_test

import (
	"errors"
	"strings"
	"testing"

	"github.com/shopspring/decimal"

	"github.com/filizipek/calculator/backend/internal/domain"
)

// dec parses a decimal literal or aborts the test.
func dec(t *testing.T, s string) decimal.Decimal {
	t.Helper()
	v, err := decimal.NewFromString(s)
	if err != nil {
		t.Fatalf("bad test fixture %q: %v", s, err)
	}
	return v
}

// assertResult checks the error first (errors.Is treats nil == nil as a match)
// and, when no error is expected, the canonical string form of the result.
func assertResult(t *testing.T, got decimal.Decimal, err, wantErr error, want string) {
	t.Helper()
	if !errors.Is(err, wantErr) {
		t.Fatalf("error = %v, want %v", err, wantErr)
	}
	if wantErr != nil {
		return
	}
	if got.String() != want {
		t.Errorf("result = %s, want %s", got, want)
	}
}

type binaryCase struct{ name, a, b, want string }

func runBinary(t *testing.T, fn func(a, b decimal.Decimal) decimal.Decimal, cases []binaryCase) {
	t.Helper()
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			assertResult(t, fn(dec(t, tc.a), dec(t, tc.b)), nil, nil, tc.want)
		})
	}
}

func TestAdd(t *testing.T) {
	runBinary(t, domain.Add, []binaryCase{
		{"fractions are exact (0.1 + 0.2)", "0.1", "0.2", "0.3"},
		{"negative operand", "-5", "3", "-2"},
		{"zeros", "0", "0", "0"},
		{"beyond int64 and float64 range", "123456789012345678901234567890", "1", "123456789012345678901234567891"},
	})
}

func TestSub(t *testing.T) {
	runBinary(t, domain.Sub, []binaryCase{
		{"fractions are exact (0.3 - 0.1)", "0.3", "0.1", "0.2"},
		{"negative result", "1", "2", "-1"},
		{"equal operands", "5", "5", "0"},
	})
}

func TestMul(t *testing.T) {
	runBinary(t, domain.Mul, []binaryCase{
		{"fractions are exact (0.1 * 0.2)", "0.1", "0.2", "0.02"},
		{"negative times positive", "-3", "4", "-12"},
		{"by zero", "0", "5", "0"},
		{"decimal squares", "1.5", "1.5", "2.25"},
	})
}

func TestPercentage(t *testing.T) {
	// Percentage(a, b) means "a percent of b".
	runBinary(t, domain.Percentage, []binaryCase{
		{"15% of 200", "15", "200", "30"},
		{"50% of 80", "50", "80", "40"},
		{"fractional percent", "0.5", "200", "1"},
		{"fractional base", "12.5", "8", "1"},
		{"over 100%", "150", "10", "15"},
		{"negative percent", "-10", "50", "-5"},
		{"zero percent", "0", "5", "0"},
	})
}

func TestDiv(t *testing.T) {
	tests := []struct {
		name    string
		a, b    string
		prec    int32
		want    string
		wantErr error
	}{
		{"exact result", "10", "4", 16, "2.5", nil},
		{"non-terminating rounds down", "1", "3", 4, "0.3333", nil},
		{"non-terminating rounds up", "2", "3", 2, "0.67", nil},
		{"negative quotient", "-1", "3", 3, "-0.333", nil},
		{"tie rounds away from zero (positive)", "1", "8", 2, "0.13", nil},
		{"tie rounds away from zero (negative)", "-1", "8", 2, "-0.13", nil},
		{"precision zero rounds to integer", "7", "2", 0, "4", nil},
		{"precision zero, negative tie", "-7", "2", 0, "-4", nil},
		{"precision zero truncates small quotient", "1", "3", 0, "0", nil},
		{"decimal operands", "0.1", "0.3", 5, "0.33333", nil},
		{"zero numerator", "0", "5", 16, "0", nil},
		{"maximum precision is allowed", "1", "3", int32(domain.MaxPrecision), "0." + strings.Repeat("3", 100), nil},
		{"division by zero", "1", "0", 16, "", domain.ErrDivisionByZero},
		{"zero divided by zero", "0", "0", 16, "", domain.ErrDivisionByZero},
		{"negative precision", "1", "3", -1, "", domain.ErrInvalidPrecision},
		{"precision above maximum", "1", "3", domain.MaxPrecision + 1, "", domain.ErrInvalidPrecision},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := domain.Div(dec(t, tc.a), dec(t, tc.b), tc.prec)
			assertResult(t, got, err, tc.wantErr, tc.want)
		})
	}
}

func TestSqrt(t *testing.T) {
	tests := []struct {
		name    string
		a       string
		prec    int32
		want    string
		wantErr error
	}{
		{"perfect square", "4", 16, "2", nil},
		{"zero", "0", 16, "0", nil},
		{"fractional perfect square", "0.25", 16, "0.5", nil},
		{"small perfect square", "0.0001", 16, "0.01", nil},
		{"decimal perfect square", "6.25", 16, "2.5", nil},
		{"large perfect square", "15241578750190521", 16, "123456789", nil},
		{"irrational, 10 places", "2", 10, "1.4142135624", nil},
		{"irrational, default precision", "2", 16, "1.414213562373095", nil},
		{"precision zero rounds down", "2", 0, "1", nil},
		{"precision zero rounds up", "3", 0, "2", nil},
		{"exact tie rounds away from zero (1.5 -> 2)", "2.25", 0, "2", nil},
		{"exact tie at one place (0.25 -> 0.3)", "0.0625", 1, "0.3", nil},
		{"negative input", "-1", 16, "", domain.ErrNegativeSqrt},
		{"negative precision", "4", -1, "", domain.ErrInvalidPrecision},
		{"precision above maximum", "4", domain.MaxPrecision + 1, "", domain.ErrInvalidPrecision},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := domain.Sqrt(dec(t, tc.a), tc.prec)
			assertResult(t, got, err, tc.wantErr, tc.want)
		})
	}
}

func TestPow(t *testing.T) {
	tests := []struct {
		name     string
		base, ex string
		prec     int32
		want     string
		wantErr  error
	}{
		{"positive integer exponent", "2", "10", 16, "1024", nil},
		{"decimal base stays exact", "1.5", "2", 16, "2.25", nil},
		{"exactness beats precision", "0.1", "3", 0, "0.001", nil},
		{"negative base, odd exponent", "-2", "3", 16, "-8", nil},
		{"negative base, even exponent", "-2", "2", 16, "4", nil},
		{"exponent zero", "-5", "0", 16, "1", nil},
		{"zero to the zero is one", "0", "0", 16, "1", nil},
		{"zero base, positive exponent", "0", "5", 16, "0", nil},
		{"integer-valued decimal exponent", "3", "2.0", 16, "9", nil},
		{"negative exponent, exact", "2", "-2", 16, "0.25", nil},
		{"negative exponent, power of ten", "10", "-3", 16, "0.001", nil},
		{"negative exponent, negative base", "-2", "-3", 16, "-0.125", nil},
		{"negative exponent, rounded", "3", "-2", 4, "0.1111", nil},
		{"largest allowed exponent", "1", "1000", 16, "1", nil},
		{"largest allowed negative exponent", "1", "-1000", 16, "1", nil},
		{"exponent above cap", "2", "1001", 16, "", domain.ErrExponentTooLarge},
		{"negative exponent below cap", "2", "-1001", 16, "", domain.ErrExponentTooLarge},
		{"fractional exponent", "2", "0.5", 16, "", domain.ErrNonIntegerExponent},
		{"negative fractional exponent", "2", "-0.5", 16, "", domain.ErrNonIntegerExponent},
		{"zero to a negative power", "0", "-1", 16, "", domain.ErrZeroToNegativePower},
		{"precision above maximum", "2", "2", domain.MaxPrecision + 1, "", domain.ErrInvalidPrecision},
		{"negative precision", "2", "-1", -1, "", domain.ErrInvalidPrecision},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := domain.Pow(dec(t, tc.base), dec(t, tc.ex), tc.prec)
			assertResult(t, got, err, tc.wantErr, tc.want)
		})
	}
}
