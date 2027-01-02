import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { type ReactNode } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import { type MediaAsset } from '../assets/media';
import { resolveImageSource } from '../assets/media-source';
import { motion } from '@/constants/motion';

/**
 * Full-bleed edge-to-edge luxury photography hero with:
 * - Graceful maritime LinearGradient backdrop (always visible offline or while loading)
 * - expo-image with memory-disk caching, blurhash placeholder & 300ms fade transition
 * - Multi-stop bottom gradient scrim ensuring WCAG AA readability for foreground text
 */
export function LuxuryImageHero({
  media,
  height = 320,
  scrimColors,
  children,
  style,
}: {
  media: MediaAsset;
  height?: number;
  scrimColors?: readonly [string, string, ...string[]];
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const resolvedScrim: readonly [string, string, ...string[]] = scrimColors ?? [
    'rgba(4, 17, 29, 0.22)',
    'rgba(5, 21, 35, 0.56)',
    'rgba(6, 24, 40, 0.94)',
  ];

  return (
    <View style={[styles.container, { minHeight: height }, style]}>
      {/* Maritime fallback gradient always rendered underneath */}
      <LinearGradient
        colors={media.fallbackGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      {/* Cached high-res photography (local bundled or remote memory-disk) */}
      <Image
        source={resolveImageSource(media)}
        placeholder={{ blurhash: media.blurhash }}
        contentFit="cover"
        cachePolicy="memory-disk"
        transition={motion.imageFade}
        style={StyleSheet.absoluteFill}
        accessible={false}
      />
      {/* Multi-stop editorial scrim */}
      <LinearGradient
        colors={resolvedScrim}
        locations={[0, 0.5, 1]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <View style={styles.content}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    width: '100%',
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  content: {
    position: 'relative',
    zIndex: 2,
  },
});
