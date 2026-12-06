import { useCallback, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { useSessionAccess } from '@/shared/auth'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, PageHeader } from '@/shared/ui'
import { EmployeeAvatar } from '@/shared/ui/EmployeeAvatar'
import { HrPagination } from '@/shared/ui/HrPagination'
import { AdminShell } from '@/shared/ui/admin-shell'
import { useLocation, useSearchParams } from 'react-router'
import { workspaceFromPathname } from '@/shared/routing'
import { AccountAccess } from './AccountAccess'
import { EmployeeDetailDrawer } from './EmployeeDetailDrawer'
import { EmployeeImportModal } from './EmployeeImportModal'
import styles from './Employees.module.css'

import {
  roleLabels,
  activeFilterRoles,
  CUSTOM_OPTION,
  departmentPositions,
  departmentList,
  EMPLOYEE_CODE_REGEX,
  accountStatus,
  resolveAccountStatusBadge,
  validateDateOfBirth,
  validatePhone,
  suggestEmployeeCode,
  resolveOrgSelectState,
  type UserLookup,
  isInternalEmployee,
  sameEmployeeFields,
  validEmployeeOrganization,
  type EmployeeProfileInput,
  type EmployeeProfileOption,
  type EmployeeView,
  type UnifiedStaffRow,
  type EmployeeFieldErrors,
} from './employee-model'

const EMP_PAGE_SIZE_OPTIONS = [10, 20, 50] as const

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

function useEmployeeRows(employeeRecords: EmployeeView[] | null, accountRecords: UserLookup[] | null, admin: boolean) {
  return useMemo<UnifiedStaffRow[]>(() => {
    const employees = (employeeRecords ?? []).filter(employee => admin || isInternalEmployee(employee))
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
    if (!admin) return empRows
    const accountRows: UnifiedStaffRow[] = (accountRecords ?? [])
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
  }, [employeeRecords, accountRecords, admin])
}

export function EmployeesPage() {
  const access = useSessionAccess()
  const { pathname } = useLocation()
  return <EmployeeWorkspace key={`${access.userId}:${workspaceFromPathname(pathname)}`} />
}

