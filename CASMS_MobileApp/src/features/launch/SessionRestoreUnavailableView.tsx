import { type Href, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OceVieBrand } from '@/components/passenger/OceVieBrand';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { StatusBanner } from '@/components/passenger/StatusBanner';
import { VoyageEntrance } from '@/components/passenger/VoyageEntrance';
import { contentLayout } from '@/constants/ocevie';
import {
  BentoCard,
  darkColors,
  PrimaryButton,
  SecondaryButton,
  space,
  typography,
  useThemeTokens,
} from '@/design-system';
import { authActions, useAuth } from '@/features/auth/session-store';
import { isPassengerWorkspace } from '@/features/auth/workspace-navigation';
import {
  inspectPassengerOfflineSnapshot,
  type OfflineSnapshotInspection,
} from '@/features/offline-clean-core/passenger-offline-cache';
import { listRetainedOfflineSessions } from '@/features/offline-clean-core/offline-session-api';
import { resolveOperationalCapabilities } from '@/features/pos-clean-core/operations-api';
import { getApiUrl } from '@/lib/api';

/**
 * Shared OceVie recovery screen shown when native session restoration fails
 * due to transient network/server unavailability without granting stale authority.
 */
export function SessionRestoreUnavailableView({ tone = 'dark' }: { tone?: 'dark' | 'light' }) {
  const router = useRouter();
  const { colors } = useThemeTokens();
  const restoreError = useAuth(state => state.restoreError);
  const offlineAuthority = useAuth(state => state.offlineAuthority);
  const offlineResumedSession = useAuth(state => state.offlineResumedSession);
  const [retrying, setRetrying] = useState(false);
  const [resumingOffline, setResumingOffline] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [offlineFeedback, setOfflineFeedback] = useState<string | null>(null);
  const [snapshotInfo, setSnapshotInfo] = useState<OfflineSnapshotInspection | null>(null);
  const actionLockRef = useRef(false);

  const candidateRole = offlineResumedSession?.user.role ?? offlineAuthority?.role ?? null;
  const candidateUserId = offlineResumedSession?.user.id ?? offlineAuthority?.userId ?? null;
  const isPassengerCandidate = Boolean(offlineResumedSession && isPassengerWorkspace(offlineResumedSession.user));
  const isOpsCandidate = Boolean(candidateRole && resolveOperationalCapabilities(candidateRole).canAccessWorkspace);
  const isAuthorizedOfflineRole = isPassengerCandidate || isOpsCandidate;
  const sessionAuthorityValid = offlineAuthority?.state === 'OFFLINE_RESUMED_VALID' && Boolean(offlineResumedSession);
  const effectiveSnapshotInfo = sessionAuthorityValid && candidateUserId ? snapshotInfo : null;
  const canResumeOffline =
    sessionAuthorityValid
    && isAuthorizedOfflineRole
    && effectiveSnapshotInfo?.status !== 'CORRUPTED'
    && effectiveSnapshotInfo?.status !== 'STORAGE_UNAVAILABLE';

  useEffect(() => {
    let active = true;
    if (!sessionAuthorityValid || !candidateUserId) {
      return;
    }
    const apiUrl = getApiUrl();
    if (isPassengerCandidate) {
      void inspectPassengerOfflineSnapshot({ apiUrl, ownerUserId: candidateUserId })
        .then(result => {
          if (active) setSnapshotInfo(result);
        })
        .catch(() => {
          if (active) {
            setSnapshotInfo({
              status: 'CORRUPTED',
              tripsReady: false,
              homeReady: false,
              cachedAtMs: null,
              tripCount: 0,
              reason: 'Không thể kiểm tra dữ liệu lưu tạm ngoại tuyến trên thiết bị.',
            });
          }
        });
    } else if (isOpsCandidate) {
      void listRetainedOfflineSessions(apiUrl, 'HUMAN', candidateUserId)
        .then(bundles => {
          if (!active) return;
          if (bundles.length > 0) {
            setSnapshotInfo({
              status: 'COMPLETE',
              tripsReady: true,
              homeReady: true,
              cachedAtMs: Date.now(),
              tripCount: bundles.length,
              reason: `Có ${bundles.length} gói dữ liệu vận hành ngoại tuyến đã chuẩn bị.`,
            });
          } else {
            setSnapshotInfo({
              status: 'MISSING',
              tripsReady: false,
              homeReady: false,
              cachedAtMs: null,
              tripCount: 0,
              reason: 'Chưa có gói dữ liệu vận hành ngoại tuyến được chuẩn bị trước.',
            });
          }
        })
        .catch(() => {
          if (active) {
            setSnapshotInfo({
              status: 'MISSING',
              tripsReady: false,
              homeReady: false,
              cachedAtMs: null,
              tripCount: 0,
              reason: 'Chưa thể đọc gói dữ liệu vận hành ngoại tuyến.',
            });
          }
        });
    }
    return () => { active = false; };
  }, [candidateUserId, isOpsCandidate, isPassengerCandidate, sessionAuthorityValid]);

  async function handleRetry() {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    setRetrying(true);
    setOfflineFeedback(null);
    try {
      await authActions.restore();
    } finally {
      setRetrying(false);
      actionLockRef.current = false;
    }
  }

  async function handleResumeOffline() {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    setResumingOffline(true);
    setOfflineFeedback(null);
    try {
      const capturedCandidate = authActions.captureOfflineResumeCandidate();
      if (!capturedCandidate) {
        setOfflineFeedback('Phiên ngoại tuyến không còn khả dụng. Vui lòng kết nối lại hoặc đăng nhập lại.');
        return;
      }

      let currentSnapshotStatus = effectiveSnapshotInfo?.status;
      if (isPassengerCandidate && candidateUserId) {
        const fresh = await inspectPassengerOfflineSnapshot({
          apiUrl: capturedCandidate.apiUrl,
          ownerUserId: capturedCandidate.userId,
        });
        setSnapshotInfo(fresh);
        currentSnapshotStatus = fresh.status;
        if (fresh.status === 'CORRUPTED') {
          authActions.resumeOfflineWorkspace({
            snapshotStatus: 'CORRUPTED',
            expectedCandidate: capturedCandidate,
          });
          setOfflineFeedback(fresh.reason);
          return;
        }
      }

      const decision = authActions.resumeOfflineWorkspace({
        snapshotStatus: currentSnapshotStatus,
        expectedCandidate: capturedCandidate,
      });
      if (decision.state === 'ONLINE_VERIFIED') {
        const liveSession = useAuth.getState().session;
        if (liveSession && isPassengerWorkspace(liveSession.user)) {
          router.replace('/home');
          return;
        }
        if (liveSession && resolveOperationalCapabilities(liveSession.user.role).canAccessWorkspace) {
          router.replace('/operations' as Href);
          return;
        }
        return;
      }
      if (decision.state !== 'OFFLINE_RESUMED_VALID') {
        setOfflineFeedback(decision.reason || 'Không thể mở chế độ ngoại tuyến với phiên hiện tại.');
        return;
      }

      const resumed = useAuth.getState().offlineResumedSession;
      if (resumed && isPassengerWorkspace(resumed.user)) {
        router.replace('/home');
        return;
      }
      if (resumed && resolveOperationalCapabilities(resumed.user.role).canAccessWorkspace) {
        router.replace('/operations' as Href);
        return;
      }
      setOfflineFeedback('Tài khoản hiện tại không có không gian ngoại tuyến được cấp phép trên di động.');
    } finally {
      setResumingOffline(false);
      actionLockRef.current = false;
    }
  }

  function handleLogout() {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    setSigningOut(true);
    setOfflineFeedback(null);
    void authActions.logout().finally(() => {
      setSigningOut(false);
      actionLockRef.current = false;
    });
  }

  const isDarkCanvas = tone === 'dark' || colors.scheme === 'dark';
  const anyBusy = retrying || resumingOffline || signingOut;

  const offlineStatusSummary = offlineAuthority?.state === 'OFFLINE_AUTHORIZATION_EXPIRED'
    ? offlineAuthority.reason
    : effectiveSnapshotInfo?.reason ?? null;

  return (
    <SafeAreaView
      style={[
        styles.screen,
        { backgroundColor: tone === 'dark' ? darkColors.background : colors.background },
      ]}
      onLayout={() => { void SplashScreen.hideAsync().catch(console.warn); }}>
      <ScrollView contentContainerStyle={styles.content} bounces={false}>
        <View style={styles.center}>
          <View style={styles.brand}>
            <OceVieBrand variant={isDarkCanvas ? 'stacked' : 'horizontal'} dark={isDarkCanvas} scale={isDarkCanvas ? 0.82 : 1} />
          </View>
          <VoyageEntrance variant="hero">
            <BentoCard variant="default" density="spacious" style={styles.card}>
              <Text style={[typography.h2, { color: colors.textPrimary }]} accessibilityRole="header">
                Mất kết nối máy chủ
              </Text>
              <StatusBanner
                tone="offline"
                message={restoreError ?? 'Kiểm tra kết nối mạng rồi thử lại.'}
              />
              {offlineStatusSummary && (
                <Text style={[typography.caption, { color: colors.textSecondary }]}>
                  {offlineStatusSummary}
                </Text>
              )}
              {offlineFeedback && (
                <StatusBanner tone="error" message={offlineFeedback} />
              )}
              <View style={styles.actions}>
                <PrimaryButton
                  label="Thử lại"
                  loading={retrying}
                  disabled={anyBusy && !retrying}
                  onPress={() => { void handleRetry(); }}
                />
                {canResumeOffline && (
                  <SecondaryButton
                    label="Mở chế độ ngoại tuyến"
                    loadingLabel="Đang mở ngoại tuyến…"
                    loading={resumingOffline}
                    disabled={anyBusy && !resumingOffline}
                    onPress={() => { void handleResumeOffline(); }}
                  />
                )}
                <PassengerButton
                  label="Đăng xuất"
                  variant="text"
                  loading={signingOut}
                  disabled={anyBusy && !signingOut}
                  onPress={handleLogout}
                />
              </View>
            </BentoCard>
          </VoyageEntrance>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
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
  card: {
    width: '100%',
  },
  actions: {
    marginTop: space.xs,
    gap: space.sm,
  },
});
