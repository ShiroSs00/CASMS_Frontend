import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  AppState,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import Animated, {
  Easing,
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import {
  SPRING_LAYOUT_TRANSITION,
  TactilePressable,
  VoyageLoadingSkeleton,
} from '@/components/motion/MotionPrimitives';
import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { StatusBanner } from '@/components/passenger/StatusBanner';
import { EmptyState, PassengerSheet, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { useMotionPreference } from '@/components/passenger/useMotionPreference';
import { VoyageEntrance } from '@/components/passenger/VoyageEntrance';
import {
  PrimaryButton,
  SecondaryButton,
  StatusBadge,
  type StatusBadgeTone,
  radii,
  space,
  typography,
  useThemeTokens,
} from '@/design-system';
import { ApiError } from '@/lib/api';
import { checkinStatusLabel } from '@/lib/display-labels';
import { parseVoyageTitle } from '@/lib/voyage-title';

import {
  isVerifiedPassengerScope,
  runInVerifiedPassengerScope,
  useActiveBookingId,
  usePassengerScope,
  useTripDetailQuery,
} from './passenger-clean-core-hooks';
import {
  acquireQrMutationLock,
  canClearQrUncertainty,
  clearQrScopeUncertain,
  clearScopedQrToken,
  issuePassengerQr,
  markQrScopeUncertain,
  purgeExpiredQrTokens,
  qrScopeKey,
  releaseQrMutationLock,
  resolveQrDisplayState,
  resolveQrPermissions,
  revokePassengerQr,
  storeScopedQrToken,
  usePassengerQrTokenStore,
  type QrTokenScope,
} from './passenger-qr-api';
import { formatVietnamDateTime } from './passenger-services-model';

type PassengerTarget = {
  bookingPassengerId: string;
  fullName: string;
  cabinCode: string | null;
  checkinStatus: string | null;
  isSelf: boolean;
};

type ImmutableRevokeDialogTarget = {
  qrScope: QrTokenScope;
  fullName: string;
};

function formatCountdown(expiresAtIso: string | null, nowMs: number): string | null {
  if (!expiresAtIso) return null;
  const expMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expMs)) return null;
  const diffSec = Math.floor((expMs - nowMs) / 1000);
  if (diffSec <= 0) return 'Đã hết hạn';
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (days > 0) return `Còn ${days} ngày ${hours} giờ`;
  if (hours > 0) return `Còn ${hours} giờ ${mins} phút`;
  return `Còn ${mins} phút ${secs} giây`;
}

function isUncertainPostSendError(error: unknown): boolean {
  return error instanceof ApiError && (
    error.status === 0
    || error.code === 'NETWORK_ERROR'
    || error.code === 'TIMEOUT'
    || error.code === 'CONTRACT_VIOLATION'
  );
}

function qrStatePill(state: string): { label: string; tone: StatusBadgeTone; live: boolean } {
  switch (state) {
    case 'ACTIVE_WITH_TOKEN':
      return { label: 'Thẻ QR đang hoạt động', tone: 'gold', live: true };
    case 'ACTIVE_NO_RAW_TOKEN':
      return { label: 'Đang hiệu lực trên máy chủ', tone: 'gold', live: false };
    case 'UNCERTAIN':
      return { label: 'Cần đối chiếu trạng thái', tone: 'warning', live: false };
    case 'EXPIRED':
      return { label: 'Đã hết hạn', tone: 'error', live: false };
    case 'REVOKED':
      return { label: 'Đã thu hồi', tone: 'error', live: false };
    case 'NO_CREDENTIAL':
      return { label: 'Chưa cấp thẻ QR', tone: 'info', live: false };
    default:
      return { label: 'Chưa đủ điều kiện', tone: 'neutral', live: false };
  }
}

