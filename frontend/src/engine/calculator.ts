export class CalculatorError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'CalculatorError';
    this.code = code;
  }
}

export interface Calculator {
  add(a: string, b: string, signal?: AbortSignal): Promise<string>;
  subtract(a: string, b: string, signal?: AbortSignal): Promise<string>;
  multiply(a: string, b: string, signal?: AbortSignal): Promise<string>;
  percentage(a: string, b: string, signal?: AbortSignal): Promise<string>;
  divide(a: string, b: string, precision: number | undefined, signal?: AbortSignal): Promise<string>;
  power(base: string, exponent: string, precision: number | undefined, signal?: AbortSignal): Promise<string>;
  sqrt(a: string, precision: number | undefined, signal?: AbortSignal): Promise<string>;
}
