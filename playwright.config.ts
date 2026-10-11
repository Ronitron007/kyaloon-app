import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/runtime',
  projects: [{ name: 'webkit', use: { ...devices['iPhone 14'] } }],
})
