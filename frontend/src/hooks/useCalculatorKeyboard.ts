import { useEffect, type Dispatch, type RefObject } from 'react';

import type { CalculatorAction, Digit } from '../state/calculatorReducer';

export function actionForKey(key: string): CalculatorAction | undefined {
  if (key.length === 1 && key >= '0' && key <= '9') {
    return { type: 'digit', digit: key as Digit };
  }
  switch (key) {
    case '.':
    case ',': return { type: 'decimal' };
    case '+': return { type: 'operator', op: '+' };
    case '-':
    case '−': return { type: 'operator', op: '-' };
    case '*':
    case '×': return { type: 'operator', op: '*' };
    case '/':
    case '÷': return { type: 'operator', op: '/' };
    case '%': return { type: 'operator', op: '%' };
    case '^': return { type: 'operator', op: '^' };
    case '(': return { type: 'open' };
    case ')': return { type: 'close' };
    case '√': return { type: 'sqrt' };
    case '=':
    case 'Enter': return { type: 'equals' };
    case 'Backspace': return { type: 'backspace' };
    case 'Escape': return { type: 'clear' };
    default: return undefined;
  }
}

export function useCalculatorKeyboard(
  root: RefObject<HTMLElement | null>,
  dispatch: Dispatch<CalculatorAction>,
) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target;
      if (target instanceof Element) {
        if (target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
        if (target !== document.body && !root.current?.contains(target)) return;
        // Let a focused button retain native keyboard activation.
        if (event.key === 'Enter' && target.closest('button')) return;
      }
      const action = actionForKey(event.key);
      if (!action) return;
      event.preventDefault();
      dispatch(action);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [root, dispatch]);
}
