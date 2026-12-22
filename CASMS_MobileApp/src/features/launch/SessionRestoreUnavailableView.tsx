import * as SplashScreen from 'expo-splash-screen';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OceVieBrand } from '@/components/passenger/OceVieBrand';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { appEntryTokens as entry, contentLayout, lightTheme } from '@/constants/ocevie';
import { authActions, useAuth } from '@/features/auth/session-store';

/**
 * Shared OceVie recovery screen shown when native session restoration fails
 * due to transient network/server unavailability without granting stale authority.
 */
export function SessionRestoreUnavailableView({ tone = 'dark' }: { tone?: 'dark' | 'light' }) {
  const restoreError = useAuth(state => state.restoreError);
  const offlineAuthority = useAuth(state => state.offlineAuthority);
  const [retrying, setRetrying] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const actionLockRef = useRef(false);
  const canResumeOffline = offlineAuthority?.state === 'OFFLINE_RESUMED_VALID';

  async function handleRetry() {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    setRetrying(true);
    try {
      await authActions.restore();
    } finally {
      setRetrying(false);
      actionLockRef.current = false;
    }
  }

  function handleLogout() {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    setSigningOut(true);
    void authActions.logout().finally(() => {
      setSigningOut(false);
      actionLockRef.current = false;
    });
  }

  const isDark = tone === 'dark';

  return (
    <SafeAreaView
      style={[styles.screen, !isDark && styles.screenLight]}
      onLayout={() => { void SplashScreen.hideAsync().catch(console.warn); }}>
      <ScrollView contentContainerStyle={styles.content} bounces={false}>
        <View style={styles.center}>
          <View style={styles.brand}>
            <OceVieBrand variant={isDark ? 'stacked' : 'horizontal'} scale={isDark ? 0.82 : 1} />
          </View>
          <View style={[styles.card, !isDark && styles.cardLight]}>
            <Text style={styles.cardTitle} accessibilityRole="header">
              Không thể xác minh phiên đăng nhập
            </Text>
            <Text style={styles.cardBody} accessibilityRole="alert" accessibilityLiveRegion="polite">
              {restoreError ?? 'Chưa thể kết nối máy chủ để xác minh phiên đăng nhập. Vui lòng kiểm tra mạng và thử lại.'}
            </Text>
            <View style={styles.actions}>
              <PassengerButton
                label="Thử lại"
                loading={retrying}
                disabled={signingOut}
                onPress={() => { void handleRetry(); }}
              />
              {canResumeOffline && (
                <PassengerButton
                  label="Tiếp tục chế độ ngoại tuyến (chỉ đọc / dữ liệu đã chuẩn bị)"
                  variant="secondary"
                  disabled={retrying || signingOut}
                  onPress={() => { authActions.resumeOfflineWorkspace(); }}
                />
              )}
              <PassengerButton
                label="Đăng xuất"
                variant="text"
                loading={signingOut}
                disabled={retrying}
                onPress={handleLogout}
              />
            </View>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: entry.background.dark,
  },
  screenLight: {
    backgroundColor: lightTheme.background,
  },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: contentLayout.form,
    alignSelf: 'center',
    paddingHorizontal: entry.spacing.screenX,
    paddingVertical: entry.spacing.sectionGap,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 32,
  },
  brand: {
    alignItems: 'center',
  },
  card: {
    width: '100%',
    backgroundColor: entry.surface.light,
    borderRadius: entry.radius.card,
    padding: entry.spacing.cardPadding,
    gap: 12,
  },
  cardLight: {
    borderWidth: 1,
    borderColor: lightTheme.border,
  },
  cardTitle: {
    ...entry.typography.sectionTitle,
    color: entry.text.onLight,
  },
  cardBody: {
    ...entry.typography.body,
    color: entry.text.onLightSecondary,
  },
  actions: {
    marginTop: 4,
    gap: 8,
  },
});
