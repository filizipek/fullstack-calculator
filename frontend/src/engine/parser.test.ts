import { describe, expect, it } from 'vitest';

import { MAX_TOKENS, parse, withClosedGroups, type ParseErrorCode } from './parser';
import type { Node, Token } from './types';

// Test helper: whitespace-separated tokens, so "5 - -3" is unambiguous.
function lex(src: string): Token[] {
  return src
    .split(/\s+/)
    .filter(Boolean)
    .map((s): Token => {
      switch (s) {
        case '(':
          return { kind: 'open' };
        case ')':
          return { kind: 'close' };
        case '√(':
          return { kind: 'sqrt' };
        case '+':
        case '-':
        case '*':
        case '/':
        case '%':
        case '^':
          return { kind: 'operator', op: s };
        default:
          return { kind: 'number', text: s };
      }
    });
}

// Prefix notation makes tree shape easy to assert: "2 + 3 * 4" -> "(+ 2 (* 3 4))".
function show(n: Node): string {
  switch (n.type) {
    case 'number':
      return n.value;
    case 'binary':
      return `(${n.op} ${show(n.left)} ${show(n.right)})`;
    case 'sqrt':
      return `(√ ${show(n.operand)})`;
  }
}

function parsed(src: string): string {
  const result = parse(lex(src));
  if (!result.ok) throw new Error(`"${src}" should parse, got ${result.error.code}`);
  return show(result.node);
}

describe('parse: structure and precedence', () => {
  it.each<[string, string]>([
    ['42', '42'],
    ['-1.5', '-1.5'],
    ['1 + 2', '(+ 1 2)'],
    // precedence: * / % bind tighter than + -
    ['2 + 3 * 4', '(+ 2 (* 3 4))'],
    ['2 * 3 + 4', '(+ (* 2 3) 4)'],
    ['10 - 6 / 3', '(- 10 (/ 6 3))'],
    ['1 + 15 % 200', '(+ 1 (% 15 200))'],
    ['15 % 200 + 1', '(+ (% 15 200) 1)'],
    // left associativity
    ['8 - 3 - 2', '(- (- 8 3) 2)'],
    ['8 / 4 / 2', '(/ (/ 8 4) 2)'],
    ['2 * 3 / 4', '(/ (* 2 3) 4)'],
    // ^ binds tighter than * and is right-associative
    ['2 * 3 ^ 2', '(* 2 (^ 3 2))'],
    ['2 ^ 3 * 4', '(* (^ 2 3) 4)'],
    ['2 ^ 3 ^ 2', '(^ 2 (^ 3 2))'],
    // negative literals belong to the number, so they bind tighter than ^
    ['-2 ^ 2', '(^ -2 2)'],
    ['2 ^ -3', '(^ 2 -3)'],
    ['5 - -3', '(- 5 -3)'],
  ])('%s  =>  %s', (src, want) => {
    expect(parsed(src)).toBe(want);
  });
});

describe('parse: parentheses and square root', () => {
  it.each<[string, string]>([
    ['( 1 + 2 ) * 3', '(* (+ 1 2) 3)'],
    ['2 * ( 3 + 4 )', '(* 2 (+ 3 4))'],
    ['( ( 5 ) )', '5'],
    ['2 ^ ( 1 + 2 )', '(^ 2 (+ 1 2))'],
    ['√( 9 )', '(√ 9)'],
    ['√( 1 + 8 ) * 2', '(* (√ (+ 1 8)) 2)'],
    ['2 + √( 4 )', '(+ 2 (√ 4))'],
    ['√( √( 16 ) )', '(√ (√ 16))'],
    ['2 ^ √( 4 )', '(^ 2 (√ 4))'],
    ['√( ( 1 + 3 ) * 4 )', '(√ (* (+ 1 3) 4))'],
  ])('%s  =>  %s', (src, want) => {
    expect(parsed(src)).toBe(want);
  });
});

describe('parse: errors', () => {
  it.each<[string, ParseErrorCode, number]>([
    ['', 'empty', 0],
    ['+', 'unexpected_token', 0],
    ['* 2', 'unexpected_token', 0],
    ['1 +', 'unexpected_end', 2],
    ['1 + * 2', 'unexpected_token', 2],
    ['1 2', 'unexpected_token', 1],
    ['2 ( 3 )', 'unexpected_token', 1],
    ['( 1 + 2 ) ( 3 )', 'unexpected_token', 5],
    [')', 'unexpected_token', 0],
    ['( 1 2 )', 'unexpected_token', 2],
    ['( )', 'unexpected_token', 1],
    ['√(', 'unexpected_end', 1],
    ['√( )', 'unexpected_token', 1],
    ['( 1 + 2', 'unbalanced', 4],
    ['√( 4', 'unbalanced', 2],
    ['1 + 2 )', 'unbalanced', 3],
    ['( 1 + 2 ) )', 'unbalanced', 5],
  ])('"%s" fails with %s at token %i', (src, code, index) => {
    const result = parse(lex(src));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toEqual({ code, index });
    }
  });

  it('accepts expressions up to the token limit and rejects longer ones', () => {
    const sum = (numbers: number) => lex(Array<string>(numbers).fill('1').join(' + '));
    const atLimit = sum(MAX_TOKENS / 2); // 2n - 1 = 99 tokens
    const overLimit = sum(MAX_TOKENS / 2 + 1); // 101 tokens

    expect(atLimit.length).toBeLessThanOrEqual(MAX_TOKENS);
    expect(parse(atLimit).ok).toBe(true);
    expect(overLimit.length).toBeGreaterThan(MAX_TOKENS);
    expect(parse(overLimit)).toEqual({ ok: false, error: { code: 'too_long', index: MAX_TOKENS } });
  });
});

describe('withClosedGroups', () => {
  const closed = (src: string) => {
    const result = parse(withClosedGroups(lex(src)));
    if (!result.ok) throw new Error(`"${src}" should parse after closing, got ${result.error.code}`);
    return show(result.node);
  };

  it.each<[string, string]>([
    ['( 1 + 2', '(+ 1 2)'],
    ['√( ( 4', '(√ 4)'],
    ['2 * ( 3 + √( 16', '(* 2 (+ 3 (√ 16)))'],
    ['( 1 + 2 )', '(+ 1 2)'],
  ])('"%s" becomes %s', (src, want) => {
    expect(closed(src)).toBe(want);
  });

  it('does not invent opening groups for stray closing parentheses', () => {
    const tokens = lex('1 + 2 )');
    expect(withClosedGroups(tokens)).toEqual(tokens);
    expect(parse(withClosedGroups(tokens)).ok).toBe(false);
  });

  it('does not mutate its input', () => {
    const tokens = lex('( 1');
    withClosedGroups(tokens);
    expect(tokens).toHaveLength(2);
  });
});