function EmployeeWorkspace() {
  const access = useSessionAccess()
  const { pathname } = useLocation()
  const [params, setParams] = useSearchParams()
  const isAdmin = workspaceFromPathname(pathname) === 'admin'
    || (workspaceFromPathname(pathname) !== 'hr' && access.roles.includes('ADMIN'))
  const selectedAccount = isAdmin ? params.get('account') : null
  const [accountStatusFilter, setAccountStatusFilter] = useState('')
  const allowed = access.has('USER_READ')
  const isHrOrAdmin = access.roles.includes(isAdmin ? 'ADMIN' : 'HR_MANAGER')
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
  const currentSession = useRef(false)
  useLayoutEffect(() => {
    currentSession.current = true
    return () => { currentSession.current = false }
  }, [])
  const [pendingVerification, setPendingVerification] = useState<{ verify: () => Promise<EmployeeView>; confirm: (employee: EmployeeView) => void } | null>(null)
  const [checkingWrite, setCheckingWrite] = useState(false)
  const verificationError = 'Chưa xác minh được kết quả. Đối chiếu hồ sơ trước khi gửi lại.'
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

  // Retry activation email & detail drawer state
  const [retryingEmployeeId, setRetryingEmployeeId] = useState<string | null>(null)
  const [detailEmployeeId, setDetailEmployeeId] = useState<string | null>(null)
  const [empPage, setEmpPage] = useState(1)
  const [empPageSize, setEmpPageSize] = useState<number>(10)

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
      if (!Array.isArray(batch) || batch.some(item => !item?.employeeId || !item.userId || typeof item.employeeCode !== 'string'
        || typeof item.fullName !== 'string' || typeof item.email !== 'string' || !Array.isArray(item.roles)
        || item.roles.some(code => typeof code !== 'string'))) throw new ApiError('Không đọc được hồ sơ nhân viên.', 502)
      employees.push(...batch)
      if (batch.length < 100) return employees
    }
  }, [canListEmployees])

  const loadRoles = useCallback(async (signal: AbortSignal) => {
    if (!canCreateEmployee) return [] as string[]
    const roles = await apiRequest<string[]>('/employees/assignable-roles', { signal })
    if (!Array.isArray(roles) || roles.some(item => typeof item !== 'string' || !item)) throw new ApiError('Danh mục vai trò chưa hợp lệ.', 502)
    return [...new Set(roles)].filter(item => item !== 'PASSENGER' && item !== 'POS')
  }, [canCreateEmployee])

  const query = useReadQuery(`system-users:${access.userId}:${allowed}`, loadUsers)
  const employeesQuery = useReadQuery(`system-employees:${access.userId}:${canListEmployees}`, loadEmployees)
  const rolesQuery = useReadQuery(`system-assignable-roles:${access.userId}:${canCreateEmployee}`, loadRoles)

  const needsOrg = !isAdmin && (creating || Boolean(editingEmployee)) && (canListEmployees || canCreateEmployee)
  const loadOrg = useCallback(async (signal: AbortSignal): Promise<EmployeeProfileOption[]> => {
    if (!needsOrg) return []
    const options = await apiRequest<EmployeeProfileOption[]>('/employees/profile-options', { signal })
    if (!Array.isArray(options) || options.some(item => !item || !item.role || !item.department || !item.position
      || [item.role, item.department, item.position].some(value => typeof value !== 'string'))) throw new ApiError('Danh mục bộ phận và chức vụ chưa hợp lệ.', 502)
    return options
  }, [needsOrg])
  const profileQuery = useReadQuery(`employee-profile-options:${needsOrg}`, loadOrg)
  const assignableRoles = rolesQuery.stale ? [] : rolesQuery.data ?? []
  const canSubmitRole = !rolesQuery.stale && assignableRoles.includes(role)
  const createOrg = (profileQuery.data ?? []).filter(option => option.role === role)
  const editOrg = (profileQuery.data ?? []).filter(option => editingEmployee?.roles.includes(option.role))
  const canManageRecord = (employee: EmployeeView) => isAdmin || (!employeesQuery.stale && isInternalEmployee(employee)
    && employeesQuery.data?.some(item => item.employeeId === employee.employeeId && item.userId === employee.userId && isInternalEmployee(item)))
  const normalizedQuery = searchTerm.trim().toLocaleLowerCase('vi')

  const usersById = useMemo(() => {
    const map = new Map<string, UserLookup>()
    for (const user of query.data ?? []) map.set(user.id, user)
    return map
  }, [query.data])

  const unifiedRows = useEmployeeRows(employeesQuery.data, query.data, isAdmin)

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
  const empTotalPages = Math.max(1, Math.ceil(filteredRows.length / empPageSize))
  const safeEmpPage = Math.min(empPage, empTotalPages)
  const pagedRows = filteredRows.slice((safeEmpPage - 1) * empPageSize, safeEmpPage * empPageSize)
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
    if (!isAdmin) { setDeptSelect(''); setPosSelect('') }
    if (fieldErrors.role) setFieldErrors(prev => ({ ...prev, role: undefined }))
  }

  function resolveDepartmentValue(selectValue: string, customValue: string) {
    return (selectValue === CUSTOM_OPTION ? customValue : selectValue).trim() || null
  }

  function resolvePositionValue(selectValue: string, customValue: string) {
    return (selectValue === CUSTOM_OPTION ? customValue : selectValue).trim() || null
  }

  async function readEmployee(employeeId: string, userId?: string) {
    const employee = await apiRequest<EmployeeView>(`/employees/${encodeURIComponent(employeeId)}`)
    if (employee?.employeeId !== employeeId || !employee.userId || (userId && employee.userId !== userId)
      || typeof employee.fullName !== 'string' || typeof employee.email !== 'string'
      || !Array.isArray(employee.roles) || (!isAdmin && !isInternalEmployee(employee))) throw new ApiError(verificationError, 502)
    return employee
  }

  async function runProfileWrite(
    write: () => Promise<EmployeeView>,
    verify: (saved?: EmployeeView) => Promise<EmployeeView>,
    confirm: (employee: EmployeeView) => void,
  ) {
    if (!currentSession.current) throw new ApiError('Phiên đăng nhập đã thay đổi.', 401)
    let saved: EmployeeView | undefined
    try {
      saved = await write()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) setPendingVerification({ verify: () => verify(), confirm })
      throw cause
    }
    try {
      confirm(await verify(saved))
    } catch {
      setPendingVerification({ verify: () => verify(), confirm })
      throw new ApiError(verificationError, 502)
    }
  }

  async function checkProfileWrite() {
    if (!pendingVerification || lock.current || !canListEmployees) return
    lock.current = true
    setCheckingWrite(true)
    try {
      const verified = await pendingVerification.verify()
      pendingVerification.confirm(verified)
      setPendingVerification(null)
    } catch {
      setSaveError(verificationError)
      setEditError(verificationError)
      setInactivateError(verificationError)
      setActionBanner({ tone: 'error', title: 'Kết quả chưa xác minh', message: verificationError })
    } finally {
      lock.current = false
      setCheckingWrite(false)
    }
  }

  function ensureCurrentProfile(target: EmployeeView, current: EmployeeView) {
    if (!sameEmployeeFields(current, target) || current.status !== target.status
      || JSON.stringify([...current.roles].sort()) !== JSON.stringify([...target.roles].sort())) {
      employeesQuery.retry()
      throw new ApiError('Hồ sơ vừa thay đổi. Hãy mở lại bản mới trước khi lưu.', 409)
    }
  }

  async function submitEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (lock.current || pendingVerification || !canCreateEmployee) return
    const code = employeeCode.trim()
    const name = fullName.trim()
    const mail = email.trim()
    const cleanGender = gender.trim()
    const cleanAddress = address.trim()
    const cleanDept = resolveDepartmentValue(deptSelect, deptCustom)
    const cleanPos = resolvePositionValue(posSelect, posCustom)
    const nextErrors: EmployeeFieldErrors = {}
    if (!code) nextErrors.employeeCode = 'Vui lòng nhập mã nhân viên.'
    else if (code.length > 50 || !EMPLOYEE_CODE_REGEX.test(code)) {
      nextErrors.employeeCode = 'Mã nhân viên chỉ gồm chữ không dấu, số, dấu chấm/gạch ngang/gạch dưới và bắt đầu bằng chữ hoặc số (tối đa 50 ký tự).'
    }
    if (!name) nextErrors.fullName = 'Vui lòng nhập họ và tên.'
    else if (name.length > 180) nextErrors.fullName = 'Họ và tên tối đa 180 ký tự.'
    if (!mail) nextErrors.email = 'Vui lòng nhập email công việc.'
    else if (mail.length > 100) nextErrors.email = 'Email tối đa 100 ký tự.'
    else if (!/^[^\s@]+@[^\s@]+$/.test(mail)) nextErrors.email = 'Email chưa đúng định dạng.'
    const phoneErr = validatePhone(phone)
    if (phoneErr) nextErrors.phone = phoneErr
    if (cleanGender.length > 50) nextErrors.gender = 'Giới tính tối đa 50 ký tự.'
    const dobErr = validateDateOfBirth(dateOfBirth)
    if (dobErr) nextErrors.dateOfBirth = dobErr
    if (cleanAddress.length > 350) nextErrors.address = 'Địa chỉ tối đa 350 ký tự.'
    if (cleanDept && cleanDept.length > 150) nextErrors.department = 'Bộ phận tối đa 150 ký tự.'
    if (cleanPos && cleanPos.length > 150) nextErrors.position = 'Chức vụ tối đa 150 ký tự.'
    if (!role) nextErrors.role = 'Vui lòng chọn vai trò.'
    else if (!canSubmitRole) {
      nextErrors.role = 'Vai trò đã chọn không thuộc danh sách vai trò được phép phân công.'
    }
    if (!isAdmin && (cleanDept || cleanPos) && (profileQuery.stale || !validEmployeeOrganization(createOrg, cleanDept, cleanPos))) {
      nextErrors.position = 'Chọn cặp bộ phận và chức vụ được phép từ danh mục mới nhất.'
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
      const allowedRoles = await loadRoles(new AbortController().signal)
      if (!allowedRoles.includes(role)) throw new ApiError('', 403, 'EMPLOYEE_ROLE_FORBIDDEN')
      const body = {
        employeeCode: code, fullName: name, email: mail, phone: phone.trim() || null,
        gender: cleanGender || null, dateOfBirth: dateOfBirth.trim() || null, address: cleanAddress || null,
        department: cleanDept, position: cleanPos, role,
      }
      const matches = (employee: EmployeeView) => employee.employeeCode.toUpperCase() === code.toUpperCase()
        && sameEmployeeFields(employee, body) && employee.roles.includes(role)
      await runProfileWrite(() => apiRequest<EmployeeView>('/employees', { method: 'POST', body }), async saved => {
        if (saved && (!saved.employeeId || !saved.userId || !Array.isArray(saved.roles) || !matches(saved))) throw new ApiError(verificationError, 502)
        const scoped = saved ?? (await loadEmployees(new AbortController().signal)).find(item => matches(item))
        if (!scoped) throw new ApiError(verificationError, 502)
        const latest = await readEmployee(scoped.employeeId, scoped.userId)
        if (!matches(latest)) throw new ApiError(verificationError, 502)
        return latest
      }, created => {
        setActionBanner({
          tone: 'success',
          title: 'Đã bổ sung nhân sự mới',
          message: created.status === 'PENDING_ACTIVATION'
            ? `${created.fullName} (${created.employeeCode}) đang chờ kích hoạt. Yêu cầu gửi email đã vào hàng đợi.`
            : `Đã xác minh hồ sơ ${created.fullName} (${created.employeeCode}).`,
        })
        setCreating(false)
        resetForm()
        employeesQuery.retry()
        query.retry()
      })
    } catch (reason) {
      const text = apiErrorText(reason, 'Chưa tạo được tài khoản nhân viên.')
      if (reason instanceof ApiError) {
        if (reason.code === 'EMPLOYEE_EMAIL_EXISTS') setFieldErrors({ email: text })
        else if (reason.code === 'EMPLOYEE_CODE_EXISTS') setFieldErrors({ employeeCode: text })
        else if (reason.code === 'EMPLOYEE_ROLE_FORBIDDEN') {
          setFieldErrors({ role: text })
          rolesQuery.retry()
        } else if (reason.code === 'EMPLOYEE_PROFILE_OPTION_INVALID') {
          setFieldErrors({ position: text })
          profileQuery.retry()
        }
      }
      setSaveError(text)
      revealFormError()
    } finally {
      lock.current = false
      setSaving(false)
    }
  }

  function openEditModal(emp: EmployeeView) {
    if (!canManageRecord(emp) || pendingVerification) return
    const org = isAdmin ? resolveOrgSelectState(emp.department, emp.position) : {
      deptSelect: emp.department ?? '', posSelect: emp.position ?? '', deptCustom: '', posCustom: '',
    }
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
    if (!editingEmployee || lock.current || pendingVerification || !canUpdateEmployee || !canManageRecord(editingEmployee)) return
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
    else if (!/^[^\s@]+@[^\s@]+$/.test(mail)) nextErrors.email = 'Email chưa đúng định dạng.'
    const phoneErr = validatePhone(editPhone)
    if (phoneErr) nextErrors.phone = phoneErr
    if (cleanGender.length > 50) nextErrors.gender = 'Giới tính tối đa 50 ký tự.'
    const dobErr = validateDateOfBirth(editDateOfBirth)
    if (dobErr) nextErrors.dateOfBirth = dobErr
    if (cleanAddress.length > 350) nextErrors.address = 'Địa chỉ tối đa 350 ký tự.'
    if (cleanDept && cleanDept.length > 150) nextErrors.department = 'Bộ phận tối đa 150 ký tự.'
    if (cleanPos && cleanPos.length > 150) nextErrors.position = 'Chức vụ tối đa 150 ký tự.'
    const orgChanged = cleanDept !== (editingEmployee.department ?? null) || cleanPos !== (editingEmployee.position ?? null)
    if (!isAdmin && orgChanged && (cleanDept || cleanPos) && (profileQuery.stale || !validEmployeeOrganization(editOrg, cleanDept, cleanPos))) {
      nextErrors.position = 'Chọn cặp bộ phận và chức vụ được phép từ danh mục mới nhất.'
    }
    if (Object.keys(nextErrors).length > 0) {
      const formEl = event.currentTarget
      setEditFieldErrors(nextErrors)
      setEditError('Vui lòng kiểm tra các thông tin còn thiếu hoặc chưa hợp lệ bên dưới.')
      requestAnimationFrame(() => {
        formEl.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      })
      return
    }
    lock.current = true
    setEditBusy(true)
    setEditError('')
    setEditFieldErrors({})
    try {
      const target = editingEmployee
      const current = await readEmployee(target.employeeId, target.userId)
      ensureCurrentProfile(target, current)
      const body: EmployeeProfileInput = {
        fullName: name, email: mail, phone: editPhone.trim() || null,
        gender: cleanGender || null, dateOfBirth: editDateOfBirth.trim() || null,
        address: cleanAddress || null, department: cleanDept, position: cleanPos,
      }
      const path = `/employees/${encodeURIComponent(target.employeeId)}`
      await runProfileWrite(() => apiRequest<EmployeeView>(path, { method: 'PUT', body }), async saved => {
        const matches = (record: EmployeeView) => record?.employeeId === target.employeeId && record.userId === target.userId
          && sameEmployeeFields(record, body)
        if (saved && !matches(saved)) throw new ApiError(verificationError, 502)
        const latest = await readEmployee(target.employeeId, target.userId)
        if (!matches(latest)) throw new ApiError(verificationError, 502)
        return latest
      }, updated => {
        setEditingEmployee(null)
        setActionBanner({ tone: 'success', title: 'Đã cập nhật hồ sơ nhân viên', message: `Đã đối chiếu hồ sơ ${updated.fullName} (${updated.employeeCode}).` })
        employeesQuery.retry()
        query.retry()
      })
    } catch (reason) {
      const text = apiErrorText(reason, 'Chưa cập nhật được hồ sơ nhân viên.')
      if (reason instanceof ApiError && reason.code === 'EMPLOYEE_EMAIL_EXISTS') {
        setEditFieldErrors({ email: text })
      } else if (reason instanceof ApiError && reason.code === 'EMPLOYEE_PROFILE_OPTION_INVALID') {
        setEditFieldErrors({ position: text })
        profileQuery.retry()
      }
      setEditError(text)
    } finally {
      lock.current = false
      setEditBusy(false)
    }
  }

  async function submitInactivate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!inactivatingEmployee || lock.current || pendingVerification || !canChangeStatus || !canManageRecord(inactivatingEmployee) || inactivatingEmployee.userId === access.userId) return
    const reason = inactivateReason.trim()
    if (!reason || reason.length > 500) {
      setInactivateError('Nhập lý do vô hiệu hóa từ 1 đến 500 ký tự.')
      return
    }
    lock.current = true
    setInactivateBusy(true)
    setInactivateError('')
    try {
      const target = inactivatingEmployee
      ensureCurrentProfile(target, await readEmployee(target.employeeId, target.userId))
      const path = `/employees/${encodeURIComponent(target.employeeId)}/inactivate`
      await runProfileWrite(() => apiRequest<EmployeeView>(path, { method: 'POST', body: { reason } }), async saved => {
        if (saved && (saved.employeeId !== target.employeeId || saved.userId !== target.userId || saved.status !== 'INACTIVE')) throw new ApiError(verificationError, 502)
        const latest = await readEmployee(target.employeeId, target.userId)
        if (latest.status !== 'INACTIVE') throw new ApiError(verificationError, 502)
        return latest
      }, latest => {
        setInactivatingEmployee(null)
        setInactivateReason('')
        setActionBanner({ tone: 'success', title: 'Đã ngừng hoạt động hồ sơ', message: `Đã đối chiếu hồ sơ ${latest.fullName} (${latest.employeeCode}).` })
        employeesQuery.retry()
        query.retry()
      })
    } catch (reasonErr) {
      setInactivateError(apiErrorText(reasonErr, 'Chưa thể vô hiệu hóa tài khoản nhân viên.'))
    } finally {
      lock.current = false
      setInactivateBusy(false)
    }
  }

  async function retryActivationEmail(emp: EmployeeView) {
    if (!canUpdateEmployee || lock.current || pendingVerification || retryingEmployeeId || !canManageRecord(emp) || emp.status !== 'PENDING_ACTIVATION') return
    lock.current = true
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
        message: mutationOutcomeUnknown(reasonErr) ? 'Chưa xác minh được yêu cầu gửi email. Kiểm tra trạng thái hồ sơ trước khi gửi lại.' : apiErrorText(reasonErr, 'Chưa gửi lại được email kích hoạt.'),
      })
    } finally {
      employeesQuery.retry()
      query.retry()
      lock.current = false
      setRetryingEmployeeId(null)
    }
  }

  const departments = [...new Set(createOrg.map(option => option.department))]
  const editDepartments = [...new Set([...editOrg.map(option => option.department), editingEmployee?.department ?? ''].filter(Boolean))]
  const createPositions = isAdmin ? (departmentPositions[deptSelect] ?? [])
    : [...new Set(createOrg.filter(option => option.department === deptSelect).map(option => option.position))]
  const editPositions = isAdmin ? (departmentPositions[editDeptSelect] ?? []) : [...new Set([
    ...editOrg.filter(option => option.department === editDeptSelect).map(option => option.position),
    editingEmployee?.department === editDeptSelect ? editingEmployee?.position ?? '' : '',
  ].filter(Boolean))]
  const verifyButton = pendingVerification && <Button autoWidth busy={checkingWrite} onClick={() => void checkProfileWrite()}>Đối chiếu kết quả</Button>
  const profileNotice = !isAdmin && profileQuery.stale && <div className={styles.formMessage}>
    {profileQuery.error ? <Notice title="Chưa tải được bộ phận và chức vụ" tone="warning">
      <p>Có thể lưu hồ sơ mà không đổi cặp bộ phận và chức vụ.</p>
      <Button tone="secondary" onClick={profileQuery.retry}>Tải lại danh mục</Button>
    </Notice> : <Loading label="Đang tải bộ phận và chức vụ…" />}
  </div>
  const selectedRow = unifiedRows.find(row => (row.kind === 'employee' ? row.employee.userId : row.user.id) === selectedAccount)
  const detailEmployee = detailEmployeeId
    ? (employeesQuery.data ?? []).find(emp => emp.employeeId === detailEmployeeId && (isAdmin || isInternalEmployee(emp))) ?? null
    : null
  const hasIdentityData = !query.stale && (query.data?.length ?? 0) > 0
  const listLoading = employeesQuery.loading || (isAdmin || Boolean(accountStatusFilter)) && query.loading
  const listError = employeesQuery.error ?? (isAdmin || accountStatusFilter ? query.error : null)

  return (
    <AdminShell>
      <PageHeader
        title={selectedAccount ? selectedRow?.primaryName ?? 'Chi tiết tài khoản' : isAdmin ? 'Tài khoản và phân quyền' : 'Quản lý nhân viên'}
        description={selectedAccount ? selectedRow?.secondaryLine : isAdmin ? 'Quản lý tài khoản đăng nhập, vai trò hệ thống và trạng thái truy cập.' : ''}
        actions={
          selectedAccount ? <Button tone="secondary" onClick={() => setParams({})}>Về danh sách tài khoản</Button> : canCreateEmployee ? (
            <div className={styles.headerActions}>
              <Button
                tone="secondary"
                autoWidth
                disabled={Boolean(pendingVerification)}
                onClick={() => setImportingExcel(true)}
              >
                Nhập Excel
              </Button>
              <Button
                autoWidth
                disabled={Boolean(pendingVerification)}
                onClick={() => {
                  resetForm()
                  setCreating(true)
                }}
              >
                {isAdmin ? 'Tạo tài khoản nhân viên' : 'Thêm nhân viên'}
              </Button>
            </div>
          ) : undefined
        }
      />

      {pendingVerification && !creating && !editingEmployee && !inactivatingEmployee &&
        <Notice title="Cần đối chiếu thao tác nhân sự" tone="warning"><p>{verificationError}</p>{verifyButton}</Notice>}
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
              <Field htmlFor="system-search" label="Tìm nhân viên">
                <input
                  id="system-search"
                  type="search"
                  placeholder="Tên, mã nhân viên hoặc email"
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

            {!listLoading && !listError && (
              <div style={{ fontSize: 'var(--text-sm, 13px)', color: 'var(--ui-muted)', fontVariantNumeric: 'tabular-nums' }}>
                Hiển thị {filteredRows.length} / {unifiedRows.length} nhân sự
              </div>
            )}

            {listLoading && <Loading label="Đang tải danh sách nhân sự…" />}
            {listError && (
              <Notice title="Không tải được danh sách nhân sự" tone="error">
                {listError.message}{' '}
                <Button tone="secondary" size="compact" autoWidth onClick={() => { query.retry(); if (canListEmployees) employeesQuery.retry() }}>
                  Thử lại
                </Button>
              </Notice>
            )}
            {!listLoading && !listError && filteredRows.length === 0 && (
              <Empty title={hasFilters ? 'Không tìm thấy nhân sự phù hợp' : 'Chưa có nhân sự nào trong danh sách'}>
                {hasFilters && (
                  <Button tone="secondary" size="compact" autoWidth onClick={() => { setSearchTerm(''); setRoleFilter(''); setStatusFilter(''); setAccountStatusFilter(''); setEmpPage(1) }}>
                    Xóa bộ lọc
                  </Button>
                )}
              </Empty>
            )}
            {!listLoading && !listError && filteredRows.length > 0 && (
              isAdmin ? (
                <DataTable
                  label="Danh sách tài khoản và phân quyền"
                  headers={[
                    'Nhân viên',
                    'Tài khoản',
                    'Vai trò',
                    'Trạng thái',
                    'Thao tác',
                  ]}
                >
                  {pagedRows.map(row => {
                    const rowUserId = row.kind === 'employee' ? row.employee.userId : row.user.id
                    const linkedAccount = usersById.get(rowUserId)
                    const accSt = resolveAccountStatusBadge(row.kind === 'employee' ? row.employee.status : null, linkedAccount?.status)
                    const profileSt = row.kind === 'employee' ? accountStatus(row.employee.status) : null
                    const visibleRoles = row.roleCodes.slice(0, 2)
                    const extraRoleCount = Math.max(0, row.roleCodes.length - visibleRoles.length)
                    const accountLogin = linkedAccount?.username || (row.kind === 'employee' ? row.employee.email : row.user.username)
                    return (
                      <tr key={row.key}>
                        <th scope="row">
                          <div className={styles.staffCellRow}>
                            <EmployeeAvatar name={row.primaryName} userId={rowUserId} size="sm" />
                            <div className={styles.staffCellCopy}>
                              <span className={styles.staffName}>{row.primaryName}</span>
                              <small className={styles.employeeCode}>
                                {row.kind === 'employee'
                                  ? [row.employee.employeeCode, row.employee.department].filter(Boolean).join(' · ')
                                  : 'Chưa lập hồ sơ nhân viên'}
                              </small>
                            </div>
                          </div>
                        </th>
                        <td>
                          <div className={styles.staffCellCopy}>
                            <span className={styles.accountLogin}>{accountLogin}</span>
                            {row.kind === 'employee' && row.employee.email !== accountLogin && (
                              <span className={styles.employeeEmail}>{row.employee.email}</span>
                            )}
                          </div>
                        </td>
                        <td>
                          {row.roleCodes.length > 0 ? (
                            <div className={styles.roleBadges} title={row.roleText}>
                              {visibleRoles.map(code => (
                                <span key={code} className={styles.roleChip}>
                                  {roleLabels[code] ?? code}
                                </span>
                              ))}
                              {extraRoleCount > 0 && (
                                <span className={styles.roleChipMuted}>+{extraRoleCount}</span>
                              )}
                            </div>
                          ) : (
                            <span className={styles.mutedText}>Chưa phân vai trò</span>
                          )}
                        </td>
                        <td>
                          <div className={styles.statusCell}>
                            <Badge label={accSt.label} tone={accSt.tone} />
                            {profileSt && profileSt.label !== accSt.label && (
                              <span className={styles.statusNote}>Hồ sơ: {profileSt.label}</span>
                            )}
                          </div>
                        </td>
                        <td>
                          <Button tone="secondary" size="compact" autoWidth onClick={() => setParams({ account: rowUserId })}>
                            Quản lý quyền
                          </Button>
                        </td>
                      </tr>
                    )
                  })}
                </DataTable>
              ) : (
                <DataTable
                  label="Danh sách nhân viên"
                  headers={['Nhân viên', 'Mã nhân viên', 'Chức vụ hoặc vai trò', 'Bộ phận', 'Trạng thái hồ sơ', 'Chi tiết']}
                >
                  {pagedRows.map(row => {
                    if (row.kind !== 'employee') return null
                    const emp = row.employee
                    const profile = accountStatus(emp.status)
                    return (
                      <tr key={row.key}>
                        <th scope="row">
                          <div className={styles.staffCellRow}>
                            <EmployeeAvatar name={emp.fullName} userId={emp.userId} size="sm" />
                            <div className={styles.staffCellCopy}>
                              <span className={styles.staffName}>{emp.fullName}</span>
                            </div>
                          </div>
                        </th>
                        <td>{emp.employeeCode}</td>
                        <td>{emp.position || row.roleText}</td>
                        <td>
                          <span className={emp.department ? undefined : styles.mutedText}>
                            {emp.department || 'Chưa cập nhật'}
                          </span>
                        </td>
                        <td>
                          <div className={styles.statusCell}>
                            <Badge label={profile.label} tone={profile.tone} />
                          </div>
                        </td>
                        <td>
                          <Button
                            tone="secondary"
                            size="compact"
                            autoWidth
                            onClick={() => setDetailEmployeeId(emp.employeeId)}
                          >
                            Chi tiết
                          </Button>
                        </td>
                      </tr>
                    )
                  })}
                </DataTable>
              )
            )}
            {!listLoading && !listError && filteredRows.length > 0 && (
              <HrPagination
                page={safeEmpPage}
                pageSize={empPageSize}
                totalItems={filteredRows.length}
                pageSizeOptions={EMP_PAGE_SIZE_OPTIONS}
                itemLabel="nhân viên"
                ariaLabel="Phân trang danh sách nhân viên"
                onPageChange={setEmpPage}
                onPageSizeChange={size => {
                  setEmpPageSize(size)
                  setEmpPage(1)
                }}
              />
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
              {verifyButton || <Button type="submit" form="create-employee-form" busy={saving} disabled={saving || !canSubmitRole}>
                {saving ? 'Đang tạo…' : 'Tạo nhân viên'}
              </Button>}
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
                disabled={saving || rolesQuery.stale || Boolean(pendingVerification)}
                aria-invalid={Boolean(fieldErrors.role)}
                onChange={e => handleRoleChange(e.target.value)}
              >
                <option value="">{rolesQuery.loading || rolesQuery.refreshing ? 'Đang xác minh vai trò…' : 'Chọn vai trò'}</option>
                {role && !assignableRoles.includes(role) && <option value={role} disabled>{roleLabels[role] ?? 'Vai trò đã chọn'} · Chưa xác minh</option>}
                {assignableRoles.map(item => (
                  <option key={item} value={item}>
                    {roleLabels[item] ?? item}
                  </option>
                ))}
              </select>
            </Field>
            {rolesQuery.error ? <div className={styles.formMessage}><Notice title="Chưa xác minh quyền cấp vai trò" tone="error">
              <Button tone="secondary" onClick={rolesQuery.retry}>Tải lại vai trò</Button>
            </Notice></div> : !rolesQuery.stale && !assignableRoles.length ? <div className={styles.formMessage}><Notice title="Không có vai trò được phép cấp" tone="warning">
              <Button tone="secondary" onClick={rolesQuery.retry}>Tải lại vai trò</Button>
            </Notice></div> : null}
            {profileNotice}
            <Field htmlFor="emp-dept" label="Bộ phận" error={fieldErrors.department}>
              <select
                id="emp-dept"
                value={deptSelect}
                disabled={saving || (!isAdmin && (!role || profileQuery.stale))}
                onChange={e => {
                  const next = e.target.value
                  setDeptSelect(next)
                  if (next !== CUSTOM_OPTION) setDeptCustom('')
                  const nextList = isAdmin ? departmentPositions[next] ?? [] : createOrg.filter(option => option.department === next).map(option => option.position)
                  if (posSelect && posSelect !== CUSTOM_OPTION && !nextList.includes(posSelect)) {
                    setPosSelect('')
                  }
                }}
              >
                <option value="">Chưa chọn bộ phận</option>
                {(isAdmin ? departmentList : departments).map(item => (
                  <option key={item} value={item}>{item}</option>
                ))}
                {isAdmin && <option value={CUSTOM_OPTION}>Khác (nhập tay)</option>}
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
                disabled={saving || (!isAdmin && (!deptSelect || profileQuery.stale))}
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
                {isAdmin && <option value={CUSTOM_OPTION}>Khác (nhập tay)</option>}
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
              {verifyButton || <Button type="submit" form="edit-employee-form" busy={editBusy} disabled={editBusy || !canManageRecord(editingEmployee)}>
                {editBusy ? 'Đang lưu…' : 'Lưu thay đổi'}
              </Button>}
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
            {profileNotice}
            <Field htmlFor="edit-emp-dept" label="Bộ phận" error={editFieldErrors.department}>
              <select
                id="edit-emp-dept"
                value={editDeptSelect}
                disabled={editBusy || (!isAdmin && profileQuery.stale)}
                onChange={e => {
                  const next = e.target.value
                  setEditDeptSelect(next)
                  if (next !== CUSTOM_OPTION) setEditDeptCustom('')
                  const nextList = isAdmin ? departmentPositions[next] ?? [] : editOrg.filter(option => option.department === next).map(option => option.position)
                  if (editPosSelect && editPosSelect !== CUSTOM_OPTION && !nextList.includes(editPosSelect)) {
                    setEditPosSelect('')
                  }
                }}
              >
                <option value="">Chưa chọn bộ phận</option>
                {(isAdmin ? departmentList : editDepartments).map(item => (
                  <option key={item} value={item}>{item}</option>
                ))}
                {isAdmin && <option value={CUSTOM_OPTION}>Khác (nhập tay)</option>}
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
                disabled={editBusy || (!isAdmin && (!editDeptSelect || profileQuery.stale))}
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
                {isAdmin && <option value={CUSTOM_OPTION}>Khác (nhập tay)</option>}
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
              {verifyButton || <Button type="submit" form="inactivate-employee-form" tone="danger" busy={inactivateBusy} disabled={inactivateBusy || !canManageRecord(inactivatingEmployee)}>
                {inactivateBusy ? 'Đang xử lý…' : 'Xác nhận vô hiệu hóa'}
              </Button>}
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
          linkedAccount={query.stale ? undefined : usersById.get(detailEmployee.userId)}
          canUpdate={canUpdateEmployee && Boolean(canManageRecord(detailEmployee)) && !pendingVerification}
          canChangeStatus={canChangeStatus && Boolean(canManageRecord(detailEmployee)) && !pendingVerification}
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
      {importingExcel && canCreateEmployee && !pendingVerification && (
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
