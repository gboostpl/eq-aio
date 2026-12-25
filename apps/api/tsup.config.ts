import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/server.ts', 'src/worker.ts'],
  format: 'esm',
  target: 'node22',
  clean: true,
  // Pakiety workspace to źródła TS – muszą trafić do bundla.
  noExternal: [/^@eq\//],
});
