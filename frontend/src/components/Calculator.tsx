import { useLayoutEffect, useRef } from 'react';

import type { Calculator } from '../engine/calculator';
import type { Operator, Token } from '../engine/types';
import { useCalculator } from '../hooks/useCalculator';
import { useCalculatorKeyboard } from '../hooks/useCalculatorKeyboard';
import type { CalculatorAction, Digit } from '../state/calculatorReducer';
import './calculator.css';

type Key = {
  label: string;
  name: string;
  action: CalculatorAction;
  tone: 'function' | 'number' | 'operator' | 'clear' | 'equals';
};

const special = (label: string, name: string, action: CalculatorAction, tone: Key['tone'] = 'function'): Key =>
  ({ label, name, action, tone });
const digit = (value: Digit): Key => special(value, value, { type: 'digit', digit: value }, 'number');
const operator = (label: string, name: string, op: Operator): Key =>
  special(label, name, { type: 'operator', op }, 'operator');

const functionKeys: readonly Key[] = [
  special('AC', 'Clear', { type: 'clear' }, 'clear'),
  special('⌫', 'Backspace', { type: 'backspace' }),
  special('(', 'Open parenthesis', { type: 'open' }),
  special(')', 'Close parenthesis', { type: 'close' }),
  special('FIX', 'Fix precision', { type: 'fix' }),
  special('√', 'Square root', { type: 'sqrt' }),
  operator('xʸ', 'Power', '^'),
  operator('%', 'Percentage', '%'),
  special('Ans', 'Answer', { type: 'ans' }),
  special('(−)', 'Toggle sign', { type: 'negate' }),
];

const numberKeys: readonly Key[] = [
  digit('7'), digit('8'), digit('9'), operator('÷', 'Divide', '/'),
  digit('4'), digit('5'), digit('6'), operator('×', 'Multiply', '*'),
  digit('1'), digit('2'), digit('3'), operator('−', 'Subtract', '-'),
  digit('0'), special('.', 'Decimal point', { type: 'decimal' }, 'number'),
  operator('+', 'Add', '+'), special('=', 'Equals', { type: 'equals' }, 'equals'),
];

const symbols: Record<Operator, string> = { '+': '+', '-': '−', '*': '×', '/': '÷', '%': '%', '^': '^' };
function tokenLabel(token: Token): string {
  switch (token.kind) {
    case 'number': return token.text;
    case 'operator': return symbols[token.op];
    case 'open': return '(';
    case 'sqrt': return '√(';
    case 'close': return ')';
  }
}

export function Calculator({ calculator }: { calculator?: Calculator }) {
  const { state, dispatch } = useCalculator(calculator);
  const root = useRef<HTMLElement>(null);
  const expressionRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef<HTMLDivElement>(null);
  useCalculatorKeyboard(root, dispatch);

  const labels = state.tokens.map(tokenLabel);
  if (state.entry) labels.push(state.entry);
  const { error } = state;
  const errorAtEnd = error?.kind === 'parse' && error.index === labels.length;
  function isMarked(index: number) {
    if (!error) return false;
    return error.kind === 'parse'
      ? index === error.index
      : index >= error.span.start && index < error.span.end;
  }
  const lastNumber = [...state.tokens].reverse().find((token) => token.kind === 'number');
  const value = state.entry || (lastNumber?.kind === 'number' ? lastNumber.text : '0');
  const errorText = state.error?.kind === 'calculation'
    ? state.error.message
    : state.error?.kind === 'parse' ? 'Invalid expression' : '';
  const status = state.phase === 'evaluating' ? 'Calculating'
    : state.phase === 'error' ? errorText
      : state.phase === 'result' ? 'Result' : 'Ready';

  useLayoutEffect(() => {
    for (const element of [expressionRef.current, valueRef.current]) {
      if (element) element.scrollLeft = element.scrollWidth;
    }
    const display = expressionRef.current;
    const mark = display?.querySelector<HTMLElement>('.lcd-token--error');
    if (display && mark) {
      const offset = mark.getBoundingClientRect().left - display.getBoundingClientRect().left;
      if (offset < 0) display.scrollLeft += offset;
    }
  }, [state.tokens, state.entry, value, error]);

  function keyButton(key: Key) {
    const allowed = key.action.type === 'clear' || key.action.type === 'fix';
    return (
      <button key={key.name} type="button" className={`calc-key calc-key--${key.tone}`}
        aria-label={key.name} disabled={state.phase === 'evaluating' && !allowed}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => dispatch(key.action)}>
        {key.label}
      </button>
    );
  }

  return (
    <section className="calculator-shell" ref={root} aria-label="Calculator">
      <h1 className="calc-heading">Calculator</h1>

      <div className="calc-display">
        <div className="calc-display-meta">
          <span>{state.phase === 'result' ? 'RESULT' : 'EXPRESSION'}</span>
          <span>FIX {state.precision === undefined ? 'AUTO' : state.precision}</span>
        </div>
        <div className="calc-scroll calc-expression" ref={expressionRef} tabIndex={0}
          role="group" aria-label="Expression">
          <span className="calc-line">
            {state.phase === 'result' || !labels.length ? ' ' : labels.map((label, index) => (
              <span key={index} className={isMarked(index) ? 'lcd-token--error' : undefined}>
                {label}
              </span>
            ))}
            {errorAtEnd && <span className="lcd-token--error" aria-label="Missing operand">^</span>}
          </span>
        </div>
        <div className="calc-scroll calc-value" ref={valueRef} tabIndex={0}
          role="group" aria-label="Current value">
          <span className="calc-line">{state.phase === 'error' ? 'Error' : value}</span>
        </div>
        <div className="calc-status" role="status" aria-live="polite">
          {status}
          {state.phase === 'result' && <span className="calc-sr-only">: {value}</span>}
        </div>
      </div>

      <div className="calc-functions" role="group" aria-label="Function keys">{functionKeys.map(keyButton)}</div>
      <div className="calc-numbers" role="group" aria-label="Number and operator keys">{numberKeys.map(keyButton)}</div>
    </section>
  );
}
