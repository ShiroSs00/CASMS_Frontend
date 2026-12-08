import { Redirect, useLocalSearchParams } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { type ReactNode, useRef } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OceVieBrand } from '@/components/passenger/OceVieBrand';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { appEntryTokens as entry, contentLayout } from '@/constants/ocevie';
import { authActions, useAuth } from '@/features/auth/session-store';
import { isPassengerWorkspace, landingLink, loginLink, workspaceDestination } from '@/features/auth/workspace-navigation';
import { passengerApi, usePassengerContext, usePassengerQuery, usePermissionAwareVoyageRetry } from '@/features/passenger-actions/passenger-hooks';
import { resolveSingleVoyage, useVoyageSelection } from '@/features/passenger-actions/voyage-selection';
import { usePassengerNavigation } from '@/hooks/use-passenger-navigation';
import { usePassengerRefresh } from '@/hooks/use-passenger-refresh';
import { ApiError, getApiUrl } from '@/lib/api';
import { SessionRestoreUnavailableView } from './SessionRestoreUnavailableView';

function loadingErrorCopy(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return {
        title: 'Phiên đăng nhập đã hết hạn',
        description: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
        canRetry: false,
        signOutLabel: 'Đăng nhập lại',
      };
    }
    if (error.status === 403) {
      return {
        title: 'Chưa được cấp quyền truy cập',
        description: 'Tài khoản này chưa có quyền mở thông tin chuyến đi. Vui lòng liên hệ đơn vị cấp tài khoản.',
        canRetry: false,
        signOutLabel: 'Đăng xuất',
      };
    }
    if (error.status === 0) {
      return {
        title: 'Chưa thể kết nối',
        description: 'Chưa thể kết nối. Vui lòng kiểm tra mạng và thử lại.',
        canRetry: true,
        signOutLabel: 'Đăng xuất',
      };
    }
  }
  return {
    title: 'Không thể tải thông tin chuyến đi',
    description: 'Đã có sự cố khi tải dữ liệu chuyến đi. Vui lòng thử lại sau ít phút.',
    canRetry: true,
    signOutLabel: 'Đăng xuất',
  };
}

