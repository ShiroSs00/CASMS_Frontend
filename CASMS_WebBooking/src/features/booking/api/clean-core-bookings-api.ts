/**
 * P04 Clean Core Booking Creation, Detail, Cancellation, Payment Guards, Entitlements & Provisioning API adapter.
 * Verified against BE BookingApi.java, BookingDtos.java, PassengerIdentityApi.java @ 32eaa1f5.
 * Pure module (zero React/DOM imports) for direct Node testability.
 */

import { canonicalRevision, cleanCoreRequest } from '../../../shared/api/clean-core-client.ts'
import { CleanCoreApiError } from '../../../shared/api/clean-core-errors.ts'

export type BookingStatus = 'PENDING_PAYMENT' | 'CONFIRMED' | 'EXPIRED' | 'CANCELLED'
export type PaymentStatus = 'UNPAID' | 'PAID' | 'EXCEPTION' | 'REFUND_REQUIRED'
export type BookingCruisePhase = 'UPCOMING' | 'COMPLETED'

export const BOOKING_STATUS_LABELS: Readonly<Record<BookingStatus, string>> = {
  PENDING_PAYMENT: 'Đang giữ chỗ · Chờ thanh toán',
  CONFIRMED: 'Đã xác nhận',
  EXPIRED: 'Đã hết hạn giữ chỗ',
  CANCELLED: 'Đã hủy',
}

export const PAYMENT_STATUS_LABELS: Readonly<Record<PaymentStatus, string>> = {
  UNPAID: 'Chưa thanh toán',
  PAID: 'Đã thanh toán',
  EXCEPTION: 'Cần đối soát giao dịch',
  REFUND_REQUIRED: 'Cần xử lý hoàn tiền',
}

export type PassengerInput = {
  fullName: string
  dateOfBirth: string
  nationality: string
  identityDocumentType?: string | null
  identityDocumentNumber?: string | null
  contactPhone?: string | null
}

export type BookingRoomRequest = {
  cruiseCabinId: string
  passengers: readonly PassengerInput[]
}

export type BookingCreateRequest = {
  cruiseId: string
  servicePackageId: string
  rooms: readonly BookingRoomRequest[]
  bookerContactEmail?: string | null
}

export type BookingRoomView = {
  id: string
  cruiseCabinId: string
  cabinTypeId: string
  cabinCode: string
  cabinTypeName: string
  minOccupancy: number
  maxOccupancy: number
  roomPriceSnapshotVnd: number
  allocationStatus: string
}

export type BookingPassengerView = {
  id: string
  bookingRoomId: string
  fullName: string
  dateOfBirth: string | null
  nationality: string | null
  passengerStatus: string
  checkinStatus: string
}

export type PaymentInstructionView = {
  id: string
  provider: string
  bankName: string
  accountNumberMasked: string
  /** Optional unmasked account number only when BE explicitly provides it for display. Never inferred from qrUrl. */
  accountNumber: string | null
  accountName: string
  paymentReference: string
  expectedAmountVnd: number
  currency: string
  qrUrl: string | null
  expiresAt: string | null
  status: string
}

export type BookingDetail = {
  id: string
  bookingCode: string
  cruiseId: string
  bookerUserId: string
  servicePackageId: string
  packageCode: string
  packageName: string
  bookingStatus: BookingStatus
  paymentStatus: PaymentStatus
  passengerCount: number
  roomTotalVnd: number
  packageUnitPriceVnd: number
  packageTotalVnd: number
  totalAmountVnd: number
  currency: string
  holdExpiresAt: string | null
  paymentReference: string | null
  createdAt: string
  confirmedAt: string | null
  cancelledAt: string | null
  revision: number
  rooms: readonly BookingRoomView[]
  passengers: readonly BookingPassengerView[]
  paymentInstruction: PaymentInstructionView | null
  cruiseCode: string
  cruiseTitle: string
  cruiseStatus: string
  departureAt: string
  returnAt: string
  shipName: string
  paidAmountVnd: number
  activeEntitlementCount: number
  qrIssuanceAvailable: boolean
  allowedActions: readonly string[]
}

