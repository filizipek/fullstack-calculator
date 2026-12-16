// @vitest-environment node
import { delay, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { CalculatorError, type Calculator } from '../engine/calculator';
import { createHttpCalculator } from './httpCalculator';

const BASE = 'http://calc.test/api';
const server = setupServer();

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  vi.unstubAllGlobals();
});
afterAll(() => server.close());

// Created BEFORE server.listen() on purpose: the adapter must look up fetch at call time.
const calc = createHttpCalculator({ baseUrl: BASE });

interface Seen {
  method: string;
  contentType: string | null;
  body: unknown;
}

function reply(path: string, status: number, payload: Record<string, unknown>): Seen[] {
  const seen: Seen[] = [];
  server.use(
    http.post(`${BASE}${path}`, async ({ request }) => {
      seen.push({
        method: request.method,
        contentType: request.headers.get('content-type'),
        body: await request.json(),
      });
      return HttpResponse.json(payload, { status });
    }),
  );
  return seen;
}

function respondWith(response: () => Response) {
  server.use(http.post(`${BASE}/v1/add`, () => response()));
}

const hang = () =>
  server.use(
    http.post(`${BASE}/v1/add`, async () => {
      await delay('infinite');
      return HttpResponse.json({ result: '3' });
    }),
  );

const failure = (promise: Promise<unknown>) => promise.catch((e: unknown) => e);

describe('requests', () => {
  const requests: Array<[string, (c: Calculator) => Promise<string>, string, unknown]> = [
    ['add', (c) => c.add('0.1', '0.2'), '/v1/add', { a: '0.1', b: '0.2' }],
    ['subtract', (c) => c.subtract('5', '-3'), '/v1/subtract', { a: '5', b: '-3' }],
    ['multiply', (c) => c.multiply('4', '2.5'), '/v1/multiply', { a: '4', b: '2.5' }],
    ['percentage', (c) => c.percentage('15', '200'), '/v1/percentage', { a: '15', b: '200' }],
    ['divide, no precision', (c) => c.divide('1', '3', undefined), '/v1/divide', { a: '1', b: '3' }],
    ['divide, precision 4', (c) => c.divide('1', '3', 4), '/v1/divide', { a: '1', b: '3', precision: 4 }],
    ['divide, precision 0', (c) => c.divide('1', '3', 0), '/v1/divide', { a: '1', b: '3', precision: 0 }],
    ['power, no precision', (c) => c.power('2', '10', undefined), '/v1/power', { base: '2', exponent: '10' }],
    ['power, precision 3', (c) => c.power('2', '-2', 3), '/v1/power', { base: '2', exponent: '-2', precision: 3 }],
    ['sqrt, no precision', (c) => c.sqrt('2', undefined), '/v1/sqrt', { a: '2' }],
    ['sqrt, precision 10', (c) => c.sqrt('2', 10), '/v1/sqrt', { a: '2', precision: 10 }],
  ];

  it.each(requests)('%s', async (_name, call, path, body) => {
    const seen = reply(path, 200, { result: 'RESULT' });
    expect(await call(calc)).toBe('RESULT');
    expect(seen).toEqual([{ method: 'POST', contentType: expect.stringContaining('application/json'), body }]);
  });

  it('returns the result string untouched, never through a number', async () => {
    reply('/v1/add', 200, { result: '0.30000000000000000001' });
    expect(await calc.add('1', '2')).toBe('0.30000000000000000001');
  });

  it('tolerates a trailing slash in the base URL', async () => {
    reply('/v1/add', 200, { result: '3' });
    expect(await createHttpCalculator({ baseUrl: `${BASE}/` }).add('1', '2')).toBe('3');
  });

  it('defaults to the /api base path', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify({ result: '3' }), { headers: { 'Content-Type': 'application/json' } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    expect(await createHttpCalculator().add('1', '2')).toBe('3');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/add');
  });
});

