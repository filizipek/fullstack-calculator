export type Operator = '+' | '-' | '*' | '/' | '%' | '^';

/** One unit of the expression the user has typed. */
export type Token =
  | { kind: 'number'; text: string } // already in the API's strict operand format, e.g. "-12.5"
  | { kind: 'operator'; op: Operator }
  | { kind: 'open' }
  | { kind: 'sqrt' } // the "√(" key: opens a group that must be closed
  | { kind: 'close' };

export type Node =
  | { type: 'number'; value: string }
  | { type: 'binary'; op: Operator; left: Node; right: Node }
  | { type: 'sqrt'; operand: Node };
