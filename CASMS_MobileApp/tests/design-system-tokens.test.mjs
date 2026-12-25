import assert from 'node:assert/strict';
import test from 'node:test';
import { darkColors, getThemeTokens, lightColors, radii, space } from '../src/design-system/tokens.ts';

function luminance(hex) {
  return hex
    .slice(1)
    .match(/../g)
    .map(v => parseInt(v, 16) / 255)
    .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
}

function contrast(a, b) {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

test('Design System Light & Dark Mode text and control contrast meet WCAG AA', () => {
  for (const palette of [lightColors, darkColors]) {
    for (const canvas of [palette.background, palette.surface]) {
      assert.ok(contrast(palette.textPrimary, canvas) >= 7, `${palette.scheme} textPrimary contrast on ${canvas}`);
      assert.ok(contrast(palette.textSecondary, canvas) >= 4.5, `${palette.scheme} textSecondary contrast on ${canvas}`);
      assert.ok(contrast(palette.borderStrong, canvas) >= 3, `${palette.scheme} borderStrong non-text contrast on ${canvas}`);
      assert.ok(contrast(palette.accent, canvas) >= 3, `${palette.scheme} accent contrast on ${canvas}`);
    }
    assert.ok(
      contrast(palette.primaryActionText, palette.primaryAction) >= 4.5,
      `${palette.scheme} primary CTA text contrast`,
    );
    assert.ok(
      contrast(palette.textOnHero, palette.heroSurface) >= 7,
      `${palette.scheme} hero title contrast`,
    );
  }
});

test('Design System spacing follows strict 4px/8px grid and Android glass fallback uses >= 0.85 opacity', () => {
  for (const [key, val] of Object.entries(space)) {
    assert.equal(val % 4, 0, `space.${key} (${val}) must be a multiple of 4px`);
  }
  assert.ok(radii.bento >= 20 && radii.pill === 999);

  for (const scheme of ['light', 'dark']) {
    const tokens = getThemeTokens(scheme);
    const m = tokens.colors.glassSurfaceFallback.match(/rgba\([^,]+,[^,]+,[^,]+,\s*([0-9.]+)\)/);
    assert.ok(m, `${scheme} glassSurfaceFallback must be rgba`);
    const alpha = Number(m[1]);
    assert.ok(alpha >= 0.85 && alpha <= 0.95, `${scheme} Android glass fallback alpha (${alpha}) must be in [0.85, 0.95]`);
  }
});