describe('API errors', () => {
  // Wording is owned by the frontend; the server's message must not leak through for known codes.
  const known: Array<[number, string, string]> = [
    [422, 'division_by_zero', 'Cannot divide by zero'],
    [422, 'negative_sqrt', 'Cannot take the square root of a negative number'],
    [422, 'non_integer_exponent', 'The exponent must be a whole number'],
    [422, 'exponent_too_large', 'The exponent is too large (limit: 1000)'],
    [422, 'zero_to_negative_power', 'Zero cannot be raised to a negative power'],
    [422, 'result_too_large', 'The result would be too large'],
    [400, 'invalid_operand', 'Invalid number'],
    [400, 'operand_too_long', 'The number is too long'],
    [400, 'invalid_precision', 'Invalid FIX setting'],
    [400, 'invalid_request', 'The calculator sent an invalid request'],
    [413, 'request_too_large', 'The expression is too large'],
    [500, 'internal_error', 'The calculator service ran into a problem'],
  ];

  it.each(known)('%i %s becomes a CalculatorError with friendly wording', async (status, code, message) => {
    reply('/v1/add', status, { error: { code, message: 'server wording' } });
    const error = await failure(calc.add('1', '2'));
    expect(error).toBeInstanceOf(CalculatorError);
    expect(error).toMatchObject({ code, message });
  });

  it('keeps the server wording for codes it does not know', async () => {
    reply('/v1/add', 422, { error: { code: 'brand_new', message: 'Server wording' } });
    expect(await failure(calc.add('1', '2'))).toMatchObject({ code: 'brand_new', message: 'Server wording' });
  });

  it('falls back to a generic message for an unknown code without one', async () => {
    reply('/v1/add', 422, { error: { code: 'brand_new', message: '' } });
    expect(await failure(calc.add('1', '2'))).toMatchObject({
      code: 'brand_new',
      message: 'The calculator reported an error',
    });
  });
});

describe('unexpected responses', () => {
  const html = (status: number) =>
    () => new HttpResponse('<html>Bad Gateway</html>', { status, headers: { 'Content-Type': 'text/html' } });

  const cases: Array<[string, () => Response, string, string]> = [
    ['502 from a proxy', html(502), 'service_unavailable', 'The calculator service is unavailable'],
    ['503 from a proxy', html(503), 'service_unavailable', 'The calculator service is unavailable'],
    ['504 from a proxy', html(504), 'service_unavailable', 'The calculator service is unavailable'],
    ['500 without an error envelope', () => HttpResponse.json({ oops: true }, { status: 500 }), 'service_unavailable', 'The calculator service is unavailable'],
    ['404 plain text', () => new HttpResponse('nope', { status: 404 }), 'bad_response', 'The calculator service sent an unexpected response'],
    ['400 JSON that is not an envelope', () => HttpResponse.json({ foo: 1 }, { status: 400 }), 'bad_response', 'The calculator service sent an unexpected response'],
    ['envelope with a non-string code', () => HttpResponse.json({ error: { code: 5, message: 'x' } }, { status: 400 }), 'bad_response', 'The calculator service sent an unexpected response'],
    ['200 that is not JSON', () => new HttpResponse('ok', { status: 200 }), 'bad_response', 'The calculator service sent an unexpected response'],
    ['200 without a result', () => HttpResponse.json({}), 'bad_response', 'The calculator service sent an unexpected response'],
    ['200 with a numeric result', () => HttpResponse.json({ result: 3 }), 'bad_response', 'The calculator service sent an unexpected response'],
    ['network failure', () => HttpResponse.error(), 'network_error', 'Cannot reach the calculator service'],
  ];

  it.each(cases)('%s', async (_name, response, code, message) => {
    respondWith(response);
    const error = await failure(calc.add('1', '2'));
    expect(error).toBeInstanceOf(CalculatorError);
    expect(error).toMatchObject({ code, message });
  });
});

describe('timeout and cancellation', () => {
  it('maps a timeout to a timeout error', async () => {
    hang();
    const slow = createHttpCalculator({ baseUrl: BASE, timeoutMs: 50 });
    const error = await failure(slow.add('1', '2'));
    expect(error).toBeInstanceOf(CalculatorError);
    expect(error).toMatchObject({ code: 'timeout', message: 'The calculator service took too long to answer' });
  });

  it('rejects with an AbortError, not a CalculatorError, when the caller aborts', async () => {
    hang();
    const controller = new AbortController();
    const pending = failure(calc.add('1', '2', controller.signal));
    controller.abort();
    const error = await pending;
    expect(error).toBeInstanceOf(DOMException);
    expect(error).toMatchObject({ name: 'AbortError' });
  });

  it('still reports an AbortError when the caller aborts with a custom reason', async () => {
    hang();
    const controller = new AbortController();
    const pending = failure(calc.add('1', '2', controller.signal));
    controller.abort(new Error('custom'));
    expect(await pending).toMatchObject({ name: 'AbortError' });
  });

  it('does not send a request when the signal is already aborted', async () => {
    const seen = reply('/v1/add', 200, { result: '3' });
    const controller = new AbortController();
    controller.abort();
    expect(await failure(calc.add('1', '2', controller.signal))).toMatchObject({ name: 'AbortError' });
    expect(seen).toEqual([]);
  });
});
