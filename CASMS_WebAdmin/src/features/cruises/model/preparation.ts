import type { useSessionAccess } from '@/shared/auth'
import type { CruiseDetailView, ReadinessCheck } from './cruise-view'
export const departureSections = [
  ['departure-start', 'Chuẩn bị xuất bến'], ['operation', 'Vận hành chuyến'], ['transaction-policy', 'Chính sách giao dịch'], ['overview', 'Tổng quan'], ['schedule', 'Lịch trình'], ['resources', 'Tàu và quy định'],
  ['program', 'Chương trình'], ['fare-packages', 'Gói du thuyền'], ['regulations', 'Quy định'], ['staff', 'Nhân sự chuyến khởi hành'], ['preparation', 'Hồ sơ xét duyệt'], ['sales', 'Cấu hình bán'], ['guidance', 'Hướng dẫn trước chuyến'], ['checks', 'Xác nhận và mở bán'], ['handoff', 'Bàn giao vận hành'], ['changes', 'Thay đổi lịch và theo dõi xử lý'],
] as const
export type DepartureSection = typeof departureSections[number][0]
export function preparationSection(value: string | null): DepartureSection {
  return departureSections.some(([key]) => key === value) ? value as DepartureSection : 'overview'
}
export function cruiseListReturn(value: string | null): string {
  if (!value) return '/cruise-management/cruises'
  try {
    const url = new URL(value, 'https://ocvviet.local')
    if (url.origin !== 'https://ocvviet.local') return '/cruise-management/cruises'
    if (url.pathname === '/cruise-management/cruises' || url.pathname === '/operations/cruises') {
      return url.pathname + url.search
    }
    if (url.pathname === '/admin/cruises') return '/cruise-management/cruises' + url.search
    return '/cruise-management/cruises'
  } catch { return '/cruise-management/cruises' }
}
export function preparationIssueSection(check: ReadinessCheck): DepartureSection {
  return check.key === 'SHIP' || check.key === 'CONFIGURATION' ? 'resources' : check.key === 'ITINERARY' || check.key === 'PORTS' || check.key === 'SCHEDULE' ? 'schedule' : 'checks'
}
export function preparationProblems(detail: CruiseDetailView): ReadinessCheck[] {
  return detail.readiness.checks.filter(check => check.state !== 'PASS')
}

export function canReadDepartureGate(access: ReturnType<typeof useSessionAccess>) {
  return access.has('CRUISE_VALIDATE') || access.has('CRUISE_START')
}

export function allowedDepartureSections(access:ReturnType<typeof useSessionAccess>){
  const manager=access.roles.includes('CRUISE_MANAGER')&&!access.roles.includes('OPERATIONS_MANAGER')
  const operations=access.roles.includes('OPERATIONS_MANAGER')

  if (operations) {
    return departureSections.filter(([key])=>
      key==='overview'
      ||key==='departure-start'&&canReadDepartureGate(access)
      ||key==='transaction-policy'&&access.has('CRUISE_PRICING_APPROVE')
      ||key==='schedule'&&['ITINERARY_READ','CRUISE_READ'].some(p=>access.has(p))
      ||key==='resources'&&['SHIP_READ','CRUISE_REGULATION_READ'].some(p=>access.canDo(p))
      ||key==='staff'&&access.canDo('CRUISE_STAFF_READ')
      ||key==='sales'&&['CABIN_AVAILABILITY','CRUISE_MANIFEST_READ'].some(p=>access.has(p))
      ||key==='preparation'&&access.has('CRUISE_PREPARATION_READ')
      ||key==='guidance'&&access.has('CRUISE_READ')
      ||key==='operation'&&['CRUISE_READ','CRUISE_START','CRUISE_COMPLETE','CRUISE_CANCEL','OPERATIONAL_ISSUE_READ'].some(p=>access.has(p))
      ||key==='changes'&&access.has('CRUISE_READ')
      ||key==='checks'&&access.canDo('CRUISE_VALIDATE')
    ).map(([key,label])=>[key,key==='sales'?(access.has('CRUISE_MANIFEST_READ')?'Cabin và hành khách':'Tồn cabin'):key==='operation'?'Vận hành chuyến':label] as const)
  }

  return departureSections.filter(([key])=>
    key==='overview'
    ||key==='departure-start'&&!manager&&canReadDepartureGate(access)
    ||key==='schedule'&&['ITINERARY_READ','CRUISE_READ'].some(p=>access.has(p))
    ||key==='resources'&&['SHIP_READ','CRUISE_REGULATION_READ','CRUISE_ASSIGN_SHIP','CRUISE_CHANGE_SHIP'].some(p=>access.canDo(p))
    ||key==='program'&&access.has('CRUISE_UPDATE_DRAFT')
    ||key==='fare-packages'&&['TOUR_PACKAGE_MANAGE','CRUISE_READ','BOOKING_READ'].some(p=>access.has(p))
    ||key==='staff'&&access.canDo('CRUISE_STAFF_READ')
    ||key==='preparation'&&access.has('CRUISE_PREPARATION_READ')
    ||key==='sales'&&!manager&&['CRUISE_READ','BOOKING_READ','CRUISE_MANIFEST_READ'].some(p=>access.has(p))
    ||key==='checks'&&!manager&&(access.canDo('CRUISE_VALIDATE')||access.has('CRUISE_READ'))
  ).map(([key,label])=>[
    key,
    manager&&key==='overview'?'Chuẩn bị chuyến'
      :manager&&key==='resources'&&!access.canDo('CRUISE_STAFF_READ')?(access.canDo('CRUISE_REGULATION_READ')?'Tàu và quy định':'Tàu')
      :label,
  ] as const)
}

export const operationsPreparationSections:readonly DepartureSection[]=['resources','checks']
export function operationsSectionStage(section:DepartureSection):1|3 {
  return operationsPreparationSections.includes(section)?3:1
}
