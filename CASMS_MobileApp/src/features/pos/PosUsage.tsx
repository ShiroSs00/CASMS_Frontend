import { useQuery, useQueryClient } from '@tanstack/react-query';
import { uuid as nativeUuid } from 'expo';
import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerImage } from '@/components/passenger/PassengerImage';
import { Disclosure } from '@/components/passenger/PassengerUI';
import { spacing } from '@/constants/ocevie';
import { resolveServiceMedia } from '@/constants/passenger-media';
import { Choice } from '@/features/passenger-actions/PassengerActionUI';
import { usePosRefresh } from '@/hooks/use-pos-refresh';
import { ApiError } from '@/lib/api';

import { PosCardAction } from './PosCardAction';
import { usePos, usePosRequests } from './PosLayout';
import { PosPendingTransaction } from './PosPendingTransaction';
import { PosSaleReceipt } from './PosSaleReceipt';
import { derivePosSessionHealth, PosSessionStatus } from './PosSessionStatus';
import { PosStatementPanel } from './PosStatementPanel';
import { passengerReference, passengersFromRequests } from './pos-access';
import { salePrice, uuid, type Sale } from './pos-api';
import { verifySaleIntent, verifySalePreflight } from './pos-lifecycle';
import { samePosScope, usePosScopeGuard } from './pos-scope';
import {
  acquireActiveSaleLock,
  clearPendingSale,
  readPendingSale,
  releaseActiveSaleLock,
  savePendingSale,
  type PendingRecord,
  type PendingSale,
} from './pos-storage';
import { posTheme } from './pos-theme';
import {
  Field,
  Notice,
  PosColumns,
  PosEmptyState,
  PosHeader,
  PosPage,
  PosSectionHeader,
  PosStatusBadge,
  QueryState,
  posError,
  posPane,
  uncertainWrite,
  usePosConfirmation,
} from './pos-ui';
import { recoverPendingSale } from './sale-journal-contract';

function formatMoney(value: number, currency: string) {
  return `${value.toLocaleString('vi-VN', { maximumFractionDigits: 4 })} ${currency}`;
}

