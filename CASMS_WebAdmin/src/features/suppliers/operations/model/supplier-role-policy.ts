import type {
  AssignableExternalCapability,
  SupplierCapability,
  SupplierClassificationDto,
  SupplierContractDto,
  SupplierOfferingDto,
  SupplierReadinessDto,
} from './supplier-v3'
import type { SupplyCatalogView } from './supply-catalog'

export type ExclusiveSupplierRole = 'SERVICE_ACTIVITY' | 'STAFFING' | 'INSURANCE'

export type DerivedSupplierRole = ExclusiveSupplierRole | 'MIXED_LEGACY' | 'UNCLASSIFIED'

export const STAFFING_CAPABILITIES: readonly AssignableExternalCapability[] = [
  'CREW_SUPPLY',
  'HOUSEKEEPING_CREW',
]

export const SERVICE_ACTIVITY_CAPABILITIES: readonly AssignableExternalCapability[] = [
  'ONBOARD_SERVICE',
  'ONBOARD_ACTIVITY',
  'SHORE_TOUR',
]

export const INSURANCE_CAPABILITIES: readonly AssignableExternalCapability[] = ['INSURANCE']

export const ROLE_LABELS: Readonly<Record<DerivedSupplierRole, string>> = {
  SERVICE_ACTIVITY: 'Nhà cung ứng dịch vụ & hoạt động',
  STAFFING: 'Nhà cung ứng nhân sự',
  INSURANCE: 'Nhà cung ứng bảo hiểm',
  MIXED_LEGACY: 'Hỗn hợp (dữ liệu cũ cần rà soát)',
  UNCLASSIFIED: 'Chưa phân loại vai trò',
}

export const ROLE_DESCRIPTIONS: Readonly<Record<ExclusiveSupplierRole, string>> = {
  SERVICE_ACTIVITY: 'Cung cấp dịch vụ trên tàu, hoạt động giải trí trên tàu hoặc tour tham quan trên bờ.',
  STAFFING: 'Cung ứng thuyền viên, thuyền trưởng hoặc nhân sự buồng phòng theo đội/cá nhân.',
  INSURANCE: 'Cung cấp bảo hiểm bắt buộc hoặc bảo hiểm tùy chọn cho hành khách chuyến đi.',
}

export function capabilitiesForExclusiveRole(role: ExclusiveSupplierRole): readonly AssignableExternalCapability[] {
  if (role === 'STAFFING') return STAFFING_CAPABILITIES
  if (role === 'INSURANCE') return INSURANCE_CAPABILITIES
  return SERVICE_ACTIVITY_CAPABILITIES
}

/**
 * Derive supplier role from verified Backend capabilities (since Supplier.java does not yet persist a separate role column).
 * Explicitly flags MIXED_LEGACY when capabilities span incompatible roles.
 */
export function deriveSupplierRole(capabilities: readonly SupplierCapability[] | null | undefined): DerivedSupplierRole {
  const list = Array.isArray(capabilities) ? capabilities : []
  const hasStaffing = list.some((c) => STAFFING_CAPABILITIES.includes(c as AssignableExternalCapability))
  const hasService = list.some((c) => SERVICE_ACTIVITY_CAPABILITIES.includes(c as AssignableExternalCapability))
  const hasInsurance = list.includes('INSURANCE')
  const count = Number(hasStaffing) + Number(hasService) + Number(hasInsurance)
  if (count === 0) return 'UNCLASSIFIED'
  if (count > 1) return 'MIXED_LEGACY'
  if (hasStaffing) return 'STAFFING'
  if (hasInsurance) return 'INSURANCE'
  return 'SERVICE_ACTIVITY'
}

export function shouldFetchWorkforce(classification: Pick<SupplierClassificationDto, 'capabilities'> | null): boolean {
  if (!classification) return false
  return classification.capabilities.some((c) => STAFFING_CAPABILITIES.includes(c as AssignableExternalCapability))
}

export function supportsSupplierMenus(classification: Pick<SupplierClassificationDto, 'capabilities'> | null): boolean {
  if (!classification) return false
  return classification.capabilities.some(c => c === 'ONBOARD_SERVICE' || c === 'ONBOARD_ACTIVITY')
}

