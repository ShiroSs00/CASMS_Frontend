import { ApiError, apiRequest } from '@/shared/api'
import { decodeQuote, type Quote, type QuoteLine, type QuoteRequest } from './quote-contract'
import { decodeBookingDetail, realBookingApi, serializeBooking, serializeCabinSelection, serializeV3CabinSelection, type BookingDetail, type BookingDraft } from './real-booking-api'
import { bookingRoomEvidence, cabinKey, isCabinUuid, isWholeVnd } from '../model/cabin-only-booking'
import type { BookingRecovery } from '../model/booking-agent'

export type BookingQuoteIntent = { quote: Quote; selection: string; idempotencyKey: string }

function quoteRequest(draft: BookingDraft): QuoteRequest {
  return {
    cruiseId: draft.cruiseId, currency: draft.currency, paymentPlan: draft.paymentPlan,
    ...(draft.cabinOnly ? { cabinOnly: true } : {}),
    passengers: draft.passengers.map(person => draft.cabinOnly
      ? serializeV3CabinSelection(person)
      : draft.legacyCabinOnly
        ? { cabinId: person.cabinId }
        : serializeCabinSelection(person, true)),
  }
}

export const quoteSelection = (draft: BookingDraft) => JSON.stringify(quoteRequest(draft))

function normalizeVoucher(code: string | null | undefined) {
  const trimmed = code?.trim()
  return trimmed ? trimmed.toUpperCase() : null
}

function v3TupleKey(item: {
  cabinId: string | null | undefined
  servicePackageId?: string | null
  servicePackageRevision?: number | null
  packageVoucherCode?: string | null
  optionalInsuranceSelectionId?: string | null
}, includeVoucher: boolean) {
  return JSON.stringify([
    item.cabinId ?? '',
    item.servicePackageId?.trim() || null,
    item.servicePackageId?.trim() ? (item.servicePackageRevision ?? null) : null,
    includeVoucher ? normalizeVoucher(item.packageVoucherCode) : null,
    item.optionalInsuranceSelectionId?.trim() || null,
  ])
}

function matchesCabinOnlyQuoteLines(lines: QuoteLine[], passengers: BookingDraft['passengers']) {
  if (lines.length !== passengers.length) return false
  for (const line of lines) {
    if (line.roomRateApprovalRevision == null || line.fareSelection != null
      || line.cabinSelectionMode !== 'PHYSICAL_CABIN' || !line.cabinId
      || (line.tourPackageId ?? '') !== '' || line.cabinGroupKey !== cabinKey(line.cabinId)) return false
  }
  const remaining = [...lines]
  for (const person of passengers) {
    const hasExplicitVoucher = Boolean(person.packageVoucherCode?.trim())
    const expectedKey = v3TupleKey(person, hasExplicitVoucher)
    const idx = remaining.findIndex(line => v3TupleKey({
      cabinId: line.cabinId,
      servicePackageId: line.servicePackageId,
      servicePackageRevision: person.servicePackageRevision != null ? line.servicePackageRevision : null,
      packageVoucherCode: line.servicePackageVoucherCode,
      optionalInsuranceSelectionId: line.optionalInsuranceSelectionId,
    }, hasExplicitVoucher) === expectedKey)
    if (idx < 0) return false
    remaining.splice(idx, 1)
  }
  return remaining.length === 0
}

function valid(quote: Quote, draft: BookingDraft) {
  if (quote.currency !== draft.currency || quote.status !== 'ACTIVE' || !quote.expiresAt || Date.parse(quote.expiresAt) <= Date.now()
    || quote.totalAmount == null || !quote.policyVersion || !quote.fingerprint || !quote.lineItems
    || quote.lineItems.length !== draft.passengers.length) throw new ApiError('', 409, 'QUOTE_INVALIDATED')
  if (quote.paymentPlan !== draft.paymentPlan) {
    if (draft.cabinOnly && quote.paymentPlan === 'FULL') {
      throw new ApiError('', 422, 'PAYMENT_SCHEDULE_UNAVAILABLE', { eligiblePaymentPlans: ['FULL'] })
    }
    throw new ApiError('', 409, 'QUOTE_INVALIDATED')
  }
  if (draft.cabinOnly) {
    if (!matchesCabinOnlyQuoteLines(quote.lineItems, draft.passengers)) throw new ApiError('', 409, 'QUOTE_INVALIDATED')
    return
  }
  if (quote.lineItems.some((line, index) => {
    const person = draft.passengers[index], fare = Boolean(person.farePackageOfferId)
    if ((line.cabinId ?? '') !== person.cabinId || (line.tourPackageId ?? '') !== person.tourPackageId
      || Boolean(line.fareSelection) !== fare || line.roomRateApprovalRevision != null) return true
    if (!fare) return false
    const captured = line.fareSelection
    const mode = person.cabinSelectionMode ?? 'PHYSICAL_CABIN'
    const group = person.cabinGroupKey?.trim() || (mode === 'CATEGORY_HOLD' ? 'BOOKING_GROUP' : cabinKey(person.cabinId))
    return !captured || captured.offerId !== person.farePackageOfferId || captured.priceRevisionId !== person.farePackagePriceRevisionId
      || line.cabinSelectionMode !== mode || line.cabinGroupKey !== group
  })) throw new ApiError('', 409, 'QUOTE_INVALIDATED')
}

