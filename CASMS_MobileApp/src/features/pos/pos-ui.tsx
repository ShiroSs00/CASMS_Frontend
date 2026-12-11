import { useFocusEffect } from 'expo-router';
import { useRef, useState, useCallback, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as SplashScreen from 'expo-splash-screen';
import Animated, { FadeIn } from 'react-native-reanimated';

import { MaterialIcon, type MaterialIconName } from '@/components/passenger/MaterialIcon';
import { OceVieBrand } from '@/components/passenger/OceVieBrand';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerSheet, ui } from '@/components/passenger/PassengerUI';
import { useMotionPreference } from '@/components/passenger/useMotionPreference';
import { Loading } from '@/features/passenger-actions/PassengerActionUI';
import { brand, contentLayout, lightTheme, spacing, statusColors } from '@/constants/ocevie';
import { motion } from '@/constants/motion';
import { ApiError } from '@/lib/api';

import { posColumns, posUseNavigationRail } from './pos-layout-metrics';
import { posTheme, type PosStatusTone } from './pos-theme';

const errors: Record<string, string> = {
  PASSENGER_CARD_CLAIM_INVALID: 'Mã nhận thẻ không hợp lệ, đã hết hạn hoặc đã dùng. Hành khách cần yêu cầu mã mới.',
  PASSENGER_CARD_ALREADY_ASSIGNED: 'Hồ sơ này đã được cấp thẻ. Tra cứu thẻ hoặc liên hệ quản lý.',
  INVALID_NFC_CARD_IDENTIFIER: 'Mã đọc từ thẻ không hợp lệ. Vui lòng đọc lại thẻ phù hợp.',
  POS_STALE_RESULT: 'Kết quả đến sau khi phiên hoặc môi trường đã thay đổi. Giữ hồ sơ chờ và đối soát trước khi thực hiện lại.',
  BENEFIT_FULFILLMENT_QUANTITY_INVALID: 'Cần phục vụ đủ toàn bộ số lượng và đúng đơn vị của quyền lợi. Không hỗ trợ phục vụ một phần ở bước này.',
  ENTITLEMENT_EXHAUSTED: 'Quyền lợi đã hết định mức. Kiểm tra hồ sơ và các yêu cầu đang xử lý.',
  SERVICE_USAGE_LIMIT_EXCEEDED: 'Số lượng sử dụng vượt định mức được hệ thống cho phép.',
  POS_AMOUNT_TOO_LARGE: 'Số tiền vượt độ chính xác được hỗ trợ. Liên hệ quản lý để kiểm tra.',
  POS_FULFILLMENT_REQUIRED: 'Nhập đúng số lượng đã phục vụ và kiểm tra đơn vị trước khi hoàn tất.',
  POS_CRUISE_SELECTION_REQUIRED: 'Có nhiều chuyến phù hợp. Chọn đúng chuyến được phân công.',
  POS_ALLOWANCE_EXCEEDED: 'Tài khoản trên tàu không còn đủ hạn mức.',
  POS_SPENDING_LIMIT_EXCEEDED: 'Hành khách không còn đủ hạn mức sử dụng.',
  POS_PASSENGER_NOT_ELIGIBLE: 'Hồ sơ hành khách hoặc tài khoản chưa đủ điều kiện ghi nhận dịch vụ.',
  POS_IDEMPOTENCY_CONFLICT: 'Giao dịch đã gắn với một nội dung khác. Liên hệ quản lý để đối soát.',
  POS_PRICE_REQUIRED: 'Dịch vụ chưa có giá hợp lệ.',
  POS_REVIEWED_PRICE_REQUIRED: 'Cần xem lại và xác nhận đơn giá trước khi bán.',
  POS_PRICE_CONFIRMATION_INVALID: 'Đơn giá xác nhận chưa hợp lệ. Tải lại danh mục và kiểm tra giao dịch.',
  POS_ALLOWANCE_NOT_ALLOCATED: 'Tài khoản trên tàu chưa được cấp hạn mức.',
  POS_ACCOUNT_CURRENCY_MISMATCH: 'Sao kê có nhiều loại tiền tệ. Liên hệ quản lý để đối soát.',
  POS_STORAGE: 'Không xóa được phiên trên thiết bị. Vui lòng thử lại.',
  POS_SALE_BUSY: 'Thiết bị đang xử lý giao dịch này. Hãy kiểm tra lại kết quả.',
  POS_REVERIFY: 'Phiên làm việc hoặc dữ liệu cần được kiểm tra lại. Hãy đóng xác nhận và tải lại trước khi thực hiện tiếp.',
  POS_JOURNAL: 'Không đọc được hồ sơ chờ trên thiết bị. Chưa gửi giao dịch này.',
  POS_DEVICE_ROLE: 'Hãy dùng tài khoản thiết bị chỉ có vai trò POS.',
  POS_DEVICE_CREDENTIALS_INVALID: 'Nhập đầy đủ tên tài khoản và mật khẩu thiết bị.',
  POS_CHOICE_REVOKED: 'Khu vực hoặc chuyến đã chọn không còn khả dụng. Vui lòng cập nhật và chọn lại.',
  POS_PRICE_CONFIRMATION_REQUIRED: 'Hồ sơ chưa có đơn giá và loại tiền đã xác nhận. Liên hệ quản lý để đối soát.',
  POS_CURRENCY_MISMATCH: 'Đơn giá và hạn mức dùng khác loại tiền. Không tự quy đổi tiền tệ.',
  POS_QUANTITY_INVALID: 'Số chỗ phải là số nguyên dương hợp lệ.',
  POS_SESSION_REQUIRED: 'Phiên làm việc chưa sẵn sàng hoặc đã hết hạn. Mở lại phiên để tiếp tục.',
  POS_CARD_IDENTITY_CHANGED: 'Hồ sơ hành khách của mã QR đã thay đổi. Vui lòng quét lại mã mới.',
  POS_CARD_IDENTITY_MISMATCH: 'Thẻ không khớp với hồ sơ hành khách đang xác nhận. Liên hệ quản lý để đối soát.',
  POS_JOURNAL_CORRUPTED: 'Hồ sơ giao dịch chờ trên thiết bị không đọc được. Liên hệ quản lý để đối soát trước khi bán mới.',
  POS_PRICE_CHANGED: 'Đơn giá hoặc phiên bản duyệt đã thay đổi. Hãy tải lại và xem lại giá mới trước khi xác nhận.',
  MENU_PRICE_NOT_APPROVED: 'Giá thực đơn của sản phẩm này chưa được phê duyệt để bán trên tàu.',
  PROGRAM_PRICE_NOT_APPROVED: 'Giá chương trình dịch vụ chưa được phê duyệt để ghi nhận.',
  SERVICE_MENU_ONLY_USE_PRODUCT_SALE: 'Dịch vụ này chỉ phục vụ qua thực đơn sản phẩm đã duyệt. Hãy chuyển sang mục Thực đơn sản phẩm để ghi nhận.',
  POS_MENU_TERMINAL_MISMATCH: 'Món hàng này không thuộc thực đơn phân công cho thiết bị hoặc khu vực hiện tại.',
  POS_STOCK_EXHAUSTED: 'Sản phẩm đã hết hàng hoặc vượt quá số lượng tồn kho còn lại.',
  POS_PRODUCT_INACTIVE: 'Sản phẩm hiện đã ngừng phục vụ.',
  POS_MENU_ITEM_DISABLED: 'Món hàng này hiện đã bị tắt trên thực đơn.',
  POS_SUPPLIER_OR_MENU_INACTIVE: 'Nhà cung cấp hoặc thực đơn hiện không còn hoạt động.',
  POS_SALE_ALREADY_REVERSED: 'Giao dịch này đã được đảo ghi nhận trước đó.',
  POS_ACCOUNT_CLOSED: 'Tài khoản trên tàu đã đóng, không thể thực hiện giao dịch hoặc hoàn trả.',
  POS_RETURN_QUANTITY_INVALID: 'Số lượng hàng trả thực tế không hợp lệ (phải từ 1 đến số lượng đã bán).',
  POS_REVERSAL_REASON_REQUIRED: 'Vui lòng nhập lý do hoàn trả (tối đa 500 ký tự).',
  POS_REVERSE_PRODUCT_ONLY: 'Chỉ giao dịch sản phẩm mới hỗ trợ thao tác hoàn trả tại điểm phục vụ.',
  TAX_CATALOG_POLICY_MISSING: 'Chưa có chính sách thuế áp dụng cho mục này. Liên hệ quản lý để kiểm tra cấu hình.',
  POS_ALLOWANCE_RECHECK: 'Cần tra lại sao kê và kiểm tra hạn mức trước khi ghi nhận.',
  SERVICE_NOT_RETAIL_ONBOARD: 'Dịch vụ này chưa được phép ghi nhận riêng trên tàu.',
  POS_INVALID_RESPONSE: 'Dữ liệu hệ thống trả về chưa hợp lệ. Hãy tải lại để kiểm tra.',
  POS_TIMEOUT: 'Yêu cầu quá thời gian. Kiểm tra kết nối rồi tải lại.',
  POS_NETWORK: 'Không kết nối được với hệ thống. Kiểm tra mạng rồi thử lại.',
  INVALID_CREDENTIALS: 'Tên đăng nhập hoặc mật khẩu thiết bị không đúng.',
  ACCOUNT_DISABLED: 'Tài khoản thiết bị đã bị khóa hoặc ngừng hoạt động.',
};