export type BookingEntitlementView = {
  id: string
  bookingId: string
  bookingPassengerId: string
  cruiseId: string
  cruiseOfferingId: string
  offeringName: string
  entitlementSource: string
  status: string
  validFrom: string | null
  validTo: string | null
}

export type PassengerProvisioningItem = {
  bookingPassengerId: string
  fullName: string
  maskedPhone: string | null
  linkKind: string | null
  linkStatus: string
  provisioningStatus: string
  verifiedAt: string | null
}

export type BookingEmailNotificationSummary = {
  recipientMasked: string | null
  status: string
  sentAt: string | null
}

/**
 * Customer-safe provisioning status projection.
 * Deliberately omits internal lastError, conflictReason raw codes, and retryCount.
 */
export type BookingProvisioningStatusView = {
  bookingId: string
  bookingCode: string
  taskStatus: string
  completedAt: string | null
  passengers: readonly PassengerProvisioningItem[]
  emailNotification: BookingEmailNotificationSummary | null
}

const STRICT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const STRICT_ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/
const APPROVED_PAYMENT_QR_HOSTS = new Set(['qr.sepay.vn', 'img.vietqr.io', 'api.vietqr.io'])
const REQUIRED_PAYMENT_CURRENCY = 'VND'

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function str(o: Record<string, unknown>, key: string, fallback = ''): string {
  const v = o[key]
  return typeof v === 'string' ? v : fallback
}

function optStr(o: Record<string, unknown>, key: string): string | null {
  const v = o[key]
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

function num(o: Record<string, unknown>, key: string, fallback = 0): number {
  const v = o[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

/**
 * Preserves missing/non-numeric monetary fields as NaN rather than silently coercing to 0.
 */
function rawMoneyNum(o: Record<string, unknown>, key: string): number {
  const v = o[key]
  return typeof v === 'number' ? v : Number.NaN
}

export function isPositiveSafeVndAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

export function parseStrictDeadlineMs(raw: string | null | undefined): number | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!STRICT_ISO_INSTANT.test(trimmed)) return null
  const ms = Date.parse(trimmed)
  return Number.isFinite(ms) ? ms : null
}

function normalizeBookingStatus(raw: unknown): BookingStatus {
  switch (raw) {
    case 'PENDING_PAYMENT':
    case 'CONFIRMED':
    case 'EXPIRED':
    case 'CANCELLED':
      return raw
    default:
      throw new CleanCoreApiError({
        message: 'Trạng thái đơn đặt chỗ từ máy chủ không hợp lệ.',
        status: 502,
        kind: 'malformed',
        code: 'INVALID_BOOKING_STATUS',
      })
  }
}

function normalizePaymentStatus(raw: unknown): PaymentStatus {
  switch (raw) {
    case 'UNPAID':
    case 'PAID':
    case 'EXCEPTION':
    case 'REFUND_REQUIRED':
      return raw
    default:
      throw new CleanCoreApiError({
        message: 'Trạng thái thanh toán từ máy chủ không hợp lệ.',
        status: 502,
        kind: 'malformed',
        code: 'INVALID_PAYMENT_STATUS',
      })
  }
}

export function isSafePaymentQrUrl(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== 'string') return false
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'https:') return false
    return APPROVED_PAYMENT_QR_HOSTS.has(parsed.hostname.toLowerCase())
  } catch {
    return false
  }
}

/**
 * Strictly reads booking hold deadline (holdExpiresAt) ONLY. Used for CANCEL eligibility and hold expiry checks.
 * Fail-closed: returns null when missing or malformed.
 */
export function getBookingHoldDeadlineMs(booking: Pick<BookingDetail, 'holdExpiresAt'>): number | null {
  return parseStrictDeadlineMs(booking.holdExpiresAt)
}

/**
 * Strictly reads payment instruction deadline (paymentInstruction.expiresAt) ONLY.
 * Fail-closed: returns null when instruction or expiresAt is missing or malformed.
 */
