import {defineConfig} from '@playwright/test'
import {fileURLToPath} from 'node:url'
export default defineConfig({
  testDir:'.', testMatch:'activity-manager-controls.spec.ts', workers:1, timeout:30000,
  outputDir:'../test-results/activity-manager-controls',
  use:{baseURL:'http://127.0.0.1:5186',viewport:{width:1280,height:800}},
  webServer:{cwd:fileURLToPath(new URL('..',import.meta.url)),command:'npx vite --port 5186 --strictPort --host 127.0.0.1',url:'http://127.0.0.1:5186',reuseExistingServer:false,timeout:60000},
})
