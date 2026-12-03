import { routes } from '@/shared/routing'
import type { IconName } from '@/shared/ui'
import { canRoleOpenAdminPath, type AdminAccess } from '@/shared/ui/admin-shell/admin-navigation'

export type NotificationRecord = {
  notificationId: string
  bookingPassengerId?: string | null
  notificationType: string
  title: string
  content: string
  createdAt: string
  readAt?: string | null
  read?: boolean
}

export type ResolvedNotificationTarget = {
  to: string
  actionLabel: string
}

export function cleanNotificationText(text: string): string {
  return (text || '').replace(/\*\*(.*?)\*\*/g, '$1').trim()
}

export function isNotificationUnread(item: NotificationRecord): boolean {
  return !item.readAt && !item.read
}

export function notificationEventIcon(notificationType: string): IconName {
  const type = (notificationType || '').toUpperCase()
  if (
    type === 'CRUISE_PLAN_APPROVED'
    || type === 'CRUISE_READY_FOR_SALE'
    || type === 'CRUISE_OPENED_FOR_SALE'
    || type.endsWith('_APPROVED')
  ) {
    return 'circleCheck'
  }
  if (
    type === 'CRUISE_PLAN_REVISION_REQUESTED'
    || type === 'CRUISE_PLAN_REJECTED'
    || type.endsWith('_REJECTED')
    || type.endsWith('_RETURNED')
  ) {
    return 'circleAlert'
  }
  if (type === 'STAFFING_SHIP_MANAGER_NEEDED') {
    return 'users'
  }
  if (type === 'STAFFING_WORKFLOW' || type === 'STAFFING_SENT_TO_HR' || type === 'CRUISE_PLAN_SUBMITTED') {
    return 'clipboardCheck'
  }
  if (type.startsWith('PAYMENT_')) {
    return 'wallet'
  }
  if (type === 'NEW_BOOKING' || type.startsWith('BOOKING_')) {
    return 'bookOpen'
  }
  return 'bell'
}

