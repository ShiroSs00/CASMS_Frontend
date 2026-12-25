import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { type ReactNode } from 'react';
import { type StyleProp, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { type MediaAsset } from '../assets/media';
import { resolveImageSource } from '../assets/media-source';
import { TactilePressable } from '@/components/motion/MotionPrimitives';

import { useThemeTokens } from './ThemeContext';
import { radii, space, typography } from './tokens';

/**
 * Editorial photography-led card for horizontal snapping peek carousels.
 * Never mounts BlurView/GlassView inside scrollable items — uses cached expo-image
 * + crisp LinearGradient scrim + tactile 0.97 spring press.
 */
export function EditorialCarouselCard({
  media,
  title,
  subtitle,
  badge,
  footer,
  width = 276,
  height = 200,
  selected = false,
  onPress,
  accessibilityLabel,
  style,
}: {
  media: MediaAsset;
  title: string;
  subtitle?: string | null;
  badge?: ReactNode;
  footer?: ReactNode;
  width?: number;
  height?: number;
  selected?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, elevation } = useThemeTokens();

  const cardInner = (
    <View
      style={[
        styles.card,
        elevation.card,
        {
          width,
          height,
          borderColor: selected ? colors.accentGold : colors.heroBorder,
          borderWidth: selected ? 1.5 : 1,
        },
        style,
      ]}>
      <LinearGradient
        colors={media.fallbackGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <Image
        source={resolveImageSource(media)}
        placeholder={{ blurhash: media.blurhash }}
        contentFit="cover"
        cachePolicy="memory-disk"
        transition={300}
        style={StyleSheet.absoluteFill}
        accessible={false}
      />
      <LinearGradient
        colors={['rgba(5, 20, 34, 0.14)', 'rgba(5, 20, 34, 0.45)', 'rgba(5, 20, 34, 0.92)']}
        locations={[0, 0.48, 1]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      <View style={styles.overlay}>
        <View style={styles.topRow}>{badge}</View>
        <View style={styles.bottomBlock}>
          <Text style={[typography.h3, { color: colors.textOnHero }]} numberOfLines={2}>
            {title}
          </Text>
          {!!subtitle && (
            <Text style={[typography.caption, { color: colors.textOnHeroSecondary }]} numberOfLines={1}>
              {subtitle}
            </Text>
          )}
          {footer ? <View style={styles.footerWrap}>{footer}</View> : null}
        </View>
      </View>
    </View>
  );

  if (onPress) {
    return (
      <TactilePressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? title}
        haptic="selection"
        scaleTo={0.97}
        onPress={onPress}>
        {cardInner}
      </TactilePressable>
    );
  }
  return cardInner;
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.bento,
    borderCurve: 'continuous',
    overflow: 'hidden',
    position: 'relative',
  },
  overlay: {
    flex: 1,
    justifyContent: 'space-between',
    padding: space.md,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.xs,
  },
  bottomBlock: {
    gap: 3,
  },
  footerWrap: {
    marginTop: 6,
  },
});
