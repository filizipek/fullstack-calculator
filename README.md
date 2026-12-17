# Full-stack Decimal Calculator

A React and TypeScript keypad builds expressions and sends each arithmetic operation to a Go JSON API. Use the buttons or type digits, parentheses, `+ - * / % ^` and a decimal point or comma. Enter or `=` evaluates, Backspace edits and Escape clears. Use the sign key for negative operands. The LCD scrolls horizontally for long results.

## Run with Docker Compose

Install Docker with Compose v2. From the repository root, run

```sh
docker compose up --build
```

Open http://localhost:3000 after the Go health check passes. No local Go or Node installation is required. Nginx serves the production React build and forwards `/api/` to the internal Go service on port 8080, removing the prefix. Only the frontend port is published, on loopback.

In a second terminal, verify the proxy and two calculations. Expect HTTP 200 with result `"0.3"` for addition and HTTP 422 with code `division_by_zero` for division by zero.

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

```sh
git clone https://github.com/filizipek/fullstack-calculator.git
cd fullstack-calculator
```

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

Open the URL printed by Vite (normally http://localhost:5173). Vite forwards `/api/*` to `http://localhost:8080` and strips `/api`. Go listens on `PORT` (1–65535, default 8080). A nonempty `HTTP_ADDR` overrides the port, for example `127.0.0.1:9090`. Set `LOG_LEVEL` to debug, info (default), warn or error, case-insensitively. `SHUTDOWN_TIMEOUT` defaults to 10s. If the port changes, update [the proxy](frontend/vite.config.ts) too. For a static deployment, serve `frontend/dist` with the same reverse proxy rule.

## REST API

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
curl http://localhost:8080/healthz
curl -H 'Content-Type: application/json' -d '{"a":"0.1","b":"0.2"}' http://localhost:8080/v1/add
# {"result":"0.3"}
curl -i -H 'Content-Type: application/json' -d '{"a":"1","b":"0"}' http://localhost:8080/v1/divide
# HTTP 422
# {"error":{"code":"division_by_zero","message":"division by zero","request_id":"..."}}
```

The API rejects malformed requests and invalid operands (400), bodies over 4 KiB (413) and unsupported calculations (422). Match `X-Request-ID` to the JSON server log when debugging. Decimal strings allow an optional leading minus and up to 256 characters total. Scientific notation is unsupported. Intermediate results passed to another operation must also fit that limit.

## Architecture and assumptions

- The pure reducer manages editing, Ans and FIX. A recursive descent parser builds a tree with token ranges. Equals closes open groups. Powers associate right to left. The sign belongs to the operand, so `-2 ^ 2` gives 4.
- A React effect evaluates the tree left to right in post-order through a Calculator interface. One request per operation keeps error order deterministic at the cost of extra round trips. AC cancels pending work. Request IDs in the reducer prevent late results from overwriting new input.
- Go HTTP handlers decode requests, the service enforces limits and the domain performs decimal math. Percentage means a percent of b. Integer exponents range from -1000 to 1000 with a result size guard. Zero to the power zero yields one.
- Optional integer precision (0–100, default 16) applies to division, square roots and negative powers. Ties round away from zero. FIX cycles through Auto, 0, 2, 4 and 8. Auto omits precision and 0 rounds to an integer. Trailing zeros are omitted.

## Known limitations

- Go's JSON decoder accepts duplicate keys in a request body. For repeated scalar fields, later values can replace earlier ones.
- The evaluator sends one API request per operation in sequence, so longer expressions take proportionally longer at similar network latency.
- Editing keys are ignored during evaluation. AC cancels the pending calculation. FIX changes apply to the next calculation.

## Verification

Run each block from the repository root.

```sh
cd backend
go vet ./...
go test ./... -race -cover -coverprofile=coverage.out
go tool cover -func=coverage.out
go tool cover -html=coverage.out -o coverage.html
```

```sh
cd frontend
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
