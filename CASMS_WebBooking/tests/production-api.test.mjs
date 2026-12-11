import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolveApiBaseUrl } from '../src/shared/api/api-base-url.ts'

test('1. Production with undefined environment variable returns /api', () => {
  assert.equal(resolveApiBaseUrl(true, undefined), '/api')
  assert.equal(resolveApiBaseUrl(true, ''), '/api')
  assert.equal(resolveApiBaseUrl(true, null), '/api')
})

test('2. Production with "- https://fcraft.io.vn/api" returns /api', () => {
  assert.equal(resolveApiBaseUrl(true, '- https://fcraft.io.vn/api'), '/api')
})

test('3. Production with "http://localhost:8080/api" still returns /api', () => {
  assert.equal(resolveApiBaseUrl(true, 'http://localhost:8080/api'), '/api')
})

test('4. Production with malformed absolute URL still returns /api', () => {
  assert.equal(resolveApiBaseUrl(true, 'https://fcraft.io.vn/api?foo=bar#baz'), '/api')
  assert.equal(resolveApiBaseUrl(true, '//fcraft.io.vn/api'), '/api')
  assert.equal(resolveApiBaseUrl(true, 'not-a-valid-url'), '/api')
})

test('5. Development defaults to /api', () => {
  assert.equal(resolveApiBaseUrl(false, undefined), '/api')
  assert.equal(resolveApiBaseUrl(false, '   '), '/api')
  assert.equal(resolveApiBaseUrl(false, '/api/'), '/api')
})

test('6. Development accepts valid absolute HTTP(S) URL and normalizes trailing slashes', () => {
  assert.equal(resolveApiBaseUrl(false, ' https://fcraft.io.vn/api/ '), 'https://fcraft.io.vn/api')
  assert.equal(resolveApiBaseUrl(false, 'http://127.0.0.1:8080/api///'), 'http://127.0.0.1:8080/api')
})

test('7. Development rejects malformed Markdown list prefix', () => {
  assert.throws(() => resolveApiBaseUrl(false, '- https://fcraft.io.vn/api'), /list prefix/i)
  assert.throws(() => resolveApiBaseUrl(false, '* /api'), /list prefix/i)
})

test('8. Development rejects invalid URL formats, protocol-relative URLs, credentials, query strings, and fragments', () => {
  assert.throws(() => resolveApiBaseUrl(false, '//fcraft.io.vn/api'))
  assert.throws(() => resolveApiBaseUrl(false, 'https://user:pass@fcraft.io.vn/api'))
  assert.throws(() => resolveApiBaseUrl(false, 'https://fcraft.io.vn/api?x=1'))
  assert.throws(() => resolveApiBaseUrl(false, 'https://fcraft.io.vn/api#hash'))
  assert.throws(() => resolveApiBaseUrl(false, 'ftp://fcraft.io.vn/api'))
  assert.throws(() => resolveApiBaseUrl(false, 'fcraft.io.vn/api'))
})

test('9. Vercel API rewrite points to https://fcraft.io.vn/api/:path*', () => {
  const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
  assert.ok(Array.isArray(vercel.rewrites), 'vercel.json must define rewrites array')
  const apiRule = vercel.rewrites.find(rule => rule.source === '/api/:path*')
  assert.ok(apiRule, 'Missing /api/:path* rewrite')
  assert.equal(apiRule.destination, 'https://fcraft.io.vn/api/:path*')
})

test('10. API rewrite precedes SPA fallback', () => {
  const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
  assert.ok(Array.isArray(vercel.rewrites), 'vercel.json must define rewrites array')
  const apiIndex = vercel.rewrites.findIndex(
    rule => rule.source === '/api/:path*' && rule.destination === 'https://fcraft.io.vn/api/:path*',
  )
  const spaIndex = vercel.rewrites.findIndex(
    rule => rule.source === '/(.*)' && rule.destination === '/index.html',
  )
  assert.notEqual(apiIndex, -1, 'Missing /api/:path* -> https://fcraft.io.vn/api/:path* rewrite')
  assert.notEqual(spaIndex, -1, 'Missing /(.*) -> /index.html SPA fallback rewrite')
  assert.ok(apiIndex < spaIndex, 'API rewrite MUST precede SPA fallback')
})