export function posError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code && errors[error.code]) return errors[error.code];
    if (error.status === 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
    if (error.status === 403) return 'Phiên, hồ sơ hoặc thao tác này nằm ngoài quyền được cấp.';
    if (error.status === 404) return 'Không tìm thấy hồ sơ trong điểm phục vụ hiện tại.';
    if (error.status === 409 || error.status === 400 || error.status === 422) {
      return 'Hệ thống từ chối thao tác ở trạng thái hiện tại. Kiểm tra dữ liệu và tải lại.';
    }
    if (error.status === 0) return error.message;
    return 'Không nhận được kết quả hợp lệ từ hệ thống. Vui lòng kiểm tra lại.';
  }
  return 'Không thể hoàn tất thao tác trên thiết bị. Vui lòng thử lại.';
}

export function Notice({
  children,
  tone = 'info',
  retry,
}: {
  children: ReactNode;
  tone?: keyof typeof statusColors;
  retry?: () => void;
}) {
  const reduced = useMotionPreference();
  const color = statusColors[tone];
  return (
    <Animated.View
      entering={reduced ? undefined : FadeIn.duration(motion.content)}
      style={[styles.notice, { backgroundColor: color.background }]}>
      <Text
        accessibilityRole={tone === 'error' ? 'alert' : undefined}
        accessibilityLiveRegion="polite"
        selectable
        style={[ui.body, { color: color.foreground }]}>
        {children}
      </Text>
      {retry && <PassengerButton label="Tải lại" variant="text" onPress={retry} />}
    </Animated.View>
  );
}

