import { CLEAN_CORE_ROLE_LABELS } from '@/shared/api/clean-core-roles'

export type WorkforceDepartmentId =
  | 'deck'
  | 'engine'
  | 'safety'
  | 'hospitality'
  | 'management'
  | 'other'

export type WorkforceRoleMeta = {
  label: string
  department: WorkforceDepartmentId
  order: number
}

export const WORKFORCE_DEPARTMENTS: ReadonlyArray<{ id: WorkforceDepartmentId; label: string }> = [
  { id: 'deck', label: 'Boong & Điều khiển tàu' },
  { id: 'engine', label: 'Kỹ thuật & Máy tàu' },
  { id: 'safety', label: 'An toàn & Y tế' },
  { id: 'hospitality', label: 'Buồng phòng & Phục vụ khách' },
  { id: 'management', label: 'Điều phối & Quản lý chuyến' },
  { id: 'other', label: 'Bộ phận khác' },
]

export const WORKFORCE_ROLE_DICTIONARY: Readonly<Record<string, WorkforceRoleMeta>> = {
  // Boong & Điều khiển tàu
  CAPTAIN: { label: 'Thuyền trưởng', department: 'deck', order: 10 },
  CHIEF_OFFICER: { label: 'Đại phó', department: 'deck', order: 20 },
  SECOND_OFFICER: { label: 'Phó hai', department: 'deck', order: 30 },
  THIRD_OFFICER: { label: 'Phó ba', department: 'deck', order: 35 },
  NAVIGATION_OFFICER: { label: 'Sĩ quan hàng hải', department: 'deck', order: 40 },
  DECK_OFFICER: { label: 'Sĩ quan boong', department: 'deck', order: 50 },
  BOSUN: { label: 'Thủy thủ trưởng', department: 'deck', order: 60 },
  DECK_RATING: { label: 'Thủy thủ boong', department: 'deck', order: 70 },
  DECK_HAND: { label: 'Thủy thủ boong', department: 'deck', order: 71 },
  DECK_CREW: { label: 'Thủy thủ boong', department: 'deck', order: 72 },
  ABLE_SEAMAN: { label: 'Thủy thủ lành nghề', department: 'deck', order: 73 },
  SHIP_CREW: { label: 'Đội vận hành tàu', department: 'deck', order: 80 },
  CREW: { label: 'Thuyền viên', department: 'deck', order: 81 },

  // Kỹ thuật & Máy tàu
  CHIEF_ENGINEER: { label: 'Máy trưởng', department: 'engine', order: 10 },
  SECOND_ENGINEER: { label: 'Máy hai', department: 'engine', order: 20 },
  ENGINE_OFFICER: { label: 'Sĩ quan máy', department: 'engine', order: 30 },
  ENGINEER: { label: 'Kỹ sư máy', department: 'engine', order: 40 },
  ENGINE_RATING: { label: 'Thợ máy', department: 'engine', order: 50 },
  ENGINE_HAND: { label: 'Thợ máy', department: 'engine', order: 51 },
  ENGINE_CREW: { label: 'Thuyền viên máy', department: 'engine', order: 52 },
  OILER: { label: 'Thợ dầu máy', department: 'engine', order: 60 },
  ELECTRICIAN: { label: 'Thợ điện tàu', department: 'engine', order: 70 },

  // An toàn & Y tế
  SAFETY_OFFICER: { label: 'Sĩ quan an toàn', department: 'safety', order: 10 },
  SAFETY_STAFF: { label: 'Nhân viên an toàn', department: 'safety', order: 20 },
  MEDICAL_STAFF: { label: 'Nhân viên y tế', department: 'safety', order: 30 },
  DOCTOR: { label: 'Bác sĩ trên tàu', department: 'safety', order: 31 },
  NURSE: { label: 'Điều dưỡng trên tàu', department: 'safety', order: 32 },

  // Buồng phòng & Phục vụ khách
  HOUSEKEEPING_SUPERVISOR: { label: 'Giám sát buồng phòng', department: 'hospitality', order: 10 },
  HOUSEKEEPING: { label: 'Nhân lực buồng phòng', department: 'hospitality', order: 20 },
  HOUSEKEEPING_STAFF: { label: 'Nhân viên buồng phòng', department: 'hospitality', order: 21 },
  CABIN_ATTENDANT: { label: 'Nhân viên buồng phòng', department: 'hospitality', order: 22 },
  CABIN_STEWARD: { label: 'Phục vụ cabin', department: 'hospitality', order: 30 },
  LAUNDRY: { label: 'Nhân viên giặt là', department: 'hospitality', order: 40 },
  CHIEF_STEWARD: { label: 'Quản lý phục vụ', department: 'hospitality', order: 50 },
  SERVICE_STAFF: { label: 'Nhân viên phục vụ', department: 'hospitality', order: 60 },
  ONBOARD_STAFF: { label: 'Nhân viên trên tàu', department: 'hospitality', order: 61 },
  CHEF: { label: 'Bếp trưởng', department: 'hospitality', order: 70 },
  COOK: { label: 'Đầu bếp', department: 'hospitality', order: 71 },
  TOUR_GUIDE: { label: 'Hướng dẫn viên du lịch', department: 'hospitality', order: 80 },
  CUSTOMER_SERVICE: { label: 'Chăm sóc khách hàng', department: 'hospitality', order: 90 },
  CHECKIN_STAFF: { label: 'Nhân viên đón khách', department: 'hospitality', order: 95 },

  // Điều phối & Quản lý chuyến
  TOUR_COORDINATOR: { label: 'Điều phối viên tour', department: 'management', order: 9 },
  PORT_COORDINATOR: { label: 'Điều phối viên tại cảng', department: 'management', order: 10 },
  CRUISE_MANAGER: { label: CLEAN_CORE_ROLE_LABELS.CRUISE_MANAGER, department: 'management', order: 15 },
  ACTIVITY_SERVICE_MANAGER: { label: CLEAN_CORE_ROLE_LABELS.ACTIVITY_SERVICE_MANAGER, department: 'management', order: 20 },
  HR_MANAGER: { label: 'Quản lý nhân sự', department: 'management', order: 25 },
  FINANCE_OFFICER: { label: CLEAN_CORE_ROLE_LABELS.FINANCE_OFFICER, department: 'management', order: 30 },
  BOOKING_AGENT: { label: 'Nhân viên đặt chuyến', department: 'management', order: 35 },
  SHIP_MANAGER: { label: CLEAN_CORE_ROLE_LABELS.SHIP_MANAGER, department: 'management', order: 40 },
  OPERATIONS_MANAGER: { label: CLEAN_CORE_ROLE_LABELS.OPERATIONS_MANAGER, department: 'management', order: 50 },
  ADMIN: { label: CLEAN_CORE_ROLE_LABELS.ADMIN, department: 'other', order: 99 },
}

