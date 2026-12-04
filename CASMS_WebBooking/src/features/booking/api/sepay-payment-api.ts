import { apiRequest } from '@/shared/api'

export type CheckoutPaymentType = 'FULL' | 'DEPOSIT' | 'STAGE'
export type SepayOrderStatus =
  | 'Initiated'
  | 'Pending'
  | 'Authorized'
  | 'Captured'
  | 'Confirmed'
  | 'Failed'
  | 'Cancelled'
  | 'PartiallyRefunded'
  | 'Refunded'

const SUPPORTED_PAYMENT_TYPES = new Set<CheckoutPaymentType>(['FULL', 'DEPOSIT', 'STAGE'])
const SUPPORTED_ORDER_STATUSES = new Set<SepayOrderStatus>([
  'Initiated',
  'Pending',
  'Authorized',
  'Captured',
  'Confirmed',
  'Failed',
  'Cancelled',
  'PartiallyRefunded',
  'Refunded',
])
const SUPPORTED_PAYMENT_CHANNELS = new Set(['VIETQR', 'VISA', 'MASTERCARD'])
const SUPPORTED_BOOKING_STATUSES = new Set(['Draft', 'Confirmed', 'Cancelled'])
const ISO_CURRENCY = /^[A-Z]{3}$/
const MAX_SAFE_MONEY = 2 ** 39

export class CheckoutOutcomeUncertainError extends Error {
  readonly uncertain = true
  constructor(message: string) {
    super(message)
    this.name = 'CheckoutOutcomeUncertainError'
  }
}

export type RecommendedPaymentOption = {
  paymentType: CheckoutPaymentType
  installmentId: string | null
  sequenceNo: number | null
  label: string
  description: string | null
  amount: number
  amountVnd: number
  currency: string
  dueAt: string | null
}

export type SepayStageOption = {
  installmentId: string
  sequenceNo: number
  installmentType: string
  requiredAmountVnd: number
  paidAmountVnd: number
  remainingAmountVnd: number
  dueAt: string | null
  status: string
  paid: boolean
  currentDue: boolean
  description: string | null
}

export type SepayCheckoutOrder = {
  paymentId: string
  bookingId: string
  bookingReference: string
  paymentType: CheckoutPaymentType
  installmentId: string | null
  sequenceNo: number | null
  stageDescription: string | null
  amountVnd: number
  paymentCurrency: string
  chargedAmount: number
  paymentChannel: string
  bankName: string
  accountNumber: string
  accountHolderName: string
  transferContent: string
  qrCodeUrl: string
  status: SepayOrderStatus
  createdAt: string | null
  idempotencyKey: string | null
  installmentDueAt: string | null
  bookingHoldExpiresAt: string | null
  expiresAt: string | null
  stale: boolean
  bookingStatus: string | null
  contractStatus: string | null
  instructions: string | null
}

export type BookingPaymentOptions = {
  bookingId: string
  bookingReference: string
  bookingStatus: string
  contractStatus: string | null
  holdExpiresAt: string | null
  currency: string
  agreedFareAmountVnd: number
  totalPaidAmountVnd: number
  outstandingBalance: number
  collectibleOutstanding: number | null
  outstandingBalanceVnd: number
  fullyPaid: boolean
  vietQrEligible: boolean
  ineligibleCode: string | null
  ineligibleReason: string | null
  configuredPaymentPlan: 'FULL' | 'DEPOSIT' | 'STAGES' | null
  recommendedOption: RecommendedPaymentOption | null
  activePendingOrder: SepayCheckoutOrder | null
  fullPaymentOption: {
    available: boolean
    amountVnd: number
    dueAt: string | null
    description: string | null
  } | null
  depositPaymentOption: {
    available: boolean
    paid: boolean
    installmentId: string | null
    sequenceNo: number | null
    requiredAmountVnd: number
    paidAmountVnd: number
    remainingAmountVnd: number
    dueAt: string | null
    description: string | null
  } | null
  stagePaymentOption: {
    available: boolean
    totalStages: number
    stages: SepayStageOption[]
  } | null
}

