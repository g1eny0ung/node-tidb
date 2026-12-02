import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts', 'src/callback.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  target: 'node22',
  deps: {
    neverBundle: ['mysql2', 'mysql2/promise'],
  },
})
