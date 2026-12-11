import { fileURLToPath, URL } from 'node:url'

import react from '@vitejs/plugin-react'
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

export default defineConfig(({ mode }) => {
  const appDir = fileURLToPath(new URL('.', import.meta.url))
  const env = loadEnv(mode, appDir, '')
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
    port: 5174,
    strictPort: true,
    proxy: {
      '/api': { target: apiTarget, changeOrigin: true },
    },
  },
  resolve: {
    dedupe: ['react', 'react-dom', 'react-router'],
    alias: [
      { find: '@', replacement: fileURLToPath(new URL('./src', import.meta.url)) },
      { find: /^react$/, replacement: fileURLToPath(new URL('./node_modules/react/index.js', import.meta.url)) },
      { find: /^react-dom$/, replacement: fileURLToPath(new URL('./node_modules/react-dom/index.js', import.meta.url)) },
      { find: /^react-dom\/client$/, replacement: fileURLToPath(new URL('./node_modules/react-dom/client.js', import.meta.url)) },
      { find: /^react-router$/, replacement: fileURLToPath(new URL('./node_modules/react-router/dist/development/index.js', import.meta.url)) },
    ],
  },
  }
})
