import { type ReactNode, useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { motion } from '@/constants/motion';
import { brand, controls, lightTheme, spacing, typeScale } from '@/constants/ocevie';
import { formatMediaAttribution, type PassengerMediaEntry } from '@/constants/passenger-media';
import { usePassengerLayout } from '@/hooks/use-passenger-layout';

import { PassengerImage } from './PassengerImage';
import { useMotionPreference } from './useMotionPreference';

export type ImageCardBadge = {
  label: string;
  backgroundColor: string;
  textColor: string;
};

/**
 * Reusable OceVie editorial image card for Voyage Picker, Home hero, Services, Activities, and Destinations.
 * Supports hero and catalog layouts without nested Pressables or heavy blur/shadows.
 */
export function PassengerImageCard({
  media,
  remoteUri,
  recyclingKey,
  variant = 'catalog',
  aspectRatio,
  title,
  subtitle,
  badge,
  secondaryBadge,
  topRightAction,
  selected = false,
  showAttribution = true,
  onPress,
  accessibilityLabel,
  children,
}: {
  media: PassengerMediaEntry;
  remoteUri?: string | null;
  recyclingKey?: string;
  variant?: 'hero' | 'catalog';
  aspectRatio?: number;
  title: string;
  subtitle?: string;
  badge?: ImageCardBadge;
  secondaryBadge?: ImageCardBadge;
  topRightAction?: ReactNode;
  selected?: boolean;
  showAttribution?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  children?: ReactNode;
}) {
  const reduced = useMotionPreference();
  const { isLargeFont } = usePassengerLayout();
  const scale = useSharedValue(1);
  const ratio = aspectRatio ?? 16 / 10;
  const attribution = showAttribution ? formatMediaAttribution(media) : '';
  const moveBadgesToBody = isLargeFont && (Boolean(badge) || Boolean(secondaryBadge));
  const hasOverlayTop = (!moveBadgesToBody && (Boolean(badge) || Boolean(secondaryBadge))) || Boolean(topRightAction);
  const hasBodyContent =
    variant === 'catalog' ||
    Boolean(children) ||
    moveBadgesToBody ||
    (variant === 'hero' && isLargeFont && Boolean(attribution));

  useEffect(() => {
    if (reduced || !onPress) {
      cancelAnimation(scale);
      scale.set(1);
    }
    return () => {
      cancelAnimation(scale);
      scale.set(1);
    };
  }, [onPress, reduced, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }));

  const badgesView = (badge || secondaryBadge) ? (
    <View style={styles.badgeRow}>
      {badge && (
        <View style={[styles.badge, { backgroundColor: badge.backgroundColor }]}>
          <Text style={[styles.badgeText, { color: badge.textColor }]}>{badge.label}</Text>
        </View>
      )}
      {secondaryBadge && (
        <View style={[styles.badge, { backgroundColor: secondaryBadge.backgroundColor }]}>
          <Text style={[styles.badgeText, { color: secondaryBadge.textColor }]}>{secondaryBadge.label}</Text>
        </View>
      )}
    </View>
  ) : null;

  const mediaHeader = (
    <View style={styles.mediaWrap}>
      <PassengerImage
        media={media}
        remoteUri={remoteUri}
        aspectRatio={ratio}
        recyclingKey={recyclingKey}
        accessibilityLabel={media.alt}
      />
      {hasOverlayTop && (
        <View style={styles.topOverlay}>
          <View style={styles.topOverlayBadges}>
            {!moveBadgesToBody ? badgesView : null}
          </View>
          {topRightAction}
        </View>
      )}
      {variant === 'hero' && (
        <View style={styles.heroScrim}>
          <Text style={styles.heroTitle} numberOfLines={3}>{title}</Text>
          {!!subtitle && <Text style={styles.heroSubtitle} numberOfLines={2}>{subtitle}</Text>}
          {!!attribution && !isLargeFont && <Text style={styles.heroAttribution} numberOfLines={2}>{attribution}</Text>}
        </View>
      )}
      {variant === 'catalog' && !!attribution && !isLargeFont && (
        <View style={styles.catalogAttributionBar}>
          <Text style={styles.catalogAttributionText} numberOfLines={2}>{attribution}</Text>
        </View>
      )}
    </View>
  );

  const cardBody = (
    <View style={[styles.card, selected && styles.cardSelected]}>
      {mediaHeader}
      {hasBodyContent && (
        <View style={styles.body}>
          {moveBadgesToBody && badgesView}
          {variant === 'catalog' && (
            <View style={styles.catalogHeader}>
              <Text style={styles.catalogTitle}>{title}</Text>
              {!!subtitle && <Text style={styles.catalogSubtitle}>{subtitle}</Text>}
            </View>
          )}
          {children}
          {!!attribution && isLargeFont && (
            <Text style={styles.bodyAttribution}>{attribution}</Text>
          )}
        </View>
      )}
    </View>
  );

  if (!onPress) return cardBody;

  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? title}
        onPress={onPress}
        onPressIn={() => {
          if (reduced) return;
          scale.set(withTiming(motion.cardPressScale, { duration: motion.pressIn, easing: Easing.bezier(...motion.easeOut) }));
        }}
        onPressOut={() => {
          if (reduced) return;
          scale.set(withSpring(1, motion.springTactile));
        }}>
        {cardBody}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: lightTheme.surface,
    borderRadius: controls.cardRadius,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: lightTheme.divider,
    overflow: 'hidden',
  },
  cardSelected: {
    borderColor: brand.teal,
    borderWidth: 1.5,
  },
  mediaWrap: {
    position: 'relative',
    width: '100%',
    backgroundColor: brand.midnight,
  },
  topOverlay: {
    position: 'absolute',
    top: spacing.md,
    left: spacing.md,
    right: spacing.md,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  topOverlayBadges: {
    flex: 1,
    minWidth: 0,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    maxWidth: '100%',
  },
  badgeText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  bodyAttribution: {
    fontSize: 11,
    lineHeight: 16,
    color: lightTheme.placeholder,
  },
  heroScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    backgroundColor: 'rgba(6, 26, 43, 0.74)',
    gap: 3,
  },
  heroTitle: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700',
    color: brand.pearl,
  },
  heroSubtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: '#D7E3EA',
  },
  heroAttribution: {
    fontSize: 11,
    lineHeight: 15,
    color: '#B5C5CF',
    marginTop: 2,
  },
  catalogAttributionBar: {
    position: 'absolute',
    right: spacing.sm,
    bottom: spacing.sm,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(6, 26, 43, 0.72)',
    maxWidth: '88%',
  },
  catalogAttributionText: {
    fontSize: 10,
    lineHeight: 14,
    color: brand.pearl,
  },
  body: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  catalogHeader: {
    gap: 4,
  },
  catalogTitle: {
    ...typeScale.section,
    color: brand.navy,
  },
  catalogSubtitle: {
    ...typeScale.body,
    color: lightTheme.textSecondary,
  },
});
