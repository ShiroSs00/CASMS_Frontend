import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { EmptyState, PassengerSheet, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { brand, controls, lightTheme, spacing, typeScale } from '@/constants/ocevie';
import { ApiError } from '@/lib/api';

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

export function PassengerQrWorkspace() {
  const router = useRouter();
  const { scope } = usePassengerScope();
  const bookingId = useActiveBookingId();
  const detail = useTripDetailQuery(bookingId);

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

  // Countdown tick + purge expired tokens + foreground reconciliation.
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
    // FIX-R05: PersonalTripDetailView.qrMetadata is self-specific; never copy onto companions.
    if (storedEntry && storedEntry.status.toUpperCase() === 'ACTIVE' && storedEntry.expiresAtMs > nowMs) {
      return 'ACTIVE_WITH_TOKEN' as const;
    }
    if (storedEntry && storedEntry.expiresAtMs <= nowMs) {
      return 'EXPIRED' as const;
    }
    const status = detail.data?.cruiseStatus?.toUpperCase() ?? '';
    return status === 'APPROVED' || status === 'IN_PROGRESS' ? ('UNCERTAIN' as const) : ('NOT_ELIGIBLE' as const);
  }, [activeTarget, detail.data?.cruiseStatus, detail.dataUpdatedAt, nowMs, qrMetadata, scope, storedEntry, uncertainMutation]);

  // G0.1: Use single production resolveQrPermissions with exact Backend actions (ISSUE_QR / ROTATE_QR / REVOKE_QR).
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

  // FIX-R11 + FIX-08 + FIX-18: Consume response-specific requestStartedAtMs directly from refetch result (never a global map).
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
        text: 'Đã cấp mã QR hành khách mới. Mã cũ (nếu có) đã được thay thế trên máy chủ.',
      });
      void detail.refetch();
    } catch (error) {
      if (!isVerifiedPassengerScope(originScope)) return;
      if (isUncertainPostSendError(error)) {
        // FIX-R04: hide obsolete token and require reconciliation before next mutation.
        markQrScopeUncertain(targetQrScope, 'issue');
        setActionNotice({
          tone: 'error',
          text: 'Chưa xác nhận được kết quả cấp mã QR do lỗi mạng. Mã cũ đã được ẩn — vui lòng làm mới trạng thái trước khi thao tác tiếp.',
        });
      } else {
        setActionNotice({
          tone: 'error',
          text: error instanceof ApiError ? error.message : 'Không thể cấp mã QR lúc này. Vui lòng thử lại sau.',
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
    // G0.3: Revalidate live permission before executing immutable revoke intent.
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
      setActionNotice({ tone: 'info', text: 'Đã thu hồi mã QR hành khách trên hệ thống.' });
      void detail.refetch();
    } catch (error) {
      if (!isVerifiedPassengerScope(originScope)) return;
      if (isUncertainPostSendError(error)) {
        markQrScopeUncertain(targetQrScope, 'revoke');
        setActionNotice({
          tone: 'error',
          text: 'Chưa xác nhận được kết quả thu hồi do lỗi mạng. Mã hiển thị cục bộ đã được ẩn — vui lòng làm mới trạng thái.',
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
    <PassengerScaffold title="Thẻ hành khách QR">
      <ScrollView
        contentContainerStyle={ui.content}
        refreshControl={
          <RefreshControl
            refreshing={detail.isFetching}
            onRefresh={() => {
              void handleReconcile();
            }}
          />
        }>
        {!bookingId ? (
          <View style={styles.section}>
            <EmptyState
              title="Chưa chọn chuyến đi"
              description="Hãy chọn một chuyến đi để quản lý và hiển thị thẻ QR hành khách."
            />
            <PassengerButton label="Chọn chuyến đi" onPress={() => router.push('/select-voyage')} />
          </View>
        ) : detail.isLoading && !detail.data ? (
          <View style={styles.loading} accessibilityRole="progressbar">
            <ActivityIndicator color={brand.navy} />
            <Text style={ui.caption}>Đang tải thông tin thẻ hành khách…</Text>
          </View>
        ) : detail.error ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Chưa tải được trạng thái thẻ QR</Text>
            <Text style={ui.body} accessibilityRole="alert">
              {detail.error instanceof ApiError
                ? detail.error.message
                : 'Không thể kết nối máy chủ để xác minh thẻ hành khách. Không thể cấp hoặc thu hồi QR khi ngoại tuyến.'}
            </Text>
            <PassengerButton label="Thử lại" variant="secondary" onPress={() => { void handleReconcile(); }} />
          </View>
        ) : !activeTarget ? (
          <EmptyState
            title="Không tìm thấy hồ sơ hành khách"
            description="Tài khoản này chưa được liên kết với hành khách cụ thể trên chuyến đi hiện tại."
          />
        ) : (
          <View style={styles.section}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{detail.data?.cruiseTitle}</Text>
              <Text style={ui.caption}>
                Mã đặt chỗ: {detail.data?.bookingCode}
                {detail.data?.shipSummary?.name ? ` · ${detail.data.shipSummary.name}` : ''}
              </Text>
            </View>

            {targets.length > 1 && (
              <View style={styles.section}>
                <SectionHeading title="Chọn hành khách" />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                  {targets.map(target => {
                    const selected = target.bookingPassengerId === activeTarget.bookingPassengerId;
                    return (
                      <Pressable
                        key={target.bookingPassengerId}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          setSelectedPassengerId(target.bookingPassengerId);
                          setRevokeDialogTarget(null);
                          setActionNotice(null);
                        }}
                        style={[styles.chip, selected && styles.chipSelected]}>
                        <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                          {target.fullName}
                          {target.isSelf ? ' (Bạn)' : ''}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            <View style={styles.card}>
              <Text style={styles.cardTitle}>{activeTarget.fullName}</Text>
              <Text style={ui.caption}>
                Cabin: {activeTarget.cabinCode ?? 'Chưa phân cabin'}
                {activeTarget.checkinStatus ? ` · Check-in: ${activeTarget.checkinStatus}` : ''}
              </Text>

              {displayState === 'ACTIVE_WITH_TOKEN' && storedEntry ? (
                <View style={styles.qrFrame} accessibilityLabel="Mã QR hành khách đang hoạt động">
                  <View style={styles.qrQuietZone}>
                    <QRCode value={storedEntry.qrToken} size={220} color="#000000" backgroundColor="#FFFFFF" />
                  </View>
                  <Text style={styles.statusOk}>Thẻ QR đang hoạt động</Text>
                  <Text style={ui.caption}>
                    Hết hạn: {formatVietnamDateTime(storedEntry.expiresAt)}
                    {countdownText ? ` · ${countdownText}` : ''}
                  </Text>
                  <Text style={ui.caption}>Xuất trình mã này tại quầy dịch vụ hoặc điểm điểm danh trên tàu.</Text>
                </View>
              ) : displayState === 'UNCERTAIN' ? (
                <View style={styles.noticeBox}>
                  <Text style={styles.cardTitle}>
                    {uncertainMutation
                      ? 'Cần đối chiếu trạng thái thẻ QR'
                      : 'Chưa xác minh được trạng thái thẻ QR'}
                  </Text>
                  <Text style={ui.body}>
                    {uncertainMutation
                      ? 'Thao tác trước đó chưa nhận được xác nhận từ máy chủ. Hãy làm mới trạng thái trước khi cấp lại hoặc thu hồi.'
                      : !activeTarget.isSelf
                        ? 'Hệ thống hiện chưa cung cấp trạng thái thẻ QR riêng cho hành khách đi cùng. Bạn có thể cấp mã mới trực tiếp hoặc thu hồi nếu cần.'
                        : 'Trạng thái thẻ QR từ máy chủ chưa rõ ràng. Vui lòng làm mới trạng thái.'}
                  </Text>
                </View>
              ) : displayState === 'ACTIVE_NO_RAW_TOKEN' ? (
                <View style={styles.noticeBox}>
                  <Text style={styles.cardTitle}>Thẻ QR đang hoạt động trên máy chủ</Text>
                  <Text style={ui.body}>
                    Vì lý do bảo mật, mã QR gốc chỉ được trả về tại thời điểm cấp và không được lưu trữ lâu dài trên thiết bị.
                    Bạn có thể cấp lại mã QR mới để hiển thị ngay trên màn hình này (mã cũ sẽ tự động bị thay thế).
                  </Text>
                  {effectiveExpiresAt && (
                    <Text style={ui.caption}>
                      Hạn hiệu lực hiện tại: {formatVietnamDateTime(effectiveExpiresAt)}
                      {countdownText ? ` · ${countdownText}` : ''}
                    </Text>
                  )}
                </View>
              ) : displayState === 'EXPIRED' ? (
                <View style={styles.noticeBox}>
                  <Text style={styles.cardTitle}>Thẻ QR đã hết hạn</Text>
                  <Text style={ui.body}>Mã QR trước đó đã quá thời hạn sử dụng. Hãy cấp mã mới nếu chuyến đi vẫn còn điều kiện.</Text>
                </View>
              ) : displayState === 'REVOKED' ? (
                <View style={styles.noticeBox}>
                  <Text style={styles.cardTitle}>Thẻ QR đã bị thu hồi</Text>
                  <Text style={ui.body}>Mã QR trước đó không còn hiệu lực. Bạn có thể cấp mã mới khi cần sử dụng.</Text>
                </View>
              ) : displayState === 'NO_CREDENTIAL' ? (
                <View style={styles.noticeBox}>
                  <Text style={styles.cardTitle}>Chưa có thẻ QR</Text>
                  <Text style={ui.body}>
                    Chuyến đi đủ điều kiện cấp thẻ QR hành khách. Nhấn nút bên dưới để cấp mã QR trực tiếp từ máy chủ.
                  </Text>
                </View>
              ) : (
                <View style={styles.noticeBox}>
                  <Text style={styles.cardTitle}>Chưa đủ điều kiện cấp thẻ QR</Text>
                  <Text style={ui.body}>
                    Thẻ QR hành khách chỉ khả dụng khi chuyến đi đã được phê duyệt hoặc đang diễn ra và hành khách đủ điều kiện.
                  </Text>
                </View>
              )}

              {actionNotice && (
                <Text
                  accessibilityRole="alert"
                  style={actionNotice.tone === 'error' ? styles.errorText : styles.infoText}>
                  {actionNotice.text}
                </Text>
              )}

              <View style={styles.actions}>
                {canIssue && (
                  <PassengerButton
                    label={
                      pendingAction === 'issue'
                        ? 'Đang cấp mã QR…'
                        : displayState === 'ACTIVE_WITH_TOKEN' || displayState === 'ACTIVE_NO_RAW_TOKEN'
                          ? 'Cấp lại mã QR mới'
                          : 'Cấp mã QR hành khách'
                    }
                    loading={pendingAction === 'issue'}
                    disabled={pendingAction !== null || Boolean(uncertainMutation)}
                    onPress={() => {
                      void handleIssueQr();
                    }}
                  />
                )}

                {canRevoke && currentQrScope && (
                  <PassengerButton
                    label={pendingAction === 'revoke' ? 'Đang thu hồi…' : 'Thu hồi mã QR'}
                    variant="secondary"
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
          </View>
        )}
      </ScrollView>

      <PassengerSheet
        visible={revokeDialogTarget !== null}
        title="Xác nhận thu hồi mã QR"
        onClose={() => setRevokeDialogTarget(null)}>
        {revokeDialogTarget && (
          <>
            <Text style={ui.body}>
              Thu hồi sẽ vô hiệu hóa ngay mã QR hiện tại của {revokeDialogTarget.fullName}. Bạn sẽ cần cấp mã mới nếu muốn sử dụng lại.
            </Text>
            <View style={styles.sheetActions}>
              <PassengerButton
                label="Xác nhận thu hồi"
                onPress={() => {
                  void handleRevokeQr(revokeDialogTarget);
                }}
              />
              <PassengerButton
                label="Hủy"
                variant="secondary"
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
  section: { gap: spacing.md },
  loading: { paddingVertical: spacing.xl, alignItems: 'center', gap: spacing.sm },
  card: {
    backgroundColor: lightTheme.surface,
    borderRadius: controls.cardRadius,
    borderWidth: 1,
    borderColor: lightTheme.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  cardTitle: { ...typeScale.title, color: lightTheme.text },
  chipRow: { gap: spacing.xs },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: lightTheme.border,
    backgroundColor: lightTheme.surface,
  },
  chipSelected: {
    backgroundColor: brand.navy,
    borderColor: brand.navy,
  },
  chipText: { ...typeScale.caption, color: lightTheme.text },
  chipTextSelected: { color: '#FFFFFF', fontWeight: '600' },
  qrFrame: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
  },
  qrQuietZone: {
    backgroundColor: '#FFFFFF',
    padding: spacing.lg,
    borderRadius: controls.cardRadius,
    borderWidth: 1,
    borderColor: lightTheme.border,
  },
  statusOk: { ...typeScale.body, fontWeight: '600', color: '#0F6B4A' },
  noticeBox: {
    backgroundColor: lightTheme.surfaceHover,
    borderRadius: controls.radius,
    padding: spacing.md,
    gap: spacing.xs,
  },
  actions: { gap: spacing.sm, marginTop: spacing.xs },
  sheetActions: { gap: spacing.sm, marginTop: spacing.md },
  errorText: { ...typeScale.caption, color: '#B42318' },
  infoText: { ...typeScale.caption, color: '#0F6B4A' },
});
