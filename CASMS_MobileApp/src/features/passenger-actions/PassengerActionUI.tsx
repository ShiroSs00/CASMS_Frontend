import { type ReactNode, useState } from 'react';
import { Redirect, useLocalSearchParams, usePathname } from 'expo-router';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { type PassengerTab, PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { EmptyState, PassengerSheet, ui } from '@/components/passenger/PassengerUI';
import { brand, lightTheme, statusColors } from '@/constants/ocevie';
import { usePassengerNavigation } from '@/hooks/use-passenger-navigation';
import { statusText } from './passenger-model';
import { usePassengerContext } from './passenger-hooks';
import type { SingleVoyageStatus } from './voyage-selection';
import { ApiError } from '@/lib/api';
import { MaterialIcon, type MaterialIconName } from '@/components/passenger/MaterialIcon';
import { loginLink, workspaceDestination } from '@/features/auth/workspace-navigation';
import { SessionRestoreUnavailableView } from '@/features/launch/SessionRestoreUnavailableView';

export function PageIntro({ title, description }: {
  eyebrow?: string; title: string; description?: string; icon?: MaterialIconName;
}) {
  return <View style={{ gap: 8 }}><Text accessibilityRole="header" style={ui.sectionTitle}>{title}</Text>{!!description && <Text style={ui.body}>{description}</Text>}</View>;
}
export function StatusBadge({ status }: { status: string }) {
  const key = status.toUpperCase();
  const tone = ['CONFIRMED', 'COMPLETED', 'ACTIVE', 'FULFILLED'].includes(key) ? 'success'
    : ['CANCELLED', 'REJECTED'].includes(key) ? 'error'
      : ['PENDING', 'REQUESTED', 'DRAFT'].includes(key) ? 'warning' : 'neutral';
  const colors = statusColors[tone];
  return <View style={[styles.badge, { backgroundColor: colors.background }]}><Text style={[styles.badgeText, { color: colors.foreground }]}>{statusText(status)}</Text></View>;
}

export function errorText(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
    if (error.status === 403) return 'Tài khoản chưa có quyền thực hiện thao tác hoặc hồ sơ này không thuộc bạn.';
    if (error.status === 404) return 'Thông tin này không còn khả dụng. Vui lòng tải lại.';
    if (error.status === 409) return 'Hệ thống chưa thể thực hiện thao tác ở trạng thái hiện tại. Vui lòng tải lại để kiểm tra.';
    if (error.status >= 500) return 'Chưa nhận được kết quả. Kiểm tra trạng thái trước khi gửi lại.';
    if (error.status === 0) return `${error.message} Hãy kiểm tra lại trạng thái trước khi gửi lại.`;
  }
  return error instanceof Error ? error.message : 'Không xử lý được yêu cầu. Vui lòng thử lại.';
}
export function ErrorNotice({ error, retry }: { error: unknown; retry?: () => void }) {
  if (!error || (error instanceof Error && error.name === 'AbortError')) return null;
  const message = retry && error instanceof ApiError && (error.status === 0 || error.status >= 500)
    ? error.message : errorText(error);
  return <View accessibilityLiveRegion="polite" style={styles.error}><Text selectable accessibilityRole="alert" style={styles.errorText}>{message}</Text>{retry && <PassengerButton label="Tải lại" variant="text" onPress={retry} />}</View>;
}
export function Loading({ text = 'Đang tải dữ liệu…' }: { text?: string }) { return <View accessible accessibilityLabel={text} accessibilityState={{ busy: true }} style={styles.row}><ActivityIndicator accessible={false} color={brand.teal} /><Text style={ui.body}>{text}</Text></View>; }
export function LivePage({ title, permission, children, detail = true, selected = 'services', onRefresh, refreshing = false, scroll = true }: {
  title: string; permission?: string | readonly string[]; children: ReactNode; detail?: boolean; selected?: PassengerTab;
  onRefresh?: () => void; refreshing?: boolean; scroll?: boolean;
}) {
  const context = usePassengerContext();
  const pathname = usePathname();
  const { bookingId } = useLocalSearchParams<{ bookingId?: string }>();
  if (context.auth.status === 'restore-unavailable') {
    return <SessionRestoreUnavailableView tone="light" />;
  }
  if (context.auth.status !== 'restoring' && context.auth.status !== 'authenticated') {
    return <Redirect href={loginLink(context.auth.status, pathname, bookingId)} />;
  }
  if (context.auth.session && !context.live) {
    return <Redirect href={workspaceDestination(context.auth.session.user) ?? '/loading'} />;
  }
  const content = context.auth.status === 'restoring' ? <Loading text="Đang khôi phục phiên…" /> : !context.live ? <EmptyState title="Đăng nhập tài khoản hành khách" description="Vui lòng đăng nhập tài khoản hành khách để tiếp tục." />
      : context.error ? <ErrorNotice error={context.error} retry={() => { void context.me.refetch(); }} />
        : context.me.fetchStatus === 'paused' && !context.ready ? <EmptyState title="Đang chờ kết nối" description="Kiểm tra kết nối mạng để tiếp tục xác minh tài khoản." />
          : !context.ready ? <Loading text="Đang xác minh tài khoản…" />
          : permission && !(typeof permission === 'string' ? context.can(permission) : permission.some(context.can)) ? <EmptyState title="Chưa có quyền truy cập" description="Vui lòng liên hệ đội ngũ hỗ trợ nếu bạn cần sử dụng tính năng này." /> : children;
  return <PassengerScaffold detail={detail} selected={detail ? 'account' : selected} title={title}>
    {scroll ? <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={ui.content}
      refreshControl={onRefresh && context.ready ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={brand.teal} /> : undefined}>{content}</ScrollView>
      : <View style={{ flex: 1 }}>{content}</View>}
  </PassengerScaffold>;
}
export function SingleVoyageStatusView({
  status,
  error,
  paused = false,
  routeMismatch = false,
  onRetry,
}: {
  status: SingleVoyageStatus;
  error?: unknown;
  paused?: boolean;
  routeMismatch?: boolean;
  onRetry?: () => void;
}) {
  const nav = usePassengerNavigation();
  if (routeMismatch) {
    return (
      <View style={ui.card}>
        <EmptyState
          title="Liên kết không thuộc chuyến đi hiện tại."
          description="Bạn có thể quay về trang chủ hoặc đổi sang chuyến đi phù hợp."
        />
        <PassengerButton label="Chọn chuyến đi" onPress={() => { nav.openDetail('/select-voyage'); }} />
        <PassengerButton label="Về trang chủ" variant="secondary" onPress={() => { nav.dismissToTab('/home'); }} />
      </View>
    );
  }
  if (paused) {
    return (
      <View style={ui.card}>
        <EmptyState
          title="Chưa thể kết nối. Vui lòng thử lại."
          description="Kiểm tra kết nối mạng để tải thông tin chuyến đi của bạn."
        />
        {onRetry && <PassengerButton label="Thử lại" onPress={onRetry} />}
      </View>
    );
  }
  if (status === 'resolving' || status === 'switching') {
    return <Loading text="Đang tải thông tin chuyến đi…" />;
  }
  if (status === 'selection-required') {
    return (
      <View style={ui.card}>
        <EmptyState
          title="Chọn chuyến đi của bạn"
          description="Chọn hành trình bạn muốn sử dụng để tiếp tục."
        />
        <PassengerButton label="Chọn chuyến đi" onPress={() => { nav.openDetail('/select-voyage'); }} />
      </View>
    );
  }
  if (status === 'no-voyage') {
    return (
      <View style={ui.card}>
        <EmptyState
          title="Chuyến đi của bạn chưa khả dụng."
          description="Thông tin chuyến đi sẽ hiển thị sau khi hồ sơ hành khách được xác nhận."
          action="Liên hệ hỗ trợ"
          onPress={() => { nav.openDetail('/support'); }}
        />
      </View>
    );
  }
  if (status === 'access-denied') {
    return (
      <View style={ui.card}>
        <EmptyState
          title="Chưa được cấp quyền xem chuyến đi"
          description="Tài khoản của bạn chưa được cấp quyền truy cập thông tin chuyến đi. Vui lòng liên hệ bộ phận hỗ trợ."
          action="Liên hệ hỗ trợ"
          onPress={() => { nav.openDetail('/support'); }}
        />
      </View>
    );
  }
  if (status === 'unavailable') {
    return (
      <View style={ui.card}>
        {error ? (
          <ErrorNotice error={error} retry={onRetry} />
        ) : (
          <EmptyState
            title="Chuyến đi của bạn chưa khả dụng."
            description="Không thể xác minh thông tin chuyến đi hiện tại. Vui lòng thử lại hoặc liên hệ hỗ trợ."
          />
        )}
        {!error && onRetry && <PassengerButton label="Thử lại" onPress={onRetry} />}
        <PassengerButton label="Liên hệ hỗ trợ" variant="secondary" onPress={() => { nav.openDetail('/support'); }} />
      </View>
    );
  }
  return null;
}
export function Input({ label, value, onChange, multiline = false, numeric = false, maxLength, disabled = false, email = false, phone = false, helper, error }: {
  label: string; value: string; onChange: (text: string) => void; multiline?: boolean; numeric?: boolean; maxLength?: number; disabled?: boolean; email?: boolean; phone?: boolean; helper?: string; error?: string;
}) {
  const [focused, setFocused] = useState(false);
  return <View style={{ gap: 6 }}><Text style={ui.caption}>{label}</Text><TextInput accessibilityLabel={label} accessibilityHint={error || helper} accessibilityState={{ disabled }} value={value} onChangeText={onChange} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} multiline={multiline} keyboardType={phone ? 'phone-pad' : numeric ? 'number-pad' : email ? 'email-address' : 'default'} autoCapitalize={email || phone ? 'none' : 'sentences'} autoCorrect={!email && !phone} maxLength={maxLength} editable={!disabled} style={[styles.input, focused && { borderColor: brand.teal }, error && { borderColor: statusColors.error.foreground }, multiline && { minHeight: 86, textAlignVertical: 'top' }, disabled && { opacity: .6 }]} />{!!(error || helper) && <Text accessibilityLiveRegion="polite" style={[ui.caption, error && { color: statusColors.error.foreground }]}>{error || helper}</Text>}</View>;
}
export function Choice({ label, value, items, onChange, disabled = false }: { label: string; value: string; items: { id: string; label: string }[]; onChange: (id: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const selected = items.find(i => i.id === value);
  return <View style={{ gap: 6 }}><Text style={ui.caption}>{label}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${selected?.label ?? 'Chưa chọn'}`} accessibilityState={{ disabled, expanded: open }} disabled={disabled} onPress={() => setOpen(true)} style={({ pressed }) => [styles.input, styles.choice, pressed && { borderColor: brand.teal, backgroundColor: brand.tealSoft }, disabled && { opacity: .6 }]}><Text style={[ui.body, { flex: 1, color: selected ? brand.navy : lightTheme.placeholder }]}>{selected?.label ?? 'Chọn…'}</Text><MaterialIcon name="expand_more" color={brand.teal} size={20} /></Pressable>
    <PassengerSheet visible={open} title={label} onClose={() => setOpen(false)}>
      {!items.length && <Text style={ui.body}>Chưa có lựa chọn phù hợp.</Text>}
      {items.map(item => <Pressable key={item.id} accessibilityRole="radio" accessibilityLabel={item.label} accessibilityState={{ checked: item.id === value, disabled }} disabled={disabled} onPress={() => { if (!disabled) { onChange(item.id); setOpen(false); } }} style={({ pressed }) => [styles.option, (pressed || item.id === value) && { borderColor: brand.teal, backgroundColor: brand.tealSoft }]}><Text style={[ui.body, { flex: 1, color: brand.navy }]}>{item.label}</Text><MaterialIcon name={item.id === value ? 'check_circle' : 'chevron_right'} color={brand.teal} size={22} /></Pressable>)}
    </PassengerSheet>
  </View>;
}
export function ConfirmAction({ visible, title, description, onClose, onConfirm, pending, error, children, disabled = false, dirty = false }: {
  visible: boolean; title: string; description: string; onClose: () => void; onConfirm: () => void; pending: boolean; error: unknown; children?: ReactNode; disabled?: boolean; dirty?: boolean;
}) {
  const [discarding, setDiscarding] = useState(false);
  const requestClose = () => { if (!pending) { if (dirty) setDiscarding(true); else onClose(); } };
  return <PassengerSheet visible={visible} dismissible={!pending} title={title} onClose={requestClose}>
    {discarding && dirty ? <>
      <Text accessibilityRole="alert" style={ui.body}>Bạn có thay đổi chưa gửi. Bỏ thay đổi và quay lại?</Text>
      <PassengerButton label="Tiếp tục chỉnh sửa" onPress={() => setDiscarding(false)} />
      <PassengerButton label="Bỏ thay đổi" variant="text" onPress={() => { setDiscarding(false); onClose(); }} />
    </> : <>{!!description && <Text style={ui.body}>{description}</Text>}{children}<ErrorNotice error={error} /><PassengerButton label={title} loading={pending} disabled={disabled} onPress={onConfirm} /><PassengerButton label="Quay lại" variant="text" disabled={pending} onPress={requestClose} /></>}
  </PassengerSheet>;
}
export const styles = StyleSheet.create({
  intro: { gap: 10, paddingTop: 6 },
  introTop: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 4 },
  introIcon: { width: 50, height: 50, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: brand.tealSoft },
  goldLine: { width: 40, height: 2, borderRadius: 1, backgroundColor: brand.gold },
  badge: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 },
  statusDot: { width: 5, height: 5, borderRadius: 3 },
  badgeText: { fontSize: 12, lineHeight: 18, fontWeight: '600' },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  input: { borderWidth: 1.5, borderColor: lightTheme.controlBorder, borderRadius: 12, padding: 14, minHeight: 50, color: brand.navy, backgroundColor: lightTheme.surface, fontSize: 16 },
  option: { minHeight: 56, padding: 16, borderRadius: 14, borderWidth: 1, borderColor: lightTheme.divider, flexDirection: 'row', alignItems: 'center', gap: 12 },
  error: { padding: 14, gap: 8, borderRadius: 12, backgroundColor: statusColors.error.background }, errorText: { fontSize: 14, lineHeight: 22, color: statusColors.error.foreground },
});
