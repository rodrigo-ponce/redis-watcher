// jest-dom añade matchers como toBeInTheDocument() a expect de Vitest
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Sin `globals` en Vitest, Testing Library no desmonta los componentes entre tests
afterEach(() => {
  cleanup();
});
