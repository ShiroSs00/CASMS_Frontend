import { apiRequest, ApiError } from '@/shared/api'
import { decodeCruisePackageOffer, type CruisePackageOffer } from '@/domain/cruise-package'

export type Choice = { offerId: string; priceRevisionId: string }
type Candidate = { product: CruisePackageOffer; eligiblePriceRevisionId: string | null; planEligibility: CruisePackageOffer['eligibility'] }
export type Selection = { cruiseId: string; selectionRevision: number; selections: Choice[]; offers: Candidate[] }

export type PackageIntentItem = {
  templateId: string
  templateVersionId: string
  name: string
  cabinTypes: string[]
}
export type PackageIntentView = {
  cruiseId: string
  revision: number
  intents: PackageIntentItem[]
  eligibleTemplates: PackageIntentItem[]
}
export type CoverageSummary = {
  requiredCount: number
  plannedCount: number
  missingCount: number
  optionalCount: number
  invalidCount: number
}
export type CoverageItem = {
  serviceId: string
  serviceName: string
  serviceType: string | null
  requiresSchedule: boolean
  serviceStatus: string
  group: 'REQUIRED' | 'OPTIONAL'
  status: 'PLANNED' | 'MISSING' | 'INVALID'
  sourceTemplateVersionIds: string[]
  sourceTemplateNames: string[]
}
export type PackageCoverageView = {
  cruiseId: string
  revision: number
  summary: CoverageSummary
  requiredItems: CoverageItem[]
  optionalItems: CoverageItem[]
}
export type SupplementRowError = { serviceId: string; code: string; message: string }
export type SupplementResult = {
  coverage: PackageCoverageView
  addedServiceIds: string[]
  skippedServiceIds: string[]
  rowErrors: SupplementRowError[]
}

export async function packageIntents(
  id: string,
  signal?: AbortSignal,
  write?: { expectedRevision: number; templateVersionIds: string[] },
): Promise<PackageIntentView> {
  const data = await apiRequest<PackageIntentView>(
    `/cruise-plans/${encodeURIComponent(id)}/package-intents`,
    write ? { method: 'PUT', body: write } : { signal },
  )
  if (!data || data.cruiseId !== id || !Number.isSafeInteger(data.revision) || data.revision < 0
    || !Array.isArray(data.intents) || !Array.isArray(data.eligibleTemplates)) {
    throw new ApiError('Không đọc được danh sách gói dự kiến của chuyến.', 502)
  }
  if (write && data.revision !== write.expectedRevision + 1) {
    throw new ApiError('Chưa đối chiếu được phiên bản gói dự kiến vừa lưu. Tải lại hồ sơ.', 502)
  }
  return data
}

export async function packageCoverage(id: string, signal?: AbortSignal): Promise<PackageCoverageView> {
  const data = await apiRequest<PackageCoverageView>(
    `/cruise-plans/${encodeURIComponent(id)}/package-coverage`,
    { signal },
  )
  if (!data || data.cruiseId !== id || !Number.isSafeInteger(data.revision) || data.revision < 0
    || !data.summary
    || !Number.isSafeInteger(data.summary.requiredCount)
    || !Number.isSafeInteger(data.summary.missingCount)
    || !Array.isArray(data.requiredItems) || !Array.isArray(data.optionalItems)) {
    throw new ApiError('Dữ liệu đối chiếu dịch vụ gói dự kiến không đúng định dạng.', 502, 'DECODE_ERROR')
  }
  return data
}

export async function supplementPackageCoverage(
  id: string,
  body: { expectedRevision: number; mode: 'SELECTED' | 'ALL_ELIGIBLE'; serviceIds?: string[] },
): Promise<SupplementResult> {
  const data = await apiRequest<SupplementResult>(
    `/cruise-plans/${encodeURIComponent(id)}/package-coverage/supplement`,
    { method: 'POST', body },
  )
  if (!data || !data.coverage || data.coverage.cruiseId !== id
    || !Array.isArray(data.addedServiceIds) || !Array.isArray(data.skippedServiceIds)
    || !Array.isArray(data.rowErrors)) {
    throw new ApiError('Không đọc được kết quả bổ sung dịch vụ gói.', 502)
  }
  return data
}

export async function planPackages(id: string, signal?: AbortSignal, write?: { expectedSelectionRevision: number; selections: Choice[] }): Promise<Selection> {
  const data = await apiRequest<Selection>(`/cruise-plans/${encodeURIComponent(id)}/cruise-packages`, write ? { method: 'PUT', body: write } : { signal })
  if (data.cruiseId !== id || !Number.isSafeInteger(data.selectionRevision) || data.selectionRevision < 0 || !Array.isArray(data.selections) || !Array.isArray(data.offers))
    throw new ApiError('Không đọc được lựa chọn gói của chuyến.', 502)
  const offers = data.offers.map(candidate => {
    const product = decodeCruisePackageOffer(candidate.product)
    if (product.offer.cruiseId !== id || typeof candidate.planEligibility?.eligible !== 'boolean' || !Array.isArray(candidate.planEligibility.blockers)
      || candidate.eligiblePriceRevisionId != null && !product.prices.some(price => price.id === candidate.eligiblePriceRevisionId))
      throw new ApiError('Gói hoặc phiên bản giá không khớp chuyến.', 502)
    return { ...candidate, product }
  })
  if (write && (data.selectionRevision !== write.expectedSelectionRevision + 1 || data.selections.length !== write.selections.length
    || write.selections.some(choice => !data.selections.some(saved => saved.offerId === choice.offerId && saved.priceRevisionId === choice.priceRevisionId))))
    throw new ApiError('Chưa đối chiếu được lựa chọn đã lưu. Tải lại hồ sơ.', 502)
  return { ...data, offers }
}
