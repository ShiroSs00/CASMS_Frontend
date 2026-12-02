import { useQuery } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { ui } from '@/components/passenger/PassengerUI';
import { lightTheme, spacing, statusColors } from '@/constants/ocevie';
import { authActions, useAuth } from '@/features/auth/session-store';
import { validateLogin } from '../auth/login-model';
import { usePosRefresh } from '@/hooks/use-pos-refresh';
import { ApiError, getApiUrl } from '@/lib/api';

import { deviceCredential, openPos, readTerminals, scopedPos, type PosSession } from './pos-api';
import { savePosSession } from './pos-storage';
import { posTheme } from './pos-theme';
import {
  hasAmbiguousTerminalLabels,
  selectedTerminalChoice,
  shortRef,
  terminalChoiceKey,
  type LabeledTerminalChoice,
} from './terminal-choice';
import {
  Field,
  Notice,
  PosEmptyState,
  PosHeader,
  PosPage,
  PosSearchField,
  PosSectionHeader,
  PosStatusBadge,
  QueryState,
  posError,
} from './pos-ui';

function normalizeSearch(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .toLowerCase()
    .trim();
}

function isSameEmployeeSession(owner: string, signedInAt: number) {
  const current = useAuth.getState().session;
  return (
    useAuth.getState().status === 'authenticated' &&
    current?.user.id === owner &&
    current.signedInAt === signedInAt &&
    current.expiresAt > Date.now()
  );
}

