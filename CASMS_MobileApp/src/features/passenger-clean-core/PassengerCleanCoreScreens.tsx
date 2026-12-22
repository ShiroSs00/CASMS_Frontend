import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { OutlinedField } from '@/components/passenger/OutlinedField';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import {
  ActionRow,
  EmptyState,
  SectionHeading,
  ui,
} from '@/components/passenger/PassengerUI';
import { brand, controls, lightTheme, spacing, typeScale } from '@/constants/ocevie';
import { authActions, useAuth } from '@/features/auth/session-store';
import { ApiError, getApiUrl } from '@/lib/api';

import {
  bookingStatusLabel,
  formatVnd,
  paymentStatusLabel,
  timingStatusLabel,
  tripStatusLabel,
} from './passenger-clean-core-api';
import {
  useActiveBookingId,
  useBookingDetailQuery,
  useChangePassengerPasswordMutation,
  useMyBookingsQuery,
  usePassengerHomeQuery,
  usePassengerProfileQuery,
  usePassengerScope,
  usePassengerTripsQuery,
  useTripDetailQuery,
  useUpdatePassengerProfileMutation,
} from './passenger-clean-core-hooks';
import { formatVietnamDateTime, resolveNextStop } from './passenger-services-model';
import { OfflineCacheBanner } from './OfflineCacheBanner';
import { setScopedBookingId } from './passenger-trip-store';

function ErrorBlock({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const message = error instanceof ApiError
    ? error.message
    : 'Không thể tải dữ liệu chuyến đi lúc này. Vui lòng thử lại.';
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle} accessibilityRole="header">Chưa tải được dữ liệu</Text>
      <Text style={ui.body} accessibilityRole="alert">{message}</Text>
      <PassengerButton label="Thử lại" variant="secondary" onPress={onRetry} />
    </View>
  );
}

function LoadingBlock({ label = 'Đang tải dữ liệu…' }: { label?: string }) {
  return (
    <View style={styles.loading} accessibilityRole="progressbar" accessibilityLabel={label}>
      <ActivityIndicator color={brand.navy} />
      <Text style={ui.caption}>{label}</Text>
    </View>
  );
}

/**
 * CLEAN-05 (G06): Explicit offline cache banner — NEVER disguises cached snapshots as fresh live server data.
 */
function isSameLiveScope(expected: { apiUrl: string; owner: string; signedInAt: number } | null): boolean {
  if (!expected) return false;
  const state = useAuth.getState();
  return (
    state.status === 'authenticated'
    && Boolean(state.session)
    && state.session!.user.id === expected.owner
    && state.session!.signedInAt === expected.signedInAt
    && getApiUrl() === expected.apiUrl
  );
}