export type SepayPaymentStatus = {
  paymentId: string
  bookingId: string | null
  bookingReference: string | null
  status: SepayOrderStatus
  requestedAmount: number
  confirmedAmount: number | null
  currency: string
  requestedAt: string | null
  confirmedAt: string | null
  processorReference: string | null
  bookingStatus: string | null
  bookingConfirmed: boolean
  contractStatus: string | null
  totalPaidAmount: number | null
  remainingBookingBalance: number | null
  fullyPaid: boolean
  transferContent: string | null
  paymentType: CheckoutPaymentType | null
  installmentId: string | null
  sequenceNo: number | null
  failureReason: string | null
  holdExpiresAt: string | null
}

function requireNonNegativeMoney(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value >= MAX_SAFE_MONEY) {
    throw responseDataError(`Dữ liệu số tiền không hợp lệ (${field}).`)
  }
  return value
}

function requireWholePositiveVnd(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0 || value >= MAX_SAFE_MONEY) {
    throw responseDataError(`Số tiền VND không hợp lệ (${field}).`)
  }
  return value
}

function asNullableMoney(value: unknown, field: string): number | null {
  if (value == null) return null
  return requireNonNegativeMoney(value, field)
}

function asNullableInteger(value: unknown): number | null {
  if (value == null) return null
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function asNullableTimestamp(value: unknown, field: string): string | null {
  if (value == null || value === '') return null
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    throw responseDataError(`Mốc thời gian không hợp lệ (${field}).`)
  }
  return value
}

function requireBool(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw responseDataError(`Trạng thái boolean không hợp lệ (${field}).`)
  }
  return value
}

function requireCurrency(value: unknown, field: string): string {
  if (typeof value !== 'string' || !ISO_CURRENCY.test(value.trim())) {
    throw responseDataError(`Đơn vị tiền tệ không hợp lệ (${field}).`)
  }
  return value.trim()
}

export function decodeCheckoutOrder(value: unknown, expectedBookingId?: string): SepayCheckoutOrder {
  if (!value || typeof value !== 'object') throw new Error('Không đọc được thông tin lệnh VietQR.')
  const row = value as Record<string, unknown>
  if (
    typeof row.paymentId !== 'string' || !row.paymentId.trim()
    || typeof row.bookingId !== 'string' || !row.bookingId.trim()
    || typeof row.transferContent !== 'string' || !row.transferContent.trim()
    || typeof row.qrCodeUrl !== 'string' || !row.qrCodeUrl.trim()
  ) {
    throw new Error('Thông tin lệnh VietQR từ máy chủ không đầy đủ.')
  }
  if (expectedBookingId && row.bookingId !== expectedBookingId) {
    throw new Error('Lệnh VietQR trả về không thuộc đặt chỗ hiện tại.')
  }
  if (typeof row.paymentType !== 'string' || !SUPPORTED_PAYMENT_TYPES.has(row.paymentType as CheckoutPaymentType)) {
    throw new Error('Loại hình thanh toán VietQR từ máy chủ không hợp lệ.')
  }
  if (typeof row.status !== 'string' || !SUPPORTED_ORDER_STATUSES.has(row.status as SepayOrderStatus)) {
    throw new Error('Trạng thái lệnh thanh toán VietQR từ máy chủ không hợp lệ.')
  }
  const paymentCurrency = requireCurrency(row.paymentCurrency, 'paymentCurrency')
  if (typeof row.paymentChannel !== 'string' || !SUPPORTED_PAYMENT_CHANNELS.has(row.paymentChannel.trim().toUpperCase())) {
    throw new Error('Kênh thanh toán từ máy chủ không hợp lệ.')
  }
  const paymentChannel = row.paymentChannel.trim().toUpperCase()
  const amountVnd = requireWholePositiveVnd(row.amountVnd, 'amountVnd')
  const chargedAmount =
    row.chargedAmount == null
      ? amountVnd
      : requireNonNegativeMoney(row.chargedAmount, 'chargedAmount')

  return {
    paymentId: row.paymentId,
    bookingId: row.bookingId,
    bookingReference: typeof row.bookingReference === 'string' ? row.bookingReference : '',
    paymentType: row.paymentType as CheckoutPaymentType,
    installmentId: asNullableString(row.installmentId),
    sequenceNo: asNullableInteger(row.sequenceNo),
    stageDescription: asNullableString(row.stageDescription),
    amountVnd,
    paymentCurrency,
    chargedAmount,
    paymentChannel,
    bankName: typeof row.bankName === 'string' ? row.bankName : '',
    accountNumber: typeof row.accountNumber === 'string' ? row.accountNumber : '',
    accountHolderName: typeof row.accountHolderName === 'string' ? row.accountHolderName : '',
    transferContent: row.transferContent,
    qrCodeUrl: row.qrCodeUrl,
    status: row.status as SepayOrderStatus,
    createdAt: asNullableTimestamp(row.createdAt, 'createdAt'),
    idempotencyKey: asNullableString(row.idempotencyKey),
    installmentDueAt: asNullableTimestamp(row.installmentDueAt, 'installmentDueAt'),
    bookingHoldExpiresAt: asNullableTimestamp(row.bookingHoldExpiresAt, 'bookingHoldExpiresAt'),
    expiresAt: asNullableTimestamp(row.expiresAt, 'expiresAt'),
    stale: typeof row.stale === 'boolean' ? row.stale : false,
    bookingStatus: asNullableString(row.bookingStatus),
    contractStatus: asNullableString(row.contractStatus),
    instructions: asNullableString(row.instructions),
  }
}

