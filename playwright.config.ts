import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/runtime',
  projects: [{ name: 'webkit-iphone-14', use: { ...devices['iPhone 14'] } }],
})
