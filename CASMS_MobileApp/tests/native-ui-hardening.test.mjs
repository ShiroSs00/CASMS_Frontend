import assert from 'node:assert/strict';
import test from 'node:test';
import { brand, lightTheme } from '../src/constants/ocevie.ts';

function luminance(hex) {
  return hex
    .slice(1)
    .match(/../g)
    .map(v => parseInt(v, 16) / 255)
    .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
}
const contrast = (a, b) => {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

test('OceVie input boundary and focus meet non-text contrast while readable text meets AA', () => {
  for (const surface of [brand.white, lightTheme.background]) {
    assert.ok(contrast(lightTheme.controlBorder, surface) >= 3);
    assert.ok(contrast(brand.teal, surface) >= 3);
    assert.ok(contrast(lightTheme.textSecondary, surface) >= 4.5);
    assert.ok(contrast(lightTheme.placeholder, surface) >= 4.5);
  }
});