export function decodePaymentOptions(value: unknown, expectedBookingId: string): BookingPaymentOptions {
  if (!value || typeof value !== 'object') throw new Error('Không đọc được phương án thanh toán.')
  const row = value as Record<string, unknown>
  if (row.bookingId !== expectedBookingId) {
    throw new Error('Dữ liệu phương án thanh toán không khớp đặt chỗ hiện tại.')
  }
  const currency = requireCurrency(row.currency, 'currency')
  if (typeof row.bookingStatus !== 'string' || !SUPPORTED_BOOKING_STATUSES.has(row.bookingStatus)) {
    throw new Error('Trạng thái đặt chỗ trong phương án thanh toán không hợp lệ.')
  }

  const agreedFareAmountVnd = requireNonNegativeMoney(row.agreedFareAmountVnd, 'agreedFareAmountVnd')
  const totalPaidAmountVnd = requireNonNegativeMoney(row.totalPaidAmountVnd, 'totalPaidAmountVnd')
  const outstandingBalance = requireNonNegativeMoney(row.outstandingBalance, 'outstandingBalance')
  const outstandingBalanceVnd = requireNonNegativeMoney(row.outstandingBalanceVnd, 'outstandingBalanceVnd')
  const fullyPaid = requireBool(row.fullyPaid, 'fullyPaid')
  const vietQrEligible = requireBool(row.vietQrEligible, 'vietQrEligible')

  const recRaw = row.recommendedOption && typeof row.recommendedOption === 'object'
    ? (row.recommendedOption as Record<string, unknown>)
    : null
  let recommendedOption: RecommendedPaymentOption | null = null
  if (recRaw) {
    if (typeof recRaw.paymentType !== 'string' || !SUPPORTED_PAYMENT_TYPES.has(recRaw.paymentType as CheckoutPaymentType)) {
      throw new Error('Khoản thanh toán đề xuất có loại hình không hợp lệ.')
    }
    const recAmountVnd = requireWholePositiveVnd(recRaw.amountVnd, 'recommendedOption.amountVnd')
    const recCurrency = recRaw.currency != null ? requireCurrency(recRaw.currency, 'recommendedOption.currency') : currency
    recommendedOption = {
      paymentType: recRaw.paymentType as CheckoutPaymentType,
      installmentId: asNullableString(recRaw.installmentId),
      sequenceNo: asNullableInteger(recRaw.sequenceNo),
      label: typeof recRaw.label === 'string' && recRaw.label.trim() ? recRaw.label : 'Thanh toán đặt chỗ',
      description: asNullableString(recRaw.description),
      amount: recRaw.amount != null ? requireNonNegativeMoney(recRaw.amount, 'recommendedOption.amount') : recAmountVnd,
      amountVnd: recAmountVnd,
      currency: recCurrency,
      dueAt: asNullableTimestamp(recRaw.dueAt, 'recommendedOption.dueAt'),
    }
  }

  const fullRaw = row.fullPaymentOption && typeof row.fullPaymentOption === 'object'
    ? (row.fullPaymentOption as Record<string, unknown>)
    : null
  const depositRaw = row.depositPaymentOption && typeof row.depositPaymentOption === 'object'
    ? (row.depositPaymentOption as Record<string, unknown>)
    : null
  const stageRaw = row.stagePaymentOption && typeof row.stagePaymentOption === 'object'
    ? (row.stagePaymentOption as Record<string, unknown>)
    : null

  const stages: SepayStageOption[] = Array.isArray(stageRaw?.stages)
    ? stageRaw.stages
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map(item => ({
          installmentId: String(item.installmentId ?? ''),
          sequenceNo: typeof item.sequenceNo === 'number' && Number.isSafeInteger(item.sequenceNo) ? item.sequenceNo : 0,
          installmentType: String(item.installmentType ?? ''),
          requiredAmountVnd: requireNonNegativeMoney(item.requiredAmountVnd, 'stage.requiredAmountVnd'),
          paidAmountVnd: requireNonNegativeMoney(item.paidAmountVnd, 'stage.paidAmountVnd'),
          remainingAmountVnd: requireNonNegativeMoney(item.remainingAmountVnd, 'stage.remainingAmountVnd'),
          dueAt: asNullableTimestamp(item.dueAt, 'stage.dueAt'),
          status: String(item.status ?? 'Scheduled'),
          paid: requireBool(item.paid ?? item.isPaid, 'stage.paid'),
          currentDue: requireBool(item.currentDue ?? item.isCurrentDue, 'stage.currentDue'),
          description: asNullableString(item.description),
        }))
    : []

  return {
    bookingId: row.bookingId,
    bookingReference: typeof row.bookingReference === 'string' ? row.bookingReference : '',
    bookingStatus: row.bookingStatus,
    contractStatus: asNullableString(row.contractStatus),
    holdExpiresAt: asNullableTimestamp(row.holdExpiresAt, 'holdExpiresAt'),
    currency,
    agreedFareAmountVnd,
    totalPaidAmountVnd,
    outstandingBalance,
    collectibleOutstanding: asNullableMoney(row.collectibleOutstanding, 'collectibleOutstanding'),
    outstandingBalanceVnd,
    fullyPaid,
    vietQrEligible,
    ineligibleCode: asNullableString(row.ineligibleCode),
    ineligibleReason: asNullableString(row.ineligibleReason),
    configuredPaymentPlan: ['FULL', 'DEPOSIT', 'STAGES'].includes(String(row.configuredPaymentPlan))
      ? (row.configuredPaymentPlan as 'FULL' | 'DEPOSIT' | 'STAGES')
      : null,
    recommendedOption,
    activePendingOrder: row.activePendingOrder
      ? decodeCheckoutOrder(row.activePendingOrder, expectedBookingId)
      : null,
    fullPaymentOption: fullRaw
      ? {
          available: requireBool(fullRaw.available ?? fullRaw.isAvailable, 'fullPaymentOption.available'),
          amountVnd: requireNonNegativeMoney(fullRaw.amountVnd, 'fullPaymentOption.amountVnd'),
          dueAt: asNullableTimestamp(fullRaw.dueAt, 'fullPaymentOption.dueAt'),
          description: asNullableString(fullRaw.description),
        }
      : null,
    depositPaymentOption: depositRaw
      ? {
          available: requireBool(depositRaw.available ?? depositRaw.isAvailable, 'depositPaymentOption.available'),
          paid: requireBool(depositRaw.paid ?? depositRaw.isPaid, 'depositPaymentOption.paid'),
          installmentId: asNullableString(depositRaw.installmentId),
          sequenceNo: asNullableInteger(depositRaw.sequenceNo),
          requiredAmountVnd: requireNonNegativeMoney(depositRaw.requiredAmountVnd, 'depositPaymentOption.requiredAmountVnd'),
          paidAmountVnd: requireNonNegativeMoney(depositRaw.paidAmountVnd, 'depositPaymentOption.paidAmountVnd'),
          remainingAmountVnd: requireNonNegativeMoney(depositRaw.remainingAmountVnd, 'depositPaymentOption.remainingAmountVnd'),
          dueAt: asNullableTimestamp(depositRaw.dueAt, 'depositPaymentOption.dueAt'),
          description: asNullableString(depositRaw.description),
        }
      : null,
    stagePaymentOption: stageRaw
      ? {
          available: requireBool(stageRaw.available ?? stageRaw.isAvailable, 'stagePaymentOption.available'),
          totalStages: typeof stageRaw.totalStages === 'number' && Number.isSafeInteger(stageRaw.totalStages)
            ? stageRaw.totalStages
            : stages.length,
          stages,
        }
      : null,
  }
}

