# Full-Stack Decimal Calculator

A React and TypeScript calculator backed by a Go REST API. The browser parses expressions and sends each operation to Go as decimal strings, so `0.1 + 0.2` gives exactly `0.3`.

## Quick start

```sh
git clone https://github.com/filizipek/fullstack-calculator.git
cd fullstack-calculator
```

Choose [Docker Compose](#run-with-docker-compose) for a single command or [local development](#run-locally-without-docker) to run Go and Vite separately.

## Run with Docker Compose

With Docker and Compose v2 installed, run this from the repository root.

```sh
docker compose up --build
```

Open **[http://localhost:3000](http://localhost:3000)** once both services are healthy. Only Nginx is published on the host. It serves the React build and forwards `/api/` requests to Go. Docker builds both services, so you can skip installing Go and Node.js locally.

In a second terminal, check the proxy. Expect `{"status":"ok"}`, then HTTP 200 with `{"result":"0.3"}`, then HTTP 422 with error code `division_by_zero`.

```sh
curl http://localhost:3000/api/healthz
curl -i -H 'Content-Type: application/json' -d '{"a":"0.1","b":"0.2"}' http://localhost:3000/api/v1/add
curl -i -H 'Content-Type: application/json' -d '{"a":"1","b":"0"}' http://localhost:3000/api/v1/divide
```

Press Ctrl+C to stop the foreground stack. To stop and remove its containers and network, run the following from the repository root.

```sh
docker compose down
```

## Run locally without Docker

Use Go 1.27.5 or later (see [go.mod](backend/go.mod)) and Node.js 22.22.2+ on the 22.x line, 24.15+ on the 24.x line, or 26+ with npm. Tested with Go 1.27.5 and Node 22.24.0. No API keys or database are required.

In one terminal, from the repository root, run

```sh
cd backend
go mod download
go run ./cmd/server
```

In a second terminal, from the repository root, run

```sh
cd frontend
npm ci
npm run dev
```

Open the URL printed by Vite (usually [http://localhost:5173](http://localhost:5173)). Vite strips the `/api` prefix and forwards requests to `http://localhost:8080`. If you change the backend address, update the [Vite proxy target](frontend/vite.config.ts) too.

### Go server settings

| Variable | Default | Accepted values |
|---|---|---|
| `PORT` | `8080` | Integer from 1 to 65535 |
| `HTTP_ADDR` | Unset | A listen address such as `127.0.0.1:9090`. Overrides `PORT` when set. |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error`, case-insensitive |
| `SHUTDOWN_TIMEOUT` | `10s` | Positive Go duration for in-flight requests to finish |

## Using the calculator

Try `2 + 3 * 4` and press Enter to get `14`. Then try `(2 + 3) * 4` to get `20`.

- Use the keypad or type digits, operators and parentheses. A period or comma enters a decimal point.
- Press Enter or `=` to calculate, Backspace to edit, or Escape to clear. Use `(−)` for a negative operand.
- **Ans** recalls the last successful result, even after AC. **FIX** cycles through Auto, 0, 2, 4 and 8 decimal places.
- Scroll the LCD horizontally to read long values. An underline marks a failing operation and a caret marks a missing operand at the end.

## REST API

The routes below are relative to `http://localhost:8080` for local Go or `http://localhost:3000/api` for Docker.

`GET /healthz` returns `{"status":"ok"}`. Send JSON to the following POST routes. Operands and results are decimal strings to preserve decimal precision across JavaScript and Go.

| Route | Example body | Result |
|---|---|---|
| /v1/add | `{"a":"0.1","b":"0.2"}` | `"0.3"` |
| /v1/subtract | `{"a":"5","b":"2"}` | `"3"` |
| /v1/multiply | `{"a":"3","b":"4"}` | `"12"` |
| /v1/divide | `{"a":"1","b":"3","precision":4}` | `"0.3333"` |
| /v1/power | `{"base":"2","exponent":"-3"}` | `"0.125"` |
| /v1/sqrt | `{"a":"2","precision":2}` | `"1.41"` |
| /v1/percentage | `{"a":"15","b":"200"}` | `"30"` |

```sh
# For Docker, set BASE=http://localhost:3000/api instead.
BASE=http://localhost:8080
curl "$BASE/healthz"
curl -H 'Content-Type: application/json' -d '{"a":"0.1","b":"0.2"}' "$BASE/v1/add"
# {"result":"0.3"}
curl -i -H 'Content-Type: application/json' -d '{"a":"1","b":"0"}' "$BASE/v1/divide"
# HTTP 422
# {"error":{"code":"division_by_zero","message":"division by zero","request_id":"..."}}
```

Use plain decimal strings with an optional leading minus sign. The 256-character limit includes the sign and decimal point. Scientific notation is unsupported. Intermediate results used as operands must also fit this limit.

### API error codes

HTTP 400 means the input itself is invalid. HTTP 422 means the input is well formed but the operation is undefined or exceeds a calculation limit.

| Status | Codes |
|---|---|
| 400 | `invalid_request`, `invalid_operand`, `operand_too_long`, `invalid_precision` |
| 404 | `not_found` |
| 405 | `method_not_allowed` |
| 413 | `request_too_large` |
| 422 | `division_by_zero`, `negative_sqrt`, `non_integer_exponent`, `exponent_too_large`, `zero_to_negative_power`, `result_too_large` |
| 500 | `internal_error` |
| 502, 503, 504 (Nginx) | `service_unavailable` |

Go limits request bodies to 4 KiB. Match `error.request_id` or the `X-Request-ID` response header to the server log. Nginx rejects bodies over 8 KiB before they reach Go. Errors generated by Nginx have no Go request ID.

## Project structure

```text
backend/cmd/server/          Configuration, startup and graceful shutdown
backend/internal/
  domain/                    Decimal arithmetic
  service/                   Validation, defaults and calculation limits
  transport/httpapi/         Routes, JSON handlers and middleware
frontend/src/
  engine/                    Expression parser, syntax tree and evaluator
  state/                     Calculator reducer
  api/                       HTTP client and error messages
  hooks/                     Keyboard handling and cancellation
  components/                Keypad, LCD and styles
docs/                        Design notes, coverage reports and AI prompts
```

## Architecture and assumptions

- The pure reducer manages editing, Ans and FIX. A recursive descent parser builds a tree with token ranges. Equals closes open groups. Powers associate right to left. The sign belongs to the operand, so `-2 ^ 2` gives 4.
- A React effect evaluates the tree left to right in post-order through a Calculator interface. One request per operation keeps error order deterministic at the cost of extra round trips. AC cancels pending work. Request IDs in the reducer prevent late results from overwriting new input.
- Go HTTP handlers decode requests, the service enforces limits and the domain performs decimal math. Percentage means a percent of b. Integer exponents range from -1000 to 1000 with a result size guard. Zero to the power zero yields one.
- Optional integer precision (0–100, default 16) applies to division, square roots and negative powers. Ties round away from zero. Auto omits precision and 0 rounds to an integer. Trailing zeros are omitted.

## Known limitations

- Go's JSON decoder accepts duplicate keys in a request body. For repeated scalar fields, later values can replace earlier ones.
- The evaluator sends one API request per operation in sequence, so longer expressions take proportionally longer at similar network latency.
- Editing keys are ignored during evaluation. AC cancels the pending calculation. FIX changes apply to the next calculation.

## Verification

Use the local Go and Node.js versions listed above. Run each block from the repository root.

```sh
cd backend
go vet ./...
go test ./... -race -cover -coverprofile=coverage.out
go tool cover -func=coverage.out
go tool cover -html=coverage.out -o coverage.html
```

```sh
cd frontend
npm ci
npm test
npx tsc -p tsconfig.app.json --noEmit
npx tsc -p tsconfig.node.json --noEmit
npm run lint
npm run coverage
npm run build
```

Vitest writes HTML to `frontend/coverage/index.html`. See the saved [frontend report](docs/reports/frontend.txt), [Go report](docs/reports/backend.txt), [design notes](docs/DESIGN_DECISIONS.md) and [AI prompts](docs/PROMPTS.md).

## Test coverage

Measured at `8b30cab3b11de0bda2482efaca48e722a3685749` with the commands above. Go passed 34 top-level tests and 492 subtests across four packages. Vitest passed 176 tests across seven files.

| Go package | Statement coverage |
|---|---:|
| cmd/server | 74.5% |
| internal/domain | 100.0% |
| internal/service | 96.2% |
| internal/transport/httpapi | 95.0% |
| **Total** | **92.8%** |

| Frontend statements | Branches | Functions | Lines |
|---:|---:|---:|---:|
| 95.25% | 92.52% | 100% | 97.89% |
