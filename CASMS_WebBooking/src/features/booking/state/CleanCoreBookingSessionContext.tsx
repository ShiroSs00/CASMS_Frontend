import { useEffect, useMemo, useReducer, type ReactNode } from 'react'
import { registerCleanCoreCleanupHook } from '@/shared/api/clean-core-session'
import {
  bookingSelectionReducer,
  createEmptyBookingSelection,
} from '../lib/booking-selection'
import { BookingSessionContext } from './booking-session-hooks'

/**
 * In-memory SPA booking selection provider (zero localStorage/sessionStorage persistence).
 * Automatically clears private passenger PII on logout or account switch.
 */
export function CleanCoreBookingSessionProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(bookingSelectionReducer, undefined, () => createEmptyBookingSelection(null))

  useEffect(() => {
    return registerCleanCoreCleanupHook(() => {
      dispatch({ type: 'CLEAR_PRIVATE_DATA' })
    })
  }, [])

  const value = useMemo(() => ({ state, dispatch }), [state])
  return <BookingSessionContext.Provider value={value}>{children}</BookingSessionContext.Provider>
}
