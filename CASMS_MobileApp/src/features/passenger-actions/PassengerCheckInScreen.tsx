import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { ui } from '@/components/passenger/PassengerUI';
import { VerifiedSuccessBadge } from '@/components/passenger/VerifiedSuccessBadge';
import { brand, controls, lightTheme, spacing, statusColors } from '@/constants/ocevie';
import { checkInWindowState } from '@/features/home/voyage-home-model';
import { formatDeviceDateTime } from '@/features/itinerary/api-format';
import { useDeviceTimeZone } from '@/hooks/use-device-time-zone';
import { useNow } from '@/hooks/use-now';
import { usePassengerNavigation } from '@/hooks/use-passenger-navigation';
import { usePassengerRefresh } from '@/hooks/use-passenger-refresh';
import { ApiError, getApiUrl } from '@/lib/api';

import { useOnboardSelection } from './onboard-context';
import { ConfirmAction, ErrorNotice, Input, LivePage, Loading, SingleVoyageStatusView } from './PassengerActionUI';
import { passengerApi, usePassengerAction, usePassengerContext, usePassengerQuery } from './passenger-hooks';
import { emergencyContact } from './passenger-validation';

const labels = {
  NotStarted: 'Chưa bắt đầu',
  InProgress: 'Đang bổ sung hồ sơ',
  NeedsReview: 'Hồ sơ cần kiểm tra tại quầy',
  Completed: 'Đã hoàn tất hồ sơ',
  BoardingReady: 'Đủ điều kiện lên tàu',
};

function ChecklistRow({ label, statusText, verified }: { label: string; statusText: string; verified: boolean }) {
  return (
    <View style={styles.checkRow}>
      <MaterialIcon
        name={verified ? 'check_circle' : 'explore'}
        color={verified ? statusColors.success.foreground : lightTheme.placeholder}
        size={20}
      />
      <View style={styles.checkCopy}>
        <Text style={styles.checkLabel}>{label}</Text>
        <Text style={ui.caption}>{statusText}</Text>
      </View>
    </View>
  );
}

export function PassengerCheckInScreen() {
  const { bookingId } = useLocalSearchParams<{ bookingId?: string }>();
  const selection = useOnboardSelection(typeof bookingId === 'string' ? bookingId : '');
  const now = useNow(60000);
  const deviceTz = useDeviceTimeZone();
  const { context, voyage, booking, person } = selection;
  const contractAccepted = booking.data && !booking.error ? booking.data.contractStatus === 'Accepted' : undefined;
  const checkInWindow = checkInWindowState(booking.data?.departureDatetime, now);
  const unknownWindow = checkInWindow.state === 'unknown';
  const beforeWindow = checkInWindow.state === 'before-window';
  const afterDeparture = checkInWindow.state === 'closed';
  const opensAtIso = checkInWindow.state === 'before-window' ? new Date(checkInWindow.opensAtMs).toISOString() : undefined;

  const { refreshing: manualRefreshing, onRefresh } = usePassengerRefresh(async () => {
    const tasks: Promise<unknown>[] = [selection.source.refetch()];
    if (selection.bookingId) tasks.push(booking.refetch());
    await Promise.allSettled(tasks);
  });

  return (
    <LivePage title="Thủ tục lên tàu" permission="CHECKIN_READ" onRefresh={onRefresh} refreshing={manualRefreshing}>
      {selection.status !== 'ready' || selection.routeMismatch ? (
        <SingleVoyageStatusView
          status={selection.status}
          error={selection.source.error}
          paused={selection.source.fetchStatus === 'paused'}
          routeMismatch={selection.routeMismatch}
          onRetry={() => { void selection.source.refetch(); }}
        />
      ) : (
        <>
          <ErrorNotice error={booking.error} retry={() => { if (selection.bookingId) void booking.refetch(); }} />
          {booking.isLoading && <Loading text="Đang tải hồ sơ chuyến đi…" />}
          {voyage && person && (
            <View style={styles.summaryCard}>
              <Text style={styles.summaryEyebrow}>{voyage.cruiseName}</Text>
              <Text style={styles.summaryName}>{person.fullName}</Text>
              <Text style={styles.summaryMeta}>
                {booking.data?.shipName ?? 'Thông tin tàu đang cập nhật'}
                {person.cabinNumber ? ` · Phòng ${person.cabinNumber}` : ' · Đang chờ phân bổ cabin vật lý'}
              </Text>
              {!!booking.data?.departureDatetime && (
                <Text style={styles.summaryMeta}>
                  Khởi hành: {formatDeviceDateTime(booking.data.departureDatetime, deviceTz)}
                </Text>
              )}
            </View>
          )}
          {voyage && (
            <PassengerCheckIn
              key={`${context.auth.session?.signedInAt}:${selection.activationSeq}:${voyage.bookingPassengerId}`}
              passengerId={voyage.bookingPassengerId}
              bookingId={voyage.bookingId}
              departureDatetime={booking.data?.departureDatetime}
              contractAccepted={contractAccepted}
              hasAssignedCabin={Boolean(person?.cabinNumber)}
              unknownWindow={unknownWindow}
              beforeWindow={beforeWindow}
              opensAtIso={opensAtIso}
              afterDeparture={afterDeparture}
              refreshingVoyages={selection.source.isFetching || !!selection.source.error || booking.isFetching || !!booking.error || !person}
              closedVoyage={!selection.allowsActions}
            />
          )}
        </>
      )}
    </LivePage>
  );
}

