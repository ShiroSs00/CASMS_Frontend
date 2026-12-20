/**
 * Isolated 3-stage booking submission orchestrator for Clean Core checkout:
 *   Stage A: Re-check quote (timeout/error NEVER creates ambiguousSubmit; NEVER skipped on retry).
 *   Stage B: POST /bookings with Idempotency-Key (timeout/network preserves exact key + payload in ambiguousSubmit).
 *   Stage C: GET /bookings/{id} readback after 201 (failure retries GET ONLY; NEVER re-POSTs).
 */

import { createIdempotencyAttempt } from '../../../shared/api/clean-core-client.ts'
import { CleanCoreApiError } from '../../../shared/api/clean-core-errors.ts'
import {
  buildBookingCreatePayload,
  fingerprintBookingPayload,
  type BookingCreateRequest,
  type BookingDetail,
} from '../api/clean-core-bookings-api.ts'
import type { PublicCruiseQuoteResponse } from '../api/clean-core-public-booking-api.ts'
import { formatVnd } from './clean-core-format.ts'

export type AmbiguousBookingSubmit = {
  key: string
  fingerprint: string
  payload: BookingCreateRequest
}

export type PendingBookingReadback = {
  bookingId: string
  bookingCode: string
  priceDiffNote: string | null
}

export type BookingSubmitDeps = {
  recheckQuote: (params: {
    cruiseId: string
    body: {
      servicePackageId: string
      rooms: Array<{ cruiseCabinId: string; passengerCount: number }>
    }
  }) => Promise<PublicCruiseQuoteResponse>
  postBooking: (params: { body: BookingCreateRequest; idempotencyKey: string }) => Promise<BookingDetail>
  readbackBooking: (params: { bookingId: string }) => Promise<BookingDetail>
  generateKey?: () => string
}

export type BookingSubmitOutcome =
  | { outcome: 'ignored_in_flight' }
  | { outcome: 'blocked_pending_readback'; pendingReadback: PendingBookingReadback }
  | { outcome: 'blocked_ambiguous_unresolved'; ambiguousSubmit: AmbiguousBookingSubmit; message: string }
  | { outcome: 'quote_missing'; message: string }
  | { outcome: 'quote_failed'; message: string }
  | { outcome: 'not_sellable'; latestQuote: PublicCruiseQuoteResponse; message: string }
  | { outcome: 'price_changed'; latestQuote: PublicCruiseQuoteResponse; diffVnd: number; message: string }
  | { outcome: 'payload_changed'; message: string }
  | { outcome: 'post_ambiguous'; ambiguousSubmit: AmbiguousBookingSubmit; message: string }
  | { outcome: 'post_failed'; message: string }
  | { outcome: 'readback_failed'; pendingReadback: PendingBookingReadback; message: string }
  | { outcome: 'completed'; bookingId: string; priceDiffNote: string | null }

export type BookingSubmitOrchestrator = {
  submitFresh: (params: {
    cruiseId: string
    requestBody: BookingCreateRequest
    reviewedQuote: PublicCruiseQuoteResponse | null
  }) => Promise<BookingSubmitOutcome>
  retryAmbiguousPost: (params: { reviewedQuote: PublicCruiseQuoteResponse | null }) => Promise<BookingSubmitOutcome>
  retryReadbackOnly: () => Promise<BookingSubmitOutcome>
  clearAmbiguousSubmit: () => void
  getState: () => {
    inFlight: boolean
    ambiguousSubmit: AmbiguousBookingSubmit | null
    pendingReadback: PendingBookingReadback | null
  }
}

