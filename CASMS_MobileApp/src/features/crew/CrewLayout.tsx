import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Redirect, Stack, usePathname } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo } from 'react';
import { AppState, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MaterialIcon, type MaterialIconName } from '@/components/passenger/MaterialIcon';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { useMotionPreference } from '@/components/passenger/useMotionPreference';
import { brand, lightTheme, spacing } from '@/constants/ocevie';
import { authActions, useAuth } from '@/features/auth/session-store';
import { isPassengerWorkspace, loginLink } from '@/features/auth/workspace-navigation';
import { SessionRestoreUnavailableView } from '@/features/launch/SessionRestoreUnavailableView';
import { Loading } from '@/features/passenger-actions/PassengerActionUI';
import { useCrewNavigation, useCrewNavigationLifecycle, type CrewRouteHref } from '@/hooks/use-crew-navigation';
import { ApiError, getApiUrl } from '@/lib/api';

import { isPosDeviceAccount } from '../pos/pos-access';
import { posUseNavigationRail } from '../pos/pos-layout-metrics';
import { posTheme } from '../pos/pos-theme';
import { PosEmptyState, PosHeader, PosPage, posError } from '../pos/pos-ui';
import {
  classifyCrewEmployee,
  isCrewRole,
  resolveCrewCapabilities,
  type CrewCapabilities,
} from './crew-access';
import {
  listActivityParticipations,
  listAssignedActivities,
  listAssignedTourGroups,
  readCrewEmployee,
  type CrewEmployee,
} from './crew-api';
import { clearCrewPendingMemory, hydrateCrewPendingStore } from './crew-pending-store';

type CrewWorkspace = {
  owner: string;
  signedInAt: number;
  backend: string;
  employee: CrewEmployee;
  capabilities: CrewCapabilities;
  key: readonly unknown[];
  scopeKey: string;
  refreshEmployee: () => Promise<unknown>;
};

const CrewContext = createContext<CrewWorkspace | null>(null);

export function useCrew() {
  const value = useContext(CrewContext);
  if (!value) throw new Error('Không gian làm việc Crew chưa sẵn sàng.');
  return value;
}

export function useAssignedTourGroups() {
  const crew = useCrew();
  return useQuery({
    queryKey: [...crew.key, 'tour-groups'],
    queryFn: ({ signal }) => listAssignedTourGroups(crew.owner, crew.signedInAt, signal),
    enabled: crew.capabilities.canReadTourGroups,
    retry: false,
  });
}

export function useAssignedActivities() {
  const crew = useCrew();
  return useQuery({
    queryKey: [...crew.key, 'activities'],
    queryFn: ({ signal }) => listAssignedActivities(crew.owner, crew.signedInAt, signal),
    enabled: crew.capabilities.canReadActivities,
    retry: false,
  });
}

export function useCrewActivityParticipations(enabled = true) {
  const crew = useCrew();
  return useQuery({
    queryKey: [...crew.key, 'activity-participations'],
    queryFn: ({ signal }) => listActivityParticipations(crew.owner, crew.signedInAt, signal),
    enabled: enabled && crew.capabilities.canReadActivityParticipations,
    retry: false,
  });
}

export default function CrewLayout() {
  const status = useAuth(state => state.status);
  const login = useAuth(state => state.session);
  const employee = login?.user;
  const pathname = usePathname();

  if (status === 'restoring') {
    return (
      <PosPage title="OceVie Crew" standalone>
        <Loading text="Đang khôi phục phiên đăng nhập…" />
      </PosPage>
    );
  }
  if (status === 'restore-unavailable') {
    return <SessionRestoreUnavailableView tone="light" />;
  }
  if (!login || !employee) return <Redirect href={loginLink(status, pathname)} />;
  if (isPassengerWorkspace(employee)) return <Redirect href="/home" />;

  if (isPosDeviceAccount(employee.roles)) {
    return (
      <PosPage title="OceVie Crew" standalone hideHeader>
        <PosHeader eyebrow="OCEVIE CREW" title="Không thể dùng tài khoản thiết bị" />
        <PosEmptyState
          icon="lock"
          title="Đây là tài khoản thiết bị POS"
          description="Tài khoản thiết bị không thể truy cập không gian làm việc nhân viên. Vui lòng đăng xuất và đăng nhập bằng tài khoản nhân viên."
          actionLabel="Đăng xuất"
          onAction={() => { void authActions.logout(); }}
        />
      </PosPage>
    );
  }

  if (!isCrewRole(employee.roles)) {
    if (employee.roles.includes('OPERATIONS_MANAGER')) {
      return <Redirect href="/staff-pos" />;
    }
    return (
      <PosPage title="OceVie Crew" standalone hideHeader>
        <PosHeader eyebrow="OCEVIE CREW" title="Chưa được cấp quyền truy cập" />
        <PosEmptyState
          icon="lock"
          title="Tài khoản không thuộc nhóm nhân viên trên tàu"
          description="Tài khoản hiện tại không có quyền mở không gian công việc Crew. Vui lòng liên hệ quản lý phụ trách."
          actionLabel="Đăng xuất"
          onAction={() => { void authActions.logout(); }}
        />
      </PosPage>
    );
  }

  let backend: string;
  try {
    backend = getApiUrl();
  } catch {
    return (
      <PosPage title="OceVie Crew" standalone hideHeader>
        <PosHeader eyebrow="OCEVIE CREW" title="Kết nối chưa sẵn sàng" />
        <PosEmptyState
          icon="error"
          title="Chưa cấu hình máy chủ hợp lệ"
          description="Liên hệ quản lý để kiểm tra cấu hình ứng dụng."
          actionLabel="Đăng xuất"
          onAction={() => { void authActions.logout(); }}
        />
      </PosPage>
    );
  }

  return (
    <CrewGate
      key={`${employee.id}:${login.signedInAt}`}
      owner={employee.id}
      signedInAt={login.signedInAt}
      backend={backend}
    />
  );
}