function missingCheckin(error: unknown, passengerId: string) {
  return (
    error instanceof ApiError
    && error.status === 404
    && error.code === 'CHECKIN_RECORD_NOT_FOUND'
    && !!passengerId
  );
}

type CheckInRecord = Awaited<ReturnType<typeof passengerApi.checkin>>;
function hasEmergencyContact(record: CheckInRecord | undefined) {
  return !!record?.emergencyContactName?.trim() && !!record.emergencyContactPhone?.trim();
}
function canStartCheckin(record: CheckInRecord | undefined, missing: boolean) {
  if (!record) return missing;
  if (record.completedAt || record.boardingReadyAt) return false;
  return record.checkinStatus === 'NotStarted' || (record.checkinStatus === 'InProgress' && !hasEmergencyContact(record));
}

function PassengerCheckIn({
  passengerId,
  bookingId,
  departureDatetime,
  contractAccepted,
  hasAssignedCabin,
  unknownWindow,
  beforeWindow,
  opensAtIso,
  afterDeparture,
  refreshingVoyages,
  closedVoyage,
}: {
  passengerId: string;
  bookingId: string;
  departureDatetime?: string | null;
  contractAccepted?: boolean;
  hasAssignedCabin: boolean;
  unknownWindow: boolean;
  beforeWindow: boolean;
  opensAtIso?: string;
  afterDeparture: boolean;
  refreshingVoyages: boolean;
  closedVoyage: boolean;
}) {
  const nav = usePassengerNavigation();
  const deviceTz = useDeviceTimeZone();
  const context = usePassengerContext();
  const status = usePassengerQuery(['checkin', passengerId], signal => passengerApi.checkin(passengerId, signal), 'CHECKIN_READ');
  const action = usePassengerAction<{
    kind: 'already-boarding-ready' | 'contact-saved' | 'completed';
    record: CheckInRecord;
  }>();
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [confirm, setConfirm] = useState<'start' | 'complete'>();
  const [notice, setNotice] = useState<string>();
  const missing = missingCheckin(status.error, passengerId);
  const record = status.error ? undefined : status.data;
  const current = record?.checkinStatus;
  const contactSaved = hasEmergencyContact(record);
  const mayStart = canStartCheckin(record, missing);
  const mayComplete = (current === 'InProgress' || current === 'Completed') && contactSaved && contractAccepted === true && hasAssignedCabin;
  const contact = emergencyContact(name, phone);
  const valid = contact.valid;
  const ready = !closedVoyage && !unknownWindow && !beforeWindow && !afterDeparture && !refreshingVoyages && !status.isFetching && (!status.error || missing);

  async function submit() {
    if (
      !confirm ||
      lock.current ||
      !ready ||
      (confirm === 'start' ? !valid || !mayStart || !context.can('CHECKIN_CREATE') : !mayComplete || !context.can('CHECKIN_UPDATE'))
    ) {
      return;
    }
    lock.current = true;
    setNotice(undefined);
    try {
      const step = confirm;
      const outcome = await action.mutateAsync(async assertCurrent => {
        const liveWindow = checkInWindowState(departureDatetime, Date.now());
        if (liveWindow.state === 'unknown') {
          throw new Error('Chưa xác minh được thời điểm khởi hành để mở thủ tục trực tuyến.');
        }
        if (liveWindow.state === 'before-window') {
          throw new Error('Chưa đến giờ mở thủ tục trực tuyến (3 giờ trước giờ khởi hành).');
        }
        if (liveWindow.state === 'closed') {
          throw new Error('Đã qua thời gian làm thủ tục trực tuyến. Vui lòng liên hệ quầy dịch vụ hành khách.');
        }
        let absent = false;
        const latest = await passengerApi.checkin(passengerId).catch(error => {
          if (!missingCheckin(error, passengerId)) throw error;
          absent = true;
          return undefined;
        });
        assertCurrent();
        if (!mounted.current) throw new Error('Hồ sơ đã thay đổi. Vui lòng chọn lại trước khi tiếp tục.');
        const state = latest?.checkinStatus;
        if (step === 'start' && canStartCheckin(latest, absent)) {
          if (!__DEV__ && !getApiUrl().startsWith('https://')) {
            throw new Error('Chưa thể gửi liên hệ khẩn cấp qua kết nối này.');
          }
          try {
            const saved = await passengerApi.startCheckin(passengerId, contact.name, contact.phone);
            assertCurrent();
            if (saved.bookingPassengerId.toLowerCase() !== passengerId.toLowerCase()) {
              throw new Error('Hồ sơ check-in trả về không khớp hành khách.');
            }
            const contactMatches =
              saved.emergencyContactName?.trim() === contact.name
              && saved.emergencyContactPhone?.trim() === contact.phone;
            if (saved.checkinStatus === 'BoardingReady' && !contactMatches) {
              return { kind: 'already-boarding-ready' as const, record: saved };
            }
            if (!contactMatches) {
              const verified = await passengerApi.checkin(passengerId);
              assertCurrent();
              if (
                verified.bookingPassengerId.toLowerCase() === passengerId.toLowerCase()
                && verified.emergencyContactName?.trim() === contact.name
                && verified.emergencyContactPhone?.trim() === contact.phone
              ) {
                return { kind: 'contact-saved' as const, record: verified };
              }
              throw new Error('Chưa xác nhận được thông tin liên hệ khẩn cấp đã lưu. Vui lòng tải lại để kiểm tra.');
            }
            return { kind: 'contact-saved' as const, record: saved };
          } catch (error) {
            if (error instanceof ApiError && (error.status === 0 || error.status >= 500)) {
              const reconciled = await passengerApi.checkin(passengerId).catch(() => undefined);
              assertCurrent();
              if (
                reconciled
                && reconciled.bookingPassengerId.toLowerCase() === passengerId.toLowerCase()
                && reconciled.emergencyContactName?.trim() === contact.name
                && reconciled.emergencyContactPhone?.trim() === contact.phone
              ) {
                return { kind: 'contact-saved' as const, record: reconciled };
              }
              throw new Error('Chưa xác nhận được kết quả lưu liên hệ khẩn cấp. Hãy tải lại trạng thái hồ sơ trước khi thử lại.');
            }
            throw error;
          }
        }
        if (step === 'complete' && state === 'BoardingReady') {
          return { kind: 'already-boarding-ready' as const, record: latest! };
        }
        if (step === 'complete' && hasEmergencyContact(latest) && (state === 'InProgress' || state === 'Completed')) {
          try {
            const completed = await passengerApi.completeCheckin(passengerId);
            assertCurrent();
            if (completed.bookingPassengerId.toLowerCase() !== passengerId.toLowerCase() || completed.checkinStatus !== 'BoardingReady') {
              throw new Error('Chưa xác nhận được trạng thái đủ điều kiện lên tàu từ hệ thống.');
            }
            return { kind: 'completed' as const, record: completed };
          } catch (error) {
            if (error instanceof ApiError && (error.status === 0 || error.status >= 500)) {
              const reconciled = await passengerApi.checkin(passengerId).catch(() => undefined);
              assertCurrent();
              if (reconciled?.bookingPassengerId.toLowerCase() === passengerId.toLowerCase() && reconciled.checkinStatus === 'BoardingReady') {
                return { kind: 'completed' as const, record: reconciled };
              }
              throw new Error('Chưa xác nhận được kết quả hoàn tất thủ tục. Hãy tải lại trạng thái hồ sơ trước khi thử lại.');
            }
            throw error;
          }
        }
        throw new Error('Trạng thái hồ sơ vừa thay đổi. Kiểm tra lại trước khi tiếp tục.');
      });
      if (!mounted.current) return;
      if (outcome.result.kind === 'already-boarding-ready') {
        setNotice('Hồ sơ đã ở trạng thái đủ điều kiện lên tàu trước đó. Thông tin liên hệ khẩn cấp không bị ghi đè.');
      } else if (outcome.result.kind === 'contact-saved') {
        setNotice('Đã lưu thông tin liên hệ khẩn cấp.');
        setName('');
        setPhone('');
      } else {
        setNotice('Hệ thống đã xác nhận bạn đủ điều kiện lên tàu.');
      }
      setConfirm(undefined);
    } catch {
      /* Leave the form open to display the server error. */
    } finally {
      lock.current = false;
    }
  }

  const stageTitle = closedVoyage
    ? 'Chuyến đã kết thúc hoặc bị hủy'
    : current === 'BoardingReady'
      ? labels.BoardingReady
      : afterDeparture
        ? 'Đã qua thời gian làm thủ tục'
        : beforeWindow
          ? 'Chưa đến giờ mở thủ tục'
          : current
            ? labels[current]
            : 'Đang mở thủ tục lên tàu';

  return (
    <>
      {status.isLoading && <Loading text="Đang tải hồ sơ thủ tục lên tàu…" />}
      {status.fetchStatus === 'paused' && (
        <Text style={ui.body}>Đang chờ kết nối để cập nhật thủ tục. Kiểm tra mạng trước khi tiếp tục.</Text>
      )}
      {!missing && <ErrorNotice error={status.error} retry={() => { void status.refetch(); }} />}
      {notice && (
        <Text accessibilityLiveRegion="polite" style={styles.successBanner}>
          {notice}
        </Text>
      )}

      {(record || missing) && (
        <View style={ui.card}>
          <View style={styles.stageHeaderRow}>
            {current === 'BoardingReady' && (
              <VerifiedSuccessBadge
                size={26}
                animate={action.isSuccess && action.data?.result.kind === 'completed'}
              />
            )}
            <Text accessibilityRole="header" style={[ui.sectionTitle, { flexShrink: 1 }]}>{stageTitle}</Text>
          </View>
          {!!record?.boardingBlockReason && (
            <View style={styles.warnBox}>
              <Text style={styles.warnText}>{record.boardingBlockReason}</Text>
            </View>
          )}
          {current === 'BoardingReady' && (
            <Text style={ui.body}>
              Hồ sơ của bạn đã đủ điều kiện lên tàu. Việc lên tàu và nhận thẻ hành khách được nhân sự xác nhận tại quầy.
            </Text>
          )}
          {!!record?.boardingReadyAt && (
            <Text style={ui.caption}>
              Xác nhận lúc: {formatDeviceDateTime(record.boardingReadyAt, deviceTz)}
            </Text>
          )}
          {closedVoyage && (
            <Text style={ui.body}>Chuyến đã kết thúc hoặc bị hủy. Hồ sơ chỉ có thể xem lại.</Text>
          )}
          {!closedVoyage && beforeWindow && current !== 'BoardingReady' && (
            <View style={styles.infoBox}>
              <Text style={ui.body}>
                Thủ tục trực tuyến mở từ {opensAtIso ? formatDeviceDateTime(opensAtIso, deviceTz) : '3 giờ trước giờ khởi hành'} (giờ theo thiết bị).
              </Text>
            </View>
          )}
          {!closedVoyage && afterDeparture && current !== 'BoardingReady' && (
            <Text style={ui.body}>
              Đã qua thời điểm khởi hành. Vui lòng liên hệ quầy dịch vụ hành khách để được hỗ trợ thủ tục lên tàu.
            </Text>
          )}
          {current === 'NeedsReview' && (
            <Text style={ui.body}>Vui lòng gặp quầy dịch vụ hành khách để kiểm tra hồ sơ.</Text>
          )}

          {!closedVoyage && current !== 'BoardingReady' && (
            <View style={styles.checklist}>
              <ChecklistRow
                label="Hợp đồng đặt chuyến"
                statusText={
                  contractAccepted === true
                    ? 'Đã được chấp thuận'
                    : contractAccepted === false
                      ? 'Cần chấp thuận hợp đồng trước khi hoàn tất'
                      : 'Chưa xác minh được trạng thái hợp đồng'
                }
                verified={contractAccepted === true}
              />
              <ChecklistRow
                label="Phân bổ cabin vật lý"
                statusText={hasAssignedCabin ? 'Đã có số phòng' : 'Cần được phân bổ cabin trước khi hoàn tất'}
                verified={hasAssignedCabin}
              />
              <ChecklistRow
                label="Liên hệ khẩn cấp"
                statusText={contactSaved ? 'Đã khai báo' : 'Cần khai báo họ tên và số điện thoại'}
                verified={contactSaved}
              />
            </View>
          )}

          {!closedVoyage && current === 'BoardingReady' && (
            <PassengerButton
              label="Mở thẻ hành khách"
              variant="secondary"
              onPress={() => { nav.openDetail({ pathname: '/passenger-qr', params: { bookingId } }); }}
            />
          )}
          {mayStart && context.can('CHECKIN_CREATE') && (
            <PassengerButton
              label="Khai báo liên hệ khẩn cấp"
              disabled={!ready}
              onPress={() => { action.reset(); setConfirm('start'); }}
            />
          )}
          {mayComplete && context.can('CHECKIN_UPDATE') && (
            <PassengerButton
              label="Hoàn tất thủ tục lên tàu"
              disabled={!ready}
              onPress={() => { action.reset(); setConfirm('complete'); }}
            />
          )}
        </View>
      )}

      <ConfirmAction
        visible={!!confirm}
        title={confirm === 'start' ? 'Lưu liên hệ khẩn cấp' : 'Xác nhận hoàn tất thủ tục'}
        description={
          confirm === 'start'
            ? missing
              ? 'Hồ sơ mới bật theo dõi và chia sẻ vị trí theo thiết lập mặc định của hệ thống. Nếu bạn muốn trao đổi về thiết lập này, hãy làm thủ tục tại quầy.'
              : 'Cung cấp người có thể liên hệ khi cần trợ giúp khẩn cấp.'
            : 'Hệ thống sẽ kiểm tra lại đặt chỗ, hợp đồng và liên hệ khẩn cấp trước khi xác nhận.'
        }
        dirty={confirm === 'start' && !!(name || phone)}
        pending={action.isPending}
        error={action.error}
        disabled={!ready || (confirm === 'start' ? !valid || !mayStart : !mayComplete)}
        onClose={() => { if (!lock.current) setConfirm(undefined); }}
        onConfirm={() => { void submit(); }}>
        {confirm === 'start' && (
          <>
            <Input
              label="Họ tên người liên hệ"
              value={name}
              onChange={setName}
              disabled={action.isPending}
              helper="Bắt buộc · Tối đa 255 ký tự."
              error={name ? contact.nameError : undefined}
            />
            <Input
              label="Số điện thoại người liên hệ"
              value={phone}
              onChange={setPhone}
              disabled={action.isPending}
              phone
              helper="Số Việt Nam bắt đầu bằng 0 hoặc số quốc tế có mã quốc gia."
              error={phone ? contact.phoneError : undefined}
            />
          </>
        )}
      </ConfirmAction>
    </>
  );
}

const styles = StyleSheet.create({
  stageHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  summaryCard: {
    backgroundColor: brand.navy,
    borderRadius: controls.cardRadius,
    padding: spacing.lg,
    gap: 4,
  },
  summaryEyebrow: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: brand.tealLight },
  summaryName: { fontSize: 19, lineHeight: 25, fontWeight: '700', color: brand.pearl },
  summaryMeta: { fontSize: 13, lineHeight: 19, color: '#C9D8E2' },
  checklist: {
    gap: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: lightTheme.divider,
  },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  checkCopy: { flex: 1, gap: 2 },
  checkLabel: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: brand.navy },
  infoBox: {
    backgroundColor: lightTheme.surfaceHover,
    borderRadius: 12,
    padding: spacing.md,
  },
  warnBox: {
    backgroundColor: statusColors.warning.background,
    borderRadius: 12,
    padding: spacing.md,
  },
  warnText: { fontSize: 13, lineHeight: 19, color: statusColors.warning.foreground },
  successBanner: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    color: statusColors.success.foreground,
    backgroundColor: statusColors.success.background,
    padding: spacing.md,
    borderRadius: 12,
    overflow: 'hidden',
  },
});
