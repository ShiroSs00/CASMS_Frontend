import config from './wf-simplify.config'
import { defineConfig } from '@playwright/test'
export default defineConfig({...config,testMatch:['wf-simplify.spec.ts','wf-s08-r01.spec.ts'],outputDir:'../artifacts/wf-s08-r01',timeout:45000})