function sameQuote(first: Quote, second: Quote, cabinOnly?: boolean) {
  if (first.fingerprint !== second.fingerprint || first.totalAmount !== second.totalAmount || first.policyVersion !== second.policyVersion) return false
  if (!cabinOnly) {
    return JSON.stringify(first.lineItems?.map(line => line.fareSelection)) === JSON.stringify(second.lineItems?.map(line => line.fareSelection))
  }
  const evidence = (quote: Quote) => JSON.stringify([
    quote.lineItems, quote.subtotalCabinAmount, quote.subtotalPackageGrossAmount, quote.packageDiscountAmount,
    quote.subtotalPackageAmount, quote.subtotalInsuranceAmount, quote.subtotalAmount, quote.taxesAndFeesAmount,
    quote.depositAmount, quote.remainingAmount, quote.finalPaymentDueAt, quote.expiresAt,
  ])
  return evidence(first) === evidence(second)
    && (second.taxesAmount == null || first.taxesAmount === second.taxesAmount)
    && (second.portFeesAmount == null || first.portFeesAmount === second.portFeesAmount)
}

function fareLineKey(line: Pick<QuoteLine, 'cabinId' | 'cabinSelectionMode' | 'cabinGroupKey' | 'fareSelection'>) {
  return JSON.stringify([line.cabinId ?? null, line.cabinSelectionMode, line.cabinGroupKey, line.fareSelection])
}

export function matchesBookedFares(quote: Quote, booking: BookingDetail) {
  const lines = quote.lineItems?.filter(line => line.fareSelection) ?? []
  if (!lines.length) return true
  const quoted = lines.map(fareLineKey).sort()
  const booked = booking.passengers.map(person => fareLineKey({
    cabinId: person.cabinId ?? null, cabinSelectionMode: person.cabinSelectionMode,
    cabinGroupKey: person.cabinGroupKey, fareSelection: person.selectedFare,
  })).sort()
  return quoted.length === booked.length && quoted.every((line, index) => line === booked[index])
}

export async function requestBookingQuote(draft: BookingDraft): Promise<BookingQuoteIntent> {
  if (!draft.currency) throw new ApiError('Cần xác minh tiền tệ trước khi lấy báo giá.', 422)
  const value = await apiRequest<Quote & { guestToken?: string }>('/booking/quotes', { method: 'POST', body: quoteRequest(draft) })
  const quote = decodeQuote(value, draft.cruiseId)
  valid(quote, draft)
  if (draft.cabinOnly && (quote.taxesAmount == null || quote.portFeesAmount == null)) throw new ApiError('', 409, 'QUOTE_INVALIDATED')
  if (value.guestToken) throw new ApiError('Phiên báo giá chưa được xác minh cho tài khoản nhân viên.', 401)
  const readback = decodeQuote(await apiRequest('/booking/quotes/' + encodeURIComponent(quote.quoteId)), draft.cruiseId, quote.quoteId)
  valid(readback, draft)
  if (!sameQuote(quote, readback, draft.cabinOnly)) throw new ApiError('', 409, 'QUOTE_INVALIDATED')
  // The audited GET exposes only the aggregate. Keep the component amounts from the verified POST.
  const verified = draft.cabinOnly ? { ...readback, taxesAmount: quote.taxesAmount, portFeesAmount: quote.portFeesAmount } : readback
  return { quote: verified, selection: quoteSelection(draft), idempotencyKey: crypto.randomUUID() }
}

export function quotedBookingRecovery(draft: BookingDraft, intent: BookingQuoteIntent): BookingRecovery {
  return { idempotencyKey: intent.idempotencyKey, cruiseId: draft.cruiseId,
    cabinOnlyQuoteId: draft.cabinOnly ? intent.quote.quoteId : undefined }
}

