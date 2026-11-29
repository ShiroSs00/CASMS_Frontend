import { useEffect, useEffectEvent } from 'react'
import { useSessionAccess } from '../auth/session-access'

/** A tab activation can emit both focus and visibilitychange in the same frame. */
export function usePageActivation(onActivate: () => void, enabled = true, notificationPrefixes?: string | readonly string[]) {
  const { userId } = useSessionAccess()
  const activate = useEffectEvent(onActivate)
  const relevant = useEffectEvent((detail?: { userId: string; type: string }) => {
    if (!detail || detail.userId !== userId) return false
    const prefixes = typeof notificationPrefixes === 'string' ? [notificationPrefixes] : notificationPrefixes ?? []
    return prefixes.some(prefix => detail.type.startsWith(prefix))
  })
  useEffect(() => {
    if (!enabled) return
    let frame: number | null = null
    const schedule = () => {
      if (document.visibilityState !== 'visible' || frame !== null) return
      frame = requestAnimationFrame(() => { frame = null; activate() })
    }
    document.addEventListener('visibilitychange', schedule)
    window.addEventListener('focus', schedule)
    const notified = (event: Event) => {
      const detail = (event as CustomEvent<{ userId: string; type: string }>).detail
      if (relevant(detail)) schedule()
    }
    window.addEventListener('ocevie:domain-notification', notified)
    return () => {
      document.removeEventListener('visibilitychange', schedule)
      window.removeEventListener('focus', schedule)
      window.removeEventListener('ocevie:domain-notification', notified)
      if (frame !== null) cancelAnimationFrame(frame)
    }
  }, [enabled])
}
