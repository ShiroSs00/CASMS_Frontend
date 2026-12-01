import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { OceVieBrand } from '@/components/passenger/OceVieBrand';
import { OceVieSignatureSurface } from '@/components/passenger/OceVieSignatureSurface';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { ActionRow, PassengerSheet, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { brand, controls, lightTheme, spacing, typeScale } from '@/constants/ocevie';
import { useSelectedItinerary } from '@/features/itinerary/itinerary-api';
import { ErrorNotice, LivePage, SingleVoyageStatusView } from '@/features/passenger-actions/PassengerActionUI';
import { voyageAllowsActions } from '@/features/passenger-actions/passenger-model';
import { usePassengerNavigation } from '@/hooks/use-passenger-navigation';

import { authActions } from './session-store';

export function PassengerAccountScreen() {
  const nav = usePassengerNavigation();
  const catalog = useSelectedItinerary();
  const { context, voyage, person, cruise, booking } = catalog;
  const profile = context.ready ? context.me.data : undefined;
  const name = person?.fullName ?? profile?.fullName ?? profile?.username ?? 'Hành khách';
  const lifecycle = cruise?.status ?? voyage?.cruiseStatus;
  const canUseVoyage =
    catalog.voyageStatus === 'ready' &&
    voyageAllowsActions(lifecycle) &&
    !booking.error &&
    !catalog.error &&
    !!person &&
    !booking.isFetching &&
    !catalog.isFetching;
  const showPreCruiseCheckIn = canUseVoyage && lifecycle === 'PUBLISHED' && context.can('CHECKIN_READ');
  const [sheet, setSheet] = useState<'profile' | 'logout' | null>(null);
  const [busy, setBusy] = useState(false);
  const logoutLockRef = useRef(false);

  const shipName = cruise?.shipName ?? booking.data?.shipName ?? null;
  const cabinSummary = person?.cabinNumber
    ? `Phòng ${person.cabinNumber}${person.deckNumber != null ? ` · Tầng ${person.deckNumber}` : ''}`
    : person?.cabinId
      ? 'Đã gán phòng, chưa có số phòng'
      : null;

  function handleLogout() {
    if (logoutLockRef.current || busy) return;
    logoutLockRef.current = true;
    setBusy(true);
    void authActions.logout().finally(() => {
      logoutLockRef.current = false;
      setBusy(false);
    });
  }

  return (
    <LivePage title="Tài khoản" detail={false} selected="account">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${name}. Xem thông tin cá nhân`}
        onPress={() => { if (!sheet) setSheet('profile'); }}
        style={({ pressed }) => [styles.identity, pressed && styles.pressed]}>
        <View style={styles.avatar} accessible={false}>
          <Text style={styles.initial}>{name.trim().slice(0, 1).toUpperCase()}</Text>
        </View>
        <View style={styles.identityText}>
          <Text accessibilityRole="header" style={styles.name}>{name}</Text>
          {cabinSummary ? (
            <Text style={ui.caption}>{cabinSummary}</Text>
          ) : profile?.email ? (
            <Text style={ui.caption}>{profile.email}</Text>
          ) : null}
        </View>
        <MaterialIcon name="chevron_right" color={lightTheme.textSecondary} size={20} />
      </Pressable>

      {catalog.voyageStatus !== 'ready' ? (
        <SingleVoyageStatusView
          status={catalog.voyageStatus}
          error={catalog.error}
          paused={catalog.fetchStatus === 'paused'}
          onRetry={() => { void catalog.refetch(); }}
        />
      ) : (
        <>
          <ErrorNotice
            error={booking.error ?? catalog.cruiseError}
            retry={() => {
              if (booking.error) void booking.refetch();
              else void catalog.refetchCruise();
            }}
          />

          {voyage && (
            <OceVieSignatureSurface variant="passenger-identity">
              <View style={styles.idCardTop}>
                <OceVieBrand variant="horizontal" dark scale={0.78} />
                <View style={styles.idBadge}>
                  <Text style={styles.idBadgeText}>Hành khách</Text>
                </View>
              </View>
              <View style={styles.idCardBody}>
                <Text style={styles.idName}>{name}</Text>
                <Text style={styles.idMeta}>{shipName ?? voyage.cruiseName}</Text>
                <Text style={styles.idCabin}>{cabinSummary ?? 'Cabin đang cập nhật'}</Text>
              </View>
              {context.can('CHECKIN_READ') && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Mở thẻ hành khách"
                  onPress={() => { nav.openDetail('/passenger-qr'); }}
                  style={({ pressed }) => [styles.idAction, pressed && { opacity: 0.78 }]}>
                  <View style={styles.idActionLeft}>
                    <MaterialIcon name="qr_code_2" color={brand.gold} size={20} />
                    <Text style={styles.idActionText}>Mở thẻ hành khách</Text>
                  </View>
                  <MaterialIcon name="arrow_forward" color={brand.pearl} size={18} />
                </Pressable>
              )}
            </OceVieSignatureSurface>
          )}

          {voyage && (
            <View style={styles.section}>
              <SectionHeading title="Tiện ích cá nhân" />
              <View style={ui.actionList}>
                {context.can('BOOKING_READ') && (
                  <ActionRow
                    title="Quyền lợi của bạn"
                    icon="restaurant"
                    onPress={() => { nav.openDetail('/passenger-packages'); }}
                  />
                )}
                {context.can('BOOKING_READ') && (
                  <ActionRow
                    title="Chi tiêu trên tàu"
                    icon="account_balance_wallet"
                    onPress={() => { nav.openDetail('/spending'); }}
                  />
                )}
                {canUseVoyage && (context.can('ACTIVITY_READ') || context.can('EXCURSION_READ')) && (
                  <ActionRow
                    title="Đăng ký của tôi"
                    icon="explore"
                    onPress={() => { nav.openDetail({ pathname: '/passenger-activities', params: { view: 'registrations' } }); }}
                  />
                )}
                {showPreCruiseCheckIn && (
                  <ActionRow
                    title="Thủ tục lên tàu"
                    icon="assignment_ind"
                    onPress={() => { nav.openDetail('/check-in'); }}
                  />
                )}
              </View>
            </View>
          )}
        </>
      )}

      <View style={styles.section}>
        <SectionHeading title="Hỗ trợ & thông tin" />
        <View style={ui.actionList}>
          <ActionRow
            title="Thông tin cá nhân"
            icon="person"
            onPress={() => { if (!sheet) setSheet('profile'); }}
          />
          <ActionRow
            title="Hỗ trợ hành khách"
            icon="support_agent"
            onPress={() => { nav.openDetail('/support'); }}
          />
          <ActionRow
            title="An toàn trên tàu"
            icon="error"
            onPress={() => { nav.openDetail({ pathname: '/support', params: { topic: 'safety' } }); }}
          />
        </View>
      </View>

      <PassengerButton
        label="Đăng xuất"
        variant="danger"
        disabled={busy}
        onPress={() => { if (!sheet) setSheet('logout'); }}
      />

      <PassengerSheet
        dismissible={!busy}
        visible={sheet !== null}
        contentKey={sheet ?? undefined}
        title={sheet === 'profile' ? 'Thông tin cá nhân' : 'Đăng xuất tài khoản?'}
        onClose={() => setSheet(null)}>
        {sheet === 'profile' ? (
          <View style={styles.sheetStack}>
            <View style={styles.profileBox}>
              <View style={styles.profileRow}>
                <Text style={ui.caption}>{profile?.fullName || person?.fullName ? 'Họ và tên' : 'Tên đăng nhập'}</Text>
                <Text selectable style={styles.profileValue}>{name}</Text>
              </View>
              <View style={styles.profileDivider} />
              <View style={styles.profileRow}>
                <Text style={ui.caption}>Email</Text>
                <Text selectable style={styles.profileValue}>{profile?.email ?? person?.email ?? 'Chưa có thông tin email'}</Text>
              </View>
              {!!profile?.phoneNumber && (
                <>
                  <View style={styles.profileDivider} />
                  <View style={styles.profileRow}>
                    <Text style={ui.caption}>Số điện thoại</Text>
                    <Text selectable style={styles.profileValue}>{profile.phoneNumber}</Text>
                  </View>
                </>
              )}
              {!!cabinSummary && (
                <>
                  <View style={styles.profileDivider} />
                  <View style={styles.profileRow}>
                    <Text style={ui.caption}>Cabin hiện tại</Text>
                    <Text style={styles.profileValue}>{cabinSummary}</Text>
                  </View>
                </>
              )}
            </View>
            <Text style={ui.caption}>
              Nếu cần cập nhật thông tin hành khách, vui lòng liên hệ quầy dịch vụ hoặc đơn vị đặt chuyến.
            </Text>
            <PassengerButton
              label="Hỗ trợ hành khách"
              variant="secondary"
              onPress={() => {
                setSheet(null);
                nav.openDetail('/support');
              }}
            />
          </View>
        ) : (
          <View style={styles.sheetStack}>
            <Text style={ui.body}>Bạn sẽ cần đăng nhập lại để xem thông tin chuyến đi và thẻ hành khách.</Text>
            <PassengerButton label="Đăng xuất" variant="danger" loading={busy} onPress={handleLogout} />
            <PassengerButton label="Tiếp tục sử dụng" variant="text" disabled={busy} onPress={() => setSheet(null)} />
          </View>
        )}
      </PassengerSheet>
    </LivePage>
  );
}

const styles = StyleSheet.create({
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: controls.cardRadius,
    backgroundColor: lightTheme.surface,
    borderWidth: 1,
    borderColor: lightTheme.divider,
  },
  pressed: { backgroundColor: brand.tealSoft },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: brand.navy,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  initial: { ...typeScale.title, fontSize: 22, color: brand.pearl },
  identityText: { flex: 1, minWidth: 0, gap: 2 },
  name: { ...typeScale.section, fontSize: 18, lineHeight: 24, color: brand.navy },
  idCard: {
    borderRadius: controls.cardRadius,
    backgroundColor: brand.midnight,
    padding: spacing.lg,
    gap: spacing.md,
    borderWidth: 1,
    borderColor: '#163854',
  },
  idCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  idBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(212, 175, 55, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(212, 175, 55, 0.45)',
  },
  idBadgeText: { fontSize: 11, lineHeight: 15, fontWeight: '700', color: brand.gold, letterSpacing: 0.4 },
  idCardBody: { gap: 4 },
  idName: { fontSize: 20, lineHeight: 26, fontWeight: '700', color: brand.pearl },
  idMeta: { fontSize: 14, lineHeight: 20, color: '#C9D8E2' },
  idCabin: { fontSize: 13, lineHeight: 19, fontWeight: '600', color: brand.tealLight },
  idAction: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(248, 246, 236, 0.14)',
    paddingTop: spacing.md,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  idActionLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  idActionText: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: brand.pearl },
  section: { gap: spacing.sm },
  sheetStack: { gap: spacing.md },
  profileBox: {
    backgroundColor: lightTheme.surfaceHover,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    padding: spacing.md,
    gap: spacing.sm,
  },
  profileRow: { gap: 2 },
  profileValue: { fontSize: 15, lineHeight: 22, fontWeight: '600', color: brand.navy },
  profileDivider: { height: 1, backgroundColor: lightTheme.divider },
});
