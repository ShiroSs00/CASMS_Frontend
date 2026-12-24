import { createContext, useCallback, useContext, useEffect, useRef, useState, type Dispatch } from 'react'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  requestPublicCruiseQuote,
  type PublicCruiseQuoteResponse,
} from '../api/clean-core-public-booking-api'
import type { BookingSelectionAction, BookingSelectionState } from '../lib/booking-selection'

export type BookingSessionContextValue = {
  state: BookingSelectionState
  dispatch: Dispatch<BookingSelectionAction>
}

export const BookingSessionContext = createContext<BookingSessionContextValue | null>(null)

export function useCleanCoreBookingSession(): BookingSessionContextValue {
  const ctx = useContext(BookingSessionContext)
  if (!ctx) {
    throw new Error('useCleanCoreBookingSession must be used inside CleanCoreBookingSessionProvider.')
  }
  return ctx
}

/**
 * Manages public quote requests with AbortController cancellation and selectionVersion race protection.
 * Stale responses arriving after any selection change are discarded automatically.
 */
export function useBookingQuote() {
  const { state, dispatch } = useCleanCoreBookingSession()
  const [quotingForVersion, setQuotingForVersion] = useState<number | null>(null)
  const [quoteError, setQuoteError] = useState<string | null>(null)
  const [quoteErrorStatus, setQuoteErrorStatus] = useState<number | null>(null)
  const [quoteErrorCode, setQuoteErrorCode] = useState<string | null>(null)
  const [quoteErrorField, setQuoteErrorField] = useState<string | null>(null)
  const controllerRef = useRef<AbortController | null>(null)

  // Abort any in-flight quote whenever selectionVersion changes
  useEffect(() => {
    controllerRef.current?.abort()
    controllerRef.current = null
  }, [state.selectionVersion])

  useEffect(() => {
    return () => {
      controllerRef.current?.abort()
    }
  }, [])

  const requestQuote = useCallback(async (): Promise<{
    quote: PublicCruiseQuoteResponse | null
    errorStatus: number | null
    errorCode: string | null
    errorField: string | null
  }> => {
    if (!state.cruiseId || !state.servicePackageId || state.rooms.length === 0) {
      setQuoteError('Vui lòng chọn gói dịch vụ và ít nhất một phòng trước khi lấy báo giá.')
      return { quote: null, errorStatus: 400, errorCode: null, errorField: null }
    }
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller

    const forVersion = state.selectionVersion
    setQuotingForVersion(forVersion)
    setQuoteError(null)
    setQuoteErrorStatus(null)
    setQuoteErrorCode(null)
    setQuoteErrorField(null)

    try {
      const response = await requestPublicCruiseQuote({
        cruiseId: state.cruiseId,
        body: {
          servicePackageId: state.servicePackageId,
          rooms: state.rooms.map(r => ({
            cruiseCabinId: r.cruiseCabinId,
            passengerCount: r.passengerCount,
          })),
        },
        signal: controller.signal,
      })
      if (controller.signal.aborted) return { quote: null, errorStatus: null, errorCode: null, errorField: null }
      dispatch({ type: 'SET_QUOTE', quote: response, forVersion })
      return { quote: response, errorStatus: null, errorCode: null, errorField: null }
    } catch (err) {
      if (controller.signal.aborted) return { quote: null, errorStatus: null, errorCode: null, errorField: null }
      if (err instanceof CleanCoreApiError && err.kind === 'abort') {
        return { quote: null, errorStatus: null, errorCode: null, errorField: null }
      }
      dispatch({ type: 'INVALIDATE_QUOTE' })
      if (err instanceof CleanCoreApiError) {
        setQuoteError(err.message)
        setQuoteErrorStatus(err.status)
        setQuoteErrorCode(err.code ?? null)
        setQuoteErrorField(err.field ?? null)
        return { quote: null, errorStatus: err.status, errorCode: err.code ?? null, errorField: err.field ?? null }
      }
      setQuoteError('Không thể lấy báo giá lúc này. Vui lòng thử lại.')
      setQuoteErrorStatus(0)
      return { quote: null, errorStatus: 0, errorCode: null, errorField: null }
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null
        setQuotingForVersion(prev => (prev === forVersion ? null : prev))
      }
    }
  }, [dispatch, state.cruiseId, state.rooms, state.selectionVersion, state.servicePackageId])

  const clearQuoteError = useCallback(() => {
    setQuoteError(null)
    setQuoteErrorStatus(null)
    setQuoteErrorCode(null)
    setQuoteErrorField(null)
  }, [])

  const isQuoteFresh = state.quote !== null && state.quoteForVersion === state.selectionVersion
  const quoting = quotingForVersion === state.selectionVersion

  return {
    quote: isQuoteFresh ? state.quote : null,
    isQuoteFresh,
    quoting,
    quoteError,
    quoteErrorStatus,
    quoteErrorCode,
    quoteErrorField,
    requestQuote,
    clearQuoteError,
  }
}
