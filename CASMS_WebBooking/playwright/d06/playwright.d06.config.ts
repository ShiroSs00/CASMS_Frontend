import { defineConfig } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const appRoot = path.resolve(__dirname, '../..')

export default defineConfig({
  testDir: __dirname,
  testMatch: /.*\.spec\.ts$/,
  timeout: 45_000,
  retries: 0,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5192',
    viewport: { width: 1440, height: 900 },
    actionTimeout: 10_000,
  },
  webServer: {
    command: 'npx vite --mode backend-local --host 127.0.0.1 --port 5192 --strictPort',
    cwd: appRoot,
    port: 5192,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      ...process.env,
      VITE_API_BASE_URL: '/api',
      CASMS_API_PROXY_TARGET: 'http://127.0.0.1:1',
    },
  },
})
