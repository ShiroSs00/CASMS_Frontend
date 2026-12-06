import { useCallback, useMemo, useRef, useState, type FormEvent } from 'react'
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
  EMPLOYEE_CODE_REGEX,
  accountStatus,
  resolveAccountStatusBadge,
  resolveUnifiedEmployeeStatus,
  validateDateOfBirth,
  validatePhone,
  suggestEmployeeCode,
  type UserLookup,
  type EmployeeView,
  type UnifiedStaffRow,
  type EmployeeFieldErrors,
} from './employee-model'
import {
  canAccessEmployeeProfileOptions,
  employeeProfileOptionsQueryKey,
  getEmployeeProfileOptions,
  type EmployeeProfileOption,
} from './employee-profile-api'
import {
  buildEmployeeCreateBody,
  buildEmployeeUpdateBody,
  getDepartmentsForRoles,
  getPositionsForDepartment,
  isHistoricalProfileOutsideCatalog,
  reconcileProfileOnRoleChange,
  validateAssignableRoleSelection,
  validateProfilePairSelection,
  verifyEmployeeMutationResponse,
  type EmployeeProfilePair,
} from './employee-profile-model'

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

export function EmployeesPage() {
  const access = useSessionAccess()
  const { pathname } = useLocation()
  const [params, setParams] = useSearchParams()
  const isAdmin = workspaceFromPathname(pathname) === 'admin'
    || (workspaceFromPathname(pathname) !== 'hr' && access.roles.includes('ADMIN'))
  const selectedAccount = isAdmin ? params.get('account') : null
  const [accountStatusFilter, setAccountStatusFilter] = useState('')
  const allowed = access.has('USER_READ')
  const isHrOrAdmin = access.roles.includes('ADMIN') || access.roles.includes('HR_MANAGER')
  const canCreateEmployee = access.canDo('USER_CREATE') && isHrOrAdmin
  const canUpdateEmployee = access.canDo('USER_UPDATE') && isHrOrAdmin
  const canChangeStatus = access.canDo('USER_STATUS_CHANGE') && isHrOrAdmin
  const canListEmployees = allowed && isHrOrAdmin
  const canLoadProfileOptions = canAccessEmployeeProfileOptions(access)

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
  const [posSelect, setPosSelect] = useState('')
  const [role, setRole] = useState('')
  const [roleChangeNotice, setRoleChangeNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveErrorCode, setSaveErrorCode] = useState<string | undefined>(undefined)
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
  const [editPosSelect, setEditPosSelect] = useState('')
  const [editProfileChanged, setEditProfileChanged] = useState(false)
  const [editFieldErrors, setEditFieldErrors] = useState<EmployeeFieldErrors>({})
  const [editError, setEditError] = useState('')
  const [editErrorCode, setEditErrorCode] = useState<string | undefined>(undefined)
  const [editBusy, setEditBusy] = useState(false)
  const editLock = useRef(false)
  const editErrorNoticeRef = useRef<HTMLDivElement | null>(null)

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
      employees.push(...batch)
      if (batch.length < 100) return employees
    }
  }, [canListEmployees])

  const loadRoles = useCallback(async (signal: AbortSignal) => {
    if (!canCreateEmployee) return [] as string[]
    return apiRequest<string[]>('/employees/assignable-roles', { signal })
  }, [canCreateEmployee])

  const loadProfileOptions = useCallback(async (signal: AbortSignal) => {
    if (!canLoadProfileOptions) return [] as EmployeeProfileOption[]
    return getEmployeeProfileOptions(signal)
  }, [canLoadProfileOptions])

  const query = useReadQuery(`system-users:${access.userId}:${allowed}`, loadUsers)
  const employeesQuery = useReadQuery(`system-employees:${access.userId}:${canListEmployees}`, loadEmployees)
  const rolesQuery = useReadQuery(`system-assignable-roles:${access.userId}:${canCreateEmployee}`, loadRoles)
  const profileOptionsQuery = useReadQuery(
    employeeProfileOptionsQueryKey(access.userId, canLoadProfileOptions),
    loadProfileOptions,
  )

  const profileOptions = useMemo(() => profileOptionsQuery.data ?? [], [profileOptionsQuery.data])
  const profileOptionsReady = !profileOptionsQuery.loading && !profileOptionsQuery.error

  const normalizedQuery = searchTerm.trim().toLocaleLowerCase('vi')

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
  const duplicateFullNames = useMemo(() => {
    const counts = new Map<string, number>()
    for (const emp of employeesQuery.data ?? []) {
      const norm = emp.fullName.trim().toLocaleLowerCase('vi')
      counts.set(norm, (counts.get(norm) ?? 0) + 1)
    }
    const dups = new Set<string>()
    for (const [name, count] of counts) {
      if (count > 1) dups.add(name)
    }
    return dups
  }, [employeesQuery.data])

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
    setPosSelect('')
    setRole('')
    setRoleChangeNotice('')
    setSaveError('')
    setSaveErrorCode(undefined)
    setFieldErrors({})
  }

  function revealFormError() {
    requestAnimationFrame(() => {
      errorNoticeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    })
  }

  function revealEditError() {
    requestAnimationFrame(() => {
      editErrorNoticeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    })
  }

  function handleRoleChange(nextRole: string) {
    const reconciled = reconcileProfileOnRoleChange(profileOptions, nextRole, deptSelect, posSelect)
    setRole(nextRole)
    setDeptSelect(reconciled.department)
    setPosSelect(reconciled.position)
    setRoleChangeNotice(
      reconciled.cleared
        ? 'Đã xóa lựa chọn bộ phận hoặc chức vụ trước đó do không còn phù hợp với vai trò mới.'
        : '',
    )
    if (fieldErrors.role || fieldErrors.department || fieldErrors.position) {
      setFieldErrors(prev => ({ ...prev, role: undefined, department: undefined, position: undefined }))
    }
  }

  function handleCreateDepartmentChange(nextDept: string) {
    setDeptSelect(nextDept)
    setRoleChangeNotice('')
    if (!nextDept) {
      setPosSelect('')
    } else {
      const nextPositions = getPositionsForDepartment(profileOptions, [role], nextDept)
      if (posSelect && !nextPositions.includes(posSelect)) {
        setPosSelect('')
      }
    }
    if (fieldErrors.department || fieldErrors.position) {
      setFieldErrors(prev => ({ ...prev, department: undefined, position: undefined }))
    }
  }

  function handleCreatePositionChange(nextPos: string) {
    setPosSelect(nextPos)
    setRoleChangeNotice('')
    if (fieldErrors.position) {
      setFieldErrors(prev => ({ ...prev, position: undefined }))
    }
  }

  async function submitEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (lock.current || !canCreateEmployee) return
    const code = employeeCode.trim()
    const name = fullName.trim()
    const mail = email.trim()
    const cleanGender = gender.trim()
    const cleanAddress = address.trim()
    const selectedDept = deptSelect || null
    const selectedPos = posSelect || null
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
    if (rolesQuery.error) {
      nextErrors.role = 'Chưa tải được danh sách vai trò được phép phân công. Vui lòng tải lại.'
    } else {
      const roleErr = validateAssignableRoleSelection(role, assignableRoles)
      if (roleErr) nextErrors.role = roleErr
    }
    if (selectedDept || selectedPos) {
      if (profileOptionsQuery.loading || profileOptionsQuery.error) {
        nextErrors.department = 'Danh mục bộ phận và chức vụ chưa sẵn sàng. Vui lòng tải lại danh mục hoặc để trống cả hai trường.'
      } else if (!nextErrors.role) {
        const pairErrors = validateProfilePairSelection(profileOptions, [role], selectedDept, selectedPos)
        if (pairErrors.department) nextErrors.department = pairErrors.department
        if (pairErrors.position) nextErrors.position = pairErrors.position
      }
    }
    if (Object.keys(nextErrors).length > 0) {
      const formEl = event.currentTarget
      setFieldErrors(nextErrors)
      setSaveError('Vui lòng kiểm tra các thông tin còn thiếu hoặc chưa hợp lệ bên dưới.')
      setSaveErrorCode(undefined)
      revealFormError()
      requestAnimationFrame(() => {
        formEl.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      })
      return
    }
    const payload = buildEmployeeCreateBody({
      employeeCode: code,
      fullName: name,
      email: mail,
      phone,
      gender: cleanGender,
      dateOfBirth,
      address: cleanAddress,
      department: selectedDept,
      position: selectedPos,
      role,
    })
    lock.current = true
    setSaving(true)
    setSaveError('')
    setSaveErrorCode(undefined)
    setFieldErrors({})
    try {
      const rawCreated = await apiRequest<EmployeeView>('/employees', {
        method: 'POST',
        body: payload,
      })
      const created = verifyEmployeeMutationResponse(rawCreated, {
        fullName: payload.fullName,
        email: payload.email,
        role: payload.role,
        department: payload.department,
        position: payload.position,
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
        setSaveErrorCode(reason.code)
        if (reason.code === 'EMPLOYEE_EMAIL_EXISTS') setFieldErrors({ email: text })
        else if (reason.code === 'EMPLOYEE_CODE_EXISTS') setFieldErrors({ employeeCode: text })
        else if (reason.code === 'EMPLOYEE_ROLE_FORBIDDEN') setFieldErrors({ role: text })
        else if (reason.code === 'EMPLOYEE_PROFILE_OPTION_INVALID') {
          setFieldErrors({ department: text, position: text })
        }
      } else {
        setSaveErrorCode(undefined)
      }
      setSaveError(text)
      revealFormError()
    } finally {
      lock.current = false
      setSaving(false)
    }
  }

  function openEditModal(emp: EmployeeView) {
    setEditingEmployee(emp)
    setEditFullName(emp.fullName)
    setEditEmail(emp.email)
    setEditPhone(emp.phone ?? '')
    setEditGender(emp.gender ?? '')
    setEditDateOfBirth(emp.dateOfBirth ?? '')
    setEditAddress(emp.address ?? '')
    setEditDeptSelect('')
    setEditPosSelect('')
    setEditProfileChanged(false)
    setEditFieldErrors({})
    setEditError('')
    setEditErrorCode(undefined)
  }

  function handleEditDepartmentChange(nextDept: string) {
    if (!editingEmployee) return
    setEditProfileChanged(true)
    setEditDeptSelect(nextDept)
    if (!nextDept) {
      setEditPosSelect('')
    } else {
      const currentPos = editProfileChanged ? editPosSelect : (editingEmployee.position ?? '')
      const nextPositions = getPositionsForDepartment(profileOptions, editingEmployee.roles, nextDept)
      setEditPosSelect(currentPos && nextPositions.includes(currentPos) ? currentPos : '')
    }
    if (editFieldErrors.department || editFieldErrors.position) {
      setEditFieldErrors(prev => ({ ...prev, department: undefined, position: undefined }))
    }
  }

  function handleEditPositionChange(nextPos: string) {
    if (!editingEmployee) return
    const currentDept = editProfileChanged ? editDeptSelect : (editingEmployee.department ?? '')
    setEditProfileChanged(true)
    setEditDeptSelect(currentDept)
    setEditPosSelect(nextPos)
    if (editFieldErrors.position) {
      setEditFieldErrors(prev => ({ ...prev, position: undefined }))
    }
  }

  async function submitEditEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editingEmployee || editLock.current || editBusy || !canUpdateEmployee) return
    const name = editFullName.trim()
    const mail = editEmail.trim()
    const cleanGender = editGender.trim()
    const cleanAddress = editAddress.trim()
    const originalProfile: EmployeeProfilePair = {
      department: editingEmployee.department === undefined ? null : editingEmployee.department,
      position: editingEmployee.position === undefined ? null : editingEmployee.position,
    }
    const selectedProfile: EmployeeProfilePair = {
      department: editDeptSelect || null,
      position: editPosSelect || null,
    }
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
    if (editProfileChanged) {
      if (profileOptionsQuery.loading || profileOptionsQuery.error) {
        nextErrors.department = 'Danh mục bộ phận và chức vụ chưa sẵn sàng. Vui lòng tải lại danh mục hoặc giữ nguyên giá trị đã lưu.'
      } else {
        const pairErrors = validateProfilePairSelection(
          profileOptions,
          editingEmployee.roles,
          selectedProfile.department,
          selectedProfile.position,
        )
        if (pairErrors.department) nextErrors.department = pairErrors.department
        if (pairErrors.position) nextErrors.position = pairErrors.position
      }
    }
    if (Object.keys(nextErrors).length > 0) {
      const formEl = event.currentTarget
      setEditFieldErrors(nextErrors)
      setEditError('Vui lòng kiểm tra các thông tin còn thiếu hoặc chưa hợp lệ bên dưới.')
      setEditErrorCode(undefined)
      revealEditError()
      requestAnimationFrame(() => {
        formEl.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      })
      return
    }
    const payload = buildEmployeeUpdateBody({
      fullName: name,
      email: mail,
      phone: editPhone,
      gender: cleanGender,
      dateOfBirth: editDateOfBirth,
      address: cleanAddress,
      originalProfile,
      selectedProfile,
      profileChanged: editProfileChanged,
    })
    editLock.current = true
    setEditBusy(true)
    setEditError('')
    setEditErrorCode(undefined)
    setEditFieldErrors({})
    try {
      const rawUpdated = await apiRequest<EmployeeView>(`/employees/${encodeURIComponent(editingEmployee.employeeId)}`, {
        method: 'PUT',
        body: payload,
      })
      const updated = verifyEmployeeMutationResponse(rawUpdated, {
        employeeId: editingEmployee.employeeId,
        fullName: payload.fullName,
        email: payload.email,
        department: payload.department,
        position: payload.position,
      })
      setEditingEmployee(null)
      setEditProfileChanged(false)
      setActionBanner({
        tone: 'success',
        title: 'Đã cập nhật hồ sơ nhân viên',
        message: `Đã lưu thay đổi cho ${updated.fullName} (${updated.employeeCode}).`,
      })
      employeesQuery.retry()
      query.retry()
    } catch (reason) {
      const text = apiErrorText(reason, 'Chưa cập nhật được hồ sơ nhân viên.')
      if (reason instanceof ApiError) {
        setEditErrorCode(reason.code)
        if (reason.code === 'EMPLOYEE_EMAIL_EXISTS') {
          setEditFieldErrors({ email: text })
        } else if (reason.code === 'EMPLOYEE_PROFILE_OPTION_INVALID') {
          setEditFieldErrors({ department: text, position: text })
        }
      } else {
        setEditErrorCode(undefined)
      }
      setEditError(text)
      revealEditError()
    } finally {
      editLock.current = false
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

  const createDepartments = useMemo(
    () => (role ? getDepartmentsForRoles(profileOptions, [role]) : []),
    [profileOptions, role],
  )
  const createPositions = useMemo(
    () => (role && deptSelect ? getPositionsForDepartment(profileOptions, [role], deptSelect) : []),
    [profileOptions, role, deptSelect],
  )
  const editOriginalProfile = useMemo<EmployeeProfilePair | null>(
    () => editingEmployee
      ? {
          department: editingEmployee.department === undefined ? null : editingEmployee.department,
          position: editingEmployee.position === undefined ? null : editingEmployee.position,
        }
      : null,
    [editingEmployee],
  )
  const editHistoricalOutsideCatalog = useMemo(
    () => Boolean(
      editingEmployee &&
      editOriginalProfile &&
      profileOptionsReady &&
      isHistoricalProfileOutsideCatalog(profileOptions, editingEmployee.roles, editOriginalProfile),
    ),
    [editingEmployee, editOriginalProfile, profileOptionsReady, profileOptions],
  )
  const editActiveDept = editProfileChanged ? editDeptSelect : (editingEmployee?.department ?? '')
  const editActivePos = editProfileChanged ? editPosSelect : (editingEmployee?.position ?? '')
  const editDepartments = useMemo(
    () => (editingEmployee ? getDepartmentsForRoles(profileOptions, editingEmployee.roles) : []),
    [profileOptions, editingEmployee],
  )
  const editPositions = useMemo(
    () => (editingEmployee && editActiveDept ? getPositionsForDepartment(profileOptions, editingEmployee.roles, editActiveDept) : []),
    [profileOptions, editingEmployee, editActiveDept],
  )
  const editHasSavedProfile = Boolean(editOriginalProfile?.department || editOriginalProfile?.position)
  const editShowHistoricalSummary = Boolean(
    editingEmployee &&
    !editProfileChanged &&
    (editHistoricalOutsideCatalog || (Boolean(profileOptionsQuery.error) && editHasSavedProfile)),
  )
  const selectedRow = unifiedRows.find(row => (row.kind === 'employee' ? row.employee.userId : row.user.id) === selectedAccount)
  const detailEmployee = detailEmployeeId
    ? (employeesQuery.data ?? []).find(emp => emp.employeeId === detailEmployeeId) ?? null
    : null
  const hasIdentityData = !query.error && (query.data?.length ?? 0) > 0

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
                {isAdmin ? 'Tạo tài khoản nhân viên' : 'Thêm nhân viên'}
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
                  headers={['Họ và tên', 'Vai trò', 'Bộ phận', 'Tình trạng', 'Chi tiết']}
                >
                  {pagedRows.map(row => {
                    if (row.kind !== 'employee') return null
                    const emp = row.employee
                    const linkedAccount = usersById.get(emp.userId)
                    const unifiedStatus = resolveUnifiedEmployeeStatus(emp.status, linkedAccount?.status)
                    const hasDuplicateName = duplicateFullNames.has(emp.fullName.trim().toLocaleLowerCase('vi'))
                    return (
                      <tr key={row.key}>
                        <th scope="row">
                          <div className={styles.staffCellRow}>
                            <EmployeeAvatar name={emp.fullName} userId={emp.userId} size="sm" />
                            <div className={styles.staffCellCopy}>
                              <span className={styles.staffName}>{emp.fullName}</span>
                              {hasDuplicateName && <small className={styles.employeeCode}>{emp.employeeCode}</small>}
                            </div>
                          </div>
                        </th>
                        <td>{row.roleText}</td>
                        <td>
                          <span className={emp.department ? undefined : styles.mutedText}>
                            {emp.department || 'Chưa cập nhật'}
                          </span>
                        </td>
                        <td>
                          <div className={styles.statusCell}>
                            <Badge label={unifiedStatus.label} tone={unifiedStatus.tone} />
                            {unifiedStatus.note && <span className={styles.statusNote}>{unifiedStatus.note}</span>}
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
            {!query.loading && !(canListEmployees && employeesQuery.loading) && !query.error && !employeesQuery.error && filteredRows.length > 0 && (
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
          protectChanges={Boolean(employeeCode || fullName || email || phone || gender || dateOfBirth || address || deptSelect || posSelect || role)}
          title="Thêm nhân viên mới"
          description="Liên kết kích hoạt có hiệu lực 7 ngày."
          onClose={() => setCreating(false)}
          footer={
            <>
              <Button tone="secondary" disabled={saving} data-overlay-dismiss onClick={() => setCreating(false)}>
                Hủy
              </Button>
              <Button
                type="submit"
                form="create-employee-form"
                busy={saving}
                disabled={saving || rolesQuery.loading || Boolean(rolesQuery.error) || (rolesQuery.data?.length ?? 0) === 0}
              >
                {saving ? 'Đang tạo…' : 'Tạo nhân viên'}
              </Button>
            </>
          }
        >
          <form id="create-employee-form" noValidate onSubmit={submitEmployee} className={styles.employeeForm}>
            {saveError && (
              <div ref={errorNoticeRef} className={styles.formMessage}>
                <Notice title="Chưa tạo được nhân viên" tone="error">
                  {saveError}
                  {saveErrorCode === 'EMPLOYEE_PROFILE_OPTION_INVALID' && (
                    <div className={styles.noticeActions}>
                      <Button
                        type="button"
                        tone="secondary"
                        size="compact"
                        autoWidth
                        disabled={saving || profileOptionsQuery.loading}
                        onClick={() => profileOptionsQuery.retry()}
                      >
                        Tải lại danh mục
                      </Button>
                    </div>
                  )}
                </Notice>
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

            <h3 className={styles.formHeading}>Thông tin tài khoản</h3>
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

            <h3 className={styles.formHeading}>Thông tin công việc</h3>
            {rolesQuery.error && (
              <div className={styles.formMessage}>
                <Notice title="Chưa tải được danh sách vai trò" tone="error">
                  {apiErrorText(rolesQuery.error, 'Không tải được danh sách vai trò được phép phân công.')}
                  <div className={styles.noticeActions}>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => rolesQuery.retry()}>
                      Thử lại
                    </Button>
                  </div>
                </Notice>
              </div>
            )}
            {profileOptionsQuery.error && (
              <div className={styles.formMessage}>
                <Notice title="Chưa tải được danh mục bộ phận và chức vụ" tone="error">
                  {apiErrorText(profileOptionsQuery.error, 'Không tải được danh mục bộ phận và chức vụ.')} Bạn vẫn có thể để trống cả hai trường hoặc thử tải lại danh mục.
                  <div className={styles.noticeActions}>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => profileOptionsQuery.retry()}>
                      Tải lại danh mục
                    </Button>
                  </div>
                </Notice>
              </div>
            )}
            {roleChangeNotice && (
              <div className={styles.formMessage} role="status">
                <Notice title="Đã cập nhật lựa chọn công việc" tone="info">
                  {roleChangeNotice}
                </Notice>
              </div>
            )}
            <div className={styles.detailSpanFull}>
              <Field
                htmlFor="emp-role"
                label="Vai trò tài khoản *"
                hint={
                  !rolesQuery.loading && !rolesQuery.error && (rolesQuery.data?.length ?? 0) === 0
                    ? 'Tài khoản hiện tại chưa được cấp quyền phân công vai trò nhân sự.'
                    : 'Chọn vai trò trước để lọc bộ phận và chức vụ phù hợp.'
                }
                error={fieldErrors.role}
              >
                <select
                  id="emp-role"
                  required
                  value={role}
                  disabled={saving || rolesQuery.loading || Boolean(rolesQuery.error) || (rolesQuery.data?.length ?? 0) === 0}
                  aria-invalid={Boolean(fieldErrors.role)}
                  onChange={e => handleRoleChange(e.target.value)}
                >
                  <option value="">
                    {rolesQuery.loading
                      ? 'Đang tải vai trò…'
                      : (rolesQuery.data?.length ?? 0) === 0
                        ? 'Không có vai trò được phép phân công'
                        : 'Chọn vai trò tài khoản'}
                  </option>
                  {(rolesQuery.data ?? []).filter(item => item !== 'PASSENGER' && item !== 'POS').map(item => (
                    <option key={item} value={item}>
                      {roleLabels[item] ?? item}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field
              htmlFor="emp-dept"
              label="Bộ phận"
              hint={
                !role
                  ? 'Chọn vai trò tài khoản trước để xem bộ phận phù hợp.'
                  : profileOptionsQuery.loading
                    ? 'Đang tải danh mục bộ phận…'
                    : profileOptionsQuery.error
                      ? 'Chưa tải được danh mục bộ phận.'
                      : createDepartments.length === 0
                        ? 'Vai trò này chưa có bộ phận trong danh mục hiện hành; có thể để trống.'
                        : 'Có thể để trống cả bộ phận và chức vụ.'
              }
              error={fieldErrors.department}
            >
              <select
                id="emp-dept"
                value={deptSelect}
                disabled={saving || !role || profileOptionsQuery.loading || Boolean(profileOptionsQuery.error) || createDepartments.length === 0}
                aria-invalid={Boolean(fieldErrors.department)}
                onChange={e => handleCreateDepartmentChange(e.target.value)}
              >
                <option value="">
                  {!role
                    ? 'Chọn vai trò trước'
                    : profileOptionsQuery.loading
                      ? 'Đang tải bộ phận…'
                      : 'Chưa chọn bộ phận'}
                </option>
                {createDepartments.map(item => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </Field>
            <Field
              htmlFor="emp-pos"
              label="Chức vụ"
              hint={
                !role
                  ? 'Chọn vai trò tài khoản và bộ phận trước.'
                  : !deptSelect
                    ? 'Chọn bộ phận để lọc chức vụ phù hợp.'
                    : profileOptionsQuery.loading
                      ? 'Đang tải danh mục chức vụ…'
                      : createPositions.length === 0
                        ? 'Chưa có chức vụ phù hợp cho bộ phận đã chọn.'
                        : 'Chọn chức vụ theo danh mục của vai trò và bộ phận.'
              }
              error={fieldErrors.position}
            >
              <select
                id="emp-pos"
                value={posSelect}
                disabled={saving || !role || !deptSelect || profileOptionsQuery.loading || Boolean(profileOptionsQuery.error) || createPositions.length === 0}
                aria-invalid={Boolean(fieldErrors.position)}
                onChange={e => handleCreatePositionChange(e.target.value)}
              >
                <option value="">
                  {!role
                    ? 'Chọn vai trò trước'
                    : !deptSelect
                      ? 'Chọn bộ phận trước'
                      : profileOptionsQuery.loading
                        ? 'Đang tải chức vụ…'
                        : 'Chưa chọn chức vụ'}
                </option>
                {createPositions.map(item => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </Field>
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
            editProfileChanged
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
              <Button
                type="submit"
                form="edit-employee-form"
                busy={editBusy}
                disabled={editBusy || (editProfileChanged && (profileOptionsQuery.loading || Boolean(profileOptionsQuery.error)))}
              >
                {editBusy ? 'Đang lưu…' : 'Lưu thay đổi'}
              </Button>
            </>
          }
        >
          <form id="edit-employee-form" noValidate onSubmit={submitEditEmployee} className={styles.employeeForm}>
            {editError && (
              <div ref={editErrorNoticeRef} className={styles.formMessage}>
                <Notice title="Chưa cập nhật được nhân viên" tone="error">
                  {editError}
                  {editErrorCode === 'EMPLOYEE_PROFILE_OPTION_INVALID' && (
                    <div className={styles.noticeActions}>
                      <Button
                        type="button"
                        tone="secondary"
                        size="compact"
                        autoWidth
                        disabled={editBusy || profileOptionsQuery.loading}
                        onClick={() => profileOptionsQuery.retry()}
                      >
                        Tải lại danh mục
                      </Button>
                    </div>
                  )}
                </Notice>
              </div>
            )}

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

            <h3 className={styles.formHeading}>Thông tin tài khoản</h3>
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

            <h3 className={styles.formHeading}>Thông tin công việc</h3>
            <div className={styles.readonlyStrip}>
              <span>Mã nhân viên: <strong>{editingEmployee.employeeCode}</strong></span>
              <span>Vai trò tài khoản hiện tại: <strong>{editingEmployee.roles.map(r => roleLabels[r] ?? r).join(', ') || 'Chưa phân vai trò'}</strong></span>
            </div>
            {profileOptionsQuery.error && (
              <div className={styles.formMessage}>
                <Notice title="Chưa tải được danh mục bộ phận và chức vụ" tone="error">
                  {apiErrorText(profileOptionsQuery.error, 'Không tải được danh mục bộ phận và chức vụ.')} Bạn vẫn có thể lưu thông tin cá nhân nếu giữ nguyên bộ phận và chức vụ hiện tại.
                  <div className={styles.noticeActions}>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => profileOptionsQuery.retry()}>
                      Tải lại danh mục
                    </Button>
                  </div>
                </Notice>
              </div>
            )}
            {editShowHistoricalSummary ? (
              <div className={styles.profileContextCard}>
                <div className={styles.profileContextHeader}>
                  <strong>Giá trị bộ phận và chức vụ đang sử dụng</strong>
                  {editHistoricalOutsideCatalog && <Badge label="Danh mục trước đây" tone="warning" />}
                </div>
                <div className={styles.profileContextValues}>
                  <span>Bộ phận: <strong>{editingEmployee.department || 'Chưa cập nhật'}</strong></span>
                  <span>Chức vụ: <strong>{editingEmployee.position || 'Chưa cập nhật'}</strong></span>
                </div>
                {editHistoricalOutsideCatalog && (
                  <p className={styles.mutedText} style={{ margin: 0 }}>
                    Thông tin bộ phận và chức vụ này được lưu từ danh mục trước đây. Bạn có thể giữ nguyên hoặc chọn lại từ danh mục hiện tại.
                  </p>
                )}
                {!profileOptionsQuery.error && (
                  <div className={styles.profileContextActions}>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={editBusy || profileOptionsQuery.loading}
                      onClick={() => {
                        setEditProfileChanged(true)
                        setEditDeptSelect('')
                        setEditPosSelect('')
                        setEditFieldErrors(prev => ({ ...prev, department: undefined, position: undefined }))
                      }}
                    >
                      Chọn lại từ danh mục hiện tại
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <>
                {editHistoricalOutsideCatalog && editProfileChanged && (
                  <div className={styles.profileContextCard}>
                    <div className={styles.profileContextHeader}>
                      <span>
                        Đang thay đổi từ giá trị trước đây:{' '}
                        <strong>{[editingEmployee.department, editingEmployee.position].filter(Boolean).join(' · ') || 'Trống'}</strong>
                      </span>
                      <Button
                        type="button"
                        tone="secondary"
                        size="compact"
                        autoWidth
                        disabled={editBusy}
                        onClick={() => {
                          setEditProfileChanged(false)
                          setEditDeptSelect('')
                          setEditPosSelect('')
                          setEditFieldErrors(prev => ({ ...prev, department: undefined, position: undefined }))
                        }}
                      >
                        Giữ nguyên giá trị lịch sử
                      </Button>
                    </div>
                  </div>
                )}
                <Field
                  htmlFor="edit-emp-dept"
                  label="Bộ phận"
                  hint={
                    profileOptionsQuery.loading
                      ? 'Đang tải danh mục bộ phận theo vai trò của nhân viên…'
                      : profileOptionsQuery.error
                        ? 'Chưa tải được danh mục bộ phận.'
                        : editDepartments.length === 0
                          ? 'Vai trò hiện tại của nhân viên chưa có bộ phận trong danh mục.'
                          : 'Lọc theo vai trò hiện có của nhân viên. Có thể để trống cả hai trường.'
                  }
                  error={editFieldErrors.department}
                >
                  <select
                    id="edit-emp-dept"
                    value={editActiveDept}
                    disabled={editBusy || profileOptionsQuery.loading || Boolean(profileOptionsQuery.error) || (editDepartments.length === 0 && !editActiveDept)}
                    aria-invalid={Boolean(editFieldErrors.department)}
                    onChange={e => handleEditDepartmentChange(e.target.value)}
                  >
                    <option value="">
                      {profileOptionsQuery.loading ? 'Đang tải bộ phận…' : 'Chưa chọn bộ phận'}
                    </option>
                    {editDepartments.map(item => (
                      <option key={item} value={item}>{item}</option>
                    ))}
                  </select>
                </Field>
                <Field
                  htmlFor="edit-emp-pos"
                  label="Chức vụ"
                  hint={
                    !editActiveDept
                      ? 'Chọn bộ phận trước để lọc chức vụ phù hợp.'
                      : profileOptionsQuery.loading
                        ? 'Đang tải danh mục chức vụ…'
                        : editPositions.length === 0
                          ? 'Chưa có chức vụ phù hợp cho bộ phận đã chọn.'
                          : 'Chọn chức vụ theo danh mục hiện hành.'
                  }
                  error={editFieldErrors.position}
                >
                  <select
                    id="edit-emp-pos"
                    value={editActivePos}
                    disabled={editBusy || !editActiveDept || profileOptionsQuery.loading || Boolean(profileOptionsQuery.error) || editPositions.length === 0}
                    aria-invalid={Boolean(editFieldErrors.position)}
                    onChange={e => handleEditPositionChange(e.target.value)}
                  >
                    <option value="">
                      {!editActiveDept
                        ? 'Chọn bộ phận trước'
                        : profileOptionsQuery.loading
                          ? 'Đang tải chức vụ…'
                          : 'Chưa chọn chức vụ'}
                    </option>
                    {editPositions.map(item => (
                      <option key={item} value={item}>{item}</option>
                    ))}
                  </select>
                </Field>
              </>
            )}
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
