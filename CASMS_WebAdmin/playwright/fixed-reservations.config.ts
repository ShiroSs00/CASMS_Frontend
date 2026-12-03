import {defineConfig} from '@playwright/test'
import {fileURLToPath} from 'node:url'
export default defineConfig({
  testDir:'.',testMatch:'fixed-reservations.spec.ts',workers:1,timeout:30000,
  outputDir:'../test-results/fixed-reservations',
  use:{baseURL:'http://127.0.0.1:5184',viewport:{width:1440,height:900}},
  webServer:{cwd:fileURLToPath(new URL('..',import.meta.url)),command:'npx vite --port 5184 --strictPort --host 127.0.0.1',url:'http://127.0.0.1:5184',reuseExistingServer:false,timeout:60000},
})
