import { useEffect, useState } from 'react'

/** Re-evaluate at the deadline and after returning to the tab, without polling the API. */
export function useDeadlinePassed(deadline: string | null | undefined, enabled = true): boolean {
  const [now, setNow] = useState(Date.now)
  const expires = deadline && Number.isFinite(Date.parse(deadline)) ? Date.parse(deadline) : null
  useEffect(() => {
    if (!enabled || expires == null || expires <= now) return
    const update = () => setNow(Date.now())
    const timer = window.setTimeout(update, Math.max(0, Math.min(expires - Date.now() + 10, 2_147_483_647)))
    window.addEventListener('focus', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [enabled, expires, now])
  return enabled && expires != null && expires <= now
}