export const WORKFORCE_ROLE_LABELS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(WORKFORCE_ROLE_DICTIONARY).map(([code, meta]) => [code, meta.label]),
)

export function workforceRoleLabel(code: string | null | undefined): string {
  if (!code) return 'Chưa rõ chức danh'
  const key = code.trim().toUpperCase()
  const known = WORKFORCE_ROLE_DICTIONARY[key]
  if (known) return known.label
  return key
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

export type WorkforceRoleGroupItem = {
  code: string
  label: string
  count: number
}

export type WorkforceDepartmentGroup = {
  id: WorkforceDepartmentId
  label: string
  subtotal: number
  items: WorkforceRoleGroupItem[]
}

export type WorkforceRoleBreakdown = {
  groups: WorkforceDepartmentGroup[]
  totalHeadcount: number
  roleCount: number
}

export function groupWorkforceRolesByDepartment(
  roleCounts: Record<string, number> | null | undefined,
): WorkforceRoleBreakdown {
  const buckets = new Map<WorkforceDepartmentId, Array<WorkforceRoleGroupItem & { order: number }>>()

  for (const [rawCode, rawCount] of Object.entries(roleCounts ?? {})) {
    const count = Number(rawCount)
    if (!Number.isFinite(count) || count <= 0) continue
    const code = rawCode.trim().toUpperCase()
    if (!code) continue
    const meta = WORKFORCE_ROLE_DICTIONARY[code]
    const department: WorkforceDepartmentId = meta?.department ?? 'other'
    const item = {
      code,
      label: workforceRoleLabel(code),
      count,
      order: meta?.order ?? 999,
    }
    const list = buckets.get(department) ?? []
    list.push(item)
    buckets.set(department, list)
  }

  const groups: WorkforceDepartmentGroup[] = []
  let totalHeadcount = 0
  let roleCount = 0

  for (const dept of WORKFORCE_DEPARTMENTS) {
    const list = buckets.get(dept.id)
    if (!list || list.length === 0) continue
    list.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'vi'))
    const subtotal = list.reduce((sum, item) => sum + item.count, 0)
    totalHeadcount += subtotal
    roleCount += list.length
    groups.push({
      id: dept.id,
      label: dept.label,
      subtotal,
      items: list.map(({ code, label, count }) => ({ code, label, count })),
    })
  }

  return { groups, totalHeadcount, roleCount }
}

export type RequirementLifecycleKind = 'ACTIVE' | 'APPROVED' | 'ESTIMATE' | 'DRAFT' | 'RETIRED' | 'SCHEDULED' | 'EXPIRED' | 'UNKNOWN'

export type RequirementLifecycleMeta = {
  kind: RequirementLifecycleKind
  badgeLabel: string
  badgeTone: 'success' | 'warning' | 'neutral'
  sectionTitle: string
  validityTitle: string | null
  validityMessage: string | null
}

