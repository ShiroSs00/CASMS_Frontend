import { Icon } from '@/shared/ui'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { apiRequest, getApiAccessToken, getApiBaseUrl } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import {
  cleanNotificationText,
  formatNotificationClock,
  groupNotificationsByDate,
  isNotificationUnread,
  notificationEventIcon,
  resolveAdminNotificationTarget,
  type NotificationRecord,
} from './notification-resolver'
import styles from './Notifications.module.css'

const CONTENT_CLAMP_THRESHOLD = 140

export function NotificationBell({
  variant = 'light',
  open,
  onOpenChange,
}: {
  variant?: 'dark' | 'light'
  open?: boolean
  onOpenChange?: (next: boolean) => void
}) {
  const access = useSessionAccess()
  return (
    <NotificationInbox
      key={access.userId ?? 'anonymous'}
      variant={variant}
      controlledOpen={open}
      onOpenChange={onOpenChange}
    />
  )
}

function NotificationInbox({
  variant,
  controlledOpen,
  onOpenChange,
}: {
  variant: 'dark' | 'light'
  controlledOpen?: boolean
  onOpenChange?: (next: boolean) => void
}) {
  const access = useSessionAccess()
  const navigate = useNavigate()
  const authenticated = access.status === 'ready' && Boolean(access.userId)
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false)
  const [tab, setTab] = useState<'all' | 'unread'>('all')
  const [unreadCount, setUnreadCount] = useState<number | null>(null)
  const [items, setItems] = useState<NotificationRecord[]>([])
  const [hasLoadedList, setHasLoadedList] = useState(false)
  const [loading, setLoading] = useState(false)
  const [sseDisconnected, setSseDisconnected] = useState(false)
  const [error, setError] = useState('')
  const [markAllBusy, setMarkAllBusy] = useState(false)
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set())
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set())

  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const listRequestSeq = useRef(0)
  const latestSseTimestamp = useRef(0)
  const sseItemsRef = useRef<Map<string, NotificationRecord>>(new Map())
  const markAllLock = useRef(false)
  const panelId = useId()
  const tabsId = useId()

  const isControlled = controlledOpen !== undefined
  const open = isControlled ? controlledOpen : uncontrolledOpen

  const setOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) setUncontrolledOpen(next)
      onOpenChange?.(next)
    },
    [isControlled, onOpenChange],
  )

  const syncUnreadCount = useCallback(async () => {
    if (!authenticated) return
    try {
      const data = await apiRequest<{ unreadCount: number }>('/notifications/unread-count')
      if (typeof data?.unreadCount === 'number') {
        setUnreadCount(data.unreadCount)
      }
    } catch {
      /* keep existing count */
    }
  }, [authenticated])

  const loadList = useCallback(async () => {
    if (!authenticated) return
    const reqSeq = ++listRequestSeq.current
    const startedAt = Date.now()
    setLoading(true)
    setError('')
    try {
      const data = await apiRequest<NotificationRecord[]>('/notifications')
      if (reqSeq !== listRequestSeq.current) return
      if (!Array.isArray(data)) throw new Error('invalid')

      // Merge any newer SSE items received while this request was in flight
      const byId = new Map<string, NotificationRecord>()
      for (const item of data) byId.set(item.notificationId, item)
      for (const [id, sseItem] of sseItemsRef.current.entries()) {
        if (!byId.has(id)) byId.set(id, sseItem)
      }
      const merged = [...byId.values()].sort(
        (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0),
      )
      setItems(merged)
      setHasLoadedList(true)

      // Only update unreadCount from list if no fresher SSE event arrived during the fetch
      if (latestSseTimestamp.current <= startedAt) {
        setUnreadCount(merged.filter(isNotificationUnread).length)
      }
    } catch {
      if (reqSeq !== listRequestSeq.current) return
      setError('Chưa tải được thông báo.')
    } finally {
      if (reqSeq === listRequestSeq.current) {
        setLoading(false)
      }
    }
  }, [authenticated])

  // Initial unread count + real-time SSE stream with safe reconnect & cleanup
  useEffect(() => {
    if (!authenticated) return
    let cancelled = false
    let hadConnectedOnce = false
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let activeController: AbortController | null = null

    void apiRequest<{ unreadCount: number }>('/notifications/unread-count')
      .then(data => {
        if (!cancelled && typeof data?.unreadCount === 'number') {
          setUnreadCount(data.unreadCount)
        }
      })
      .catch(() => {})

    async function connectSse(delayMs = 0) {
      if (cancelled || !authenticated) return
      if (delayMs > 0) {
        await new Promise(resolve => {
          reconnectTimer = setTimeout(resolve, delayMs)
        })
      }
      if (cancelled || !authenticated) return
      const token = getApiAccessToken()
      if (!token) return

      activeController = new AbortController()
      let authRejected = false
      try {
        const res = await fetch(`${getApiBaseUrl()}/notifications/stream`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
          signal: activeController.signal,
        })
        if (res.status === 401 || res.status === 403) {
          authRejected = true
          return
        }
        if (!res.ok || !res.body) throw new Error('stream-unavailable')
        hadConnectedOnce = true
        setSseDisconnected(false)

        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        let currentEvent = ''
        let dataLines: string[] = []

        while (!cancelled) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split(/\r?\n/)
          buffer = lines.pop() ?? ''
          for (const line of lines) {
            if (line.startsWith('event:')) {
              currentEvent = line.slice(6).trim()
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim())
            } else if (line === '') {
              if (dataLines.length) {
                try {
                  const payload = JSON.parse(dataLines.join('\n')) as {
                    unreadCount?: number
                    notification?: NotificationRecord
                  }
                  latestSseTimestamp.current = Date.now()
                  if (typeof payload.unreadCount === 'number') {
                    setUnreadCount(payload.unreadCount)
                  }
                  if (currentEvent === 'notification' && payload.notification) {
                    const incoming = payload.notification
                    const alreadyKnown = sseItemsRef.current.has(incoming.notificationId)
                    sseItemsRef.current.set(incoming.notificationId, incoming)
                    setItems(prev => {
                      const existed = prev.some(x => x.notificationId === incoming.notificationId)
                      const next = [incoming, ...prev.filter(x => x.notificationId !== incoming.notificationId)]
                      // Only bump count locally if BE didn't send unreadCount and item is genuinely new
                      if (typeof payload.unreadCount !== 'number' && !alreadyKnown && !existed && isNotificationUnread(incoming)) {
                        setUnreadCount(count => (count === null ? 1 : count + 1))
                      }
                      return next
                    })
                    window.dispatchEvent(
                      new CustomEvent('ocevie:domain-notification', {
                        detail: { userId: access.userId, type: incoming.notificationType },
                      }),
                    )
                  }
                } catch {
                  /* ignore malformed event payload */
                }
              }
              currentEvent = ''
              dataLines = []
            }
          }
        }
      } catch {
        if (!cancelled && hadConnectedOnce) {
          setSseDisconnected(true)
        }
      } finally {
        if (!cancelled && !authRejected && getApiAccessToken()) {
          if (hadConnectedOnce) setSseDisconnected(true)
          void connectSse(5000)
        }
      }
    }

    void connectSse(0)
    return () => {
      cancelled = true
      if (reconnectTimer) clearTimeout(reconnectTimer)
      activeController?.abort()
    }
  }, [authenticated, access.userId])

  // Outside-click, Escape, focus restoration & mobile scroll lock
  useEffect(() => {
    if (!open) return
    const isMobileViewport = window.matchMedia('(max-width: 768px)').matches
    const previousOverflow = document.body.style.overflow
    if (isMobileViewport) {
      document.body.style.overflow = 'hidden'
      requestAnimationFrame(() => panelRef.current?.focus())
    }

    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
        setOpen(false)
      }
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    }

    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      if (isMobileViewport) document.body.style.overflow = previousOverflow
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open, setOpen])

  async function markRead(id: string): Promise<boolean> {
    if (busyIds.has(id)) return false
    setBusyIds(prev => new Set(prev).add(id))
    setError('')
    try {
      const saved = await apiRequest<NotificationRecord>(`/notifications/${encodeURIComponent(id)}/read`, {
        method: 'PATCH',
      })
      if (saved.notificationId !== id || !saved.readAt) {
        throw new Error('unconfirmed')
      }
      sseItemsRef.current.set(id, saved)
      setItems(prev => prev.map(item => (item.notificationId === id ? saved : item)))
      void syncUnreadCount()
      return true
    } catch {
      setError('Chưa đánh dấu được thông báo đã đọc. Vui lòng thử lại.')
      return false
    } finally {
      setBusyIds(prev => {
        const next = new Set(prev)
        next.delete(id)
        return next
      })
    }
  }

  async function markAllRead() {
    if (markAllLock.current) return
    markAllLock.current = true
    setMarkAllBusy(true)
    setError('')
    try {
      await apiRequest('/notifications/read-all', { method: 'PATCH' })
      const nowIso = new Date().toISOString()
      setItems(prev =>
        prev.map(item => {
          const updated = isNotificationUnread(item) ? { ...item, readAt: nowIso, read: true } : item
          if (sseItemsRef.current.has(item.notificationId)) {
            sseItemsRef.current.set(item.notificationId, updated)
          }
          return updated
        }),
      )
      setUnreadCount(0)
      void syncUnreadCount()
    } catch {
      setError('Chưa đánh dấu tất cả thông báo đã đọc. Vui lòng thử lại.')
    } finally {
      markAllLock.current = false
      setMarkAllBusy(false)
    }
  }

  function toggleExpanded(id: string) {
    setExpandedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const visibleItems = useMemo(
    () => (tab === 'unread' ? items.filter(isNotificationUnread) : items),
    [items, tab],
  )
  const groupedItems = useMemo(() => groupNotificationsByDate(visibleItems), [visibleItems])

  if (!authenticated) return null

  const badgeText = unreadCount !== null && unreadCount > 0 ? (unreadCount > 99 ? '99+' : String(unreadCount)) : null

  return (
    <div ref={containerRef} className={styles.bell} data-variant={variant} data-open={open ? 'true' : 'false'}>
      <button
        ref={triggerRef}
        className={styles.trigger}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={
          unreadCount === null
            ? 'Thông báo'
            : unreadCount === 0
              ? 'Thông báo, không có thông báo chưa đọc'
              : `Thông báo, ${unreadCount} chưa đọc`
        }
        onClick={() => {
          const next = !open
          setOpen(next)
          if (next) void loadList()
        }}
      >
        <Icon name="bell" size={20} />
        {badgeText && (
          <span className={styles.count} aria-hidden="true">
            {badgeText}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className={styles.mobileBackdrop} aria-hidden="true" onClick={() => setOpen(false)} />
          <div
            ref={panelRef}
            id={panelId}
            role="dialog"
            aria-label="Thông báo"
            tabIndex={-1}
            className={styles.popover}
          >
            <header className={styles.panelHeader}>
              <h2>Thông báo</h2>
              <div className={styles.panelHeaderActions}>
                {unreadCount !== null && unreadCount > 0 && (
                  <button
                    type="button"
                    className={styles.headerActionBtn}
                    disabled={markAllBusy}
                    onClick={() => void markAllRead()}
                  >
                    {markAllBusy ? 'Đang cập nhật…' : 'Đọc tất cả'}
                  </button>
                )}
                <button
                  type="button"
                  className={styles.closeBtn}
                  aria-label="Đóng thông báo"
                  onClick={() => {
                    setOpen(false)
                    triggerRef.current?.focus()
                  }}
                >
                  <Icon name="x" size={18} />
                </button>
              </div>
            </header>

            <div className={styles.tabBar} role="tablist" aria-label="Lọc thông báo">
              <button
                id={`${tabsId}-tab-all`}
                type="button"
                role="tab"
                aria-selected={tab === 'all'}
                aria-controls={`${tabsId}-panel`}
                className={`${styles.tabBtn} ${tab === 'all' ? styles.tabBtnActive : ''}`}
                onClick={() => setTab('all')}
              >
                Tất cả
              </button>
              <button
                id={`${tabsId}-tab-unread`}
                type="button"
                role="tab"
                aria-selected={tab === 'unread'}
                aria-controls={`${tabsId}-panel`}
                className={`${styles.tabBtn} ${tab === 'unread' ? styles.tabBtnActive : ''}`}
                onClick={() => setTab('unread')}
              >
                <span>Chưa đọc</span>
                {unreadCount !== null && unreadCount > 0 && (
                  <span className={styles.tabBadge}>{unreadCount > 99 ? '99+' : unreadCount}</span>
                )}
              </button>
            </div>

            {sseDisconnected && (
              <div className={styles.syncNotice} role="status">
                <span>Kết nối cập nhật tạm gián đoạn.</span>
                <button type="button" className={styles.inlineLinkBtn} disabled={loading} onClick={() => void loadList()}>
                  Tải lại
                </button>
              </div>
            )}

            {error && (
              <div className={styles.errorBanner} role="alert">
                <span>{error}</span>
                <button type="button" className={styles.inlineLinkBtn} disabled={loading} onClick={() => void loadList()}>
                  Thử lại
                </button>
              </div>
            )}

            <div
              id={`${tabsId}-panel`}
              role="tabpanel"
              aria-labelledby={`${tabsId}-tab-${tab}`}
              className={styles.panelBody}
            >
              {loading && !hasLoadedList && items.length === 0 ? (
                <div className={styles.skeletonList} aria-label="Đang tải thông báo">
                  {[0, 1, 2].map(index => (
                    <div key={index} className={styles.skeletonRow}>
                      <span className={styles.skeletonIcon} />
                      <div className={styles.skeletonText}>
                        <span className={styles.skeletonLine} style={{ width: '72%' }} />
                        <span className={styles.skeletonLine} style={{ width: '92%' }} />
                        <span className={styles.skeletonLine} style={{ width: '36%' }} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : !loading && !error && visibleItems.length === 0 ? (
                <div className={styles.emptyState}>
                  <span className={styles.emptyIcon} aria-hidden="true">
                    <Icon name={tab === 'unread' ? 'checkCheck' : 'bell'} size={24} />
                  </span>
                  <p className={styles.emptyTitle}>
                    {tab === 'unread' ? 'Bạn đã đọc tất cả thông báo' : 'Chưa có thông báo'}
                  </p>
                </div>
              ) : (
                groupedItems.map(group => (
                  <section key={group.key} className={styles.dateGroup} aria-label={group.label}>
                    <h3 className={styles.dateGroupLabel}>{group.label}</h3>
                    <ul className={styles.list}>
                      {group.items.map(item => {
                        const unread = isNotificationUnread(item)
                        const itemBusy = busyIds.has(item.notificationId) || markAllBusy
                        const titleText = cleanNotificationText(item.title)
                        const contentText = cleanNotificationText(item.content)
                        const showContent = Boolean(contentText) && contentText !== titleText
                        const isLongContent = showContent && contentText.length > CONTENT_CLAMP_THRESHOLD
                        const isExpanded = expandedIds.has(item.notificationId)
                        const target = resolveAdminNotificationTarget(item, access.roles, access)
                        const iconName = notificationEventIcon(item.notificationType)

                        return (
                          <li
                            key={item.notificationId}
                            className={styles.item}
                            data-unread={unread ? 'true' : 'false'}
                          >
                            <span
                              className={styles.itemIcon}
                              data-kind={iconName}
                              aria-hidden="true"
                            >
                              <Icon name={iconName} size={18} />
                            </span>

                            <div className={styles.itemBody}>
                              <div className={styles.itemHead}>
                                <h4 className={styles.itemTitle}>{titleText}</h4>
                                {unread && <span className={styles.unreadDot} aria-label="Chưa đọc" />}
                              </div>

                              {showContent && (
                                <div className={styles.itemContentWrap}>
                                  <p
                                    className={`${styles.itemContent} ${isLongContent && !isExpanded ? styles.itemContentClamped : ''}`}
                                  >
                                    {contentText}
                                  </p>
                                  {isLongContent && (
                                    <button
                                      type="button"
                                      className={styles.expandBtn}
                                      onClick={() => toggleExpanded(item.notificationId)}
                                    >
                                      {isExpanded ? 'Thu gọn' : 'Xem thêm'}
                                    </button>
                                  )}
                                </div>
                              )}

                              <div className={styles.itemFooter}>
                                <time dateTime={item.createdAt}>{formatNotificationClock(item.createdAt)}</time>
                                <div className={styles.itemActions}>
                                  {target ? (
                                    <button
                                      type="button"
                                      className={styles.actionLink}
                                      disabled={itemBusy}
                                      onClick={() =>
                                        void (async () => {
                                          if (unread && !(await markRead(item.notificationId))) return
                                          setOpen(false)
                                          void navigate(target.to)
                                        })()
                                      }
                                    >
                                      {target.actionLabel}
                                    </button>
                                  ) : unread ? (
                                    <button
                                      type="button"
                                      className={styles.markReadBtn}
                                      disabled={itemBusy}
                                      onClick={() => void markRead(item.notificationId)}
                                    >
                                      {itemBusy ? 'Đang lưu…' : 'Đánh dấu đã đọc'}
                                    </button>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
