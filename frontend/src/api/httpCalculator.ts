import { CalculatorError, type Calculator } from '../engine/calculator';
import { messageFor } from './messages';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function failure(code: string, serverMessage?: string): CalculatorError {
  return new CalculatorError(code, messageFor(code, serverMessage));
}

function abortError(): DOMException {
  return new DOMException('The operation was aborted', 'AbortError');
}

export function createHttpCalculator(
  options: { baseUrl?: string; timeoutMs?: number } = {},
): Calculator {
  const baseUrl = (options.baseUrl ?? '/api').replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? 8000;

  async function post(
    operation: string,
    body: Record<string, string | number | undefined>,
    callerSignal?: AbortSignal,
  ): Promise<string> {
    if (callerSignal?.aborted) throw abortError();

    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = callerSignal
      ? AbortSignal.any([callerSignal, timeoutSignal])
      : timeoutSignal;

    let response: Response;
    let text: string;
    try {
      response = await globalThis.fetch(`${baseUrl}/v1/${operation}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
      text = await response.text();
    } catch {
      if (callerSignal?.aborted) throw abortError();
      if (timeoutSignal.aborted) throw failure('timeout');
      throw failure('network_error');
    }

    if (callerSignal?.aborted) throw abortError();
    if (timeoutSignal.aborted) throw failure('timeout');

    let data: unknown;
    try {
      data = JSON.parse(text) as unknown;
    } catch {
      throw failure(!response.ok && response.status >= 500 ? 'service_unavailable' : 'bad_response');
    }

    if (response.ok) {
      if (!isRecord(data) || typeof data.result !== 'string') throw failure('bad_response');
      return data.result;
    }

    if (isRecord(data) && isRecord(data.error) && typeof data.error.code === 'string') {
      const { code, message } = data.error;
      throw failure(code, typeof message === 'string' ? message : undefined);
    }
    throw failure(response.status >= 500 ? 'service_unavailable' : 'bad_response');
  }

  return {
    add: (a, b, signal) => post('add', { a, b }, signal),
    subtract: (a, b, signal) => post('subtract', { a, b }, signal),
    multiply: (a, b, signal) => post('multiply', { a, b }, signal),
    percentage: (a, b, signal) => post('percentage', { a, b }, signal),
    divide: (a, b, precision, signal) => post('divide', { a, b, precision }, signal),
    power: (base, exponent, precision, signal) => post('power', { base, exponent, precision }, signal),
    sqrt: (a, precision, signal) => post('sqrt', { a, precision }, signal),
  };
}
