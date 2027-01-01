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

test('V3-F03: formatEditorialTimePair dedupes identical VN minute, preserves same HH:mm across days, and shows both years across New Year', () => {
  // Identical instant on same VN day (12:00 VN = 05:00Z) -> single "12:00", never "12:00 → 12:00"
  const sameInstant = formatEditorialTimePair('2026-12-06T05:00:00Z', '2026-12-06T05:00:00Z');
  assert.equal(sameInstant.timeRange, '12:00');
  assert.equal(sameInstant.dateLabel, '06/12/2026');

  // Same HH:mm on DIFFERENT days -> keep arrow range
  const sameHourDiffDay = formatEditorialTimePair('2026-12-06T05:00:00Z', '2026-12-07T05:00:00Z');
  assert.equal(sameHourDiffDay.timeRange, '12:00 → 12:00');
  assert.equal(sameHourDiffDay.dateLabel, '06/12 → 07/12/2026');

  // UTC crossing VN midnight (17:00Z = 00:00 next VN day)
  const utcCrossVnMidnight = formatEditorialTimePair('2026-12-06T16:30:00Z', '2026-12-06T17:30:00Z');
  assert.equal(utcCrossVnMidnight.timeRange, '23:30 → 00:30');
  assert.equal(utcCrossVnMidnight.dateLabel, '06/12 → 07/12/2026');

  // Cross-year: 31/12/2026 -> 01/01/2027 must include both years
  const crossYear = formatEditorialTimePair('2026-12-31T15:00:00Z', '2027-01-01T02:00:00Z');
  assert.equal(crossYear.timeRange, '22:00 → 09:00');
  assert.equal(crossYear.dateLabel, '31/12/2026 → 01/01/2027');

  // One-side and malformed inputs
  const startOnly = formatEditorialTimePair('2026-12-06T05:00:00Z', null);
  assert.equal(startOnly.timeRange, '12:00');
  assert.equal(startOnly.dateLabel, '06/12/2026');

  const endOnly = formatEditorialTimePair(null, '2026-12-06T09:30:00Z');
  assert.equal(endOnly.timeRange, '16:30');
  assert.equal(endOnly.dateLabel, '06/12/2026');

  const malformed = formatEditorialTimePair('not-a-date', 'still-bad');
  assert.equal(malformed.timeRange, '—');
  assert.equal(malformed.dateLabel, null);
});