export function getPaymentInstructionDeadlineMs(
  booking: Pick<BookingDetail, 'paymentInstruction'>,
): number | null {
  return parseStrictDeadlineMs(booking.paymentInstruction?.expiresAt)
}

/**
 * Computes the effective payment deadline as min(holdExpiresAt, paymentInstruction.expiresAt).
 * Requires BOTH timestamps to be present and strictly valid; returns null if either is missing or malformed.
 */
export function computePaymentDeadlineMs(
  booking: Pick<BookingDetail, 'holdExpiresAt' | 'paymentInstruction'>,
): number | null {
  const holdMs = getBookingHoldDeadlineMs(booking)
  const piMs = getPaymentInstructionDeadlineMs(booking)
  if (holdMs === null || piMs === null) return null
  return Math.min(holdMs, piMs)
}

/**
 * Computes the earliest valid deadline for the booking.
 * - When paymentInstruction is present: requires both holdExpiresAt and paymentInstruction.expiresAt to be valid.
 * - When paymentInstruction is null: falls back to strictly valid holdExpiresAt.
 * Fail-closed: returns null if any required/present deadline is missing or malformed.
 */
export function computeEarliestHoldDeadlineMs(
  booking: Pick<BookingDetail, 'holdExpiresAt' | 'paymentInstruction'>,
): number | null {
  if (booking.paymentInstruction) {
    return computePaymentDeadlineMs(booking)
  }
  return getBookingHoldDeadlineMs(booking)
}

export function isContradictoryBookingPaymentState(
  booking: Pick<BookingDetail, 'bookingStatus' | 'paymentStatus'>,
): boolean {
  return booking.bookingStatus === 'PENDING_PAYMENT' && booking.paymentStatus === 'PAID'
}

export type PaymentActionGuard = {
  canPay: boolean
  isExpiredByClock: boolean
  isQrUrlTrusted: boolean
  isContradictoryState: boolean
  blockReason: string | null
}

/**
 * Evaluates whether payment transfer instructions may be actively shown.
 * Fail-closed on missing/malformed deadlines, invalid/zero/unsafe/mismatched amounts, non-VND currency, or contradictory status.
 * Never infers EXPIRED or PAID on client side; shows "checking hold deadline" when clock passes deadline while server still says PENDING_PAYMENT.
 */
