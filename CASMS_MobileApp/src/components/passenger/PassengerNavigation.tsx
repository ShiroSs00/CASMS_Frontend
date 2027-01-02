import { type BottomTabBarProps } from 'expo-router/js-tabs';
import { type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { type LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { motion } from '@/constants/motion';
import { space, useThemeTokens } from '@/design-system';
import { hapticSelection } from '@/lib/haptics';
import { MaterialIcon, type MaterialIconName } from './MaterialIcon';
import { useMotionPreference } from './useMotionPreference';

export type PassengerTab = 'home' | 'itinerary' | 'services' | 'account';
export const passengerDestinations: { key: PassengerTab; route: string; label: string; icon: MaterialIconName; href: Href }[] = [
  { key: 'home', route: 'home', label: 'Chuyến đi', icon: 'home', href: '/home' },
  { key: 'itinerary', route: 'itinerary', label: 'Lịch trình', icon: 'sailing', href: '/itinerary' },
  { key: 'services', route: 'services', label: 'Dịch vụ', icon: 'room_service', href: '/services' },
  { key: 'account', route: 'account', label: 'Tài khoản', icon: 'person', href: '/account' },
];

export function PassengerTabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const current = state.routes[state.index];
  const selected = passengerDestinations.find(item => item.route === current.name)?.key ?? 'home';
  const pendingTargetRef = useRef<string | null>(null);
  const unlockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    pendingTargetRef.current = null;
    if (unlockTimerRef.current !== null) {
      clearTimeout(unlockTimerRef.current);
      unlockTimerRef.current = null;
    }
  }, [current.key]);

  useEffect(() => {
    return () => {
      pendingTargetRef.current = null;
      if (unlockTimerRef.current !== null) {
        clearTimeout(unlockTimerRef.current);
        unlockTimerRef.current = null;
      }
    };
  }, []);

  return (
    <PassengerNavigation
      selected={selected}
      onSelect={key => {
        const destination = passengerDestinations.find(item => item.key === key);
        const target = state.routes.find(item => item.name === destination?.route);
        if (!target || target.key === current.key) return;
        if (pendingTargetRef.current !== null) return;
        pendingTargetRef.current = target.key;
        if (unlockTimerRef.current !== null) clearTimeout(unlockTimerRef.current);
        unlockTimerRef.current = setTimeout(() => {
          pendingTargetRef.current = null;
          unlockTimerRef.current = null;
        }, 400);
        const event = emitter.emit({ type: 'tabPress', target: target.key, canPreventDefault: true });
        if (event.defaultPrevented) {
          pendingTargetRef.current = null;
          if (unlockTimerRef.current !== null) {
            clearTimeout(unlockTimerRef.current);
            unlockTimerRef.current = null;
          }
          return;
        }
        hapticSelection();
        navigateToTab(target.key);
      }}
    />
  );
}

function TabIconBadge({ active, icon }: { active: boolean; icon: MaterialIconName }) {
  const reduced = useMotionPreference();
  const { colors } = useThemeTokens();
  const lift = useSharedValue(active ? 1 : 0);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(lift);
      lift.set(active ? 1 : 0);
      return;
    }
    lift.set(withTiming(active ? 1 : 0, { duration: motion.tab, easing: Easing.bezier(...motion.easeOut) }));
    return () => cancelAnimation(lift);
  }, [active, lift, reduced]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: reduced ? 0 : -1.5 * lift.get() }, { scale: reduced ? 1 : 0.96 + 0.04 * lift.get() }],
  }));

  return (
    <Animated.View style={[styles.icon, animStyle]}>
      <MaterialIcon
        name={active && icon === 'home' ? 'home_filled' : icon}
        color={active ? colors.accent : colors.textSecondary}
        size={22}
      />
    </Animated.View>
  );
}

/**
 * Anchored safe-area Passenger bottom tab bar.
 * Sits cleanly below scroll content with a hairline divider and clear active indicator.
 */
