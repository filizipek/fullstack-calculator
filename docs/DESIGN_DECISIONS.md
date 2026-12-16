# Design decisions

| Area | Decision | Rationale |
|---|---|---|
| API shape | One endpoint per operation (POST /v1/add, /v1/divide, ...) | Simple, explicit contracts per operation |
| Wire format | Operands and results are decimal strings | JS/JSON floats would lose precision |
| Numerics | shopspring/decimal | Exact results (0.1 + 0.2 = 0.3) |
| Precision | Optional `precision` field; default 16, max 100 | Division and sqrt need a bounded scale |
| Rounding | Half away from zero | Matches common expectation |
| Percentage | POST /v1/percentage {a, b} = "a percent of b" | Maps to keypad % as a binary operator |
| Power | Integer exponents only, absolute exponent <= 1000; 0^negative is an error; result-size guard | Exact results and bounded cost |
| Input policy | No scientific notation; max 256 chars, checked before parsing | Prevents memory-exhaustion input |
| HTTP stack | Standard library net/http (Go 1.22+ routing) | Minimal dependencies, easy testing with httptest |
| Backend layers | domain (pure math) -> service (validation, policy) -> transport/http | Each layer testable in isolation |
| Service API | One method per operation | Explicit, easy to fake in handler tests |
| Errors | Typed service.Error with stable codes, wrapping domain sentinels | Transport depends only on service |
| Frontend | Classic keypad, logic in a pure reducer | Calculator logic testable without rendering |
| Deployment | Vite proxies /api during development and Nginx does so in Compose | One browser origin and no published backend port in Compose |