export function evaluatePaymentActionGuard(booking: BookingDetail, nowMs: number = Date.now()): PaymentActionGuard {
  const paymentDeadlineMs = computePaymentDeadlineMs(booking)
  const isExpiredByClock = paymentDeadlineMs !== null && nowMs >= paymentDeadlineMs
  const instruction = booking.paymentInstruction
  const isQrUrlTrusted = isSafePaymentQrUrl(instruction?.qrUrl)
  const isContradictoryState = isContradictoryBookingPaymentState(booking)

  if (isContradictoryState) {
    return {
      canPay: false,
      isExpiredByClock: false,
      isQrUrlTrusted,
      isContradictoryState: true,
      blockReason: 'Trạng thái đơn và trạng thái thanh toán chưa đồng bộ. Đã tạm khóa thao tác, vui lòng tải lại thông tin mới nhất.',
    }
  }
  if (booking.bookingStatus !== 'PENDING_PAYMENT' || booking.paymentStatus !== 'UNPAID') {
    return { canPay: false, isExpiredByClock, isQrUrlTrusted, isContradictoryState: false, blockReason: null }
  }
  if (!booking.allowedActions.includes('PAY')) {
    return {
      canPay: false,
      isExpiredByClock,
      isQrUrlTrusted,
      isContradictoryState: false,
      blockReason: 'Đơn đặt chỗ hiện chưa cho phép thanh toán. Vui lòng tải lại trạng thái mới nhất.',
    }
  }
  if (!instruction || instruction.status !== 'PENDING') {
    return {
      canPay: false,
      isExpiredByClock,
      isQrUrlTrusted,
      isContradictoryState: false,
      blockReason: 'Hướng dẫn chuyển khoản hiện không còn hiệu lực. Vui lòng tải lại để cập nhật.',
    }
  }
  if (booking.currency !== REQUIRED_PAYMENT_CURRENCY || instruction.currency !== REQUIRED_PAYMENT_CURRENCY) {
    return {
      canPay: false,
      isExpiredByClock: false,
      isQrUrlTrusted,
      isContradictoryState: false,
      blockReason: 'Đơn vị tiền tệ của hướng dẫn thanh toán không hợp lệ. Đã tạm ẩn hướng dẫn chuyển khoản, vui lòng tải lại thông tin.',
    }
  }
  if (!isPositiveSafeVndAmount(booking.totalAmountVnd) || !isPositiveSafeVndAmount(instruction.expectedAmountVnd)) {
    return {
      canPay: false,
      isExpiredByClock: false,
      isQrUrlTrusted,
      isContradictoryState: false,
      blockReason: 'Số tiền thanh toán không hợp lệ hoặc chưa đầy đủ. Đã tạm ẩn hướng dẫn chuyển khoản, vui lòng tải lại thông tin.',
    }
  }
  if (instruction.expectedAmountVnd !== booking.totalAmountVnd) {
    return {
      canPay: false,
      isExpiredByClock: false,
      isQrUrlTrusted,
      isContradictoryState: false,
      blockReason: 'Số tiền chuyển khoản và tổng tiền đơn hàng chưa khớp. Đã tạm khóa hướng dẫn, vui lòng tải lại.',
    }
  }
  if (paymentDeadlineMs === null) {
    return {
      canPay: false,
      isExpiredByClock: false,
      isQrUrlTrusted,
      isContradictoryState: false,
      blockReason: 'Không xác định được thời hạn thanh toán hợp lệ. Đã tạm ẩn hướng dẫn chuyển khoản, vui lòng tải lại thông tin.',
    }
  }
  if (isExpiredByClock) {
    return {
      canPay: false,
      isExpiredByClock: true,
      isQrUrlTrusted,
      isContradictoryState: false,
      blockReason: 'Đang kiểm tra thời hạn giữ chỗ. Hướng dẫn chuyển khoản đã tạm ẩn để tránh chuyển khoản quá hạn.',
    }
  }
  return { canPay: true, isExpiredByClock: false, isQrUrlTrusted, isContradictoryState: false, blockReason: null }
}

export type PaymentDisplayMode =
  | 'qr_ready'
  | 'manual_transfer_available'
  | 'incomplete_recovery'
  | 'blocked'

export function isDisplayableUnmaskedAccountNumber(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== 'string') return false
  const trimmed = raw.trim()
  if (!trimmed || trimmed.includes('*') || trimmed.includes('•')) return false
  return /^[0-9A-Za-z-]{6,32}$/.test(trimmed)
}

/**
 * R2-01 Payment Recovery decision:
 * - qr_ready: trusted HTTPS QR image loaded cleanly.
 * - manual_transfer_available: QR unavailable/failed, AND BE explicitly provided an unmasked accountNumber.
 * - incomplete_recovery: QR unavailable/failed AND only masked accountNumberMasked exists -> never ask customer to transfer manually.
 * - blocked: payment guard blocked (expired, wrong status, amount mismatch, etc.).
 */