function CrewGate({ owner, signedInAt, backend }: { owner: string; signedInAt: number; backend: string }) {
  const queryClient = useQueryClient();
  const me = useQuery({
    queryKey: ['crew-employee', backend, owner, signedInAt],
    queryFn: ({ signal }) => readCrewEmployee(signal),
    retry: false,
  });

  const crewKey = useMemo(() => ['crew', backend, owner, signedInAt] as const, [backend, owner, signedInAt]);
  useEffect(() => {
    void hydrateCrewPendingStore(backend, owner);
    return () => {
      void queryClient.cancelQueries({ queryKey: crewKey });
      queryClient.removeQueries({ queryKey: crewKey });
      clearCrewPendingMemory();
    };
  }, [backend, crewKey, owner, queryClient]);

  // Silent foreground revalidation of /auth/me without triggering full-screen loading.
  const refetchMe = me.refetch;
  useEffect(() => {
    const subscription = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') {
        void refetchMe();
      }
    });
    return () => subscription.remove();
  }, [refetchMe]);

  if (me.isPending && !me.error && me.fetchStatus !== 'paused') {
    return (
      <PosPage title="OceVie Crew" standalone hideHeader>
        <PosHeader eyebrow="OCEVIE CREW" title="Đang xác minh tài khoản" subtitle="Kiểm tra quyền công việc của nhân viên." />
        <View style={styles.loadingCard}>
          <Loading text="Đang xác minh tài khoản nhân viên…" />
        </View>
        <PassengerButton label="Đăng xuất" variant="text" onPress={() => { void authActions.logout(); }} />
      </PosPage>
    );
  }

  if (me.fetchStatus === 'paused' && !me.data) {
    return (
      <PosPage title="OceVie Crew" standalone hideHeader>
        <PosHeader eyebrow="OCEVIE CREW" title="Chưa thể kết nối" />
        <PosEmptyState
          icon="wifi_off"
          title="Mất kết nối mạng"
          description="Không thể xác minh tài khoản nhân viên lúc này. Kiểm tra mạng rồi thử lại."
          actionLabel="Thử lại"
          onAction={() => { void me.refetch(); }}
          secondaryLabel="Đăng xuất"
          onSecondary={() => { void authActions.logout(); }}
        />
      </PosPage>
    );
  }

  if (!me.data || me.error) {
    const expired = me.error instanceof ApiError && me.error.status === 401;
    const offline = me.error instanceof ApiError && me.error.status === 0;
    return (
      <PosPage title="OceVie Crew" standalone hideHeader>
        <PosHeader
          eyebrow="OCEVIE CREW"
          title={expired ? 'Phiên đăng nhập đã hết hạn' : offline ? 'Mất kết nối' : 'Không thể xác minh tài khoản'}
        />
        <PosEmptyState
          icon={expired ? 'lock' : offline ? 'wifi_off' : 'error'}
          title={expired ? 'Vui lòng đăng nhập lại' : 'Chưa thể kiểm tra thông tin tài khoản'}
          description={expired ? 'Phiên đăng nhập đã hết hạn. Đăng nhập lại để tiếp tục.' : posError(me.error)}
          actionLabel={expired ? 'Đăng nhập lại' : 'Thử lại'}
          onAction={() => {
            if (expired) void authActions.logout();
            else void me.refetch();
          }}
          secondaryLabel={expired ? undefined : 'Đăng xuất'}
          onSecondary={expired ? undefined : () => { void authActions.logout(); }}
        />
      </PosPage>
    );
  }

  const gate = classifyCrewEmployee(owner, me.data);
  if (gate === 'passenger-account') return <Redirect href="/home" />;
  if (gate !== 'eligible') {
    const canRetry = gate === 'no-crew-permission';
    return (
      <PosPage title="OceVie Crew" standalone hideHeader>
        <PosHeader eyebrow="OCEVIE CREW" title="Chưa thể vào không gian công việc" subtitle={me.data.username} />
        <PosEmptyState
          icon="lock"
          title={
            gate === 'inactive'
              ? 'Tài khoản không còn hoạt động'
              : gate === 'no-crew-permission'
                ? 'Chưa được cấp quyền công việc'
                : 'Không đủ điều kiện truy cập'
          }
          description="Vui lòng liên hệ quản lý phụ trách để kiểm tra trạng thái tài khoản và quyền công việc."
          actionLabel={canRetry ? 'Kiểm tra lại quyền' : 'Đăng xuất'}
          onAction={() => {
            if (canRetry) void me.refetch();
            else void authActions.logout();
          }}
          secondaryLabel={canRetry ? 'Đăng xuất' : undefined}
          onSecondary={canRetry ? () => { void authActions.logout(); } : undefined}
        />
      </PosPage>
    );
  }

  return (
    <ActiveCrewShell
      owner={owner}
      signedInAt={signedInAt}
      backend={backend}
      employee={me.data}
      crewKey={crewKey}
      refreshEmployee={() => me.refetch()}
    />
  );
}

