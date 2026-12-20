import { fileURLToPath, URL } from 'node:url'

import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, normalizePath } from 'vite'

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

function validateCleanCoreProxyOrigin(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) {
    throw new Error('CASMS_CLEAN_CORE_API_TARGET (or CASMS_API_PROXY_TARGET) is required in backend-clean-core mode; refusing silent fallback to legacy 8080 or remote origin.')
  }
  if (trimmed.startsWith('//') || /\s/.test(trimmed) || trimmed.includes('\\')) {
    throw new Error('Invalid Clean Core proxy target: protocol-relative URLs, whitespace, and backslashes are not allowed.')
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error(`Invalid Clean Core proxy target URL ("${trimmed}").`)
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`Invalid Clean Core proxy protocol "${parsed.protocol}"; expected http: or https:.`)
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error(`Clean Core proxy target must point to a loopback host (127.0.0.1/localhost/::1); refusing remote host "${parsed.hostname}".`)
  }
  if (!parsed.port || !/^\d+$/.test(parsed.port)) {
    throw new Error('Clean Core proxy target must specify an explicit loopback port confirmed for be01a.')
  }
  if (parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new Error('Clean Core proxy target must be a clean HTTP(S) loopback origin without credentials, path, query, or hash.')
  }
  return parsed.origin
}

export function resolveApiProxyTarget(mode: string, env: Record<string, string>, command: 'serve' | 'build' = 'serve'): string {
  const configured = (env.CASMS_API_PROXY_TARGET || '').trim()
  const runtimeFlag = (env.VITE_CASMS_RUNTIME_MODE || '').trim()

  if (mode !== 'backend-clean-core' && runtimeFlag === 'clean-core') {
    throw new Error(`Conflicting environment: VITE_CASMS_RUNTIME_MODE=clean-core is forbidden in "${mode}" mode; use "--mode backend-clean-core" so Clean Core isolation guards apply.`)
  }

  if (mode === 'backend-clean-core') {
    if (runtimeFlag && runtimeFlag !== 'clean-core') {
      throw new Error(`Conflicting environment: mode "backend-clean-core" cannot run with VITE_CASMS_RUNTIME_MODE="${runtimeFlag}".`)
    }
    const cleanOnly = (env.CASMS_CLEAN_CORE_API_TARGET || '').trim()
    if (cleanOnly && configured && cleanOnly.replace(/\/+$/, '') !== configured.replace(/\/+$/, '')) {
      throw new Error('Conflicting Clean Core proxy targets: CASMS_CLEAN_CORE_API_TARGET and CASMS_API_PROXY_TARGET must match when both are set.')
    }
    const cleanTarget = cleanOnly || configured
    const viteBase = (env.VITE_API_BASE_URL || '/api').trim()
    if (viteBase !== '/api') {
      throw new Error(`VITE_API_BASE_URL must be "/api" in backend-clean-core mode (got "${viteBase}"); refusing non-proxy or double /api base URL.`)
    }
    if (command === 'build' && !cleanTarget) {
      return 'http://127.0.0.1:8081'
    }
    return validateCleanCoreProxyOrigin(cleanTarget)
  }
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
  if (mode !== 'backend-clean-core') {
    throw new Error('Use npm run dev, build or preview with backend-clean-core mode.')
  }
  const appDir = fileURLToPath(new URL('.', import.meta.url))
  // Static builds use same-origin rewrites. Only dev and preview need a local proxy.
  if (command === 'build') {
    process.env.VITE_CASMS_RUNTIME_MODE = 'clean-core'
    process.env.VITE_API_BASE_URL = '/api'
  }
  const env = command === 'build'
    ? { VITE_CASMS_RUNTIME_MODE: 'clean-core', VITE_API_BASE_URL: '/api' }
    : loadEnv(mode, appDir, '')
  const apiTarget = resolveApiProxyTarget(mode, env, command)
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
  preview: {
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
