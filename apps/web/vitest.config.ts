import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

const vazio = resolve(import.meta.dirname, 'test', 'vazio.ts')

export default defineConfig({
  resolve: {
    alias: [
      { find: /^server-only$/, replacement: vazio },
      { find: /^client-only$/, replacement: vazio },
      { find: /^@\//, replacement: `${resolve(import.meta.dirname)}/` },
    ],
  },
  test: {
    environment: 'node',
    include: ['**/*.test.{ts,tsx}'],
    exclude: ['node_modules/**', '.next/**'],
  },
})