export function resolvePaymentDisplayMode(
  booking: BookingDetail,
  qrImgFailed: boolean,
  nowMs: number = Date.now(),
): {
  mode: PaymentDisplayMode
  guard: PaymentActionGuard
  recoveryMessage: string | null
} {
  const guard = evaluatePaymentActionGuard(booking, nowMs)
  if (!guard.canPay || !booking.paymentInstruction) {
    return { mode: 'blocked', guard, recoveryMessage: guard.blockReason }
  }
  const hasWorkingQr = guard.isQrUrlTrusted && Boolean(booking.paymentInstruction.qrUrl) && !qrImgFailed
  if (hasWorkingQr) {
    return { mode: 'qr_ready', guard, recoveryMessage: null }
  }
  if (isDisplayableUnmaskedAccountNumber(booking.paymentInstruction.accountNumber)) {
    return { mode: 'manual_transfer_available', guard, recoveryMessage: null }
  }
  return {
    mode: 'incomplete_recovery',
    guard,
    recoveryMessage:
      'Hiện chưa thể hiển thị đầy đủ thông tin chuyển khoản. Vui lòng tải lại hướng dẫn thanh toán hoặc liên hệ bộ phận hỗ trợ.',
  }
}

export type CancelActionGuard = {
  canCancel: boolean
  isHoldExpiredByClock: boolean
  isContradictoryState: boolean
  hasPaymentException: boolean
  needsReload: boolean
  blockReason: string | null
}

/**
 * Evaluates whether a booking may be cancelled in UI based ONLY on bookingStatus, BE CANCEL action,
 * and valid booking holdExpiresAt (NEVER uses paymentInstruction.expiresAt as cancel deadline).
 * Mirrors BE BookingPaymentService.cancelBooking:
 * - Locks when holdExpiresAt is missing/malformed or expired.
 * - Locks contradictory PAID + PENDING_PAYMENT state and triggers reload.
 * - Blocks direct cancellation on EXCEPTION / REFUND_REQUIRED (BE-23: PAYMENT_EXCEPTION_REQUIRES_RECONCILIATION)
 *   while flagging hasPaymentException for explicit reconciliation notice.
 */
export function evaluateCancelActionGuard(booking: BookingDetail, nowMs: number = Date.now()): CancelActionGuard {
  const isContradictoryState = isContradictoryBookingPaymentState(booking)
  const hasPaymentException = booking.paymentStatus === 'EXCEPTION' || booking.paymentStatus === 'REFUND_REQUIRED'

  if (isContradictoryState) {
    return {
      canCancel: false,
      isHoldExpiredByClock: false,
      isContradictoryState: true,
      hasPaymentException,
      needsReload: true,
      blockReason: 'Trạng thái đơn và trạng thái thanh toán chưa đồng bộ. Đã tạm khóa hủy đơn, vui lòng tải lại.',
    }
  }
  if (booking.bookingStatus !== 'PENDING_PAYMENT') {
    return {
      canCancel: false,
      isHoldExpiredByClock: false,
      isContradictoryState: false,
      hasPaymentException,
      needsReload: false,
      blockReason: null,
    }
  }
  if (hasPaymentException) {
    return {
      canCancel: false,
      isHoldExpiredByClock: false,
      isContradictoryState: false,
      hasPaymentException: true,
      needsReload: false,
      blockReason: 'Đơn đặt chỗ đang có giao dịch ngoại lệ chờ bộ phận tài chính đối soát nên tạm khóa tự hủy. Vui lòng liên hệ bộ phận hỗ trợ kèm mã đơn.',
    }
  }
  if (!booking.allowedActions.includes('CANCEL')) {
    return {
      canCancel: false,
      isHoldExpiredByClock: false,
      isContradictoryState: false,
      hasPaymentException,
      needsReload: false,
      blockReason: 'Đơn đặt chỗ hiện không còn quyền hủy giữ chỗ.',
    }
  }
  const holdDeadlineMs = getBookingHoldDeadlineMs(booking)
  if (holdDeadlineMs === null) {
    return {
      canCancel: false,
      isHoldExpiredByClock: false,
      isContradictoryState: false,
      hasPaymentException,
      needsReload: true,
      blockReason: 'Không xác định được hạn giữ phòng hợp lệ. Đã tạm khóa hủy đơn, vui lòng tải lại thông tin.',
    }
  }
  if (nowMs >= holdDeadlineMs) {
    return {
      canCancel: false,
      isHoldExpiredByClock: true,
      isContradictoryState: false,
      hasPaymentException,
      needsReload: true,
      blockReason: 'Đã đến hạn giữ phòng. Hệ thống đang kiểm tra trạng thái mới nhất từ máy chủ.',
    }
  }
  return {
    canCancel: true,
    isHoldExpiredByClock: false,
    isContradictoryState: false,
    hasPaymentException,
    needsReload: false,
    blockReason: null,
  }
}

