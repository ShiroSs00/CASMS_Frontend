import * as SplashScreen from 'expo-splash-screen';
import { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { brand, contentLayout, controls, passengerBrandTokens as tokens, spacing, typeScale } from '@/constants/ocevie';
import { usePassengerLayout } from '@/hooks/use-passenger-layout';
import { usePassengerNavigation } from '@/hooks/use-passenger-navigation';
import { OceVieBrand } from './OceVieBrand';
import { MaterialIcon } from './MaterialIcon';
import { type PassengerTab } from './PassengerNavigation';
export type { PassengerTab } from './PassengerNavigation';

const titles: Record<PassengerTab, string> = { home: 'OceVie', itinerary: 'Lịch trình', services: 'Dịch vụ', notifications: 'Thông báo', account: 'Tài khoản' };

export function PassengerScaffold({ children, selected = 'home', title, detail = false }: {
  children: ReactNode; selected?: PassengerTab; title?: string; detail?: boolean;
}) {
  const { goBack } = usePassengerNavigation();
  const { isCompact } = usePassengerLayout();
  const heading = title && title !== 'OceVie' ? title : titles[selected];
  const isHomeTab = !detail && selected === 'home';

  return (
    <SafeAreaView
      edges={detail ? ['top', 'left', 'right', 'bottom'] : ['top', 'left', 'right']}
      style={styles.screen}
      onLayout={() => { void SplashScreen.hideAsync().catch(console.warn); }}>
      <View style={styles.headerChrome}>
        <View style={[styles.header, isCompact && styles.headerCompact]}>
          {detail ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Quay lại"
              onPress={() => { goBack(); }}
              style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
              <MaterialIcon name="arrow_back" color={brand.navy} size={22} />
            </Pressable>
          ) : null}
          <View style={styles.heading}>
            {isHomeTab ? (
              <OceVieBrand variant="horizontal" scale={isCompact ? 0.88 : 0.94} />
            ) : (
              <Text
                accessibilityRole="header"
                numberOfLines={2}
                ellipsizeMode="tail"
                style={[styles.title, detail && styles.detailTitle]}>
                {heading}
              </Text>
            )}
          </View>
          {!isHomeTab && (
            <View style={[styles.brandMark, isCompact && styles.brandMarkCompact]} accessible={false}>
              <OceVieBrand variant="mark" decorative />
            </View>
          )}
        </View>
        <View style={[styles.dividerRow, isCompact && styles.dividerRowCompact]} accessible={false}>
          <View style={styles.goldAccent} />
          <View style={styles.hairline} />
        </View>
      </View>
      <View style={styles.body}>{children}</View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.header.background },
  headerChrome: {
    width: '100%',
    maxWidth: contentLayout.passenger,
    alignSelf: 'center',
    backgroundColor: tokens.header.background,
  },
  header: {
    minHeight: tokens.header.height,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  headerCompact: {
    paddingHorizontal: spacing.md,
    gap: spacing.xs,
  },
  heading: { flex: 1, minWidth: 0, justifyContent: 'center' },
  title: { ...typeScale.title, fontSize: 21, lineHeight: 27, color: brand.navy },
  detailTitle: { ...typeScale.section, fontSize: 18, lineHeight: 24, color: brand.navy },
  iconButton: {
    width: controls.touch,
    height: controls.touch,
    marginLeft: -spacing.sm,
    borderRadius: controls.radius,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  pressed: { backgroundColor: brand.tealSoft },
  brandMark: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: brand.midnight,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  brandMarkCompact: {
    width: 32,
    height: 32,
    borderRadius: 9,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
  },
  dividerRowCompact: {
    paddingHorizontal: spacing.md,
  },
  goldAccent: {
    width: 28,
    height: 2,
    borderRadius: 1,
    backgroundColor: tokens.header.accent,
    opacity: 0.85,
  },
  hairline: {
    flex: 1,
    height: 1,
    backgroundColor: tokens.header.border,
  },
  body: { flex: 1 },
});