/** Restore the session and load voyage context before opening the passenger workspace. */
export function PassengerLoadingScreen() {
  const nav = usePassengerNavigation();
  const status = useAuth(state => state.status);
  const session = useAuth(state => state.session);
  const savedSelection = useVoyageSelection(state => state.selection);
  const { returnTo, bookingId } = useLocalSearchParams<{ returnTo?: string; bookingId?: string }>();
  const isPassenger = isPassengerWorkspace(session?.user);
  const context = usePassengerContext();
  const voyages = usePassengerQuery(['voyages'], passengerApi.voyages, 'BOOKING_READ', isPassenger);
  const retryPermissionAware = usePermissionAwareVoyageRetry(context, voyages);
  const logoutLockRef = useRef(false);

  const { refreshing: retrying, onRefresh: retryAll } = usePassengerRefresh(retryPermissionAware);

  function handleLogout() {
    if (logoutLockRef.current) return;
    logoutLockRef.current = true;
    void authActions.logout().finally(() => {
      logoutLockRef.current = false;
    });
  }

  if (status === 'restoring') {
    return <PassengerEntryLoading caption="Đang mở ứng dụng…" />;
  }
  if (status === 'restore-unavailable') {
    return <SessionRestoreUnavailableView tone="dark" />;
  }
  if (status !== 'authenticated') {
    return <Redirect href={loginLink(status, returnTo ?? '', bookingId)} />;
  }

  const workspace = workspaceDestination(session?.user);
  const landing = landingLink(session?.user, returnTo, bookingId);
  if ((workspace === '/crew' || workspace === '/staff-pos') && landing) {
    return <Redirect href={landing} />;
  }

  if (!landing) {
    return (
      <PassengerEntryLoading>
        <View style={styles.card}>
          <Text style={styles.cardTitle} accessibilityRole="header">Tài khoản chưa được cấp quyền</Text>
          <Text style={styles.cardBody}>
            Tài khoản này chưa thể truy cập ứng dụng hành khách. Vui lòng liên hệ đơn vị cấp tài khoản để kiểm tra.
          </Text>
          <View style={styles.actions}>
            <PassengerButton label="Đăng xuất" onPress={handleLogout} />
          </View>
        </View>
      </PassengerEntryLoading>
    );
  }

  const error = context.error ?? voyages.error;
  if (error) {
    const copy = loadingErrorCopy(error);
    return (
      <PassengerEntryLoading>
        <View style={styles.card}>
          <Text style={styles.cardTitle} accessibilityRole="header">{copy.title}</Text>
          <Text style={styles.cardBody} accessibilityRole="alert" accessibilityLiveRegion="polite">
            {copy.description}
          </Text>
          <View style={styles.actions}>
            {copy.canRetry && (
              <PassengerButton
                label="Thử lại"
                loading={retrying}
                onPress={retryAll}
              />
            )}
            <PassengerButton
              label={copy.signOutLabel}
              variant={copy.canRetry ? 'text' : 'filled'}
              onPress={handleLogout}
            />
          </View>
        </View>
      </PassengerEntryLoading>
    );
  }

  if (context.me.fetchStatus === 'paused' || voyages.fetchStatus === 'paused') {
    return (
      <PassengerEntryLoading>
        <View style={styles.card}>
          <Text style={styles.cardTitle} accessibilityRole="header">Chưa thể kết nối</Text>
          <Text style={styles.cardBody} accessibilityLiveRegion="polite">
            Chưa thể kết nối. Vui lòng kiểm tra mạng và thử lại.
          </Text>
          <View style={styles.actions}>
            <PassengerButton
              label="Thử lại"
              loading={retrying}
              onPress={retryAll}
            />
            <PassengerButton label="Đăng xuất" variant="text" onPress={handleLogout} />
          </View>
        </View>
      </PassengerEntryLoading>
    );
  }

  if (context.ready && !context.can('BOOKING_READ')) {
    return (
      <PassengerEntryLoading>
        <View style={styles.card}>
          <Text style={styles.cardTitle} accessibilityRole="header">Chưa được cấp quyền xem chuyến đi</Text>
          <Text style={styles.cardBody}>
            Tài khoản của bạn chưa được cấp quyền truy cập thông tin chuyến đi. Vui lòng liên hệ bộ phận hỗ trợ.
          </Text>
          <View style={styles.actions}>
            <PassengerButton label="Liên hệ hỗ trợ" onPress={() => { nav.openDetail('/support'); }} />
            <PassengerButton label="Đăng xuất" variant="text" onPress={handleLogout} />
          </View>
        </View>
      </PassengerEntryLoading>
    );
  }

  if (context.ready && voyages.isSuccess) {
    if (session) {
      const resolution = resolveSingleVoyage(
        { owner: session.user.id, apiUrl: getApiUrl(), signedInAt: session.signedInAt },
        savedSelection,
        voyages.data ?? [],
      );
      if (resolution.status === 'selection-required') {
        return <Redirect href="/select-voyage" />;
      }
      if (resolution.status === 'no-voyage') {
        return (
          <PassengerEntryLoading>
            <View style={styles.card}>
              <Text style={styles.cardTitle} accessibilityRole="header">Chưa có chuyến đi khả dụng</Text>
              <Text style={styles.cardBody}>
                Hành trình của bạn sẽ hiển thị sau khi đặt chỗ được xác nhận và liên kết với tài khoản.
              </Text>
              <View style={styles.actions}>
                <PassengerButton label="Thử lại" loading={retrying} onPress={retryAll} />
                <PassengerButton label="Liên hệ hỗ trợ" variant="secondary" onPress={() => { nav.openDetail('/support'); }} />
                <PassengerButton label="Đăng xuất" variant="text" onPress={handleLogout} />
              </View>
            </View>
          </PassengerEntryLoading>
        );
      }
    }
    return <Redirect href={landing} />;
  }

  return <PassengerEntryLoading caption="Đang tải thông tin chuyến đi…" />;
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
              accessibilityLabel={caption ?? 'Đang tải thông tin chuyến đi'}
              accessibilityLiveRegion="polite"
              accessibilityState={{ busy: true }}>
              <ActivityIndicator size="small" color={entry.loading.onDark} accessible={false} />
              <Text style={styles.caption}>{caption ?? 'Đang tải thông tin chuyến đi…'}</Text>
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
  actions: {
    marginTop: 4,
    gap: 8,
  },
});