function candidateForNotification(
  item: NotificationRecord,
  roles: readonly string[],
): ResolvedNotificationTarget | null {
  const type = item.notificationType || ''

  if (type === 'STAFFING_SHIP_MANAGER_NEEDED') {
    return roles.includes('HR_MANAGER')
      ? { to: routes.hr.staffing.list(), actionLabel: 'Xem phân công nhân sự' }
      : null
  }

  if (type === 'STAFFING_WORKFLOW' || type === 'STAFFING_SENT_TO_HR') {
    if (roles.includes('HR_MANAGER')) {
      return { to: routes.hr.staffing.list(), actionLabel: 'Xem phân công nhân sự' }
    }
    if (roles.includes('SHIP_MANAGER')) {
      return { to: routes.shipManagement.staffingReviews(), actionLabel: 'Xem phương án vận hành' }
    }
    if (roles.includes('OPERATIONS_MANAGER')) {
      return { to: routes.operations.staffingReviews(), actionLabel: 'Xem duyệt nhân sự' }
    }
    if (roles.includes('ACTIVITY_SERVICE_MANAGER')) {
      return { to: routes.asm.preparation.list(), actionLabel: 'Xem yêu cầu chuẩn bị' }
    }
    if (roles.includes('CRUISE_MANAGER')) {
      return { to: routes.cruiseManagement.cruises.list(), actionLabel: 'Xem danh sách chuyến' }
    }
  }

  if (type === 'CRUISE_PLAN_SUBMITTED') {
    if (roles.includes('OPERATIONS_MANAGER')) {
      return { to: routes.operations.reviews.list({ mode: 'tour-dossiers', filter: 'pending' }), actionLabel: 'Xem hồ sơ chuyến' }
    }
    if (roles.includes('CRUISE_MANAGER')) {
      return { to: routes.cruiseManagement.cruises.list(), actionLabel: 'Xem danh sách chuyến' }
    }
  }

  if (type === 'CRUISE_PLAN_REVISION_REQUESTED' || type === 'CRUISE_PLAN_REJECTED') {
    if (roles.includes('CRUISE_MANAGER')) {
      return { to: routes.cruiseManagement.cruises.list(), actionLabel: 'Xem danh sách chuyến' }
    }
    if (roles.includes('OPERATIONS_MANAGER')) {
      const filter = type === 'CRUISE_PLAN_REJECTED' ? 'reviewed' : 'returned'
      return { to: routes.operations.reviews.list({ mode: 'tour-dossiers', filter }), actionLabel: 'Xem hồ sơ chuyến' }
    }
  }

  if (type === 'CRUISE_PLAN_APPROVED' || type === 'CRUISE_READY_FOR_SALE' || type === 'CRUISE_OPENED_FOR_SALE') {
    if (roles.includes('CRUISE_MANAGER')) {
      return { to: routes.cruiseManagement.cruises.list(), actionLabel: 'Xem danh sách chuyến' }
    }
    if (roles.includes('SHIP_MANAGER')) {
      return { to: routes.shipManagement.staffingReviews(), actionLabel: 'Xem phương án vận hành' }
    }
    if (roles.includes('ACTIVITY_SERVICE_MANAGER')) {
      return { to: routes.asm.preparation.list(), actionLabel: 'Xem yêu cầu chuẩn bị' }
    }
    if (roles.includes('BOOKING_AGENT')) {
      return { to: routes.bookingAgent.bookings.cruises(), actionLabel: 'Xem chuyến mở bán' }
    }
    if (roles.includes('OPERATIONS_MANAGER')) {
      return { to: routes.operations.reviews.list({ mode: 'tour-dossiers', filter: 'reviewed' }), actionLabel: 'Xem hồ sơ chuyến' }
    }
  }

  if (type.startsWith('SERVICE_REQUEST_')) {
    if (roles.includes('ONBOARD_STAFF')) {
      return { to: routes.onboardStaff.serviceRequests.list(), actionLabel: 'Xem công việc phục vụ' }
    }
  }

  if (type === 'NEW_BOOKING' || type.startsWith('BOOKING_') || type.startsWith('PAYMENT_')) {
    if (roles.includes('FINANCE_OFFICER')) {
      return { to: routes.finance.transactions(), actionLabel: 'Xem chi tiết thanh toán' }
    }
    if (roles.includes('BOOKING_AGENT')) {
      return { to: routes.bookingAgent.bookings.list(), actionLabel: 'Xem danh sách đặt chỗ' }
    }
  }

  return null
}

export function resolveAdminNotificationTarget(
  item: NotificationRecord,
  roles: readonly string[],
  access: AdminAccess,
): ResolvedNotificationTarget | null {
  const candidate = candidateForNotification(item, roles)
  if (!candidate) return null
  try {
    const parsed = new URL(candidate.to, 'https://ocevie.invalid')
    return canRoleOpenAdminPath(roles, parsed.pathname, parsed.search, access) ? candidate : null
  } catch {
    return null
  }
}

const vnDayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const vnDisplayDateFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

const vnTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

export function formatNotificationClock(value: string): string {
  const ms = Date.parse(value)
  if (!value || !Number.isFinite(ms)) return ''
  return vnTimeFormatter.format(new Date(ms))
}

export type NotificationDateGroup = {
  key: string
  label: string
  items: NotificationRecord[]
}

export function groupNotificationsByDate(items: NotificationRecord[], nowMs = Date.now()): NotificationDateGroup[] {
  const todayKey = vnDayFormatter.format(new Date(nowMs))
  const yesterdayKey = vnDayFormatter.format(new Date(nowMs - 86_400_000))

  const groups = new Map<string, NotificationDateGroup>()
  for (const item of items) {
    const ms = Date.parse(item.createdAt)
    const key = Number.isFinite(ms) ? vnDayFormatter.format(new Date(ms)) : 'unknown'
    let group = groups.get(key)
    if (!group) {
      let label = 'Trước đó'
      if (key === todayKey) label = 'Hôm nay'
      else if (key === yesterdayKey) label = 'Hôm qua'
      else if (Number.isFinite(ms)) label = vnDisplayDateFormatter.format(new Date(ms))
      group = { key, label, items: [] }
      groups.set(key, group)
    }
    group.items.push(item)
  }
  return [...groups.values()]
}