export function createBookingSubmitOrchestrator(deps: BookingSubmitDeps): BookingSubmitOrchestrator {
  const attempt = createIdempotencyAttempt(deps.generateKey)
  let inFlight = false
  let ambiguousSubmit: AmbiguousBookingSubmit | null = null
  let pendingReadback: PendingBookingReadback | null = null

  async function runStageCReadback(created: BookingDetail, reviewedQuote: PublicCruiseQuoteResponse | null): Promise<BookingSubmitOutcome> {
    const priceDiffNote =
      reviewedQuote && created.totalAmountVnd !== reviewedQuote.totalAmountVnd
        ? `Số tiền đơn vừa tạo (${formatVnd(created.totalAmountVnd)}) khác báo giá vừa xem (${formatVnd(reviewedQuote.totalAmountVnd)}). Vui lòng kiểm tra kỹ trước khi chuyển khoản.`
        : null

    try {
      await deps.readbackBooking({ bookingId: created.id })
      pendingReadback = null
      return {
        outcome: 'completed',
        bookingId: created.id,
        priceDiffNote,
      }
    } catch (err) {
      pendingReadback = {
        bookingId: created.id,
        bookingCode: created.bookingCode,
        priceDiffNote,
      }
      return {
        outcome: 'readback_failed',
        pendingReadback,
        message:
          err instanceof CleanCoreApiError
            ? err.message
            : 'Hệ thống đã tạo đơn nhưng chưa tải kịp chi tiết đơn. Vui lòng thử tải lại chi tiết đơn (không đặt lại).',
      }
    }
  }

  async function runStageBPost(
    requestBody: BookingCreateRequest,
    reviewedQuote: PublicCruiseQuoteResponse | null,
    explicitRetryKey?: string,
  ): Promise<BookingSubmitOutcome> {
    const serialized = buildBookingCreatePayload(requestBody)
    const fingerprint = fingerprintBookingPayload(serialized)

    let idempotencyKey: string
    try {
      idempotencyKey = explicitRetryKey ?? attempt.keyFor(fingerprint)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.code === 'IDEMPOTENCY_PAYLOAD_CHANGED') {
        return {
          outcome: 'payload_changed',
          message:
            'Thông tin đã thay đổi so với lần gửi trước chưa rõ kết quả. Vui lòng kiểm tra "Đơn của tôi" để tránh tạo trùng đơn trước khi bắt đầu yêu cầu mới.',
        }
      }
      throw err
    }

    let created: BookingDetail
    try {
      created = await deps.postBooking({
        body: requestBody,
        idempotencyKey,
      })
    } catch (err) {
      if (err instanceof CleanCoreApiError) {
        if (err.kind === 'timeout' || err.kind === 'network') {
          ambiguousSubmit = { key: idempotencyKey, fingerprint, payload: requestBody }
          return {
            outcome: 'post_ambiguous',
            ambiguousSubmit,
            message:
              'Chưa xác định được kết quả đặt chỗ do gián đoạn mạng hoặc quá thời gian chờ. Bạn nên kiểm tra "Đơn của tôi" trước hoặc thử gửi lại đúng yêu cầu này.',
          }
        }
        return { outcome: 'post_failed', message: err.message }
      }
      return { outcome: 'post_failed', message: 'Không thể xác nhận giữ chỗ lúc này. Vui lòng kiểm tra lại.' }
    }

    // Stage B succeeded (201): clear idempotency attempt & ambiguous state before Stage C readback.
    attempt.reset()
    ambiguousSubmit = null

    return runStageCReadback(created, reviewedQuote)
  }

  return {
    async submitFresh({ cruiseId, requestBody, reviewedQuote }) {
      if (inFlight) return { outcome: 'ignored_in_flight' }
      if (pendingReadback) {
        return { outcome: 'blocked_pending_readback', pendingReadback }
      }
      if (!reviewedQuote) {
        return {
          outcome: 'quote_missing',
          message: 'Chưa có báo giá hợp lệ được xác nhận. Vui lòng kiểm tra báo giá trước khi giữ chỗ.',
        }
      }

      // If a previous Stage B POST is still unresolved, block accidental fresh submit.
      if (ambiguousSubmit) {
        const currentFp = fingerprintBookingPayload(buildBookingCreatePayload(requestBody))
        if (currentFp !== ambiguousSubmit.fingerprint) {
          return {
            outcome: 'payload_changed',
            message:
              'Thông tin đã thay đổi so với lần gửi trước chưa rõ kết quả. Vui lòng kiểm tra "Đơn của tôi" để tránh tạo trùng đơn trước khi bắt đầu yêu cầu mới.',
          }
        }
        return {
          outcome: 'blocked_ambiguous_unresolved',
          ambiguousSubmit,
          message:
            'Lần gửi giữ chỗ trước chưa xác định được kết quả. Vui lòng kiểm tra "Đơn của tôi", thử gửi lại đúng yêu cầu cũ hoặc xác nhận tạo yêu cầu mới.',
        }
      }

      inFlight = true
      try {
        // STAGE A: Quote re-check (isolated — errors here NEVER set ambiguousSubmit or touch Idempotency-Key)
        let latestQuote: PublicCruiseQuoteResponse
        try {
          latestQuote = await deps.recheckQuote({
            cruiseId,
            body: {
              servicePackageId: requestBody.servicePackageId,
              rooms: requestBody.rooms.map(r => ({
                cruiseCabinId: r.cruiseCabinId,
                passengerCount: r.passengers.length,
              })),
            },
          })
        } catch (err) {
          const message =
            err instanceof CleanCoreApiError && (err.kind === 'timeout' || err.kind === 'network')
              ? 'Kiểm tra lại báo giá bị gián đoạn hoặc quá thời gian chờ. Hệ thống chưa gửi yêu cầu giữ chỗ — vui lòng thử xác nhận lại.'
              : err instanceof CleanCoreApiError
                ? err.message
                : 'Không thể kiểm tra lại báo giá lúc này. Hệ thống chưa gửi yêu cầu giữ chỗ.'
          return { outcome: 'quote_failed', message }
        }

        if (!latestQuote.sellable || !latestQuote.transactionReady) {
          return {
            outcome: 'not_sellable',
            latestQuote,
            message: 'Chuyến du thuyền hiện tạm dừng nhận giữ chỗ mới. Lựa chọn của bạn vẫn được giữ nguyên.',
          }
        }

        if (latestQuote.totalAmountVnd !== reviewedQuote.totalAmountVnd) {
          const diffVnd = latestQuote.totalAmountVnd - reviewedQuote.totalAmountVnd
          return {
            outcome: 'price_changed',
            latestQuote,
            diffVnd,
            message: `Giá vừa thay đổi ${diffVnd > 0 ? '+' : ''}${formatVnd(diffVnd)} (từ ${formatVnd(reviewedQuote.totalAmountVnd)} sang ${formatVnd(latestQuote.totalAmountVnd)}). Vui lòng xem lại tổng tiền mới trước khi xác nhận giữ chỗ.`,
          }
        }

        // STAGE B + C: POST /bookings -> GET /bookings/{id}
        return await runStageBPost(requestBody, latestQuote)
      } finally {
        inFlight = false
      }
    },

    async retryAmbiguousPost({ reviewedQuote }) {
      if (inFlight) return { outcome: 'ignored_in_flight' }
      if (pendingReadback) {
        return { outcome: 'blocked_pending_readback', pendingReadback }
      }
      if (!ambiguousSubmit) {
        return {
          outcome: 'post_failed',
          message: 'Không có yêu cầu giữ chỗ nào đang chờ thử lại.',
        }
      }

      inFlight = true
      try {
        // Retry Stage B with the EXACT preserved Idempotency-Key & payload (Stage A was already confirmed before Stage B ran)
        return await runStageBPost(ambiguousSubmit.payload, reviewedQuote, ambiguousSubmit.key)
      } finally {
        inFlight = false
      }
    },

    async retryReadbackOnly() {
      if (inFlight) return { outcome: 'ignored_in_flight' }
      if (!pendingReadback) {
        return { outcome: 'post_failed', message: 'Không có đơn nào đang chờ tải lại chi tiết.' }
      }

      inFlight = true
      const current = pendingReadback
      try {
        await deps.readbackBooking({ bookingId: current.bookingId })
        pendingReadback = null
        return {
          outcome: 'completed',
          bookingId: current.bookingId,
          priceDiffNote: current.priceDiffNote,
        }
      } catch (err) {
        return {
          outcome: 'readback_failed',
          pendingReadback: current,
          message:
            err instanceof CleanCoreApiError
              ? err.message
              : 'Chưa tải được chi tiết đơn vừa tạo. Vui lòng thử lại.',
        }
      } finally {
        inFlight = false
      }
    },

    clearAmbiguousSubmit() {
      if (inFlight) return
      attempt.reset()
      ambiguousSubmit = null
    },

    getState() {
      return {
        inFlight,
        ambiguousSubmit,
        pendingReadback,
      }
    },
  }
}
