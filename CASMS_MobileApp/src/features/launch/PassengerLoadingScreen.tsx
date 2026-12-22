import { type Href, Redirect, useLocalSearchParams } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { type ReactNode, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OceVieBrand } from '@/components/passenger/OceVieBrand';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { appEntryTokens as entry, contentLayout } from '@/constants/ocevie';
import { authActions, useAuth } from '@/features/auth/session-store';
import { resolveUnifiedAuthState } from '@/features/auth/passenger-guard-decision';
import { isPassengerWorkspace, loginLink, workspaceRoleLabel } from '@/features/auth/workspace-navigation';
import { resolveOperationalCapabilities } from '@/features/pos-clean-core/operations-api';
import { SessionRestoreUnavailableView } from './SessionRestoreUnavailableView';

function formatExpiryTime(expiresAt: number) {
  const date = new Date(expiresAt);
  if (!Number.isFinite(date.getTime())) return '—';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const mo = String(date.getMonth() + 1).padStart(2, '0');
  return `${hh}:${mm} (${dd}/${mo})`;
}

/**
 * Clean Core MOB-01 post-authentication gate.
 * - Restoring / restore-unavailable: never grant stale authority.
 * - Authenticated PASSENGER: safe foundation screen (no legacy API requests until MOB-02).
 * - Other valid Clean Core HumanRoles: recognized identity with explicit workspace-unavailable state.
 */
export function PassengerLoadingScreen() {
  const status = useAuth(state => state.status);
  const mode = useAuth(state => state.mode);
  const session = useAuth(state => state.session);
  const offlineResumedSession = useAuth(state => state.offlineResumedSession);
  const offlineAuthority = useAuth(state => state.offlineAuthority);
  const { returnTo, bookingId } = useLocalSearchParams<{ returnTo?: string; bookingId?: string }>();
  const logoutLockRef = useRef(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutWarning, setLogoutWarning] = useState<string>();

  function handleLogout() {
    if (logoutLockRef.current) return;
    logoutLockRef.current = true;
    setLoggingOut(true);
    setLogoutWarning(undefined);
    void authActions.logout().then(result => {
      if (!result.localStorageCleared) {
        setLogoutWarning(
          'Phiên hiện tại đã bị thu hồi trong bộ nhớ ứng dụng, nhưng chưa thể xóa hoàn toàn trên bộ nhớ bảo mật thiết bị. Vui lòng thử đăng xuất lại.',
        );
      }
    }).finally(() => {
      logoutLockRef.current = false;
      setLoggingOut(false);
    });
  }

  if (status === 'restoring' || status === 'authenticating') {
    return <PassengerEntryLoading caption="Đang xác minh phiên đăng nhập…" />;
  }
  // MOB07-R02: When user explicitly resumed a valid offline workspace, route directly to authorized workspace.
  const unifiedAuth = resolveUnifiedAuthState({
    status,
    mode,
    session,
    offlineResumedSession,
    offlineAuthority,
  });
  const activeOfflineSession = unifiedAuth === 'OFFLINE_RESUMED_VALID' ? offlineResumedSession : null;

  if (activeOfflineSession) {
    if (isPassengerWorkspace(activeOfflineSession.user)) {
      return <Redirect href="/home" />;
    }
    if (resolveOperationalCapabilities(activeOfflineSession.user.role).canAccessWorkspace) {
      return <Redirect href={'/operations' as Href} />;
    }
  }
  if (status === 'restore-unavailable') {
    return <SessionRestoreUnavailableView tone="dark" />;
  }
  if (status !== 'authenticated' || !session) {
    return <Redirect href={loginLink(status, returnTo ?? '', bookingId)} />;
  }

  const isPassenger = isPassengerWorkspace(session.user);
  const opsCaps = resolveOperationalCapabilities(session.user.role);
  const roleLabel = workspaceRoleLabel(session.user.roles);

  if (isPassenger) {
    return <Redirect href="/home" />;
  }
  if (opsCaps.canAccessWorkspace) {
    return <Redirect href={'/operations' as Href} />;
  }

  return (
    <PassengerEntryLoading>
      <View style={styles.card}>
        <Text style={styles.cardTitle} accessibilityRole="header">
          Không gian làm việc chưa khả dụng
        </Text>
        <Text style={styles.cardBody}>
          Tài khoản <Text style={styles.strong}>{session.user.username}</Text> đã đăng nhập thành công với vai trò{' '}
          <Text style={styles.strong}>{roleLabel}</Text>. Phiên bản di động hiện tại chỉ hỗ trợ nền tảng hành khách;
          nghiệp vụ vận hành và điểm danh sẽ được mở ở giai đoạn tiếp theo.
        </Text>
        <Text style={styles.meta}>Phiên hiện tại hết hạn lúc {formatExpiryTime(session.expiresAt)}.</Text>
        {logoutWarning && (
          <Text style={styles.warning} accessibilityRole="alert" accessibilityLiveRegion="polite">
            {logoutWarning}
          </Text>
        )}
        <View style={styles.actions}>
          <PassengerButton
            label="Đăng xuất"
            loading={loggingOut}
            onPress={handleLogout}
          />
        </View>
      </View>
    </PassengerEntryLoading>
  );
}

function PassengerEntryLoading({ caption, children }: { caption?: string; children?: ReactNode }) {
  return (
    <SafeAreaView
      style={styles.screen}
      onLayout={() => { void SplashScreen.hideAsync().catch(console.warn); }}>
      <ScrollView contentContainerStyle={styles.content} bounces={false}>
        <View style={styles.center}>
          <View style={styles.brand}>
            <OceVieBrand variant="stacked" scale={children ? 0.82 : 1} />
          </View>
          {children ?? (
            <View
              style={styles.status}
              accessible
              accessibilityRole="progressbar"
              accessibilityLabel={caption ?? 'Đang xác minh phiên đăng nhập'}
              accessibilityLiveRegion="polite"
              accessibilityState={{ busy: true }}>
              <ActivityIndicator size="small" color={entry.loading.onDark} accessible={false} />
              <Text style={styles.caption}>{caption ?? 'Đang xác minh phiên đăng nhập…'}</Text>
            </View>
          )}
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
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: 24,
  },
  caption: {
    ...entry.typography.caption,
    color: entry.text.onDarkSecondary,
    textAlign: 'center',
  },
  card: {
    width: '100%',
    backgroundColor: entry.surface.light,
    borderRadius: entry.radius.card,
    padding: entry.spacing.cardPadding,
    gap: 12,
  },
  cardTitle: {
    ...entry.typography.sectionTitle,
    color: entry.text.onLight,
  },
  cardBody: {
    ...entry.typography.body,
    color: entry.text.onLightSecondary,
  },
  strong: {
    fontWeight: '700',
    color: entry.text.onLight,
  },
  meta: {
    ...entry.typography.caption,
    color: entry.text.onLightSecondary,
  },
  warning: {
    ...entry.typography.caption,
    color: entry.error.foreground,
  },
  actions: {
    marginTop: 4,
    gap: 8,
  },
});
