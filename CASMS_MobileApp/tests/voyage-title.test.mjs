import assert from 'node:assert/strict';
import test from 'node:test';
import { formatEditorialTimePair, parseVoyageTitle } from '../src/lib/voyage-title.ts';

test('parseVoyageTitle splits OceVie concatenated cruise title into ship, route, duration badge and date', () => {
  const parsed = parseVoyageTitle(
    'Sóng Xanh – Cảng tàu khách quốc tế Hạ Long / Hang Sửng Sốt / Đảo Ti Tốp – 2N1Đ – 06/12/2026',
  );
  assert.equal(parsed.shipTitle, 'Sóng Xanh');
  assert.equal(parsed.durationBadge, '2N1Đ');
  assert.equal(parsed.routeSubtitle, 'Cảng tàu khách quốc tế Hạ Long · Hang Sửng Sốt · Đảo Ti Tốp');
  assert.equal(parsed.dateLabel, '06/12/2026');
});

test('parseVoyageTitle handles simple and empty titles gracefully', () => {
  const simple = parseVoyageTitle('Hải trình vịnh Hạ Long');
  assert.equal(simple.shipTitle, 'Hải trình vịnh Hạ Long');
  assert.equal(simple.durationBadge, null);
  assert.equal(simple.routeSubtitle, null);

  const empty = parseVoyageTitle('', 'OceVie Sóng Xanh');
  assert.equal(empty.shipTitle, 'OceVie Sóng Xanh');
});

test('formatEditorialTimePair formats same-day and overnight Vietnam UTC+7 ranges cleanly', () => {
  const sameDay = formatEditorialTimePair('2026-12-06T04:55:00Z', '2026-12-06T09:55:00Z');
  assert.equal(sameDay.timeRange, '11:55 → 16:55');
  assert.equal(sameDay.dateLabel, '06/12/2026');

  const overnight = formatEditorialTimePair('2026-12-06T03:00:00Z', '2026-12-07T02:36:00Z');
  assert.equal(overnight.timeRange, '10:00 → 09:36');
  assert.equal(overnight.dateLabel, '06/12 → 07/12/2026');

  const missing = formatEditorialTimePair(null, null);
  assert.equal(missing.timeRange, '—');
  assert.equal(missing.dateLabel, null);
});