export function PosUsage() {
  const pos = usePos();
  const cache = useQueryClient();
  const assertScope = usePosScopeGuard();
  const params = useLocalSearchParams<{ serviceId?: string }>();

  const sellable = useMemo(
    () => pos.scope.services.filter(service => service.permissions.includes('SERVICE_SALE')),
    [pos.scope.services],
  );
  const serviceNameById = useMemo(
    () => new Map(pos.scope.services.map(item => [item.serviceId, item.name])),
    [pos.scope.services],
  );

  const paramServiceId = typeof params.serviceId === 'string' ? params.serviceId : '';
  const [selectedServiceId, setServiceId] = useState<string | null>(null);
  const serviceId =
    selectedServiceId !== null
      ? selectedServiceId
      : sellable.some(item => item.serviceId === paramServiceId)
        ? paramServiceId
        : '';

  const [account, setAccount] = useState('');
  const [passenger, setPassenger] = useState('');
  const [identified, setIdentified] = useState<{ bookingPassengerId: string; passengerName: string }>();
  const [schedule, setSchedule] = useState('');
  const [lookup, setLookup] = useState<{ account: string; passenger: string }>();
  const [receipt, setReceipt] = useState<Sale>();
  const [selectedSale, setSelectedSale] = useState('');
  const [issue, setIssue] = useState<string>();

  const service = sellable.find(item => item.serviceId === serviceId);
  const { terminalId, areaId } = pos.scope.terminal;
  const saleScope = { owner: pos.owner, terminalId, areaId, cruiseId: pos.scope.cruiseId, signedInAt: pos.signedInAt };
  const pendingKey = [...pos.key, 'pending-sale'];

  const pending = useQuery({
    queryKey: pendingKey,
    queryFn: () => readPendingSale(saleScope),
    enabled: sellable.length > 0,
    retry: false,
    staleTime: 0,
  });

  const canReadRequests = pos.capabilities.canReadRequests;
  const requests = usePosRequests(pos, sellable.length > 0);
  const passengerOptions = useMemo(
    () => (requests.error ? [] : passengersFromRequests(pos.scope.services, requests.data ?? [])),
    [pos.scope.services, requests.data, requests.error],
  );

  const statement = useQuery({
    queryKey: [...pos.key, 'statement', lookup?.account, lookup?.passenger],
    queryFn: ({ signal }) => pos.client.statement(lookup!.account, lookup!.passenger, signal),
    enabled: !!lookup && sellable.length > 0,
    retry: false,
    staleTime: 0,
  });

  const detail = useQuery({
    queryKey: [...pos.key, 'sale', selectedSale],
    queryFn: ({ signal }) => pos.client.sale(selectedSale, signal),
    enabled: !!selectedSale && sellable.length > 0,
    retry: false,
  });

  const { refreshing, onRefresh } = usePosRefresh(async () => {
    const tasks: Promise<unknown>[] = [pos.refreshSession(), pending.refetch()];
    if (canReadRequests) tasks.push(requests.refetch());
    if (lookup) tasks.push(statement.refetch());
    if (selectedSale) tasks.push(detail.refetch());
    await Promise.allSettled(tasks);
  });

  const accountId = account.trim().toLowerCase();
  const bookingPassengerId = passenger.trim().toLowerCase();
  const validPassenger = uuid.safeParse(bookingPassengerId).success;
  const validAccount = uuid.safeParse(accountId).success;
  const validIds = validPassenger && validAccount;
  const matched = lookup?.account === accountId && lookup?.passenger === bookingPassengerId;

  const recovery = pending.data?.kind === 'own' ? pending.data.sale : undefined;
  const hasBlockingPending = pending.data !== null && pending.data !== undefined;
  const canReplay = !!recovery && sellable.some(item => item.serviceId === recovery.input.serviceId);

  const budget = matched && !statement.error ? statement.data?.budget : undefined;
  const price = service?.unitPrice;
  const selectedPrice = salePrice.safeParse({ amount: price, currency: service?.currency });
  const existingRequest =
    !requests.error &&
    requests.data?.some(
      row =>
        row.serviceId === serviceId &&
        row.bookingPassengerId === bookingPassengerId &&
        ['REQUESTED', 'ACCEPTED', 'IN_PROGRESS'].includes(row.status),
    );

  const fundsIssue =
    budget &&
    service &&
    price != null &&
    price > 0 &&
    (service.currency !== budget.currency
      ? 'Đơn giá và hạn mức dùng khác loại tiền. Không tự quy đổi tiền tệ.'
      : price > budget.accountRemaining || price > budget.remainingAmount
        ? 'Hạn mức còn khả dụng không đủ cho một lượt sử dụng.'
        : undefined);

  const scheduleTrimmed = schedule.trim();
  const scheduleValid = !scheduleTrimmed || uuid.safeParse(scheduleTrimmed).success;

  const canReview =
    !!service &&
    selectedPrice.success &&
    validIds &&
    !!budget &&
    !fundsIssue &&
    !statement.isFetching &&
    pending.data === null &&
    !pending.error &&
    !pending.isFetching &&
    scheduleValid;

  const confirm = usePosConfirmation(
    () => { void pos.refreshSession(); },
    pos.verified && !pending.error && !pending.isFetching && (canReplay || canReview),
    false,
  );

  function updatePending(work: PendingRecord | null) {
    if (cache.getQueryState(pendingKey)) cache.setQueryData(pendingKey, work);
  }

  function selectPassenger(nextId: string, verifiedIdentity?: { bookingPassengerId: string; passengerName: string }) {
    setPassenger(nextId);
    setIdentified(verifiedIdentity);
    // Always clear stale account association, statement, review, and receipt when switching passenger.
    // Never delete pending sale journal.
    setAccount('');
    setLookup(undefined);
    setSelectedSale('');
    setSchedule('');
    setReceipt(undefined);
    setIssue(undefined);
  }

  function updateAccount(value: string) {
    setAccount(value);
    setLookup(undefined);
    setSelectedSale('');
    setReceipt(undefined);
  }

  async function submit(work: PendingSale) {
    if (!acquireActiveSaleLock(terminalId)) throw new ApiError('Giao dịch đang được xử lý.', 409, 'POS_SALE_BUSY');
    setIssue(undefined);
    setReceipt(undefined);
    setSelectedSale('');
    try {
      assertScope();
      const saved = await readPendingSale(saleScope).catch(() => {
        throw new ApiError('Không đọc được hồ sơ chờ.', 409, 'POS_JOURNAL');
      });
      if (saved) {
        void pending.refetch();
        throw new ApiError('Hồ sơ chờ đã thay đổi.', 409, 'POS_SALE_BUSY');
      }
      if (work.endpoint !== 'reviewed') {
        throw new ApiError('Hồ sơ cần đối soát trước khi tiếp tục.', 409, 'POS_JOURNAL');
      }
      if (!work.reviewPrice) {
        throw new ApiError(
          'Hồ sơ cũ chưa có đơn giá và loại tiền đã xác nhận. Liên hệ quản lý để đối soát; hồ sơ vẫn được giữ.',
          409,
          'POS_PRICE_CONFIRMATION_REQUIRED',
        );
      }

      const context = await pos.client.context();
      assertScope();
      if (!samePosScope(context, pos.scope)) throw new ApiError('Ngữ cảnh đã thay đổi.', 409, 'POS_REVERIFY');
      cache.setQueryData([...pos.key, 'context'], context);

      const current = context.services.find(item => item.serviceId === work.input.serviceId);
      if (!current?.permissions.includes('SERVICE_SALE')) {
        throw new ApiError('Quyền sử dụng dịch vụ đã thay đổi.', 403);
      }

      const latest = await pos.client.statement(work.input.onboardAccountId, work.input.bookingPassengerId);
      assertScope();
      cache.setQueryData([...pos.key, 'statement', work.input.onboardAccountId, work.input.bookingPassengerId], latest);
      verifySalePreflight(current, latest.budget, work.reviewPrice, false);

      // Persist the exact reviewed request before its first and only POST.
      try {
        await savePendingSale(saleScope, work);
      } catch {
        void pending.refetch();
        throw new ApiError('Không lưu được hồ sơ chờ.', 409, 'POS_JOURNAL');
      }
      updatePending({ kind: 'own', sale: work });

      let result: Sale;
      try {
        assertScope();
        result = await pos.client.recordSale(work.input, work.reviewPrice);
        verifySaleIntent(result, work.input, { terminalId, areaId, owner: pos.owner }, work.reviewPrice);
        assertScope();
      } catch (error) {
        if (error instanceof ApiError && error.code === 'POS_PRICE_CHANGED') {
          void cache.invalidateQueries({ queryKey: pos.key });
        }
        if (
          uncertainWrite(error) ||
          (error instanceof ApiError && (error.code === 'POS_REVERIFY' || error.code === 'POS_IDEMPOTENCY_CONFLICT'))
        ) {
          setIssue('Chưa xác nhận được kết quả giao dịch. Hồ sơ chờ được giữ nguyên để đối soát.');
        } else {
          try {
            await clearPendingSale(saleScope, work.input.idempotencyKey);
            updatePending(null);
          } catch {
            setIssue('Không xóa được hồ sơ chờ trên thiết bị. Liên hệ quản lý để đối soát.');
          }
        }
        throw error;
      }

      setReceipt(result);
      setServiceId('');
      setSchedule('');
      setAccount(result.onboardAccountId);
      setPassenger(result.bookingPassengerId);
      setLookup({ account: result.onboardAccountId, passenger: result.bookingPassengerId });
      try {
        await clearPendingSale(saleScope, work.input.idempotencyKey);
        updatePending(null);
      } catch {
        setIssue('Giao dịch đã được xác nhận nhưng còn hồ sơ chờ trên thiết bị. Kiểm tra lại kết quả để đối soát.');
      }
      void cache.invalidateQueries({ queryKey: pos.key });
    } finally {
      releaseActiveSaleLock(terminalId);
    }
  }

  function openReviewConfirmation() {
    if (!canReview || !service || !selectedPrice.success) return;
    const passengerDisplay =
      identified?.bookingPassengerId === bookingPassengerId
        ? identified.passengerName
        : passengerReference(bookingPassengerId, passengerOptions);
    const work: PendingSale = {
      version: 2,
      endpoint: 'reviewed',
      state: 'PENDING_VERIFICATION',
      serviceName: service.name,
      reviewPrice: selectedPrice.data,
      input: {
        serviceId,
        onboardAccountId: accountId,
        bookingPassengerId,
        quantity: 1,
        scheduleId: scheduleTrimmed || undefined,
        idempotencyKey: nativeUuid.v4(),
      },
    };
    work.originalRequest = {
      ...work.input,
      expectedUnitPrice: selectedPrice.data.amount,
      expectedCurrency: selectedPrice.data.currency,
    };

    confirm.open({
      title: 'Xác nhận giao dịch',
      description: [
        `${work.serviceName} · 1 lượt`,
        `Tổng ghi nhận: ${formatMoney(selectedPrice.data.amount, selectedPrice.data.currency)}`,
        `Hành khách: ${passengerDisplay}`,
        `Điểm phục vụ: ${pos.scope.terminal.name}`,
      ].join('\n'),
      run: () => submit(work),
    });
  }

  function reconcile(work: PendingSale) {
    confirm.open({
      title: 'Đối soát giao dịch đang chờ',
      description: `${work.serviceName}. Hệ thống sẽ đọc lại kết quả của giao dịch gốc và giữ nguyên hồ sơ chờ nếu chưa xác minh được.`,
      run: async () => {
        if (!acquireActiveSaleLock(terminalId)) throw new ApiError('Giao dịch đang được xử lý.', 409, 'POS_SALE_BUSY');
        try {
          assertScope();
          const saved = await readPendingSale(saleScope);
          assertScope();
          if (saved?.kind !== 'own' || saved.sale.input.idempotencyKey !== work.input.idempotencyKey) {
            throw new ApiError('Hồ sơ chờ đã thay đổi.', 409, 'POS_JOURNAL');
          }
          const result = await recoverPendingSale(pos.client, saved.sale, { terminalId, areaId, owner: pos.owner });
          assertScope();
          setReceipt(result);
          setIssue(undefined);
          try {
            await clearPendingSale(saleScope, saved.sale.input.idempotencyKey);
            assertScope();
            updatePending(null);
          } catch {
            setIssue('Giao dịch đã được đối soát nhưng còn hồ sơ chờ trên thiết bị. Thử lại hoặc liên hệ quản lý.');
          }
          void cache.invalidateQueries({ queryKey: pos.key });
        } catch (error) {
          setIssue(
            error instanceof ApiError && error.status === 404
              ? 'Chưa tìm thấy giao dịch gốc trên máy chủ. Hồ sơ được giữ nguyên để quản lý đối soát; chưa thể tạo giao dịch mới.'
              : 'Chưa xác minh được giao dịch gốc. Hồ sơ chờ được giữ nguyên.',
          );
          throw error;
        } finally {
          releaseActiveSaleLock(terminalId);
        }
      },
    });
  }

  const health = derivePosSessionHealth({
    verified: pos.verified,
    isFetching: pos.isVerifying,
    sessionError: pos.sessionError,
    expiresAt: pos.expiresAt,
  });

  if (!sellable.length) {
    return (
      <PosPage title="Ghi nhận dịch vụ" wide>
        <PosEmptyState
          icon="lock"
          title="Chưa có quyền ghi nhận dịch vụ mới"
          description="Điểm phục vụ hoặc tài khoản hiện tại chưa được cấp quyền ghi nhận sử dụng dịch vụ và tra cứu hạn mức."
        />
      </PosPage>
    );
  }

  const passengerDisplay =
    identified?.bookingPassengerId === bookingPassengerId
      ? identified.passengerName
      : validPassenger
        ? passengerReference(bookingPassengerId, passengerOptions)
        : null;

  const activeStep = !validPassenger ? 1 : !budget ? 2 : !service ? 3 : 4;

  return (
    <PosPage title="Ghi nhận dịch vụ" wide refresh={onRefresh} refreshing={refreshing}>
      <PosHeader
        eyebrow="GIAO DỊCH HẠN MỨC"
        title="Ghi nhận dịch vụ"
        subtitle={`${pos.scope.terminal.name} · Ghi nhận theo hạn mức nội bộ (1 lượt / giao dịch)`}
        right={<PosSessionStatus health={health} compact onDark />}
      />

      {!!pos.sessionError && (
        <Notice tone="error" retry={onRefresh}>
          {posError(pos.sessionError)}
        </Notice>
      )}

      <QueryState query={pending} />

      <PosPendingTransaction
        record={pending.data}
        canReplay={canReplay}
        verified={pos.verified}
        busy={confirm.pending || pending.isFetching}
        onReconcile={reconcile}
      />

      {!!issue && <Notice tone="warning">{issue}</Notice>}

      {receipt && (
        <PosSaleReceipt
          sale={receipt}
          serviceName={serviceNameById.get(receipt.serviceId)}
          passengerLabel={
            identified?.bookingPassengerId === receipt.bookingPassengerId
              ? identified.passengerName
              : passengerReference(receipt.bookingPassengerId, passengerOptions)
          }
          confirmed
        />
      )}

      <View style={styles.stepperRow}>
        {(
          [
            [1, '1. Hành khách'],
            [2, '2. Hạn mức'],
            [3, '3. Dịch vụ'],
            [4, '4. Xác nhận'],
          ] as const
        ).map(([stepNum, label]) => {
          const done = stepNum < activeStep;
          const current = stepNum === activeStep;
          return (
            <View
              key={stepNum}
              style={[
                styles.stepChip,
                done && styles.stepChipDone,
                current && styles.stepChipCurrent,
              ]}>
              <Text
                style={[
                  styles.stepChipText,
                  (done || current) && styles.stepChipTextActive,
                ]}
                numberOfLines={1}>
                {label}
              </Text>
            </View>
          );
        })}
      </View>

      <PosColumns>
        <View style={posPane}>
          {/* STEP 1: Passenger Identity */}
          <View style={styles.stepCard}>
            <View style={styles.stepHeader}>
              <PosSectionHeader title="Bước 1: Xác minh hành khách" />
              {validPassenger && <PosStatusBadge label="Đã chọn" tone="completed" />}
            </View>

            {pos.capabilities.canLookupPassengerCard && !confirm.pending && !confirm.isOpen && (
              <PosCardAction
                onIdentified={result => {
                  if (confirm.pending || confirm.isOpen) return;
                  selectPassenger(result.bookingPassengerId, result);
                }}
              />
            )}

            {canReadRequests && <QueryState query={requests} />}

            {passengerOptions.length > 0 && (
              <Choice
                label="Chọn từ hành khách có yêu cầu tại điểm phục vụ"
                value={bookingPassengerId}
                onChange={value => {
                  if (confirm.pending || confirm.isOpen) return;
                  selectPassenger(value);
                }}
                disabled={!pos.verified || confirm.pending || confirm.isOpen}
                items={passengerOptions}
              />
            )}

            <Disclosure title="Nhập mã hồ sơ hành khách thủ công">
              <Field
                label="Mã hồ sơ hành khách"
                value={passenger}
                onChangeText={value => {
                  if (confirm.pending || confirm.isOpen) return;
                  selectPassenger(value);
                }}
                maxLength={36}
                editable={!hasBlockingPending && !confirm.pending && !confirm.isOpen}
                placeholder="Nhập mã hồ sơ hợp lệ"
                error={passenger.trim() && !validPassenger ? 'Mã hồ sơ hành khách chưa đúng định dạng.' : undefined}
              />
            </Disclosure>

            {passengerDisplay && (
              <View style={styles.verifiedPillBox}>
                <Text style={styles.verifiedLabel}>Hành khách đang chọn</Text>
                <Text style={styles.verifiedValue}>{passengerDisplay}</Text>
              </View>
            )}
          </View>

          {/* STEP 2: Account & Allowance Verification */}
          {validPassenger && (
            <View style={styles.stepCard}>
              <View style={styles.stepHeader}>
                <PosSectionHeader title="Bước 2: Xác minh tài khoản & hạn mức" />
                {budget && <PosStatusBadge label="Đã xác minh" tone="completed" />}
              </View>

              <Field
                label="Mã tài khoản trên tàu"
                value={account}
                onChangeText={updateAccount}
                maxLength={36}
                editable={!hasBlockingPending && !confirm.pending && !confirm.isOpen}
                placeholder="Nhập mã tài khoản trên tàu để kiểm tra hạn mức"
                error={account.trim() && !validAccount ? 'Mã tài khoản trên tàu chưa đúng định dạng.' : undefined}
              />

              <PassengerButton
                label={budget ? 'Kiểm tra lại hạn mức' : 'Kiểm tra hạn mức hành khách'}
                variant={budget ? 'secondary' : 'filled'}
                disabled={!validIds || !pos.verified || confirm.pending || confirm.isOpen}
                loading={statement.isFetching}
                onPress={() => {
                  if (matched) void statement.refetch();
                  else {
                    setSelectedSale('');
                    setLookup({ account: accountId, passenger: bookingPassengerId });
                  }
                }}
              />

              {lookup && <QueryState query={statement} />}

              {budget && (
                <View style={styles.allowanceHighlight}>
                  <Text style={styles.allowanceLabel}>Hạn mức còn khả dụng của hành khách</Text>
                  <Text style={styles.allowanceValue}>
                    {formatMoney(budget.remainingAmount, budget.currency)}
                  </Text>
                  <Text style={styles.allowanceSub}>
                    Tài khoản còn khả dụng: {formatMoney(budget.accountRemaining, budget.currency)}
                  </Text>
                </View>
              )}
            </View>
          )}
        </View>

        <View style={posPane}>
          {/* STEP 3: Service Selection */}
          {budget && (
            <View style={styles.stepCard}>
              <View style={styles.stepHeader}>
                <PosSectionHeader title="Bước 3: Chọn dịch vụ (1 lượt)" />
                {service && <PosStatusBadge label={service.code} tone="active" />}
              </View>

              <View style={styles.serviceList}>
                {sellable.map(item => {
                  const selected = item.serviceId === serviceId;
                  const media = resolveServiceMedia({ id: item.serviceId, code: item.code, name: item.name });
                  return (
                    <Pressable
                      key={item.serviceId}
                      disabled={hasBlockingPending || confirm.pending || confirm.isOpen}
                      accessibilityRole="radio"
                      accessibilityState={{ selected, checked: selected }}
                      onPress={() => {
                        setServiceId(item.serviceId);
                        setSchedule('');
                      }}
                      android_ripple={{ color: posTheme.brand.tealSoft }}
                      style={({ pressed }) => [
                        styles.serviceOption,
                        selected && styles.serviceOptionSelected,
                        pressed && { opacity: 0.85 },
                      ]}>
                      <View style={styles.serviceThumb}>
                        <PassengerImage
                          media={media}
                          aspectRatio={1}
                          recyclingKey={`pos-sale-svc-${item.serviceId}`}
                          accessibilityLabel={media.alt}
                        />
                      </View>
                      <View style={styles.serviceOptionCopy}>
                        <Text style={styles.serviceOptionName} numberOfLines={2}>{item.name}</Text>
                        <Text style={styles.serviceOptionPrice}>
                          {item.unitPrice !== null && item.currency
                            ? `${formatMoney(item.unitPrice, item.currency)} · 1 lượt`
                            : 'Chưa có đơn giá hợp lệ'}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>

              {existingRequest && (
                <Notice tone="warning">
                  Hành khách đang có yêu cầu phục vụ cho dịch vụ này. Kiểm tra mục Yêu cầu phục vụ trước khi ghi nhận mới để tránh tính phí hai lần.
                </Notice>
              )}

              {!!service && (
                <Disclosure title="Mã lịch phục vụ (tùy chọn)">
                  <Field
                    label="Mã lịch phục vụ"
                    value={schedule}
                    onChangeText={setSchedule}
                    maxLength={36}
                    editable={!hasBlockingPending && !confirm.pending && !confirm.isOpen}
                    error={!scheduleValid ? 'Mã lịch phục vụ chưa đúng định dạng.' : undefined}
                  />
                </Disclosure>
              )}
            </View>
          )}

          {/* STEP 4 & 5: Sale Review & Confirm */}
          {budget && service && (
            <View style={styles.stepCard}>
              <PosSectionHeader title="Bước 4: Xem lại & xác nhận giao dịch" />

              <View style={styles.reviewBox}>
                <View style={styles.reviewRow}>
                  <Text style={styles.reviewLabel}>Hành khách</Text>
                  <Text style={styles.reviewValue}>{passengerDisplay}</Text>
                </View>
                <View style={styles.reviewRow}>
                  <Text style={styles.reviewLabel}>Dịch vụ</Text>
                  <Text style={styles.reviewValue}>{service.name}</Text>
                </View>
                <View style={styles.reviewRow}>
                  <Text style={styles.reviewLabel}>Số lượng</Text>
                  <Text style={styles.reviewValue}>1 lượt</Text>
                </View>
                <View style={styles.reviewRow}>
                  <Text style={styles.reviewLabel}>Tổng ghi nhận</Text>
                  <Text style={styles.reviewTotal}>
                    {selectedPrice.success
                      ? formatMoney(selectedPrice.data.amount, selectedPrice.data.currency)
                      : 'Chưa có giá hợp lệ'}
                  </Text>
                </View>
                <View style={styles.reviewRow}>
                  <Text style={styles.reviewLabel}>Điểm phục vụ</Text>
                  <Text style={styles.reviewValue}>{pos.scope.terminal.name}</Text>
                </View>
              </View>

              {!!fundsIssue && <Notice tone="warning">{fundsIssue}</Notice>}
              {!selectedPrice.success && (
                <Notice tone="warning">
                  Đơn giá hoặc loại tiền chưa hợp lệ để ghi nhận giao dịch. Không tự quy đổi tiền tệ.
                </Notice>
              )}

              <PassengerButton
                label="Xác nhận giao dịch"
                icon="arrow_forward"
                disabled={!canReview || !pos.verified || confirm.pending}
                onPress={openReviewConfirmation}
              />
            </View>
          )}

          {/* Statement & Transaction History */}
          {matched && statement.data && !statement.error && (
            <PosStatementPanel
              statement={statement.data}
              selectedSaleId={selectedSale}
              saleDetailQuery={detail}
              verified={pos.verified}
              serviceNameById={serviceNameById}
              onToggleSale={saleId =>
                setSelectedSale(current => (current === saleId ? '' : saleId))
              }
            />
          )}
        </View>
      </PosColumns>

      {confirm.ui}
    </PosPage>
  );
}

const styles = StyleSheet.create({
  stepperRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  stepChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: posTheme.surface.card,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
  },
  stepChipDone: {
    backgroundColor: posTheme.status.completed.background,
    borderColor: posTheme.status.completed.border,
  },
  stepChipCurrent: {
    backgroundColor: posTheme.brand.tealSoft,
    borderColor: posTheme.brand.teal,
  },
  stepChipText: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: posTheme.text.muted },
  stepChipTextActive: { color: posTheme.text.primary, fontWeight: '700' },
  stepCard: {
    backgroundColor: posTheme.surface.card,
    borderRadius: posTheme.metrics.cardRadius,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: spacing.md,
  },
  stepHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  verifiedPillBox: {
    backgroundColor: posTheme.surface.cardMuted,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: 2,
  },
  verifiedLabel: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: posTheme.text.muted },
  verifiedValue: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: posTheme.text.primary },
  allowanceHighlight: {
    backgroundColor: posTheme.status.completed.background,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: posTheme.status.completed.border,
    padding: spacing.md,
    gap: 2,
  },
  allowanceLabel: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: posTheme.status.completed.foreground },
  allowanceValue: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
    color: posTheme.text.primary,
    fontVariant: ['tabular-nums'],
  },
  allowanceSub: { fontSize: 12, lineHeight: 16, color: posTheme.text.secondary },
  serviceList: { gap: spacing.xs },
  serviceOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: posTheme.surface.border,
    backgroundColor: posTheme.surface.card,
  },
  serviceOptionSelected: {
    borderColor: posTheme.brand.teal,
    backgroundColor: '#F1F9FA',
  },
  serviceThumb: { width: 48, height: 48, borderRadius: 10, overflow: 'hidden', flexShrink: 0 },
  serviceOptionCopy: { flex: 1, minWidth: 0, gap: 2 },
  serviceOptionName: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: posTheme.text.primary },
  serviceOptionPrice: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: posTheme.brand.tealDark,
    fontVariant: ['tabular-nums'],
  },
  reviewBox: {
    backgroundColor: posTheme.surface.cardMuted,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    padding: spacing.md,
    gap: 8,
  },
  reviewRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  reviewLabel: { fontSize: 13, lineHeight: 18, color: posTheme.text.muted },
  reviewValue: {
    flex: 1,
    textAlign: 'right',
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: posTheme.text.primary,
  },
  reviewTotal: {
    flex: 1,
    textAlign: 'right',
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
    color: posTheme.brand.tealDark,
    fontVariant: ['tabular-nums'],
  },
});
