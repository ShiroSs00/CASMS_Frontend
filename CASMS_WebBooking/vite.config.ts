import { fileURLToPath, URL } from 'node:url'

import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { validateProductionApi } from './scripts/api-config.ts'
import { defineConfig, loadEnv, normalizePath } from 'vite'

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1'])

export function resolveApiProxyTarget(mode: string, env: Record<string, string>): string {
  const configured = (env.CASMS_API_PROXY_TARGET || '').trim()
  if (mode === 'deploy') {
    if (!configured) {
      throw new Error('CASMS_API_PROXY_TARGET is required in deploy mode; refusing silent fallback to http://127.0.0.1:8080.')
    }
    const deployTarget = new URL(configured)
    if (LOOPBACK_HOSTS.has(deployTarget.hostname)) {
      throw new Error('CASMS_API_PROXY_TARGET cannot point to a local loopback host in deploy mode.')
    }
    return configured
  }
  if (mode === 'backend-local') {
    const localUrl = configured || 'http://127.0.0.1:8080'
    const localTarget = new URL(localUrl)
    if (!LOOPBACK_HOSTS.has(localTarget.hostname)) {
      throw new Error('CASMS_API_PROXY_TARGET must point to a local loopback host in backend-local mode; refusing remote origin.')
    }
    return localUrl
  }
  return configured || 'http://127.0.0.1:8080'
}

export default defineConfig(({ mode, command }) => {
  const appDir = fileURLToPath(new URL('.', import.meta.url))
  const env = loadEnv(mode, appDir, '')
  if (command === 'build') {
    const config = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8'))
    validateProductionApi(env.VITE_API_BASE_URL, config.rewrites ?? [])
  }
  const apiTarget = resolveApiProxyTarget(mode, env)
  const target = new URL(apiTarget)
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password || target.pathname !== '/' || target.search || target.hash) throw new Error('CASMS_API_PROXY_TARGET must be an HTTP(S) origin without credentials or a path.')
  return {
  plugins: [
    {
      name: 'windows-refresh-self-import',
      apply: 'serve',
      enforce: 'pre',
      resolveId(source, importer) {
        // Fast Refresh emits a drive-qualified self-import on Windows.
        // Resolve only that exact module, leaving other imports to Vite.
        if (importer && /^[A-Za-z]:[\\/]/.test(source) && normalizePath(source) === normalizePath(importer.split('?')[0])) {
          return normalizePath(source)
        }
      },
    },
    react(),
  ],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: apiTarget, changeOrigin: true },
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  }
})