export function supportsSupplierStations(
  classification: Pick<SupplierClassificationDto, 'capabilities' | 'engagementType'> | null,
  contracts: readonly SupplierContractDto[],
): boolean {
  if (!classification) return false
  if (!classification.capabilities.includes('ONBOARD_SERVICE')) return false
  return classification.engagementType === 'LONG_TERM' || contracts.some((c) => c.engagementType === 'LONG_TERM')
}

export type SupplierDetailTabId =
  | 'overview'
  | 'classification'
  | 'contracts'
  | 'catalog'
  | 'offerings'
  | 'stations'
  | 'workforce'
  | 'workforce-teams'
  | 'insurance-plans'

export type SupplierDetailTab = {
  id: SupplierDetailTabId
  label: string
}

export function resolveSupplierGroup(
  classification: Pick<SupplierClassificationDto, 'capabilities' | 'supplierGroup'> | null,
  readiness?: Pick<SupplierReadinessDto, 'supplierGroup'> | null,
): DerivedSupplierRole {
  if (readiness?.supplierGroup) return readiness.supplierGroup
  if (classification?.supplierGroup) return classification.supplierGroup
  return deriveSupplierRole(classification?.capabilities)
}

/**
 * Canonical dynamic navigation policy for OPS Supplier Detail workspace.
 * Adapts visible tabs to the authoritative supplierGroup & applicableActions from BE.
 */
export function resolveSupplierVisibleTabs({
  classification,
  contracts,
  workforceCount,
  readiness,
  canReadInsurancePlans = true,
  insurancePlanCount,
}: {
  classification: SupplierClassificationDto
  contracts: readonly SupplierContractDto[]
  workforceCount: number
  readiness?: SupplierReadinessDto | null
  canReadInsurancePlans?: boolean
  insurancePlanCount?: number
}): SupplierDetailTab[] {
  const group = resolveSupplierGroup(classification, readiness)
  const actions = readiness?.applicableActions ? new Set(readiness.applicableActions) : null

  const tabs: SupplierDetailTab[] = [
    { id: 'overview', label: 'Tổng quan' },
    { id: 'classification', label: 'Phân loại năng lực' },
  ]

  // UNCLASSIFIED suppliers only see Overview + Classification onboarding until classified.
  if (group === 'UNCLASSIFIED') {
    return tabs
  }

  // INSURANCE suppliers use Insurance Reference Plans directly; ordinary contracts/menus/workforce are hidden.
  if (group === 'INSURANCE') {
    if (canReadInsurancePlans && (!actions || actions.has('INSURANCE_PLANS'))) {
      const count = insurancePlanCount ?? readiness?.insurancePlanCount
      tabs.push({
        id: 'insurance-plans',
        label: typeof count === 'number' ? `Gói bảo hiểm (${count})` : 'Gói bảo hiểm',
      })
    }
    return tabs
  }

  const caps = classification.capabilities
  const hasServiceActivity =
    group === 'SERVICE_ACTIVITY' ||
    (group === 'MIXED_LEGACY' && caps.some((c) => SERVICE_ACTIVITY_CAPABILITIES.includes(c as AssignableExternalCapability)))
  const hasStaffing =
    group === 'STAFFING' ||
    (group === 'MIXED_LEGACY' && caps.some((c) => STAFFING_CAPABILITIES.includes(c as AssignableExternalCapability)))

  if (!actions || actions.has('CONTRACTS')) {
    tabs.push({ id: 'contracts', label: `Hợp đồng (${contracts.length})` })
  }

  if (hasServiceActivity) {
    if (!actions || actions.has('OFFERINGS') || actions.has('MENUS') || actions.has('SHORE_TOURS')) {
      tabs.push({ id: 'catalog', label: 'Danh mục cung ứng' })
    }
    if (supportsSupplierStations(classification, contracts) && (!actions || actions.has('STATIONS'))) {
      tabs.push({ id: 'stations', label: 'Station dịch vụ' })
    }
  }

  if (hasStaffing) {
    if (!hasServiceActivity && (!actions || actions.has('OFFERINGS'))) {
      tabs.push({ id: 'offerings', label: 'Phạm vi nhân lực' })
    }
    if (!actions || actions.has('WORKFORCE_ROSTER')) {
      tabs.push({ id: 'workforce', label: `Nhân sự cá nhân (${workforceCount})` })
    }
    if (!actions || actions.has('WORKFORCE_TEAMS')) {
      tabs.push({ id: 'workforce-teams', label: 'Đội nhân lực' })
    }
  }

  if (group === 'MIXED_LEGACY' && caps.includes('INSURANCE') && canReadInsurancePlans && (!actions || actions.has('INSURANCE_PLANS'))) {
    const count = insurancePlanCount ?? readiness?.insurancePlanCount
    tabs.push({
      id: 'insurance-plans',
      label: typeof count === 'number' ? `Gói bảo hiểm (${count})` : 'Gói bảo hiểm',
    })
  }

  return tabs
}

