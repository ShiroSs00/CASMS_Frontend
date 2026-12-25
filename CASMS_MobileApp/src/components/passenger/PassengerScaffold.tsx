import * as SplashScreen from 'expo-splash-screen';
import { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { contentLayout, controls } from '@/constants/ocevie';
import { space, typography, useThemeTokens } from '@/design-system';
import { usePassengerLayout } from '@/hooks/use-passenger-layout';
import { usePassengerNavigation } from '@/hooks/use-passenger-navigation';
import { OceVieBrand } from './OceVieBrand';
import { MaterialIcon } from './MaterialIcon';
import { type PassengerTab } from './PassengerNavigation';
export type { PassengerTab } from './PassengerNavigation';

const titles: Record<PassengerTab, string> = { home: 'OceVie', itinerary: 'Lịch trình', services: 'Dịch vụ', account: 'Tài khoản' };

export function PassengerScaffold({ children, selected = 'home', title, detail = false }: {
  children: ReactNode; selected?: PassengerTab; title?: string; detail?: boolean;
}) {
  const { goBack } = usePassengerNavigation();
  const { isCompact } = usePassengerLayout();
  const { colors } = useThemeTokens();
  const isDark = colors.scheme === 'dark';
  const heading = title && title !== 'OceVie' ? title : titles[selected];
  const isHomeTab = !detail && selected === 'home';

  return (
    <SafeAreaView
      edges={detail ? ['top', 'left', 'right', 'bottom'] : ['top', 'left', 'right']}
      style={[styles.screen, { backgroundColor: colors.background }]}
      onLayout={() => { void SplashScreen.hideAsync().catch(console.warn); }}>
      <View style={[styles.headerChrome, { backgroundColor: colors.background }]}>
        <View style={[styles.header, isCompact && styles.headerCompact]}>
          {detail ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Quay lại"
              onPress={() => { goBack(); }}
              style={({ pressed }) => [styles.iconButton, pressed && { backgroundColor: colors.accentSoft }]}>
              <MaterialIcon name="arrow_back" color={colors.textPrimary} size={22} />
            </Pressable>
          ) : null}
          <View style={styles.heading}>
            {isHomeTab ? (
              <OceVieBrand variant="horizontal" dark={isDark} scale={isCompact ? 0.88 : 0.94} />
            ) : (
              <Text
                accessibilityRole="header"
                numberOfLines={2}
                ellipsizeMode="tail"
                style={[
                  detail ? typography.h2 : typography.h1,
                  { color: colors.textPrimary, fontSize: detail ? 18 : 21, lineHeight: detail ? 24 : 27 },
                ]}>
                {heading}
              </Text>
            )}
          </View>
          {!isHomeTab && (
            <View
              style={[
                styles.brandMark,
                isCompact && styles.brandMarkCompact,
                { backgroundColor: colors.heroSurface, borderColor: colors.heroBorder },
              ]}
              accessible={false}>
              <OceVieBrand variant="mark" decorative />
            </View>
          )}
        </View>
        <View style={[styles.dividerRow, isCompact && styles.dividerRowCompact]} accessible={false}>
          <View style={[styles.goldAccent, { backgroundColor: colors.accentGold }]} />
          <View style={[styles.hairline, { backgroundColor: colors.divider }]} />
        </View>
      </View>
      <View style={styles.body}>{children}</View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  headerChrome: {
    width: '100%',
    maxWidth: contentLayout.passenger,
    alignSelf: 'center',
  },
  header: {
    minHeight: 60,
    paddingHorizontal: space.md,
    paddingVertical: space.xxs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  headerCompact: {
    paddingHorizontal: space.sm,
    gap: space.xxs,
  },
  heading: { flex: 1, minWidth: 0, justifyContent: 'center' },
  iconButton: {
    width: controls.touch,
    height: controls.touch,
    marginLeft: -space.xs,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  brandMark: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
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
    paddingHorizontal: space.md,
  },
  dividerRowCompact: {
    paddingHorizontal: space.sm,
  },
  goldAccent: {
    width: 28,
    height: 2,
    borderRadius: 1,
    opacity: 0.9,
  },
  hairline: {
    flex: 1,
    height: 1,
  },
  body: { flex: 1 },
});
