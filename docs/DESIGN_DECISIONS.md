# Design decisions

## Calculator layers

```mermaid
flowchart TD
    subgraph frontend["Frontend · React + TypeScript"]
        UI["Keypad and display"] -->|Actions| State["Calculator reducer"]
        State -->|Display state| UI
        State -->|Tokens on equals| Parser["Expression parser"]
        Parser -->|Syntax tree or parse error| State
        State -->|Pending calculation| Hook["useCalculator effect"]
        Hook -->|Result or error| State
        Hook -->|Syntax tree and abort signal| Eval["Sequential evaluator"]
        Eval -->|Calculator interface| Client["HTTP client"]
    end

    Client -->|"POST /api/v1/..."| Proxy["Vite in development · Nginx in Docker"]

    subgraph backend["Backend · Go"]
        Proxy -->|"POST /v1/..."| HTTP["HTTP transport · Middleware and handlers"]
        HTTP --> Service["Service · Validation and limits"]
        Service --> Domain["Domain · Decimal arithmetic"]
    end
```

The evaluator makes one request per operation. For `2 + 3 × 4`, it requests multiplication first, then sends `2` and `12` for addition. The hook dispatches the final result to the reducer, which updates the display to `14`.

## Decisions and rationale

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
| FIX presets | Auto → 0 → 2 → 4 → 8 → Auto | Auto omits precision, using the server default of 16. Zero explicitly rounds to an integer. |
| Input during evaluation | Ignore editing keys, allow AC and FIX | AC cancels the pending request. FIX updates the next calculation while the current one keeps its precision snapshot. |
| Server configuration | `PORT` defaults to 8080 and accepts 1–65535. A nonempty `HTTP_ADDR` takes precedence, even over an invalid port. | Supports both a simple port and explicit host binding. |
| Logging and shutdown | `LOG_LEVEL` accepts debug, info (default), warn or error without regard to case. `SHUTDOWN_TIMEOUT` accepts a positive Go duration and defaults to 10s. | Operators can filter JSON logs and bound request draining. |
| Request IDs | For each request the Go middleware generates a fresh `crypto/rand.Text()` ID, sets the response header `X-Request-ID` and stores the ID in the request context. It ignores any incoming ID for correlation. | Callers cannot choose the ID used in server logs. |
| Error envelope | Go API errors include `error.request_id` alongside `code` and `message`. | Correlate a failure with its response header and structured logs. |
| Nginx proxy | In Compose, Nginx serves the React build and strips `/api/` to the upstream root via `proxy_pass http://backend:8080/`. Vite strips the same prefix during development. | The browser uses one origin. Only Nginx is published on localhost port 3000. |
