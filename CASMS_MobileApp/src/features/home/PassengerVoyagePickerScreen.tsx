import { router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, RefreshControl, SectionList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { OceVieBrand } from '@/components/passenger/OceVieBrand';
import { OceVieSignatureSurface } from '@/components/passenger/OceVieSignatureSurface';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerImageCard } from '@/components/passenger/PassengerImageCard';
import { ImageCardSkeleton } from '@/components/passenger/PassengerSkeleton';
import { EmptyState, ui } from '@/components/passenger/PassengerUI';
import { VoyageEntrance } from '@/components/passenger/VoyageEntrance';
import { brand, contentLayout, controls, lightTheme, spacing, statusColors, typeScale } from '@/constants/ocevie';
import { resolveCruiseMedia } from '@/constants/passenger-media';
import { usePassengerNavigation } from '@/hooks/use-passenger-navigation';
import { usePassengerRefresh } from '@/hooks/use-passenger-refresh';
import { authActions } from '@/features/auth/session-store';
import { formatDay } from '@/features/itinerary/api-format';
import { ErrorNotice } from '@/features/passenger-actions/PassengerActionUI';
import type { PersonalVoyage } from '@/features/passenger-actions/passenger-api';
import { useActiveVoyage } from '@/features/passenger-actions/passenger-hooks';

type VoyageSection = {
  key: 'in-progress' | 'upcoming' | 'completed';
  title: string;
  data: PersonalVoyage[];
};

const statusChip: Record<PersonalVoyage['cruiseStatus'], { label: string; bg: string; fg: string }> = {
  IN_PROGRESS: { label: 'Đang diễn ra', bg: statusColors.success.background, fg: statusColors.success.foreground },
  PUBLISHED: { label: 'Sắp khởi hành', bg: brand.tealSoft, fg: brand.tealDark },
  COMPLETED: { label: 'Đã kết thúc', bg: statusColors.neutral.background, fg: statusColors.neutral.foreground },
  CANCELLED: { label: 'Đã hủy', bg: statusColors.error.background, fg: statusColors.error.foreground },
  DRAFT: { label: 'Đang chuẩn bị', bg: statusColors.neutral.background, fg: statusColors.neutral.foreground },
};

