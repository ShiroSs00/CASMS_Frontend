import { useEffect, useState, type FormEvent } from 'react'
import {
  ActionOverflowMenu,
  Badge,
  Button,
  DataTable,
  Empty,
  EntityIdentity,
  Field,
  ListFilters,
  ListFooter,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
  type OverflowMenuItem,
} from '@/shared/ui'
import {
  CleanCoreApiError,
  type CleanCoreOperationalBlocker,
} from '@/shared/api/clean-core-errors'
import {
  CLEAN_CORE_HUMAN_ROLES,
  CLEAN_CORE_ROLE_LABELS,
  WEBADMIN_CLEAN_CORE_ROLES,
  type CleanCoreHumanRole,
} from '@/shared/api/clean-core-roles'
import {
  ADMIN_USER_STATUS_LABELS,
  ADMIN_USER_STATUSES,
  changeAdminUserRole,
  disableAdminUser,
  enableAdminUser,
  inviteAdminUser,
  listAdminUsers,
  lookupAdminSuppliers,
  resetAdminUserActivation,
  validateChangeRoleInput,
  validateInviteAccountInput,
  validateOptionalAdminEmail,
  type AdminSupplierLookupItem,
  type AdminUserInvitation,
  type AdminUserPage,
  type AdminUserSort,
  type AdminUserStatus,
  type AdminUserSummary,
} from './admin-users-api'
import styles from './AdminUsers.module.css'

const PAGE_SIZE = 20

function statusTone(status: AdminUserStatus): 'success' | 'warning' | 'neutral' {
  if (status === 'ACTIVE') return 'success'
  if (status === 'PENDING') return 'warning'
  return 'neutral'
}

function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    dateStyle: 'short',
    timeStyle: 'medium',
    hourCycle: 'h23',
  }).format(date)
}

function blockerEntityLabel(entityType: string): string {
  if (entityType === 'SHIP') return 'Tàu'
  if (entityType === 'CRUISE') return 'Chuyến đi'
  return entityType
}

function blockerAssignmentLabel(assignmentType: string): string {
  if ((CLEAN_CORE_HUMAN_ROLES as readonly string[]).includes(assignmentType)) {
    return CLEAN_CORE_ROLE_LABELS[assignmentType as CleanCoreHumanRole]
  }
  return assignmentType
}

function blockerStatusLabel(status: string): string {
  switch (status) {
    case 'ACTIVE':
      return 'Đang hoạt động'
    case 'DRAFT':
      return 'Bản nháp'
    case 'PENDING_APPROVAL':
      return 'Chờ phê duyệt'
    case 'APPROVED':
      return 'Đã phê duyệt'
    case 'IN_PROGRESS':
      return 'Đang thực hiện'
    case 'COMPLETED':
      return 'Đã hoàn thành'
    case 'CANCELLED':
      return 'Đã hủy'
    case 'MAINTENANCE':
      return 'Đang bảo trì'
    case 'DECOMMISSIONED':
      return 'Ngừng khai thác'
    case 'RETIRED':
      return 'Đã ngừng sử dụng'
    case 'TERMINATED':
      return 'Đã chấm dứt'
    case 'INACTIVE':
      return 'Ngừng hoạt động'
    default:
      return 'Chưa xác định'
  }
}

function blockerHandoffHint(entityType: string, assignmentType?: string): string {
  if (entityType === 'SHIP') return 'Cần Quản lý vận hành bàn giao phụ trách tàu trước.'
  if (entityType === 'CRUISE') {
    if (assignmentType === 'ACTIVITY_SERVICE_MANAGER') {
      return 'Cần Quản lý chuyến đi bàn giao phân công Quản lý dịch vụ & hoạt động trước.'
    }
    return 'Cần Quản lý vận hành bàn giao phụ trách chuyến đi trước.'
  }
  return 'Cần bàn giao phân công vận hành còn hiệu lực trước khi thử lại.'
}

