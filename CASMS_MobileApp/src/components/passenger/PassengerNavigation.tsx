import { type BottomTabBarProps } from 'expo-router/js-tabs';
import { type Href } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { motion } from '@/constants/motion';
import { brand, lightTheme, statusColors } from '@/constants/ocevie';
import { useVoyageNotifications } from '@/features/notifications/notification-hooks';
import { MaterialIcon, type MaterialIconName } from './MaterialIcon';
import { useMotionPreference } from './useMotionPreference';

export type PassengerTab = 'home' | 'itinerary' | 'services' | 'notifications' | 'account';
export const passengerDestinations: { key: PassengerTab; route: string; label: string; icon: MaterialIconName; href: Href }[] = [
  { key: 'home', route: 'home', label: 'Trang chủ', icon: 'home', href: '/home' },
  { key: 'itinerary', route: 'itinerary', label: 'Lịch trình', icon: 'sailing', href: '/itinerary' },
  { key: 'services', route: 'services', label: 'Dịch vụ', icon: 'room_service', href: '/services' },
  { key: 'notifications', route: 'notifications', label: 'Thông báo', icon: 'notifications', href: '/notifications' },
  { key: 'account', route: 'account', label: 'Tài khoản', icon: 'person', href: '/account' },
];

export function PassengerTabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const current = state.routes[state.index];
  const selected = passengerDestinations.find(item => item.route === current.name)?.key ?? 'home';
  const { unreadCount } = useVoyageNotifications();

  return <PassengerNavigation selected={selected} unreadNotifications={unreadCount} onSelect={key => {
    const destination = passengerDestinations.find(item => item.key === key);
    const target = state.routes.find(item => item.name === destination?.route);
    if (!target) return;
    const event = emitter.emit({ type: 'tabPress', target: target.key, canPreventDefault: true });
    if (!event.defaultPrevented && current.key !== target.key) navigateToTab(target.key);
  }} />;
}

function NotificationBadge({ count }: { count: number }) {
  const reduced = useMotionPreference();
  const scale = useSharedValue(1);
  const previousCount = useRef(count);

  useEffect(() => {
    const increased = count > previousCount.current;
    previousCount.current = count;
    if (!increased || reduced) return;
    cancelAnimation(scale);
    scale.set(
      withSequence(
        withTiming(1.18, { duration: motion.pressIn, easing: Easing.bezier(...motion.easeOut) }),
        withTiming(1, { duration: motion.pressOut, easing: Easing.bezier(...motion.easeOut) }),
      ),
    );
    return () => cancelAnimation(scale);
  }, [count, reduced, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }));

  const label = count > 99 ? '99+' : String(count);

  return (
    <Animated.View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.badge, animatedStyle]}>
      <Text style={styles.badgeText} allowFontScaling={false}>{label}</Text>
    </Animated.View>
  );
}

export function PassengerNavigation({ selected, unreadNotifications = null, onSelect }: {
  selected: PassengerTab;
  unreadNotifications?: number | null;
  onSelect: (key: PassengerTab, href: Href) => void;
}) {
  const insets = useSafeAreaInsets();
  const badgeCount = typeof unreadNotifications === 'number' && unreadNotifications > 0 ? unreadNotifications : 0;

  return <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
    <View accessibilityRole="tablist" accessibilityLabel="Điều hướng chính" style={styles.row}>
      {passengerDestinations.map(item => {
        const active = selected === item.key;
        const showBadge = item.key === 'notifications' && badgeCount > 0;
        const accessibilityLabel = showBadge ? `${item.label}, ${badgeCount} chưa đọc` : item.label;
        return <Pressable key={item.key} accessibilityRole="tab" accessibilityLabel={accessibilityLabel}
          aria-selected={active} accessibilityState={{ selected: active }}
          onPress={() => onSelect(item.key, item.href)}
          style={({ pressed }) => [styles.tab, pressed && styles.pressed]}>
          <View style={[styles.icon, active && styles.selectedIcon]}>
            <MaterialIcon name={active && item.key === 'home' ? 'home_filled' : item.icon}
              color={active ? brand.teal : lightTheme.textSecondary} size={23} />
            {showBadge && <NotificationBadge count={badgeCount} />}
          </View>
          <Text style={[styles.label, active && styles.activeLabel]}>{item.label}</Text>
          {active && <View style={styles.indicator} />}
        </Pressable>;
      })}
    </View>
  </View>;
}
const styles = StyleSheet.create({
  bar: { backgroundColor: lightTheme.surface, borderTopWidth: 1, borderTopColor: lightTheme.divider, paddingHorizontal: 8 },
  row: { width: '100%', maxWidth: 600, alignSelf: 'center', flexDirection: 'row', alignItems: 'stretch' },
  tab: { flex: 1, minWidth: 48, minHeight: 64, paddingTop: 8, paddingBottom: 6, alignItems: 'center', justifyContent: 'center', gap: 4 },
  icon: { width: 44, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 12, overflow: 'visible' },
  selectedIcon: { backgroundColor: brand.tealSoft },
  badge: {
    position: 'absolute',
    top: -4,
    right: 0,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    backgroundColor: statusColors.error.foreground,
    borderWidth: 1.5,
    borderColor: lightTheme.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: brand.white,
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  label: { maxWidth: '100%', paddingHorizontal: 4, fontSize: 12, lineHeight: 16, color: lightTheme.textSecondary, fontWeight: '500', textAlign: 'center' },
  activeLabel: { color: brand.teal, fontWeight: '700' },
  indicator: { position: 'absolute', bottom: 1, width: 16, height: 3, borderRadius: 2, backgroundColor: brand.teal },
  pressed: { opacity: .65 },
});