export function decodePaymentStatus(
  value: unknown,
  expectedPaymentId?: string,
  expectedBookingId?: string,
): SepayPaymentStatus {
  if (!value || typeof value !== 'object') throw new Error('Không đọc được trạng thái thanh toán.')
  const row = value as Record<string, unknown>
  if (typeof row.paymentId !== 'string' || !row.paymentId.trim()) {
    throw new Error('Phản hồi trạng thái thanh toán thiếu mã giao dịch.')
  }
  if (expectedPaymentId && row.paymentId !== expectedPaymentId) {
    throw new Error('Phản hồi trạng thái thanh toán không khớp mã giao dịch đang theo dõi.')
  }
  if (typeof row.status !== 'string' || !SUPPORTED_ORDER_STATUSES.has(row.status as SepayOrderStatus)) {
    throw new Error('Trạng thái giao dịch thanh toán từ máy chủ không hợp lệ.')
  }
  const bookingId = asNullableString(row.bookingId)
  if (expectedBookingId && bookingId && bookingId !== expectedBookingId) {
    throw new Error('Phản hồi trạng thái thanh toán không khớp đặt chỗ hiện tại.')
  }
  const currency = requireCurrency(row.currency, 'currency')
  const requestedAmount = requireNonNegativeMoney(row.requestedAmount, 'requestedAmount')

  return {
    paymentId: row.paymentId,
    bookingId,
    bookingReference: asNullableString(row.bookingReference),
    status: row.status as SepayOrderStatus,
    requestedAmount,
    confirmedAmount: asNullableMoney(row.confirmedAmount, 'confirmedAmount'),
    currency,
    requestedAt: asNullableTimestamp(row.requestedAt, 'requestedAt'),
    confirmedAt: asNullableTimestamp(row.confirmedAt, 'confirmedAt'),
    processorReference: asNullableString(row.processorReference),
    bookingStatus: asNullableString(row.bookingStatus),
    bookingConfirmed: typeof (row.bookingConfirmed ?? row.isBookingConfirmed) === 'boolean'
      ? Boolean(row.bookingConfirmed ?? row.isBookingConfirmed)
      : false,
    contractStatus: asNullableString(row.contractStatus),
    totalPaidAmount: asNullableMoney(row.totalPaidAmount, 'totalPaidAmount'),
    remainingBookingBalance: asNullableMoney(row.remainingBookingBalance, 'remainingBookingBalance'),
    fullyPaid: typeof row.fullyPaid === 'boolean' ? row.fullyPaid : false,
    transferContent: asNullableString(row.transferContent),
    paymentType:
      typeof row.paymentType === 'string' && SUPPORTED_PAYMENT_TYPES.has(row.paymentType as CheckoutPaymentType)
        ? (row.paymentType as CheckoutPaymentType)
        : null,
    installmentId: asNullableString(row.installmentId),
    sequenceNo: asNullableInteger(row.sequenceNo),
    failureReason: asNullableString(row.failureReason),
    holdExpiresAt: asNullableTimestamp(row.holdExpiresAt, 'holdExpiresAt'),
  }
}

