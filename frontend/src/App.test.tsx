import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import App from './App';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('renders the calculator keypad and display without making a request', () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  render(<App />);

  expect(screen.getByRole('group', { name: 'Expression' })).toBeInTheDocument();
  expect(screen.getByRole('group', { name: 'Current value' })).toHaveTextContent('0');
  expect(screen.getByRole('button', { name: '7' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Equals' })).toBeEnabled();
  expect(fetch).not.toHaveBeenCalled();
});
