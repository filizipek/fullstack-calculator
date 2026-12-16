import { describe, expect, it } from 'vitest';

import { CalculatorError, type Calculator } from './calculator';
import { evaluate } from './evaluator';
import { tree } from './testing';

const fix = (precision: number | undefined) => (precision === undefined ? '' : `;p=${precision}`);

/** In-memory calculator that records calls, so tests need no network. */
class FakeCalculator implements Calculator {
  readonly calls: string[] = [];
  readonly signals: Array<AbortSignal | undefined> = [];
  readonly failures = new Map<string, Error>();
  afterCall: (call: string) => void = () => {};
  maxActive = 0;
  private active = 0;

  private async run(call: string, signal: AbortSignal | undefined, compute: () => number) {
    this.calls.push(call);
    this.signals.push(signal);
    this.active++;
    this.maxActive = Math.max(this.maxActive, this.active);
    try {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      const failure = this.failures.get(call);
      if (failure) throw failure;
      const value = String(compute());
      this.afterCall(call);
      return value;
    } finally {
      this.active--;
    }
  }

  add(a: string, b: string, signal?: AbortSignal) {
    return this.run(`add(${a},${b})`, signal, () => Number(a) + Number(b));
  }
  subtract(a: string, b: string, signal?: AbortSignal) {
    return this.run(`subtract(${a},${b})`, signal, () => Number(a) - Number(b));
  }
  multiply(a: string, b: string, signal?: AbortSignal) {
    return this.run(`multiply(${a},${b})`, signal, () => Number(a) * Number(b));
  }
  percentage(a: string, b: string, signal?: AbortSignal) {
    return this.run(`percentage(${a},${b})`, signal, () => (Number(a) * Number(b)) / 100);
  }
  divide(a: string, b: string, precision: number | undefined, signal?: AbortSignal) {
    return this.run(`divide(${a},${b}${fix(precision)})`, signal, () => Number(a) / Number(b));
  }
  power(base: string, exponent: string, precision: number | undefined, signal?: AbortSignal) {
    return this.run(`power(${base},${exponent}${fix(precision)})`, signal, () => Number(base) ** Number(exponent));
  }
  sqrt(a: string, precision: number | undefined, signal?: AbortSignal) {
    return this.run(`sqrt(${a}${fix(precision)})`, signal, () => Math.sqrt(Number(a)));
  }
}

describe('evaluate: results and call order', () => {
  it.each<[string, string, string[]]>([
    ['42', '42', []], // a lone number needs no API call
    ['-5 - -3', '-2', ['subtract(-5,-3)']],
    ['2 + 3 * 4', '14', ['multiply(3,4)', 'add(2,12)']],
    ['( 1 + 2 ) * ( 3 + 4 )', '21', ['add(1,2)', 'add(3,4)', 'multiply(3,7)']], // left before right
    ['2 ^ 3 ^ 2', '512', ['power(3,2)', 'power(2,9)']],
    ['√( 1 + 8 )', '3', ['add(1,8)', 'sqrt(9)']],
    ['15 % 200', '30', ['percentage(15,200)']],
    ['10 / 4 / 5', '0.5', ['divide(10,4)', 'divide(2.5,5)']],
  ])('%s = %s', async (src, value, calls) => {
    const calc = new FakeCalculator();
    expect(await evaluate(tree(src), calc)).toEqual({ ok: true, value });
    expect(calc.calls).toEqual(calls);
  });

  it('makes one call at a time', async () => {
    const calc = new FakeCalculator();
    await evaluate(tree('( 1 + 2 ) * ( 3 + 4 ) + ( 5 - 1 ) * ( 2 + 2 )'), calc);
    expect(calc.calls.length).toBeGreaterThan(5);
    expect(calc.maxActive).toBe(1);
  });
});

describe('evaluate: precision', () => {
  const src = '1 / 3 + √( 2 ) + 2 ^ 2';
  const precisionCalls = (calc: FakeCalculator) =>
    calc.calls.filter((c) => /^(divide|sqrt|power)/.test(c));

  it('passes the precision only to divide, sqrt and power', async () => {
    const calc = new FakeCalculator();
    await evaluate(tree(src), calc, { precision: 4 });
    expect(precisionCalls(calc)).toEqual(['divide(1,3;p=4)', 'sqrt(2;p=4)', 'power(2,2;p=4)']);
    expect(calc.calls.filter((c) => c.startsWith('add')).every((c) => !c.includes('p='))).toBe(true);
  });

  it('omits the precision when none is set ("auto")', async () => {
    const calc = new FakeCalculator();
    await evaluate(tree(src), calc);
    expect(precisionCalls(calc)).toEqual(['divide(1,3)', 'sqrt(2)', 'power(2,2)']);
  });

  it('passes precision 0 through (it is a valid value, not "unset")', async () => {
    const calc = new FakeCalculator();
    await evaluate(tree('7 / 2'), calc, { precision: 0 });
    expect(calc.calls).toEqual(['divide(7,2;p=0)']);
  });
});