/**
 * Guard direct URL tab parameters against disallowed tabs and map legacy ?tab=offerings / ?tab=menus
 * cleanly to the unified 'catalog' tab when applicable.
 */
export type MenuCatalogueCreationEligibility = {
  eligible: boolean
  code: 'ELIGIBLE' | 'MENUS_NOT_SUPPORTED' | 'CONTRACT_NOT_EDITABLE' | 'OFFERINGS_CATALOG_MISMATCH' | 'NO_ELIGIBLE_OFFERINGS'
  reason: string | null
}

/**
 * Single authoritative eligibility policy shared by SupplierCatalogPanel and SupplierCatalogBuilderPage.
 * Prevents dead-end navigation when canonical catalogue rows and contract offerings disagree.
 */
export function evaluateMenuCatalogueCreationEligibility({
  classification,
  contract,
  offerings,
  catalog,
}: {
  classification: Pick<SupplierClassificationDto, 'capabilities'> | null
  contract: Pick<SupplierContractDto, 'contractId' | 'status'> | null
  offerings: readonly Pick<SupplierOfferingDto, 'serviceId' | 'activityId'>[]
  catalog?: Pick<SupplyCatalogView, 'contractId' | 'services' | 'activities'> | null
}): MenuCatalogueCreationEligibility {
  if (!supportsSupplierMenus(classification)) {
    return {
      eligible: false,
      code: 'MENUS_NOT_SUPPORTED',
      reason: 'Tour trên bờ được thiết lập trực tiếp theo mục hợp đồng, không dùng danh mục thực đơn.',
    }
  }
  if (!contract || (contract.status !== 'DRAFT' && contract.status !== 'ACTIVE')) {
    return {
      eligible: false,
      code: 'CONTRACT_NOT_EDITABLE',
      reason: 'Hợp đồng hiện không ở trạng thái nháp hoặc đang hiệu lực để tạo danh mục thực đơn.',
    }
  }
  const eligibleOfferings = offerings.filter((o) => Boolean(o.serviceId || o.activityId))
  if (contract.status === 'DRAFT') {
    return { eligible: true, code: 'ELIGIBLE', reason: null }
  }
  if (eligibleOfferings.length === 0) {
    const catalogHasPrograms =
      Boolean(catalog) &&
      catalog?.contractId === contract.contractId &&
      (catalog.services.length > 0 || catalog.activities.length > 0)
    if (catalogHasPrograms) {
      return {
        eligible: false,
        code: 'OFFERINGS_CATALOG_MISMATCH',
        reason: 'Dữ liệu mục hợp đồng và danh mục cung ứng chưa đồng bộ. Tải lại dữ liệu trước khi tạo thực đơn.',
      }
    }
    return {
      eligible: false,
      code: 'NO_ELIGIBLE_OFFERINGS',
      reason: 'Hợp đồng đang hiệu lực chưa có mục dịch vụ hoặc hoạt động trên tàu để tạo thực đơn. Tour trên bờ được quản lý trực tiếp theo mục hợp đồng.',
    }
  }
  return { eligible: true, code: 'ELIGIBLE', reason: null }
}

export function resolveEffectiveDetailTab(
  requested: string | null,
  visibleTabs: readonly SupplierDetailTab[],
): SupplierDetailTabId {
  const allowed = new Set<string>(visibleTabs.map((t) => t.id))
  if (requested === 'menus' || requested === 'offerings') {
    if (allowed.has('catalog')) return 'catalog'
    if (requested === 'offerings' && allowed.has('offerings')) return 'offerings'
  }
  if (requested && allowed.has(requested)) {
    return requested as SupplierDetailTabId
  }
  return 'overview'
}
