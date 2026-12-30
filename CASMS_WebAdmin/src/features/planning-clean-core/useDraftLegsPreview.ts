import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  previewDraftLegs,
  type DraftLegPreviewPinInput,
  type DraftLegPreviewStopInput,
  type DraftLegsPreviewResponse,
} from './planning-api'
import { buildDraftPreviewKey } from './draft-leg-preview-helpers'

export type UseDraftLegsPreviewResult = {
  preview: DraftLegsPreviewResponse | null
  loading: boolean
  error: string | null
  requestKey: string | null
  retry: () => void
}

/**
 * Shared hook for POST /api/itinerary/legs/preview (FE-04 & FE-05).
 * - Automatically cancels in-flight requests and ignores late responses using requestKey.
 * - Immediately clears stale preview whenever ship/stops/legs change or external master data changes.
 * - Preserves user input on error and supports explicit retry.
 */
export function useDraftLegsPreview(params: {
  shipId: string
  cruiseId?: string | null
  stops: readonly DraftLegPreviewStopInput[]
  legs?: readonly DraftLegPreviewPinInput[]
  enabled?: boolean
}): UseDraftLegsPreviewResult {
  const { shipId, cruiseId, stops, legs, enabled = true } = params
  const [reloadNonce, setReloadNonce] = useState(0)
  const [state, setState] = useState<{
    key: string | null
    preview: DraftLegsPreviewResponse | null
    loading: boolean
    error: string | null
  }>({
    key: null,
    preview: null,
    loading: false,
    error: null,
  })

  const activeKeyRef = useRef<string | null>(null)
  const latestPayloadRef = useRef<{
    shipId: string
    cruiseId?: string | null
    stops: readonly DraftLegPreviewStopInput[]
    legs?: readonly DraftLegPreviewPinInput[]
  }>({ shipId, cruiseId, stops, legs })

  useEffect(() => {
    latestPayloadRef.current = { shipId, cruiseId, stops, legs }
  }, [shipId, cruiseId, stops, legs])

  const canRun = Boolean(enabled && shipId.trim() && stops.length >= 2)
  const requestKey = useMemo(
    () => (canRun ? buildDraftPreviewKey({ shipId, cruiseId, stops, legs }) : null),
    [canRun, shipId, cruiseId, stops, legs],
  )

  // Listen for master-data invalidation (ship speed or route-leg changes)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const handler = () => {
      setState({ key: null, preview: null, loading: false, error: null })
      setReloadNonce(n => n + 1)
    }
    window.addEventListener('casms:draft-preview-invalidate', handler)
    return () => window.removeEventListener('casms:draft-preview-invalidate', handler)
  }, [])

  useEffect(() => {
    if (!requestKey) {
      activeKeyRef.current = null
      return
    }

    const controller = new AbortController()
    activeKeyRef.current = requestKey

    const timer = setTimeout(() => {
      setState({ key: requestKey, preview: null, loading: true, error: null })
      const current = latestPayloadRef.current
      Promise.resolve()
        .then(() =>
          previewDraftLegs({
            request: {
              shipId: current.shipId,
              cruiseId: current.cruiseId || null,
              stops: current.stops,
              legs: current.legs,
            },
            signal: controller.signal,
          }),
        )
        .then(res => {
          if (controller.signal.aborted || activeKeyRef.current !== requestKey) return
          setState({ key: requestKey, preview: res, loading: false, error: null })
        })
        .catch(err => {
          if (controller.signal.aborted || activeKeyRef.current !== requestKey) return
          if (err instanceof CleanCoreApiError && err.kind === 'abort') return
          setState({
            key: requestKey,
            preview: null,
            loading: false,
            error: err instanceof CleanCoreApiError ? err.message : 'Không thể xem trước thời gian di chuyển chặng.',
          })
        })
    }, 120)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [requestKey, reloadNonce])

  const retry = useCallback(() => {
    setReloadNonce(n => n + 1)
  }, [])

  // Never surface stale preview from a previous requestKey
  if (!requestKey || state.key !== requestKey) {
    return {
      preview: null,
      loading: Boolean(requestKey),
      error: null,
      requestKey,
      retry,
    }
  }

  return {
    preview: state.preview,
    loading: state.loading,
    error: state.error,
    requestKey,
    retry,
  }
}
