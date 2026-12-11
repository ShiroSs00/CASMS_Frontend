import { ApiError, apiRequest } from '@/shared/api'
import { decodeQuote, type Quote, type QuoteLine, type QuoteRequest } from './quote-contract'
import { decodeBookingDetail, realBookingApi, serializeBooking, serializeCabinSelection, serializeV3PersonAddons, type BookingDetail, type BookingDraft } from './real-booking-api'
import { normalizeVoucherCode } from './v3-addons-api'
import { bookingRoomEvidence, cabinKey, isCabinUuid, isWholeVnd } from '../model/cabin-only-booking'
import type { BookingRecovery } from '../model/booking-agent'

export type BookingQuoteIntent = { quote: Quote; selection: string; idempotencyKey: string }

function quoteRequest(draft: BookingDraft): QuoteRequest {
  return {
    cruiseId: draft.cruiseId, currency: draft.currency, paymentPlan: draft.paymentPlan,
    ...(draft.cabinOnly ? { cabinOnly: true } : {}),
    passengers: draft.passengers.map(person => draft.cabinOnly
      ? { cabinId: person.cabinId, ...serializeV3PersonAddons(person) }
      : draft.legacyCabinOnly
        ? { cabinId: person.cabinId }
        : serializeCabinSelection(person, true)),
  }
}

export const quoteSelection = (draft: BookingDraft) => JSON.stringify(quoteRequest(draft))

function matchV3QuoteLines(passengers: BookingDraft['passengers'], lines: QuoteLine[]): boolean {
  if (passengers.length !== lines.length) return false
  const specs = passengers.map(person => ({
    cabinId: person.cabinId,
    servicePackageId: person.servicePackageId ?? null,
    servicePackageRevision: person.servicePackageId ? (person.servicePackageRevision ?? null) : null,
    requestedVoucher: person.servicePackageId ? (normalizeVoucherCode(person.packageVoucherCode) ?? null) : null,
    optionalInsuranceSelectionId: person.optionalInsuranceSelectionId ?? null,
  }))
  // Match voucher-constrained passengers first so they claim exact voucher lines
  specs.sort((a, b) => Number(b.requestedVoucher != null) - Number(a.requestedVoucher != null))
  const used = new Array<boolean>(lines.length).fill(false)
  for (const spec of specs) {
    const idx = lines.findIndex((line, i) => {
      if (used[i]) return false
      if ((line.cabinId ?? '') !== spec.cabinId) return false
      if ((line.servicePackageId ?? null) !== spec.servicePackageId) return false
      if (spec.servicePackageId && (line.servicePackageRevision ?? null) !== spec.servicePackageRevision) return false
      if ((line.optionalInsuranceSelectionId ?? null) !== spec.optionalInsuranceSelectionId) return false
      if (spec.requestedVoucher != null && normalizeVoucherCode(line.servicePackageVoucherCode) !== spec.requestedVoucher) return false
      return true
    })
    if (idx < 0) return false
    used[idx] = true
  }
  return true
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
    if (quote.lineItems.some(line => line.roomRateApprovalRevision == null || line.fareSelection != null
      || line.cabinSelectionMode !== 'PHYSICAL_CABIN' || !line.cabinId || line.cabinGroupKey !== cabinKey(line.cabinId))) {
      throw new ApiError('', 409, 'QUOTE_INVALIDATED')
    }
    if (!matchV3QuoteLines(draft.passengers, quote.lineItems)) {
      throw new ApiError('', 409, 'QUOTE_INVALIDATED')
    }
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
  if (first.fingerprint !== second.fingerprint || first.totalAmount !== second.totalAmount
    || first.policyVersion !== second.policyVersion || first.paymentPlan !== second.paymentPlan
    || first.currency !== second.currency) return false
  if (!cabinOnly) {
    return JSON.stringify(first.lineItems?.map(line => line.fareSelection)) === JSON.stringify(second.lineItems?.map(line => line.fareSelection))
  }
  const evidence = (quote: Quote) => JSON.stringify([
    quote.lineItems, quote.subtotalAmount, quote.taxesAndFeesAmount,
    quote.depositAmount, quote.remainingAmount, quote.finalPaymentDueAt, quote.expiresAt,
    quote.installments,
  ])
  const optMatch = (a: number | null, b: number | null) => b == null || a == null || a === b
  return evidence(first) === evidence(second)
    && optMatch(first.taxesAmount, second.taxesAmount)
    && optMatch(first.portFeesAmount, second.portFeesAmount)
    && optMatch(first.subtotalCabinAmount, second.subtotalCabinAmount)
    && optMatch(first.subtotalPackageGrossAmount, second.subtotalPackageGrossAmount)
    && optMatch(first.packageDiscountAmount, second.packageDiscountAmount)
    && optMatch(first.subtotalPackageAmount, second.subtotalPackageAmount)
    && optMatch(first.subtotalInsuranceAmount, second.subtotalInsuranceAmount)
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
  // D06-BE-01: GET /booking/quotes/{quoteId} may omit additive aggregate breakdown fields while persisting immutable lineItems & totals.
  // Preserve verified component breakdowns from the matching POST response without fabricating missing fields.
  const verified: Quote = draft.cabinOnly
    ? {
        ...readback,
        taxesAmount: readback.taxesAmount ?? quote.taxesAmount,
        portFeesAmount: readback.portFeesAmount ?? quote.portFeesAmount,
        subtotalCabinAmount: readback.subtotalCabinAmount ?? quote.subtotalCabinAmount,
        subtotalPackageGrossAmount: readback.subtotalPackageGrossAmount ?? quote.subtotalPackageGrossAmount,
        packageDiscountAmount: readback.packageDiscountAmount ?? quote.packageDiscountAmount,
        subtotalPackageAmount: readback.subtotalPackageAmount ?? quote.subtotalPackageAmount,
        subtotalInsuranceAmount: readback.subtotalInsuranceAmount ?? quote.subtotalInsuranceAmount,
      }
    : readback
  return { quote: verified, selection: quoteSelection(draft), idempotencyKey: crypto.randomUUID() }
}

