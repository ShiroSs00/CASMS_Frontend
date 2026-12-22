import { type BottomTabBarProps } from 'expo-router/js-tabs';
import { type Href } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { motion } from '@/constants/motion';
import { brand, lightTheme, passengerBrandTokens as tokens } from '@/constants/ocevie';
import { hapticSelection } from '@/lib/haptics';
import { MaterialIcon, type MaterialIconName } from './MaterialIcon';
import { useMotionPreference } from './useMotionPreference';

export type PassengerTab = 'home' | 'itinerary' | 'services' | 'account';
export const passengerDestinations: { key: PassengerTab; route: string; label: string; icon: MaterialIconName; href: Href }[] = [
  { key: 'home', route: 'home', label: 'Trang chủ', icon: 'home', href: '/home' },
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

function TabIndicator({ active }: { active: boolean }) {
  const reduced = useMotionPreference();
  const progress = useSharedValue(active ? 1 : 0);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(progress);
      progress.set(active ? 1 : 0);
      return;
    }
    progress.set(withSpring(active ? 1 : 0, motion.springTactile));
    return () => cancelAnimation(progress);
  }, [active, progress, reduced]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [{ scaleX: 0.4 + 0.6 * progress.get() }],
  }));

  return <Animated.View pointerEvents="none" style={[styles.indicator, animatedStyle]} />;
}

export function PassengerNavigation({
  selected,
  onSelect,
}: {
  selected: PassengerTab;
  onSelect: (key: PassengerTab, href: Href) => void;
}) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      <View accessibilityRole="tablist" accessibilityLabel="Điều hướng chính" style={styles.row}>
        {passengerDestinations.map(item => {
          const active = selected === item.key;
          return (
            <Pressable
              key={item.key}
              accessibilityRole="tab"
              accessibilityLabel={item.label}
              aria-selected={active}
              accessibilityState={{ selected: active }}
              android_ripple={{ color: tokens.nav.activeBackground, borderless: false }}
              onPress={() => onSelect(item.key, item.href)}
              style={({ pressed }) => [styles.tab, pressed && styles.pressed]}>
              <View style={[styles.icon, active && styles.selectedIcon]}>
                <MaterialIcon
                  name={active && item.key === 'home' ? 'home_filled' : item.icon}
                  color={active ? tokens.nav.activeTint : tokens.nav.inactiveTint}
                  size={23}
                />
              </View>
              <Text style={[styles.label, active && styles.activeLabel]} numberOfLines={1}>
                {item.label}
              </Text>
              <TabIndicator active={active} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { backgroundColor: lightTheme.surface, borderTopWidth: 1, borderTopColor: lightTheme.divider, paddingHorizontal: 8 },
  row: { width: '100%', maxWidth: 600, alignSelf: 'center', flexDirection: 'row', alignItems: 'stretch' },
  tab: { flex: 1, minWidth: 48, minHeight: 64, paddingTop: 8, paddingBottom: 6, alignItems: 'center', justifyContent: 'center', gap: 4 },
  icon: { width: 44, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 12, overflow: 'visible' },
  selectedIcon: { backgroundColor: brand.tealSoft },
  label: { maxWidth: '100%', paddingHorizontal: 4, fontSize: 12, lineHeight: 16, color: lightTheme.textSecondary, fontWeight: '500', textAlign: 'center' },
  activeLabel: { color: brand.teal, fontWeight: '700' },
  indicator: { position: 'absolute', bottom: 1, width: 16, height: 3, borderRadius: 2, backgroundColor: brand.teal },
  pressed: { opacity: 0.65 },
});
