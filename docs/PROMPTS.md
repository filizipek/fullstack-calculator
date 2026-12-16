# Prompts used

AI tooling: Claude (chat). The work was done step by step, with an
architecture question asked and answered before each design decision.

1. Initial prompt: the full assignment text, plus "ask me questions whenever
   there is an architectural design of the system".
2. Answers to the architecture questions (API shape, HTTP stack, numeric
   precision, wire format, division precision, optional operations,
   percentage semantics, layering, frontend model, deployment).
3. Domain edge cases: precision 16/100, rounding half away from zero,
   integer exponents with a cap of 1000.
4. Input policy: no scientific notation, 256-character limit.
5. Service layer: one method per operation, typed errors, Pow size guard.

(Append further prompts here as the work continues.)