export function canCancelBookingUi(booking: BookingDetail, nowMs: number = Date.now()): boolean {
  return evaluateCancelActionGuard(booking, nowMs).canCancel
}

export function decodeBookingDetail(raw: unknown): BookingDetail {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !STRICT_UUID.test(raw.id)) {
    throw new CleanCoreApiError({
      message: 'Dữ liệu đơn đặt chỗ từ máy chủ không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_BOOKING_DETAIL',
    })
  }

  const rooms: BookingRoomView[] = Array.isArray(raw.rooms)
    ? raw.rooms.filter(isRecord).map(r => ({
        id: str(r, 'id'),
        cruiseCabinId: str(r, 'cruiseCabinId'),
        cabinTypeId: str(r, 'cabinTypeId'),
        cabinCode: str(r, 'cabinCode'),
        cabinTypeName: str(r, 'cabinTypeName'),
        minOccupancy: num(r, 'minOccupancy', 1),
        maxOccupancy: num(r, 'maxOccupancy', 2),
        roomPriceSnapshotVnd: num(r, 'roomPriceSnapshotVnd', 0),
        allocationStatus: str(r, 'allocationStatus'),
      }))
    : []

  const passengers: BookingPassengerView[] = Array.isArray(raw.passengers)
    ? raw.passengers.filter(isRecord).map(p => ({
        id: str(p, 'id'),
        bookingRoomId: str(p, 'bookingRoomId'),
        fullName: str(p, 'fullName'),
        dateOfBirth: optStr(p, 'dateOfBirth'),
        nationality: optStr(p, 'nationality'),
        passengerStatus: str(p, 'passengerStatus'),
        checkinStatus: str(p, 'checkinStatus'),
      }))
    : []

  let paymentInstruction: PaymentInstructionView | null = null
  if (isRecord(raw.paymentInstruction)) {
    const pi = raw.paymentInstruction
    paymentInstruction = {
      id: str(pi, 'id'),
      provider: str(pi, 'provider'),
      bankName: str(pi, 'bankName'),
      accountNumberMasked: str(pi, 'accountNumberMasked'),
      accountNumber: optStr(pi, 'accountNumber'),
      accountName: str(pi, 'accountName'),
      paymentReference: str(pi, 'paymentReference'),
      expectedAmountVnd: rawMoneyNum(pi, 'expectedAmountVnd'),
      currency: str(pi, 'currency', '').trim(),
      qrUrl: optStr(pi, 'qrUrl'),
      expiresAt: optStr(pi, 'expiresAt'),
      status: str(pi, 'status'),
    }
  }

  const allowedActions = Array.isArray(raw.allowedActions)
    ? raw.allowedActions.filter((a): a is string => typeof a === 'string')
    : []

  return {
    id: raw.id,
    bookingCode: str(raw, 'bookingCode'),
    cruiseId: str(raw, 'cruiseId'),
    bookerUserId: str(raw, 'bookerUserId'),
    servicePackageId: str(raw, 'servicePackageId'),
    packageCode: str(raw, 'packageCode'),
    packageName: str(raw, 'packageName'),
    bookingStatus: normalizeBookingStatus(raw.bookingStatus),
    paymentStatus: normalizePaymentStatus(raw.paymentStatus),
    passengerCount: num(raw, 'passengerCount', 0),
    roomTotalVnd: rawMoneyNum(raw, 'roomTotalVnd'),
    packageUnitPriceVnd: rawMoneyNum(raw, 'packageUnitPriceVnd'),
    packageTotalVnd: rawMoneyNum(raw, 'packageTotalVnd'),
    totalAmountVnd: rawMoneyNum(raw, 'totalAmountVnd'),
    currency: str(raw, 'currency', '').trim(),
    holdExpiresAt: optStr(raw, 'holdExpiresAt'),
    paymentReference: optStr(raw, 'paymentReference'),
    createdAt: str(raw, 'createdAt'),
    confirmedAt: optStr(raw, 'confirmedAt'),
    cancelledAt: optStr(raw, 'cancelledAt'),
    revision: num(raw, 'revision', 0),
    rooms,
    passengers,
    paymentInstruction,
    cruiseCode: str(raw, 'cruiseCode'),
    cruiseTitle: str(raw, 'cruiseTitle'),
    cruiseStatus: str(raw, 'cruiseStatus'),
    departureAt: str(raw, 'departureAt'),
    returnAt: str(raw, 'returnAt'),
    shipName: str(raw, 'shipName'),
    paidAmountVnd: num(raw, 'paidAmountVnd', 0),
    activeEntitlementCount: num(raw, 'activeEntitlementCount', 0),
    qrIssuanceAvailable: raw.qrIssuanceAvailable === true,
    allowedActions,
  }
}