describe('evaluate: calculation errors', () => {
  const divisionByZero = new CalculatorError('division_by_zero', 'Cannot divide by zero');

  it('reports the code, message and span of the failing operation', async () => {
    const calc = new FakeCalculator();
    calc.failures.set('divide(1,0)', divisionByZero);
    expect(await evaluate(tree('1 / 0'), calc)).toEqual({
      ok: false,
      error: {
        kind: 'calculation',
        code: 'division_by_zero',
        message: 'Cannot divide by zero',
        span: { start: 0, end: 3 },
      },
    });
  });

  it('locates a failure inside a later sub-expression, including its parentheses', async () => {
    const calc = new FakeCalculator();
    calc.failures.set('divide(3,0)', divisionByZero);
    const result = await evaluate(tree('( 1 + 2 ) * ( 3 / 0 )'), calc);
    expect(result).toMatchObject({ ok: false, error: { span: { start: 6, end: 11 } } });
    expect(calc.calls).toEqual(['add(1,2)', 'divide(3,0)']); // multiply never ran
  });

  it('stops at the first failure and does not evaluate the right-hand side', async () => {
    const calc = new FakeCalculator();
    calc.failures.set('divide(1,0)', divisionByZero);
    calc.failures.set('divide(2,0)', divisionByZero);
    const result = await evaluate(tree('1 / 0 + 2 / 0'), calc);
    expect(result).toMatchObject({ ok: false, error: { span: { start: 0, end: 3 } } });
    expect(calc.calls).toEqual(['divide(1,0)']);
  });

  it('spans a whole sqrt group when sqrt fails', async () => {
    const calc = new FakeCalculator();
    calc.failures.set('sqrt(-4)', new CalculatorError('negative_sqrt', 'Cannot take the square root of a negative number'));
    const result = await evaluate(tree('√( 0 - 4 )'), calc);
    expect(result).toMatchObject({
      ok: false,
      error: { kind: 'calculation', code: 'negative_sqrt', span: { start: 0, end: 5 } },
    });
    expect(calc.calls).toEqual(['subtract(0,4)', 'sqrt(-4)']);
  });

  it('rethrows unexpected errors instead of reporting them as calculation errors', async () => {
    const calc = new FakeCalculator();
    calc.failures.set('add(1,2)', new Error('bug in the adapter'));
    await expect(evaluate(tree('1 + 2'), calc)).rejects.toThrow('bug in the adapter');
  });
});

describe('evaluate: cancellation', () => {
  const aborted = { ok: false, error: { kind: 'aborted' } };

  it('does nothing when the signal is already aborted', async () => {
    const calc = new FakeCalculator();
    const controller = new AbortController();
    controller.abort();
    expect(await evaluate(tree('1 + 2'), calc, { signal: controller.signal })).toEqual(aborted);
    expect(calc.calls).toEqual([]);
  });

  it('passes the signal to every call', async () => {
    const calc = new FakeCalculator();
    const controller = new AbortController();
    await evaluate(tree('1 + 2 * 3'), calc, { signal: controller.signal });
    expect(calc.signals).toHaveLength(2);
    expect(calc.signals.every((s) => s === controller.signal)).toBe(true);
  });

  it('stops before the next call when aborted between calls', async () => {
    const calc = new FakeCalculator();
    const controller = new AbortController();
    calc.afterCall = (call) => {
      if (call === 'add(1,2)') controller.abort();
    };
    expect(await evaluate(tree('1 + 2 + 3'), calc, { signal: controller.signal })).toEqual(aborted);
    expect(calc.calls).toEqual(['add(1,2)']);
  });

  it('never reports a value after the final call if aborted meanwhile', async () => {
    const calc = new FakeCalculator();
    const controller = new AbortController();
    calc.afterCall = () => controller.abort();
    expect(await evaluate(tree('1 + 2'), calc, { signal: controller.signal })).toEqual(aborted);
  });

  it('treats an AbortError rejected by the calculator as aborted', async () => {
    const calc = new FakeCalculator();
    const controller = new AbortController();
    const pending = evaluate(tree('1 + 2'), calc, { signal: controller.signal });
    controller.abort(); // while the first call is in flight
    expect(await pending).toEqual(aborted);
    expect(calc.calls).toEqual(['add(1,2)']);
  });
});