function quotedRoomEvidence(quote: Quote) {
  if (quote.currency !== 'VND' || !isWholeVnd(quote.totalAmount) || !quote.lineItems?.length) throw new ApiError('', 502)
  const rooms = new Map<string, { cabinId: string; cabinType: string; passengerCount: number }>()
  for (const line of quote.lineItems) {
    if (!line.roomRateApprovalRevision || !line.cabinId || !line.cabinType) throw new ApiError('', 502)
    const room = rooms.get(line.cabinId)
    if (room) room.passengerCount++
    else rooms.set(line.cabinId, { cabinId: line.cabinId, cabinType: line.cabinType, passengerCount: 1 })
  }
  return { total: quote.totalAmount, rooms: [...rooms.values()] }
}

function verifyBookedRooms(booking: BookingDetail, expected: ReturnType<typeof quotedRoomEvidence>) {
  const fail = () => { throw new ApiError('Chưa đối chiếu được phòng, hành khách hoặc giá của đặt chỗ đã gửi.', 502) }
  if (!isCabinUuid(booking.bookingId) || booking.currency !== 'VND' || booking.agreedFareAmount !== expected.total
    || new Set(booking.passengers.map(person => person.bookingPassengerId)).size !== booking.passengers.length
    || (booking.bookingStatus === 'Draft' && !booking.holdExpiresAt)) return fail()
  if (booking.passengers.some(person => person.farePackageOfferId || person.tourPackageId)) return fail()
  const active = booking.passengers.filter(person => person.participationStatus === 'Active')
  const accounted = new Map(expected.rooms.map(room => [room.cabinId, { ...room }]))
  for (const person of active) {
    const room = accounted.get(person.cabinId ?? '')
    if (!room || room.passengerCount <= 0 || person.cabinType !== room.cabinType
      || person.requestedCabinCategory !== room.cabinType) return fail()
    room.passengerCount--
  }
  if ([...accounted.values()].some(room => room.passengerCount !== 0) || active.length !== booking.passengers.length) return fail()
  if (booking.passengers.some(person => person.roomGroupEvidence)) {
    const evidence = bookingRoomEvidence(booking)
    if (evidence.mode !== 'cabin-only' || evidence.groups.some(group => group.groupKey !== cabinKey(group.cabinId))) return fail()
  }
  // The audited read model omits group metadata for non-fare bookings.
  // Callers can acknowledge the persisted booking and show the missing group evidence explicitly.
  return booking
}

export async function createQuotedBooking(draft: BookingDraft, intent: BookingQuoteIntent, beforeWrite?: () => void) {
  if (intent.selection !== quoteSelection(draft)) throw new ApiError('', 409, 'QUOTE_SELECTION_MISMATCH')
  valid(intent.quote, draft)
  const actual = decodeQuote(await apiRequest('/booking/quotes/' + encodeURIComponent(intent.quote.quoteId)), draft.cruiseId, intent.quote.quoteId)
  valid(actual, draft)
  if (!sameQuote(actual, intent.quote, draft.cabinOnly)) throw new ApiError('', 409, 'QUOTE_INVALIDATED')
  const expected = draft.cabinOnly ? quotedRoomEvidence(actual) : null
  beforeWrite?.()
  const saved = decodeBookingDetail(await apiRequest('/booking', {
    method: 'POST', idempotencyKey: intent.idempotencyKey,
    body: { ...serializeBooking(draft), quoteId: actual.quoteId },
  }))
  if (saved.cruiseId !== draft.cruiseId || saved.currency !== actual.currency || saved.agreedFareAmount !== actual.totalAmount
    || !matchesBookedFares(actual, saved)) throw new ApiError('', 502)
  if (!expected) return saved
  if (saved.bookingStatus !== 'Draft') throw new ApiError('', 502)
  verifyBookedRooms(saved, expected)
  // Once the write returned successfully, a failed read is an uncertain result, including a 404.
  const latest = await realBookingApi.get(saved.bookingId).catch(() => { throw new ApiError('', 502) })
  if (latest.cruiseId !== draft.cruiseId || latest.bookingReference !== saved.bookingReference) throw new ApiError('', 502)
  return verifyBookedRooms(latest, expected)
}

export async function recoverQuotedBooking(intent: BookingRecovery, signal?: AbortSignal) {
  const saved = decodeBookingDetail(await apiRequest('/booking/recovery', { query: { idempotencyKey: intent.idempotencyKey }, signal }))
  if (saved.cruiseId !== intent.cruiseId) throw new ApiError('Kết quả phục hồi chưa khớp chuyến đã gửi. Không tạo lại đặt chỗ.', 502)
  if (!intent.cabinOnlyQuoteId) return saved
  const path = '/booking/quotes/' + encodeURIComponent(intent.cabinOnlyQuoteId)
  const response = await apiRequest(path, { signal }).catch(() => { throw new ApiError('', 502) })
  const quote = decodeQuote(response, intent.cruiseId, intent.cabinOnlyQuoteId)
  return verifyBookedRooms(saved, quotedRoomEvidence(quote))
}
