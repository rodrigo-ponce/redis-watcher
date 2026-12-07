import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import App from './App';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    json: async () => ({}),
  })));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('renders the connections heading', () => {
  render(<App />);
  expect(screen.getByText(/redis connections/i)).toBeInTheDocument();
});
