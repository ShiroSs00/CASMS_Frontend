import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Redirect, Stack, usePathname } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MaterialIcon, type MaterialIconName } from '@/components/passenger/MaterialIcon';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { useMotionPreference } from '@/components/passenger/useMotionPreference';
import { brand, lightTheme, spacing } from '@/constants/ocevie';
import { authActions, useAuth } from '@/features/auth/session-store';
import { isPassengerWorkspace, loginLink } from '@/features/auth/workspace-navigation';
import { SessionRestoreUnavailableView } from '@/features/launch/SessionRestoreUnavailableView';
import { Loading } from '@/features/passenger-actions/PassengerActionUI';
import {
  usePosNavigation,
  usePosNavigationLifecycle,
  type PosRouteHref,
} from '@/hooks/use-pos-navigation';
import { ApiError, getApiUrl } from '@/lib/api';

import { PairTerminal } from './pair-terminal';
import { employeeRole, isPosDeviceAccount, workspaceRoleLabel } from './pos-access';
import { readEmployee, scopedPos, matchesPosSession, type PosContext, type PosSession } from './pos-api';
import { classifyPosEmployee, resolvePosCapabilities, type PosCapabilities } from './pos-capabilities';
import { isCardOperationLocked } from './pos-card-storage';
import { posUseNavigationRail } from './pos-layout-metrics';
import { clearPosSession, hasActiveSaleLock, restorePosSession } from './pos-storage';
import { posTheme } from './pos-theme';
import { Notice, PosEmptyState, PosHeader, PosPage, QueryState, posError } from './pos-ui';

type Workspace = {
  owner: string;
  username: string;
  employeeRoles: readonly string[];
  signedInAt: number;
  expiresAt: string;
  employeePermissions: string[];
  scope: PosContext;
  scopeKey: string;
  capabilities: PosCapabilities;
  client: ReturnType<typeof scopedPos>;
  key: readonly unknown[];
  verified: boolean;
  isVerifying: boolean;
  sessionError: unknown;
  refreshSession: () => Promise<unknown>;
  assertReady: () => PosContext;
  end: (signOut: boolean) => Promise<void>;
};

const WorkspaceContext = createContext<Workspace | null>(null);

export function usePos() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error('POS chưa sẵn sàng.');
  return value;
}

export function usePosActivities() {
  const pos = usePos();
  return useQuery({
    queryKey: [...pos.key, 'activities'],
    queryFn: ({ signal }) => pos.client.activities(signal),
    enabled: pos.capabilities.canReadActivities,
    retry: false,
    refetchInterval: pos.verified ? 20_000 : false,
    refetchIntervalInBackground: false,
  });
}

export function usePosRequests(pos: Workspace, enabled: boolean) {
  return useQuery({
    queryKey: [...pos.key, 'requests'],
    queryFn: ({ signal }) => pos.client.requests(signal),
    enabled: enabled && pos.capabilities.canReadRequests,
    retry: false,
    refetchInterval: pos.verified ? 20_000 : false,
    refetchIntervalInBackground: false,
  });
}