export function PassengerQrWorkspace() {
  const router = useRouter();
  const { colors, elevation } = useThemeTokens();
  const reduced = useMotionPreference();
  const { scope } = usePassengerScope();
  const bookingId = useActiveBookingId();
  const detail = useTripDetailQuery(bookingId);

  const sheenX = useSharedValue(-180);
  useEffect(() => {
    if (reduced) {
      sheenX.value = -180;
      return;
    }
    sheenX.value = withRepeat(
      withSequence(
        withTiming(420, { duration: 1350, easing: Easing.inOut(Easing.cubic) }),
        withDelay(3200, withTiming(-180, { duration: 0 })),
      ),
      -1,
      false,
    );
  }, [reduced, sheenX]);

  const sheenStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: sheenX.value }, { rotate: '18deg' }],
  }));

  const parsedTitle = useMemo(() => parseVoyageTitle(detail.data?.cruiseTitle), [detail.data?.cruiseTitle]);

  const [selectedPassengerId, setSelectedPassengerId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [revokeDialogTarget, setRevokeDialogTarget] = useState<ImmutableRevokeDialogTarget | null>(null);
  const [actionNotice, setActionNotice] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);

  const qrEntries = usePassengerQrTokenStore(s => s.entries);
  const uncertainMap = usePassengerQrTokenStore(s => s.uncertain);
  const inFlightMap = usePassengerQrTokenStore(s => s.inFlight);

  const targets = useMemo<PassengerTarget[]>(() => {
    const trip = detail.data;
    if (!trip) return [];
    const list: PassengerTarget[] = [];
    if (trip.myBookingPassengerId) {
      list.push({
        bookingPassengerId: trip.myBookingPassengerId,
        fullName: trip.myFullName ?? 'Hành khách chính',
        cabinCode: trip.myCabinCode,
        checkinStatus: trip.myCheckinStatus,
        isSelf: true,
      });
    }
    for (const comp of trip.managedCompanions ?? []) {
      if (list.some(item => item.bookingPassengerId.toLowerCase() === comp.bookingPassengerId.toLowerCase())) {
        continue;
      }
      list.push({
        bookingPassengerId: comp.bookingPassengerId,
        fullName: comp.fullName,
        cabinCode: comp.cabinCode,
        checkinStatus: comp.checkinStatus,
        isSelf: false,
      });
    }
    return list;
  }, [detail.data]);

  const activeTarget = useMemo<PassengerTarget | null>(() => {
    if (targets.length === 0) return null;
    if (selectedPassengerId) {
      const matched = targets.find(t => t.bookingPassengerId.toLowerCase() === selectedPassengerId.toLowerCase());
      if (matched) return matched;
    }
    return targets[0] ?? null;
  }, [selectedPassengerId, targets]);

  const tripCruiseId = detail.data?.cruiseId ?? null;
  const currentQrScope = useMemo<QrTokenScope | null>(() => {
    if (!scope || !bookingId || !tripCruiseId || !activeTarget) return null;
    return {
      apiUrl: scope.apiUrl,
      owner: scope.owner,
      signedInAt: scope.signedInAt,
      bookingId,
      cruiseId: tripCruiseId,
      bookingPassengerId: activeTarget.bookingPassengerId,
    };
  }, [activeTarget, bookingId, scope, tripCruiseId]);

  const currentKey = currentQrScope ? qrScopeKey(currentQrScope) : null;
  const storedEntry = currentKey ? (qrEntries[currentKey] ?? null) : null;
  const uncertainMutation = currentKey ? (uncertainMap[currentKey] ?? null) : null;
  const pendingAction = currentKey ? (inFlightMap[currentKey] ?? null) : null;

  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      purgeExpiredQrTokens(now);
    }, 1_000);
    const sub = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') {
        const now = Date.now();
        setNowMs(now);
        purgeExpiredQrTokens(now);
        if (bookingId && isVerifiedPassengerScope(scope)) {
          void detail.refetch();
        }
      }
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [bookingId, detail, scope]);

  const qrMetadata = activeTarget?.isSelf ? (detail.data?.qrMetadata ?? null) : null;
  const displayState = useMemo(() => {
    if (!activeTarget || !isVerifiedPassengerScope(scope, nowMs)) return 'NOT_ELIGIBLE' as const;
    if (uncertainMutation) return 'UNCERTAIN' as const;
    if (activeTarget.isSelf) {
      return resolveQrDisplayState(qrMetadata, storedEntry, nowMs, {
        metadataFetchedAtMs: detail.dataUpdatedAt || undefined,
        uncertain: Boolean(uncertainMutation),
      });
    }
    if (storedEntry && storedEntry.status.toUpperCase() === 'ACTIVE' && storedEntry.expiresAtMs > nowMs) {
      return 'ACTIVE_WITH_TOKEN' as const;
    }
    if (storedEntry && storedEntry.expiresAtMs <= nowMs) {
      return 'EXPIRED' as const;
    }
    const status = detail.data?.cruiseStatus?.toUpperCase() ?? '';
    return status === 'APPROVED' || status === 'IN_PROGRESS' ? ('UNCERTAIN' as const) : ('NOT_ELIGIBLE' as const);
  }, [activeTarget, detail.data?.cruiseStatus, detail.dataUpdatedAt, nowMs, qrMetadata, scope, storedEntry, uncertainMutation]);

  const { canIssue, canRevoke } = useMemo(
    () =>
      resolveQrPermissions({
        isSelf: Boolean(activeTarget?.isSelf),
        scopeValid: Boolean(activeTarget) && isVerifiedPassengerScope(scope, nowMs),
        uncertain: Boolean(uncertainMutation),
        qrMetadata,
        isBooker: Boolean(detail.data?.isBooker),
        cruiseStatus: detail.data?.cruiseStatus,
      }),
    [activeTarget, detail.data?.cruiseStatus, detail.data?.isBooker, nowMs, qrMetadata, scope, uncertainMutation],
  );

  const effectiveExpiresAt = storedEntry?.expiresAt ?? (activeTarget?.isSelf ? (qrMetadata?.activeCredentialExpiresAt ?? null) : null);
  const countdownText = formatCountdown(effectiveExpiresAt, nowMs);
  const badge = qrStatePill(displayState);

  async function handleReconcile() {
    if (!bookingId || !scope || !isVerifiedPassengerScope(scope)) return;
    const originScope = { ...scope };
    const targetQrScope = currentQrScope ? { ...currentQrScope } : null;
    const isSelfTarget = Boolean(activeTarget?.isSelf);
    const pendingUncertainAt = uncertainMutation?.atMs ?? null;
    setActionNotice(null);
    const res = await detail.refetch();
    const tripData = res.data?.data;
    if (res.error || !tripData || !isVerifiedPassengerScope(originScope)) return;
    if (!targetQrScope || !isSelfTarget) return;
    const matchesTarget =
      tripData.bookingId.toLowerCase() === targetQrScope.bookingId.toLowerCase()
      && (!targetQrScope.cruiseId || tripData.cruiseId.toLowerCase() === targetQrScope.cruiseId.toLowerCase())
      && (tripData.myBookingPassengerId ?? '').toLowerCase() === targetQrScope.bookingPassengerId.toLowerCase();
    const responseStartedAtMs = res.data?.requestStartedAtMs ?? null;
    if (
      pendingUncertainAt === null
      || canClearQrUncertainty({
        actualRequestStartedAtMs: responseStartedAtMs,
        uncertainAtMs: pendingUncertainAt,
        isSelfTarget,
        matchesTarget,
        hasValidMetadata: Boolean(tripData.qrMetadata),
      })
    ) {
      clearQrScopeUncertain(targetQrScope);
    }
  }

  async function handleIssueQr() {
    if (!currentQrScope || !scope || !canIssue) return;
    if (!acquireQrMutationLock(currentQrScope, 'issue')) return;
    setActionNotice(null);
    const originScope = { ...scope };
    const targetQrScope = { ...currentQrScope };
    try {
      const issued = await runInVerifiedPassengerScope(originScope, () =>
        issuePassengerQr(targetQrScope.bookingId, targetQrScope.bookingPassengerId, targetQrScope.cruiseId),
      );
      storeScopedQrToken(targetQrScope, issued, Date.now());
      setNowMs(Date.now());
      setActionNotice({
        tone: 'info',
        text: 'Đã cấp mã QR mới. Mã cũ (nếu có) đã được thay thế.',
      });
      void detail.refetch();
    } catch (error) {
      if (!isVerifiedPassengerScope(originScope)) return;
      if (isUncertainPostSendError(error)) {
        markQrScopeUncertain(targetQrScope, 'issue');
        setActionNotice({
          tone: 'error',
          text: 'Chưa nhận xác nhận từ máy chủ. Hãy làm mới trạng thái trước khi thao tác tiếp.',
        });
      } else {
        setActionNotice({
          tone: 'error',
          text: error instanceof ApiError ? error.message : 'Không thể cấp mã QR lúc này.',
        });
      }
    } finally {
      releaseQrMutationLock(targetQrScope);
    }
  }

  async function handleRevokeQr(immutableTarget: ImmutableRevokeDialogTarget) {
    if (!scope || !isVerifiedPassengerScope(scope)) return;
    if (
      !bookingId
      || immutableTarget.qrScope.bookingId.toLowerCase() !== bookingId.toLowerCase()
      || (tripCruiseId && immutableTarget.qrScope.cruiseId && immutableTarget.qrScope.cruiseId.toLowerCase() !== tripCruiseId.toLowerCase())
    ) {
      setRevokeDialogTarget(null);
      setActionNotice({ tone: 'error', text: 'Ngữ cảnh chuyến đi đã thay đổi; hủy thu hồi mã QR.' });
      return;
    }
    const livePerms = resolveQrPermissions({
      isSelf: (detail.data?.myBookingPassengerId ?? '').toLowerCase() === immutableTarget.qrScope.bookingPassengerId.toLowerCase(),
      scopeValid: isVerifiedPassengerScope(scope),
      uncertain: Boolean(uncertainMutation),
      qrMetadata: detail.data?.qrMetadata,
      isBooker: Boolean(detail.data?.isBooker),
      cruiseStatus: detail.data?.cruiseStatus,
    });
    if (!livePerms.canRevoke) {
      setRevokeDialogTarget(null);
      setActionNotice({ tone: 'error', text: 'Không còn quyền thu hồi mã QR cho hành khách này.' });
      return;
    }
    const { qrScope: targetQrScope } = immutableTarget;
    if (!acquireQrMutationLock(targetQrScope, 'revoke')) return;
    setRevokeDialogTarget(null);
    setActionNotice(null);
    const originScope = { ...scope };
    try {
      await runInVerifiedPassengerScope(originScope, () =>
        revokePassengerQr(targetQrScope.bookingId, targetQrScope.bookingPassengerId),
      );
      clearScopedQrToken(targetQrScope);
      clearQrScopeUncertain(targetQrScope);
      setActionNotice({ tone: 'info', text: 'Đã thu hồi mã QR hành khách.' });
      void detail.refetch();
    } catch (error) {
      if (!isVerifiedPassengerScope(originScope)) return;
      if (isUncertainPostSendError(error)) {
        markQrScopeUncertain(targetQrScope, 'revoke');
        setActionNotice({
          tone: 'error',
          text: 'Chưa xác nhận kết quả thu hồi. Vui lòng làm mới trạng thái.',
        });
      } else {
        setActionNotice({
          tone: 'error',
          text: error instanceof ApiError ? error.message : 'Không thể thu hồi mã QR lúc này.',
        });
      }
    } finally {
      releaseQrMutationLock(targetQrScope);
    }
  }

  return (
    <PassengerScaffold title="Thẻ hành khách QR" detail>
      <ScrollView
        contentContainerStyle={ui.content}
        refreshControl={
          <RefreshControl
            refreshing={detail.isFetching}
            tintColor={colors.accent}
            onRefresh={() => {
              void handleReconcile();
            }}
          />
        }>
        {!bookingId ? (
          <View style={styles.section}>
            <EmptyState
              icon="qr_code_2"
              title="Chưa chọn chuyến đi"
              description="Chọn một chuyến đi để quản lý thẻ QR hành khách."
            />
            <PrimaryButton label="Chọn chuyến đi" icon="directions_boat" onPress={() => router.push('/select-voyage')} />
          </View>
        ) : detail.isLoading && !detail.data ? (
          <VoyageLoadingSkeleton label="Đang tải thông tin thẻ hành khách…" />
        ) : detail.error ? (
          <StatusBanner
            tone="error"
            title="Chưa tải được thẻ QR"
            message={detail.error instanceof ApiError ? detail.error.message : 'Cần kết nối mạng để xác minh thẻ QR.'}
            action={<SecondaryButton label="Thử lại" compact onPress={() => { void handleReconcile(); }} />}
          />
        ) : !activeTarget ? (
          <EmptyState
            icon="person"
            title="Không tìm thấy hồ sơ hành khách"
            description="Tài khoản này chưa gắn hành khách trên chuyến đi hiện tại."
          />
        ) : (
          <View style={styles.section}>
            {targets.length > 1 && (
              <View style={styles.switcherSection}>
                <SectionHeading title="Chọn hành khách" />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                  {targets.map(target => {
                    const selected = target.bookingPassengerId === activeTarget.bookingPassengerId;
                    return (
                      <TactilePressable
                        key={target.bookingPassengerId}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        haptic="selection"
                        onPress={() => {
                          setSelectedPassengerId(target.bookingPassengerId);
                          setRevokeDialogTarget(null);
                          setActionNotice(null);
                        }}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: selected ? colors.primaryAction : colors.surface,
                            borderColor: selected ? colors.primaryAction : colors.border,
                          },
                        ]}>
                        <Text
                          style={[
                            typography.caption,
                            {
                              color: selected ? colors.primaryActionText : colors.textPrimary,
                              fontWeight: selected ? '700' : '600',
                            },
                          ]}>
                          {target.fullName}
                          {target.isSelf ? ' (Bạn)' : ''}
                        </Text>
                      </TactilePressable>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            <VoyageEntrance variant="hero">
              <Animated.View
                key={activeTarget.bookingPassengerId}
                entering={reduced ? undefined : FadeIn.duration(220)}
                layout={reduced ? undefined : SPRING_LAYOUT_TRANSITION}
                style={[
                  styles.passCard,
                  elevation.bento,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}>
                {/* Maritime Luxury Gradient Header with subtle champagne-gold sheen */}
                <LinearGradient
                  colors={colors.heroGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.passHeader}>
                  <View style={[styles.goldTopHairline, { backgroundColor: colors.accentGold }]} accessible={false} pointerEvents="none" />
                  {!reduced && (
                    <Animated.View style={[styles.passSheen, sheenStyle]} accessible={false} pointerEvents="none" />
                  )}
                  <View style={styles.passHeaderTop}>
                    <StatusBadge label={badge.label} tone={badge.tone} live={badge.live} />
                    <Text style={[styles.passCode, { color: colors.accentGold }]}>{detail.data?.bookingCode}</Text>
                  </View>
                  <View style={styles.passTitleRow}>
                    <Text style={[typography.h2, { color: colors.textOnHero, flexShrink: 1 }]} numberOfLines={2}>
                      {parsedTitle.shipTitle}
                    </Text>
                    {parsedTitle.durationBadge && (
                      <View style={[styles.durationPill, { backgroundColor: colors.accentGoldSoft, borderColor: colors.accentGold }]}>
                        <Text style={[styles.durationPillText, { color: colors.accentGold }]}>{parsedTitle.durationBadge}</Text>
                      </View>
                    )}
                  </View>
                  <View style={styles.passShipRow}>
                    <MaterialIcon name={parsedTitle.routeSubtitle ? 'location_on' : 'directions_boat'} color={colors.accentGold} size={15} />
                    <Text style={[typography.caption, { color: colors.textOnHeroSecondary, flex: 1 }]} numberOfLines={1}>
                      {parsedTitle.routeSubtitle ?? detail.data?.shipSummary?.name ?? 'OceVie Cruises'}
                    </Text>
                  </View>
                </LinearGradient>

                {/* Perforated Ticket Divider */}
                <View style={[styles.perforationRow, { backgroundColor: colors.surface }]} accessible={false}>
                  <View style={[styles.notchLeft, { backgroundColor: colors.background }]} />
                  <View style={[styles.dashedLine, { borderColor: colors.divider }]} />
                  <View style={[styles.notchRight, { backgroundColor: colors.background }]} />
                </View>

                {/* Passenger Identity & QR Body */}
                <View style={[styles.passBody, { backgroundColor: colors.surface }]}>
                  <View style={styles.passengerBar}>
                    <View style={styles.passengerCol}>
                      <Text style={[typography.micro, { color: colors.textSecondary }]}>Hành khách</Text>
                      <Text style={[typography.h2, { color: colors.textPrimary }]}>{activeTarget.fullName}</Text>
                    </View>
                    <View
                      style={[
                        styles.cabinBadge,
                        { backgroundColor: colors.accentGoldSoft, borderColor: colors.accentGold },
                      ]}>
                      <Text style={[typography.micro, { color: colors.accentGoldText }]}>Cabin</Text>
                      <Text style={[typography.h3, { color: colors.textPrimary }]}>{activeTarget.cabinCode ?? '—'}</Text>
                    </View>
                  </View>

                  {activeTarget.checkinStatus && (
                    <View style={[styles.checkinRow, { borderColor: colors.divider }]}>
                      <Text style={[typography.caption, { color: colors.textSecondary }]}>Trạng thái check-in</Text>
                      <StatusBadge label={checkinStatusLabel(activeTarget.checkinStatus)} tone="info" />
                    </View>
                  )}

                  {displayState === 'ACTIVE_WITH_TOKEN' && storedEntry ? (
                    <View style={styles.qrFrame} accessibilityLabel="Mã QR hành khách đang hoạt động">
                      {/* Pure white optical quiet zone preserved even in Dark Mode for scanner accuracy */}
                      <View style={styles.qrQuietZone}>
                        <QRCode value={storedEntry.qrToken} size={220} color="#000000" backgroundColor="#FFFFFF" />
                      </View>
                      {countdownText && <StatusBadge label={countdownText} tone="success" live />}
                      <Text style={[typography.caption, { color: colors.textSecondary }]}>
                        Hết hạn: {formatVietnamDateTime(storedEntry.expiresAt)}
                      </Text>
                    </View>
                  ) : displayState === 'UNCERTAIN' ? (
                    <StatusBanner
                      tone="warning"
                      title={uncertainMutation ? 'Chưa xác nhận thao tác' : 'Chưa rõ trạng thái thẻ'}
                      message={
                        uncertainMutation
                          ? 'Làm mới trạng thái trước khi thao tác tiếp.'
                          : !activeTarget.isSelf
                            ? 'Bạn có thể cấp mã mới hoặc thu hồi trực tiếp.'
                            : 'Kéo xuống hoặc nhấn làm mới để kiểm tra lại.'
                      }
                    />
                  ) : displayState === 'ACTIVE_NO_RAW_TOKEN' ? (
                    <StatusBanner
                      tone="info"
                      title="Thẻ QR đang hiệu lực"
                      message={
                        effectiveExpiresAt
                          ? `Hết hạn ${formatVietnamDateTime(effectiveExpiresAt)}. Cấp lại mã mới để hiển thị trên thiết bị này.`
                          : 'Nhấn cấp lại mã mới để hiển thị trực tiếp trên thiết bị này.'
                      }
                    />
                  ) : displayState === 'EXPIRED' ? (
                    <StatusBanner tone="warning" title="Thẻ QR đã hết hạn" message="Cấp mã mới để tiếp tục sử dụng." />
                  ) : displayState === 'REVOKED' ? (
                    <StatusBanner tone="error" title="Thẻ QR đã thu hồi" message="Cấp mã mới khi cần sử dụng lại." />
                  ) : displayState === 'NO_CREDENTIAL' ? (
                    <StatusBanner tone="info" title="Chưa có thẻ QR" message="Nhấn bên dưới để tạo thẻ QR hành khách." />
                  ) : (
                    <StatusBanner tone="info" title="Chưa mở cấp thẻ QR" message="Thẻ QR khả dụng khi chuyến đi được duyệt hoặc đang khởi hành." />
                  )}

                  {actionNotice && (
                    <StatusBanner
                      tone={actionNotice.tone === 'error' ? 'error' : 'success'}
                      message={actionNotice.text}
                    />
                  )}

                  <View style={styles.actions}>
                    {canIssue && (
                      <PrimaryButton
                        label={
                          pendingAction === 'issue'
                            ? 'Đang cấp mã QR…'
                            : displayState === 'ACTIVE_WITH_TOKEN' || displayState === 'ACTIVE_NO_RAW_TOKEN'
                              ? 'Cấp lại mã QR mới'
                              : 'Cấp mã QR hành khách'
                        }
                        icon="qr_code_2"
                        loading={pendingAction === 'issue'}
                        disabled={pendingAction !== null || Boolean(uncertainMutation)}
                        onPress={() => {
                          void handleIssueQr();
                        }}
                      />
                    )}

                    {canRevoke && currentQrScope && (
                      <SecondaryButton
                        label={pendingAction === 'revoke' ? 'Đang thu hồi…' : 'Thu hồi mã QR'}
                        tone="danger"
                        loading={pendingAction === 'revoke'}
                        disabled={pendingAction !== null || Boolean(uncertainMutation)}
                        onPress={() =>
                          setRevokeDialogTarget({
                            qrScope: { ...currentQrScope },
                            fullName: activeTarget.fullName,
                          })
                        }
                      />
                    )}

                    <PassengerButton
                      label="Làm mới trạng thái"
                      variant="text"
                      disabled={pendingAction !== null || detail.isFetching}
                      onPress={() => {
                        void handleReconcile();
                      }}
                    />
                  </View>
                </View>
              </Animated.View>
            </VoyageEntrance>
          </View>
        )}
      </ScrollView>

      <PassengerSheet
        visible={revokeDialogTarget !== null}
        title="Xác nhận thu hồi mã QR"
        onClose={() => setRevokeDialogTarget(null)}>
        {revokeDialogTarget && (
          <>
            <Text style={[typography.body, { color: colors.textSecondary }]}>
              Thu hồi sẽ vô hiệu hóa ngay mã QR hiện tại của {revokeDialogTarget.fullName}.
            </Text>
            <View style={styles.sheetActions}>
              <PrimaryButton
                label="Xác nhận thu hồi"
                tone="danger"
                onPress={() => {
                  void handleRevokeQr(revokeDialogTarget);
                }}
              />
              <SecondaryButton
                label="Hủy"
                onPress={() => setRevokeDialogTarget(null)}
              />
            </View>
          </>
        )}
      </PassengerSheet>
    </PassengerScaffold>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.md },
  switcherSection: { gap: space.xs },
  chipRow: { gap: space.xs, paddingVertical: 2 },
  chip: {
    paddingHorizontal: space.md,
    paddingVertical: 10,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  passCard: {
    borderRadius: radii.bento,
    borderCurve: 'continuous',
    borderWidth: 1,
    overflow: 'hidden',
  },
  passHeader: {
    padding: space.lg,
    gap: space.xs,
    position: 'relative',
    overflow: 'hidden',
  },
  goldTopHairline: {
    position: 'absolute',
    top: 0,
    left: 20,
    right: 20,
    height: 1.5,
    opacity: 0.7,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  passSheen: {
    position: 'absolute',
    top: -40,
    bottom: -40,
    width: 72,
    backgroundColor: 'rgba(226, 190, 76, 0.14)',
  },
  passTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    flexWrap: 'wrap',
  },
  durationPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  durationPillText: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  passHeaderTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.xs,
  },
  passCode: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    letterSpacing: 0.8,
    fontVariant: ['tabular-nums'],
  },
  passShipRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  perforationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: -1,
    height: 22,
  },
  notchLeft: {
    width: 12,
    height: 22,
    borderTopRightRadius: 11,
    borderBottomRightRadius: 11,
    marginLeft: -1,
  },
  notchRight: {
    width: 12,
    height: 22,
    borderTopLeftRadius: 11,
    borderBottomLeftRadius: 11,
    marginRight: -1,
  },
  dashedLine: {
    flex: 1,
    height: 1,
    borderWidth: 1,
    borderStyle: 'dashed',
    marginHorizontal: 8,
  },
  passBody: {
    paddingHorizontal: space.lg,
    paddingTop: space.xs,
    paddingBottom: space.lg,
    gap: space.sm,
  },
  passengerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  passengerCol: { flex: 1, minWidth: 0, gap: 2 },
  cabinBadge: {
    borderWidth: 1,
    borderRadius: radii.sm,
    paddingHorizontal: space.sm,
    paddingVertical: 6,
    alignItems: 'center',
  },
  checkinRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: space.xs,
    borderTopWidth: 1,
    borderBottomWidth: 1,
  },
  qrFrame: {
    alignItems: 'center',
    gap: space.xs,
    paddingVertical: space.sm,
  },
  qrQuietZone: {
    backgroundColor: '#FFFFFF',
    padding: 18,
    borderRadius: radii.lg,
  },
  actions: { gap: space.xs, marginTop: space.xxs },
  sheetActions: { gap: space.xs, marginTop: space.sm },
});