export function PosReveal({ children }: { children: ReactNode }) {
  const reduced = useMotionPreference();
  return (
    <Animated.View entering={reduced ? undefined : FadeIn.duration(motion.content)} style={styles.reveal}>
      {children}
    </Animated.View>
  );
}

export function QueryState({
  query,
  empty,
}: {
  query: { isPending: boolean; fetchStatus: 'fetching' | 'paused' | 'idle'; error: unknown; refetch: () => unknown };
  empty?: string;
}) {
  const reduced = useMotionPreference();
  if (query.fetchStatus === 'paused') return <Notice tone="warning">Đang chờ kết nối để tải dữ liệu.</Notice>;
  if (query.isPending && !query.error) {
    return (
      <View style={ui.card} accessibilityState={{ busy: true }}>
        <Animated.View
          entering={reduced ? undefined : FadeIn.duration(motion.content)}
          style={styles.skeleton}
          accessible={false}
        />
        <Loading />
      </View>
    );
  }
  if (query.error) return <Notice tone="error" retry={() => { void query.refetch(); }}>{posError(query.error)}</Notice>;
  return empty ? <Notice tone="neutral">{empty}</Notice> : null;
}

export function PosPage({
  title,
  children,
  refresh,
  refreshing = false,
  standalone = false,
  wide = false,
  hideHeader = false,
}: {
  title: string;
  children: ReactNode;
  refresh?: () => void;
  refreshing?: boolean;
  standalone?: boolean;
  wide?: boolean;
  hideHeader?: boolean;
}) {
  return (
    <SafeAreaView
      edges={standalone ? ['top', 'bottom', 'left', 'right'] : ['bottom', 'left', 'right']}
      style={styles.page}
      onLayout={() => { void SplashScreen.hideAsync().catch(() => {}); }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={[styles.content, wide && { maxWidth: contentLayout.pos }]}
          refreshControl={refresh ? <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={brand.teal} /> : undefined}>
          {standalone && !hideHeader && (
            <View style={styles.standaloneBrand}>
              <OceVieBrand />
              <Text accessibilityRole="header" style={ui.title}>{title}</Text>
            </View>
          )}
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function PosColumns({ children }: { children: ReactNode }) {
  const { width, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const horizontalInset = insets.left + insets.right;
  const sidebarWidth = posUseNavigationRail(width, fontScale, horizontalInset) ? posTheme.metrics.railWidth : 0;
  const columns = posColumns(width, fontScale, { horizontalInset, sidebarWidth });

  return (
    <View style={{ flexDirection: columns === 2 ? 'row' : 'column', alignItems: 'stretch', gap: spacing.lg }}>
      {children}
    </View>
  );
}

// Auto basis retains intrinsic height in a phone's unbounded scroll column.
// Shrink/grow share available row width without forcing a zero-height flex basis.
export const posPane = { flexGrow: 1, flexShrink: 1, flexBasis: 'auto', minWidth: 0, gap: spacing.lg } as const;

export function Field({
  label,
  error,
  helper,
  ...props
}: TextInputProps & { label: string; error?: string; helper?: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        {...props}
        accessibilityLabel={label}
        autoCapitalize={props.autoCapitalize ?? 'none'}
        accessibilityHint={error || helper || props.accessibilityHint}
        autoCorrect={false}
        placeholderTextColor={lightTheme.placeholder}
        style={[
          styles.input,
          error && { borderColor: statusColors.error.foreground },
          props.style,
        ]}
      />
      {!!(error || helper) && (
        <Text
          accessibilityLiveRegion="polite"
          style={[ui.caption, error && { color: statusColors.error.foreground }]}>
          {error || helper}
        </Text>
      )}
    </View>
  );
}

export function PosHeader({
  eyebrow = 'OCEVIE POS',
  title,
  subtitle,
  right,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  right?: ReactNode;
}) {
  return (
    <View style={styles.headerCard}>
      <View style={styles.headerTopRow}>
        <View style={styles.headerTitleCol}>
          <Text style={styles.headerEyebrow}>{eyebrow}</Text>
          <Text accessibilityRole="header" style={styles.headerTitle} numberOfLines={2}>
            {title}
          </Text>
          {!!subtitle && (
            <Text style={styles.headerSubtitle} numberOfLines={2}>
              {subtitle}
            </Text>
          )}
        </View>
        {right ? <View style={styles.headerRight}>{right}</View> : null}
      </View>
    </View>
  );
}

export function PosSectionHeader({
  title,
  actionLabel,
  onAction,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.sectionHeader}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
      {!!actionLabel && onAction && (
        <Pressable
          accessibilityRole="button"
          onPress={onAction}
          hitSlop={6}
          style={({ pressed }) => [styles.sectionAction, pressed && { opacity: 0.7 }]}>
          <Text style={styles.sectionActionText}>{actionLabel}</Text>
          <MaterialIcon name="chevron_right" size={18} color={posTheme.brand.teal} />
        </Pressable>
      )}
    </View>
  );
}

export function PosStatusBadge({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: PosStatusTone;
}) {
  const palette = posTheme.status[tone];
  return (
    <View style={[styles.statusBadge, { backgroundColor: palette.background, borderColor: palette.border }]}>
      <View style={[styles.statusDot, { backgroundColor: palette.dot }]} />
      <Text style={[styles.statusBadgeText, { color: palette.foreground }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function PosMetricCard({
  label,
  value,
  hint,
  icon,
  tone = 'neutral',
  loading = false,
  error = false,
  onPress,
}: {
  label: string;
  value?: number | string | null;
  hint?: string;
  icon: MaterialIconName;
  tone?: PosStatusTone;
  loading?: boolean;
  error?: boolean;
  onPress?: () => void;
}) {
  const palette = posTheme.status[tone];
  const displayValue = loading ? '…' : error ? '—' : value != null ? String(value) : '—';
  const displayHint = loading
    ? 'Đang tải'
    : error
      ? 'Chưa xác minh'
      : hint;

  const content = (
    <>
      <View style={styles.metricTop}>
        <View style={[styles.metricIcon, { backgroundColor: palette.background }]}>
          <MaterialIcon name={icon} size={18} color={palette.foreground} />
        </View>
        <Text style={styles.metricValue} numberOfLines={1}>
          {displayValue}
        </Text>
      </View>
      <Text style={styles.metricLabel} numberOfLines={2}>{label}</Text>
      {!!displayHint && <Text style={styles.metricHint} numberOfLines={1}>{displayHint}</Text>}
    </>
  );

  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${displayValue}`}
        onPress={onPress}
        android_ripple={{ color: posTheme.brand.tealSoft }}
        style={({ pressed }) => [styles.metricCard, pressed && styles.cardPressed]}>
        {content}
      </Pressable>
    );
  }

  return (
    <View accessibilityRole="text" accessibilityLabel={`${label}: ${displayValue}`} style={styles.metricCard}>
      {content}
    </View>
  );
}

export function PosActionTile({
  title,
  subtitle,
  icon,
  badge,
  disabled = false,
  onPress,
}: {
  title: string;
  subtitle?: string;
  icon: MaterialIconName;
  badge?: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}. ${subtitle}` : title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      android_ripple={{ color: posTheme.brand.tealSoft }}
      style={({ pressed }) => [
        styles.actionTile,
        disabled && styles.actionTileDisabled,
        pressed && !disabled && styles.cardPressed,
      ]}>
      <View style={styles.actionTileIcon}>
        <MaterialIcon name={icon} size={22} color={posTheme.brand.teal} />
      </View>
      <View style={styles.actionTileCopy}>
        <View style={styles.actionTileTitleRow}>
          <Text style={styles.actionTileTitle} numberOfLines={2}>{title}</Text>
          {!!badge && (
            <View style={styles.actionTileBadge}>
              <Text style={styles.actionTileBadgeText} numberOfLines={1}>{badge}</Text>
            </View>
          )}
        </View>
        {!!subtitle && (
          <Text style={styles.actionTileSubtitle} numberOfLines={2}>{subtitle}</Text>
        )}
      </View>
      <MaterialIcon name="chevron_right" size={20} color={posTheme.text.muted} />
    </Pressable>
  );
}

export function PosEmptyState({
  icon = 'explore',
  title,
  description,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
}: {
  icon?: MaterialIconName;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}) {
  return (
    <View style={styles.emptyCard}>
      <View style={styles.emptyIconWrap}>
        <MaterialIcon name={icon} size={26} color={posTheme.brand.navy} />
      </View>
      <Text accessibilityRole="header" style={styles.emptyTitle}>{title}</Text>
      {!!description && <Text style={styles.emptyDescription}>{description}</Text>}
      {!!actionLabel && onAction && (
        <View style={styles.emptyActions}>
          <PassengerButton label={actionLabel} onPress={onAction} />
          {!!secondaryLabel && onSecondary && (
            <PassengerButton label={secondaryLabel} variant="text" onPress={onSecondary} />
          )}
        </View>
      )}
    </View>
  );
}

export function PosSearchField({
  label,
  value,
  onChangeText,
  placeholder,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
}) {
  return (
    <View style={styles.searchWrap}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.searchBox}>
        <MaterialIcon name="search" size={18} color={posTheme.text.muted} />
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={lightTheme.placeholder}
          accessibilityLabel={label}
          autoCapitalize="none"
          autoCorrect={false}
          style={styles.searchInput}
        />
        {value.length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Xóa từ khóa tìm kiếm"
            onPress={() => onChangeText('')}
            hitSlop={8}
            style={styles.searchClear}>
            <MaterialIcon name="close" size={18} color={posTheme.text.muted} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

type Operation = {
  title: string;
  description: string;
  content?: (pending: boolean, clearFailure: () => void) => ReactNode;
  run: () => Promise<unknown>;
};

export function usePosConfirmation(after: () => void, enabled = true, showSuccess = true) {
  const [operation, setOperation] = useState<Operation | null>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [success, setSuccess] = useState(false);
  const lock = useRef(false);
  const openGuard = useRef(false);
  const generation = useRef(0);

  useFocusEffect(
    useCallback(() => {
      const ref = generation;
      return () => {
        ref.current += 1;
        if (!lock.current) {
          openGuard.current = false;
          setOperation(null);
        }
        setFailure(undefined);
        setSuccess(false);
      };
    }, []),
  );

  function closeSheet() {
    if (lock.current) return;
    openGuard.current = false;
    setOperation(null);
  }

  return {
    open(next: Operation) {
      if (lock.current || openGuard.current) return;
      openGuard.current = true;
      setFailure(undefined);
      setSuccess(false);
      setOperation(next);
    },
    isOpen: operation !== null,
    pending,
    ui: (
      <>
        {success && <Notice tone="success">Đã hoàn tất.</Notice>}
        <PassengerSheet
          visible={operation !== null}
          title={operation?.title ?? 'Xác nhận'}
          dismissible={!pending}
          onClose={closeSheet}>
          <Text style={ui.body}>{operation?.description}</Text>
          {operation?.content?.(pending, () => setFailure(undefined))}
          {!!failure && <Notice tone="error">{failure}</Notice>}
          <PassengerButton
            label="Xác nhận"
            loading={pending}
            disabled={!!failure || !enabled}
            onPress={async () => {
              if (!operation || lock.current || failure || !enabled) return;
              lock.current = true;
              setPending(true);
              const version = generation.current;
              try {
                await operation.run();
                if (version === generation.current) {
                  openGuard.current = false;
                  setOperation(null);
                  setSuccess(showSuccess);
                }
              } catch (error) {
                if (version !== generation.current) return;
                setFailure(
                  uncertainWrite(error)
                    ? 'Chưa xác nhận được kết quả. Đóng cửa sổ và kiểm tra danh sách đã tải lại trước khi thực hiện tiếp.'
                    : posError(error),
                );
              } finally {
                lock.current = false;
                setPending(false);
                if (version !== generation.current) {
                  openGuard.current = false;
                  setOperation(null);
                } else {
                  after();
                }
              }
            }}
          />
          <PassengerButton label="Quay lại" variant="text" disabled={pending} onPress={closeSheet} />
        </PassengerSheet>
      </>
    ),
  };
}

export function uncertainWrite(error: unknown) {
  return (
    !(error instanceof ApiError) ||
    [0, 408, 429].includes(error.status) ||
    error.status >= 500 ||
    (error.status >= 200 && error.status < 300)
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: posTheme.surface.canvas },
  content: { ...ui.content, gap: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.section },
  standaloneBrand: { gap: spacing.xs },
  notice: { padding: 14, borderRadius: 14, borderCurve: 'continuous', gap: 8 },
  skeleton: { width: '65%', height: 10, borderRadius: 5, backgroundColor: brand.navySoft },
  field: { gap: 6 },
  fieldLabel: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: posTheme.text.primary },
  reveal: { gap: 8 },
  input: {
    minHeight: posTheme.metrics.touchMin,
    borderWidth: 1,
    borderColor: posTheme.surface.borderStrong,
    borderRadius: posTheme.metrics.controlRadius,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 16,
    color: posTheme.text.primary,
    backgroundColor: posTheme.surface.card,
  },
  headerCard: {
    backgroundColor: posTheme.surface.headerDark,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.headerBorder,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  headerTitleCol: { flex: 1, minWidth: 180, gap: 4 },
  headerEyebrow: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    letterSpacing: 1.1,
    color: posTheme.brand.gold,
  },
  headerTitle: { fontSize: 22, lineHeight: 28, fontWeight: '700', color: posTheme.text.onDark },
  headerSubtitle: { fontSize: 13, lineHeight: 19, color: posTheme.text.onDarkMuted },
  headerRight: { alignSelf: 'flex-start' },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  sectionTitle: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: posTheme.text.primary },
  sectionAction: { flexDirection: 'row', alignItems: 'center', minHeight: 36, gap: 2 },
  sectionActionText: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: posTheme.brand.teal },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusBadgeText: { fontSize: 12, lineHeight: 16, fontWeight: '600' },
  metricCard: {
    flexGrow: 1,
    flexBasis: 136,
    backgroundColor: posTheme.surface.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: 6,
  },
  metricTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  metricIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricValue: {
    fontSize: 24,
    lineHeight: 28,
    fontWeight: '700',
    color: posTheme.text.primary,
    fontVariant: ['tabular-nums'],
  },
  metricLabel: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: posTheme.text.primary },
  metricHint: { fontSize: 12, lineHeight: 16, color: posTheme.text.muted },
  actionTile: {
    minHeight: 68,
    backgroundColor: posTheme.surface.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  actionTileDisabled: { opacity: 0.55 },
  cardPressed: { backgroundColor: posTheme.surface.pressed, borderColor: posTheme.brand.teal },
  actionTileIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: posTheme.brand.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  actionTileCopy: { flex: 1, minWidth: 0, gap: 2 },
  actionTileTitleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  actionTileTitle: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: posTheme.text.primary },
  actionTileBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: posTheme.brand.tealSoft,
  },
  actionTileBadgeText: { fontSize: 11, lineHeight: 15, fontWeight: '700', color: posTheme.brand.tealDark },
  actionTileSubtitle: { fontSize: 13, lineHeight: 18, color: posTheme.text.secondary },
  emptyCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.lg,
    gap: spacing.sm,
    alignItems: 'flex-start',
  },
  emptyIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: posTheme.surface.cardMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { fontSize: 17, lineHeight: 23, fontWeight: '700', color: posTheme.text.primary },
  emptyDescription: { fontSize: 14, lineHeight: 20, color: posTheme.text.secondary },
  emptyActions: { width: '100%', gap: spacing.xs, marginTop: spacing.xs },
  searchWrap: { gap: 6 },
  searchBox: {
    minHeight: posTheme.metrics.touchMin,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: 14,
    borderRadius: posTheme.metrics.controlRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.borderStrong,
    backgroundColor: posTheme.surface.card,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: posTheme.text.primary,
    paddingVertical: 10,
  },
  searchClear: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
