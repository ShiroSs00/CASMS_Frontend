import assert from 'node:assert/strict';
import test from 'node:test';

import {
  MEDIA,
  resolveAreaMedia,
  resolveDestinationMedia,
  resolveServiceMedia,
  resolveVoyageHeroMedia,
} from '../src/assets/media.ts';

test('MEDIA registry provides valid HTTPS URLs, blurhashes, and 3-stop fallback gradients', () => {
  for (const [key, asset] of Object.entries(MEDIA)) {
    assert.match(asset.uri, /^https:\/\//, `${key} should use a valid HTTPS URL`);
    assert.ok(asset.blurhash.length >= 16, `${key} should include a valid blurhash`);
    assert.equal(asset.fallbackGradient.length, 3, `${key} should define a 3-stop fallback gradient`);
  }
  assert.equal(MEDIA.emeraldLagoon.localKey, 'sungSotCave');
  assert.equal(MEDIA.tropicalIsland.localKey, 'tiTopIsland');
});

test('dynamic media resolvers match maritime Vietnamese & English contexts accurately', () => {
  assert.equal(resolveVoyageHeroMedia('Sóng Xanh – Cảng Hạ Long – 2N1Đ').uri, MEDIA.halongBayHero.uri);
  assert.equal(resolveDestinationMedia('Hang Sửng Sốt').uri, MEDIA.emeraldLagoon.uri);
  assert.equal(resolveDestinationMedia('Đảo Ti Tốp').uri, MEDIA.tropicalIsland.uri);
  assert.equal(resolveDestinationMedia('Cảng tàu khách quốc tế Hạ Long').uri, MEDIA.boardingPier.uri);
  assert.equal(resolveAreaMedia('SPA', 'Khu Spa & Wellness').uri, MEDIA.wellnessSpa.uri);
  assert.equal(resolveAreaMedia('DINING', 'Nhà hàng Panorama').uri, MEDIA.fineDining.uri);
  assert.equal(resolveAreaMedia('RECEPTION', 'Sảnh lễ tân').uri, MEDIA.grandReception.uri);
  assert.equal(resolveServiceMedia('Chèo kayak vịnh', 'SHORE_ACTIVITY').uri, MEDIA.kayakExcursion.uri);
});
