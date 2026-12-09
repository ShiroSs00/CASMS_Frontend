import { useQuery, useQueryClient } from '@tanstack/react-query';
import { uuid as nativeUuid } from 'expo';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerImage } from '@/components/passenger/PassengerImage';
import { Disclosure } from '@/components/passenger/PassengerUI';
import { useMotionPreference } from '@/components/passenger/useMotionPreference';
import { motion } from '@/constants/motion';
import { controls, spacing } from '@/constants/ocevie';
import { resolveServiceMedia } from '@/constants/passenger-media';
import { Choice } from '@/features/passenger-actions/PassengerActionUI';
import { usePosRefresh } from '@/hooks/use-pos-refresh';
import { ApiError } from '@/lib/api';
import { hapticSelection, hapticSuccess } from '@/lib/haptics';

import { PosCardAction } from './PosCardAction';
import { usePos, usePosRequests } from './PosLayout';
import { PosPendingTransaction } from './PosPendingTransaction';
import { PosProductReversalSheet } from './PosProductReversalSheet';
import { PosSaleReceipt } from './PosSaleReceipt';
import { derivePosSessionHealth, PosSessionStatus } from './PosSessionStatus';
import { PosStatementPanel } from './PosStatementPanel';
import { passengerReference, passengersFromRequests } from './pos-access';
import { productReviewPrice, salePrice, uuid, type Sale, type SaleKind } from './pos-api';
import { parseProductQuantity, verifyProductSalePreflight, verifySaleIntent, verifySalePreflight } from './pos-lifecycle';
import { samePosScope, usePosScopeGuard } from './pos-scope';
import {
  acquireActiveSaleLock,
  clearPendingSale,
  readPendingReversal,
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
  PosSearchField,
  PosSectionHeader,
  PosStatusBadge,
  QueryState,
  posError,
  posPane,
  uncertainWrite,
  usePosConfirmation,
} from './pos-ui';
import { isProductPendingSale, recoverPendingSale } from './sale-journal-contract';

function formatMoney(value: number, currency: string) {
  return `${value.toLocaleString('vi-VN', { maximumFractionDigits: 4 })} ${currency}`;
}

function normalizeSearch(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .toLowerCase()
    .trim();
}

type PosStepState = 'completed' | 'current' | 'blocked' | 'upcoming';

function AnimatedPosStep({ label, state }: { label: string; state: PosStepState }) {
  const reduced = useMotionPreference();
  const emphasis = useSharedValue(state === 'current' || state === 'completed' ? 1 : 0);

  useEffect(() => {
    const target = state === 'current' || state === 'completed' ? 1 : 0;
    if (reduced) {
      cancelAnimation(emphasis);
      emphasis.set(target);
      return;
    }
    emphasis.set(
      withTiming(target, {
        duration: motion.status,
        easing: Easing.bezier(...motion.easeOut),
      }),
    );
    return () => {
      cancelAnimation(emphasis);
    };
  }, [emphasis, reduced, state]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: 0.72 + 0.28 * emphasis.get(),
    transform: [{ scale: 0.97 + 0.03 * emphasis.get() }],
  }));

  return (
    <Animated.View
      style={[
        styles.stepChip,
        state === 'completed' && styles.stepChipDone,
        state === 'current' && styles.stepChipCurrent,
        state === 'blocked' && styles.stepChipBlocked,
        animatedStyle,
      ]}>
      <Text
        style={[
          styles.stepChipText,
          (state === 'completed' || state === 'current') && styles.stepChipTextActive,
          state === 'blocked' && styles.stepChipTextBlocked,
        ]}
        numberOfLines={1}>
        {label}
      </Text>
    </Animated.View>
  );
}