export function PassengerVoyagePickerScreen() {
  const active = useActiveVoyage();
  const nav = usePassengerNavigation();
  const [notice, setNotice] = useState<string>();
  const [selectingKey, setSelectingKey] = useState<string | null>(null);
  const selectingRef = useRef(false);
  const logoutLockRef = useRef(false);

  useEffect(() => {
    return () => {
      selectingRef.current = false;
      logoutLockRef.current = false;
    };
  }, []);

  const canReturnToActive = active.status === 'ready' && !!active.voyage && router.canGoBack();

  const sections = useMemo<VoyageSection[]>(() => {
    const inProgress = active.eligibleVoyages.filter(v => v.cruiseStatus === 'IN_PROGRESS');
    const upcoming = active.eligibleVoyages.filter(v => v.cruiseStatus === 'PUBLISHED');
    const completed = active.eligibleVoyages.filter(v => v.cruiseStatus === 'COMPLETED');
    const result: VoyageSection[] = [];
    if (inProgress.length) result.push({ key: 'in-progress', title: 'Đang diễn ra', data: inProgress });
    if (upcoming.length) result.push({ key: 'upcoming', title: 'Sắp khởi hành', data: upcoming });
    if (completed.length) result.push({ key: 'completed', title: 'Đã kết thúc', data: completed });
    return result;
  }, [active.eligibleVoyages]);

  function handleLogout() {
    if (logoutLockRef.current || selectingRef.current) return;
    logoutLockRef.current = true;
    void authActions.logout().finally(() => {
      logoutLockRef.current = false;
    });
  }

  function handleSelect(item: PersonalVoyage) {
    if (selectingRef.current || selectingKey) return;
    selectingRef.current = true;
    setNotice(undefined);
    const key = `${item.bookingId}:${item.bookingPassengerId}`;
    setSelectingKey(key);
    const result = active.selectVoyage(item.bookingId, item.bookingPassengerId);
    if (!result.ok) {
      selectingRef.current = false;
      setSelectingKey(null);
      setNotice(
        result.reason === 'busy'
          ? 'Đang có thao tác cần hoàn tất trước khi đổi chuyến. Vui lòng đợi trong giây lát.'
          : result.reason === 'updating'
            ? 'Danh sách chuyến đi đang được cập nhật. Vui lòng đợi trong giây lát.'
            : 'Chuyến đi này hiện không còn khả dụng. Vui lòng kéo xuống để cập nhật danh sách.',
      );
      return;
    }
    const navigated = nav.replaceScreen('/home');
    if (!navigated) {
      selectingRef.current = false;
      setSelectingKey(null);
    }
  }

  const { refreshing: manualRefreshing, onRefresh } = usePassengerRefresh(async () => {
    setNotice(undefined);
    await active.retryVoyages();
  });

  const loading = active.status === 'resolving' && active.source.fetchStatus !== 'paused';
  const paused = active.context.me.fetchStatus === 'paused' || active.source.fetchStatus === 'paused';
  const updating = !loading && (active.context.me.isFetching || active.source.isFetching);

  return (
    <SafeAreaView
      style={styles.screen}
      edges={['top', 'left', 'right', 'bottom']}
      onLayout={() => { void SplashScreen.hideAsync().catch(console.warn); }}>
      <View style={styles.header}>
        {canReturnToActive ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Quay lại chuyến hiện tại"
            onPress={() => { if (!selectingRef.current) nav.goBack('/home'); }}
            style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}>
            <MaterialIcon name="arrow_back" color={brand.navy} size={22} />
          </Pressable>
        ) : (
          <OceVieBrand variant="horizontal" />
        )}
        <View style={styles.headerSpacer} />
        <PassengerButton
          compact
          variant="text"
          label="Hỗ trợ"
          disabled={selectingKey !== null}
          onPress={() => { nav.openDetail('/support'); }}
        />
      </View>

      <SectionList
        sections={sections}
        keyExtractor={item => `${item.bookingId}:${item.bookingPassengerId}`}
        stickySectionHeadersEnabled={false}
        style={styles.list}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={manualRefreshing}
            onRefresh={onRefresh}
            tintColor={brand.teal}
          />
        }
        ListHeaderComponent={
          <View style={styles.intro}>
            <VoyageEntrance>
              <OceVieSignatureSurface variant="voyage-hero" compact>
                <View style={styles.introText}>
                  <Text style={styles.introEyebrow}>HẢI TRÌNH OCEVIE</Text>
                  <Text accessibilityRole="header" style={styles.title}>Chuyến đi của bạn</Text>
                  <Text style={styles.subtitle}>Chọn hành trình bạn muốn sử dụng.</Text>
                </View>
              </OceVieSignatureSurface>
            </VoyageEntrance>
            {notice && (
              <View style={styles.notice} accessibilityRole="alert" accessibilityLiveRegion="polite">
                <Text style={styles.noticeText}>{notice}</Text>
              </View>
            )}
            {updating && !notice && (
              <View style={styles.notice} accessibilityLiveRegion="polite">
                <Text style={styles.noticeText}>Đang cập nhật danh sách chuyến đi…</Text>
              </View>
            )}
            {paused && (
              <EmptyState
                title="Chưa thể kết nối"
                description="Vui lòng kiểm tra kết nối mạng rồi kéo xuống để tải lại danh sách chuyến đi."
              />
            )}
            {!paused && active.status === 'access-denied' && (
              <View style={styles.stateCard}>
                <EmptyState
                  title="Chưa được cấp quyền xem chuyến đi"
                  description="Tài khoản của bạn chưa được cấp quyền truy cập thông tin chuyến đi. Vui lòng liên hệ bộ phận hỗ trợ."
                  action="Liên hệ hỗ trợ"
                  onPress={() => { nav.openDetail('/support'); }}
                />
                <PassengerButton label="Đăng xuất" variant="text" onPress={handleLogout} />
              </View>
            )}
            {!paused && active.status === 'unavailable' && (
              <View style={styles.stateCard}>
                <ErrorNotice error={active.context.error ?? active.source.error} retry={onRefresh} />
                <PassengerButton label="Đăng xuất" variant="text" onPress={handleLogout} />
              </View>
            )}
            {loading && <ImageCardSkeleton count={2} />}
            {!loading && !paused && active.status === 'no-voyage' && (
              <View style={styles.stateCard}>
                <EmptyState
                  title="Chưa có chuyến đi khả dụng"
                  description="Hành trình của bạn sẽ hiển thị tại đây sau khi đặt chỗ được xác nhận."
                  action="Liên hệ hỗ trợ"
                  onPress={() => { nav.openDetail('/support'); }}
                />
                <PassengerButton label="Đăng xuất" variant="text" onPress={handleLogout} />
              </View>
            )}
          </View>
        }
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>{section.title}</Text>
          </View>
        )}
        renderItem={({ item }) => {
          const isCurrent = active.voyage?.bookingId === item.bookingId
            && active.voyage?.bookingPassengerId === item.bookingPassengerId;
          const chip = statusChip[item.cruiseStatus];
          const itemKey = `${item.bookingId}:${item.bookingPassengerId}`;
          const dateRange = [
            item.startDate ? formatDay(item.startDate) : null,
            item.endDate ? formatDay(item.endDate) : null,
          ].filter(Boolean).join(' – ');
          const activeShipName = isCurrent ? active.cruise?.shipName ?? active.booking.data?.shipName : undefined;
          const activeCabin = isCurrent && active.person?.cabinNumber
            ? `Phòng ${active.person.cabinNumber}${active.person.deckNumber != null ? ` · Tầng ${active.person.deckNumber}` : ''}`
            : undefined;

          const media = resolveCruiseMedia({
            cruiseId: item.cruiseId,
            cruiseStatus: item.cruiseStatus,
            cruiseName: item.cruiseName,
          });

          return (
            <View style={styles.cardWrap}>
              <PassengerImageCard
                variant="hero"
                media={media}
                recyclingKey={`${item.bookingId}:${item.bookingPassengerId}:${item.cruiseId}`}
                title={item.cruiseName}
                subtitle={activeShipName ?? undefined}
                selected={isCurrent}
                badge={{ label: chip.label, backgroundColor: chip.bg, textColor: chip.fg }}
                secondaryBadge={isCurrent ? { label: 'Đang sử dụng', backgroundColor: brand.teal, textColor: brand.white } : undefined}>
                {!!dateRange && (
                  <View style={styles.metaRow}>
                    <MaterialIcon name="explore" color={brand.teal} size={18} />
                    <Text style={styles.metaText}>{dateRange}</Text>
                  </View>
                )}
                {!!activeCabin && (
                  <View style={styles.metaRow}>
                    <MaterialIcon name="assignment_ind" color={brand.teal} size={18} />
                    <Text style={styles.metaText}>{activeCabin}</Text>
                  </View>
                )}
                <PassengerButton
                  label={isCurrent ? 'Tiếp tục chuyến này' : 'Vào chuyến đi'}
                  icon="arrow_forward"
                  variant={isCurrent ? 'secondary' : 'filled'}
                  loading={selectingKey === itemKey}
                  disabled={updating || (selectingKey !== null && selectingKey !== itemKey)}
                  onPress={() => handleSelect(item)}
                />
              </PassengerImageCard>
            </View>
          );
        }}
        ListFooterComponent={
          !loading && sections.length > 0 && !canReturnToActive ? (
            <View style={styles.footer}>
              <PassengerButton label="Đăng xuất" variant="text" onPress={handleLogout} />
            </View>
          ) : undefined
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: lightTheme.background },
  header: {
    minHeight: 60,
    paddingHorizontal: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    maxWidth: contentLayout.passenger,
    alignSelf: 'center',
  },
  headerSpacer: { flex: 1 },
  backButton: {
    width: controls.touch,
    height: controls.touch,
    borderRadius: controls.radius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.65 },
  list: { flex: 1 },
  content: {
    width: '100%',
    maxWidth: contentLayout.passenger,
    alignSelf: 'center',
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.section,
    gap: spacing.md,
  },
  intro: { gap: spacing.md, paddingTop: spacing.xs, paddingBottom: spacing.xs },
  introText: { gap: 4 },
  introEyebrow: { fontSize: 11, lineHeight: 15, fontWeight: '700', letterSpacing: 1.1, color: brand.tealLight },
  title: { ...typeScale.title, fontSize: 24, lineHeight: 32, color: brand.pearl },
  subtitle: { ...typeScale.body, color: '#D7E3EA' },
  notice: {
    padding: spacing.md,
    borderRadius: controls.radius,
    backgroundColor: statusColors.warning.background,
    borderWidth: 1,
    borderColor: brand.sand,
  },
  noticeText: { ...typeScale.body, fontSize: 14, lineHeight: 20, color: statusColors.warning.foreground },
  stateCard: { gap: spacing.md, paddingTop: spacing.sm },
  skeletonGroup: { gap: spacing.lg, paddingTop: spacing.sm },
  skeletonCard: {
    height: 204,
    borderRadius: controls.cardRadius,
    backgroundColor: lightTheme.surfaceHover,
    borderWidth: 1,
    borderColor: lightTheme.divider,
  },
  sectionHeader: { paddingTop: spacing.sm, paddingBottom: 2 },
  sectionTitle: { ...typeScale.section, fontSize: 16, lineHeight: 22, color: brand.navy },
  cardWrap: {
    marginBottom: spacing.sm,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  metaText: {
    ...ui.body,
    color: brand.navy,
    flexShrink: 1,
  },
  footer: {
    alignItems: 'center',
    paddingTop: spacing.md,
  },
});
