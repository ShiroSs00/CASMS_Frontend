import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useSessionAccess } from '@/shared/auth'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { Badge, Button, DataTable, Empty, Field, Icon, Loading, Modal, Notice, PageHeader } from '@/shared/ui'
import { AdminShell } from '@/shared/ui/admin-shell'
import { useSearchParams } from 'react-router'
import { AccountAccess } from './AccountAccess'
import { EmployeeDetailDrawer } from './EmployeeDetailDrawer'
import { EmployeeImportModal } from './EmployeeImportModal'
import styles from './Employees.module.css'

import {
  roleLabels,
  activeFilterRoles,
  CUSTOM_OPTION,
  departmentPositions,
  hrDepartmentList,
  departmentList,
  EMPLOYEE_CODE_REGEX,
  accountStatus,
  employeeInitials,
  resolveAccountStatusBadge,
  validateDateOfBirth,
  validatePhone,
  suggestEmployeeCode,
  resolveOrgSelectState,
  type UserLookup,
  type EmployeeView,
  type UnifiedStaffRow,
  type EmployeeFieldErrors,
} from './employee-model'

function apiErrorText(reason: unknown, fallback: string) {
  if (reason instanceof ApiError) {
    if (reason.code) {
      const mapped = businessErrorMessage(reason.code, reason.message)
      if (mapped !== 'Không thể hoàn tất thao tác. Vui lòng tải lại và thử lại.') return mapped
    }
    return reason.message || fallback
  }
  return fallback
}