export function PosUsage() {
  const pos = usePos();
  const cache = useQueryClient();
  const assertScope = usePosScopeGuard();
  const params = useLocalSearchParams<{ serviceId?: string; saleKind?: string; selectionId?: string }>();

  const canSellServices = pos.capabilities.canSellServices;
  const canSellProducts = pos.capabilities.canSellProducts;
  const canReadStatements = pos.capabilities.canReadStatements;
  const canSellAny = pos.capabilities.canSellAny;

  const sellable = useMemo(
    () => pos.scope.services.filter(service => service.permissions.includes('SERVICE_SALE')),
    [pos.scope.services],
  );
  const serviceNameById = useMemo(
    () => new Map(pos.scope.services.map(item => [item.serviceId, item.name])),
    [pos.scope.services],
  );

  const paramServiceId = typeof params.serviceId === 'string' ? params.serviceId : '';
  const paramSelectionId = typeof params.selectionId === 'string' ? params.selectionId : '';
  const paramMode: SaleKind | null =
    params.saleKind === 'PRODUCT' && canSellProducts
      ? 'PRODUCT'
      : paramServiceId && canSellServices
        ? 'SERVICE'
        : null;

  const [selectedMode, setSelectedMode] = useState<SaleKind | null>(null);
  const saleMode: SaleKind =
    selectedMode && ((selectedMode === 'PRODUCT' && canSellProducts) || (selectedMode === 'SERVICE' && canSellServices))
      ? selectedMode
      : paramMode ?? (canSellServices ? 'SERVICE' : 'PRODUCT');

  const [selectedServiceId, setServiceId] = useState<string | null>(null);
  const serviceId =
    selectedServiceId !== null
      ? selectedServiceId
      : sellable.some(item => item.serviceId === paramServiceId)
        ? paramServiceId
        : '';

  const [selectedMenuSelectionId, setSelectedMenuSelectionId] = useState<string | null>(null);
  const [menuSearch, setMenuSearch] = useState('');
  const [productQtyText, setProductQtyText] = useState('1');
  const [menuOnlyHint, setMenuOnlyHint] = useState(false);

  const [account, setAccount] = useState('');
  const [passenger, setPassenger] = useState('');
  const [identified, setIdentified] = useState<{ bookingPassengerId: string; passengerName: string }>();
  const [schedule, setSchedule] = useState('');
  const [lookup, setLookup] = useState<{ account: string; passenger: string }>();
  const [receipt, setReceipt] = useState<Sale>();
  const [selectedSale, setSelectedSale] = useState('');
  const [reversingSale, setReversingSale] = useState<Sale | null>(null);
  const [resumePendingReversal, setResumePendingReversal] = useState(false);
  const [issue, setIssue] = useState<string>();

  const service = sellable.find(item => item.serviceId === serviceId);
  const { terminalId, areaId } = pos.scope.terminal;
  const saleScope = { owner: pos.owner, terminalId, areaId, cruiseId: pos.scope.cruiseId, signedInAt: pos.signedInAt };
  const pendingKey = [...pos.key, 'pending-sale'];
  const pendingReversalKey = [...pos.key, 'pending-reversal'];

  const pending = useQuery({
    queryKey: pendingKey,
    queryFn: () => readPendingSale(saleScope),
    enabled: canSellAny,
    retry: false,
    staleTime: 0,
  });

  const pendingReversal = useQuery({
    queryKey: pendingReversalKey,
    queryFn: () => readPendingReversal(saleScope),
    enabled: canSellProducts,
    retry: false,
    staleTime: 0,
  });

  const menuQuery = useQuery({
    queryKey: [...pos.key, 'menu-items'],
    queryFn: ({ signal }) => pos.client.menuItems(signal),
    enabled: canSellProducts,
    retry: false,
  });

  const scopedMenuItems = useMemo(() => {
    if (menuQuery.error || !menuQuery.data) return [];
    const targetTerminal = terminalId.toLowerCase();
    const targetArea = areaId.toLowerCase();
    return menuQuery.data.filter(
      item =>
        item.terminalId.toLowerCase() === targetTerminal
        && item.areaId.toLowerCase() === targetArea,
    );
  }, [areaId, menuQuery.data, menuQuery.error, terminalId]);

  const filteredMenuItems = useMemo(() => {
    const q = normalizeSearch(menuSearch);
    if (!q) return scopedMenuItems;
    return scopedMenuItems.filter(item =>
      normalizeSearch(
        `${item.displayName} ${item.itemCode ?? ''} ${item.productCode ?? ''} ${item.menuCode} ${item.portionDescription ?? ''}`,
      ).includes(q),
    );
  }, [menuSearch, scopedMenuItems]);

  const activeSelectionId =
    selectedMenuSelectionId !== null
      ? selectedMenuSelectionId
      : scopedMenuItems.some(item => item.selectionId === paramSelectionId)
        ? paramSelectionId
        : '';
  const selectedMenuItem = scopedMenuItems.find(item => item.selectionId === activeSelectionId);

  const canReadRequests = pos.capabilities.canReadRequests;
  const requests = usePosRequests(pos, canSellAny);
  const passengerOptions = useMemo(
    () => (requests.error ? [] : passengersFromRequests(pos.scope.services, requests.data ?? [])),
    [pos.scope.services, requests.data, requests.error],
  );

  const statement = useQuery({
    queryKey: [...pos.key, 'statement', lookup?.account, lookup?.passenger],
    queryFn: ({ signal }) => pos.client.statement(lookup!.account, lookup!.passenger, signal),
    enabled: !!lookup && canReadStatements,
    retry: false,
    staleTime: 0,
  });

  const detail = useQuery({
    queryKey: [...pos.key, 'sale', selectedSale],
    queryFn: ({ signal }) => pos.client.sale(selectedSale, signal),
    enabled: !!selectedSale && canSellAny,
    retry: false,
  });

  const { refreshing, onRefresh } = usePosRefresh(async () => {
    const tasks: Promise<unknown>[] = [pos.refreshSession(), pending.refetch()];
    if (canSellProducts) tasks.push(menuQuery.refetch(), pendingReversal.refetch());
    if (canReadRequests) tasks.push(requests.refetch());
    if (lookup && canReadStatements) tasks.push(statement.refetch());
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
  const canReplay = !!recovery && (
    isProductPendingSale(recovery)
      ? canSellProducts
      : sellable.some(item => item.serviceId === recovery.input.serviceId)
  );

  const budget = matched && canReadStatements && !statement.error ? statement.data?.budget : undefined;
  const price = service?.unitPrice;
  const selectedPrice = salePrice.safeParse({ amount: price, currency: service?.currency });

  const productQtyCheck = parseProductQuantity(productQtyText, selectedMenuItem?.remainingStock ?? null);
  const selectedProductPrice = selectedMenuItem
    ? productReviewPrice.safeParse({
      amount: selectedMenuItem.approvedUnitPrice,
      currency: selectedMenuItem.currency,
      approvalRevision: selectedMenuItem.approvalRevision,
    })
    : null;
  const productOutOfStock = !!selectedMenuItem
    && (!selectedMenuItem.available || (selectedMenuItem.remainingStock !== null && selectedMenuItem.remainingStock <= 0));
  const productBaseSubtotal =
    selectedProductPrice?.success && productQtyCheck.quantity
      ? selectedProductPrice.data.amount * productQtyCheck.quantity
      : null;

  const existingRequest =
    saleMode === 'SERVICE'
    && !requests.error
    && requests.data?.some(
      row =>
        row.serviceId === serviceId
        && row.bookingPassengerId === bookingPassengerId
        && ['REQUESTED', 'ACCEPTED', 'IN_PROGRESS'].includes(row.status),
    );

  const fundsIssue = saleMode === 'SERVICE'
    ? (budget && service && price != null && price > 0
      ? (service.currency !== budget.currency
        ? 'Đơn giá và hạn mức dùng khác loại tiền. Không tự quy đổi tiền tệ.'
        : price > budget.accountRemaining || price > budget.remainingAmount
          ? 'Hạn mức còn khả dụng không đủ cho một lượt sử dụng.'
          : undefined)
      : undefined)
    : (budget && selectedMenuItem && selectedProductPrice?.success && productBaseSubtotal !== null
      ? (selectedProductPrice.data.currency !== budget.currency
        ? 'Đơn giá sản phẩm và hạn mức dùng khác loại tiền. Không tự quy đổi tiền tệ.'
        : productBaseSubtotal > budget.accountRemaining || productBaseSubtotal > budget.remainingAmount
          ? 'Hạn mức còn khả dụng không đủ cho tạm tính số lượng đã chọn.'
          : undefined)
      : undefined);

  const scheduleTrimmed = schedule.trim();
  const scheduleValid = !scheduleTrimmed || uuid.safeParse(scheduleTrimmed).success;

  const canReviewService =
    saleMode === 'SERVICE'
    && canSellServices
    && !!service
    && selectedPrice.success
    && validIds
    && !!budget
    && !fundsIssue
    && !statement.isFetching
    && pending.data === null
    && !pending.error
    && !pending.isFetching
    && scheduleValid;

  const canReviewProduct =
    saleMode === 'PRODUCT'
    && canSellProducts
    && canReadStatements
    && !!selectedMenuItem
    && !productOutOfStock
    && !!selectedProductPrice?.success
    && !!productQtyCheck.quantity
    && validIds
    && !!budget
    && !fundsIssue
    && !statement.isFetching
    && !menuQuery.isFetching
    && pending.data === null
    && !pending.error
    && !pending.isFetching;

  const canReview = saleMode === 'SERVICE' ? canReviewService : canReviewProduct;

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
    setMenuOnlyHint(false);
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

      if (isProductPendingSale(work)) {
        if (!context.terminal.permissions.includes('SERVICE_SALE')) {
          throw new ApiError('Thiết bị POS không còn quyền bán sản phẩm.', 403);
        }
        const freshMenu = await pos.client.menuItems();
        assertScope();
        cache.setQueryData([...pos.key, 'menu-items'], freshMenu);
        const currentItem = freshMenu.find(item => item.selectionId === work.input.menuItemSelectionId);
        const latestStatement = canReadStatements
          ? await pos.client.statement(work.input.onboardAccountId, work.input.bookingPassengerId)
          : undefined;
        assertScope();
        if (latestStatement) {
          cache.setQueryData(
            [...pos.key, 'statement', work.input.onboardAccountId, work.input.bookingPassengerId],
            latestStatement,
          );
        }
        verifyProductSalePreflight(
          currentItem,
          { terminalId, areaId },
          {
            selectionId: work.input.menuItemSelectionId,
            productId: work.productId,
            quantity: work.input.quantity,
            reviewed: work.reviewPrice,
          },
          latestStatement?.budget,
          false,
        );
      } else {
        const current = context.services.find(item => item.serviceId === work.input.serviceId);
        if (!current?.permissions.includes('SERVICE_SALE')) {
          throw new ApiError('Quyền sử dụng dịch vụ đã thay đổi.', 403);
        }
        const latest = await pos.client.statement(work.input.onboardAccountId, work.input.bookingPassengerId);
        assertScope();
        cache.setQueryData([...pos.key, 'statement', work.input.onboardAccountId, work.input.bookingPassengerId], latest);
        verifySalePreflight(current, latest.budget, work.reviewPrice, false);
      }

      // Persist the exact immutable reviewed request before its first and only POST.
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
        if (isProductPendingSale(work)) {
          result = await pos.client.recordProductSale(work.input, work.reviewPrice, work.productId);
          verifySaleIntent(result, work.input, { terminalId, areaId, owner: pos.owner }, work.reviewPrice, {
            productId: work.productId,
            approvalRevision: work.reviewPrice.approvalRevision,
          });
        } else {
          result = await pos.client.recordSale(work.input, work.reviewPrice);
          verifySaleIntent(result, work.input, { terminalId, areaId, owner: pos.owner }, work.reviewPrice);
        }
        assertScope();
      } catch (error) {
        if (error instanceof ApiError) {
          if (error.code === 'POS_PRICE_CHANGED' || error.code === 'POS_STOCK_EXHAUSTED') {
            void cache.invalidateQueries({ queryKey: pos.key });
          }
          if (error.code === 'SERVICE_MENU_ONLY_USE_PRODUCT_SALE' && canSellProducts) {
            setMenuOnlyHint(true);
          }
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
      try {
        assertScope();
        hapticSuccess();
      } catch {
        // Scope changed; suppress obsolete tactile feedback.
      }
      if (isProductPendingSale(work)) {
        setSelectedMenuSelectionId('');
        setProductQtyText('1');
      } else {
        setServiceId('');
        setSchedule('');
      }
      setAccount(result.onboardAccountId);
      setPassenger(result.bookingPassengerId);
      if (canReadStatements) {
        setLookup({ account: result.onboardAccountId, passenger: result.bookingPassengerId });
      }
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
    if (!canReview) return;
    const passengerDisplayName =
      identified?.bookingPassengerId === bookingPassengerId
        ? identified.passengerName
        : passengerReference(bookingPassengerId, passengerOptions);

    if (saleMode === 'PRODUCT') {
      if (!selectedMenuItem || !selectedProductPrice?.success || !productQtyCheck.quantity || productBaseSubtotal === null) return;
      const quantity = productQtyCheck.quantity;
      const key = nativeUuid.v4();
      const input = {
        saleKind: 'PRODUCT' as const,
        menuItemSelectionId: selectedMenuItem.selectionId,
        bookingPassengerId,
        onboardAccountId: accountId,
        quantity,
        idempotencyKey: key,
      };
      const work: PendingSale = {
        version: 3,
        endpoint: 'reviewed',
        state: 'PENDING_VERIFICATION',
        saleKind: 'PRODUCT',
        productId: selectedMenuItem.productId,
        serviceName: selectedMenuItem.displayName,
        unitCode: selectedMenuItem.unitCode,
        taxIncluded: selectedMenuItem.taxIncluded,
        reviewPrice: selectedProductPrice.data,
        input,
        originalRequest: {
          ...input,
          reviewedUnitPrice: selectedProductPrice.data.amount,
          expectedCurrency: selectedProductPrice.data.currency,
          expectedApprovalRevision: selectedProductPrice.data.approvalRevision,
        },
      };
      const unitSuffix = selectedMenuItem.unitCode ? ` ${selectedMenuItem.unitCode}` : '';
      confirm.open({
        title: 'Xác nhận bán sản phẩm',
        description: [
          `${selectedMenuItem.displayName} · ${quantity}${unitSuffix}`,
          `Đơn giá duyệt: ${formatMoney(selectedProductPrice.data.amount, selectedProductPrice.data.currency)} (phiên bản #${selectedProductPrice.data.approvalRevision})`,
          selectedMenuItem.taxIncluded
            ? `Tạm tính (đã gồm thuế): ${formatMoney(productBaseSubtotal, selectedProductPrice.data.currency)}`
            : `Tạm tính trước thuế: ${formatMoney(productBaseSubtotal, selectedProductPrice.data.currency)} (tổng cuối cùng sẽ bao gồm thuế do hệ thống tính)`,
          `Hành khách: ${passengerDisplayName}`,
          `Điểm phục vụ: ${pos.scope.terminal.name}`,
        ].join('\n'),
        run: () => submit(work),
      });
      return;
    }

    if (!service || !selectedPrice.success) return;
    const work: PendingSale = {
      version: 2,
      endpoint: 'reviewed',
      state: 'PENDING_VERIFICATION',
      saleKind: 'SERVICE',
      serviceName: service.name,
      reviewPrice: selectedPrice.data,
      input: {
        saleKind: 'SERVICE',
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
      title: 'Xác nhận giao dịch dịch vụ',
      description: [
        `${work.serviceName} · 1 lượt`,
        `Đơn giá duyệt: ${formatMoney(selectedPrice.data.amount, selectedPrice.data.currency)} (tổng cuối cùng có thể bao gồm thuế áp dụng)`,
        `Hành khách: ${passengerDisplayName}`,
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

  if (!canSellAny) {
    return (
      <PosPage title="Ghi nhận sử dụng & bán hàng" wide>
        <PosEmptyState
          icon="lock"
          title="Chưa có quyền ghi nhận sử dụng hoặc bán hàng"
          description="Điểm phục vụ hoặc tài khoản hiện tại chưa được cấp quyền ghi nhận dịch vụ hoặc bán sản phẩm."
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

  const hasChosenItem = saleMode === 'SERVICE' ? !!service : !!selectedMenuItem;
  const step3Ready = hasChosenItem && canReview;
  const activeStep = !validPassenger ? 1 : !budget ? 2 : !step3Ready ? 3 : 4;

  return (
    <PosPage title="Ghi nhận sử dụng & bán hàng" wide refresh={onRefresh} refreshing={refreshing}>
      <PosHeader
        eyebrow="GIAO DỊCH HẠN MỨC"
        title="Ghi nhận sử dụng & bán hàng"
        subtitle={`${pos.scope.terminal.name} · Ghi nhận vào hạn mức nội bộ trên tàu`}
        right={<PosSessionStatus health={health} compact onDark />}
      />

      {!!pos.sessionError && (
        <Notice tone="error" retry={onRefresh}>
          {posError(pos.sessionError)}
        </Notice>
      )}

      {canSellServices && canSellProducts && (
        <View style={styles.modeRow}>
          {(
            [
              ['SERVICE', 'Dịch vụ (1 lượt)'],
              ['PRODUCT', 'Sản phẩm thực đơn'],
            ] as const
          ).map(([mode, label]) => {
            const active = saleMode === mode;
            return (
              <Pressable
                key={mode}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                disabled={confirm.pending || confirm.isOpen}
                onPress={() => {
                  if (!active) hapticSelection();
                  setSelectedMode(mode);
                  setMenuOnlyHint(false);
                }}
                style={[styles.modeChip, active && styles.modeChipActive]}>
                <Text style={[styles.modeChipText, active && styles.modeChipTextActive]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {menuOnlyHint && canSellProducts && saleMode === 'SERVICE' && (
        <Notice tone="warning">
          Dịch vụ vừa chọn chỉ bán qua thực đơn sản phẩm đã duyệt. Bạn có thể chuyển sang tab Sản phẩm thực đơn để chọn món phù hợp.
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

      {pendingReversal.data?.kind === 'blocked' && (
        <Notice tone="warning">
          Thiết bị còn một hồ sơ hoàn trả sản phẩm đang chờ đối soát thuộc phiên hoặc nhân viên khác. Cần người thực hiện hoặc quản lý đối soát trước.
        </Notice>
      )}
      {pendingReversal.data?.kind === 'corrupted' && (
        <Notice tone="error">
          Hồ sơ hoàn trả sản phẩm lưu trên thiết bị không đọc được. Liên hệ quản lý để đối soát trước khi hoàn trả mới.
        </Notice>
      )}
      {pendingReversal.data?.kind === 'own' && (
        <Notice tone="warning">
          {`Còn hồ sơ hoàn trả sản phẩm "${pendingReversal.data.reversal.originalSale.displayName ?? 'Sản phẩm thực đơn'}" đang chờ xác minh kết quả.`}
          {' '}
        </Notice>
      )}
      {pendingReversal.data?.kind === 'own' && (
        <PassengerButton
          compact
          label="Mở đối soát hồ sơ hoàn trả đang chờ"
          variant="secondary"
          disabled={!pos.verified}
          onPress={() => {
            setReversingSale(null);
            setResumePendingReversal(true);
          }}
        />
      )}

      {!!issue && <Notice tone="warning">{issue}</Notice>}

      {receipt && (
        <PosSaleReceipt
          sale={receipt}
          serviceName={receipt.serviceId ? serviceNameById.get(receipt.serviceId) : undefined}
          passengerLabel={
            identified?.bookingPassengerId === receipt.bookingPassengerId
              ? identified.passengerName
              : passengerReference(receipt.bookingPassengerId, passengerOptions)
          }
          confirmed
          canReverse={canSellProducts}
          verified={pos.verified}
          onReverse={setReversingSale}
        />
      )}

      <View style={styles.stepperRow}>
        {(
          [
            [1, '1. Hành khách'],
            [2, '2. Hạn mức'],
            [3, saleMode === 'PRODUCT' ? '3. Sản phẩm' : '3. Dịch vụ'],
            [4, '4. Xác nhận'],
          ] as const
        ).map(([stepNum, label]) => {
          const stepState: PosStepState =
            hasBlockingPending && stepNum === activeStep
              ? 'blocked'
              : stepNum < activeStep
                ? 'completed'
                : stepNum === activeStep
                  ? 'current'
                  : 'upcoming';
          return <AnimatedPosStep key={stepNum} label={label} state={stepState} />;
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

              {!canReadStatements ? (
                <Notice tone="warning">
                  Thiết bị POS hiện chỉ có quyền bán sản phẩm nhưng chưa có dịch vụ được cấp quyền SERVICE_SALE để tra cứu sao kê hạn mức hành khách theo hợp đồng máy chủ hiện tại. Không thể bỏ qua bước xác minh hạn mức; liên hệ quản lý để cấu hình quyền tra cứu sao kê.
                </Notice>
              ) : (
                <>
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
                </>
              )}
            </View>
          )}
        </View>

        <View style={posPane}>
          {/* STEP 3: Service or Product Selection */}
          {budget && saleMode === 'SERVICE' && canSellServices && (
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
                        setMenuOnlyHint(false);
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

          {budget && saleMode === 'PRODUCT' && canSellProducts && (
            <View style={styles.stepCard}>
              <View style={styles.stepHeader}>
                <PosSectionHeader title="Bước 3: Chọn sản phẩm & số lượng" />
                {selectedMenuItem && (
                  <PosStatusBadge
                    label={selectedMenuItem.remainingStock !== null ? `Còn ${selectedMenuItem.remainingStock}` : 'Còn hàng'}
                    tone={productOutOfStock ? 'error' : 'active'}
                  />
                )}
              </View>

              <PosSearchField
                label="Tìm sản phẩm thực đơn"
                value={menuSearch}
                onChangeText={setMenuSearch}
                placeholder="Tên sản phẩm, mã món…"
              />

              <QueryState query={menuQuery} />

              {!menuQuery.isPending && !menuQuery.error && filteredMenuItems.length === 0 && (
                <Notice tone="neutral">
                  {menuSearch
                    ? 'Không tìm thấy sản phẩm khớp từ khóa tìm kiếm.'
                    : 'Điểm phục vụ này hiện chưa có sản phẩm nào trong thực đơn được phê duyệt.'}
                </Notice>
              )}

              {filteredMenuItems.length > 0 && (
                <View style={styles.serviceList}>
                  {filteredMenuItems.map(item => {
                    const selected = item.selectionId === activeSelectionId;
                    const outOfStock = !item.available || (item.remainingStock !== null && item.remainingStock <= 0);
                    return (
                      <Pressable
                        key={item.selectionId}
                        disabled={outOfStock || hasBlockingPending || confirm.pending || confirm.isOpen}
                        accessibilityRole="radio"
                        accessibilityState={{ selected, checked: selected, disabled: outOfStock }}
                        onPress={() => {
                          setSelectedMenuSelectionId(item.selectionId);
                          setProductQtyText('1');
                        }}
                        android_ripple={{ color: posTheme.brand.tealSoft }}
                        style={({ pressed }) => [
                          styles.serviceOption,
                          selected && styles.serviceOptionSelected,
                          outOfStock && { opacity: 0.55 },
                          pressed && { opacity: 0.85 },
                        ]}>
                        <View style={styles.serviceOptionCopy}>
                          <Text style={styles.serviceOptionName} numberOfLines={2}>{item.displayName}</Text>
                          {!!item.portionDescription && (
                            <Text style={styles.productSub} numberOfLines={1}>{item.portionDescription}</Text>
                          )}
                          <Text style={styles.serviceOptionPrice}>
                            {formatMoney(item.approvedUnitPrice, item.currency)}
                            {item.unitCode ? ` / ${item.unitCode}` : ''}
                            {' · '}
                            {item.taxIncluded ? 'Đã gồm thuế' : 'Chưa gồm thuế'}
                          </Text>
                        </View>
                        <PosStatusBadge
                          label={
                            outOfStock
                              ? 'Hết hàng'
                              : item.remainingStock !== null
                                ? `Còn ${item.remainingStock}`
                                : 'Còn hàng'
                          }
                          tone={outOfStock ? 'error' : 'completed'}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              )}

              {selectedMenuItem && !productOutOfStock && (
                <View style={styles.qtyRow}>
                  <View style={styles.qtyFieldWrap}>
                    <Field
                      label={`Số lượng${selectedMenuItem.unitCode ? ` (${selectedMenuItem.unitCode})` : ''}`}
                      value={productQtyText}
                      keyboardType="number-pad"
                      maxLength={3}
                      editable={!hasBlockingPending && !confirm.pending && !confirm.isOpen}
                      onChangeText={setProductQtyText}
                      error={productQtyCheck.error}
                    />
                  </View>
                  <View style={styles.qtyButtons}>
                    <PassengerButton
                      compact
                      label="−"
                      accessibilityLabel="Giảm số lượng sản phẩm"
                      variant="secondary"
                      disabled={
                        hasBlockingPending || confirm.pending || confirm.isOpen
                        || !productQtyCheck.quantity || productQtyCheck.quantity <= 1
                      }
                      onPress={() => {
                        const next = Math.max(1, (productQtyCheck.quantity ?? 1) - 1);
                        setProductQtyText(String(next));
                      }}
                    />
                    <PassengerButton
                      compact
                      label="+"
                      accessibilityLabel="Tăng số lượng sản phẩm"
                      variant="secondary"
                      disabled={
                        hasBlockingPending || confirm.pending || confirm.isOpen
                        || (productQtyCheck.quantity ?? 0) >= Math.min(500, selectedMenuItem.remainingStock ?? 500)
                      }
                      onPress={() => {
                        const maxQty = Math.min(500, selectedMenuItem.remainingStock ?? 500);
                        const next = Math.min(maxQty, (productQtyCheck.quantity ?? 0) + 1);
                        setProductQtyText(String(next));
                      }}
                    />
                  </View>
                </View>
              )}
            </View>
          )}

          {/* STEP 4: Sale Review & Confirm */}
          {budget && ((saleMode === 'SERVICE' && service) || (saleMode === 'PRODUCT' && selectedMenuItem)) && (
            <View style={styles.stepCard}>
              <PosSectionHeader title="Bước 4: Xem lại & xác nhận giao dịch" />

              {saleMode === 'SERVICE' && service ? (
                <View style={styles.reviewBox}>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Hành khách</Text>
                    <Text style={styles.reviewValue}>{passengerDisplay}</Text>
                  </View>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Hạn mức còn lại</Text>
                    <Text style={styles.reviewValue}>{formatMoney(budget.remainingAmount, budget.currency)}</Text>
                  </View>
                  <View style={styles.reviewDivider} />
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Dịch vụ</Text>
                    <Text style={styles.reviewValue}>{service.name}</Text>
                  </View>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Số lượng</Text>
                    <Text style={styles.reviewValue}>1 lượt</Text>
                  </View>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Đơn giá duyệt</Text>
                    <Text style={styles.reviewTotal}>
                      {selectedPrice.success
                        ? formatMoney(selectedPrice.data.amount, selectedPrice.data.currency)
                        : 'Chưa có giá hợp lệ'}
                    </Text>
                  </View>
                  <View style={styles.reviewDivider} />
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Điểm phục vụ</Text>
                    <Text style={styles.reviewValue}>{pos.scope.terminal.name}</Text>
                  </View>
                </View>
              ) : selectedMenuItem ? (
                <View style={styles.reviewBox}>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Hành khách</Text>
                    <Text style={styles.reviewValue}>{passengerDisplay}</Text>
                  </View>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Hạn mức còn lại</Text>
                    <Text style={styles.reviewValue}>{formatMoney(budget.remainingAmount, budget.currency)}</Text>
                  </View>
                  <View style={styles.reviewDivider} />
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Sản phẩm</Text>
                    <Text style={styles.reviewValue}>{selectedMenuItem.displayName}</Text>
                  </View>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Số lượng</Text>
                    <Text style={styles.reviewValue}>
                      {productQtyCheck.quantity ?? '—'}
                      {selectedMenuItem.unitCode ? ` ${selectedMenuItem.unitCode}` : ''}
                    </Text>
                  </View>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Đơn giá duyệt</Text>
                    <Text style={styles.reviewValue}>
                      {formatMoney(selectedMenuItem.approvedUnitPrice, selectedMenuItem.currency)}
                    </Text>
                  </View>
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>
                      {selectedMenuItem.taxIncluded ? 'Tạm tính (đã gồm thuế)' : 'Tạm tính trước thuế'}
                    </Text>
                    <Text style={styles.reviewTotal}>
                      {productBaseSubtotal !== null
                        ? formatMoney(productBaseSubtotal, selectedMenuItem.currency)
                        : '—'}
                    </Text>
                  </View>
                  <View style={styles.reviewDivider} />
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Điểm phục vụ</Text>
                    <Text style={styles.reviewValue}>{pos.scope.terminal.name}</Text>
                  </View>
                </View>
              ) : null}

              {saleMode === 'PRODUCT' && selectedMenuItem && !selectedMenuItem.taxIncluded && (
                <Notice tone="info">
                  Giá thực đơn chưa bao gồm thuế. Số tiền ghi nhận cuối cùng sẽ do máy chủ tính kèm thuế áp dụng.
                </Notice>
              )}

              {!!fundsIssue && <Notice tone="warning">{fundsIssue}</Notice>}
              {saleMode === 'SERVICE' && !selectedPrice.success && (
                <Notice tone="warning">
                  Đơn giá hoặc loại tiền chưa hợp lệ để ghi nhận giao dịch. Không tự quy đổi tiền tệ.
                </Notice>
              )}
              {saleMode === 'PRODUCT' && selectedMenuItem && !selectedProductPrice?.success && (
                <Notice tone="warning">
                  Đơn giá hoặc loại tiền của sản phẩm chưa được hỗ trợ để ghi nhận giao dịch.
                </Notice>
              )}

              <PassengerButton
                label={saleMode === 'PRODUCT' ? 'Xác nhận bán sản phẩm' : 'Xác nhận giao dịch'}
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
              canReverse={canSellProducts}
              serviceNameById={serviceNameById}
              onToggleSale={saleId =>
                setSelectedSale(current => (current === saleId ? '' : saleId))
              }
              onReverseSale={setReversingSale}
            />
          )}
        </View>
      </PosColumns>

      <PosProductReversalSheet
        sale={reversingSale}
        pendingReversal={resumePendingReversal || reversingSale ? pendingReversal.data : null}
        onClose={() => {
          setReversingSale(null);
          setResumePendingReversal(false);
        }}
        onPendingReversalChanged={() => {
          void pendingReversal.refetch();
        }}
        onReversed={(updated, alreadyReversed) => {
          if (receipt && receipt.saleId === updated.saleId) {
            setReceipt(updated);
          }
          if (alreadyReversed) {
            setIssue('Giao dịch này đã được đảo ghi nhận trước đó trên hệ thống. Dữ liệu đã được cập nhật theo bản ghi gốc.');
          }
          cache.setQueryData([...pos.key, 'sale', updated.saleId], updated);
          void cache.invalidateQueries({ queryKey: pos.key });
        }}
      />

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
  modeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  modeChip: {
    minHeight: controls.touch,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: posTheme.surface.border,
    backgroundColor: posTheme.surface.card,
    justifyContent: 'center',
  },
  modeChipActive: {
    backgroundColor: posTheme.brand.tealSoft,
    borderColor: posTheme.brand.teal,
  },
  modeChipText: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: posTheme.text.secondary },
  modeChipTextActive: { color: posTheme.brand.tealDark, fontWeight: '700' },
  productSub: { fontSize: 12, lineHeight: 16, color: posTheme.text.muted },
  qtyRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
  },
  qtyFieldWrap: { flex: 1 },
  qtyButtons: { flexDirection: 'row', gap: spacing.xs, paddingBottom: 2 },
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
  stepChipBlocked: {
    backgroundColor: posTheme.status.waiting.background,
    borderColor: posTheme.status.waiting.border,
  },
  stepChipText: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: posTheme.text.muted },
  stepChipTextActive: { color: posTheme.text.primary, fontWeight: '700' },
  stepChipTextBlocked: { color: posTheme.status.waiting.foreground, fontWeight: '700' },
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
  reviewDivider: {
    height: 1,
    backgroundColor: posTheme.surface.border,
    marginVertical: 2,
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
