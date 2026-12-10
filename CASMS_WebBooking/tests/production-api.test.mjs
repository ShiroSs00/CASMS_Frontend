import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { validateProductionApi } from '../scripts/api-config.ts'

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
test('same-origin production API has an HTTPS reverse proxy before SPA', () => {
  for (const value of [undefined, '', '/api']) assert.doesNotThrow(() => validateProductionApi(value, config.rewrites))
  for (const value of ['http://localhost:8080/api', 'http://127.0.0.1:8080/api', 'http://127.1/api', 'http://[::1]:8080/api', 'https://localhost/api', 'https://other.example/api', '//other.example/api', '/api/']) {
    assert.throws(() => validateProductionApi(value, config.rewrites), /must be \/api/)
  }
})
test('missing or shadowed API proxy fails closed', () => {
  for (const rules of [[], config.rewrites.slice(1), [...config.rewrites].reverse()]) {
    assert.throws(() => validateProductionApi(undefined, rules), /reverse proxy/)
  }
})
