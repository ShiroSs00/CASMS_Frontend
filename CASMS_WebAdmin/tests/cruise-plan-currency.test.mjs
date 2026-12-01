import assert from 'node:assert/strict'
import test from 'node:test'
import { chargeText } from '../src/features/cruises/model/plan-evidence.ts'

test('port fees follow the explicit sale or frozen snapshot currency', () => {
  const fee = { applicability: 'APPLICABLE', value: 250000 }
  assert.equal(chargeText(fee, false, 'VND'), '250.000 VND/người')
  assert.equal(chargeText(fee, false, 'USD'), '250.000 USD/người')
  assert.equal(chargeText(fee, false), '250.000 · Chưa xác định tiền tệ')
  assert.equal(chargeText({ applicability: 'APPLICABLE', value: 0.08 }, true, 'VND'), '8%')
  assert.equal(chargeText({ applicability: 'NOT_APPLICABLE' }, false, 'VND'), 'Không áp dụng')
})
