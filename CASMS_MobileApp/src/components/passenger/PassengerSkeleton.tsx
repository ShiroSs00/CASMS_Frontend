import { useEffect } from 'react';
import { AppState, StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

import { controls, lightTheme, passengerBrandTokens as tokens, spacing } from '@/constants/ocevie';

import { useMotionPreference } from './useMotionPreference';

function SkeletonGroup({ label, children }: { label: string; children: React.ReactNode }) {
  const reduced = useMotionPreference();
  const opacity = useSharedValue(1);

  useEffect(() => {
    function sync(state: string | null | undefined) {
      cancelAnimation(opacity);
      opacity.set(1);
      if (!reduced && state === 'active') {
        opacity.set(
          withRepeat(
            withSequence(
              withTiming(0.55, { duration: 750, easing: Easing.inOut(Easing.ease) }),
              withTiming(1, { duration: 750, easing: Easing.inOut(Easing.ease) }),
            ),
            -1,
            false,
          ),
        );
      }
    }
    sync(AppState.currentState);
    const sub = AppState.addEventListener('change', sync);
    return () => {
      sub.remove();
      cancelAnimation(opacity);
    };
  }, [opacity, reduced]);

  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  return (
    <Animated.View
      style={[styles.group, animatedStyle]}
      accessible
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}>
      {children}
    </Animated.View>
  );
}

function Bar({ width = '100%', height = 14, radius = 7, style }: {
  width?: DimensionValue;
  height?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.bar, { width, height, borderRadius: radius }, style]} />;
}

export function HeroSkeleton() {
  return (
    <SkeletonGroup label="Đang tải thông tin chuyến đi">
      <View style={styles.card}>
        <View style={styles.heroMedia} />
        <View style={styles.cardBody}>
          <Bar width="65%" height={18} />
          <Bar width="45%" height={14} />
          <Bar width="100%" height={44} radius={controls.radius} />
        </View>
      </View>
    </SkeletonGroup>
  );
}

export function ImageCardSkeleton({ count = 2 }: { count?: number }) {
  return (
    <SkeletonGroup label="Đang tải danh sách chuyến đi">
      {Array.from({ length: count }).map((_, index) => (
        <View key={index} style={styles.card}>
          <View style={styles.imageMedia} />
          <View style={styles.cardBody}>
            <Bar width="72%" height={18} />
            <Bar width="48%" height={14} />
            <Bar width="100%" height={48} radius={controls.radius} />
          </View>
        </View>
      ))}
    </SkeletonGroup>
  );
}

export function ListItemSkeleton({ count = 3 }: { count?: number }) {
  return (
    <SkeletonGroup label="Đang tải danh sách">
      {Array.from({ length: count }).map((_, index) => (
        <View key={index} style={styles.listItem}>
          <View style={styles.iconBox} />
          <View style={styles.listCopy}>
            <Bar width="70%" height={15} />
            <Bar width="45%" height={12} />
          </View>
        </View>
      ))}
    </SkeletonGroup>
  );
}

export function TimelineSkeleton() {
  return (
    <SkeletonGroup label="Đang tải lịch trình">
      <View style={styles.card}>
        <View style={styles.cardBody}>
          <Bar width="68%" height={20} />
          <Bar width="46%" height={14} />
        </View>
      </View>
      <View style={styles.pillsRow}>
        <Bar width={82} height={54} radius={14} />
        <Bar width={82} height={54} radius={14} />
        <Bar width={82} height={54} radius={14} />
      </View>
      <View style={styles.card}>
        <View style={styles.cardBody}>
          <Bar width="55%" height={18} />
          <Bar width="100%" height={14} />
          <Bar width="85%" height={14} />
        </View>
      </View>
    </SkeletonGroup>
  );
}

export function DetailSkeleton() {
  return (
    <SkeletonGroup label="Đang tải thông tin chi tiết">
      <View style={styles.card}>
        <View style={styles.cardBody}>
          <Bar width="35%" height={12} />
          <Bar width="75%" height={22} />
          <Bar width="50%" height={15} />
          <Bar width="100%" height={14} />
          <Bar width="90%" height={14} />
        </View>
      </View>
    </SkeletonGroup>
  );
}

export function CatalogueSkeleton({ count = 3 }: { count?: number }) {
  return (
    <SkeletonGroup label="Đang tải dịch vụ">
      {Array.from({ length: count }).map((_, index) => (
        <View key={index} style={styles.card}>
          <View style={styles.cardBody}>
            <Bar width="34%" height={12} />
            <Bar width="68%" height={18} />
            <Bar width="42%" height={20} />
            <Bar width="100%" height={46} radius={controls.radius} />
          </View>
        </View>
      ))}
    </SkeletonGroup>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.md },
  card: {
    backgroundColor: lightTheme.surface,
    borderRadius: controls.cardRadius,
    borderWidth: 1,
    borderColor: tokens.skeleton.border,
    overflow: 'hidden',
  },
  heroMedia: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: tokens.skeleton.base,
  },
  imageMedia: {
    width: '100%',
    aspectRatio: 16 / 10,
    backgroundColor: tokens.skeleton.base,
  },
  cardBody: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  bar: {
    backgroundColor: tokens.skeleton.base,
  },
  listItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: controls.cardRadius,
    backgroundColor: lightTheme.surface,
    borderWidth: 1,
    borderColor: tokens.skeleton.border,
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: tokens.skeleton.base,
  },
  listCopy: {
    flex: 1,
    gap: spacing.sm,
  },
  pillsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
});