export default function PosLayout() {
  const status = useAuth(state => state.status);
  const login = useAuth(state => state.session);
  const employee = login?.user;
  const pathname = usePathname();

  if (status === 'restoring') {
    return (
      <PosPage title="OceVie POS" standalone>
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
      <PosPage title="OceVie POS" standalone hideHeader>
        <PosHeader eyebrow="OCEVIE POS" title="Không thể dùng tài khoản thiết bị" />
        <PosEmptyState
          icon="lock"
          title="Đây là tài khoản thiết bị POS"
          description="Tài khoản thiết bị chỉ dùng ở bước xác thực máy POS và không thể thay thế tài khoản nhân viên. Vui lòng đăng xuất và đăng nhập bằng tài khoản nhân viên của bạn."
          actionLabel="Đăng xuất"
          onAction={() => { void authActions.logout(); }}
        />
      </PosPage>
    );
  }

  if (Platform.OS === 'web') {
    return (
      <PosPage title="OceVie POS" standalone hideHeader>
        <PosHeader eyebrow="OCEVIE POS" title="Ứng dụng vận hành trên thiết bị di động" />
        <PosEmptyState
          icon="directions_boat"
          title="Mở POS trên ứng dụng OceVie"
          description="Không gian làm việc POS được thiết kế cho ứng dụng di động để hỗ trợ quét mã, NFC và xác thực thiết bị."
          actionLabel="Đăng xuất"
          onAction={() => { void authActions.logout(); }}
        />
      </PosPage>
    );
  }

  if (!employeeRole(employee.roles)) {
    return (
      <PosPage title="OceVie POS" standalone hideHeader>
        <PosHeader eyebrow="OCEVIE POS" title="Chưa được cấp quyền POS" />
        <PosEmptyState
          icon="lock"
          title="Tài khoản chưa thuộc nhóm sử dụng POS"
          description="Tài khoản hiện tại chưa được cấp quyền truy cập không gian vận hành POS. Vui lòng liên hệ quản lý phụ trách."
          actionLabel="Đăng xuất"
          onAction={() => { void authActions.logout(); }}
        />
      </PosPage>
    );
  }

  let backend: string;
  try {
    backend = getApiUrl();
    if (!__DEV__ && !backend.startsWith('https://')) throw new Error('POS requires HTTPS');
  } catch {
    return (
      <PosPage title="OceVie POS" standalone hideHeader>
        <PosHeader eyebrow="OCEVIE POS" title="Kết nối chưa sẵn sàng" />
        <PosEmptyState
          icon="error"
          title="Kết nối POS chưa an toàn"
          description="Thiết bị chưa sử dụng kết nối bảo mật phù hợp cho vận hành POS. Liên hệ quản lý để kiểm tra cấu hình."
          actionLabel="Đăng xuất"
          onAction={() => { void authActions.logout(); }}
        />
      </PosPage>
    );
  }

  return (
    <EmployeeGate
      key={`${employee.id}:${login.signedInAt}`}
      owner={employee.id}
      signedInAt={login.signedInAt}
      backend={backend}
    />
  );
}