export function CleanCoreHomeScreen() {
  const router = useRouter();
  const home = usePassengerHomeQuery();
  const trips = usePassengerTripsQuery();
  const bookingId = useActiveBookingId();
  const detail = useTripDetailQuery(bookingId);

  const refreshing = home.isFetching || trips.isFetching || detail.isFetching;
  function onRefresh() {
    void home.refetch();
    void trips.refetch();
    if (bookingId) void detail.refetch();
  }

  const trip = detail.data;
  // FIX-R02: only use home.currentTrip fallback when its bookingId strictly matches active bookingId.
  const matchedHomeCard = bookingId && home.data?.currentTrip?.bookingId.toLowerCase() === bookingId.toLowerCase()
    ? home.data.currentTrip
    : null;
  const nextStopInfo = resolveNextStop(trip?.itinerary ?? []);
  const isBooker = trip?.isBooker ?? matchedHomeCard?.isBooker ?? false;

  const isOfflineCached = home.fromOfflineCache || trips.fromOfflineCache || detail.fromOfflineCache;
  const latestCachedAtMs = detail.cachedAtMs ?? home.cachedAtMs ?? trips.cachedAtMs ?? null;
  const activeStaleNotice = detail.staleNotice ?? home.staleNotice ?? trips.staleNotice ?? null;

  return (
    <PassengerScaffold title="Trang chủ">
      <ScrollView
        contentContainerStyle={ui.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        {isOfflineCached && (
          <OfflineCacheBanner cachedAtMs={latestCachedAtMs} staleNotice={activeStaleNotice} />
        )}
        {(home.isLoading && !home.data) || (trips.isLoading && !trips.data) ? (
          <LoadingBlock label="Đang tải thông tin chuyến đi…" />
        ) : home.error ? (
          <ErrorBlock error={home.error} onRetry={onRefresh} />
        ) : !bookingId ? (
          <View style={styles.section}>
            <EmptyState
              title="Chưa chọn chuyến đi"
              description={
                home.data?.currentTripConflict
                  ? 'Bạn có nhiều chuyến đi đang diễn ra cùng lúc. Hãy chọn một chuyến để tiếp tục.'
                  : (trips.data?.length ?? 0) > 1
                    ? 'Bạn có nhiều chuyến đi. Hãy chọn chuyến để xem lịch trình và thông tin cabin.'
                    : 'Hiện chưa có chuyến đi đang hoạt động gắn với tài khoản này.'
              }
            />
            {(trips.data?.length ?? 0) > 0 && (
              <PassengerButton label="Chọn chuyến đi" onPress={() => router.push('/select-voyage')} />
            )}
            <ActionRow title="Xem danh sách đặt chỗ" icon="assignment_ind" onPress={() => router.push('/passenger-bookings')} />
            <ActionRow title="Tài khoản & hồ sơ" icon="person" onPress={() => router.push('/account')} />
          </View>
        ) : detail.isLoading && !trip && !matchedHomeCard ? (
          <LoadingBlock label="Đang tải chi tiết chuyến đi…" />
        ) : (
          <View style={styles.section}>
            <View style={styles.heroCard}>
              <Text style={styles.heroBadge}>{tripStatusLabel(trip?.cruiseStatus ?? matchedHomeCard?.cruiseStatus)}</Text>
              <Text style={styles.heroTitle} accessibilityRole="header">
                {trip?.cruiseTitle ?? matchedHomeCard?.cruiseTitle ?? 'Chuyến đi OceVie'}
              </Text>
              <Text style={styles.heroMeta}>
                {trip?.shipSummary?.name ?? matchedHomeCard?.shipName ?? 'Đang cập nhật tên tàu'}
              </Text>
              <Text style={styles.heroMeta}>
                Khởi hành: {formatVietnamDateTime(trip?.departureAt ?? matchedHomeCard?.departureAt)}
              </Text>
              <Text style={styles.heroMeta}>
                Kết thúc: {formatVietnamDateTime(trip?.returnAt ?? matchedHomeCard?.returnAt)}
              </Text>
            </View>

            {detail.error && <ErrorBlock error={detail.error} onRetry={() => { void detail.refetch(); }} />}

            {trip && (
              <View style={styles.card}>
                <SectionHeading title="Cabin & check-in" />
                <Text style={ui.body}>
                  Cabin: {trip.myCabinCode ?? 'Chưa phân cabin'}
                  {trip.myCabinTypeName ? ` · ${trip.myCabinTypeName}` : ''}
                  {trip.myDeckCode ? ` · Tầng ${trip.myDeckCode}` : ''}
                </Text>
                <Text style={ui.caption}>Trạng thái check-in: {trip.myCheckinStatus ?? 'Chưa cập nhật'}</Text>
                <Text style={ui.caption}>Hành khách liên quan: {trip.travelCompanions.length}</Text>
                {nextStopInfo.stop && (
                  <Text style={ui.caption}>
                    {nextStopInfo.kind === 'current-port' ? 'Đang tại cảng: ' : 'Điểm dừng tiếp theo: '}
                    {nextStopInfo.stop.portName} ({timingStatusLabel(nextStopInfo.stop.timingStatus)})
                  </Text>
                )}
              </View>
            )}

            <View style={ui.actionList}>
              <ActionRow title="Thẻ hành khách QR" icon="qr_code_2" onPress={() => router.push('/passenger-qr')} />
              <ActionRow title="Bản đồ tàu 3D" icon="explore" onPress={() => router.push('/ship-explorer')} />
              <ActionRow title="Xem lịch trình" icon="sailing" onPress={() => router.push('/itinerary')} />
              <ActionRow title="Dịch vụ & quyền lợi" icon="room_service" onPress={() => router.push('/services')} />
              {isBooker && (
                <ActionRow
                  title="Chi tiết đặt chỗ & cabin"
                  icon="assignment_ind"
                  onPress={() => router.push({ pathname: '/passenger-bookings/[bookingId]', params: { bookingId } })}
                />
              )}
              <ActionRow title="Đổi chuyến đi" icon="directions_boat" onPress={() => router.push('/select-voyage')} />
              <ActionRow title="Tài khoản & hồ sơ" icon="person" onPress={() => router.push('/account')} />
            </View>
          </View>
        )}
      </ScrollView>
    </PassengerScaffold>
  );
}

export function CleanCoreTripPickerScreen() {
  const router = useRouter();
  const { scope } = usePassengerScope();
  const trips = usePassengerTripsQuery();
  const activeBookingId = useActiveBookingId();

  return (
    <PassengerScaffold title="Chọn chuyến đi">
      <ScrollView
        contentContainerStyle={ui.content}
        refreshControl={<RefreshControl refreshing={trips.isFetching} onRefresh={() => { void trips.refetch(); }} />}>
        {trips.isLoading && !trips.data ? (
          <LoadingBlock label="Đang tải danh sách chuyến đi…" />
        ) : trips.error ? (
          <ErrorBlock error={trips.error} onRetry={() => { void trips.refetch(); }} />
        ) : (trips.data?.length ?? 0) === 0 ? (
          <EmptyState
            title="Chưa có chuyến đi"
            description="Chuyến đi sẽ xuất hiện sau khi đặt chỗ được xác nhận và liên kết với tài khoản."
          />
        ) : (
          <View style={styles.section}>
            <OfflineCacheBanner
              visible={trips.fromOfflineCache}
              cachedAtMs={trips.cachedAtMs}
              staleNotice={trips.staleNotice}
            />
            {trips.data?.map(trip => {
              const selected = activeBookingId?.toLowerCase() === trip.bookingId.toLowerCase();
              return (
                <View key={trip.bookingId} style={[styles.card, selected && styles.selectedCard]}>
                  <Text style={styles.cardTitle}>{trip.cruiseTitle}</Text>
                  <Text style={ui.caption}>Mã đặt chỗ: {trip.bookingCode}</Text>
                  <Text style={ui.caption}>Tàu: {trip.shipName || 'Chưa cập nhật'}</Text>
                  <Text style={ui.caption}>Trạng thái: {tripStatusLabel(trip.cruiseStatus)}</Text>
                  <Text style={ui.caption}>
                    {formatVietnamDateTime(trip.departureAt)} → {formatVietnamDateTime(trip.returnAt)}
                  </Text>
                  <PassengerButton
                    label={selected ? 'Đang chọn chuyến này' : 'Chọn chuyến này'}
                    variant={selected ? 'secondary' : 'filled'}
                    onPress={() => {
                      if (scope && isSameLiveScope(scope)) {
                        setScopedBookingId(scope, trip.bookingId);
                        router.replace('/home');
                      }
                    }}
                  />
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </PassengerScaffold>
  );
}

export function CleanCoreItineraryScreen() {
  const bookingId = useActiveBookingId();
  const detail = useTripDetailQuery(bookingId);
  const stops = detail.data?.itinerary ?? [];

  return (
    <PassengerScaffold title="Lịch trình">
      <ScrollView
        contentContainerStyle={ui.content}
        refreshControl={<RefreshControl refreshing={detail.isFetching} onRefresh={() => { if (bookingId) void detail.refetch(); }} />}>
        {!bookingId ? (
          <EmptyState
            title="Chưa chọn chuyến đi"
            description="Hãy chọn một chuyến đi ở Trang chủ để xem lịch trình cảng dừng."
          />
        ) : detail.isLoading && !detail.data ? (
          <LoadingBlock label="Đang tải lịch trình…" />
        ) : detail.error ? (
          <ErrorBlock error={detail.error} onRetry={() => { void detail.refetch(); }} />
        ) : stops.length === 0 ? (
          <EmptyState
            title="Lịch trình đang cập nhật"
            description="Các điểm dừng của chuyến đi sẽ hiển thị khi được công bố."
          />
        ) : (
          <View style={styles.section}>
            <OfflineCacheBanner
              visible={detail.fromOfflineCache}
              cachedAtMs={detail.cachedAtMs}
              staleNotice={detail.staleNotice}
            />
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{detail.data?.cruiseTitle}</Text>
              <Text style={ui.caption}>
                Trạng thái: {tripStatusLabel(detail.data?.cruiseStatus)}
                {detail.data?.durationDays ? ` · ${detail.data.durationDays} ngày` : ''}
              </Text>
            </View>
            {stops.map(stop => (
              <View key={`${stop.seq}-${stop.portCode}`} style={styles.card}>
                <Text style={styles.cardTitle}>
                  {stop.seq}. {stop.portName}
                </Text>
                <Text style={ui.caption}>
                  Trạng thái: {timingStatusLabel(stop.timingStatus)}
                  {typeof stop.delayMinutes === 'number' && stop.delayMinutes > 0
                    ? ` (trễ ${stop.delayMinutes} phút)`
                    : ''}
                </Text>
                <Text style={ui.body}>Dự kiến đến: {formatVietnamDateTime(stop.plannedArrivalAt)}</Text>
                <Text style={ui.body}>Dự kiến rời: {formatVietnamDateTime(stop.plannedDepartureAt)}</Text>
                {stop.estimatedArrivalAt && (
                  <Text style={ui.caption}>Ước tính đến: {formatVietnamDateTime(stop.estimatedArrivalAt)}</Text>
                )}
                {stop.estimatedDepartureAt && (
                  <Text style={ui.caption}>Ước tính rời: {formatVietnamDateTime(stop.estimatedDepartureAt)}</Text>
                )}
                {stop.actualArrivedAt && (
                  <Text style={ui.caption}>Thực tế đến: {formatVietnamDateTime(stop.actualArrivedAt)}</Text>
                )}
                {stop.actualDepartedAt && (
                  <Text style={ui.caption}>Thực tế rời: {formatVietnamDateTime(stop.actualDepartedAt)}</Text>
                )}
                {stop.publicSafeMessage && (
                  <Text style={ui.caption}>{stop.publicSafeMessage}</Text>
                )}
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </PassengerScaffold>
  );
}

export function CleanCoreBookingsListScreen() {
  const router = useRouter();
  const bookings = useMyBookingsQuery();

  return (
    <PassengerScaffold title="Đặt chỗ của tôi">
      <ScrollView
        contentContainerStyle={ui.content}
        refreshControl={<RefreshControl refreshing={bookings.isFetching} onRefresh={() => { void bookings.refetch(); }} />}>
        {bookings.isLoading && !bookings.data ? (
          <LoadingBlock label="Đang tải danh sách đặt chỗ…" />
        ) : bookings.error ? (
          <ErrorBlock error={bookings.error} onRetry={() => { void bookings.refetch(); }} />
        ) : (bookings.data?.length ?? 0) === 0 ? (
          <EmptyState
            title="Chưa có đặt chỗ"
            description="Ứng dụng di động chỉ hiển thị đặt chỗ đã tồn tại trên hệ thống OceVie."
          />
        ) : (
          <View style={styles.section}>
            {bookings.data?.map(booking => (
              <View key={booking.id} style={styles.card}>
                <Text style={styles.cardTitle}>{booking.cruiseTitle ?? booking.bookingCode}</Text>
                <Text style={ui.caption}>Mã đặt chỗ: {booking.bookingCode}</Text>
                <Text style={ui.caption}>Trạng thái: {bookingStatusLabel(booking.bookingStatus)}</Text>
                <Text style={ui.caption}>Thanh toán: {paymentStatusLabel(booking.paymentStatus)}</Text>
                <Text style={ui.body}>Tổng tiền: {formatVnd(booking.totalAmountVnd)}</Text>
                <PassengerButton
                  label="Xem chi tiết"
                  variant="secondary"
                  onPress={() => router.push({ pathname: '/passenger-bookings/[bookingId]', params: { bookingId: booking.id } })}
                />
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </PassengerScaffold>
  );
}

export function CleanCoreBookingDetailScreen({ bookingId }: { bookingId: string | undefined }) {
  const booking = useBookingDetailQuery(bookingId);

  return (
    <PassengerScaffold title="Chi tiết đặt chỗ">
      <ScrollView
        contentContainerStyle={ui.content}
        refreshControl={<RefreshControl refreshing={booking.isFetching} onRefresh={() => { if (bookingId) void booking.refetch(); }} />}>
        {!bookingId ? (
          <EmptyState title="Thiếu mã đặt chỗ" description="Không tìm thấy mã đặt chỗ hợp lệ." />
        ) : booking.isLoading && !booking.data ? (
          <LoadingBlock label="Đang tải chi tiết đặt chỗ…" />
        ) : booking.error ? (
          <ErrorBlock error={booking.error} onRetry={() => { void booking.refetch(); }} />
        ) : booking.data ? (
          <View style={styles.section}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{booking.data.cruiseTitle ?? booking.data.bookingCode}</Text>
              <Text style={ui.caption}>Mã đặt chỗ: {booking.data.bookingCode}</Text>
              <Text style={ui.caption}>Trạng thái đặt chỗ: {bookingStatusLabel(booking.data.bookingStatus)}</Text>
              <Text style={ui.caption}>Thanh toán: {paymentStatusLabel(booking.data.paymentStatus)}</Text>
              <Text style={ui.caption}>Gói dịch vụ: {booking.data.packageName ?? 'Chưa cập nhật'}</Text>
              <Text style={ui.body}>Tổng cộng: {formatVnd(booking.data.totalAmountVnd)}</Text>
              <Text style={ui.caption}>Đã thanh toán: {formatVnd(booking.data.paidAmountVnd)}</Text>
            </View>

            <View style={styles.card}>
              <SectionHeading title="Phòng / Cabin" />
              {booking.data.rooms.length === 0 ? (
                <Text style={ui.caption}>Chưa có thông tin phòng.</Text>
              ) : (
                booking.data.rooms.map(room => (
                  <Text key={room.id} style={ui.body}>
                    {room.cabinCode ?? 'Chưa gán số'} · {room.cabinTypeName ?? '—'} · {formatVnd(room.roomPriceSnapshotVnd)}
                  </Text>
                ))
              )}
            </View>

            <View style={styles.card}>
              <SectionHeading title="Hành khách" />
              {booking.data.passengers.length === 0 ? (
                <Text style={ui.caption}>Chưa có danh sách hành khách.</Text>
              ) : (
                booking.data.passengers.map(p => (
                  <Text key={p.id} style={ui.body}>
                    {p.fullName} · Check-in: {p.checkinStatus}
                  </Text>
                ))
              )}
            </View>
          </View>
        ) : null}
      </ScrollView>
    </PassengerScaffold>
  );
}

export function CleanCoreAccountScreen() {
  const router = useRouter();
  const { scope } = usePassengerScope();
  const session = useAuth(state => state.session);
  const profile = usePassengerProfileQuery();
  const updateProfile = useUpdatePassengerProfileMutation();
  const changePassword = useChangePassengerPasswordMutation();

  const [fullNameDraft, setFullNameDraft] = useState('');
  const [emailDraft, setEmailDraft] = useState('');
  const [profileNotice, setProfileNotice] = useState<string>();
  const [editingProfile, setEditingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordNotice, setPasswordNotice] = useState<string>();
  const [loggingOut, setLoggingOut] = useState(false);

  const profileLockRef = useRef(false);
  const passwordLockRef = useRef(false);

  function startEdit() {
    setFullNameDraft(profile.data?.fullName ?? '');
    setEmailDraft(profile.data?.personalEmail ?? '');
    setProfileNotice(undefined);
    setEditingProfile(true);
  }

  async function saveProfile() {
    if (profileLockRef.current || !profile.data || !scope) return;
    const trimmedName = fullNameDraft.trim();
    const trimmedEmail = emailDraft.trim();
    if (trimmedName.length > 200) {
      setProfileNotice('Họ và tên tối đa 200 ký tự.');
      return;
    }
    if (trimmedEmail.length > 254) {
      setProfileNotice('Email tối đa 254 ký tự.');
      return;
    }
    const originatingScope = scope;
    if (!isSameLiveScope(originatingScope)) return;

    profileLockRef.current = true;
    setProfileNotice(undefined);
    try {
      await updateProfile.mutateAsync({
        revision: profile.data.revision,
        fullName: trimmedName || null,
        dateOfBirth: profile.data.dateOfBirth,
        nationality: profile.data.nationality,
        personalEmail: trimmedEmail || null,
      });
      if (!isSameLiveScope(originatingScope)) return;
      setEditingProfile(false);
      setProfileNotice('Đã cập nhật thông tin hồ sơ.');
    } catch (error) {
      if (!isSameLiveScope(originatingScope)) return;
      if (error instanceof ApiError && error.status === 409) {
        void profile.refetch();
        setProfileNotice('Hồ sơ đã được thay đổi ở nơi khác. Hệ thống đã tải bản mới nhất; vui lòng kiểm tra lại và lưu.');
      } else {
        setProfileNotice(error instanceof ApiError ? error.message : 'Không thể cập nhật hồ sơ lúc này.');
      }
    } finally {
      profileLockRef.current = false;
    }
  }

  async function submitPasswordChange() {
    if (passwordLockRef.current || !scope) return;
    if (!currentPassword || !newPassword) {
      setPasswordNotice('Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới.');
      return;
    }
    if (newPassword.length > 72 || currentPassword.length > 72) {
      setPasswordNotice('Mật khẩu vượt quá độ dài tối đa 72 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordNotice('Mật khẩu xác nhận không khớp.');
      return;
    }
    const originatingScope = scope;
    if (!isSameLiveScope(originatingScope)) return;

    passwordLockRef.current = true;
    setPasswordNotice(undefined);
    try {
      await changePassword.mutateAsync({ currentPassword, newPassword });
      // FIX-R09: NEVER log out a newer account if the session changed while request was in flight.
      if (!isSameLiveScope(originatingScope)) return;
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await authActions.logout();
    } catch (error) {
      if (!isSameLiveScope(originatingScope)) return;
      setPasswordNotice(error instanceof ApiError ? error.message : 'Không thể đổi mật khẩu lúc này.');
    } finally {
      passwordLockRef.current = false;
    }
  }

  return (
    <PassengerScaffold title="Tài khoản">
      <ScrollView
        contentContainerStyle={ui.content}
        refreshControl={<RefreshControl refreshing={profile.isFetching} onRefresh={() => { void profile.refetch(); }} />}>
        {profile.isLoading && !profile.data ? (
          <LoadingBlock label="Đang tải hồ sơ hành khách…" />
        ) : profile.error ? (
          <ErrorBlock error={profile.error} onRetry={() => { void profile.refetch(); }} />
        ) : (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{profile.data?.fullName ?? session?.user.username ?? 'Hành khách'}</Text>
            <Text style={ui.caption}>Tên đăng nhập: {profile.data?.username ?? session?.user.username}</Text>
            <Text style={ui.caption}>Số điện thoại: {profile.data?.normalizedPhone ?? 'Chưa cập nhật'}</Text>
            <Text style={ui.caption}>Email: {profile.data?.personalEmail ?? 'Chưa cập nhật'}</Text>
            {profileNotice && <Text style={ui.caption} accessibilityRole="alert">{profileNotice}</Text>}
            {profile.data && !editingProfile && (
              <PassengerButton label="Chỉnh sửa hồ sơ" variant="secondary" onPress={startEdit} />
            )}
            {editingProfile && (
              <View style={styles.form}>
                <OutlinedField
                  label="Họ và tên"
                  value={fullNameDraft}
                  onChangeText={setFullNameDraft}
                  onBlur={() => {}}
                  onSubmitEditing={() => {}}
                />
                <OutlinedField
                  label="Email cá nhân"
                  value={emailDraft}
                  onChangeText={setEmailDraft}
                  onBlur={() => {}}
                  onSubmitEditing={() => { void saveProfile(); }}
                />
                <PassengerButton label="Lưu hồ sơ" loading={updateProfile.isPending} onPress={() => { void saveProfile(); }} />
                <PassengerButton label="Hủy" variant="text" onPress={() => setEditingProfile(false)} />
              </View>
            )}
          </View>
        )}

        <View style={styles.card}>
          <SectionHeading title="Đổi mật khẩu" />
          <OutlinedField
            label="Mật khẩu hiện tại"
            value={currentPassword}
            onChangeText={setCurrentPassword}
            password
            onBlur={() => {}}
            onSubmitEditing={() => {}}
          />
          <OutlinedField
            label="Mật khẩu mới"
            value={newPassword}
            onChangeText={setNewPassword}
            password
            onBlur={() => {}}
            onSubmitEditing={() => {}}
          />
          <OutlinedField
            label="Xác nhận mật khẩu mới"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            password
            onBlur={() => {}}
            onSubmitEditing={() => { void submitPasswordChange(); }}
          />
          {passwordNotice && <Text style={ui.caption} accessibilityRole="alert">{passwordNotice}</Text>}
          <PassengerButton
            label="Đổi mật khẩu & đăng nhập lại"
            variant="secondary"
            loading={changePassword.isPending}
            onPress={() => { void submitPasswordChange(); }}
          />
        </View>

        <View style={ui.actionList}>
          <ActionRow title="Đặt chỗ của tôi" icon="assignment_ind" onPress={() => router.push('/passenger-bookings')} />
          <ActionRow title="Gói & quyền lợi cá nhân" icon="room_service" onPress={() => router.push('/passenger-packages')} />
          <ActionRow title="Hỗ trợ hành khách" icon="support_agent" onPress={() => router.push('/support')} />
        </View>

        <PassengerButton
          label="Đăng xuất"
          variant="danger"
          loading={loggingOut}
          onPress={() => {
            setLoggingOut(true);
            void authActions.logout().finally(() => setLoggingOut(false));
          }}
        />
      </ScrollView>
    </PassengerScaffold>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
  loading: { alignItems: 'center', justifyContent: 'center', paddingVertical: 32, gap: spacing.sm },
  card: {
    backgroundColor: lightTheme.surface,
    borderRadius: controls.cardRadius,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    padding: spacing.md,
    gap: spacing.xs,
  },
  selectedCard: {
    borderColor: brand.gold,
    borderWidth: 2,
  },
  cardTitle: { ...typeScale.section, color: brand.navy },
  heroCard: {
    backgroundColor: brand.navy,
    borderRadius: controls.cardRadius,
    padding: spacing.lg,
    gap: spacing.xs,
  },
  heroBadge: { ...typeScale.caption, color: brand.gold, fontWeight: '700' },
  heroTitle: { ...typeScale.title, color: brand.pearl },
  heroMeta: { ...typeScale.body, color: '#D4E1EA' },
  form: { gap: spacing.sm, marginTop: spacing.xs },
});
