import { useCallback, useEffect, useState } from 'react'
import { useSessionAccess } from '../auth/session-access'
import { ApiError } from './client'

export function useReadQuery<T>(key: string, load: (signal: AbortSignal) => Promise<T>, retentionKey = key) {
  const access = useSessionAccess()
  const scopedKey = JSON.stringify([access.userId, access.status, access.roles, access.permissions, key])
  const scopedRetentionKey = JSON.stringify([access.userId, access.status, access.roles, access.permissions, retentionKey])
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ key: string; retentionKey: string; load: typeof load; attempt: number; data: T | null; error: Error | null } | null>(null)
  const retry = useCallback(() => setAttempt(value => value + 1), [])
  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ key: scopedKey, retentionKey: scopedRetentionKey, load, attempt, data, error: null })
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setResult(previous => ({
        key: scopedKey, retentionKey: scopedRetentionKey, load, attempt,
        data: !(error instanceof ApiError && [401, 403].includes(error.status)) && previous?.retentionKey === scopedRetentionKey ? previous.data : null,
        error: error instanceof Error ? error : new Error('Không tải được dữ liệu.'),
      }))
    })
    return () => controller.abort()
  }, [scopedKey, scopedRetentionKey, load, attempt])
  const exact = result?.key === scopedKey && result.retentionKey === scopedRetentionKey && result.load === load && result.attempt === attempt ? result : null
  const staleData = result?.retentionKey === scopedRetentionKey && result.data !== null ? result.data : null
  return {
    data: exact ? exact.data : staleData,
    error: exact ? exact.error : null,
    loading: !exact && staleData === null,
    refreshing: !exact && staleData !== null,
    stale: !exact || Boolean(exact.error),
    retry,
  }
}
