import { defineConfig } from '@playwright/test'
import { fileURLToPath } from 'node:url'
const baseline = process.env.WF_BASELINE === '1'
export default defineConfig({
  testDir: '.', testMatch: 'wf-simplify.spec.ts', workers: 1, timeout: 45000,
  outputDir: '../artifacts/wf-simplify/' + (baseline ? 'before' : 'after'),
  use: { baseURL: 'http://127.0.0.1:5188', viewport: { width: 1440, height: 1000 } },
  webServer: { cwd: baseline ? fileURLToPath(new URL('../../.wf-simplify-baseline/CASMS_WebAdmin', import.meta.url)) : fileURLToPath(new URL('..', import.meta.url)),
    command: 'npx vite --host 127.0.0.1 --port 5188 --strictPort', url: 'http://127.0.0.1:5188', reuseExistingServer: false, timeout: 60000 },
})
