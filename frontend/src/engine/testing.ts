import { parse } from './parser';
import type { Node, Token } from './types';

/** Test helper: whitespace-separated source -> tokens ("5 - -3" is unambiguous). */
export function lex(src: string): Token[] {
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

/** Test helper: parse or fail the test immediately. */
export function tree(src: string): Node {
  const result = parse(lex(src));
  if (!result.ok) throw new Error(`"${src}" should parse, got ${result.error.code}`);
  return result.node;
}