export type CheckoutIntentRequest = {
  bookingId: string
  paymentType: CheckoutPaymentType
  installmentId?: string | null
  sequenceNo?: number | null
  idempotencyKey: string
  expectedOutstandingBalance?: number | null
  expectedAmountVnd?: number
}

export function verifyCheckoutOrderIdentity(
  order: SepayCheckoutOrder,
  request: CheckoutIntentRequest,
): SepayCheckoutOrder {
  if (order.bookingId !== request.bookingId) {
    throw new CheckoutOutcomeUncertainError('Lệnh VietQR trả về không khớp đặt chỗ yêu cầu. Tải lại để đối chiếu trước khi thử lại.')
  }
  if (order.paymentType !== request.paymentType) {
    throw new CheckoutOutcomeUncertainError('Loại hình thanh toán trả về không khớp khoản bạn đã chọn. Tải lại để đối chiếu.')
  }
  if (order.paymentChannel !== 'VIETQR' || order.paymentCurrency !== 'VND') {
    throw new CheckoutOutcomeUncertainError('Kênh hoặc tiền tệ của lệnh VietQR không khớp yêu cầu. Tải lại để đối chiếu.')
  }
  if ((order.installmentId ?? null) !== (request.installmentId ?? null)) {
    throw new CheckoutOutcomeUncertainError('Đợt thanh toán trong lệnh VietQR không khớp đợt đã chọn. Tải lại để đối chiếu.')
  }
  if ((order.sequenceNo ?? null) !== (request.sequenceNo ?? null)) {
    throw new CheckoutOutcomeUncertainError('Số thứ tự đợt thanh toán không khớp yêu cầu. Tải lại để đối chiếu.')
  }
  if (request.expectedAmountVnd != null && order.amountVnd !== request.expectedAmountVnd) {
    throw new CheckoutOutcomeUncertainError('Số tiền trên lệnh VietQR không khớp số tiền bạn đã xác nhận. Tải lại để đối chiếu.')
  }
  if (order.idempotencyKey && order.idempotencyKey !== request.idempotencyKey) {
    throw new CheckoutOutcomeUncertainError('Mã thanh toán thuộc yêu cầu khác. Giữ nguyên yêu cầu trước và tải lại để đối chiếu.')
  }
  return order
}

