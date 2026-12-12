import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/main.ts'],
  format: ['esm'],
  target: 'node22',
  clean: true,
  // El paquete compartido se publica como código TypeScript: se incluye en el bundle.
  noExternal: ['@ai-office/shared'],
});
