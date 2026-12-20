import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolveRuntimeMode, resolveCleanCoreApiBaseUrl } from '../src/shared/api/clean-core-env.ts'

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
test('Clean Core is the only web entry and build retains typecheck', () => {
  const { scripts } = JSON.parse(read('package.json'))
  assert.equal(scripts.build, 'tsc -b && vite build --mode backend-clean-core')
  assert.equal(scripts.dev, 'npm run dev:clean-core')
  assert.match(scripts['dev:clean-core'], /--mode backend-clean-core/)
  assert.match(scripts.preview, /--mode backend-clean-core/)
  const provider = read('src/app/providers.tsx')
  assert.match(provider, /createCleanCore(Admin|Booking)Router[(][)]/)
  assert.doesNotMatch(provider, /from '[.]\/router'|isCleanCoreMode/)
  assert.equal(resolveRuntimeMode({ MODE: 'backend-clean-core' }), 'clean-core')
  assert.throws(() => resolveRuntimeMode({ MODE: 'backend-clean-core', VITE_CASMS_RUNTIME_MODE: 'legacy' }))
  assert.throws(() => resolveCleanCoreApiBaseUrl('https://example.com/api'))
})

test('API precedes the SPA fallback and keeps the prefix once', () => {
  const { rewrites, buildCommand } = JSON.parse(read('vercel.json'))
  assert.equal(buildCommand, 'npm run build:clean-core')
  assert.equal(rewrites[0].destination, 'https://fcraft.io.vn/api/:path*')
  assert.equal(rewrites[0].source, '/api/:path*')
  const target = new URL(rewrites[0].destination)
  assert.equal(target.protocol, 'https:')
  assert.equal(target.pathname, '/api/:path*')
  assert.equal(rewrites.at(-1).destination, '/index.html')
})