export function buildBookingCreatePayload(input: BookingCreateRequest): Record<string, unknown> {
  const rooms = input.rooms.map(room => ({
    cruiseCabinId: room.cruiseCabinId.trim(),
    passengers: room.passengers.map(p => {
      const pax: Record<string, unknown> = {
        fullName: p.fullName.trim(),
        dateOfBirth: p.dateOfBirth.trim(),
        nationality: p.nationality.trim().toUpperCase(),
      }
      if (p.identityDocumentType?.trim()) pax.identityDocumentType = p.identityDocumentType.trim()
      if (p.identityDocumentNumber?.trim()) pax.identityDocumentNumber = p.identityDocumentNumber.trim()
      if (p.contactPhone?.trim()) pax.contactPhone = p.contactPhone.trim()
      return pax
    }),
  }))

  const payload: Record<string, unknown> = {
    cruiseId: input.cruiseId.trim(),
    servicePackageId: input.servicePackageId.trim(),
    rooms,
  }
  if (input.bookerContactEmail?.trim()) {
    payload.bookerContactEmail = input.bookerContactEmail.trim()
  }
  return payload
}

/**
 * Deterministic fingerprint covering ALL booking fields including contact email, phone, and identity documents.
 * Used with createIdempotencyAttempt so changing ANY field after an ambiguous timeout requires explicit resolution.
 */
export function fingerprintBookingPayload(payload: Record<string, unknown>): string {
  return JSON.stringify(payload)
}