function OperationalBlockersTable({ blockers }: { blockers: readonly CleanCoreOperationalBlocker[] }) {
  return (
    <div className={styles.blockerSection}>
      <p style={{ margin: 0, fontSize: '0.875rem' }}>
        Quản trị hệ thống có thể xem danh sách công việc đang phụ thuộc bên dưới; việc bàn giao do Quản lý vận hành thực hiện.
      </p>
      <table className={styles.blockerList}>
        <thead>
          <tr>
            <th scope="col">Đối tượng</th>
            <th scope="col">Mã</th>
            <th scope="col">Vai trò phân công</th>
            <th scope="col">Trạng thái</th>
            <th scope="col">Hướng xử lý</th>
          </tr>
        </thead>
        <tbody>
          {blockers.map(item => (
            <tr key={`${item.entityType}-${item.entityId}-${item.assignmentType}`}>
              <td>{blockerEntityLabel(item.entityType)}</td>
              <td><code>{item.entityCode}</code></td>
              <td>{blockerAssignmentLabel(item.assignmentType)}</td>
              <td>{blockerStatusLabel(item.entityStatus)}</td>
              <td>{blockerHandoffHint(item.entityType, item.assignmentType)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function OneTimeInvitationView({
  title,
  username,
  invitation,
}: {
  title: string
  username: string
  invitation: AdminUserInvitation
}) {
  const [copiedField, setCopiedField] = useState<'token' | 'link' | null>(null)
  const activationLink =
    typeof window !== 'undefined'
      ? `${window.location.origin}/activate#token=${encodeURIComponent(invitation.token)}`
      : `/activate#token=${encodeURIComponent(invitation.token)}`

  async function copyText(value: string, field: 'token' | 'link') {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedField(field)
    } catch {
      setCopiedField(null)
    }
  }

  const deliveryStatus = invitation.emailDeliveryStatus
  const maskedRecipient = invitation.recipientEmailMasked

  return (
    <div className={styles.formStack}>
      {deliveryStatus === 'SENT' ? (
        <Notice tone="success" title={title}>
          Tài khoản <strong>{username}</strong> đã được cấp mã kích hoạt mới và hệ thống đã gửi liên kết
          kích hoạt tới email <strong>{maskedRecipient ?? 'đã đăng ký'}</strong>. Bạn vẫn có thể sao chép
          mã hoặc liên kết dự phòng bên dưới nếu cần.
        </Notice>
      ) : deliveryStatus === 'FAILED' ? (
        <Notice tone="warning" title="Đã cấp mã nhưng chưa gửi được email">
          Tài khoản <strong>{username}</strong> đã được cấp mã kích hoạt mới, nhưng hệ thống chưa gửi được
          email tới <strong>{maskedRecipient ?? 'địa chỉ đã nhập'}</strong>. Hãy sao chép mã hoặc liên kết
          dưới đây và gửi qua kênh nội bộ an toàn.
        </Notice>
      ) : (
        <Notice tone="success" title={title}>
          Tài khoản <strong>{username}</strong> đã được cấp mã kích hoạt mới (chưa gửi email tự động). Hãy
          sao chép mã hoặc liên kết dưới đây và gửi qua kênh nội bộ an toàn.
        </Notice>
      )}

      <div className={styles.tokenBox}>
        <strong>Mã kích hoạt (hiển thị một lần)</strong>
        <code className={styles.tokenCode}>{invitation.token}</code>
        <span style={{ fontSize: '0.8125rem', color: 'var(--muted, #506777)' }}>
          Hết hạn lúc: {formatDateTime(invitation.expiresAt)}
        </span>
        <div className={styles.tokenActions}>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => copyText(invitation.token, 'token')}>
            {copiedField === 'token' ? 'Đã sao chép mã' : 'Sao chép mã kích hoạt'}
          </Button>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => copyText(activationLink, 'link')}>
            {copiedField === 'link' ? 'Đã sao chép liên kết' : 'Sao chép liên kết kích hoạt'}
          </Button>
        </div>
      </div>

      <Notice tone="warning" title="Lưu ý bảo mật">
        Sau khi đóng hộp thoại này, mã kích hoạt sẽ không thể xem lại. Nếu người dùng làm mất mã hoặc mã
        hết hạn theo thời gian ghi ở trên, bạn có thể dùng thao tác Cấp lại mã kích hoạt.
      </Notice>
    </div>
  )
}

type ActiveModal =
  | { kind: 'invite' }
  | { kind: 'reset'; user: AdminUserSummary }
  | { kind: 'change-role'; user: AdminUserSummary }
  | { kind: 'disable'; user: AdminUserSummary }
  | { kind: 'enable'; user: AdminUserSummary }
  | null

export function AdminUsersPage({ currentUserId = null }: { currentUserId?: string | null }) {
  // Filter draft & committed query state
  const [draftQuery, setDraftQuery] = useState('')
  const [draftRole, setDraftRole] = useState<CleanCoreHumanRole | ''>('')
  const [draftStatus, setDraftStatus] = useState<AdminUserStatus | ''>('')
  const [draftSort, setDraftSort] = useState<AdminUserSort>('role,asc')

  const [appliedQuery, setAppliedQuery] = useState('')
  const [appliedRole, setAppliedRole] = useState<CleanCoreHumanRole | ''>('')
  const [appliedStatus, setAppliedStatus] = useState<AdminUserStatus | ''>('')
  const [appliedSort, setAppliedSort] = useState<AdminUserSort>('role,asc')
  const [page, setPage] = useState(0)
  const [reloadTick, setReloadTick] = useState(0)

  const requestKey = `${appliedQuery}|${appliedRole}|${appliedStatus}|${page}|${appliedSort}|${reloadTick}`

  // List state (loading derived from requestKey !== settledKey to avoid sync setState in effect)
  const [data, setData] = useState<AdminUserPage | null>(null)
  const [settledKey, setSettledKey] = useState<string>('')
  const [listError, setListError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'info'; title: string; message: string } | null>(null)

  const loading = settledKey !== requestKey

  // Modal state
  const [modal, setModal] = useState<ActiveModal>(null)
  const [mutating, setMutating] = useState(false)
  const [modalError, setModalError] = useState<CleanCoreApiError | null>(null)

  // Invite form state
  const [inviteUsername, setInviteUsername] = useState('')
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<CleanCoreHumanRole | ''>('OPERATIONS_MANAGER')
  const [inviteSupplierId, setInviteSupplierId] = useState('')
  const [inviteFieldErrors, setInviteFieldErrors] = useState<{ username?: string; email?: string; role?: string; supplierId?: string }>({})
  const [createdInvitation, setCreatedInvitation] = useState<{ username: string; invitation: AdminUserInvitation } | null>(null)

  // Reset form & result state
  const [resetEmail, setResetEmail] = useState('')
  const [resetEmailError, setResetEmailError] = useState<string | undefined>(undefined)
  const [resetInvitation, setResetInvitation] = useState<AdminUserInvitation | null>(null)

  // Change role form state
  const [targetRole, setTargetRole] = useState<CleanCoreHumanRole | ''>('')
  const [targetSupplierId, setTargetSupplierId] = useState('')
  const [roleFieldErrors, setRoleFieldErrors] = useState<{ role?: string; supplierId?: string }>({})
  const [supplierOptions, setSupplierOptions] = useState<readonly AdminSupplierLookupItem[]>([])
  const [supplierNameById, setSupplierNameById] = useState<Readonly<Record<string, string>>>({})
  const [supplierSettledKey, setSupplierSettledKey] = useState('')
  const hasSupplierRows = Boolean(data?.items.some(u => Boolean(u.supplierId)))
  const needsSuppliers =
    (modal?.kind === 'invite' && inviteRole === 'SUPPLIER')
    || (modal?.kind === 'change-role' && targetRole === 'SUPPLIER')
  const supplierReqKey = needsSuppliers ? 'ACTIVE:100' : ''
  const supplierOptionsLoading = Boolean(supplierReqKey) && supplierSettledKey !== supplierReqKey

  useEffect(() => {
    if (!hasSupplierRows) return
    const controller = new AbortController()
    lookupAdminSuppliers({ page: 0, size: 100, signal: controller.signal })
      .then(res => {
        if (controller.signal.aborted) return
        setSupplierNameById(prev => {
          const next = { ...prev }
          for (const item of res.items) next[item.id] = item.name
          return next
        })
      })
      .catch(() => {
        // Keep clean generic fallback label without leaking UUIDs
      })
    return () => controller.abort()
  }, [hasSupplierRows])

  useEffect(() => {
    if (!supplierReqKey) return
    const controller = new AbortController()
    lookupAdminSuppliers({ status: 'ACTIVE', page: 0, size: 100, signal: controller.signal })
      .then(res => {
        if (!controller.signal.aborted) {
          setSupplierOptions(res.items)
          setSupplierSettledKey(supplierReqKey)
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSupplierSettledKey(supplierReqKey)
        }
      })
    return () => controller.abort()
  }, [supplierReqKey])

  useEffect(() => {
    const controller = new AbortController()
    listAdminUsers({
      q: appliedQuery,
      role: appliedRole,
      status: appliedStatus,
      page,
      size: PAGE_SIZE,
      sort: appliedSort,
      signal: controller.signal,
    })
      .then(result => {
        if (!controller.signal.aborted) {
          const maxPage = Math.max(0, Math.ceil(result.total / result.size) - 1)
          if (page > maxPage) {
            setPage(maxPage)
            return
          }
          setData(result)
          setListError(null)
          setSettledKey(requestKey)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setData(null)
        setListError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách tài khoản.')
        setSettledKey(requestKey)
      })
    return () => controller.abort()
  }, [appliedQuery, appliedRole, appliedStatus, page, appliedSort, requestKey])

  function closeModal() {
    if (mutating) return
    setModal(null)
    setModalError(null)
    setCreatedInvitation(null)
    setResetInvitation(null)
    setInviteFieldErrors({})
    setResetEmailError(undefined)
    setRoleFieldErrors({})
  }

  function openInviteModal() {
    setInviteUsername('')
    setInviteEmail('')
    setInviteRole('OPERATIONS_MANAGER')
    setInviteSupplierId('')
    setInviteFieldErrors({})
    setCreatedInvitation(null)
    setModalError(null)
    setModal({ kind: 'invite' })
  }

  function openResetModal(user: AdminUserSummary) {
    if (user.status === 'DISABLED' || user.role === 'PASSENGER') return
    setResetEmail(user.email ?? '')
    setResetEmailError(undefined)
    setResetInvitation(null)
    setModalError(null)
    setModal({ kind: 'reset', user })
  }

  function openChangeRoleModal(user: AdminUserSummary) {
    if (user.role === 'PASSENGER') return
    setTargetRole(user.role)
    setTargetSupplierId(user.supplierId ?? '')
    setRoleFieldErrors({})
    setModalError(null)
    setModal({ kind: 'change-role', user })
  }

  function openDisableModal(user: AdminUserSummary) {
    setModalError(null)
    setModal({ kind: 'disable', user })
  }

  function openEnableModal(user: AdminUserSummary) {
    setModalError(null)
    setModal({ kind: 'enable', user })
  }

  // Live debounced search on Admin Users list
  useEffect(() => {
    const trimmed = draftQuery.trim()
    if (trimmed === appliedQuery) return
    const timer = window.setTimeout(() => {
      setPage(0)
      setAppliedQuery(trimmed)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [draftQuery, appliedQuery])

  function handleApplyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPage(0)
    setDraftQuery(draftQuery.trim())
    setAppliedQuery(draftQuery.trim())
    setAppliedRole(draftRole)
    setAppliedStatus(draftStatus)
    setAppliedSort(draftSort)
  }

  function handleResetFilters() {
    setDraftQuery('')
    setDraftRole('')
    setDraftStatus('')
    setDraftSort('role,asc')
    setAppliedQuery('')
    setAppliedRole('')
    setAppliedStatus('')
    setAppliedSort('role,asc')
    setPage(0)
  }

  async function handleInviteSubmit(event: FormEvent) {
    event.preventDefault()
    if (mutating) return
    const errors = validateInviteAccountInput({
      username: inviteUsername,
      email: inviteEmail,
      role: inviteRole,
      supplierId: inviteSupplierId,
    })
    setInviteFieldErrors(errors)
    setModalError(null)
    if (errors.username || errors.email || errors.role || errors.supplierId || !inviteRole) return

    setMutating(true)
    try {
      const invitation = await inviteAdminUser({
        username: inviteUsername,
        email: inviteEmail.trim() || null,
        role: inviteRole,
        supplierId: inviteRole === 'SUPPLIER' ? inviteSupplierId : null,
      })
      setCreatedInvitation({ username: inviteUsername.trim(), invitation })
      setFeedback({
        tone: 'success',
        title: 'Đã mời tài khoản mới',
        message:
          invitation.emailDeliveryStatus === 'SENT'
            ? `Tài khoản ${inviteUsername.trim()} đã được tạo và đã gửi liên kết kích hoạt tới email ${invitation.recipientEmailMasked ?? 'đã đăng ký'}.`
            : `Tài khoản ${inviteUsername.trim()} đã được tạo ở trạng thái Chờ kích hoạt.`,
      })
      setReloadTick(t => t + 1)
    } catch (err) {
      const apiErr =
        err instanceof CleanCoreApiError
          ? err
          : new CleanCoreApiError({ message: 'Không thể mời tài khoản mới.', status: 500, kind: 'network' })
      setModalError(apiErr)
      if (apiErr.code === 'INVALID_EMAIL' || apiErr.field === 'email') {
        setInviteFieldErrors(prev => ({ ...prev, email: apiErr.message }))
        requestAnimationFrame(() => document.getElementById('invite-email')?.focus())
      }
    } finally {
      setMutating(false)
    }
  }

  async function handleResetConfirm(event: FormEvent, user: AdminUserSummary) {
    event.preventDefault()
    if (mutating) return
    const emailErr = validateOptionalAdminEmail(resetEmail)
    setResetEmailError(emailErr)
    setModalError(null)
    if (emailErr) {
      requestAnimationFrame(() => document.getElementById('reset-email')?.focus())
      return
    }
    setMutating(true)
    try {
      const invitation = await resetAdminUserActivation({
        userId: user.id,
        email: resetEmail.trim() || null,
      })
      setResetInvitation(invitation)
      setFeedback({
        tone: 'success',
        title: 'Đã cấp lại mã kích hoạt',
        message:
          invitation.emailDeliveryStatus === 'SENT'
            ? `Mã kích hoạt mới đã được tạo cho tài khoản ${user.username} và gửi tới email ${invitation.recipientEmailMasked ?? 'đã đăng ký'}.`
            : `Mã kích hoạt mới đã được tạo cho tài khoản ${user.username}.`,
      })
      setReloadTick(t => t + 1)
    } catch (err) {
      const apiErr =
        err instanceof CleanCoreApiError
          ? err
          : new CleanCoreApiError({ message: 'Không thể cấp lại mã kích hoạt.', status: 500, kind: 'network' })
      setModalError(apiErr)
      if (apiErr.code === 'INVALID_EMAIL' || apiErr.field === 'email') {
        setResetEmailError(apiErr.message)
        requestAnimationFrame(() => document.getElementById('reset-email')?.focus())
      }
    } finally {
      setMutating(false)
    }
  }

  async function handleChangeRoleSubmit(event: FormEvent, user: AdminUserSummary) {
    event.preventDefault()
    if (mutating) return
    const errors = validateChangeRoleInput({
      role: targetRole,
      supplierId: targetSupplierId,
      currentRole: user.role,
    })
    setRoleFieldErrors(errors)
    setModalError(null)
    if (errors.role || errors.supplierId || !targetRole) return

    setMutating(true)
    try {
      const updated = await changeAdminUserRole({
        userId: user.id,
        role: targetRole,
        supplierId: targetRole === 'SUPPLIER' ? targetSupplierId : null,
      })
      setFeedback({
        tone: 'success',
        title: 'Đã cập nhật vai trò',
        message: `Tài khoản ${updated.username} đã chuyển sang vai trò ${CLEAN_CORE_ROLE_LABELS[updated.role]}. Phiên cũ của tài khoản này đã bị vô hiệu hóa ở máy chủ.`,
      })
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(
        err instanceof CleanCoreApiError
          ? err
          : new CleanCoreApiError({ message: 'Không thể đổi vai trò tài khoản.', status: 500, kind: 'network' }),
      )
    } finally {
      setMutating(false)
    }
  }

  async function handleDisableConfirm(user: AdminUserSummary) {
    if (mutating) return
    setMutating(true)
    setModalError(null)
    try {
      const updated = await disableAdminUser({ userId: user.id })
      setFeedback({
        tone: 'success',
        title: 'Đã vô hiệu hóa tài khoản',
        message: `Tài khoản ${updated.username} đã chuyển sang trạng thái Đã vô hiệu hóa.`,
      })
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(
        err instanceof CleanCoreApiError
          ? err
          : new CleanCoreApiError({ message: 'Không thể vô hiệu hóa tài khoản.', status: 500, kind: 'network' }),
      )
    } finally {
      setMutating(false)
    }
  }

  async function handleEnableConfirm(user: AdminUserSummary) {
    if (mutating) return
    setMutating(true)
    setModalError(null)
    try {
      const updated = await enableAdminUser({ userId: user.id })
      setFeedback({
        tone: 'success',
        title: 'Đã kích hoạt lại tài khoản',
        message: `Tài khoản ${updated.username} đã hoạt động trở lại. Người dùng cần đăng nhập lại để tạo phiên mới.`,
      })
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(
        err instanceof CleanCoreApiError
          ? err
          : new CleanCoreApiError({ message: 'Không thể kích hoạt lại tài khoản.', status: 500, kind: 'network' }),
      )
    } finally {
      setMutating(false)
    }
  }

  function buildRowMenuItems(user: AdminUserSummary): OverflowMenuItem[] {
    const items: OverflowMenuItem[] = [
      {
        id: 'reset',
        label: user.role === 'PASSENGER' ? 'Cấp lại mã kích hoạt (tự phục vụ với Hành khách)' : 'Cấp lại mã kích hoạt',
        disabled: user.role === 'PASSENGER',
        onSelect: () => openResetModal(user),
      },
      {
        id: 'change-role',
        label: user.role === 'PASSENGER' ? 'Đổi vai trò (khóa với Hành khách)' : 'Đổi vai trò',
        disabled: user.status === 'DISABLED' || user.role === 'PASSENGER',
        onSelect: () => openChangeRoleModal(user),
      },
    ]
    if (user.status === 'DISABLED') {
      items.push({
        id: 'enable',
        label: 'Kích hoạt lại tài khoản',
        dividerBefore: true,
        onSelect: () => openEnableModal(user),
      })
    } else {
      items.push({
        id: 'disable',
        label: 'Vô hiệu hóa tài khoản',
        danger: true,
        dividerBefore: true,
        onSelect: () => openDisableModal(user),
      })
    }
    return items
  }

  const total = data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const pendingFilters = draftQuery.trim() !== appliedQuery.trim() || draftRole !== appliedRole ||
    draftStatus !== appliedStatus || draftSort !== appliedSort
  const hasAppliedFilters = Boolean(appliedQuery || appliedRole || appliedStatus || appliedSort !== 'role,asc')
  const hasFilters = pendingFilters || hasAppliedFilters

  return (
    <div className={styles.stack}>
      <PageHeader
        title="Quản lý tài khoản"
        description="Mời tài khoản mới, cấp lại mã kích hoạt, thay đổi vai trò và quản lý trạng thái hoạt động của nhân sự và đối tác."
        actions={
          <Button type="button" tone="primary" autoWidth onClick={openInviteModal}>
            Mời tài khoản mới
          </Button>
        }
      />

      {feedback && (
        <Notice tone={feedback.tone} title={feedback.title}>
          {feedback.message}
        </Notice>
      )}

      <Panel title="Danh sách tài khoản">
        <ListFilters
          className={styles.accountFilters}
          label="Bộ lọc tài khoản"
          onSubmit={handleApplyFilters}
          actions={
            <>
              <Button type="submit" tone="secondary" autoWidth>
                Áp dụng
              </Button>
              {hasFilters && (
                <Button type="button" tone="text" autoWidth onClick={handleResetFilters}>
                  Đặt lại
                </Button>
              )}
            </>
          }
        >
          <Field htmlFor="admin-users-search" label="Tìm theo tên đăng nhập">
            <input
              id="admin-users-search"
              type="search"
              placeholder="Nhập tên đăng nhập..."
              value={draftQuery}
              onChange={e => setDraftQuery(e.target.value)}
            />
          </Field>

          <Field htmlFor="admin-users-role" label="Vai trò">
            <select
              id="admin-users-role"
              value={draftRole}
              onChange={e => {
                const next = e.target.value as CleanCoreHumanRole | ''
                setDraftRole(next)
                setAppliedRole(next)
                setPage(0)
              }}
            >
              <option value="">Tất cả vai trò</option>
              <optgroup label="Nhân sự nội bộ">
                {CLEAN_CORE_HUMAN_ROLES.filter(role => role !== 'PASSENGER' && role !== 'SUPPLIER').map(role => (
                  <option key={role} value={role}>{CLEAN_CORE_ROLE_LABELS[role]}</option>
                ))}
              </optgroup>
              {CLEAN_CORE_HUMAN_ROLES.filter(role => role === 'PASSENGER' || role === 'SUPPLIER').map(role => (
                <option key={role} value={role}>
                  {CLEAN_CORE_ROLE_LABELS[role]}
                </option>
              ))}
            </select>
          </Field>

          <Field htmlFor="admin-users-status" label="Trạng thái">
            <select
              id="admin-users-status"
              value={draftStatus}
              onChange={e => {
                const next = e.target.value as AdminUserStatus | ''
                setDraftStatus(next)
                setAppliedStatus(next)
                setPage(0)
              }}
            >
              <option value="">Tất cả trạng thái</option>
              {ADMIN_USER_STATUSES.map(status => (
                <option key={status} value={status}>
                  {ADMIN_USER_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </Field>

          <Field htmlFor="admin-users-sort" label="Sắp xếp">
            <select
              id="admin-users-sort"
              value={draftSort}
              onChange={e => {
                const next = e.target.value as AdminUserSort
                setDraftSort(next)
                setAppliedSort(next)
                setPage(0)
              }}
            >
              <option value="username,asc">Tên A–Z</option>
              <option value="username,desc">Tên Z–A</option>
              <option value="role,asc">Vai trò A–Z</option>
              <option value="role,desc">Vai trò Z–A</option>
              <option value="status,asc">Trạng thái A–Z</option>
              <option value="status,desc">Trạng thái Z–A</option>
            </select>
          </Field>
        </ListFilters>

        {pendingFilters && <p role="status">Bộ lọc đã thay đổi. Chọn “Áp dụng” để cập nhật kết quả.</p>}
        {!loading && listError && (
          <div style={{ marginTop: '12px' }}>
            <Notice tone="error" title="Không thể tải danh sách tài khoản">
              <p style={{ margin: '0 0 8px' }}>{listError}</p>
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                Thử lại
              </Button>
            </Notice>
          </div>
        )}

        {loading && <Loading label="Đang tải danh sách tài khoản…" />}

        {!loading && !listError && data && data.items.length === 0 && (
          <Empty title={hasAppliedFilters ? 'Không tìm thấy tài khoản phù hợp bộ lọc' : 'Chưa có tài khoản nào'}>
            <p style={{ margin: '8px 0 12px' }}>
              {hasAppliedFilters
                ? 'Hãy điều chỉnh từ khóa tìm kiếm hoặc xóa bộ lọc để xem toàn bộ danh sách.'
                : 'Bắt đầu bằng thao tác mời tài khoản mới.'}
            </p>
            {hasAppliedFilters ? (
              <Button type="button" tone="secondary" autoWidth onClick={handleResetFilters}>
                Xóa bộ lọc
              </Button>
            ) : (
              <Button type="button" tone="primary" autoWidth onClick={openInviteModal}>
                Mời tài khoản mới
              </Button>
            )}
          </Empty>
        )}

        {!loading && !listError && data && data.items.length > 0 && (
          <div className={styles.tableContainer}>
            <DataTable
              label="Danh sách tài khoản hệ thống"
              headers={['Tài khoản', 'Vai trò', 'Trạng thái', 'Tàu phụ trách', 'Chuyến phụ trách', '']}
              numericColumns={[3, 4]}
            >
              {data.items.map(user => {
                const isSelf = currentUserId === user.id
                const resolvedSupplierName = user.supplierId ? supplierNameById[user.supplierId] : null
                const supplierMeta = user.supplierId
                  ? `${resolvedSupplierName ? `Đối tác: ${resolvedSupplierName}` : 'Đơn vị cung ứng liên kết'}${user.supplierStatus ? ` (${blockerStatusLabel(user.supplierStatus)})` : ''}`
                  : null
                const accountMeta = [user.email, supplierMeta].filter(Boolean).join(' · ') || null
                return (
                  <tr key={user.id}>
                    <td className={styles.accountCell}>
                      <EntityIdentity
                        name={
                          <>
                            {user.username}
                            {isSelf && (
                              <span className={styles.selfTag}>
                                <Badge label="Bạn" tone="info" />
                              </span>
                            )}
                          </>
                        }
                        meta={accountMeta}
                      />
                    </td>
                    <td className={styles.roleCell}>{CLEAN_CORE_ROLE_LABELS[user.role]}</td>
                    <td className={styles.statusCell}>
                      <Badge label={ADMIN_USER_STATUS_LABELS[user.status]} tone={statusTone(user.status)} />
                    </td>
                    <td className={styles.numericCell}>
                      {user.activeShipAssignmentCount > 0 ? (
                        <Badge label={String(user.activeShipAssignmentCount)} tone="info" />
                      ) : (
                        '0'
                      )}
                    </td>
                    <td className={styles.numericCell}>
                      {user.activeCruiseAssignmentCount > 0 ? (
                        <Badge label={String(user.activeCruiseAssignmentCount)} tone="info" />
                      ) : (
                        '0'
                      )}
                    </td>
                    <td>
                      <div className={styles.actionCell}>
                        <ActionOverflowMenu
                          label={`Thao tác cho ${user.username}`}
                          items={buildRowMenuItems(user)}
                        />
                      </div>
                    </td>
                  </tr>
                )
              })}
            </DataTable>

            <ListFooter
              summary={`Hiển thị ${page * data.size + 1}–${page * data.size + data.items.length} trong ${total} tài khoản`}
            >
              <div className={styles.pagerRow}>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  disabled={page <= 0 || loading}
                  onClick={() => setPage(p => Math.max(0, p - 1))}
                >
                  Trang trước
                </Button>
                <span className={styles.pageIndicator}>
                  Trang {page + 1} / {totalPages}
                </span>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  disabled={page + 1 >= totalPages || loading}
                  onClick={() => setPage(p => p + 1)}
                >
                  Trang sau
                </Button>
              </div>
            </ListFooter>
          </div>
        )}
      </Panel>

      {/* Invite Account Modal */}
      {modal?.kind === 'invite' && (
        <Modal
          title={createdInvitation ? 'Mã kích hoạt tài khoản mới' : 'Mời tài khoản mới'}
          description={
            createdInvitation
              ? 'Sao chép và gửi thông tin kích hoạt cho người dùng.'
              : 'Tài khoản mới sẽ ở trạng thái Chờ kích hoạt cho đến khi người dùng đặt mật khẩu.'
          }
          onClose={closeModal}
          busy={mutating}
          protectChanges={!createdInvitation}
          footer={
            createdInvitation ? (
              <div className={styles.modalFooter}>
                <Button type="button" tone="primary" autoWidth onClick={closeModal}>
                  Hoàn tất
                </Button>
              </div>
            ) : (
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>
                  Hủy
                </Button>
                <Button
                  type="submit"
                  form="cc-invite-account-form"
                  tone="primary"
                  autoWidth
                  busy={mutating}
                >
                  {mutating ? 'Đang tạo lời mời…' : 'Tạo lời mời'}
                </Button>
              </div>
            )
          }
        >
          {createdInvitation ? (
            <OneTimeInvitationView
              title="Tạo lời mời thành công"
              username={createdInvitation.username}
              invitation={createdInvitation.invitation}
            />
          ) : (
            <form id="cc-invite-account-form" className={styles.formStack} onSubmit={handleInviteSubmit} noValidate>
              {modalError && (
                <Notice tone="error" title="Không thể tạo lời mời">
                  {modalError.message}
                </Notice>
              )}

              <Field
                htmlFor="invite-username"
                label="Tên đăng nhập *"
                hint="Từ 3–100 ký tự, bắt đầu bằng chữ hoặc số (cho phép ., _, @, -)."
                error={inviteFieldErrors.username}
              >
                <input
                  id="invite-username"
                  type="text"
                  autoComplete="off"
                  value={inviteUsername}
                  onChange={e => setInviteUsername(e.target.value)}
                  disabled={mutating}
                />
              </Field>

              <Field
                htmlFor="invite-email"
                label="Email nhận mã kích hoạt (không bắt buộc)"
                hint="Hệ thống sẽ tự gửi liên kết kích hoạt tới email này. Nếu để trống và tên đăng nhập là email, hệ thống sẽ gửi tới địa chỉ đó."
                error={inviteFieldErrors.email}
              >
                <input
                  id="invite-email"
                  type="email"
                  autoComplete="off"
                  placeholder="ví dụ: minh.nguyen@ocevie.vn"
                  value={inviteEmail}
                  onChange={e => {
                    setInviteEmail(e.target.value)
                    if (inviteFieldErrors.email) setInviteFieldErrors(prev => ({ ...prev, email: undefined }))
                  }}
                  disabled={mutating}
                />
              </Field>

              <Field htmlFor="invite-role" label="Vai trò *" error={inviteFieldErrors.role}>
                <select
                  id="invite-role"
                  value={inviteRole}
                  onChange={e => {
                    const nextRole = e.target.value as CleanCoreHumanRole | ''
                    setInviteRole(nextRole)
                    if (nextRole !== 'SUPPLIER') setInviteSupplierId('')
                  }}
                  disabled={mutating}
                >
                  {WEBADMIN_CLEAN_CORE_ROLES.map(role => (
                    <option key={role} value={role}>
                      {CLEAN_CORE_ROLE_LABELS[role]}
                    </option>
                  ))}
                </select>
              </Field>

              {inviteRole === 'SUPPLIER' && (
                <Field
                  htmlFor="invite-supplier-id"
                  label="Đơn vị cung ứng *"
                  hint={supplierOptionsLoading ? 'Đang tải danh sách đối tác cung ứng đang hoạt động…' : 'Chọn đơn vị cung ứng đang hoạt động cần liên kết với tài khoản này.'}
                  error={inviteFieldErrors.supplierId}
                >
                  {supplierOptions.length > 0 ? (
                    <select
                      id="invite-supplier-id"
                      value={inviteSupplierId}
                      onChange={e => setInviteSupplierId(e.target.value)}
                      disabled={mutating}
                    >
                      <option value="">Chọn đơn vị cung ứng…</option>
                      {supplierOptions.map(s => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.code})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="invite-supplier-id"
                      type="text"
                      placeholder="Nhập mã định danh đơn vị cung ứng"
                      value={inviteSupplierId}
                      onChange={e => setInviteSupplierId(e.target.value)}
                      disabled={mutating}
                    />
                  )}
                </Field>
              )}
            </form>
          )}
        </Modal>
      )}

      {/* Reset Activation Modal */}
      {modal?.kind === 'reset' && (
        <Modal
          title="Cấp lại mã kích hoạt"
          description={`Tài khoản: ${modal.user.username} — Trạng thái: ${ADMIN_USER_STATUS_LABELS[modal.user.status]}`}
          onClose={closeModal}
          busy={mutating}
          protectChanges={false}
          footer={
            resetInvitation ? (
              <div className={styles.modalFooter}>
                <Button type="button" tone="primary" autoWidth onClick={closeModal}>
                  Đóng
                </Button>
              </div>
            ) : (
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>
                  Hủy
                </Button>
                <Button
                  type="submit"
                  form="cc-reset-activation-form"
                  tone="primary"
                  autoWidth
                  busy={mutating}
                >
                  {mutating ? 'Đang cấp mã…' : 'Xác nhận cấp lại mã'}
                </Button>
              </div>
            )
          }
        >
          {resetInvitation ? (
            <OneTimeInvitationView
              title="Cấp lại mã kích hoạt thành công"
              username={modal.user.username}
              invitation={resetInvitation}
            />
          ) : (
            <form
              id="cc-reset-activation-form"
              className={styles.formStack}
              onSubmit={event => handleResetConfirm(event, modal.user)}
              noValidate
            >
              {modalError && (
                <Notice tone="error" title="Không thể cấp lại mã kích hoạt">
                  {modalError.message}
                </Notice>
              )}
              <Notice tone="info" title="Xác nhận cấp lại thông tin kích hoạt">
                Hệ thống sẽ tạo mã kích hoạt mới có thời hạn sử dụng giới hạn cho tài khoản{' '}
                <strong>{modal.user.username}</strong> ({ADMIN_USER_STATUS_LABELS[modal.user.status]}) và
                vô hiệu hóa mã kích hoạt cũ (nếu có).
                {modal.user.status === 'DISABLED' && (
                  <> Nếu tài khoản này chưa từng đặt mật khẩu, hệ thống sẽ khôi phục về trạng thái Chờ kích hoạt kèm mã mời mới; nếu đã từng kích hoạt, vui lòng dùng thao tác Kích hoạt lại tài khoản trước.</>
                )}
              </Notice>
              {currentUserId === modal.user.id && (
                <Notice tone="warning" title="Thao tác trên tài khoản của chính bạn">
                  Cấp lại mã kích hoạt cho chính tài khoản đang đăng nhập có thể làm vô hiệu phiên hiện tại trên máy chủ.
                </Notice>
              )}
              <Field
                htmlFor="reset-email"
                label="Email nhận mã kích hoạt (không bắt buộc)"
                hint={
                  modal.user.email
                    ? 'Hệ thống sẽ gửi liên kết kích hoạt tới email này (bạn có thể chỉnh sửa nếu cần cập nhật email liên hệ).'
                    : 'Nhập email nếu muốn hệ thống gửi tự động liên kết kích hoạt, hoặc để trống để chỉ lấy mã sao chép thủ công.'
                }
                error={resetEmailError}
              >
                <input
                  id="reset-email"
                  type="email"
                  autoComplete="off"
                  placeholder="ví dụ: minh.nguyen@ocevie.vn"
                  value={resetEmail}
                  onChange={e => {
                    setResetEmail(e.target.value)
                    if (resetEmailError) setResetEmailError(undefined)
                  }}
                  disabled={mutating}
                />
              </Field>
            </form>
          )}
        </Modal>
      )}

      {/* Change Role Modal */}
      {modal?.kind === 'change-role' && (
        <Modal
          title={modalError?.code === 'OPERATIONAL_BLOCKER' ? 'Cần bàn giao trước khi đổi vai trò' : 'Thay đổi vai trò tài khoản'}
          description={`Tài khoản: ${modal.user.username} — Vai trò hiện tại: ${CLEAN_CORE_ROLE_LABELS[modal.user.role]}`}
          onClose={closeModal}
          busy={mutating}
          wide={Boolean(modalError?.blockers?.length)}
          footer={
            modalError?.code === 'OPERATIONAL_BLOCKER' ? (
              <div className={styles.modalFooter}>
                <Button
                  type="button"
                  tone="secondary"
                  autoWidth
                  onClick={() => {
                    setReloadTick(t => t + 1)
                    closeModal()
                  }}
                >
                  Tải lại danh sách
                </Button>
                <Button type="button" tone="primary" autoWidth onClick={closeModal}>
                  Đã hiểu
                </Button>
              </div>
            ) : (
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>
                  Hủy
                </Button>
                <Button
                  type="submit"
                  form="cc-change-role-form"
                  tone="primary"
                  autoWidth
                  busy={mutating}
                >
                  {mutating ? 'Đang cập nhật…' : 'Lưu vai trò mới'}
                </Button>
              </div>
            )
          }
        >
          <form
            id="cc-change-role-form"
            className={styles.formStack}
            onSubmit={event => {
              if (modalError?.code === 'OPERATIONAL_BLOCKER') {
                event.preventDefault()
                return
              }
              void handleChangeRoleSubmit(event, modal.user)
            }}
            noValidate
          >
            {currentUserId === modal.user.id && (
              <Notice tone="warning" title="Thao tác trên tài khoản của chính bạn">
                Việc đổi vai trò sẽ làm mất hiệu lực phiên đăng nhập hiện tại trên máy chủ; bạn sẽ cần
                đăng nhập lại sau khi cập nhật.
              </Notice>
            )}

            {modalError && (
              <Notice tone="error" title="Không thể thay đổi vai trò">
                <p style={{ margin: 0 }}>{modalError.message}</p>
                {modalError.blockers && modalError.blockers.length > 0 && (
                  <OperationalBlockersTable blockers={modalError.blockers} />
                )}
              </Notice>
            )}

            <Field htmlFor="change-role-select" label="Vai trò mới *" error={roleFieldErrors.role}>
              <select
                id="change-role-select"
                value={targetRole}
                onChange={e => {
                  const nextRole = e.target.value as CleanCoreHumanRole | ''
                  setTargetRole(nextRole)
                  setModalError(null)
                  if (nextRole !== 'SUPPLIER') setTargetSupplierId('')
                }}
                disabled={mutating}
              >
                {WEBADMIN_CLEAN_CORE_ROLES.map(role => (
                  <option key={role} value={role}>
                    {CLEAN_CORE_ROLE_LABELS[role]}
                  </option>
                ))}
              </select>
            </Field>

            {targetRole === 'SUPPLIER' && (
              <Field
                htmlFor="change-role-supplier-id"
                label="Đơn vị cung ứng *"
                hint={supplierOptionsLoading ? 'Đang tải danh sách đối tác cung ứng…' : 'Chọn đơn vị cung ứng đang hoạt động.'}
                error={roleFieldErrors.supplierId}
              >
                {supplierOptions.length > 0 ? (
                  <select
                    id="change-role-supplier-id"
                    value={targetSupplierId}
                    onChange={e => setTargetSupplierId(e.target.value)}
                    disabled={mutating}
                  >
                    <option value="">Chọn đơn vị cung ứng…</option>
                    {supplierOptions.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.code})
                      </option>
                    ))}
                    {targetSupplierId && !supplierOptions.some(s => s.id === targetSupplierId) && (
                      <option value={targetSupplierId}>{targetSupplierId}</option>
                    )}
                  </select>
                ) : (
                  <input
                    id="change-role-supplier-id"
                    type="text"
                    placeholder="Nhập mã định danh đơn vị cung ứng"
                    value={targetSupplierId}
                    onChange={e => setTargetSupplierId(e.target.value)}
                    disabled={mutating}
                  />
                )}
              </Field>
            )}
          </form>
        </Modal>
      )}

      {/* Disable Account Modal */}
      {modal?.kind === 'disable' && (
        <Modal
          title={modalError?.code === 'OPERATIONAL_BLOCKER' ? 'Cần bàn giao trước khi vô hiệu hóa' : 'Vô hiệu hóa tài khoản'}
          description={`Tài khoản: ${modal.user.username}`}
          onClose={closeModal}
          busy={mutating}
          protectChanges={false}
          wide={Boolean(modalError?.blockers?.length)}
          footer={
            modalError?.code === 'OPERATIONAL_BLOCKER' ? (
              <div className={styles.modalFooter}>
                <Button
                  type="button"
                  tone="secondary"
                  autoWidth
                  onClick={() => {
                    setReloadTick(t => t + 1)
                    closeModal()
                  }}
                >
                  Tải lại danh sách
                </Button>
                <Button type="button" tone="primary" autoWidth onClick={closeModal}>
                  Đã hiểu
                </Button>
              </div>
            ) : (
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>
                  Hủy
                </Button>
                <Button
                  type="button"
                  tone="danger"
                  autoWidth
                  busy={mutating}
                  onClick={() => handleDisableConfirm(modal.user)}
                >
                  {mutating ? 'Đang vô hiệu hóa…' : 'Xác nhận vô hiệu hóa'}
                </Button>
              </div>
            )
          }
        >
          <div className={styles.formStack}>
            {modalError && (
              <Notice tone="error" title="Không thể vô hiệu hóa tài khoản">
                <p style={{ margin: 0 }}>{modalError.message}</p>
                {modalError.blockers && modalError.blockers.length > 0 && (
                  <OperationalBlockersTable blockers={modalError.blockers} />
                )}
              </Notice>
            )}

            <Notice tone="warning" title="Tác động khi vô hiệu hóa">
              Tài khoản <strong>{modal.user.username}</strong> sẽ bị thu hồi mọi mã kích hoạt chưa dùng,
              thu hồi phiên ngoại tuyến và không thể đăng nhập cho đến khi được kích hoạt lại.
            </Notice>
          </div>
        </Modal>
      )}

      {/* Enable Account Modal */}
      {modal?.kind === 'enable' && (
        <Modal
          title="Kích hoạt lại tài khoản"
          description={`Tài khoản: ${modal.user.username}`}
          onClose={closeModal}
          busy={mutating}
          protectChanges={false}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>
                Hủy
              </Button>
              <Button
                type="button"
                tone="primary"
                autoWidth
                busy={mutating}
                onClick={() => handleEnableConfirm(modal.user)}
              >
                {mutating ? 'Đang kích hoạt…' : 'Xác nhận kích hoạt lại'}
              </Button>
            </div>
          }
        >
          <div className={styles.formStack}>
            {modalError && (
              <Notice tone="error" title="Không thể kích hoạt lại tài khoản">
                {modalError.message}
              </Notice>
            )}

            <Notice tone="info" title="Xác nhận khôi phục quyền truy cập">
              Tài khoản <strong>{modal.user.username}</strong> ({CLEAN_CORE_ROLE_LABELS[modal.user.role]})
              sẽ chuyển sang trạng thái Đang hoạt động. Người dùng cần đăng nhập lại để tạo phiên mới.
            </Notice>
          </div>
        </Modal>
      )}
    </div>
  )
}
