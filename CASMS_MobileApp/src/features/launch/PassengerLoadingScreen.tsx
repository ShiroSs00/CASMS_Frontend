import { type Href, Redirect, useLocalSearchParams } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { type ReactNode, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PulseBeacon } from '@/components/motion/MotionPrimitives';
import { OceVieBrand } from '@/components/passenger/OceVieBrand';
import { StatusBanner } from '@/components/passenger/StatusBanner';
import { VoyageEntrance } from '@/components/passenger/VoyageEntrance';
import { contentLayout } from '@/constants/ocevie';
import {
  BentoCard,
  darkColors,
  PrimaryButton,
  radii,
  space,
  typography,
  useThemeTokens,
} from '@/design-system';
import { authActions, useAuth } from '@/features/auth/session-store';
import { resolveUnifiedAuthState } from '@/features/auth/passenger-guard-decision';
import { isPassengerWorkspace, landingLink, loginLink, workspaceRoleLabel } from '@/features/auth/workspace-navigation';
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
 * - Authenticated PASSENGER: routes to /home.
 * - Authorized Ops roles: routes to /operations.
 * - Other valid Clean Core HumanRoles: recognized identity with explicit workspace-unavailable state.
 */
export function PassengerLoadingScreen() {
  const { colors } = useThemeTokens();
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
          'Phiên đã thu hồi trong bộ nhớ ứng dụng nhưng chưa xóa hết trên thiết bị. Vui lòng đăng xuất lại.',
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
      return <Redirect href={landingLink(activeOfflineSession.user, returnTo, bookingId) ?? '/home'} />;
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
    return <Redirect href={landingLink(session.user, returnTo, bookingId) ?? '/home'} />;
  }
  if (opsCaps.canAccessWorkspace) {
    return <Redirect href={'/operations' as Href} />;
  }

  return (
    <PassengerEntryLoading>
      <BentoCard variant="default" density="spacious" style={styles.card}>
        <Text style={[typography.h2, { color: colors.textPrimary }]} accessibilityRole="header">
          Vai trò chưa hỗ trợ trên di động
        </Text>
        <Text style={[typography.body, { color: colors.textSecondary }]}>
          Tài khoản <Text style={{ fontWeight: '700', color: colors.textPrimary }}>{session.user.username}</Text> ({roleLabel}) sử dụng trên cổng quản trị web.
        </Text>
        <Text style={[typography.caption, { color: colors.textTertiary }]}>
          Phiên hết hạn lúc {formatExpiryTime(session.expiresAt)}.
        </Text>
        {logoutWarning && <StatusBanner tone="error" message={logoutWarning} />}
        <View style={styles.actions}>
          <PrimaryButton
            label="Đăng xuất"
            loading={loggingOut}
            onPress={handleLogout}
          />
        </View>
      </BentoCard>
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
          {children ? (
            <VoyageEntrance variant="hero">{children}</VoyageEntrance>
          ) : (
            <View
              style={styles.status}
              accessible
              accessibilityRole="progressbar"
              accessibilityLabel={caption ?? 'Đang xác minh phiên đăng nhập'}
              accessibilityLiveRegion="polite"
              accessibilityState={{ busy: true }}>
              <PulseBeacon color={darkColors.accentGold} size={7} active />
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
    backgroundColor: darkColors.background,
  },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: contentLayout.form,
    alignSelf: 'center',
    paddingHorizontal: space.xl,
    paddingVertical: space.xl,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: space.xxl,
  },
  brand: {
    alignItems: 'center',
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    minHeight: 32,
    paddingHorizontal: space.md,
    paddingVertical: space.xxs + 2,
    borderRadius: radii.pill,
    backgroundColor: darkColors.glassSurface,
    borderWidth: 1,
    borderColor: darkColors.glassBorder,
  },
  caption: {
    ...typography.caption,
    color: darkColors.textSecondary,
    textAlign: 'center',
  },
  card: {
    width: '100%',
  },
  actions: {
    marginTop: space.xs,
    gap: space.xs,
  },
});
