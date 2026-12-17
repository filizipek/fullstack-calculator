import type { EvalError, EvalResult } from '../engine/evaluator';
import { parse, withClosedGroups, type ParseErrorCode } from '../engine/parser';
import type { Node, Operator, Token } from '../engine/types';

export type Digit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';
export type CalculatorAction =
  | { type: 'digit'; digit: Digit }
  | { type: 'operator'; op: Operator }
  | { type: 'decimal' | 'open' | 'close' | 'sqrt' | 'negate' | 'backspace' |
      'clear' | 'equals' | 'ans' | 'fix' }
  | { type: 'evaluationFinished'; id: number; result: EvalResult };

export type ReducerError =
  | { kind: 'parse'; code: ParseErrorCode; index: number }
  | Extract<EvalError, { kind: 'calculation' }>;

export interface CalculatorState {
  phase: 'editing' | 'evaluating' | 'result' | 'error';
  tokens: readonly Token[];
  entry: string;
  ans: string | null;
  precision: number | undefined;
  pending: { id: number; node: Node; precision: number | undefined } | null;
  error: ReducerError | null;
  nextId: number;
}

export const initialState: CalculatorState = {
  phase: 'editing',
  tokens: [],
  entry: '',
  ans: null,
  precision: undefined,
  pending: null,
  error: null,
  nextId: 1,
};

// Match service.MaxOperandLength, including the sign and decimal point.
const maxOperandLength = 256;
const presets = [undefined, 0, 2, 4, 8];

function clear({ ans, precision, nextId }: CalculatorState): CalculatorState {
  return { ...initialState, ans, precision, nextId };
}

function commitEntry({ tokens, entry }: CalculatorState): readonly Token[] {
  if (!entry) return tokens;
  return [...tokens, { kind: 'number', text: entry.replace(/\.$/, '') }];
}

function startEvaluation(state: CalculatorState): CalculatorState {
  if (!state.entry && !state.tokens.length) return state;
  if (state.entry === '-') {
    return {
      ...state, phase: 'error',
      error: { kind: 'parse', code: 'unexpected_end', index: state.tokens.length },
    };
  }

  // Keep the original input editable if the evaluation is cancelled.
  const parsed = parse(withClosedGroups(commitEntry(state)));
  if (!parsed.ok) {
    return { ...state, phase: 'error', error: { kind: 'parse', ...parsed.error } };
  }
  return {
    ...state,
    phase: 'evaluating',
    pending: { id: state.nextId, node: parsed.node, precision: state.precision },
    nextId: state.nextId + 1,
  };
}

function backspace(state: CalculatorState): CalculatorState {
  if (state.entry) return { ...state, entry: state.entry.slice(0, -1) };
  if (!state.tokens.length) return state;

  const tokens = state.tokens.slice(0, -1);
  const last = tokens.at(-1);
  if (last?.kind === 'number') {
    return { ...state, tokens: tokens.slice(0, -1), entry: last.text };
  }
  return { ...state, tokens };
}

export function calculatorReducer(state: CalculatorState, action: CalculatorAction): CalculatorState {
  switch (action.type) {
    case 'clear':
      return clear(state);
    case 'fix': {
      const next = (presets.indexOf(state.precision) + 1) % presets.length;
      return { ...state, precision: presets[next] };
    }
    case 'evaluationFinished': {
      if (state.pending?.id !== action.id) return state;
      const { result } = action;
      if (result.ok) {
        return { ...clear(state), phase: 'result', entry: result.value, ans: result.value };
      }
      if (result.error.kind === 'aborted') {
        return { ...state, phase: 'editing', pending: null };
      }
      return { ...state, phase: 'error', pending: null, error: result.error };
    }
  }

  if (state.phase === 'evaluating') return state;
  if (state.phase === 'result' || state.phase === 'error') {
    if (action.type === 'equals' || action.type === 'close') return state;
    if (action.type === 'backspace' || action.type === 'operator' || action.type === 'negate') {
      state = { ...state, phase: 'editing', error: null };
    } else {
      state = clear(state);
    }
  }

  const { entry, tokens, ans } = state;
  const last = tokens.at(-1);
  const afterGroup = last?.kind === 'close';
  switch (action.type) {
    case 'equals':
      return startEvaluation(state);
    case 'backspace':
      return backspace(state);
    case 'digit':
      if (afterGroup || entry.length >= maxOperandLength) return state;
      return { ...state, entry: entry.replace(/^(-?)0$/, '$1') + action.digit };
    case 'decimal':
      if (afterGroup || entry.length >= maxOperandLength || entry.includes('.')) return state;
      return { ...state, entry: entry + (entry === '' || entry === '-' ? '0.' : '.') };
    case 'negate':
      if (afterGroup || (entry.length >= maxOperandLength && !entry.startsWith('-'))) return state;
      return { ...state, entry: entry.startsWith('-') ? entry.slice(1) : '-' + entry };
    case 'ans':
      if (afterGroup || entry || ans === null) return state;
      return { ...state, entry: ans };
    case 'open':
    case 'sqrt':
      if (afterGroup || entry) return state;
      return { ...state, tokens: [...tokens, { kind: action.type }] };
    case 'close':
      if ((!entry && !afterGroup) || entry === '-') return state;
      if (withClosedGroups(tokens).length === tokens.length) return state;
      return { ...state, tokens: [...commitEntry(state), { kind: 'close' }], entry: '' };
    case 'operator': {
      const operator: Token = { kind: 'operator', op: action.op };
      if (!entry && last?.kind === 'operator') {
        return { ...state, tokens: [...tokens.slice(0, -1), operator] };
      }
      if ((!entry && !afterGroup) || entry === '-') return state;
      return { ...state, tokens: [...commitEntry(state), operator], entry: '' };
    }
  }
}
