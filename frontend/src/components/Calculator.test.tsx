// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CalculatorError, type Calculator as CalculatorPort } from '../engine/calculator';
import { actionForKey } from '../hooks/useCalculatorKeyboard';
import { Calculator } from './Calculator';

afterEach(cleanup);

function fakeCalculator(): CalculatorPort {
  return {
    add: vi.fn(async () => '5'),
    subtract: vi.fn(async () => '1'),
    multiply: vi.fn(async () => '6'),
    divide: vi.fn(async () => '0.3333333333333333'),
    percentage: vi.fn(async () => '30'),
    power: vi.fn(async () => '8'),
    sqrt: vi.fn(async () => '2'),
  };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error('Not initialized'); };
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve: (value: T) => resolve(value) };
}

const button = (name: string) => screen.getByRole('button', { name });
const value = () => screen.getByRole('group', { name: 'Current value' });

describe('calculator interface', () => {
  it('renders the keypad, precision and accessible display', () => {
    render(<Calculator calculator={fakeCalculator()} />);
    expect(screen.getByRole('heading', { name: 'Calculator' })).toBeInTheDocument();
    expect(value()).toHaveTextContent('0');
    expect(value()).toHaveAttribute('tabindex', '0');
    expect(screen.getByText('FIX AUTO')).toBeInTheDocument();
    expect(button('Square root')).toBeEnabled();
    expect(button('Equals')).toBeEnabled();
  });

  it('evaluates keypad input through the calculator port', async () => {
    const user = userEvent.setup();
    const calc = fakeCalculator();
    render(<Calculator calculator={calc} />);
    await user.click(button('2'));
    await user.click(button('Add'));
    await user.click(button('3'));
    await user.click(button('Equals'));
    await waitFor(() => expect(value()).toHaveTextContent('5'));
    expect(calc.add).toHaveBeenCalledWith('2', '3', expect.any(AbortSignal));
  });

  it('supports keyboard input, backspace and Escape', async () => {
    const user = userEvent.setup();
    render(<Calculator calculator={fakeCalculator()} />);
    await user.keyboard('12{Backspace}+3{Enter}');
    await waitFor(() => expect(value()).toHaveTextContent('5'));
    await user.keyboard('7');
    expect(value()).toHaveTextContent('7');
    await user.keyboard('{Escape}');
    expect(value()).toHaveTextContent('0');
  });

  it('does not steal typing from another input or modifier shortcuts', () => {
    render(<><input aria-label="Other input" /><Calculator calculator={fakeCalculator()} /></>);
    fireEvent.keyDown(screen.getByRole('textbox'), { key: '9' });
    fireEvent.keyDown(document.body, { key: '8', ctrlKey: true });
    expect(value()).toHaveTextContent('0');
  });

  it('shows FIX 0 and sends zero for integer rounding', async () => {
    const user = userEvent.setup();
    const calc = fakeCalculator();
    render(<Calculator calculator={calc} />);
    await user.click(button('Fix precision'));
    expect(screen.getByText('FIX 0')).toBeInTheDocument();
    await user.keyboard('1/3=');
    await waitFor(() => expect(calc.divide).toHaveBeenCalledWith('1', '3', 0, expect.any(AbortSignal)));
  });

  it('passes FIX precision and preserves every result digit', async () => {
    const user = userEvent.setup();
    const calc = fakeCalculator();
    render(<Calculator calculator={calc} />);
    await user.click(button('Fix precision'));
    await user.click(button('Fix precision'));
    expect(screen.getByText('FIX 2')).toBeInTheDocument();
    await user.click(button('1'));
    await user.click(button('Divide'));
    await user.click(button('3'));
    await user.click(button('Equals'));
    await waitFor(() => expect(value()).toHaveTextContent('0.3333333333333333'));
    expect(calc.divide).toHaveBeenCalledWith('1', '3', 2, expect.any(AbortSignal));
  });

  it('aborts on clear and ignores a late result after a newer calculation', async () => {
    const user = userEvent.setup();
    const old = deferred<string>();
    let oldSignal: AbortSignal | undefined;
    const calc = fakeCalculator();
    calc.add = vi.fn((_a: string, _b: string, signal?: AbortSignal) => {
      oldSignal = signal;
      return old.promise;
    }).mockImplementationOnce((_a, _b, signal) => {
      oldSignal = signal;
      return old.promise;
    }).mockResolvedValueOnce('9');
    render(<Calculator calculator={calc} />);
    await user.click(button('2'));
    await user.click(button('Add'));
    await user.click(button('3'));
    await user.click(button('Equals'));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Calculating'));
    await user.click(button('Clear'));
    expect(oldSignal?.aborted).toBe(true);
    await user.click(button('4'));
    await user.click(button('Add'));
    await user.click(button('5'));
    await user.click(button('Equals'));
    await waitFor(() => expect(value()).toHaveTextContent('9'));
    await act(async () => { old.resolve('5'); await old.promise; });
    expect(value()).toHaveTextContent('9');
  });

  it('marks only the failing group and clears the marks on editing', async () => {
    const user = userEvent.setup();
    const calc = fakeCalculator();
    calc.divide = vi.fn(async () => { throw new CalculatorError('division_by_zero', 'Cannot divide by zero'); });
    render(<Calculator calculator={calc} />);
    await user.keyboard('(1+2)*(3/0)=');
    await screen.findByText('Cannot divide by zero');
    const display = screen.getByRole('group', { name: 'Expression' });
    const tokens = Array.from(display.querySelectorAll('.calc-line > span'));
    expect(tokens.map(t => t.textContent).join('')).toBe('(1+2)×(3÷0)');
    expect(Array.from(display.querySelectorAll('.lcd-token--error'))).toEqual(tokens.slice(6, 11));
    await user.keyboard('7');
    expect(display.querySelector('.lcd-token--error')).toBeNull();
  });

  it('marks a missing operand after the last token until AC', async () => {
    const user = userEvent.setup();
    render(<Calculator calculator={fakeCalculator()} />);
    await user.keyboard('1+=');
    const display = screen.getByRole('group', { name: 'Expression' });
    expect(display.querySelector('.lcd-token--error:last-child')).toHaveTextContent('^');
    expect(display).toHaveTextContent('1+^');
    await user.click(button('Clear'));
    expect(display.querySelector('.lcd-token--error')).toBeNull();
  });

  it('marks the token at the parse error index', async () => {
    const user = userEvent.setup();
    render(<Calculator calculator={fakeCalculator()} />);
    await user.keyboard('1+');
    await user.click(button('Toggle sign'));
    await user.keyboard('=');
    const display = screen.getByRole('group', { name: 'Expression' });
    expect(display.querySelector('.lcd-token--error')).toHaveTextContent('-');
  });

  it('shows calculator errors and allows recovery', async () => {
    const user = userEvent.setup();
    const calc = fakeCalculator();
    calc.divide = vi.fn(async () => { throw new CalculatorError('division_by_zero', 'Cannot divide by zero'); });
    render(<Calculator calculator={calc} />);
    await user.click(button('1'));
    await user.click(button('Divide'));
    await user.click(button('0'));
    await user.click(button('Equals'));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Cannot divide by zero'));
    await user.click(button('7'));
    expect(value()).toHaveTextContent('7');
  });

  it('aborts an in-flight request on unmount', async () => {
    const user = userEvent.setup();
    const waiting = deferred<string>();
    let signal: AbortSignal | undefined;
    const calc = fakeCalculator();
    calc.add = vi.fn((_a: string, _b: string, s?: AbortSignal) => {
      signal = s;
      return waiting.promise;
    });
    const view = render(<StrictMode><Calculator calculator={calc} /></StrictMode>);
    await user.click(button('2'));
    await user.click(button('Add'));
    await user.click(button('3'));
    await user.click(button('Equals'));
    await waitFor(() => expect(signal?.aborted).toBe(false));
    view.unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => { waiting.resolve('5'); await waiting.promise; });
  });

  it('maps supported keys and leaves unrelated keys alone', () => {
    expect(actionForKey('Enter')).toEqual({ type: 'equals' });
    expect(actionForKey(',')).toEqual({ type: 'decimal' });
    expect(actionForKey('^')).toEqual({ type: 'operator', op: '^' });
    expect(actionForKey('Tab')).toBeUndefined();
  });

  it('handles an unexpected evaluator failure without exposing its details', async () => {
    const user = userEvent.setup();
    const calc = fakeCalculator();
    calc.add = vi.fn(async () => { throw new Error('private detail'); });
    render(<Calculator calculator={calc} />);
    await user.click(button('2'));
    await user.click(button('Add'));
    await user.click(button('3'));
    await user.click(button('Equals'));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(
      'The calculator service ran into a problem',
    ));
    expect(screen.queryByText('private detail')).not.toBeInTheDocument();
  });

  it('accepts Enter after a pointer click on a keypad button', async () => {
    const user = userEvent.setup();
    const calc = fakeCalculator();
    render(<Calculator calculator={calc} />);
    await user.click(button('2'));
    await user.keyboard('+3{Enter}');
    await waitFor(() => expect(value()).toHaveTextContent('5'));
    expect(calc.add).toHaveBeenCalledTimes(1);
  });

});
