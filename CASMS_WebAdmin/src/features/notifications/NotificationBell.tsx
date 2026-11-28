import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { apiRequest, getApiAccessToken, getApiBaseUrl } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Button, Empty, Loading, Modal, Notice, Tabs } from '@/shared/ui'
import { canRoleOpenAdminPath } from '@/shared/ui/admin-v3'
import styles from './Notifications.module.css'

type NotificationItem = {
  notificationId: string
  notificationType: string
  title: string
  content: string
  createdAt: string
  readAt?: string | null
  read?: boolean
}

function cleanNotificationText(text: string) {
  return (text || '').replace(/\*\*(.*?)\*\*/g, '$1').trim()
}

function resolveAdminNotificationTarget(item: NotificationItem, roles: readonly string[]): string | null {
  const type = item.notificationType || ''
  if (type === 'STAFFING_SHIP_MANAGER_NEEDED') {
    return roles.includes('HR_MANAGER') ? '/admin/staffing?tab=ship-manager' : null
  }
  if (type === 'STAFFING_WORKFLOW' || type === 'STAFFING_SENT_TO_HR') {
    if (roles.includes('HR_MANAGER')) return '/admin/staffing'
    if (roles.includes('SHIP_MANAGER')) return '/admin/staffing-reviews'
    if (roles.includes('OPERATIONS_MANAGER')) return '/admin/staffing-reviews'
    if (roles.includes('ACTIVITY_SERVICE_MANAGER')) return '/admin/preparation-requests'
    if (roles.includes('CRUISE_MANAGER')) return '/admin/cruises'
  }
  if (type === 'CRUISE_PLAN_SUBMITTED') {
    return roles.includes('OPERATIONS_MANAGER') ? '/admin/cruise-plan-reviews?mode=tour-dossiers&filter=pending' : '/admin/cruises'
  }
  if (type === 'CRUISE_PLAN_REVISION_REQUESTED' || type === 'CRUISE_PLAN_REJECTED') {
    if (roles.includes('CRUISE_MANAGER')) return '/admin/cruises'
    if (roles.includes('OPERATIONS_MANAGER')) return '/admin/cruise-plan-reviews?mode=tour-dossiers&filter='+(type==='CRUISE_PLAN_REJECTED'?'reviewed':'returned')
  }
  if (type === 'CRUISE_PLAN_APPROVED' || type === 'CRUISE_READY_FOR_SALE' || type === 'CRUISE_OPENED_FOR_SALE') {
    if (roles.includes('CRUISE_MANAGER')) return '/admin/cruises'
    if (roles.includes('SHIP_MANAGER') || roles.includes('ACTIVITY_SERVICE_MANAGER')) return '/admin/preparation-requests'
    if (roles.includes('BOOKING_AGENT')) return '/admin/bookings/cruises'
    if (roles.includes('OPERATIONS_MANAGER')) return '/admin/cruise-plan-reviews?mode=tour-dossiers&filter=reviewed'
  }
  if (type === 'NEW_BOOKING' || type.startsWith('BOOKING_') || type.startsWith('PAYMENT_')) {
    if (roles.includes('FINANCE_OFFICER')) return '/admin/staff/finance'
    if (roles.includes('BOOKING_AGENT')) return '/admin/bookings'
  }
  return null
}

