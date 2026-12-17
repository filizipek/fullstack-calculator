import { describe, expect, it } from 'vitest';

import {
  calculatorReducer,
  initialState,
  type CalculatorAction,
  type CalculatorState,
  type Digit,
} from './calculatorReducer';
import type { Operator } from '../engine/types';

const digit = (value: Digit): CalculatorAction => ({ type: 'digit', digit: value });
const op = (value: Operator): CalculatorAction => ({ type: 'operator', op: value });
const key = (type: 'decimal' | 'open' | 'close' | 'sqrt' | 'negate' | 'backspace' |
  'clear' | 'equals' | 'ans' | 'fix'): CalculatorAction => ({ type });

function press(...actions: CalculatorAction[]): CalculatorState {
  return actions.reduce(calculatorReducer, initialState);
}

function pending(state: CalculatorState) {
  if (!state.pending) throw new Error('Expected a pending evaluation');
  return state.pending;
}

function finish(state: CalculatorState, value: string): CalculatorState {
  return calculatorReducer(state, {
    type: 'evaluationFinished',
    id: pending(state).id,
    result: { ok: true, value },
  });
}

describe('calculator reducer', () => {
  it('starts empty with automatic precision and no answer', () => {
    expect(initialState).toMatchObject({
      phase: 'editing', tokens: [], entry: '', ans: null,
      precision: undefined, pending: null, error: null,
    });
  });

  it('edits decimal numbers without duplicate decimal points or leading zeros', () => {
    const state = press(digit('0'), digit('0'), digit('2'), key('decimal'), digit('3'), key('decimal'), digit('0'));
    expect(state.entry).toBe('2.30');
    expect(press(key('decimal'), digit('5')).entry).toBe('0.5');
  });

  it('stops at 256 characters and allows editing or starting another operand', () => {
    const full = press(...Array<CalculatorAction>(256).fill(digit('9')));
    expect(full.entry).toBe('9'.repeat(256));
    expect(calculatorReducer(full, digit('1'))).toBe(full);
    expect(calculatorReducer(full, key('decimal'))).toBe(full);
    expect(calculatorReducer(full, key('negate'))).toBe(full);
    const shorter = calculatorReducer(full, key('backspace'));
    expect(calculatorReducer(shorter, digit('1')).entry).toBe('9'.repeat(255) + '1');
    expect(calculatorReducer(calculatorReducer(full, op('+')), digit('2')).entry).toBe('2');
  });

  it('counts the minus sign and decimal point toward the operand limit', () => {
    const full = press(key('negate'), key('decimal'), ...Array<CalculatorAction>(254).fill(digit('7')));
    expect(full.entry).toBe('-0.' + '7'.repeat(253));
    expect(calculatorReducer(full, key('negate')).entry).toBe('0.' + '7'.repeat(253));
  });

  it('toggles the sign of an operand with the negative key', () => {
    expect(press(key('negate'), digit('3')).entry).toBe('-3');
    expect(press(digit('3'), key('negate'), key('negate')).entry).toBe('3');
    const state = press(digit('5'), op('+'), key('negate'), digit('3'), key('equals'));
    expect(pending(state).node).toMatchObject({
      type: 'binary', op: '+', right: { type: 'number', value: '-3' },
    });
  });

  it('replaces a pending operator with the last operator', () => {
    const state = press(digit('5'), op('+'), op('*'), digit('3'), key('equals'));
    expect(pending(state).node).toMatchObject({
      type: 'binary', op: '*', left: { value: '5' }, right: { value: '3' },
    });
  });

  it('uses parser precedence and closes open groups on equals', () => {
    const state = press(key('sqrt'), key('open'), digit('1'), op('+'), digit('8'), key('equals'));
    expect(pending(state).node).toMatchObject({
      type: 'sqrt', operand: { type: 'binary', op: '+' },
    });
    const precedence = press(digit('2'), op('+'), digit('3'), op('*'), digit('4'), key('equals'));
    expect(pending(precedence).node).toMatchObject({
      type: 'binary', op: '+', right: { type: 'binary', op: '*' },
    });
  });

  it('starts a new expression when a digit follows a result', () => {
    const result = finish(press(digit('2'), op('+'), digit('3'), key('equals')), '5');
    const next = calculatorReducer(result, digit('7'));
    expect(next).toMatchObject({ phase: 'editing', entry: '7', tokens: [], ans: '5' });
  });

  it('continues from the result when an operator follows equals', () => {
    const result = finish(press(digit('2'), op('+'), digit('3'), key('equals')), '5');
    const next = [op('*'), digit('4'), key('equals')].reduce(calculatorReducer, result);
    expect(pending(next).node).toMatchObject({
      type: 'binary', op: '*', left: { value: '5' }, right: { value: '4' },
    });
  });

  it('leaves a result unchanged when equals is pressed again', () => {
    const result = finish(press(digit('2'), op('+'), digit('3'), key('equals')), '5');
    expect(calculatorReducer(result, key('equals'))).toBe(result);
  });

  it('reports an incomplete expression as a parse error', () => {
    const state = press(digit('5'), op('+'), key('equals'));
    expect(state).toMatchObject({
      phase: 'error', pending: null, error: { kind: 'parse', code: 'unexpected_end', index: 2 },
    });
  });

  it('ignores an unmatched closing parenthesis and does not insert implicit multiplication', () => {
    const state = press(digit('2'), key('close'), key('open'), digit('3'));
    expect(state).toMatchObject({ tokens: [], entry: '23' });
  });

  it('cycles FIX through auto and the selected presets', () => {
    let state = initialState;
    for (const expected of [0, 2, 4, 8, undefined]) {
      state = calculatorReducer(state, key('fix'));
      expect(state.precision).toBe(expected);
    }
  });

  it('inserts the last successful answer and preserves it across clear', () => {
    expect(press(key('ans'))).toBe(initialState);
    const result = finish(press(digit('2'), op('+'), digit('3'), key('equals')), '5');
    const fixed = calculatorReducer(result, key('fix'));
    const cleared = calculatorReducer(fixed, key('clear'));
    expect(cleared).toMatchObject({ phase: 'editing', entry: '', tokens: [], ans: '5', precision: 0 });
    const next = [key('ans'), op('+'), digit('1'), key('equals')].reduce(calculatorReducer, cleared);
    expect(pending(next)).toMatchObject({
      precision: 0, node: { type: 'binary', left: { value: '5' } },
    });
  });

  it('captures precision when an evaluation starts', () => {
    const state = press(key('fix'), digit('1'), op('/'), digit('3'), key('equals'));
    const changed = calculatorReducer(state, key('fix'));
    expect(changed.precision).toBe(2);
    expect(pending(changed).precision).toBe(0);
  });

  it('ignores editing keys while an evaluation is pending', () => {
    const state = press(digit('2'), key('equals'));
    expect(calculatorReducer(state, digit('7'))).toBe(state);
    expect(calculatorReducer(state, key('equals'))).toBe(state);
  });

  it('ignores a stale result after clear and a newer evaluation', () => {
    const first = press(digit('2'), key('equals'));
    const cleared = calculatorReducer(first, key('clear'));
    const second = [digit('3'), key('equals')].reduce(calculatorReducer, cleared);
    expect(pending(second).id).not.toBe(pending(first).id);
    const stale = calculatorReducer(second, {
      type: 'evaluationFinished', id: pending(first).id, result: { ok: true, value: '2' },
    });
    expect(stale).toBe(second);
    expect(finish(second, '3')).toMatchObject({ phase: 'result', entry: '3', ans: '3' });
  });

  it('returns to editing when the current evaluation is aborted', () => {
    const state = press(digit('2'), key('equals'));
    const next = calculatorReducer(state, {
      type: 'evaluationFinished', id: pending(state).id, result: { ok: false, error: { kind: 'aborted' } },
    });
    expect(next).toMatchObject({ phase: 'editing', entry: '2', pending: null, error: null });
  });

  it('preserves a calculation error and starts fresh on the next digit', () => {
    const state = press(digit('1'), op('/'), digit('0'), key('equals'));
    const error = { kind: 'calculation', code: 'division_by_zero', message: 'Cannot divide by zero',
      span: { start: 0, end: 3 } } as const;
    const failed = calculatorReducer(state, {
      type: 'evaluationFinished', id: pending(state).id, result: { ok: false, error },
    });
    expect(failed).toMatchObject({ phase: 'error', error, pending: null });
    expect(calculatorReducer(failed, digit('7'))).toMatchObject({
      phase: 'editing', entry: '7', tokens: [], error: null,
    });
  });

  it('backspaces within a number and can undo an operator', () => {
    expect(press(digit('1'), digit('2'), key('backspace')).entry).toBe('1');
    const state = press(digit('5'), op('+'), key('backspace'));
    expect(state).toMatchObject({ entry: '5', tokens: [] });
  });

  it('does not mutate the previous state', () => {
    const state = press(digit('5'), op('+'));
    const snapshot = structuredClone(state);
    calculatorReducer(state, digit('2'));
    calculatorReducer(state, key('equals'));
    expect(state).toEqual(snapshot);
    expect(initialState.tokens).toEqual([]);
  });

  it('closes a group explicitly and ignores a digit after the closing group', () => {
    const state = press(key('open'), digit('2'), op('+'), digit('3'), key('close'), digit('9'));
    expect(state).toMatchObject({ entry: '', tokens: [
      { kind: 'open' }, { kind: 'number', text: '2' }, { kind: 'operator', op: '+' },
      { kind: 'number', text: '3' }, { kind: 'close' },
    ] });
    const evaluating = calculatorReducer(state, key('equals'));
    expect(pending(evaluating).node).toMatchObject({ type: 'binary', op: '+' });
  });

  it('does nothing for equals on an empty expression', () => {
    expect(calculatorReducer(initialState, key('equals'))).toBe(initialState);
  });

  it('passes percentage to the parser as a binary operator', () => {
    const state = press(digit('1'), digit('5'), op('%'), digit('2'), digit('0'), digit('0'), key('equals'));
    expect(pending(state).node).toMatchObject({
      type: 'binary', op: '%', left: { value: '15' }, right: { value: '200' },
    });
  });

  it('ignores a late error after clear', () => {
    const state = press(digit('1'), op('/'), digit('0'), key('equals'));
    const cleared = calculatorReducer(state, key('clear'));
    const late = calculatorReducer(cleared, {
      type: 'evaluationFinished', id: pending(state).id,
      result: { ok: false, error: { kind: 'calculation', code: 'division_by_zero',
        message: 'Cannot divide by zero', span: { start: 0, end: 3 } } },
    });
    expect(late).toBe(cleared);
  });

});
