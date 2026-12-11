import { defineConfig } from '@playwright/test'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  testDir: '.',
  testMatch: 'd05.spec.ts',
  workers: 1,
  timeout: 45000,
  outputDir: '../../test-results/d05-ship-ops',
  use: {
    baseURL: 'http://127.0.0.1:5189',
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    command: 'npx vite --mode backend-local --port 5189 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:5189',
    reuseExistingServer: false,
    timeout: 60000,
    env: {
      ...process.env,
      VITE_API_BASE_URL: '/api',
      CASMS_API_PROXY_TARGET: 'http://127.0.0.1:1',
    },
  },
})
