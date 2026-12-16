import { describe, expect, it } from 'vitest';

import { tree } from './testing';
import type { Node, Span } from './types';

type Binary = Extract<Node, { type: 'binary' }>;
type Sqrt = Extract<Node, { type: 'sqrt' }>;

function binary(n: Node): Binary {
  if (n.type !== 'binary') throw new Error(`expected binary node, got ${n.type}`);
  return n;
}

function sqrt(n: Node): Sqrt {
  if (n.type !== 'sqrt') throw new Error(`expected sqrt node, got ${n.type}`);
  return n;
}

const span = (start: number, end: number): Span => ({ start, end });

describe('node spans: root', () => {
  it.each<[string, Span]>([
    ['42', span(0, 1)],
    ['-2 ^ 2', span(0, 3)],
    ['1 + 2', span(0, 3)],
    ['2 + 3 * 4', span(0, 5)],
    ['( 1 + 2 ) * 3', span(0, 7)],
    ['( ( 5 ) )', span(0, 5)], // groups widen the span to include their parentheses
    ['√( 4 )', span(0, 3)],
    ['√( 1 + 8 ) * 2', span(0, 7)],
  ])('%s  =>  %j', (src, want) => {
    expect(tree(src).span).toEqual(want);
  });
});

describe('node spans: children', () => {
  it('precedence: the tighter-binding operation has the narrower span', () => {
    const root = binary(tree('2 + 3 * 4'));
    expect(root.left.span).toEqual(span(0, 1));
    expect(root.right.span).toEqual(span(2, 5));
  });

  it('left associativity nests to the left', () => {
    const root = binary(tree('8 - 3 - 2'));
    expect(root.left.span).toEqual(span(0, 3));
    expect(root.right.span).toEqual(span(4, 5));
  });

  it('right associativity nests to the right', () => {
    const root = binary(tree('2 ^ 3 ^ 2'));
    expect(root.left.span).toEqual(span(0, 1));
    expect(root.right.span).toEqual(span(2, 5));
  });

  it('a parenthesized operand includes its parentheses', () => {
    const root = binary(tree('( 1 + 2 ) * 3'));
    expect(root.left.span).toEqual(span(0, 5));
    expect(root.right.span).toEqual(span(6, 7));
  });

  it('a sqrt node spans its "√(" and ")" tokens; its operand spans only its contents', () => {
    const root = binary(tree('√( 1 + 8 ) * 2'));
    const root_sqrt = sqrt(root.left);
    expect(root_sqrt.span).toEqual(span(0, 5));
    expect(root_sqrt.operand.span).toEqual(span(1, 4));
  });

  it('group spans for a doubly parenthesized operation', () => {
    const root = binary(tree('( ( 1 + 2 ) ) * 3'));
    expect(root.left.span).toEqual(span(0, 7));
  });
});

describe('node spans: invariants', () => {
  function check(n: Node, tokenCount: number): void {
    expect(n.span.start).toBeGreaterThanOrEqual(0);
    expect(n.span.end).toBeLessThanOrEqual(tokenCount);
    expect(n.span.start).toBeLessThan(n.span.end);

    if (n.type === 'binary') {
      for (const child of [n.left, n.right]) {
        expect(child.span.start).toBeGreaterThanOrEqual(n.span.start);
        expect(child.span.end).toBeLessThanOrEqual(n.span.end);
        check(child, tokenCount);
      }
      expect(n.left.span.end).toBeLessThanOrEqual(n.right.span.start); // no overlap, in order
    } else if (n.type === 'sqrt') {
      expect(n.operand.span.start).toBeGreaterThan(n.span.start); // after "√("
      expect(n.operand.span.end).toBeLessThan(n.span.end); // before ")"
      check(n.operand, tokenCount);
    }
  }

  it.each([
    '1 + 2 * 3 - 4 / 5',
    '2 ^ 3 ^ 2 * 4',
    '( 1 + 2 ) * ( 3 - 4 ) / 5',
    '√( ( 1 + 3 ) * 4 ) + 2 ^ √( 9 )',
    '15 % 200 + -3',
  ])('%s: spans are ordered, nested and in range', (src) => {
    check(tree(src), src.split(/\s+/).length);
  });
});