export function PairTerminal({
  owner,
  signedInAt,
  username,
  employeePermissions,
  message,
  onOpened,
}: {
  owner: string;
  signedInAt: number;
  username: string;
  employeePermissions: string[];
  message?: string;
  onOpened: (session: PosSession) => void;
}) {
  const [step, setStep] = useState<'select' | 'verify'>('select');
  const [selection, setSelection] = useState('');
  const [search, setSearch] = useState('');
  const [legacy, setLegacy] = useState(false);
  const [deviceUser, setDeviceUser] = useState('');
  const [credential, setCredential] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string>();
  const lock = useRef(false);

  const terminals = useQuery({
    queryKey: ['pos-terminals', getApiUrl(), owner, signedInAt, [...employeePermissions].sort().join(',')],
    queryFn: ({ signal }) => readTerminals(signal, employeePermissions),
    retry: false,
    staleTime: 0,
  });

  const { refreshing: manualRefreshing, onRefresh: refreshTerminals } = usePosRefresh(async () => {
    await terminals.refetch();
  });

  const rows = useMemo<readonly LabeledTerminalChoice[]>(
    () => (terminals.error ? [] : (terminals.data ?? [])),
    [terminals.data, terminals.error],
  );
  const ambiguous = useMemo(() => hasAmbiguousTerminalLabels(rows), [rows]);
  const selected = !terminals.error ? selectedTerminalChoice(rows, selection) : undefined;
  const revokedSelection = !terminals.isFetching && !terminals.error && !!terminals.data && !!selection && !selected;

  const filteredRows = useMemo(() => {
    const q = normalizeSearch(search);
    if (!q) return rows;
    return rows.filter(row => {
      const haystack = normalizeSearch(
        `${row.name} ${row.code} ${row.areaName ?? ''} ${row.shipName ?? ''} ${row.cruiseName ?? ''}`,
      );
      return haystack.includes(q);
    });
  }, [rows, search]);

  const displayFailure =
    failure ??
    (revokedSelection ? 'Khu vực hoặc chuyến đã chọn không còn khả dụng. Vui lòng chọn lại.' : undefined);

  const credentialErrors = validateLogin({ username: deviceUser, password: credential });
  const canOpen =
    !!selected &&
    !terminals.isFetching &&
    !pending &&
    (legacy ? !!credential.trim() : !credentialErrors.username && !credentialErrors.password);

  async function open() {
    if (!canOpen || !selected || lock.current) return;
    lock.current = true;
    setPending(true);
    setFailure(undefined);

    try {
      const startBackend = getApiUrl();
      const chosenKey = terminalChoiceKey(selected);
      const proof = legacy
        ? { deviceSecret: credential.trim() }
        : await deviceCredential(deviceUser, credential);

      if (!isSameEmployeeSession(owner, signedInAt) || getApiUrl() !== startBackend) {
        throw new ApiError('Phiên nhân viên đã thay đổi.', 401);
      }

      const available = await readTerminals(undefined, employeePermissions);
      if (!isSameEmployeeSession(owner, signedInAt) || getApiUrl() !== startBackend) {
        throw new ApiError('Phiên nhân viên đã thay đổi.', 401);
      }
      if (!selectedTerminalChoice(available, chosenKey)) {
        setSelection('');
        setStep('select');
        throw new ApiError('Khu vực đã chọn không còn khả dụng. Vui lòng cập nhật và chọn lại.', 403, 'POS_CHOICE_REVOKED');
      }

      const session = await openPos(owner, signedInAt, selected.terminalId, {
        ...proof,
        shipId: selected.shipId,
        areaId: selected.areaId,
        cruiseId: selected.cruiseId,
      });

      if (!isSameEmployeeSession(owner, signedInAt) || getApiUrl() !== startBackend) {
        await scopedPos(owner, signedInAt, session.sessionToken).close().catch(() => {});
        throw new ApiError('Phiên nhân viên đã thay đổi.', 401);
      }

      try {
        await savePosSession(owner, session, signedInAt);
      } catch (error) {
        await scopedPos(owner, signedInAt, session.sessionToken).close().catch(() => {});
        throw error;
      }

      if (!isSameEmployeeSession(owner, signedInAt) || getApiUrl() !== startBackend) {
        await scopedPos(owner, signedInAt, session.sessionToken).close().catch(() => {});
        throw new ApiError('Phiên nhân viên đã thay đổi.', 401);
      }

      setDeviceUser('');
      onOpened(session);
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) {
        setSelection('');
        setStep('select');
        void terminals.refetch();
      }
      setFailure(
        error instanceof ApiError && error.status === 403 && error.code !== 'POS_CHOICE_REVOKED'
          ? 'Không mở được phiên làm việc. Kiểm tra tài khoản thiết bị, mã POS và phân công khu vực hoặc chuyến.'
          : posError(error),
      );
    } finally {
      setCredential('');
      setShowSecret(false);
      lock.current = false;
      setPending(false);
    }
  }

  const effectiveStep = step === 'verify' && selected ? 'verify' : 'select';

  return (
    <PosPage
      title="Bắt đầu phiên làm việc"
      standalone
      hideHeader
      refresh={effectiveStep === 'select' && !pending ? refreshTerminals : undefined}
      refreshing={manualRefreshing}>
      <PosHeader
        eyebrow="OCEVIE POS"
        title="Bắt đầu phiên làm việc"
        subtitle={`Nhân viên đã xác minh: ${username}`}
        right={
          <PosStatusBadge
            label={effectiveStep === 'select' ? 'Bước 1 / 2' : 'Bước 2 / 2'}
            tone="active"
          />
        }
      />

      {!!message && <Notice tone="warning">{message}</Notice>}
      {!!displayFailure && <Notice tone="error">{displayFailure}</Notice>}

      {effectiveStep === 'select' ? (
        <View style={styles.stepSection}>
          <PosSectionHeader
            title="Chọn điểm phục vụ"
            actionLabel="Cập nhật"
            onAction={() => { if (!pending) void terminals.refetch(); }}
          />

          <QueryState query={terminals} />

          {!terminals.isPending && !terminals.error && rows.length === 0 && (
            <PosEmptyState
              icon="directions_boat"
              title="Chưa có điểm phục vụ được phân công"
              description="Tài khoản của bạn hiện chưa được gắn với thiết bị POS hoặc chuyến đang hoạt động. Liên hệ quản lý để kiểm tra phân công."
              actionLabel="Kiểm tra lại danh sách"
              onAction={() => { void terminals.refetch(); }}
            />
          )}

          {!terminals.error && rows.length > 0 && (
            <>
              {rows.length >= 6 && (
                <PosSearchField
                  label="Tìm nhanh điểm phục vụ"
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Tên điểm POS, khu vực, tàu hoặc chuyến…"
                />
              )}

              {ambiguous && (
                <Notice tone="info">
                  Có nhiều điểm phục vụ trùng tên hoặc thiếu tên khu vực. Đối chiếu mã tham chiếu trên thẻ trước khi xác nhận.
                </Notice>
              )}

              <View style={styles.terminalList}>
                {filteredRows.map(row => {
                  const key = terminalChoiceKey(row);
                  const isSelected = key === selection;
                  const areaLabel = row.areaName?.trim() || `Khu vực #${shortRef(row.areaId)}`;
                  const cruiseLabel = row.cruiseName?.trim() || `Chuyến #${shortRef(row.cruiseId)}`;

                  return (
                    <Pressable
                      key={key}
                      disabled={pending || terminals.isFetching}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: isSelected, checked: isSelected }}
                      accessibilityLabel={`${row.name}, mã ${row.code}, ${areaLabel}, ${cruiseLabel}`}
                      onPress={() => {
                        setFailure(undefined);
                        setSelection(key);
                      }}
                      android_ripple={{ color: posTheme.brand.tealSoft }}
                      style={({ pressed }) => [
                        styles.terminalCard,
                        isSelected && styles.terminalCardSelected,
                        pressed && styles.terminalCardPressed,
                      ]}>
                      <View style={styles.terminalCardTop}>
                        <View style={styles.terminalTitleCol}>
                          <Text style={styles.terminalName}>{row.name}</Text>
                          <Text style={styles.terminalCode}>Mã thiết bị: {row.code}</Text>
                        </View>
                        <View style={[styles.radioOuter, isSelected && styles.radioOuterSelected]}>
                          {isSelected && <View style={styles.radioInner} />}
                        </View>
                      </View>

                      <View style={styles.terminalMetaGrid}>
                        <View style={styles.metaLine}>
                          <MaterialIcon name="explore" size={16} color={posTheme.brand.teal} />
                          <Text style={styles.metaText}>{areaLabel}</Text>
                        </View>
                        {!!row.shipName && (
                          <View style={styles.metaLine}>
                            <MaterialIcon name="directions_boat" size={16} color={posTheme.brand.teal} />
                            <Text style={styles.metaText}>{row.shipName}</Text>
                          </View>
                        )}
                        <View style={styles.metaLine}>
                          <MaterialIcon name="sailing" size={16} color={posTheme.brand.teal} />
                          <Text style={styles.metaText}>{cruiseLabel}</Text>
                        </View>
                        {ambiguous && (
                          <Text style={styles.disambigText}>
                            Tham chiếu: KV #{shortRef(row.areaId)} · Chuyến #{shortRef(row.cruiseId)}
                          </Text>
                        )}
                      </View>
                    </Pressable>
                  );
                })}
              </View>

              {filteredRows.length === 0 && (
                <Notice tone="neutral">Không có điểm phục vụ nào khớp với từ khóa tìm kiếm.</Notice>
              )}

              <PassengerButton
                label="Tiếp tục xác thực thiết bị"
                icon="arrow_forward"
                disabled={!selected || terminals.isFetching || pending}
                onPress={() => {
                  if (!selected) return;
                  setFailure(undefined);
                  setStep('verify');
                }}
              />
            </>
          )}
        </View>
      ) : (
        <View style={styles.stepSection}>
          <PosSectionHeader
            title="Xác thực thiết bị"
            actionLabel="Đổi điểm phục vụ"
            onAction={() => {
              if (pending) return;
              setFailure(undefined);
              setCredential('');
              setShowSecret(false);
              setStep('select');
            }}
          />

          {selected && (
            <View style={styles.summaryCard}>
              <View style={styles.summaryTop}>
                <Text style={styles.summaryTitle}>{selected.name}</Text>
                <PosStatusBadge label={selected.code} tone="active" />
              </View>
              <Text style={styles.summaryMeta}>
                {selected.areaName?.trim() || `Khu vực #${shortRef(selected.areaId)}`}
                {selected.shipName ? ` · ${selected.shipName}` : ''}
              </Text>
              <Text style={styles.summaryMeta}>
                {selected.cruiseName?.trim() || `Chuyến #${shortRef(selected.cruiseId)}`}
              </Text>
            </View>
          )}

          <View style={styles.formCard}>
            <Text style={styles.formHint}>
              {legacy
                ? 'Nhập mã bí mật thiết bị được cấp riêng cho điểm POS này.'
                : 'Đăng nhập bằng tài khoản thiết bị POS (không dùng tài khoản cá nhân của nhân viên).'}
            </Text>

            {!legacy && (
              <Field
                label="Tên tài khoản thiết bị"
                placeholder="Nhập tên tài khoản thiết bị"
                value={deviceUser}
                onChangeText={value => {
                  setFailure(undefined);
                  setDeviceUser(value);
                }}
                editable={!pending}
                error={deviceUser ? credentialErrors.username : undefined}
              />
            )}

            <View style={styles.passwordField}>
              <Text style={styles.fieldLabel}>
                {legacy ? 'Mã bí mật thiết bị' : 'Mật khẩu thiết bị'}
              </Text>
              <View
                style={[
                  styles.passwordWrap,
                  !legacy && credential && credentialErrors.password
                    ? { borderColor: statusColors.error.foreground }
                    : null,
                ]}>
                <TextInput
                  value={credential}
                  onChangeText={value => {
                    setFailure(undefined);
                    setCredential(value);
                  }}
                  placeholder={legacy ? 'Nhập mã bí mật thiết bị' : 'Nhập mật khẩu thiết bị'}
                  placeholderTextColor={lightTheme.placeholder}
                  secureTextEntry={!showSecret}
                  textContentType="password"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!pending}
                  maxLength={legacy ? 128 : undefined}
                  accessibilityLabel={legacy ? 'Mã bí mật thiết bị' : 'Mật khẩu thiết bị'}
                  style={styles.passwordInput}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={showSecret ? 'Ẩn mật khẩu thiết bị' : 'Hiện mật khẩu thiết bị'}
                  disabled={pending}
                  onPress={() => setShowSecret(v => !v)}
                  hitSlop={8}
                  style={styles.eyeButton}>
                  <MaterialIcon
                    name={showSecret ? 'visibility_off' : 'visibility'}
                    size={20}
                    color={posTheme.text.secondary}
                  />
                </Pressable>
              </View>
              {!legacy && credential && credentialErrors.password ? (
                <Text style={[ui.caption, { color: statusColors.error.foreground }]}>
                  {credentialErrors.password}
                </Text>
              ) : null}
            </View>

            <PassengerButton
              label="Mở phiên làm việc"
              icon="arrow_forward"
              onPress={() => { void open(); }}
              disabled={!canOpen}
              loading={pending}
            />

            <PassengerButton
              label={legacy ? 'Quay lại dùng tài khoản thiết bị' : 'Dùng mã bí mật thiết bị cũ'}
              variant="text"
              disabled={pending}
              onPress={() => {
                setCredential('');
                setShowSecret(false);
                setFailure(undefined);
                setLegacy(v => !v);
              }}
            />
          </View>
        </View>
      )}

      <View style={styles.footerRow}>
        <PassengerButton
          label="Đăng xuất"
          variant="text"
          disabled={pending}
          onPress={() => { void authActions.logout(); }}
        />
      </View>
    </PosPage>
  );
}

