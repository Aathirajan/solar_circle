import { defineConfig } from 'vitest/config';

// Minimal runner for dependency-free security unit tests under
// lib/__tests__ (pure validators, seat-conflict decisions, key-shape
// guards). Database/RLS isolation tests stay manual on preview until
// preview credentials are available — see docs/phase0-preview-verification.md.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['lib/__tests__/**/*.test.ts'],
  },
});
