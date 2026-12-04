import {defineConfig} from '@playwright/test'
import {fileURLToPath} from 'node:url'
export default defineConfig({testDir:'.',testMatch:'booking-payment.spec.ts',workers:1,timeout:30000,
  outputDir:'../test-results/booking-payment',use:{viewport:{width:1440,height:900}},
  webServer:[
    {cwd:fileURLToPath(new URL('..',import.meta.url)),command:'npx vite --port 5194 --strictPort --host 127.0.0.1',url:'http://127.0.0.1:5194',reuseExistingServer:false,timeout:60000},
    {cwd:fileURLToPath(new URL('../../CASMS_WebBooking',import.meta.url)),command:'npx vite --port 5193 --strictPort --host 127.0.0.1',url:'http://127.0.0.1:5193',reuseExistingServer:false,timeout:60000},
  ]})