export type PendingAttemptIntent = {
  bookingId: string
  idempotencyKey: string
  paymentType: CheckoutPaymentType
  installmentId: string | null
  sequenceNo: number | null
  expectedAmountVnd: number
  expectedOutstandingBalance: number | null
}

export function matchesPendingAttemptIntent(intent: PendingAttemptIntent, order: SepayCheckoutOrder): boolean {
  return intent.bookingId === order.bookingId
    && intent.paymentType === order.paymentType
    && intent.installmentId === (order.installmentId ?? null)
    && intent.sequenceNo === (order.sequenceNo ?? null)
    && intent.expectedAmountVnd === order.amountVnd
    && (!order.idempotencyKey || intent.idempotencyKey === order.idempotencyKey)
}

function attemptKey(userId: string, bookingId: string) {
  return `ocevie.vietqr.attempt.v1:${userId}:${bookingId}`
}

export const vietQrAttemptStorage = {
  read(userId: string, bookingId: string): PendingAttemptIntent | null {
    try {
      if (!userId || !bookingId) return null
      const raw = sessionStorage.getItem(attemptKey(userId, bookingId))
      if (!raw) return null
      const parsed = JSON.parse(raw) as Partial<PendingAttemptIntent>
      if (
        typeof parsed.idempotencyKey === 'string'
        && parsed.idempotencyKey.trim()
        && typeof parsed.paymentType === 'string'
        && SUPPORTED_PAYMENT_TYPES.has(parsed.paymentType as CheckoutPaymentType)
        && typeof parsed.expectedAmountVnd === 'number'
        && Number.isSafeInteger(parsed.expectedAmountVnd)
        && parsed.expectedAmountVnd > 0
        && (parsed.bookingId == null || parsed.bookingId === bookingId)
        && (parsed.installmentId == null || (typeof parsed.installmentId === 'string' && parsed.installmentId.trim().length > 0))
        && (parsed.sequenceNo == null || (Number.isSafeInteger(parsed.sequenceNo) && parsed.sequenceNo > 0))
      ) {
        return {
          bookingId,
          idempotencyKey: parsed.idempotencyKey,
          paymentType: parsed.paymentType as CheckoutPaymentType,
          installmentId: parsed.installmentId ?? null,
          sequenceNo: typeof parsed.sequenceNo === 'number' ? parsed.sequenceNo : null,
          expectedAmountVnd: parsed.expectedAmountVnd,
          expectedOutstandingBalance:
            typeof parsed.expectedOutstandingBalance === 'number' && Number.isFinite(parsed.expectedOutstandingBalance)
              ? parsed.expectedOutstandingBalance
              : null,
        }
      }
      return null
    } catch {
      return null
    }
  },
  write(userId: string, bookingId: string, intent: PendingAttemptIntent): boolean {
    try {
      if (!userId || !bookingId) return false
      sessionStorage.setItem(attemptKey(userId, bookingId), JSON.stringify(intent))
      return true
    } catch {
      return false
    }
  },
  clear(userId: string, bookingId: string): boolean {
    try {
      if (!userId || !bookingId) return false
      sessionStorage.removeItem(attemptKey(userId, bookingId))
      return true
    } catch {
      return false
    }
  },
}

