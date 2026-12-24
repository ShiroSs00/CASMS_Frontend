/**
 * Isolated 3-stage booking submission orchestrator for Clean Core checkout (P04-R3):
 *   Stage A: Re-check quote (timeout/error NEVER creates ambiguousSubmit; NEVER skipped on retry).
 *   Stage B: POST /bookings with Idempotency-Key (timeout/network preserves exact key + payload in ambiguousSubmit;
 *            distinguishes internal IDEMPOTENCY_PAYLOAD_CHANGED from BE 409 IDEMPOTENCY_CONFLICT).
 *   Stage C: GET /bookings/{id} readback after 201 (failure retries GET ONLY; NEVER re-POSTs).
 * Preserves BE `code`, `field`, `status`, and exact `submittedSnapshot` on every error outcome.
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
import type { SubmittedBookingSnapshot } from './booking-selection.ts'
import { formatVnd } from './clean-core-format.ts'

export type AmbiguousBookingSubmit = {
  key: string
  fingerprint: string
  payload: BookingCreateRequest
  snapshot: SubmittedBookingSnapshot | null
  conflictFromServer?: boolean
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
    signal?: AbortSignal
  }) => Promise<PublicCruiseQuoteResponse>
  postBooking: (params: {
    body: BookingCreateRequest
    idempotencyKey: string
    signal?: AbortSignal
  }) => Promise<BookingDetail>
  readbackBooking: (params: { bookingId: string; signal?: AbortSignal }) => Promise<BookingDetail>
  generateKey?: () => string
}

export type BookingSubmitErrorMeta = {
  status?: number
  code?: string
  field?: string
  snapshot?: SubmittedBookingSnapshot | null
}

export type BookingSubmitOutcome =
  | { outcome: 'ignored_in_flight' }
  | { outcome: 'aborted' }
  | { outcome: 'blocked_pending_readback'; pendingReadback: PendingBookingReadback }
  | { outcome: 'blocked_ambiguous_unresolved'; ambiguousSubmit: AmbiguousBookingSubmit; message: string }
  | { outcome: 'quote_missing'; message: string }
  | ({ outcome: 'quote_failed'; message: string } & BookingSubmitErrorMeta)
  | { outcome: 'not_sellable'; latestQuote: PublicCruiseQuoteResponse; message: string }
  | { outcome: 'price_changed'; latestQuote: PublicCruiseQuoteResponse; diffVnd: number; message: string }
  | { outcome: 'payload_changed'; message: string }
  | ({ outcome: 'idempotency_conflict'; ambiguousSubmit: AmbiguousBookingSubmit; message: string } & BookingSubmitErrorMeta)
  | ({ outcome: 'post_ambiguous'; ambiguousSubmit: AmbiguousBookingSubmit; message: string } & BookingSubmitErrorMeta)
  | ({ outcome: 'post_failed'; message: string } & BookingSubmitErrorMeta)
  | ({ outcome: 'readback_failed'; pendingReadback: PendingBookingReadback; message: string } & BookingSubmitErrorMeta)
  | { outcome: 'completed'; bookingId: string; priceDiffNote: string | null }

export type BookingSubmitOrchestrator = {
  submitFresh: (params: {
    cruiseId: string
    requestBody: BookingCreateRequest
    snapshot?: SubmittedBookingSnapshot | null
    reviewedQuote: PublicCruiseQuoteResponse | null
    signal?: AbortSignal
  }) => Promise<BookingSubmitOutcome>
  retryAmbiguousPost: (params: {
    reviewedQuote: PublicCruiseQuoteResponse | null
    signal?: AbortSignal
  }) => Promise<BookingSubmitOutcome>
  retryReadbackOnly: (params?: { signal?: AbortSignal }) => Promise<BookingSubmitOutcome>
  clearAmbiguousSubmit: () => void
  getState: () => {
    inFlight: boolean
    ambiguousSubmit: AmbiguousBookingSubmit | null
    pendingReadback: PendingBookingReadback | null
  }
}

function extractApiErrorMeta(err: unknown, snapshot: SubmittedBookingSnapshot | null): BookingSubmitErrorMeta {
  if (err instanceof CleanCoreApiError) {
    return {
      status: err.status,
      code: err.code,
      field: err.field,
      snapshot,
    }
  }
  return { snapshot }
}

export function createBookingSubmitOrchestrator(deps: BookingSubmitDeps): BookingSubmitOrchestrator {
  const attempt = createIdempotencyAttempt(deps.generateKey)
  let inFlight = false
  let ambiguousSubmit: AmbiguousBookingSubmit | null = null
  let pendingReadback: PendingBookingReadback | null = null

  async function runStageCReadback(
    created: BookingDetail,
    reviewedQuote: PublicCruiseQuoteResponse | null,
    signal?: AbortSignal,
  ): Promise<BookingSubmitOutcome> {
    const priceDiffNote =
      reviewedQuote && created.totalAmountVnd !== reviewedQuote.totalAmountVnd
        ? `Số tiền đơn vừa tạo (${formatVnd(created.totalAmountVnd)}) khác báo giá vừa xem (${formatVnd(reviewedQuote.totalAmountVnd)}). Vui lòng kiểm tra kỹ trước khi chuyển khoản.`
        : null

    try {
      await deps.readbackBooking({ bookingId: created.id, signal })
      if (signal?.aborted) return { outcome: 'aborted' }
      pendingReadback = null
      return {
        outcome: 'completed',
        bookingId: created.id,
        priceDiffNote,
      }
    } catch (err) {
      if (signal?.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) {
        return { outcome: 'aborted' }
      }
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
        ...extractApiErrorMeta(err, null),
      }
    }
  }

  async function runStageBPost(
    requestBody: BookingCreateRequest,
    snapshot: SubmittedBookingSnapshot | null,
    reviewedQuote: PublicCruiseQuoteResponse | null,
    explicitRetryKey?: string,
    signal?: AbortSignal,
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
            'Thông tin đã thay đổi so với lần gửi trước chưa rõ kết quả. Vui lòng kiểm tra "Đơn tôi đặt" để tránh tạo trùng đơn trước khi bắt đầu yêu cầu mới.',
        }
      }
      throw err
    }

    let created: BookingDetail
    try {
      created = await deps.postBooking({
        body: requestBody,
        idempotencyKey,
        signal,
      })
      if (signal?.aborted) return { outcome: 'aborted' }
    } catch (err) {
      if (signal?.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) {
        return { outcome: 'aborted' }
      }
      if (err instanceof CleanCoreApiError) {
        const isUncertainPost =
          err.kind === 'timeout'
          || err.kind === 'network'
          || err.kind === 'malformed'
          || err.status === 408
          || err.status === 500
          || err.status === 502
          || err.status === 504
          || (err.status === 503 && err.code !== 'PAYMENT_UNAVAILABLE')
        if (isUncertainPost) {
          ambiguousSubmit = { key: idempotencyKey, fingerprint, payload: requestBody, snapshot, conflictFromServer: false }
          return {
            outcome: 'post_ambiguous',
            ambiguousSubmit,
            message:
              'Chưa xác định được kết quả đặt chỗ do gián đoạn kết nối hoặc phản hồi chưa đầy đủ. Bạn nên kiểm tra "Đơn tôi đặt" trước hoặc thử gửi lại đúng yêu cầu này.',
            ...extractApiErrorMeta(err, snapshot),
          }
        }
        if (err.status === 409 && err.code === 'IDEMPOTENCY_CONFLICT') {
          // BE rejected key reuse with different intent: keep recovery state, block auto-retry/key-rotation until explicit user action
          ambiguousSubmit = { key: idempotencyKey, fingerprint, payload: requestBody, snapshot, conflictFromServer: true }
          return {
            outcome: 'idempotency_conflict',
            ambiguousSubmit,
            message: err.message,
            ...extractApiErrorMeta(err, snapshot),
          }
        }
        // Definitive HTTP error (400/409/422/503) means this attempt did not create an unknown booking
        attempt.reset()
        ambiguousSubmit = null
        return {
          outcome: 'post_failed',
          message: err.message,
          ...extractApiErrorMeta(err, snapshot),
        }
      }
      return {
        outcome: 'post_failed',
        message: 'Không thể xác nhận giữ chỗ lúc này. Vui lòng kiểm tra lại.',
        snapshot,
      }
    }

    // Stage B succeeded (201, including idempotent replay returning 201 for existing booking)
    attempt.reset()
    ambiguousSubmit = null

    return runStageCReadback(created, reviewedQuote, signal)
  }

  return {
    async submitFresh({ cruiseId, requestBody, snapshot = null, reviewedQuote, signal }) {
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
        if (ambiguousSubmit.conflictFromServer) {
          return {
            outcome: 'idempotency_conflict',
            ambiguousSubmit,
            message:
              'Yêu cầu đặt chỗ trước đó đang có xung đột định danh gửi đơn. Vui lòng kiểm tra "Đơn tôi đặt" rồi chọn tạo yêu cầu mới khi đã xác nhận.',
            status: 409,
            code: 'IDEMPOTENCY_CONFLICT',
            snapshot,
          }
        }
        const currentFp = fingerprintBookingPayload(buildBookingCreatePayload(requestBody))
        if (currentFp !== ambiguousSubmit.fingerprint) {
          return {
            outcome: 'payload_changed',
            message:
              'Thông tin đã thay đổi so với lần gửi trước chưa rõ kết quả. Vui lòng kiểm tra "Đơn tôi đặt" để tránh tạo trùng đơn trước khi bắt đầu yêu cầu mới.',
          }
        }
        return {
          outcome: 'blocked_ambiguous_unresolved',
          ambiguousSubmit,
          message:
            'Lần gửi giữ chỗ trước chưa xác định được kết quả. Vui lòng kiểm tra "Đơn tôi đặt", thử gửi lại đúng yêu cầu cũ hoặc xác nhận tạo yêu cầu mới.',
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
            signal,
          })
          if (signal?.aborted) return { outcome: 'aborted' }
        } catch (err) {
          if (signal?.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) {
            return { outcome: 'aborted' }
          }
          const message =
            err instanceof CleanCoreApiError && (err.kind === 'timeout' || err.kind === 'network')
              ? 'Kiểm tra lại báo giá bị gián đoạn hoặc quá thời gian chờ. Hệ thống chưa gửi yêu cầu giữ chỗ — vui lòng thử xác nhận lại.'
              : err instanceof CleanCoreApiError
                ? err.message
                : 'Không thể kiểm tra lại báo giá lúc này. Hệ thống chưa gửi yêu cầu giữ chỗ.'
          return {
            outcome: 'quote_failed',
            message,
            ...extractApiErrorMeta(err, snapshot),
          }
        }

        if (!latestQuote.sellable || !latestQuote.transactionReady) {
          return {
            outcome: 'not_sellable',
            latestQuote,
            message: 'Chuyến du thuyền hiện chỉ hỗ trợ xem giá tham khảo hoặc tạm dừng nhận giữ chỗ mới. Lựa chọn của bạn vẫn được giữ nguyên.',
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
        return await runStageBPost(requestBody, snapshot, latestQuote, undefined, signal)
      } finally {
        inFlight = false
      }
    },

    async retryAmbiguousPost({ reviewedQuote, signal }) {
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
      // Never allow auto/blind retry of a server-confirmed 409 IDEMPOTENCY_CONFLICT
      if (ambiguousSubmit.conflictFromServer) {
        return {
          outcome: 'idempotency_conflict',
          ambiguousSubmit,
          message:
            'Yêu cầu này đã gặp xung đột định danh trên máy chủ. Vui lòng kiểm tra "Đơn tôi đặt" rồi chủ động bắt đầu yêu cầu mới nếu cần.',
          status: 409,
          code: 'IDEMPOTENCY_CONFLICT',
          snapshot: ambiguousSubmit.snapshot,
        }
      }

      inFlight = true
      try {
        // Retry Stage B with the EXACT preserved Idempotency-Key & payload
        return await runStageBPost(
          ambiguousSubmit.payload,
          ambiguousSubmit.snapshot,
          reviewedQuote,
          ambiguousSubmit.key,
          signal,
        )
      } finally {
        inFlight = false
      }
    },

    async retryReadbackOnly(params) {
      if (inFlight) return { outcome: 'ignored_in_flight' }
      if (!pendingReadback) {
        return { outcome: 'post_failed', message: 'Không có đơn nào đang chờ tải lại chi tiết.' }
      }

      inFlight = true
      const current = pendingReadback
      try {
        await deps.readbackBooking({ bookingId: current.bookingId, signal: params?.signal })
        if (params?.signal?.aborted) return { outcome: 'aborted' }
        pendingReadback = null
        return {
          outcome: 'completed',
          bookingId: current.bookingId,
          priceDiffNote: current.priceDiffNote,
        }
      } catch (err) {
        if (params?.signal?.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort')) {
          return { outcome: 'aborted' }
        }
        return {
          outcome: 'readback_failed',
          pendingReadback: current,
          message:
            err instanceof CleanCoreApiError
              ? err.message
              : 'Chưa tải được chi tiết đơn vừa tạo. Vui lòng thử lại.',
          ...extractApiErrorMeta(err, null),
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
