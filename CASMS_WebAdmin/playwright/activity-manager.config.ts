import {defineConfig} from '@playwright/test'
export default defineConfig({
  testDir:'.', testMatch:'activity-manager-controls.spec.ts', workers:1, timeout:30000,
  outputDir:'../test-results/activity-manager-controls',
  use:{baseURL:'http://127.0.0.1:5174',viewport:{width:1280,height:800}},
  webServer:{command:'npm run dev',url:'http://127.0.0.1:5174',reuseExistingServer:true,timeout:60000},
})