function EmployeeGate({ owner, signedInAt, backend }: { owner: string; signedInAt: number; backend: string }) {
  const me = useQuery({
    queryKey: ['pos-employee', backend, owner, signedInAt],
    queryFn: ({ signal }) => readEmployee(signal),
    retry: false,
  });

  if (me.isPending && !me.error && me.fetchStatus !== 'paused') {
    return (
      <PosPage title="OceVie POS" standalone hideHeader>
        <PosHeader eyebrow="OCEVIE POS" title="Đang xác minh tài khoản" subtitle="Kiểm tra trạng thái và quyền vận hành của nhân viên." />
        <View style={styles.loadingCard}>
          <Loading text="Đang xác minh tài khoản nhân viên…" />
        </View>
        <PassengerButton label="Đăng xuất" variant="text" onPress={() => { void authActions.logout(); }} />
      </PosPage>
    );
  }

  if (me.fetchStatus === 'paused' && !me.data) {
    return (
      <PosPage title="OceVie POS" standalone hideHeader>
        <PosHeader eyebrow="OCEVIE POS" title="Chưa thể kết nối" />
        <PosEmptyState
          icon="wifi_off"
          title="Mất kết nối mạng"
          description="Không thể xác minh tài khoản nhân viên lúc này. Vui lòng kiểm tra kết nối mạng và thử lại."
          actionLabel="Thử xác minh lại"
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
      <PosPage title="OceVie POS" standalone hideHeader>
        <PosHeader
          eyebrow="OCEVIE POS"
          title={expired ? 'Phiên đăng nhập đã hết hạn' : offline ? 'Mất kết nối' : 'Không thể xác minh tài khoản'}
        />
        <PosEmptyState
          icon={expired ? 'lock' : offline ? 'wifi_off' : 'error'}
          title={
            expired
              ? 'Vui lòng đăng nhập lại'
              : offline
                ? 'Không kết nối được với máy chủ'
                : 'Chưa thể kiểm tra thông tin tài khoản'
          }
          description={
            expired
              ? 'Phiên đăng nhập của bạn đã hết hạn. Đăng nhập lại để tiếp tục sử dụng POS.'
              : posError(me.error)
          }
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

  const gateState = classifyPosEmployee(owner, me.data);
  if (gateState === 'passenger-account') return <Redirect href="/home" />;

  if (gateState !== 'eligible') {
    const gateCopy: Record<
      Exclude<typeof gateState, 'eligible' | 'passenger-account'>,
      { title: string; description: string; canRetry: boolean; icon: MaterialIconName }
    > = {
      'device-account': {
        title: 'Tài khoản thiết bị không được dùng như nhân viên',
        description: 'Vui lòng đăng xuất và đăng nhập bằng tài khoản nhân viên cá nhân để bắt đầu phiên làm việc.',
        canRetry: false,
        icon: 'lock',
      },
      inactive: {
        title: 'Tài khoản không còn hoạt động',
        description: 'Tài khoản của bạn hiện đang tạm ngưng hoặc bị khóa. Vui lòng liên hệ quản lý phụ trách.',
        canRetry: false,
        icon: 'lock',
      },
      'missing-pos-access': {
        title: 'Chưa được cấp quyền sử dụng POS',
        description: 'Tài khoản của bạn chưa được cấp quyền sử dụng POS. Vui lòng liên hệ quản lý phụ trách.',
        canRetry: true,
        icon: 'lock',
      },
      'unauthorized-role': {
        title: 'Chưa được phân quyền vận hành POS',
        description: 'Vai trò hiện tại của tài khoản không thuộc phạm vi sử dụng POS. Vui lòng liên hệ quản lý phụ trách.',
        canRetry: false,
        icon: 'lock',
      },
      'owner-mismatch': {
        title: 'Phiên đăng nhập không đồng bộ',
        description: 'Thông tin phiên đăng nhập đã thay đổi. Vui lòng đăng nhập lại để đảm bảo an toàn.',
        canRetry: false,
        icon: 'error',
      },
    };

    const copy = gateCopy[gateState];
    return (
      <PosPage title="OceVie POS" standalone hideHeader>
        <PosHeader
          eyebrow="OCEVIE POS"
          title={copy.title}
          subtitle={me.data.username}
        />
        <PosEmptyState
          icon={copy.icon}
          title={copy.title}
          description={copy.description}
          actionLabel={copy.canRetry ? 'Kiểm tra lại quyền' : 'Đăng xuất'}
          onAction={() => {
            if (copy.canRetry) void me.refetch();
            else void authActions.logout();
          }}
          secondaryLabel={copy.canRetry ? 'Đăng xuất' : undefined}
          onSecondary={copy.canRetry ? () => { void authActions.logout(); } : undefined}
        />
      </PosPage>
    );
  }

  return (
    <SessionGate
      owner={owner}
      signedInAt={signedInAt}
      username={me.data.username}
      employeeRoles={me.data.roles}
      employeePermissions={me.data.effectivePermissions}
    />
  );
}

function SessionGate({
  owner,
  signedInAt,
  username,
  employeeRoles,
  employeePermissions,
}: {
  owner: string;
  signedInAt: number;
  username: string;
  employeeRoles: readonly string[];
  employeePermissions: string[];
}) {
  const [session, setSession] = useState<PosSession | null>();
  const [restoreError, setRestoreError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState<string>();

  useEffect(() => {
    let active = true;
    void restorePosSession(owner, signedInAt)
      .then(value => {
        if (!active) return;
        if (value.expired) setMessage('Phiên làm việc trước đã hết hạn. Vui lòng mở lại phiên để tiếp tục.');
        setSession(value.session);
      })
      .catch(error => {
        if (active) setRestoreError(error);
      });
    return () => {
      active = false;
    };
  }, [owner, signedInAt, attempt]);

  if (session === undefined) {
    return (
      <PosPage title="OceVie POS" standalone hideHeader>
        <PosHeader
          eyebrow="OCEVIE POS"
          title={restoreError ? 'Không thể khôi phục phiên' : 'Đang khôi phục phiên làm việc'}
          subtitle={`${username} · ${workspaceRoleLabel(employeeRoles)}`}
        />
        {restoreError ? (
          <PosEmptyState
            icon="error"
            title="Không đọc được phiên lưu trên thiết bị"
            description="Không thể truy cập dữ liệu phiên lưu cục bộ. Bạn có thể thử lại hoặc đăng xuất."
            actionLabel="Thử khôi phục lại"
            onAction={() => {
              setRestoreError(undefined);
              setAttempt(value => value + 1);
            }}
            secondaryLabel="Đăng xuất"
            onSecondary={() => { void authActions.logout(); }}
          />
        ) : (
          <View style={styles.loadingCard}>
            <Loading text="Đang kiểm tra phiên làm việc đã lưu trên thiết bị…" />
          </View>
        )}
      </PosPage>
    );
  }

  if (!session) {
    return (
      <PairTerminal
        owner={owner}
        signedInAt={signedInAt}
        username={username}
        employeePermissions={employeePermissions}
        message={message}
        onOpened={setSession}
      />
    );
  }

  return (
    <ActiveSession
      owner={owner}
      signedInAt={signedInAt}
      username={username}
      employeeRoles={employeeRoles}
      employeePermissions={employeePermissions}
      session={session}
      onEnd={note => {
        setMessage(note);
        setSession(null);
      }}
    />
  );
}

type NavItem = {
  href: PosRouteHref;
  label: string;
  icon: MaterialIconName;
};

function PosNavigationBar({
  items,
  pathname,
  rail,
  onSelect,
}: {
  items: readonly NavItem[];
  pathname: string;
  rail: boolean;
  onSelect: (href: PosRouteHref) => void;
}) {
  const insets = useSafeAreaInsets();
  if (items.length <= 1) return null;

  if (rail) {
    return (
      <View
        accessibilityRole="tablist"
        style={[
          styles.rail,
          { paddingTop: Math.max(insets.top, spacing.md), paddingBottom: Math.max(insets.bottom, spacing.md), paddingLeft: insets.left },
        ]}>
        <View style={styles.railBrand}>
          <Text style={styles.railBrandMark}>POS</Text>
        </View>
        {items.map(item => {
          const active = pathname === item.href || (item.href === '/staff-pos' && pathname === '/staff-pos/');
          return (
            <Pressable
              key={item.href}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={item.label}
              onPress={() => onSelect(item.href)}
              android_ripple={{ color: posTheme.brand.tealSoft }}
              style={({ pressed }) => [
                styles.railItem,
                active && styles.railItemActive,
                pressed && { opacity: 0.78 },
              ]}>
              <MaterialIcon
                name={item.icon}
                size={22}
                color={active ? posTheme.brand.teal : posTheme.text.secondary}
              />
              <Text
                style={[styles.railLabel, active && styles.railLabelActive]}
                numberOfLines={1}>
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
        const active = pathname === item.href || (item.href === '/staff-pos' && pathname === '/staff-pos/');
        return (
          <Pressable
            key={item.href}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={item.label}
            onPress={() => onSelect(item.href)}
            android_ripple={{ color: posTheme.brand.tealSoft }}
            style={({ pressed }) => [styles.bottomItem, pressed && { opacity: 0.75 }]}>
            <View style={[styles.bottomIndicator, active && styles.bottomIndicatorActive]}>
              <MaterialIcon
                name={item.icon}
                size={22}
                color={active ? posTheme.brand.teal : posTheme.text.secondary}
              />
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

function ActiveSession({
  owner,
  signedInAt,
  username,
  employeeRoles,
  employeePermissions,
  session,
  onEnd,
}: {
  owner: string;
  signedInAt: number;
  username: string;
  employeeRoles: readonly string[];
  employeePermissions: string[];
  session: PosSession;
  onEnd: (message?: string) => void;
}) {
  const queryClient = useQueryClient();
  const { width, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [active, setActive] = useState(AppState.currentState == null || AppState.currentState === 'active');
  const [ending, setEnding] = useState(false);
  const [expiredFlag, setExpiredFlag] = useState(false);
  const [closeError, setCloseError] = useState<unknown>();
  const closed = useRef(false);
  const reduced = useMotionPreference();
  const client = useMemo(
    () => scopedPos(owner, signedInAt, session.sessionToken),
    [owner, signedInAt, session.sessionToken],
  );
  const backend = getApiUrl();
  const key = useMemo(
    () =>
      [
        'pos',
        backend,
        owner,
        session.terminal.terminalId,
        session.terminal.areaId,
        session.cruiseId,
        signedInAt,
        session.expiresAt,
      ] as const,
    [backend, owner, signedInAt, session.terminal.terminalId, session.terminal.areaId, session.cruiseId, session.expiresAt],
  );
  const scopeKey = useMemo(
    () => `${owner}:${signedInAt}:${session.terminal.terminalId}:${session.terminal.areaId}:${session.cruiseId}:${session.expiresAt}`,
    [owner, signedInAt, session.terminal.terminalId, session.terminal.areaId, session.cruiseId, session.expiresAt],
  );

  usePosNavigationLifecycle(scopeKey);
  const nav = usePosNavigation(scopeKey);

  const query = useQuery({
    queryKey: [...key, 'context'],
    queryFn: ({ signal }) => client.context(signal),
    retry: false,
  });
  const { refetch, data, error } = query;
  const scopeChanged = !!data && !matchesPosSession(data, session);
  const denied =
    error instanceof ApiError &&
    ([401, 403, 404].includes(error.status) || error.code === 'POS_CRUISE_SELECTION_REQUIRED');

  useEffect(() => () => { queryClient.removeQueries({ queryKey: key }); }, [key, queryClient]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      setActive(state === 'active');
      if (state === 'active') void queryClient.invalidateQueries({ queryKey: key });
    });
    return () => subscription.remove();
  }, [key, queryClient]);

  useEffect(() => {
    function expire() {
      if (closed.current) return;
      closed.current = true;
      setExpiredFlag(true);
      onEnd('Phiên làm việc đã hết hạn hoặc bị thu hồi. Mở lại phiên để tiếp tục.');
      void clearPosSession(owner, signedInAt, session.sessionToken).catch(() => {});
    }
    if (scopeChanged || denied) {
      expire();
      return;
    }
    const timer = setTimeout(expire, Math.max(0, Date.parse(session.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [denied, onEnd, owner, scopeChanged, session, signedInAt]);

  const assertReady = useCallback(() => {
    const employee = useAuth.getState().session;
    const state = queryClient.getQueryState<PosContext>([...key, 'context']);
    if (
      closed.current ||
      (AppState.currentState != null && AppState.currentState !== 'active') ||
      !state?.data ||
      state.error ||
      state.isInvalidated ||
      state.fetchStatus !== 'idle' ||
      !matchesPosSession(state.data, session) ||
      Date.parse(session.expiresAt) <= Date.now() ||
      employee?.user.id !== owner ||
      employee.signedInAt !== signedInAt ||
      employee.expiresAt <= Date.now()
    ) {
      throw new ApiError('Cần xác minh lại phiên làm việc.', 409, 'POS_REVERIFY');
    }
    return state.data;
  }, [queryClient, key, owner, session, signedInAt]);

  async function end(signOut: boolean) {
    if (!signOut && (isCardOperationLocked() || hasActiveSaleLock())) {
      throw new ApiError(
        'Đang có giao dịch hoặc lệnh cấp thẻ đang xử lý. Vui lòng chờ hoàn tất trước khi kết thúc phiên.',
        409,
        'POS_SALE_BUSY',
      );
    }
    if (closed.current) throw new Error('POS session is closing');
    closed.current = true;
    setEnding(true);
    setCloseError(undefined);
    try {
      await client.close();
    } catch (closeErr) {
      if (signOut) {
        await clearPosSession(owner, signedInAt, session.sessionToken).catch(() => {});
        await authActions.logout();
        return;
      }
      closed.current = false;
      setEnding(false);
      setCloseError(closeErr);
      void refetch();
      throw closeErr;
    }
    try {
      await clearPosSession(owner, signedInAt, session.sessionToken);
    } catch {
      closed.current = false;
      setEnding(false);
      if (signOut) {
        await authActions.logout();
      } else {
        void refetch();
        const failure = new ApiError('Không xóa được phiên lưu trên thiết bị.', 409, 'POS_STORAGE');
        setCloseError(failure);
        throw failure;
      }
      return;
    }
    onEnd(undefined);
    if (signOut) await authActions.logout();
  }

  const refreshSession = useCallback(() => refetch(), [refetch]);

  const verified =
    active &&
    !error &&
    !query.isFetching &&
    query.fetchStatus === 'idle' &&
    !ending &&
    !expiredFlag &&
    !scopeChanged &&
    !denied;

  const capabilities = useMemo(
    () =>
      data
        ? resolvePosCapabilities({
            employeePermissions,
            scope: data,
            verified,
          })
        : null,
    [data, employeePermissions, verified],
  );

  const navItems = useMemo<NavItem[]>(() => {
    if (!capabilities) return [];
    const items: NavItem[] = [{ href: '/staff-pos', label: 'Tổng quan', icon: 'home' }];
    if (capabilities.canReadRequests) {
      items.push({ href: '/staff-pos/requests', label: 'Yêu cầu', icon: 'assignment_ind' });
    }
    if (capabilities.canReadServices || capabilities.canReadMenu) {
      items.push({ href: '/staff-pos/services', label: capabilities.canReadMenu && !capabilities.canReadServices ? 'Thực đơn' : 'Dịch vụ', icon: 'room_service' });
    } else if (capabilities.canSellAny) {
      items.push({ href: '/staff-pos/usage', label: 'Hạn mức', icon: 'account_balance_wallet' });
    } else if (capabilities.canIssuePassengerCard || capabilities.canLookupPassengerCard) {
      items.push({ href: '/staff-pos/scanner', label: 'Quét thẻ', icon: 'qr_code_2' });
    }
    if (capabilities.canReadActivities && items.length < 4) {
      items.push({ href: '/staff-pos/activities', label: 'Hoạt động', icon: 'explore' });
    }
    items.push({ href: '/staff-pos/session', label: 'Phiên', icon: 'person' });
    return items;
  }, [capabilities]);

  if (!data || !capabilities || denied || scopeChanged) {
    return (
      <PosPage title="Xác minh phiên POS" standalone hideHeader>
        <PosHeader
          eyebrow="OCEVIE POS"
          title="Đang xác minh phiên làm việc"
          subtitle={`${session.terminal.name} · ${username}`}
        />
        <QueryState query={query} />
        {!!closeError && <Notice tone="error">{posError(closeError)}</Notice>}
        {!denied && !scopeChanged && (
          <PassengerButton
            label="Kết thúc phiên"
            variant="text"
            loading={ending}
            onPress={() => { void end(false).catch(() => {}); }}
          />
        )}
        <PassengerButton
          label="Đăng xuất"
          variant="text"
          disabled={ending}
          onPress={() => {
            if (denied || scopeChanged) void authActions.logout();
            else void end(true).catch(() => {});
          }}
        />
      </PosPage>
    );
  }

  const useRail = posUseNavigationRail(width, fontScale, insets.left + insets.right);
  const hideNavBar = nav.pathname === '/staff-pos/scanner';

  return (
    <WorkspaceContext.Provider
      value={{
        owner,
        username,
        employeeRoles,
        signedInAt,
        expiresAt: session.expiresAt,
        employeePermissions,
        scope: data,
        scopeKey,
        capabilities,
        client,
        key,
        verified,
        isVerifying: query.isFetching,
        sessionError: closeError ?? error,
        refreshSession,
        assertReady,
        end,
      }}>
      <View style={[styles.shell, useRail && styles.shellRow]}>
        {useRail && !hideNavBar && (
          <PosNavigationBar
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
            <Stack.Screen name="index" options={{ title: 'Tổng quan', headerShown: false }} />
            <Stack.Screen name="services" options={{ title: 'Danh mục dịch vụ' }} />
            <Stack.Screen name="requests" options={{ title: 'Yêu cầu phục vụ' }} />
            <Stack.Screen name="activities" options={{ title: 'Hoạt động trên tàu' }} />
            <Stack.Screen name="usage" options={{ title: 'Ghi nhận dịch vụ' }} />
            <Stack.Screen name="scanner" options={{ title: 'Quét mã & đọc thẻ' }} />
            <Stack.Screen name="session" options={{ title: 'Phiên làm việc' }} />
          </Stack>
        </View>
        {!useRail && !hideNavBar && (
          <PosNavigationBar
            items={navItems}
            pathname={nav.pathname}
            rail={false}
            onSelect={href => { nav.navigate(href); }}
          />
        )}
      </View>
    </WorkspaceContext.Provider>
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
  shell: {
    flex: 1,
    backgroundColor: posTheme.surface.canvas,
  },
  shellRow: {
    flexDirection: 'row',
  },
  stackWrap: {
    flex: 1,
    minWidth: 0,
  },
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
    width: 48,
    height: 36,
    borderRadius: 10,
    backgroundColor: posTheme.brand.midnight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  railBrandMark: {
    color: posTheme.brand.gold,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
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
  railItemActive: {
    backgroundColor: posTheme.brand.tealSoft,
  },
  railLabel: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    color: posTheme.text.secondary,
  },
  railLabelActive: {
    color: posTheme.brand.tealDark,
    fontWeight: '700',
  },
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
  bottomIndicator: {
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 999,
  },
  bottomIndicatorActive: {
    backgroundColor: posTheme.brand.tealSoft,
  },
  bottomLabel: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    color: posTheme.text.secondary,
  },
  bottomLabelActive: {
    color: posTheme.brand.tealDark,
    fontWeight: '700',
  },
});
