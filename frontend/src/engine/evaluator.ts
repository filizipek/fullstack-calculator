import { CalculatorError, type Calculator } from './calculator';
import type { Node, Operator, Span } from './types';

export type EvalError =
  | { kind: 'aborted' }
  | { kind: 'calculation'; code: string; message: string; span: Span };

export type EvalResult = { ok: true; value: string } | { ok: false; error: EvalError };

export async function evaluate(
  node: Node,
  calc: Calculator,
  options: { precision?: number; signal?: AbortSignal } = {},
): Promise<EvalResult> {
  const { precision, signal } = options;
  const aborted: EvalResult = { ok: false, error: { kind: 'aborted' } };
  if (signal?.aborted) return aborted;

  function binary(op: Operator, a: string, b: string): Promise<string> {
    switch (op) {
      case '+': return calc.add(a, b, signal);
      case '-': return calc.subtract(a, b, signal);
      case '*': return calc.multiply(a, b, signal);
      case '%': return calc.percentage(a, b, signal);
      case '/': return calc.divide(a, b, precision, signal);
      case '^': return calc.power(a, b, precision, signal);
    }
  }

  async function call(span: Span, run: () => Promise<string>): Promise<EvalResult> {
    if (signal?.aborted) return aborted;
    try {
      const value = await run();
      return signal?.aborted ? aborted : { ok: true, value };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return aborted;
      if (error instanceof CalculatorError) {
        const { code, message } = error;
        return { ok: false, error: { kind: 'calculation', code, message, span } };
      }
      throw error;
    }
  }

  // Read literals synchronously so the first operation starts before evaluate yields.
  async function visit(current: Node): Promise<EvalResult> {
    if (current.type === 'number') return { ok: true, value: current.value };

    const first = current.type === 'sqrt' ? current.operand : current.left;
    const left = first.type === 'number' ? first : await visit(first);
    if ('error' in left) return left;
    if (current.type === 'sqrt') {
      return call(current.span, () => calc.sqrt(left.value, precision, signal));
    }

    const right = current.right.type === 'number' ? current.right : await visit(current.right);
    if ('error' in right) return right;
    return call(current.span, () => binary(current.op, left.value, right.value));
  }

  return visit(node);
}
