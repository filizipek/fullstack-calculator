import type { Node, Operator, Token } from './types';

/** Upper bound on expression length; bounds parser depth and the number of API calls. */
export const MAX_TOKENS = 100;

export type ParseErrorCode =
  | 'empty'
  | 'too_long'
  | 'unexpected_token'
  | 'unexpected_end'
  | 'unbalanced';

export interface ParseError {
  code: ParseErrorCode;
  /** Index of the offending token (== tokens.length when input ended too early). */
  index: number;
}

export type ParseResult = { ok: true; node: Node } | { ok: false; error: ParseError };

class SyntaxFailure extends Error {
  readonly code: ParseErrorCode;
  readonly index: number;
  constructor(code: ParseErrorCode, index: number) {
    super(code);
    this.code = code;
    this.index = index;
  }
}

/**
 * Parses tokens into an expression tree. Grammar, loosest to tightest:
 *
 *   expr  := term  (('+' | '-') term)*
 *   term  := power (('*' | '/' | '%') power)*
 *   power := atom  ('^' power)?              right-associative
 *   atom  := number | '(' expr ')' | '√(' expr ')'
 *
 * Never throws for bad input: failures come back as a ParseResult.
 */
export function parse(tokens: readonly Token[]): ParseResult {
  if (tokens.length === 0) return { ok: false, error: { code: 'empty', index: 0 } };
  if (tokens.length > MAX_TOKENS) {
    return { ok: false, error: { code: 'too_long', index: MAX_TOKENS } };
  }
  try {
    return { ok: true, node: parseTokens(tokens) };
  } catch (e) {
    if (e instanceof SyntaxFailure) {
      return { ok: false, error: { code: e.code, index: e.index } };
    }
    throw e;
  }
}

/** Appends the closing parentheses needed to balance open groups, like "=" on a Casio. */
export function withClosedGroups(tokens: readonly Token[]): Token[] {
  let depth = 0;
  for (const t of tokens) {
    if (t.kind === 'open' || t.kind === 'sqrt') depth++;
    else if (t.kind === 'close' && depth > 0) depth--;
  }
  const closers = Array.from({ length: depth }, (): Token => ({ kind: 'close' }));
  return [...tokens, ...closers];
}

type OperatorToken = Extract<Token, { kind: 'operator' }>;

function isOp(t: Token | undefined, ...ops: Operator[]): t is OperatorToken {
  return t?.kind === 'operator' && ops.includes(t.op);
}

function binary(op: Operator, left: Node, right: Node): Node {
  return {
    type: 'binary', op, left, right,
    span: { start: left.span.start, end: right.span.end },
  };
}

function parseTokens(tokens: readonly Token[]): Node {
  let pos = 0;
  const peek = (): Token | undefined => tokens[pos];

  const expr = (): Node => {
    let left = term();
    for (let t = peek(); isOp(t, '+', '-'); t = peek()) {
      pos++;
      left = binary(t.op, left, term());
    }
    return left;
  };

  const term = (): Node => {
    let left = power();
    for (let t = peek(); isOp(t, '*', '/', '%'); t = peek()) {
      pos++;
      left = binary(t.op, left, power());
    }
    return left;
  };

  const power = (): Node => {
    const base = atom();
    if (isOp(peek(), '^')) {
      pos++;
      return binary('^', base, power());
    }
    return base;
  };

  const expectClose = (): void => {
    const t = peek();
    if (t === undefined) throw new SyntaxFailure('unbalanced', pos);
    if (t.kind !== 'close') throw new SyntaxFailure('unexpected_token', pos);
    pos++;
  };

  const atom = (): Node => {
    const start = pos;
    const t = peek();
    if (t === undefined) throw new SyntaxFailure('unexpected_end', pos);
    switch (t.kind) {
      case 'number':
        pos++;
        return { type: 'number', value: t.text, span: { start, end: pos } };
      case 'sqrt':
      case 'open': {
        pos++;
        const inner = expr();
        expectClose();
        const span = { start, end: pos };
        return t.kind === 'sqrt'
          ? { type: 'sqrt', operand: inner, span }
          : { ...inner, span };
      }
      default:
        throw new SyntaxFailure('unexpected_token', pos);
    }
  };

  const node = expr();
  const rest = peek();
  if (rest !== undefined) {
    throw new SyntaxFailure(rest.kind === 'close' ? 'unbalanced' : 'unexpected_token', pos);
  }
  return node;
}
