import { defineConfig } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const webAdminDir = path.resolve(__dirname, '../..')

export default defineConfig({
  testDir: __dirname,
  testMatch: /eco-r1\.spec\.ts/,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5193',
    viewport: { width: 1440, height: 900 },
    trace: 'off',
  },
  webServer: {
    command: 'npx vite --mode backend-local --host 127.0.0.1 --port 5193 --strictPort',
    cwd: webAdminDir,
    url: 'http://127.0.0.1:5193',
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      ...process.env,
      VITE_API_BASE_URL: '/api',
      CASMS_API_PROXY_TARGET: 'http://127.0.0.1:1',
    },
  },
})
