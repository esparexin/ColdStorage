import { defineConfig } from 'vitest/config';

// Next.js preserves JSX for its build. Vitest needs executable JS to render components.
export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
});
