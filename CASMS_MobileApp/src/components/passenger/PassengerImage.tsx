import { Image, type ImageContentFit, type ImageContentPosition } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { motion } from '@/constants/motion';
import { brand } from '@/constants/ocevie';
import { resolveFallbackMedia, type PassengerMediaEntry } from '@/constants/passenger-media';

import { useMotionPreference } from './useMotionPreference';

function validRemoteUri(uri: string | null | undefined) {
  if (!uri) return null;
  const trimmed = uri.trim();
  return /^https:\/\/[^\s]+$/i.test(trimmed) ? trimmed : null;
}

/**
 * Shared OceVie image primitive backed by expo-image.
 * Enforces stable aspectRatio, safe offline fallback, recyclingKey isolation, and reduced motion.
 */
export function PassengerImage({
  media,
  remoteUri,
  aspectRatio = 16 / 10,
  borderRadius = 0,
  contentFit = 'cover',
  contentPosition = 'center',
  recyclingKey,
  accessibilityLabel,
  fallback,
  style,
}: {
  media?: PassengerMediaEntry;
  remoteUri?: string | null;
  aspectRatio?: number;
  borderRadius?: number;
  contentFit?: ImageContentFit;
  contentPosition?: ImageContentPosition;
  recyclingKey?: string;
  accessibilityLabel?: string;
  fallback?: PassengerMediaEntry;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useMotionPreference();
  const safeRemote = validRemoteUri(remoteUri);
  const resolvedFallback = fallback ?? resolveFallbackMedia(recyclingKey ?? media?.id ?? 'ocevie');
  const primaryKey = `${recyclingKey ?? ''}:${safeRemote ?? media?.id ?? resolvedFallback.id}`;
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const useFallback = failedKey === primaryKey;

  const source = useFallback
    ? resolvedFallback.asset
    : safeRemote
      ? { uri: safeRemote }
      : (media ?? resolvedFallback).asset;

  const alt = accessibilityLabel ?? media?.alt ?? resolvedFallback.alt;

  return (
    <View style={[styles.frame, { aspectRatio, borderRadius }, style]}>
      <Image
        source={source}
        style={styles.image}
        contentFit={contentFit}
        contentPosition={contentPosition}
        placeholder={resolvedFallback.asset}
        placeholderContentFit={contentFit}
        transition={reduced ? 0 : motion.content}
        cachePolicy="memory-disk"
        recyclingKey={primaryKey}
        accessibilityLabel={alt}
        accessible={Boolean(alt)}
        onError={() => {
          if (!useFallback) setFailedKey(primaryKey);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: '100%',
    backgroundColor: brand.midnight,
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    height: '100%',
  },
});
