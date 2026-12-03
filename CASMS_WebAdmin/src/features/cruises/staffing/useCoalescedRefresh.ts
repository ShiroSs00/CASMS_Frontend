import { useCallback, useEffect, useRef } from 'react'

/**
 * Coordinates passive refresh events (focus, visibilitychange, domain notifications)
 * with in-flight query states so rapid bursts never abort active requests or create refresh loops.
 *
 * - If a passive trigger arrives while `inFlight` is true, it records a single pending refresh
 *   instead of aborting the active request.
 * - Once `inFlight` settles to false, at most one pending refresh runs.
 * - Passive triggers within `cooldownMs` of the last refresh are coalesced.
 * - Manual triggers (user clicks Refresh / post-mutation) run immediately and clear pending state.
 */
export function useCoalescedRefresh(
  refresh: () => void,
  inFlight: boolean,
  cooldownMs = 1500,
) {
  const refreshRef = useRef(refresh)
  const inFlightRef = useRef(inFlight)
  const pendingRef = useRef(false)
  const lastFiredAtRef = useRef(0)

  useEffect(() => {
    refreshRef.current = refresh
  }, [refresh])

  useEffect(() => {
    const wasInFlight = inFlightRef.current
    inFlightRef.current = inFlight
    if (wasInFlight && !inFlight && pendingRef.current) {
      pendingRef.current = false
      lastFiredAtRef.current = Date.now()
      refreshRef.current()
    }
  }, [inFlight])

  const triggerPassive = useCallback(() => {
    if (inFlightRef.current) {
      pendingRef.current = true
      return
    }
    const now = Date.now()
    if (now - lastFiredAtRef.current < cooldownMs) {
      return
    }
    lastFiredAtRef.current = now
    refreshRef.current()
  }, [cooldownMs])

  const triggerManual = useCallback(() => {
    pendingRef.current = false
    lastFiredAtRef.current = Date.now()
    refreshRef.current()
  }, [])

  return { triggerPassive, triggerManual }
}
