import test from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeInternalReturnPath } from '../src/features/planning-clean-core/planning-integrity.ts'

test('B07: sanitizeInternalReturnPath preserves valid internal list filters & page while rejecting unsafe URLs', () => {
  assert.equal(
    sanitizeInternalReturnPath('/cm/cruises?status=DRAFT&page=2&q=Ha+Long', '/cm/cruises'),
    '/cm/cruises?status=DRAFT&page=2&q=Ha+Long',
  )
  assert.equal(
    sanitizeInternalReturnPath('/ops/cruises?status=PENDING_APPROVAL', '/ops/cruises'),
    '/ops/cruises?status=PENDING_APPROVAL',
  )
  assert.equal(
    sanitizeInternalReturnPath('/cm/templates?status=ACTIVE&q=HL&page=1', '/cm/templates'),
    '/cm/templates?status=ACTIVE&q=HL&page=1',
  )

  // Rejects external URLs, protocol-relative URLs, traversal, and cross-role basePaths
  assert.equal(sanitizeInternalReturnPath('https://evil.example/cm/cruises', '/cm/cruises'), '/cm/cruises')
  assert.equal(sanitizeInternalReturnPath('//evil.example/cm/cruises', '/cm/cruises'), '/cm/cruises')
  assert.equal(sanitizeInternalReturnPath('/cm/cruises/../ops/cruises', '/cm/cruises'), '/cm/cruises')
  assert.equal(sanitizeInternalReturnPath('/ops/cruises?status=DRAFT', '/cm/cruises'), '/cm/cruises')
  assert.equal(sanitizeInternalReturnPath(null, '/asm/cruises'), '/asm/cruises')

  // Strips sensitive query keys
  assert.equal(
    sanitizeInternalReturnPath('/cm/cruises?status=DRAFT&token=secret123&password=abc&page=1', '/cm/cruises'),
    '/cm/cruises?status=DRAFT&page=1',
  )
})
