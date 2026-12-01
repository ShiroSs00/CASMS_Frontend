import assert from 'node:assert/strict'
import test from 'node:test'
import { historyDifferences, historyValue } from '../src/features/itineraries/model/history-diff.ts'

test('history compares JSON snapshots by value, independently of property order', () => {
  assert.deepEqual(historyDifferences('{"portName":"A","stopOrder":1}', { stopOrder: 1, portName: 'A' }), [])
  assert.deepEqual(historyDifferences({ portName: 'A', stopOrder: 1 }, { portName: 'B', stopOrder: 1 }).map(r => r.path), [['portName']])
})
test('history preserves missing, null, zero, false and removed nested values distinctly', () => {
  const rows = historyDifferences({ stop: { notes: 'Old', capacity: 1 } }, { stop: { notes: null, capacity: 0, omitted: false } })
  assert.equal(rows.length, 3)
  assert.equal(historyValue(rows[1].after, rows[1].hasAfter), '0')
  assert.equal(historyValue(rows[2].after, rows[2].hasAfter), 'Không')
  assert.equal(historyValue(rows[2].before, rows[2].hadBefore), 'Không có trong bản ghi')
  assert.equal(historyValue(rows[0].after, rows[0].hasAfter), 'Chưa có giá trị')
  const removed = historyDifferences({ notes: 'Old' }, {})[0]
  assert.equal(removed.hasAfter, false)
})
test('opaque and array evidence is retained without fabricating entity semantics', () => {
  assert.equal(historyDifferences('old text', 'new text')[0].after, 'new text')
  assert.deepEqual(historyDifferences({ stops: [1, 2] }, { stops: [2, 1] })[0].after, [2, 1])
  assert.deepEqual(historyDifferences(null, null), [])
})

test('recorded numeric precision survives comparison without JSON rounding', () => {
  for (const [before, after] of [
    ['{"value":9007199254740992}', '{"value":9007199254740993}'],
    ['{"value":0.12345678901234567890}', '{"value":0.12345678901234567891}'],
  ]) {
    const rows = historyDifferences(before, after)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].before, before)
    assert.equal(rows[0].after, after)
  }
})
