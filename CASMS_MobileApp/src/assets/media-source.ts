import type { ImageSource } from 'expo-image';

import type { LocalMediaKey, MediaAsset } from './media';

import sungSotCaveImg from './images/sung-sot-amazing.jpg';
import tiTopIslandImg from './images/ti-top-island.jpg';

const LOCAL_MEDIA_SOURCES: Record<LocalMediaKey, number> = {
  sungSotCave: sungSotCaveImg,
  tiTopIsland: tiTopIslandImg,
};

/**
 * Resolves a MediaAsset into an expo-image source, preferring locally bundled
 * authentic landmark photography when available (instant 0ms load & 100% offline).
 */
export function resolveImageSource(media: MediaAsset): ImageSource | number {
  if (media.localKey) {
    return LOCAL_MEDIA_SOURCES[media.localKey];
  }
  return { uri: media.uri };
}
