import { useEffect, useReducer } from 'react';

import { createHttpCalculator } from '../api/httpCalculator';
import type { Calculator } from '../engine/calculator';
import { evaluate } from '../engine/evaluator';
import { calculatorReducer, initialState } from '../state/calculatorReducer';

const defaultCalculator = createHttpCalculator();

export function useCalculator(calculator: Calculator = defaultCalculator) {
  const [state, dispatch] = useReducer(calculatorReducer, initialState);
  const pending = state.pending;

  useEffect(() => {
    if (!pending) return;
    const controller = new AbortController();
    let active = true;
    const signal = controller.signal;
    const options = pending.precision === undefined
      ? { signal }
      : { signal, precision: pending.precision };

    void evaluate(pending.node, calculator, options).then(
      (result) => {
        if (active && !signal.aborted) {
          dispatch({ type: 'evaluationFinished', id: pending.id, result });
        }
      },
      () => {
        if (active && !signal.aborted) {
          dispatch({
            type: 'evaluationFinished', id: pending.id,
            result: { ok: false, error: {
              kind: 'calculation', code: 'internal_error',
              message: 'The calculator service ran into a problem', span: pending.node.span,
            } },
          });
        }
      },
    );

    return () => {
      active = false;
      controller.abort();
    };
  }, [pending, calculator]);

  return { state, dispatch };
}
