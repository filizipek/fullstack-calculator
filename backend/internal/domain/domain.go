// Package domain contains the pure decimal arithmetic of the calculator.
// It performs no I/O and knows nothing about HTTP or JSON.
package domain

import (
	"math/big"

	"github.com/shopspring/decimal"
)

const (
	// MaxPrecision is the largest number of decimal places an operation may request.
	MaxPrecision int32 = 100
	// MaxExponent bounds |exponent| in Pow to keep computation cost predictable.
	MaxExponent int64 = 1000
)

var (
	one     = decimal.NewFromInt(1)
	ten     = big.NewInt(10)
	maxExpD = decimal.NewFromInt(MaxExponent)
)

// Add returns a + b exactly.
func Add(a, b decimal.Decimal) decimal.Decimal { return a.Add(b) }

// Sub returns a - b exactly.
func Sub(a, b decimal.Decimal) decimal.Decimal { return a.Sub(b) }

// Mul returns a * b exactly.
func Mul(a, b decimal.Decimal) decimal.Decimal { return a.Mul(b) }

// Percentage returns a percent of b (a * b / 100) exactly. Dividing by 100
// is a decimal shift, so no rounding is ever involved.
func Percentage(a, b decimal.Decimal) decimal.Decimal {
	return a.Mul(b).Shift(-2)
}

// Div returns a / b rounded half away from zero to precision decimal places.
func Div(a, b decimal.Decimal, precision int32) (decimal.Decimal, error) {
	if err := validatePrecision(precision); err != nil {
		return decimal.Zero, err
	}
	if b.IsZero() {
		return decimal.Zero, ErrDivisionByZero
	}
	return a.DivRound(b, precision), nil
}

// Sqrt returns the square root of a, correctly rounded half away from zero
// to precision decimal places. It uses integer arithmetic only, so exact
// ties (for example sqrt(2.25) at precision 0) are rounded deterministically
// instead of depending on an approximation.
func Sqrt(a decimal.Decimal, precision int32) (decimal.Decimal, error) {
	if err := validatePrecision(precision); err != nil {
		return decimal.Zero, err
	}
	if a.IsNegative() {
		return decimal.Zero, ErrNegativeSqrt
	}
	if a.IsZero() {
		return decimal.Zero, nil
	}

	// Write a = m * 10^e and scale so the result is an integer count of
	// 10^-precision units: x = a * 10^(2*precision) = n/d, with n and d integers.
	k := int64(a.Exponent()) + 2*int64(precision)
	n := a.Coefficient()
	d := big.NewInt(1)
	if k >= 0 {
		n.Mul(n, pow10(k))
	} else {
		d = pow10(-k)
	}

	// q = floor(sqrt(x)) = isqrt(floor(x)).
	q := new(big.Int).Quo(n, d)
	q.Sqrt(q)

	// Round half up (inputs are non-negative): the result is q+1 exactly when
	// sqrt(x) >= q + 1/2, i.e. 4n >= d * (2q+1)^2. Everything stays in integers.
	twoQPlusOne := new(big.Int).Lsh(q, 1)
	twoQPlusOne.Add(twoQPlusOne, big.NewInt(1))
	lhs := new(big.Int).Lsh(n, 2)
	rhs := new(big.Int).Mul(twoQPlusOne, twoQPlusOne)
	rhs.Mul(rhs, d)
	if lhs.Cmp(rhs) >= 0 {
		q.Add(q, big.NewInt(1))
	}

	return decimal.NewFromBigInt(q, -precision), nil
}

// Pow returns base raised to an integer exponent with |exp| <= MaxExponent.
// Non-negative exponents are computed exactly by repeated squaring. For
// negative exponents the result is 1 / base^|exp|, rounded half away from
// zero to precision decimal places. By convention 0^0 = 1.
func Pow(base, exp decimal.Decimal, precision int32) (decimal.Decimal, error) {
	if err := validatePrecision(precision); err != nil {
		return decimal.Zero, err
	}
	if !exp.IsInteger() {
		return decimal.Zero, ErrNonIntegerExponent
	}
	if exp.Abs().Cmp(maxExpD) > 0 {
		return decimal.Zero, ErrExponentTooLarge
	}
	if base.IsZero() && exp.IsNegative() {
		return decimal.Zero, ErrZeroToNegativePower
	}

	e := exp.IntPart() // safe: |exp| <= MaxExponent
	if e >= 0 {
		return powUint(base, uint64(e)), nil
	}
	return one.DivRound(powUint(base, uint64(-e)), precision), nil
}

// powUint computes base^n exactly using exponentiation by squaring.
func powUint(base decimal.Decimal, n uint64) decimal.Decimal {
	result := one
	for n > 0 {
		if n&1 == 1 {
			result = result.Mul(base)
		}
		n >>= 1
		if n > 0 {
			base = base.Mul(base)
		}
	}
	return result
}

func pow10(n int64) *big.Int {
	return new(big.Int).Exp(ten, big.NewInt(n), nil)
}

func validatePrecision(p int32) error {
	if p < 0 || p > MaxPrecision {
		return ErrInvalidPrecision
	}
	return nil
}