const styles = StyleSheet.create({
  stepSection: { gap: spacing.md },
  terminalList: { gap: spacing.sm },
  terminalCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1.5,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  terminalCardSelected: {
    borderColor: posTheme.brand.teal,
    backgroundColor: '#F1F9FA',
  },
  terminalCardPressed: {
    backgroundColor: posTheme.surface.pressed,
  },
  terminalCardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  terminalTitleCol: { flex: 1, gap: 2 },
  terminalName: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: posTheme.text.primary },
  terminalCode: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: posTheme.brand.tealDark },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: posTheme.surface.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  radioOuterSelected: { borderColor: posTheme.brand.teal },
  radioInner: { width: 10, height: 10, borderRadius: 5, backgroundColor: posTheme.brand.teal },
  terminalMetaGrid: { gap: 4 },
  metaLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metaText: { flex: 1, fontSize: 13, lineHeight: 19, color: posTheme.text.secondary },
  disambigText: { fontSize: 12, lineHeight: 16, color: posTheme.text.muted, marginTop: 2 },
  summaryCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: 4,
  },
  summaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  summaryTitle: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: posTheme.text.primary },
  summaryMeta: { fontSize: 13, lineHeight: 19, color: posTheme.text.secondary },
  formCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  formHint: { fontSize: 13, lineHeight: 19, color: posTheme.text.secondary },
  fieldLabel: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: posTheme.text.primary },
  passwordField: { gap: 6 },
  passwordWrap: {
    minHeight: posTheme.metrics.touchMin,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: posTheme.surface.borderStrong,
    borderRadius: posTheme.metrics.controlRadius,
    backgroundColor: posTheme.surface.card,
    paddingLeft: 14,
    paddingRight: 6,
  },
  passwordInput: {
    flex: 1,
    fontSize: 16,
    color: posTheme.text.primary,
    paddingVertical: 10,
  },
  eyeButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerRow: {
    alignItems: 'center',
    paddingTop: spacing.xs,
  },
});
