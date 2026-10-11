import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
    // Load global.css as text for the palette test. Vitest returns other CSS files empty.
    css: { include: [/global\.css/] },
  },
})