function formatNotifTime(value: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return ''
  return new Date(value).toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function NotificationBell({ variant = 'dark' }: { variant?: 'dark' | 'light' }) {
  const access = useSessionAccess()
  return <NotificationInbox key={access.userId ?? 'anonymous'} variant={variant}/>
}

function NotificationInbox({ variant }: { variant: 'dark' | 'light' }) {
  const access = useSessionAccess()
  const navigate = useNavigate()
  const authenticated = access.status === 'ready' && Boolean(access.userId)
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'all' | 'unread'>('all')
  const [unreadCount, setUnreadCount] = useState<number | null>(null)
  const [items, setItems] = useState<NotificationItem[]>([])
  const [loading, setLoading] = useState(false)
  const [connected, setConnected] = useState(false)
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const lock = useRef(false)
  const tabsId = useId()

  const loadList = useCallback(async () => {
    if (!authenticated) return
    setLoading(true)
    setError('')
    try {
      const data = await apiRequest<NotificationItem[]>('/notifications')
      if (!Array.isArray(data)) throw new Error('Chưa đọc được danh sách thông báo.')
      const list = data
      setItems(list)
      setUnreadCount(list.filter(item => !item.readAt && !item.read).length)
    } catch {
      setError('Chưa tải được thông báo. Tải lại để xem dữ liệu mới nhất.')
    } finally {
      setLoading(false)
    }
  }, [authenticated])

  // Initial unread count + real-time SSE stream with auto-reconnect
  useEffect(() => {
    if (!authenticated) return
    let cancelled = false
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let activeController: AbortController | null = null

    void apiRequest<{ unreadCount: number }>('/notifications/unread-count')
      .then(data => { if (!cancelled && typeof data?.unreadCount === 'number') setUnreadCount(data.unreadCount) })
      .catch(() => {})

    async function connectSse(delayMs = 0) {
      if (cancelled) return
      if (delayMs > 0) {
        await new Promise(resolve => { reconnectTimer = setTimeout(resolve, delayMs) })
      }
      if (cancelled) return
      const token = getApiAccessToken()
      if (!token) return
      activeController = new AbortController()
      try {
        const res = await fetch(`${getApiBaseUrl()}/notifications/stream`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
          signal: activeController.signal,
        })
        if (!res.ok || !res.body) throw new Error('SSE unavailable')
        setConnected(true)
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
                    notification?: NotificationItem
                  }
                  if (typeof payload.unreadCount === 'number') setUnreadCount(payload.unreadCount)
                  if (currentEvent === 'notification' && payload.notification) {
                    const incoming = payload.notification
                    setItems(prev => [incoming, ...prev.filter(x => x.notificationId !== incoming.notificationId)])
                  }
                } catch { /* ignore malformed SSE payload */ }
              }
              currentEvent = ''
              dataLines = []
            }
          }
        }
      } catch {
        setConnected(false)
      } finally {
        if (!cancelled) void connectSse(5000)
      }
    }

    void connectSse(0)
    return () => {
      cancelled = true
      setConnected(false)
      if (reconnectTimer) clearTimeout(reconnectTimer)
      activeController?.abort()
    }
  }, [authenticated])

  async function markRead(id: string) {
    if (lock.current) return false
    lock.current=true;setBusy(true);setError('')
    try {
      const saved=await apiRequest<NotificationItem>(`/notifications/${encodeURIComponent(id)}/read`, { method:'PATCH' })
      if(saved.notificationId!==id||!saved.readAt)throw new Error('Chưa xác nhận được trạng thái đã đọc.')
      setItems(prev=>prev.map(item=>item.notificationId===id?saved:item))
      await loadList()
      return true
    } catch {
      setError('Chưa đánh dấu được thông báo đã đọc. Bạn có thể thử lại.')
      return false
    } finally {lock.current=false;setBusy(false)}
  }

  async function markAllRead() {
    if(lock.current)return
    lock.current=true;setBusy(true);setError('')
    try {
      await apiRequest('/notifications/read-all', {method:'PATCH'})
      await loadList()
    } catch {setError('Chưa xác nhận được kết quả đánh dấu đã đọc. Tải lại thông báo để đối chiếu.')}
    finally {lock.current=false;setBusy(false)}
  }

  if(!authenticated)return null
  const visibleItems=tab==='unread'?items.filter(item=>!item.readAt&&!item.read):items
  return <div className={styles.bell} data-variant={variant}>
    <button className={styles.trigger} type="button" aria-haspopup="dialog" aria-expanded={open}
      aria-label={unreadCount===null?'Thông báo':`Thông báo, ${unreadCount} chưa đọc`}
      onClick={()=>{setOpen(true);void loadList()}}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2c0 .5-.2 1-.6 1.4L4 17h5"/><path d="M9.5 17a2.5 2.5 0 0 0 5 0"/></svg>
      {unreadCount!==null&&unreadCount>0&&<span className={styles.count} aria-hidden="true">{unreadCount>99?'99+':unreadCount}</span>}
    </button>
    {open&&<Modal title="Thông báo" variant="drawer" quiet protectChanges={false} busy={busy} onClose={()=>setOpen(false)}
      footer={<><Button tone="secondary" busy={loading} disabled={busy} onClick={()=>void loadList()}>Tải lại</Button><Button tone="secondary" disabled={busy} data-overlay-dismiss onClick={()=>setOpen(false)}>Đóng</Button></>}>
      <div className={styles.toolbar}>
        <span>{connected?'Đang nhận cập nhật':'Đang kết nối lại cập nhật'}</span>
        {unreadCount!==null&&unreadCount>0&&<Button tone="text" size="compact" autoWidth busy={busy} onClick={()=>void markAllRead()}>Đánh dấu tất cả đã đọc</Button>}
      </div>
      <Tabs id={tabsId} label="Lọc thông báo" value={tab} items={[{key:'all',label:'Tất cả'},{key:'unread',label:'Chưa đọc'}]} onChange={setTab}/>
      {error&&<Notice title="Chưa cập nhật được thông báo" tone="error">{error}</Notice>}
      <section id={`${tabsId}-panel-${tab}`} role="tabpanel" aria-labelledby={`${tabsId}-tab-${tab}`} tabIndex={0}>
        {loading&&!items.length&&<Loading label="Đang tải thông báo…"/>}
        {!loading&&!error&&!visibleItems.length&&<Empty title={tab==='unread'?'Không có thông báo chưa đọc':'Chưa có thông báo'}/>}
        <ul className={styles.list}>{visibleItems.map(item=>{
          const unread=!item.readAt&&!item.read
          const candidate=resolveAdminNotificationTarget(item,access.roles)
          const target=candidate&&canRoleOpenAdminPath(access.roles,new URL(candidate,'https://ocevie.invalid').pathname,new URL(candidate,'https://ocevie.invalid').search,access)?candidate:null
          return <li key={item.notificationId} data-unread={unread}>
            <div className={styles.title}><h3>{cleanNotificationText(item.title)}</h3>{unread&&<span>Chưa đọc</span>}</div>
            <p>{cleanNotificationText(item.content)}</p>
            <div className={styles.actions}><time dateTime={item.createdAt}>{formatNotifTime(item.createdAt)}</time>
              {target?<Button tone="text" size="compact" autoWidth disabled={busy} onClick={()=>void (async()=>{
                if(unread&&!await markRead(item.notificationId))return
                setOpen(false);void navigate(target)
              })()}>Mở công việc</Button>:unread?<Button tone="text" size="compact" autoWidth disabled={busy} onClick={()=>void markRead(item.notificationId)}>Đánh dấu đã đọc</Button>:null}
            </div>
          </li>
        })}</ul>
      </section>
    </Modal>}
  </div>
}