export function createCleanCoreBooking(params: {
  body: BookingCreateRequest
  idempotencyKey: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const payload = buildBookingCreatePayload(params.body)
  return cleanCoreRequest({
    method: 'POST',
    path: '/bookings',
    auth: 'required',
    context: 'booking',
    idempotencyKey: params.idempotencyKey,
    body: payload,
    signal: params.signal,
    decode: raw => decodeBookingDetail(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function listMyCleanCoreBookings(params: {
  bookingStatus?: BookingStatus
  paymentStatus?: PaymentStatus
  cruisePhase?: BookingCruisePhase
  q?: string
  page?: number
  size?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  const query: Record<string, string | number | undefined> = {}
  if (params.bookingStatus) query.bookingStatus = params.bookingStatus
  if (params.paymentStatus) query.paymentStatus = params.paymentStatus
  if (params.cruisePhase === 'UPCOMING' || params.cruisePhase === 'COMPLETED') {
    query.cruisePhase = params.cruisePhase
  }
  if (params.q?.trim()) query.q = params.q.trim()
  if (params.page !== undefined && Number.isInteger(params.page) && params.page >= 0) query.page = params.page
  if (params.size !== undefined && Number.isInteger(params.size) && params.size >= 1 && params.size <= 100) query.size = params.size

  return cleanCoreRequest({
    method: 'GET',
    path: '/bookings/me',
    auth: 'required',
    context: 'booking',
    query,
    signal: params.signal,
    decode: raw => {
      if (!Array.isArray(raw)) {
        throw new CleanCoreApiError({
          message: 'Danh sách đơn đặt chỗ không đúng định dạng.',
          status: 502,
          kind: 'malformed',
          code: 'INVALID_BOOKING_LIST',
        })
      }
      return raw.map(decodeBookingDetail)
    },
    fetchImpl: params.fetchImpl,
  })
}

export function getCleanCoreBookingDetail(params: {
  bookingId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/bookings/${params.bookingId}`,
    auth: 'required',
    context: 'booking',
    signal: params.signal,
    decode: decodeBookingDetail,
    fetchImpl: params.fetchImpl,
  })
}

export function cancelCleanCoreBooking(params: {
  bookingId: string
  revision: number
  reason?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const rev = canonicalRevision(params.revision)
  return cleanCoreRequest({
    method: 'POST',
    path: `/bookings/${params.bookingId}/cancel`,
    auth: 'required',
    context: 'cancel',
    body: {
      revision: rev,
      reason: params.reason?.trim() || undefined,
    },
    signal: params.signal,
    decode: decodeBookingDetail,
    fetchImpl: params.fetchImpl,
  })
}

export function listCleanCoreBookingEntitlements(params: {
  bookingId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/bookings/${params.bookingId}/entitlements`,
    auth: 'required',
    context: 'booking',
    signal: params.signal,
    decode: (raw): readonly BookingEntitlementView[] => {
      if (!Array.isArray(raw)) return []
      return raw.filter(isRecord).map(item => ({
        id: str(item, 'id'),
        bookingId: str(item, 'bookingId'),
        bookingPassengerId: str(item, 'bookingPassengerId'),
        cruiseId: str(item, 'cruiseId'),
        cruiseOfferingId: str(item, 'cruiseOfferingId'),
        offeringName: str(item, 'offeringName'),
        entitlementSource: str(item, 'entitlementSource'),
        status: str(item, 'status'),
        validFrom: optStr(item, 'validFrom'),
        validTo: optStr(item, 'validTo'),
      }))
    },
    fetchImpl: params.fetchImpl,
  })
}

export function getCleanCoreBookingProvisioningStatus(params: {
  bookingId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/bookings/${params.bookingId}/provisioning-status`,
    auth: 'required',
    context: 'booking',
    signal: params.signal,
    decode: (raw): BookingProvisioningStatusView => {
      if (!isRecord(raw)) {
        throw new CleanCoreApiError({
          message: 'Không thể đọc trạng thái cấp tài khoản hành khách.',
          status: 502,
          kind: 'malformed',
          code: 'INVALID_PROVISIONING_STATUS',
        })
      }
      const passengers: PassengerProvisioningItem[] = Array.isArray(raw.passengers)
        ? raw.passengers.filter(isRecord).map(p => ({
            bookingPassengerId: str(p, 'bookingPassengerId'),
            fullName: str(p, 'fullName'),
            maskedPhone: optStr(p, 'maskedPhone'),
            linkKind: optStr(p, 'linkKind'),
            linkStatus: str(p, 'linkStatus'),
            provisioningStatus: str(p, 'provisioningStatus'),
            verifiedAt: optStr(p, 'verifiedAt'),
          }))
        : []

      let emailNotification: BookingEmailNotificationSummary | null = null
      if (isRecord(raw.emailNotification)) {
        emailNotification = {
          recipientMasked: optStr(raw.emailNotification, 'recipientMasked'),
          status: str(raw.emailNotification, 'status'),
          sentAt: optStr(raw.emailNotification, 'sentAt'),
        }
      }

      return {
        bookingId: str(raw, 'bookingId'),
        bookingCode: str(raw, 'bookingCode'),
        taskStatus: str(raw, 'taskStatus'),
        completedAt: optStr(raw, 'completedAt'),
        passengers,
        emailNotification,
      }
    },
    fetchImpl: params.fetchImpl,
  })
}