export function EmployeesPage() {
  const access = useSessionAccess()
  const [params, setParams] = useSearchParams()
  const selectedAccount = access.roles.includes('ADMIN') ? params.get('account') : null
  const [accountStatusFilter, setAccountStatusFilter] = useState('')
  const allowed = access.has('USER_READ')
  const isHrOrAdmin = access.roles.includes('ADMIN') || access.roles.includes('HR_MANAGER')
  const canCreateEmployee = access.canDo('USER_CREATE') && isHrOrAdmin
  const canUpdateEmployee = access.canDo('USER_UPDATE') && isHrOrAdmin
  const canChangeStatus = access.canDo('USER_STATUS_CHANGE') && isHrOrAdmin
  const canListEmployees = allowed && isHrOrAdmin

  const [creating, setCreating] = useState(false)
  const [importingExcel, setImportingExcel] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  // Create form state
  const [employeeCode, setEmployeeCode] = useState('')
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [gender, setGender] = useState('')
  const [dateOfBirth, setDateOfBirth] = useState('')
  const [address, setAddress] = useState('')
  const [deptSelect, setDeptSelect] = useState('')
  const [deptCustom, setDeptCustom] = useState('')
  const [posSelect, setPosSelect] = useState('')
  const [posCustom, setPosCustom] = useState('')
  const [role, setRole] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<EmployeeFieldErrors>({})
  const [actionBanner, setActionBanner] = useState<{ tone: 'success' | 'error'; title: string; message: string } | null>(null)
  const lock = useRef(false)
  const errorNoticeRef = useRef<HTMLDivElement | null>(null)

  // Edit modal state
  const [editingEmployee, setEditingEmployee] = useState<EmployeeView | null>(null)
  const [editFullName, setEditFullName] = useState('')
  const [editEmail, setEditEmail] = useState('')
  const [editPhone, setEditPhone] = useState('')
  const [editGender, setEditGender] = useState('')
  const [editDateOfBirth, setEditDateOfBirth] = useState('')
  const [editAddress, setEditAddress] = useState('')
  const [editDeptSelect, setEditDeptSelect] = useState('')
  const [editDeptCustom, setEditDeptCustom] = useState('')
  const [editPosSelect, setEditPosSelect] = useState('')
  const [editPosCustom, setEditPosCustom] = useState('')
  const [editFieldErrors, setEditFieldErrors] = useState<EmployeeFieldErrors>({})
  const [editError, setEditError] = useState('')
  const [editBusy, setEditBusy] = useState(false)

  // Inactivate modal state
  const [inactivatingEmployee, setInactivatingEmployee] = useState<EmployeeView | null>(null)
  const [inactivateReason, setInactivateReason] = useState('')
  const [inactivateError, setInactivateError] = useState('')
  const [inactivateBusy, setInactivateBusy] = useState(false)

  // Retry activation email state
  const [retryingEmployeeId, setRetryingEmployeeId] = useState<string | null>(null)
  const [detailEmployeeId, setDetailEmployeeId] = useState<string | null>(null)
  const [openMenu, setOpenMenu] = useState<{ id: string; top: number; right: number } | null>(null)
  const [empPage, setEmpPage] = useState(1)
  const EMP_PAGE_SIZE = 20

  useEffect(() => {
    if (!openMenu) return
    function handlePointerDown(event: MouseEvent) {
      if (event.target instanceof Element && event.target.closest('[data-emp-menu]')) return
      setOpenMenu(null)
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpenMenu(null)
    }
    function handleScrollOrResize() {
      setOpenMenu(null)
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('scroll', handleScrollOrResize, true)
    window.addEventListener('resize', handleScrollOrResize)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('scroll', handleScrollOrResize, true)
      window.removeEventListener('resize', handleScrollOrResize)
    }
  }, [openMenu])

  const loadUsers = useCallback(async (signal: AbortSignal) => {
    if (!allowed) return []
    const statuses = ['ACTIVE', 'LOCKED', 'DISABLED'] as const
    const settled = await Promise.allSettled(
      statuses.map(status => apiRequest<UserLookup[]>('/identity/users', { query: { status }, signal })),
    )
    const allUsers: UserLookup[] = []
    let hadSuccess = false
    let firstError: unknown = null
    for (const result of settled) {
      if (result.status === 'fulfilled') {
        hadSuccess = true
        allUsers.push(...result.value)
      } else if (!firstError) {
        firstError = result.reason
      }
    }
    if (!hadSuccess && firstError) throw firstError
    if (allUsers.some(user => !user || typeof user.id !== 'string' || typeof user.username !== 'string' || typeof user.status !== 'string')) {
      throw new ApiError('Không đọc được danh sách tài khoản.', 502)
    }
    const dedup = new Map<string, UserLookup>()
    for (const user of allUsers) dedup.set(user.id, user)
    return [...dedup.values()]
  }, [allowed])

  const loadEmployees = useCallback(async (signal: AbortSignal) => {
    if (!canListEmployees) return []
    const employees: EmployeeView[] = []
    for (let page = 0; ; page++) {
      const batch = await apiRequest<EmployeeView[]>('/employees', { query: { page, size: 100 }, signal })
      employees.push(...batch)
      if (batch.length < 100) return employees
    }
  }, [canListEmployees])

  const loadRoles = useCallback(async (signal: AbortSignal) => {
    if (!canCreateEmployee) return [] as string[]
    return apiRequest<string[]>('/employees/assignable-roles', { signal })
  }, [canCreateEmployee])

  const query = useReadQuery(`system-users:${access.userId}:${allowed}`, loadUsers)
  const employeesQuery = useReadQuery(`system-employees:${access.userId}:${canListEmployees}`, loadEmployees)
  const rolesQuery = useReadQuery(`system-assignable-roles:${access.userId}:${canCreateEmployee}`, loadRoles)

  const normalizedQuery = searchTerm.trim().toLocaleLowerCase('vi')

  const isAdmin = access.roles.includes('ADMIN')

  const usersById = useMemo(() => {
    const map = new Map<string, UserLookup>()
    for (const user of query.data ?? []) map.set(user.id, user)
    return map
  }, [query.data])

  const unifiedRows = useMemo<UnifiedStaffRow[]>(() => {
    const employees = employeesQuery.data ?? []
    const employeeUserIds = new Set(employees.map(emp => emp.userId))
    const empRows: UnifiedStaffRow[] = employees.map(emp => ({
      kind: 'employee',
      key: `emp:${emp.employeeId}`,
      primaryName: emp.fullName,
      secondaryLine: `${emp.employeeCode} · ${emp.email}`,
      roleCodes: emp.roles,
      roleText: emp.roles.map(r => roleLabels[r] ?? r).join(', ') || 'Chưa phân vai trò',
      orgText: [emp.department, emp.position].filter(Boolean).join(' · ') || '—',
      status: emp.status,
      employee: emp,
    }))
    if (!isAdmin) return empRows
    const accountRows: UnifiedStaffRow[] = (query.data ?? [])
      .filter(user => !employeeUserIds.has(user.id))
      .map(user => {
        const apiRoles = Array.isArray(user.roles) && user.roles.length > 0 ? user.roles : null
        const resolvedRoles = apiRoles ?? []
        const roleText = resolvedRoles.length > 0
          ? resolvedRoles.map(code => roleLabels[code] ?? code).join(', ')
          : 'Chưa có dữ liệu vai trò'
        const rawDisplay = user.displayName?.trim()
        const distinctDisplay = rawDisplay && rawDisplay.toLowerCase() !== user.username.trim().toLowerCase() ? rawDisplay : null
        return {
          kind: 'account',
          key: `usr:${user.id}`,
          primaryName: distinctDisplay ?? user.username,
          secondaryLine: distinctDisplay ? user.username : '',
          roleCodes: resolvedRoles,
          roleText,
          orgText: 'Chưa lập hồ sơ nhân viên',
          status: user.status,
          user,
        }
      })
    return [...empRows, ...accountRows]
  }, [employeesQuery.data, query.data, isAdmin])

  const filteredRows = useMemo(() => unifiedRows.filter(row => {
    const userId = row.kind === 'employee' ? row.employee.userId : row.user.id
    if (accountStatusFilter) {
      const linked = usersById.get(userId)
      if (accountStatusFilter === 'NOT_ACTIVATED') {
        if (!(row.kind === 'employee' && row.employee.status === 'PENDING_ACTIVATION' && linked?.status === 'DISABLED')) return false
      } else if (linked?.status !== accountStatusFilter) {
        return false
      }
    }
    if (roleFilter && !row.roleCodes.includes(roleFilter)) return false
    if (statusFilter) {
      const profileStatus = row.kind === 'employee' ? row.employee.status : 'NO_PROFILE'
      if (profileStatus !== statusFilter) return false
    }
    if (!normalizedQuery) return true
    return [row.primaryName, row.secondaryLine, row.roleText, row.orgText]
      .some(value => value.toLocaleLowerCase('vi').includes(normalizedQuery))
  }), [unifiedRows, usersById, accountStatusFilter, roleFilter, statusFilter, normalizedQuery])
  const empTotalPages = Math.max(1, Math.ceil(filteredRows.length / EMP_PAGE_SIZE))
  const safeEmpPage = Math.min(empPage, empTotalPages)
  const pagedRows = filteredRows.slice((safeEmpPage - 1) * EMP_PAGE_SIZE, safeEmpPage * EMP_PAGE_SIZE)
  const hasFilters = Boolean(searchTerm.trim() || roleFilter || statusFilter || accountStatusFilter)

  function resetForm() {
    setEmployeeCode('')
    setFullName('')
    setEmail('')
    setPhone('')
    setGender('')
    setDateOfBirth('')
    setAddress('')
    setDeptSelect('')
    setDeptCustom('')
    setPosSelect('')
    setPosCustom('')
    setRole('')
    setSaveError('')
    setFieldErrors({})
  }

  function revealFormError() {
    requestAnimationFrame(() => {
      errorNoticeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    })
  }

  function handleRoleChange(nextRole: string) {
    setRole(nextRole)
    if (fieldErrors.role) setFieldErrors(prev => ({ ...prev, role: undefined }))
  }

  function resolveDepartmentValue(selectValue: string, customValue: string) {
    return (selectValue === CUSTOM_OPTION ? customValue : selectValue).trim() || null
  }

  function resolvePositionValue(selectValue: string, customValue: string) {
    return (selectValue === CUSTOM_OPTION ? customValue : selectValue).trim() || null
  }

  async function submitEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (lock.current || !canCreateEmployee) return
    const code = employeeCode.trim()
    const name = fullName.trim()
    const mail = email.trim()
    const cleanGender = gender.trim()
    const cleanAddress = address.trim()
    const cleanDept = resolveDepartmentValue(deptSelect, deptCustom)
    const cleanPos = resolvePositionValue(posSelect, posCustom)
    const assignableRoles = rolesQuery.data ?? []
    const nextErrors: EmployeeFieldErrors = {}
    if (!code) nextErrors.employeeCode = 'Vui lòng nhập mã nhân viên.'
    else if (code.length > 50 || !EMPLOYEE_CODE_REGEX.test(code)) {
      nextErrors.employeeCode = 'Mã nhân viên chỉ gồm chữ không dấu, số, dấu chấm/gạch ngang/gạch dưới và bắt đầu bằng chữ hoặc số (tối đa 50 ký tự).'
    }
    if (!name) nextErrors.fullName = 'Vui lòng nhập họ và tên.'
    else if (name.length > 180) nextErrors.fullName = 'Họ và tên tối đa 180 ký tự.'
    if (!mail) nextErrors.email = 'Vui lòng nhập email công việc.'
    else if (mail.length > 100) nextErrors.email = 'Email tối đa 100 ký tự.'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) nextErrors.email = 'Email chưa đúng định dạng.'
    const phoneErr = validatePhone(phone)
    if (phoneErr) nextErrors.phone = phoneErr
    if (cleanGender.length > 50) nextErrors.gender = 'Giới tính tối đa 50 ký tự.'
    const dobErr = validateDateOfBirth(dateOfBirth)
    if (dobErr) nextErrors.dateOfBirth = dobErr
    if (cleanAddress.length > 350) nextErrors.address = 'Địa chỉ tối đa 350 ký tự.'
    if (cleanDept && cleanDept.length > 150) nextErrors.department = 'Bộ phận tối đa 150 ký tự.'
    if (cleanPos && cleanPos.length > 150) nextErrors.position = 'Chức vụ tối đa 150 ký tự.'
    if (!role) nextErrors.role = 'Vui lòng chọn vai trò.'
    else if (assignableRoles.length > 0 && !assignableRoles.includes(role)) {
      nextErrors.role = 'Vai trò đã chọn không thuộc danh sách vai trò được phép phân công.'
    }
    if (Object.keys(nextErrors).length > 0) {
      const formEl = event.currentTarget
      setFieldErrors(nextErrors)
      setSaveError('Vui lòng kiểm tra các thông tin còn thiếu hoặc chưa hợp lệ bên dưới.')
      revealFormError()
      requestAnimationFrame(() => {
        formEl.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      })
      return
    }
    lock.current = true
    setSaving(true)
    setSaveError('')
    setFieldErrors({})
    try {
      const created = await apiRequest<EmployeeView>('/employees', {
        method: 'POST',
        body: {
          employeeCode: code,
          fullName: name,
          email: mail,
          phone: phone.trim() || null,
          gender: cleanGender || null,
          dateOfBirth: dateOfBirth.trim() || null,
          address: cleanAddress || null,
          department: cleanDept,
          position: cleanPos,
          role,
        },
      })
      setActionBanner({
        tone: 'success',
        title: 'Đã bổ sung nhân sự mới',
        message: `Đã tạo nhân viên ${created.fullName} (${created.employeeCode}) với vai trò ${roleLabels[role] ?? role}. Tên đăng nhập là ${created.email}; email kích hoạt tài khoản (hiệu lực 7 ngày) đã được đưa vào hàng đợi gửi.`,
      })
      setCreating(false)
      resetForm()
      employeesQuery.retry()
      query.retry()
    } catch (reason) {
      const text = apiErrorText(reason, 'Chưa tạo được tài khoản nhân viên.')
      if (reason instanceof ApiError) {
        if (reason.code === 'EMPLOYEE_EMAIL_EXISTS') setFieldErrors({ email: text })
        else if (reason.code === 'EMPLOYEE_CODE_EXISTS') setFieldErrors({ employeeCode: text })
        else if (reason.code === 'EMPLOYEE_ROLE_FORBIDDEN') setFieldErrors({ role: text })
      }
      setSaveError(text)
      revealFormError()
    } finally {
      lock.current = false
      setSaving(false)
    }
  }

  function openEditModal(emp: EmployeeView) {
    const org = resolveOrgSelectState(emp.department, emp.position)
    setEditingEmployee(emp)
    setEditFullName(emp.fullName)
    setEditEmail(emp.email)
    setEditPhone(emp.phone ?? '')
    setEditGender(emp.gender ?? '')
    setEditDateOfBirth(emp.dateOfBirth ?? '')
    setEditAddress(emp.address ?? '')
    setEditDeptSelect(org.deptSelect)
    setEditDeptCustom(org.deptCustom)
    setEditPosSelect(org.posSelect)
    setEditPosCustom(org.posCustom)
    setEditFieldErrors({})
    setEditError('')
  }

  async function submitEditEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editingEmployee || editBusy || !canUpdateEmployee) return
    const name = editFullName.trim()
    const mail = editEmail.trim()
    const cleanGender = editGender.trim()
    const cleanAddress = editAddress.trim()
    const cleanDept = resolveDepartmentValue(editDeptSelect, editDeptCustom)
    const cleanPos = resolvePositionValue(editPosSelect, editPosCustom)
    const nextErrors: EmployeeFieldErrors = {}
    if (!name) nextErrors.fullName = 'Vui lòng nhập họ và tên.'
    else if (name.length > 180) nextErrors.fullName = 'Họ và tên tối đa 180 ký tự.'
    if (!mail) nextErrors.email = 'Vui lòng nhập email công việc.'
    else if (mail.length > 100) nextErrors.email = 'Email tối đa 100 ký tự.'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) nextErrors.email = 'Email chưa đúng định dạng.'
    const phoneErr = validatePhone(editPhone)
    if (phoneErr) nextErrors.phone = phoneErr
    if (cleanGender.length > 50) nextErrors.gender = 'Giới tính tối đa 50 ký tự.'
    const dobErr = validateDateOfBirth(editDateOfBirth)
    if (dobErr) nextErrors.dateOfBirth = dobErr
    if (cleanAddress.length > 350) nextErrors.address = 'Địa chỉ tối đa 350 ký tự.'
    if (cleanDept && cleanDept.length > 150) nextErrors.department = 'Bộ phận tối đa 150 ký tự.'
    if (cleanPos && cleanPos.length > 150) nextErrors.position = 'Chức vụ tối đa 150 ký tự.'
    if (Object.keys(nextErrors).length > 0) {
      const formEl = event.currentTarget
      setEditFieldErrors(nextErrors)
      setEditError('Vui lòng kiểm tra các thông tin còn thiếu hoặc chưa hợp lệ bên dưới.')
      requestAnimationFrame(() => {
        formEl.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      })
      return
    }
    setEditBusy(true)
    setEditError('')
    setEditFieldErrors({})
    try {
      const updated = await apiRequest<EmployeeView>(`/employees/${encodeURIComponent(editingEmployee.employeeId)}`, {
        method: 'PUT',
        body: {
          fullName: name,
          email: mail,
          phone: editPhone.trim() || null,
          gender: cleanGender || null,
          dateOfBirth: editDateOfBirth.trim() || null,
          address: cleanAddress || null,
          department: cleanDept,
          position: cleanPos,
        },
      })
      setEditingEmployee(null)
      setActionBanner({
        tone: 'success',
        title: 'Đã cập nhật hồ sơ nhân viên',
        message: `Đã lưu thay đổi cho ${updated.fullName} (${updated.employeeCode}).`,
      })
      employeesQuery.retry()
      query.retry()
    } catch (reason) {
      const text = apiErrorText(reason, 'Chưa cập nhật được hồ sơ nhân viên.')
      if (reason instanceof ApiError && reason.code === 'EMPLOYEE_EMAIL_EXISTS') {
        setEditFieldErrors({ email: text })
      }
      setEditError(text)
    } finally {
      setEditBusy(false)
    }
  }

  async function submitInactivate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!inactivatingEmployee || inactivateBusy || !canChangeStatus) return
    const reason = inactivateReason.trim()
    if (!reason) {
      setInactivateError('Vui lòng nhập lý do vô hiệu hóa tài khoản nhân viên.')
      return
    }
    setInactivateBusy(true)
    setInactivateError('')
    try {
      await apiRequest<EmployeeView>(`/employees/${encodeURIComponent(inactivatingEmployee.employeeId)}/inactivate`, {
        method: 'POST',
        body: { reason },
      })
      const target = inactivatingEmployee
      setInactivatingEmployee(null)
      setInactivateReason('')
      setActionBanner({
        tone: 'success',
        title: 'Đã vô hiệu hóa tài khoản nhân viên',
        message: `Tài khoản ${target.fullName} (${target.employeeCode}) đã được chuyển sang trạng thái ngừng hoạt động.`,
      })
      employeesQuery.retry()
      query.retry()
    } catch (reasonErr) {
      setInactivateError(apiErrorText(reasonErr, 'Chưa thể vô hiệu hóa tài khoản nhân viên.'))
    } finally {
      setInactivateBusy(false)
    }
  }

  async function retryActivationEmail(emp: EmployeeView) {
    if (!canUpdateEmployee || retryingEmployeeId) return
    setRetryingEmployeeId(emp.employeeId)
    setActionBanner(null)
    try {
      await apiRequest<void>(`/employees/${encodeURIComponent(emp.employeeId)}/activation-email/retry`, {
        method: 'POST',
      })
      setActionBanner({
        tone: 'success',
        title: 'Đã yêu cầu gửi lại email kích hoạt',
        message: `Đã yêu cầu gửi lại email kích hoạt cho ${emp.fullName} (${emp.email}).`,
      })
    } catch (reasonErr) {
      setActionBanner({
        tone: 'error',
        title: 'Chưa gửi lại được email kích hoạt',
        message: apiErrorText(reasonErr, 'Chưa gửi lại được email kích hoạt. Vui lòng thử lại sau.'),
      })
    } finally {
      setRetryingEmployeeId(null)
    }
  }

  const createPositions = deptSelect && deptSelect !== CUSTOM_OPTION ? (departmentPositions[deptSelect] ?? []) : []
  const editPositions = editDeptSelect && editDeptSelect !== CUSTOM_OPTION ? (departmentPositions[editDeptSelect] ?? []) : []
  const showEmployeeActions = canUpdateEmployee || canChangeStatus
  const selectedRow = unifiedRows.find(row => (row.kind === 'employee' ? row.employee.userId : row.user.id) === selectedAccount)
  const detailEmployee = detailEmployeeId
    ? (employeesQuery.data ?? []).find(emp => emp.employeeId === detailEmployeeId) ?? null
    : null
  const hasIdentityData = !query.error && (query.data?.length ?? 0) > 0

  return (
    <AdminShell>
      <PageHeader
        title={selectedAccount ? selectedRow?.primaryName ?? 'Chi tiết tài khoản' : isAdmin ? 'Tài khoản và quyền truy cập' : 'Quản lý nhân viên'}
        description={selectedAccount ? selectedRow?.secondaryLine : ''}
        actions={
          selectedAccount ? <Button tone="secondary" onClick={() => setParams({})}>Về danh sách tài khoản</Button> : canCreateEmployee ? (
            <div className={styles.headerActions}>
              <Button
                tone="secondary"
                autoWidth
                onClick={() => setImportingExcel(true)}
              >
                Nhập Excel
              </Button>
              <Button
                autoWidth
                onClick={() => {
                  resetForm()
                  setCreating(true)
                }}
              >
                Thêm nhân viên
              </Button>
            </div>
          ) : undefined
        }
      />

      {actionBanner && (
        <Notice title={actionBanner.title} tone={actionBanner.tone}>
          {actionBanner.message}
        </Notice>
      )}

      {access.status === 'loading' && <Loading label="Đang kiểm tra quyền…" />}
      {access.status === 'error' && <Notice title="Chưa tải được quyền" tone="error">{access.error}</Notice>}
      {access.status === 'ready' && !allowed && (
        <Notice title="Chưa có quyền xem tài khoản" tone="warning">Liên hệ người quản trị phân quyền.</Notice>
      )}

      {allowed && selectedAccount && <AccountAccess key={`${selectedAccount}:${selectedRow?.status}:${selectedRow?.secondaryLine}`} userId={selectedAccount} roleLabels={roleLabels} actions={selectedRow?.kind === 'employee' && <>
        {canUpdateEmployee && <Button tone="secondary" onClick={() => openEditModal(selectedRow.employee)}>Chỉnh sửa hồ sơ nhân viên</Button>}
        {canChangeStatus && selectedRow.employee.status !== 'INACTIVE' && selectedRow.employee.userId !== access.userId && <Button tone="danger" onClick={() => { setInactivatingEmployee(selectedRow.employee); setInactivateReason(''); setInactivateError('') }}>Vô hiệu hóa tài khoản</Button>}
      </>} />}

      {allowed && !selectedAccount && (
        <section className={styles.listWorkspace} aria-label="Nhân sự và tài khoản">
            <div className={styles.filters}>
              <Field htmlFor="system-search" label="Tìm kiếm">
                <input
                  id="system-search"
                  type="search"
                  placeholder="Tìm mã NV, họ tên, email…"
                  value={searchTerm}
                  onChange={e => { setSearchTerm(e.target.value); setEmpPage(1) }}
                />
              </Field>
              {canListEmployees && (
                <Field htmlFor="system-role-filter" label="Vai trò">
                  <select id="system-role-filter" value={roleFilter} onChange={e => { setRoleFilter(e.target.value); setEmpPage(1) }}>
                    <option value="">Tất cả vai trò</option>
                    {activeFilterRoles
                      .filter(code => access.roles.includes('ADMIN') || code !== 'ADMIN')
                      .map(code => (
                        <option key={code} value={code}>{roleLabels[code] ?? code}</option>
                      ))}
                  </select>
                </Field>
              )}
              {(isAdmin || hasIdentityData) && (
                <Field htmlFor="account-status-filter" label="Trạng thái tài khoản">
                  <select id="account-status-filter" value={accountStatusFilter} onChange={e => { setAccountStatusFilter(e.target.value); setEmpPage(1) }}>
                    <option value="">Tất cả trạng thái</option>
                    <option value="ACTIVE">Đang hoạt động</option>
                    {!isAdmin && <option value="NOT_ACTIVATED">Chưa kích hoạt</option>}
                    <option value="LOCKED">Đã khóa</option>
                    <option value="DISABLED">Đã vô hiệu hóa</option>
                  </select>
                </Field>
              )}
              <Field htmlFor="system-status-filter" label="Trạng thái hồ sơ">
                <select id="system-status-filter" value={statusFilter} onChange={e => { setStatusFilter(e.target.value); setEmpPage(1) }}>
                  <option value="">Tất cả trạng thái</option>
                  {isAdmin && <option value="NO_PROFILE">Chưa có hồ sơ</option>}
                  <option value="ACTIVE">Đang hoạt động</option>
                  <option value="PENDING_ACTIVATION">Chờ kích hoạt</option>
                  <option value="INACTIVE">Đã vô hiệu hóa</option>
                </select>
              </Field>
              {hasFilters && (
                <div>
                  <Button tone="secondary" autoWidth onClick={() => { setSearchTerm(''); setRoleFilter(''); setStatusFilter(''); setAccountStatusFilter(''); setEmpPage(1) }}>
                    Xóa lọc
                  </Button>
                </div>
              )}
            </div>

            {!(query.loading || (canListEmployees && employeesQuery.loading)) && !query.error && !employeesQuery.error && (
              <div style={{ fontSize: 'var(--text-sm, 13px)', color: 'var(--ui-muted)', fontVariantNumeric: 'tabular-nums' }}>
                Hiển thị {filteredRows.length} / {unifiedRows.length} nhân sự
              </div>
            )}

            {(query.loading || (canListEmployees && employeesQuery.loading)) && <Loading label="Đang tải danh sách nhân sự…" />}
            {(query.error || employeesQuery.error) && (
              <Notice title="Không tải được danh sách nhân sự" tone="error">
                {(employeesQuery.error ?? query.error)?.message}{' '}
                <Button tone="secondary" size="compact" autoWidth onClick={() => { query.retry(); if (canListEmployees) employeesQuery.retry() }}>
                  Thử lại
                </Button>
              </Notice>
            )}
            {!query.loading && !(canListEmployees && employeesQuery.loading) && !query.error && !employeesQuery.error && filteredRows.length === 0 && (
              <Empty title={hasFilters ? 'Không tìm thấy nhân sự phù hợp' : 'Chưa có nhân sự nào trong danh sách'}>
                {hasFilters && (
                  <Button tone="secondary" size="compact" autoWidth onClick={() => { setSearchTerm(''); setRoleFilter(''); setStatusFilter(''); setAccountStatusFilter(''); setEmpPage(1) }}>
                    Xóa bộ lọc
                  </Button>
                )}
              </Empty>
            )}
            {!query.loading && !(canListEmployees && employeesQuery.loading) && !query.error && !employeesQuery.error && filteredRows.length > 0 && (
              <DataTable
                label="Danh sách nhân viên"
                headers={[
                  'Nhân viên',
                  'Vai trò',
                  'Bộ phận & chức vụ',
                  'Trạng thái hồ sơ',
                  'Trạng thái tài khoản',
                  ...(isAdmin ? ['Quyền truy cập'] : ['Thao tác']),
                ]}
              >
                {pagedRows.map(row => {
                  const st = accountStatus(row.status)
                  const rowUserId = row.kind === 'employee' ? row.employee.userId : row.user.id
                  const linkedAccount = usersById.get(rowUserId)
                  const accSt = resolveAccountStatusBadge(row.kind === 'employee' ? row.employee.status : null, linkedAccount?.status)
                  const isSelf = rowUserId === access.userId
                  const menuOpen = row.kind === 'employee' && openMenu?.id === row.employee.employeeId
                  const canRetryRow = row.kind === 'employee' && canUpdateEmployee && row.employee.status === 'PENDING_ACTIVATION'
                  const canInactivateRow = row.kind === 'employee' && canChangeStatus && row.employee.status !== 'INACTIVE' && !isSelf
                  const hasDropdownActions = row.kind === 'employee' && (canUpdateEmployee || canRetryRow || canInactivateRow)
                  return (
                    <tr key={row.key}>
                      <th scope="row">
                        <div className={styles.staffCell}>
                          <span className={styles.avatarSm} aria-hidden="true">
                            {employeeInitials(row.primaryName)}
                          </span>
                          <div className={styles.staffCellCopy}>
                            <span className={styles.staffName}>{row.primaryName}</span>
                            {row.kind === 'employee' ? (
                              <>
                                <small className={styles.employeeCode}>{row.employee.employeeCode}</small>
                                <span className={styles.employeeEmail}>{row.employee.email}</span>
                              </>
                            ) : row.secondaryLine && <span className={styles.employeeEmail}>{row.secondaryLine}</span>}
                          </div>
                        </div>
                      </th>
                      <td>{row.roleText}</td>
                      <td>
                        <span className={row.kind === 'account' ? styles.mutedText : undefined}>{row.orgText}</span>
                      </td>
                      <td>
                        {row.kind === 'employee' ? <Badge label={st.label} tone={st.tone} /> : <span className={styles.mutedText}>Chưa có hồ sơ</span>}
                      </td>
                      <td>
                        <Badge label={accSt.label} tone={accSt.tone} />
                      </td>
                      {isAdmin ? (
                        <td>
                          <Button tone="text" size="compact" autoWidth onClick={() => setParams({ account: rowUserId })}>
                            Xem tài khoản
                          </Button>
                        </td>
                      ) : (
                        <td>
                          {row.kind === 'employee' ? (
                            <div className={styles.rowActions} data-emp-menu>
                              <Button
                                tone="secondary"
                                size="compact"
                                autoWidth
                                onClick={() => {
                                  setOpenMenu(null)
                                  setDetailEmployeeId(row.employee.employeeId)
                                }}
                              >
                                Chi tiết
                              </Button>
                              {showEmployeeActions && hasDropdownActions && (
                                <>
                                  <button
                                    type="button"
                                    className={styles.menuTrigger}
                                    aria-label={`Thao tác khác cho ${row.employee.fullName}`}
                                    aria-haspopup="menu"
                                    aria-expanded={menuOpen}
                                    onClick={event => {
                                      if (menuOpen) {
                                        setOpenMenu(null)
                                        return
                                      }
                                      const rect = event.currentTarget.getBoundingClientRect()
                                      setOpenMenu({
                                        id: row.employee.employeeId,
                                        top: Math.min(rect.bottom + 4, window.innerHeight - 160),
                                        right: Math.max(12, window.innerWidth - rect.right),
                                      })
                                    }}
                                  >
                                    <Icon name="moreHorizontal" size={16} />
                                  </button>
                                  {menuOpen && openMenu && (
                                    <div
                                      className={styles.dropdownMenuFixed}
                                      style={{ top: `${openMenu.top}px`, right: `${openMenu.right}px` }}
                                      role="menu"
                                      aria-label={`Thao tác cho ${row.employee.fullName}`}
                                    >
                                      {canUpdateEmployee && (
                                        <button
                                          type="button"
                                          role="menuitem"
                                          className={styles.dropdownItem}
                                          onClick={() => {
                                            setOpenMenu(null)
                                            openEditModal(row.employee)
                                          }}
                                        >
                                          Sửa thông tin
                                        </button>
                                      )}
                                      {canRetryRow && (
                                        <button
                                          type="button"
                                          role="menuitem"
                                          className={styles.dropdownItem}
                                          disabled={Boolean(retryingEmployeeId)}
                                          onClick={() => {
                                            setOpenMenu(null)
                                            void retryActivationEmail(row.employee)
                                          }}
                                        >
                                          {retryingEmployeeId === row.employee.employeeId ? 'Đang gửi lại email…' : 'Gửi lại email kích hoạt'}
                                        </button>
                                      )}
                                      {canInactivateRow && (
                                        <button
                                          type="button"
                                          role="menuitem"
                                          className={`${styles.dropdownItem} ${styles.dropdownItemDanger}`}
                                          onClick={() => {
                                            setOpenMenu(null)
                                            setInactivatingEmployee(row.employee)
                                            setInactivateReason('')
                                            setInactivateError('')
                                          }}
                                        >
                                          Vô hiệu hóa
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          ) : (
                            <span className={styles.mutedText}>—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  )
                })}
              </DataTable>
            )}
            {filteredRows.length > EMP_PAGE_SIZE && (
              <div className={styles.pagination}>
                <span>
                  Hiển thị {(safeEmpPage - 1) * EMP_PAGE_SIZE + 1}–{Math.min(safeEmpPage * EMP_PAGE_SIZE, filteredRows.length)} / {filteredRows.length} nhân viên
                </span>
                <div className={styles.paginationControls}>
                  <Button tone="secondary" size="compact" autoWidth disabled={safeEmpPage <= 1} onClick={() => setEmpPage(p => Math.max(1, p - 1))}>
                    Trang trước
                  </Button>
                  <span>Trang {safeEmpPage} / {empTotalPages}</span>
                  <Button tone="secondary" size="compact" autoWidth disabled={safeEmpPage >= empTotalPages} onClick={() => setEmpPage(p => Math.min(empTotalPages, p + 1))}>
                    Trang sau
                  </Button>
                </div>
              </div>
            )}
        </section>
      )}

      {creating && canCreateEmployee && (
        <Modal
          variant="drawer"
          large
          busy={saving}
          protectChanges={Boolean(employeeCode || fullName || email || phone || gender || dateOfBirth || address || deptSelect || deptCustom || posSelect || posCustom || role)}
          title="Thêm nhân viên mới"
          description="Liên kết kích hoạt có hiệu lực 7 ngày."
          onClose={() => setCreating(false)}
          footer={
            <>
              <Button tone="secondary" disabled={saving} data-overlay-dismiss onClick={() => setCreating(false)}>
                Hủy
              </Button>
              <Button type="submit" form="create-employee-form" busy={saving} disabled={saving || rolesQuery.loading}>
                {saving ? 'Đang tạo…' : 'Tạo nhân viên'}
              </Button>
            </>
          }
        >
          <form id="create-employee-form" noValidate onSubmit={submitEmployee} className={styles.employeeForm}>
            {saveError && (
              <div ref={errorNoticeRef} className={styles.formMessage}>
                <Notice title="Chưa tạo được nhân viên" tone="error">{saveError}</Notice>
              </div>
            )}

            <h3 className={styles.formHeading}>Thông tin cá nhân</h3>
            <Field htmlFor="emp-name" label="Họ và tên *" error={fieldErrors.fullName}>
              <input
                id="emp-name"
                required
                maxLength={180}
                value={fullName}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.fullName)}
                onChange={e => {
                  setFullName(e.target.value)
                  if (fieldErrors.fullName) setFieldErrors(prev => ({ ...prev, fullName: undefined }))
                }}
              />
            </Field>
            <Field htmlFor="emp-phone" label="Số điện thoại" error={fieldErrors.phone}>
              <input
                id="emp-phone"
                type="tel"
                maxLength={30}
                value={phone}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.phone)}
                onChange={e => {
                  setPhone(e.target.value)
                  if (fieldErrors.phone) setFieldErrors(prev => ({ ...prev, phone: undefined }))
                }}
              />
            </Field>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(11rem, 1fr))', gap: '12px' }}>
              <Field htmlFor="emp-dob" label="Ngày sinh" error={fieldErrors.dateOfBirth}>
                <input
                  id="emp-dob"
                  type="date"
                  value={dateOfBirth}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.dateOfBirth)}
                  onChange={e => {
                    setDateOfBirth(e.target.value)
                    if (fieldErrors.dateOfBirth) setFieldErrors(prev => ({ ...prev, dateOfBirth: undefined }))
                  }}
                />
              </Field>
              <Field htmlFor="emp-gender" label="Giới tính" error={fieldErrors.gender}>
                <select id="emp-gender" value={gender} disabled={saving} onChange={e => setGender(e.target.value)}>
                  <option value="">Chưa chọn</option>
                  <option value="MALE">Nam</option>
                  <option value="FEMALE">Nữ</option>
                  <option value="OTHER">Khác</option>
                </select>
              </Field>
            </div>
            <Field htmlFor="emp-address" label="Địa chỉ" error={fieldErrors.address}>
              <input
                id="emp-address"
                maxLength={350}
                value={address}
                disabled={saving}
                placeholder="Số nhà, đường, quận/huyện, tỉnh/thành…"
                onChange={e => {
                  setAddress(e.target.value)
                  if (fieldErrors.address) setFieldErrors(prev => ({ ...prev, address: undefined }))
                }}
              />
            </Field>

            <h3 className={styles.formHeading}>Thông tin công việc</h3>
            <Field htmlFor="emp-code" label="Mã nhân viên *" hint="Chữ không dấu, số, dấu chấm/gạch ngang/dưới (tối đa 50 ký tự)." error={fieldErrors.employeeCode}>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <input
                  id="emp-code"
                  required
                  maxLength={50}
                  value={employeeCode}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.employeeCode)}
                  style={{ flex: 1 }}
                  onChange={e => {
                    setEmployeeCode(e.target.value)
                    if (fieldErrors.employeeCode) setFieldErrors(prev => ({ ...prev, employeeCode: undefined }))
                  }}
                />
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  disabled={saving}
                  onClick={() => {
                    setEmployeeCode(suggestEmployeeCode(role, employeesQuery.data ?? []))
                    if (fieldErrors.employeeCode) setFieldErrors(prev => ({ ...prev, employeeCode: undefined }))
                  }}
                >
                  Gợi ý mã
                </Button>
              </div>
            </Field>
            <Field htmlFor="emp-role" label="Vai trò *" error={fieldErrors.role}>
              <select
                id="emp-role"
                required
                value={role}
                disabled={saving || rolesQuery.loading}
                aria-invalid={Boolean(fieldErrors.role)}
                onChange={e => handleRoleChange(e.target.value)}
              >
                <option value="">{rolesQuery.loading ? 'Đang tải vai trò…' : 'Chọn vai trò'}</option>
                {(rolesQuery.data ?? []).filter(item => item !== 'PASSENGER' && item !== 'POS').map(item => (
                  <option key={item} value={item}>
                    {roleLabels[item] ?? item}
                  </option>
                ))}
              </select>
            </Field>
            <Field htmlFor="emp-dept" label="Bộ phận" error={fieldErrors.department}>
              <select
                id="emp-dept"
                value={deptSelect}
                disabled={saving}
                onChange={e => {
                  const next = e.target.value
                  setDeptSelect(next)
                  if (next !== CUSTOM_OPTION) setDeptCustom('')
                  const nextList = departmentPositions[next] ?? []
                  if (posSelect && posSelect !== CUSTOM_OPTION && !nextList.includes(posSelect)) {
                    setPosSelect('')
                  }
                }}
              >
                <option value="">Chưa chọn bộ phận</option>
                {(isAdmin ? departmentList : hrDepartmentList).map(item => (
                  <option key={item} value={item}>{item}</option>
                ))}
                <option value={CUSTOM_OPTION}>Khác (nhập tay)</option>
              </select>
            </Field>
            {deptSelect === CUSTOM_OPTION && (
              <Field htmlFor="emp-dept-custom" label="Tên bộ phận khác" error={fieldErrors.department}>
                <input
                  id="emp-dept-custom"
                  maxLength={150}
                  value={deptCustom}
                  disabled={saving}
                  placeholder="Nhập tên bộ phận"
                  onChange={e => setDeptCustom(e.target.value)}
                />
              </Field>
            )}
            <Field htmlFor="emp-pos" label="Chức vụ" error={fieldErrors.position}>
              <select
                id="emp-pos"
                value={posSelect}
                disabled={saving}
                onChange={e => {
                  const next = e.target.value
                  setPosSelect(next)
                  if (next !== CUSTOM_OPTION) setPosCustom('')
                }}
              >
                <option value="">Chưa chọn chức vụ</option>
                {createPositions.map(item => (
                  <option key={item} value={item}>{item}</option>
                ))}
                <option value={CUSTOM_OPTION}>Khác (nhập tay)</option>
              </select>
            </Field>
            {posSelect === CUSTOM_OPTION && (
              <Field htmlFor="emp-pos-custom" label="Tên chức vụ khác" error={fieldErrors.position}>
                <input
                  id="emp-pos-custom"
                  maxLength={150}
                  value={posCustom}
                  disabled={saving}
                  placeholder="Nhập tên chức vụ"
                  onChange={e => setPosCustom(e.target.value)}
                />
              </Field>
            )}

            <h3 className={styles.formHeading}>Tài khoản đăng nhập</h3>
            <div className={styles.detailSpanFull}>
              <Field htmlFor="emp-email" label="Email đăng nhập *" hint="Nhân viên sẽ nhận email kích hoạt tài khoản sau khi tạo hồ sơ." error={fieldErrors.email}>
                <input
                  id="emp-email"
                  type="email"
                  required
                  maxLength={100}
                  value={email}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.email)}
                  onChange={e => {
                    setEmail(e.target.value)
                    if (fieldErrors.email) setFieldErrors(prev => ({ ...prev, email: undefined }))
                  }}
                />
              </Field>
            </div>
          </form>
        </Modal>
      )}

      {editingEmployee && canUpdateEmployee && (
        <Modal
          variant="drawer"
          large
          busy={editBusy}
          protectChanges={
            editFullName !== editingEmployee.fullName ||
            editEmail !== editingEmployee.email ||
            editPhone !== (editingEmployee.phone ?? '') ||
            editGender !== (editingEmployee.gender ?? '') ||
            editDateOfBirth !== (editingEmployee.dateOfBirth ?? '') ||
            editAddress !== (editingEmployee.address ?? '') ||
            resolveDepartmentValue(editDeptSelect, editDeptCustom) !== (editingEmployee.department ?? null) ||
            resolvePositionValue(editPosSelect, editPosCustom) !== (editingEmployee.position ?? null)
          }
          title={`Cập nhật hồ sơ · ${editingEmployee.employeeCode}`}
          description={
            editingEmployee.status === 'PENDING_ACTIVATION'
              ? 'Nếu đổi email khi tài khoản đang chờ kích hoạt, hệ thống sẽ tạo lại email kích hoạt mới (hiệu lực 7 ngày).'
              : 'Mã nhân viên và vai trò không thay đổi tại biểu mẫu này.'
          }
          onClose={() => { if (!editBusy) setEditingEmployee(null) }}
          footer={
            <>
              <Button tone="secondary" disabled={editBusy} data-overlay-dismiss onClick={() => setEditingEmployee(null)}>
                Hủy
              </Button>
              <Button type="submit" form="edit-employee-form" busy={editBusy} disabled={editBusy}>
                {editBusy ? 'Đang lưu…' : 'Lưu thay đổi'}
              </Button>
            </>
          }
        >
          <form id="edit-employee-form" noValidate onSubmit={submitEditEmployee} className={styles.employeeForm}>
            {editError && <div className={styles.formMessage}><Notice title="Chưa cập nhật được nhân viên" tone="error">{editError}</Notice></div>}

            <h3 className={styles.formHeading}>Thông tin cá nhân</h3>
            <Field htmlFor="edit-emp-name" label="Họ và tên *" error={editFieldErrors.fullName}>
              <input
                id="edit-emp-name"
                required
                maxLength={180}
                value={editFullName}
                disabled={editBusy}
                aria-invalid={Boolean(editFieldErrors.fullName)}
                onChange={e => {
                  setEditFullName(e.target.value)
                  if (editFieldErrors.fullName) setEditFieldErrors(prev => ({ ...prev, fullName: undefined }))
                }}
              />
            </Field>
            <Field htmlFor="edit-emp-phone" label="Số điện thoại" error={editFieldErrors.phone}>
              <input
                id="edit-emp-phone"
                type="tel"
                maxLength={30}
                value={editPhone}
                disabled={editBusy}
                aria-invalid={Boolean(editFieldErrors.phone)}
                onChange={e => {
                  setEditPhone(e.target.value)
                  if (editFieldErrors.phone) setEditFieldErrors(prev => ({ ...prev, phone: undefined }))
                }}
              />
            </Field>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(11rem, 1fr))', gap: '12px' }}>
              <Field htmlFor="edit-emp-dob" label="Ngày sinh" error={editFieldErrors.dateOfBirth}>
                <input
                  id="edit-emp-dob"
                  type="date"
                  value={editDateOfBirth}
                  disabled={editBusy}
                  aria-invalid={Boolean(editFieldErrors.dateOfBirth)}
                  onChange={e => {
                    setEditDateOfBirth(e.target.value)
                    if (editFieldErrors.dateOfBirth) setEditFieldErrors(prev => ({ ...prev, dateOfBirth: undefined }))
                  }}
                />
              </Field>
              <Field htmlFor="edit-emp-gender" label="Giới tính" error={editFieldErrors.gender}>
                <select id="edit-emp-gender" value={editGender} disabled={editBusy} onChange={e => setEditGender(e.target.value)}>
                  <option value="">Chưa chọn</option>
                  <option value="MALE">Nam</option>
                  <option value="FEMALE">Nữ</option>
                  <option value="OTHER">Khác</option>
                </select>
              </Field>
            </div>
            <Field htmlFor="edit-emp-address" label="Địa chỉ" error={editFieldErrors.address}>
              <input id="edit-emp-address" maxLength={350} value={editAddress} disabled={editBusy} placeholder="Số nhà, đường, quận/huyện, tỉnh/thành…" onChange={e => setEditAddress(e.target.value)} />
            </Field>

            <h3 className={styles.formHeading}>Thông tin công việc</h3>
            <div className={styles.readonlyStrip}>
              <span>Mã nhân viên: <strong>{editingEmployee.employeeCode}</strong></span>
              <span>Vai trò: <strong>{editingEmployee.roles.map(r => roleLabels[r] ?? r).join(', ') || 'Chưa phân vai trò'}</strong></span>
            </div>
            <Field htmlFor="edit-emp-dept" label="Bộ phận" error={editFieldErrors.department}>
              <select
                id="edit-emp-dept"
                value={editDeptSelect}
                disabled={editBusy}
                onChange={e => {
                  const next = e.target.value
                  setEditDeptSelect(next)
                  if (next !== CUSTOM_OPTION) setEditDeptCustom('')
                  const nextList = departmentPositions[next] ?? []
                  if (editPosSelect && editPosSelect !== CUSTOM_OPTION && !nextList.includes(editPosSelect)) {
                    setEditPosSelect('')
                  }
                }}
              >
                <option value="">Chưa chọn bộ phận</option>
                {(isAdmin ? departmentList : hrDepartmentList).map(item => (
                  <option key={item} value={item}>{item}</option>
                ))}
                <option value={CUSTOM_OPTION}>Khác (nhập tay)</option>
              </select>
            </Field>
            {editDeptSelect === CUSTOM_OPTION && (
              <Field htmlFor="edit-emp-dept-custom" label="Tên bộ phận khác" error={editFieldErrors.department}>
                <input
                  id="edit-emp-dept-custom"
                  maxLength={150}
                  value={editDeptCustom}
                  disabled={editBusy}
                  placeholder="Nhập tên bộ phận"
                  onChange={e => setEditDeptCustom(e.target.value)}
                />
              </Field>
            )}
            <Field htmlFor="edit-emp-pos" label="Chức vụ" error={editFieldErrors.position}>
              <select
                id="edit-emp-pos"
                value={editPosSelect}
                disabled={editBusy}
                onChange={e => {
                  const next = e.target.value
                  setEditPosSelect(next)
                  if (next !== CUSTOM_OPTION) setEditPosCustom('')
                }}
              >
                <option value="">Chưa chọn chức vụ</option>
                {editPositions.map(item => (
                  <option key={item} value={item}>{item}</option>
                ))}
                <option value={CUSTOM_OPTION}>Khác (nhập tay)</option>
              </select>
            </Field>
            {editPosSelect === CUSTOM_OPTION && (
              <Field htmlFor="edit-emp-pos-custom" label="Tên chức vụ khác" error={editFieldErrors.position}>
                <input
                  id="edit-emp-pos-custom"
                  maxLength={150}
                  value={editPosCustom}
                  disabled={editBusy}
                  placeholder="Nhập tên chức vụ"
                  onChange={e => setEditPosCustom(e.target.value)}
                />
              </Field>
            )}

            <h3 className={styles.formHeading}>Tài khoản đăng nhập</h3>
            <div className={styles.detailSpanFull}>
              <Field
                htmlFor="edit-emp-email"
                label="Email đăng nhập *"
                hint={editEmail.trim() !== editingEmployee.email ? 'Thay đổi email có thể thay đổi tên đăng nhập của nhân viên.' : undefined}
                error={editFieldErrors.email}
              >
                <input
                  id="edit-emp-email"
                  type="email"
                  required
                  maxLength={100}
                  value={editEmail}
                  disabled={editBusy}
                  aria-invalid={Boolean(editFieldErrors.email)}
                  onChange={e => {
                    setEditEmail(e.target.value)
                    if (editFieldErrors.email) setEditFieldErrors(prev => ({ ...prev, email: undefined }))
                  }}
                />
              </Field>
            </div>
          </form>
        </Modal>
      )}

      {inactivatingEmployee && canChangeStatus && (
        <Modal
          busy={inactivateBusy}
          title={`Vô hiệu hóa nhân viên · ${inactivatingEmployee.employeeCode}`}
          description={`${inactivatingEmployee.fullName} (${inactivatingEmployee.employeeCode})`}
          onClose={() => { if (!inactivateBusy) setInactivatingEmployee(null) }}
          footer={
            <>
              <Button tone="secondary" disabled={inactivateBusy} data-overlay-dismiss onClick={() => setInactivatingEmployee(null)}>
                Hủy
              </Button>
              <Button type="submit" form="inactivate-employee-form" tone="danger" busy={inactivateBusy} disabled={inactivateBusy}>
                {inactivateBusy ? 'Đang xử lý…' : 'Xác nhận vô hiệu hóa'}
              </Button>
            </>
          }
        >
          <form id="inactivate-employee-form" noValidate onSubmit={submitInactivate} style={{ display: 'grid', gap: '12px' }}>
            <Notice title="Lưu ý trước khi vô hiệu hóa" tone="warning">
              Nhân viên sẽ không thể đăng nhập. Các phân công chưa khởi hành có thể bị gỡ và ảnh hưởng đến phương án nhân sự.
            </Notice>
            {inactivateError && <Notice title="Không thể vô hiệu hóa" tone="error">{inactivateError}</Notice>}
            <Field htmlFor="inactivate-reason" label="Lý do vô hiệu hóa *" hint="Tối đa 500 ký tự.">
              <textarea
                id="inactivate-reason"
                required
                rows={3}
                maxLength={500}
                disabled={inactivateBusy}
                value={inactivateReason}
                onChange={e => {
                  setInactivateReason(e.target.value)
                  if (inactivateError) setInactivateError('')
                }}
              />
            </Field>
          </form>
        </Modal>
      )}
      {detailEmployee && !isAdmin && (
        <EmployeeDetailDrawer
          employee={detailEmployee}
          linkedAccount={usersById.get(detailEmployee.userId)}
          canUpdate={canUpdateEmployee}
          canChangeStatus={canChangeStatus}
          isSelf={detailEmployee.userId === access.userId}
          retryingActivation={retryingEmployeeId === detailEmployee.employeeId}
          onClose={() => setDetailEmployeeId(null)}
          onEdit={openEditModal}
          onRetryActivation={emp => void retryActivationEmail(emp)}
          onInactivate={emp => {
            setInactivatingEmployee(emp)
            setInactivateReason('')
            setInactivateError('')
          }}
        />
      )}
      {importingExcel && canCreateEmployee && (
        <EmployeeImportModal
          onClose={() => setImportingExcel(false)}
          onImported={count => {
            setActionBanner({
              tone: 'success',
              title: 'Đã nhập danh sách nhân sự từ Excel',
              message: `Đã tạo thành công ${count} hồ sơ nhân sự mới.`,
            })
            employeesQuery.retry()
            query.retry()
          }}
        />
      )}
    </AdminShell>
  )
}
