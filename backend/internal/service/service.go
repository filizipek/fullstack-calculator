// Package service validates raw string input, applies policy (limits and
// defaults) and delegates the arithmetic to the domain layer.
package service

const (
	// DefaultPrecision is used when the client omits a precision.
	DefaultPrecision int32 = 16
	// MaxOperandLength is the maximum length in bytes of an operand string.
	MaxOperandLength = 256
	// MaxPowerDigits bounds digits(base) * |exponent| for Power.
	MaxPowerDigits = 10_000
)

// Service exposes one method per calculator operation. Operands and results
// are decimal strings; precision is optional (nil means DefaultPrecision).
type Service struct{}

func New() *Service { return &Service{} }

var errStub = &Error{Code: "not_implemented", Message: "stub"}

func (s *Service) Add(a, b string) (string, error)                { return "", errStub }
func (s *Service) Sub(a, b string) (string, error)                { return "", errStub }
func (s *Service) Mul(a, b string) (string, error)                { return "", errStub }
func (s *Service) Percentage(a, b string) (string, error)         { return "", errStub }
func (s *Service) Divide(a, b string, p *int) (string, error)     { return "", errStub }
func (s *Service) Power(base, exp string, p *int) (string, error) { return "", errStub }
func (s *Service) Sqrt(a string, p *int) (string, error)          { return "", errStub }