export const sepayPaymentApi = {
  async getOptions(bookingId: string, signal?: AbortSignal): Promise<BookingPaymentOptions> {
    const raw = await apiRequest<unknown>(`/payment/sepay/options/${encodeURIComponent(bookingId)}`, { signal })
    return decodePaymentOptions(raw, bookingId)
  },
  async createCheckout(request: CheckoutIntentRequest): Promise<SepayCheckoutOrder> {
    const raw = await apiRequest<unknown>('/payment/sepay/checkout', {
      method: 'POST',
      body: {
        bookingId: request.bookingId,
        paymentType: request.paymentType,
        installmentId: request.installmentId || undefined,
        sequenceNo: request.sequenceNo ?? undefined,
        currency: 'VND',
        paymentChannel: 'VIETQR',
        idempotencyKey: request.idempotencyKey,
        expectedOutstandingBalance: request.expectedOutstandingBalance ?? undefined,
        expectedAmountVnd: request.expectedAmountVnd,
      },
    })
    try {
      const order = decodeCheckoutOrder(raw, request.bookingId)
      return verifyCheckoutOrderIdentity(order, request)
    } catch (err) {
      if (err instanceof CheckoutOutcomeUncertainError) throw err
      throw new CheckoutOutcomeUncertainError(
        err instanceof Error
          ? `${err.message} Vui lòng tải lại để đối chiếu trạng thái trước khi tạo lệnh mới.`
          : 'Phản hồi lệnh VietQR chưa thể xác minh. Vui lòng tải lại để đối chiếu.',
      )
    }
  },
  async getStatus(
    paymentId: string,
    signal?: AbortSignal,
    expectedBookingId?: string,
  ): Promise<SepayPaymentStatus> {
    const raw = await apiRequest<unknown>(`/payment/sepay/status/${encodeURIComponent(paymentId)}`, { signal })
    return decodePaymentStatus(raw, paymentId, expectedBookingId)
  },
}

function responseDataError(detail: string): Error {
  console.warn('Booking response validation:', detail)
  return new Error('Thông tin thanh toán chưa đầy đủ. Tải lại để kiểm tra trước khi tiếp tục.')
}