export function PassengerNavigation({
  selected,
  onSelect,
}: {
  selected: PassengerTab;
  onSelect: (key: PassengerTab, href: Href) => void;
}) {
  const insets = useSafeAreaInsets();
  const reduced = useMotionPreference();
  const { colors } = useThemeTokens();
  const [tabLayouts, setTabLayouts] = useState<Record<string, { x: number; width: number }>>({});
  const pillX = useSharedValue(0);
  const pillW = useSharedValue(0);
  const ready = useSharedValue(false);

  const activeLayout = tabLayouts[selected];

  useEffect(() => {
    if (!activeLayout) return;
    const pillInset = 6;
    const nextX = activeLayout.x + pillInset;
    const nextW = Math.max(44, activeLayout.width - pillInset * 2);
    if (reduced || !ready.get()) {
      pillX.set(nextX);
      pillW.set(nextW);
      ready.set(true);
      return;
    }
    const cfg = { duration: motion.tab, easing: Easing.bezier(...motion.easeInOut) };
    cancelAnimation(pillX);
    cancelAnimation(pillW);
    pillX.set(withTiming(nextX, cfg));
    pillW.set(withTiming(nextW, cfg));
    return () => {
      cancelAnimation(pillX);
      cancelAnimation(pillW);
    };
  }, [activeLayout, pillW, pillX, ready, reduced]);

  const slidingPillStyle = useAnimatedStyle(() => ({
    opacity: pillW.get() > 0 ? 1 : 0,
    transform: [{ translateX: pillX.get() }],
    width: pillW.get(),
  }));

  function handleLayout(key: PassengerTab, e: LayoutChangeEvent) {
    const { x, width } = e.nativeEvent.layout;
    setTabLayouts(prev => {
      const existing = prev[key];
      if (existing && Math.abs(existing.x - x) < 0.5 && Math.abs(existing.width - width) < 0.5) {
        return prev;
      }
      return { ...prev, [key]: { x, width } };
    });
  }

  return (
    <View
      style={[
        styles.dockWrap,
        {
          backgroundColor: colors.surface,
          borderTopColor: colors.divider,
          paddingBottom: Math.max(insets.bottom, 6),
        },
      ]}>
      <View style={styles.barInner}>
        <View accessibilityRole="tablist" accessibilityLabel="Điều hướng chính" style={styles.row}>
          <Animated.View
            pointerEvents="none"
            style={[styles.slidingPill, { backgroundColor: colors.accentSoft }, slidingPillStyle]}>
            <View style={[styles.goldDot, { backgroundColor: colors.accentGold }]} />
          </Animated.View>
          {passengerDestinations.map(item => {
            const active = selected === item.key;
            return (
              <Pressable
                key={item.key}
                accessibilityRole="tab"
                accessibilityLabel={item.label}
                aria-selected={active}
                accessibilityState={{ selected: active }}
                android_ripple={{ color: colors.accentSoft, borderless: false }}
                onLayout={e => handleLayout(item.key, e)}
                onPress={() => onSelect(item.key, item.href)}
                style={({ pressed }) => [styles.tab, pressed && styles.pressed]}>
                <TabIconBadge active={active} icon={item.icon} />
                <Text
                  style={[
                    styles.label,
                    { color: active ? colors.accent : colors.textSecondary },
                    active && styles.activeLabel,
                  ]}
                  numberOfLines={1}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dockWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.xs,
    paddingTop: space.xxs,
  },
  barInner: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingHorizontal: 4,
  },
  row: {
    position: 'relative',
    width: '100%',
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  slidingPill: {
    position: 'absolute',
    top: 2,
    bottom: 2,
    left: 0,
    borderRadius: 16,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  goldDot: {
    width: 20,
    height: 2.5,
    borderRadius: 2,
  },
  tab: {
    flex: 1,
    minWidth: 48,
    minHeight: 54,
    paddingTop: 7,
    paddingBottom: 5,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    zIndex: 1,
  },
  icon: {
    width: 34,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    maxWidth: '100%',
    paddingHorizontal: 4,
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '500',
    textAlign: 'center',
  },
  activeLabel: {
    fontWeight: '700',
  },
  pressed: { opacity: 0.72 },
});