type CrewNavItem = {
  href: '/crew' | '/crew/activities' | '/crew/tours' | '/crew/account';
  label: string;
  icon: MaterialIconName;
};

function CrewNavigationBar({
  items,
  pathname,
  rail,
  onSelect,
}: {
  items: readonly CrewNavItem[];
  pathname: string;
  rail: boolean;
  onSelect: (href: CrewRouteHref) => void;
}) {
  const insets = useSafeAreaInsets();
  if (items.length <= 1) return null;

  const isActive = (href: CrewNavItem['href']) => {
    if (href === '/crew') return pathname === '/crew' || pathname === '/crew/';
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  if (rail) {
    return (
      <View
        accessibilityRole="tablist"
        style={[
          styles.rail,
          { paddingTop: Math.max(insets.top, spacing.md), paddingBottom: Math.max(insets.bottom, spacing.md), paddingLeft: insets.left },
        ]}>
        <View style={styles.railBrand}>
          <Text style={styles.railBrandMark}>CREW</Text>
        </View>
        {items.map(item => {
          const active = isActive(item.href);
          return (
            <Pressable
              key={item.href}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => onSelect(item.href)}
              android_ripple={{ color: posTheme.brand.tealSoft }}
              style={({ pressed }) => [styles.railItem, active && styles.railItemActive, pressed && { opacity: 0.78 }]}>
              <MaterialIcon name={item.icon} size={22} color={active ? posTheme.brand.teal : posTheme.text.secondary} />
              <Text style={[styles.railLabel, active && styles.railLabelActive]} numberOfLines={1}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    );
  }

  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.bottomBar,
        { paddingBottom: Math.max(insets.bottom, 6), paddingLeft: insets.left, paddingRight: insets.right },
      ]}>
      {items.map(item => {
        const active = isActive(item.href);
        return (
          <Pressable
            key={item.href}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onSelect(item.href)}
            android_ripple={{ color: posTheme.brand.tealSoft }}
            style={({ pressed }) => [styles.bottomItem, pressed && { opacity: 0.75 }]}>
            <View style={[styles.bottomIndicator, active && styles.bottomIndicatorActive]}>
              <MaterialIcon name={item.icon} size={22} color={active ? posTheme.brand.teal : posTheme.text.secondary} />
            </View>
            <Text style={[styles.bottomLabel, active && styles.bottomLabelActive]} numberOfLines={1}>
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function ActiveCrewShell({
  owner,
  signedInAt,
  backend,
  employee,
  crewKey,
  refreshEmployee,
}: {
  owner: string;
  signedInAt: number;
  backend: string;
  employee: CrewEmployee;
  crewKey: readonly unknown[];
  refreshEmployee: () => Promise<unknown>;
}) {
  const { width, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useMotionPreference();
  const capabilities = useMemo(
    () => resolveCrewCapabilities(employee.effectivePermissions),
    [employee.effectivePermissions],
  );
  const scopeKey = `${backend}:${owner}:${signedInAt}:crew`;
  useCrewNavigationLifecycle(scopeKey);
  const nav = useCrewNavigation(scopeKey);

  const navItems = useMemo<CrewNavItem[]>(() => {
    const items: CrewNavItem[] = [{ href: '/crew', label: 'Công việc', icon: 'home' }];
    if (capabilities.canReadActivities) {
      items.push({ href: '/crew/activities', label: 'Hoạt động', icon: 'sailing' });
    }
    if (capabilities.canReadTourGroups) {
      items.push({ href: '/crew/tours', label: 'Đoàn tour', icon: 'explore' });
    }
    items.push({ href: '/crew/account', label: 'Tài khoản', icon: 'person' });
    return items;
  }, [capabilities.canReadActivities, capabilities.canReadTourGroups]);

  const handleRefresh = useCallback(() => refreshEmployee(), [refreshEmployee]);
  const useRail = posUseNavigationRail(width, fontScale, insets.left + insets.right);

  return (
    <CrewContext.Provider
      value={{
        owner,
        signedInAt,
        backend,
        employee,
        capabilities,
        key: crewKey,
        scopeKey,
        refreshEmployee: handleRefresh,
      }}>
      <View style={[styles.shell, useRail && styles.shellRow]}>
        {useRail && (
          <CrewNavigationBar
            items={navItems}
            pathname={nav.pathname}
            rail
            onSelect={href => { nav.navigate(href); }}
          />
        )}
        <View style={styles.stackWrap}>
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: lightTheme.background },
              headerTintColor: brand.navy,
              headerShadowVisible: false,
              headerBackButtonDisplayMode: 'minimal',
              animation: reduced ? 'none' : 'slide_from_right',
            }}>
            <Stack.Screen name="index" options={{ title: 'Công việc của bạn', headerShown: false }} />
            <Stack.Screen name="activities/index" options={{ title: 'Hoạt động được phân công' }} />
            <Stack.Screen name="activities/[activityId]" options={{ title: 'Chi tiết hoạt động' }} />
            <Stack.Screen name="tours" options={{ title: 'Đoàn tour được phân công' }} />
            <Stack.Screen name="tours/[groupId]" options={{ title: 'Chi tiết đoàn tour' }} />
            <Stack.Screen name="account" options={{ title: 'Tài khoản nhân viên' }} />
          </Stack>
        </View>
        {!useRail && (
          <CrewNavigationBar
            items={navItems}
            pathname={nav.pathname}
            rail={false}
            onSelect={href => { nav.navigate(href); }}
          />
        )}
      </View>
    </CrewContext.Provider>
  );
}

const styles = StyleSheet.create({
  loadingCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.lg,
  },
  shell: { flex: 1, backgroundColor: posTheme.surface.canvas },
  shellRow: { flexDirection: 'row' },
  stackWrap: { flex: 1, minWidth: 0 },
  rail: {
    width: posTheme.metrics.railWidth,
    backgroundColor: posTheme.surface.card,
    borderRightWidth: 1,
    borderRightColor: posTheme.surface.border,
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: 6,
  },
  railBrand: {
    width: 52,
    height: 36,
    borderRadius: 10,
    backgroundColor: posTheme.brand.midnight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  railBrandMark: { color: posTheme.brand.gold, fontSize: 11, fontWeight: '800', letterSpacing: 0.7 },
  railItem: {
    width: '100%',
    minHeight: 56,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 4,
    gap: 3,
  },
  railItemActive: { backgroundColor: posTheme.brand.tealSoft },
  railLabel: { fontSize: 11, lineHeight: 14, fontWeight: '600', color: posTheme.text.secondary },
  railLabelActive: { color: posTheme.brand.tealDark, fontWeight: '700' },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: posTheme.surface.card,
    borderTopWidth: 1,
    borderTopColor: posTheme.surface.border,
    paddingTop: 6,
    minHeight: posTheme.metrics.bottomBarHeight,
  },
  bottomItem: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 4,
  },
  bottomIndicator: { paddingHorizontal: 14, paddingVertical: 4, borderRadius: 999 },
  bottomIndicatorActive: { backgroundColor: posTheme.brand.tealSoft },
  bottomLabel: { fontSize: 11, lineHeight: 14, fontWeight: '600', color: posTheme.text.secondary },
  bottomLabelActive: { color: posTheme.brand.tealDark, fontWeight: '700' },
});