export function resolveRequirementLifecycle(input: {
  status?: string | null
  operationalReady?: boolean
  planningReady?: boolean
  dataOrigin?: string | null
  effectiveStatus?: string | null
  effectiveFrom?: string | null
  effectiveTo?: string | null
}, today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())): RequirementLifecycleMeta {
  const status = (input.status ?? '').trim().toUpperCase()
  const origin = (input.dataOrigin ?? '').trim().toUpperCase()

  if (status === 'RETIRED') {
    return {
      kind: 'RETIRED',
      badgeLabel: 'Ngừng áp dụng',
      badgeTone: 'neutral',
      sectionTitle: 'Định biên nhân lực (Ngừng áp dụng)',
      validityTitle: 'Hồ sơ định biên đã ngừng áp dụng',
      validityMessage: 'Hồ sơ này không còn hiệu lực cho các chuyến khởi hành mới.',
    }
  }

  if (status === 'ACTIVE' || status === 'APPROVED') {
    const lifecycle = input.effectiveStatus ?? (input.effectiveFrom && input.effectiveFrom > today ? 'SCHEDULED' : input.effectiveTo && input.effectiveTo <= today ? 'EXPIRED' : 'EFFECTIVE')
    if (!['SCHEDULED','EFFECTIVE','EXPIRED'].includes(lifecycle)) return {
      kind: 'UNKNOWN', badgeLabel: 'Chưa xác minh áp dụng', badgeTone: 'warning',
      sectionTitle: 'Định biên nhân lực cần đối chiếu', validityTitle: 'Thiếu bằng chứng xác nhận áp dụng',
      validityMessage: 'Quản lý vận hành cần đối chiếu và xác nhận bằng dữ liệu thật. Không dùng bản ghi chưa xác minh làm bằng chứng vận hành hoặc lịch sử.',
    }
    if (lifecycle === 'SCHEDULED' || lifecycle === 'EXPIRED') return {
      kind: lifecycle,
      badgeLabel: lifecycle === 'SCHEDULED' ? 'Chờ áp dụng' : 'Hết hiệu lực',
      badgeTone: lifecycle === 'SCHEDULED' ? 'warning' : 'neutral',
      sectionTitle: 'Định biên nhân lực đã xác nhận áp dụng',
      validityTitle: lifecycle === 'SCHEDULED' ? 'Chưa đến ngày áp dụng' : 'Đã hết thời gian hiệu lực',
      validityMessage: 'Chỉ sử dụng khi thời gian hiệu lực bao phủ toàn bộ chuyến khởi hành.',
    }
  }

  if (status === 'ACTIVE' || status === 'APPROVED' || (status === '' && input.operationalReady === true)) {
    return {
      kind: status === 'ACTIVE' ? 'ACTIVE' : 'APPROVED',
      badgeLabel: 'Đang áp dụng',
      badgeTone: 'success',
      sectionTitle: 'Định biên áp dụng',
      validityTitle: null,
      validityMessage: null,
    }
  }

  if (status === 'DRAFT') {
    return {
      kind: 'DRAFT',
      badgeLabel: 'Bản nháp định biên · Chưa hiệu lực',
      badgeTone: 'warning',
      sectionTitle: 'Bản nháp định biên nhân lực (Chưa duyệt vận hành)',
      validityTitle: 'Hồ sơ đang ở trạng thái bản nháp — chưa có hiệu lực vận hành',
      validityMessage:
        'Bản nháp có thể tiếp tục hoàn thiện trong giai đoạn chuẩn bị. Cần xác nhận áp dụng định biên hợp lệ trước khi trình hồ sơ vận hành.',
    }
  }

  if (status === 'ESTIMATE' || (status === '' && (origin === 'ESTIMATE' || input.planningReady === true))) {
    return {
      kind: 'ESTIMATE',
      badgeLabel: 'Định biên tham khảo',
      badgeTone: 'warning',
      sectionTitle: 'Định biên dự toán ngân sách (Chưa phải định biên vận hành đã duyệt)',
      validityTitle: 'Cảnh báo hiệu lực: Đây chỉ là dự toán ngân sách, không phải định biên an toàn hay định biên đã duyệt',
      validityMessage:
        'Số liệu này chỉ dùng tham khảo lập dự toán. Có thể gửi yêu cầu chuẩn bị khi đạt điều kiện của bước đó; cần định biên hợp lệ và bằng chứng an toàn trước khi trình hồ sơ vận hành.',
    }
  }

  return {
    kind: 'UNKNOWN',
    badgeLabel: 'Chưa xác định trạng thái',
    badgeTone: 'warning',
    sectionTitle: 'Định biên nhân lực (Chưa duyệt vận hành)',
    validityTitle: 'Hồ sơ chưa xác nhận hiệu lực vận hành',
    validityMessage: 'Tải lại dữ liệu hoặc liên hệ người quản lý để đối chiếu trạng thái định biên.',
  }
}