export function quotedBookingRecovery(draft: BookingDraft, intent: BookingQuoteIntent): BookingRecovery {
  return { idempotencyKey: intent.idempotencyKey, cruiseId: draft.cruiseId,
    cabinOnlyQuoteId: draft.cabinOnly ? intent.quote.quoteId : undefined }
}

export type QuotedRoomPackageExpectation = { packageId: string; netPrice: number }

export function quotedRoomEvidence(quote: Quote) {
  if (quote.currency !== 'VND' || !isWholeVnd(quote.totalAmount) || !quote.lineItems?.length) throw new ApiError('', 502)
  const rooms = new Map<string, { cabinId: string; cabinType: string; passengerCount: number; packages: QuotedRoomPackageExpectation[] }>()
  for (const line of quote.lineItems) {
    if (!line.roomRateApprovalRevision || !line.cabinId || !line.cabinType) throw new ApiError('', 502)
    const room = rooms.get(line.cabinId) ?? { cabinId: line.cabinId, cabinType: line.cabinType, passengerCount: 0, packages: [] }
    room.passengerCount++
    if (line.servicePackageId) {
      room.packages.push({ packageId: line.servicePackageId, netPrice: line.packagePrice ?? 0 })
    }
    rooms.set(line.cabinId, room)
  }
  return { total: quote.totalAmount, rooms: [...rooms.values()] }
}

export function verifyBookedRooms(booking: BookingDetail, expected: ReturnType<typeof quotedRoomEvidence>) {
  const fail = () => { throw new ApiError('Chưa đối chiếu được phòng, hành khách, gói dịch vụ hoặc giá của đặt chỗ đã gửi.', 502) }
  if (!isCabinUuid(booking.bookingId) || booking.currency !== 'VND' || booking.agreedFareAmount !== expected.total
    || new Set(booking.passengers.map(person => person.bookingPassengerId)).size !== booking.passengers.length
    || (booking.bookingStatus === 'Draft' && !booking.holdExpiresAt)) return fail()
  // Reject legacy/unified fare contamination on V3 CABIN_ONLY bookings
  if (booking.passengers.some(person => person.farePackageOfferId || person.selectedFare)) return fail()
  const active = booking.passengers.filter(person => person.participationStatus === 'Active')
  const accounted = new Map(expected.rooms.map(room => [
    room.cabinId,
    { ...room, remainingPackages: [...room.packages] },
  ]))
  for (const person of active) {
    const room = accounted.get(person.cabinId ?? '')
    if (!room || room.passengerCount <= 0 || person.cabinType !== room.cabinType
      || person.requestedCabinCategory !== room.cabinType) return fail()
    room.passengerCount--
    if (person.tourPackageId) {
      // D06-R1.2: V3 independent SERVICE_BUNDLE persists via BookingPassengerPackage (tourPackageId/tourPackageType/agreedPackagePrice)
      if (person.tourPackageType != null && person.tourPackageType !== 'SERVICE_BUNDLE') return fail()
      const pkgIdx = room.remainingPackages.findIndex(pkg =>
        pkg.packageId === person.tourPackageId
        && (person.agreedPackagePrice == null || person.agreedPackagePrice === pkg.netPrice),
      )
      if (pkgIdx < 0) return fail()
      room.remainingPackages.splice(pkgIdx, 1)
    }
  }
  if ([...accounted.values()].some(room => room.passengerCount !== 0 || room.remainingPackages.length !== 0)
    || active.length !== booking.passengers.length) return fail()
  if (booking.passengers.some(person => person.roomGroupEvidence)) {
    const evidence = bookingRoomEvidence(booking)
    if (evidence.mode !== 'cabin-only' || evidence.groups.some(group => group.groupKey !== cabinKey(group.cabinId))) return fail()
  }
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
