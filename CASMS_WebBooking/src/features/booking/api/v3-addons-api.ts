import { ApiError, apiRequest } from '@/shared/api'

export type PublicBundleComponent = {
  componentId?: string | null
  resourceType?: string | null
  resourceName: string
  inclusionType?: string | null
  quantityLimit?: number | null
}

export type PublicBundleView = {
  packageId: string
  cruiseId: string
  packageCode: string
  packageName: string
  description: string | null
  status: string
  commercialRevision: number
  currency: string
  grossPrice: number
  voucherType: string | null
  voucherValue: number | null
  requiresVoucherCode: boolean
  voucherMaxDiscount: number | null
  voucherValidFrom: string | null
  voucherValidTo: string | null
  discountAmount: number | null
  netPrice: number
  maxSaleQuantity: number | null
  soldOrHeldCount: number | null
  quotaRemaining: number | null
  startDate: string | null
  endDate: string | null
  components: PublicBundleComponent[]
}

/**
 * Canonical Backend OptionalAddonView from GET /api/cruise/{cruiseId}/insurance/optional-addons
 * (CruiseInsuranceService.java). All monetary amounts are VND; premiumPerPersonDayVnd is a daily rate,
 * NOT a per-booking total — final payable insurance comes strictly from QuoteLineItem.optionalInsuranceAmount.
 */
export type PublicOptionalInsuranceAddon = {
  selectionId: string
  cruiseId: string
  supplierId: string | null
  planCode: string | null
  premiumPerPersonDayVnd: number
  sumInsuredVnd: number | null
  validFrom: string
  validTo: string
  policyReference: string | null
  coverageTerms: string | null
  exclusions: string | null
  status: string
  revision: number
  canUpdate?: boolean
  canRetire?: boolean
  blockers?: string[]
}

export type V3PersonAddonFields = {
  servicePackageId?: string
  servicePackageRevision?: number
  packageVoucherCode?: string
  optionalInsuranceSelectionId?: string
}

type Row = Record<string, unknown>

const invalidBundle = () => new ApiError('Danh mục gói dịch vụ bổ sung chưa hợp lệ. Vui lòng tải lại.', 502)
const invalidInsurance = () => new ApiError('Danh mục bảo hiểm bổ sung chưa hợp lệ. Vui lòng tải lại.', 502)

function asRow(value: unknown, fail: () => Error): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail()
  return value as Row
}

function asOptText(row: Row, key: string, fail: () => Error): string | null {
  const value = row[key]
  if (value == null) return null
  if (typeof value !== 'string') throw fail()
  return value
}

function asReqText(row: Row, key: string, fail: () => Error): string {
  const value = asOptText(row, key, fail)
  if (!value || !value.trim()) throw fail()
  return value.trim()
}

function asOptNonNegNumber(row: Row, key: string, fail: () => Error): number | null {
  const value = row[key]
  if (value == null) return null
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw fail()
  return value
}

function asOptSafeInt(row: Row, key: string, fail: () => Error): number | null {
  const value = row[key]
  if (value == null) return null
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw fail()
  return value
}

function asReqInstant(row: Row, key: string, fail: () => Error): string {
  const value = asReqText(row, key, fail)
  if (!Number.isFinite(Date.parse(value))) throw fail()
  return value
}

export function normalizeVoucherCode(raw: string | null | undefined): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim().toUpperCase()
  return trimmed.length > 0 ? trimmed : undefined
}

export function clearV3Addons<T extends V3PersonAddonFields>(person: T): T {
  return {
    ...person,
    servicePackageId: undefined,
    servicePackageRevision: undefined,
    packageVoucherCode: undefined,
    optionalInsuranceSelectionId: undefined,
  }
}

export function updatePersonServiceBundle<T extends V3PersonAddonFields>(
  person: T,
  bundle: Pick<PublicBundleView, 'packageId' | 'commercialRevision'> | null,
): T {
  if (!bundle) {
    return {
      ...person,
      servicePackageId: undefined,
      servicePackageRevision: undefined,
      packageVoucherCode: undefined,
    }
  }
  const changed = person.servicePackageId !== bundle.packageId
  return {
    ...person,
    servicePackageId: bundle.packageId,
    servicePackageRevision: bundle.commercialRevision,
    packageVoucherCode: changed ? undefined : person.packageVoucherCode,
  }
}

export function isBundleSelectable(bundle: PublicBundleView, cruiseId: string): boolean {
  if (bundle.cruiseId !== cruiseId) return false
  if (bundle.status !== 'ACTIVE') return false
  if (bundle.currency !== 'VND') return false
  if (!Number.isSafeInteger(bundle.commercialRevision) || bundle.commercialRevision < 1) return false
  if (bundle.quotaRemaining != null && bundle.quotaRemaining <= 0) return false
  return true
}

export function isOptionalInsuranceSelectable(addon: PublicOptionalInsuranceAddon, cruiseId: string): boolean {
  if (addon.cruiseId !== cruiseId) return false
  if (addon.status !== 'CONFIRMED') return false
  if (!Number.isSafeInteger(addon.revision) || addon.revision < 1) return false
  if (!Number.isFinite(addon.premiumPerPersonDayVnd) || addon.premiumPerPersonDayVnd < 0) return false
  const fromMs = Date.parse(addon.validFrom)
  const toMs = Date.parse(addon.validTo)
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) return false
  return true
}

export function decodePublicBundles(value: unknown, expectedCruiseId: string): PublicBundleView[] {
  if (!Array.isArray(value)) throw invalidBundle()
  const seen = new Set<string>()
  return value.map(item => {
    const row = asRow(item, invalidBundle)
    const packageId = asReqText(row, 'packageId', invalidBundle)
    const cruiseId = asReqText(row, 'cruiseId', invalidBundle)
    if (cruiseId !== expectedCruiseId || seen.has(packageId)) throw invalidBundle()
    seen.add(packageId)
    const commercialRevision = asOptSafeInt(row, 'commercialRevision', invalidBundle)
    const grossPrice = asOptNonNegNumber(row, 'grossPrice', invalidBundle)
    const netPrice = asOptNonNegNumber(row, 'netPrice', invalidBundle)
    const currency = asReqText(row, 'currency', invalidBundle).toUpperCase()
    if (commercialRevision == null || commercialRevision < 1 || grossPrice == null || netPrice == null || !/^[A-Z]{3}$/.test(currency)) {
      throw invalidBundle()
    }
    if (typeof row.requiresVoucherCode !== 'boolean') throw invalidBundle()
    const rawComponents = row.components
    if (rawComponents != null && !Array.isArray(rawComponents)) throw invalidBundle()
    const components: PublicBundleComponent[] = (rawComponents ?? []).flatMap((comp: unknown) => {
      if (!comp || typeof comp !== 'object' || Array.isArray(comp)) return []
      const c = comp as Row
      const name = typeof c.resourceName === 'string' && c.resourceName.trim()
        ? c.resourceName.trim()
        : typeof c.componentName === 'string' && c.componentName.trim()
          ? c.componentName.trim()
          : typeof c.serviceName === 'string' && c.serviceName.trim()
            ? c.serviceName.trim()
            : ''
      if (!name) return []
      return [{
        componentId: typeof c.componentId === 'string' ? c.componentId : null,
        resourceType: typeof c.resourceType === 'string' ? c.resourceType : null,
        resourceName: name,
        inclusionType: typeof c.inclusionType === 'string' ? c.inclusionType : null,
        quantityLimit: typeof c.quantityLimit === 'number' && Number.isSafeInteger(c.quantityLimit) ? c.quantityLimit : null,
      }]
    })
    return {
      packageId,
      cruiseId,
      packageCode: asOptText(row, 'packageCode', invalidBundle) ?? packageId,
      packageName: asReqText(row, 'packageName', invalidBundle),
      description: asOptText(row, 'description', invalidBundle),
      status: asReqText(row, 'status', invalidBundle),
      commercialRevision,
      currency,
      grossPrice,
      voucherType: asOptText(row, 'voucherType', invalidBundle),
      voucherValue: asOptNonNegNumber(row, 'voucherValue', invalidBundle),
      requiresVoucherCode: row.requiresVoucherCode,
      voucherMaxDiscount: asOptNonNegNumber(row, 'voucherMaxDiscount', invalidBundle),
      voucherValidFrom: asOptText(row, 'voucherValidFrom', invalidBundle),
      voucherValidTo: asOptText(row, 'voucherValidTo', invalidBundle),
      discountAmount: asOptNonNegNumber(row, 'discountAmount', invalidBundle),
      netPrice,
      maxSaleQuantity: asOptSafeInt(row, 'maxSaleQuantity', invalidBundle),
      soldOrHeldCount: asOptSafeInt(row, 'soldOrHeldCount', invalidBundle),
      quotaRemaining: asOptSafeInt(row, 'quotaRemaining', invalidBundle),
      startDate: asOptText(row, 'startDate', invalidBundle),
      endDate: asOptText(row, 'endDate', invalidBundle),
      components,
    }
  })
}

export function decodePublicOptionalInsuranceAddons(value: unknown, expectedCruiseId: string): PublicOptionalInsuranceAddon[] {
  if (!Array.isArray(value)) throw invalidInsurance()
  const seen = new Set<string>()
  return value.map(item => {
    const row = asRow(item, invalidInsurance)
    const selectionId = asReqText(row, 'selectionId', invalidInsurance)
    const cruiseId = asReqText(row, 'cruiseId', invalidInsurance)
    if (cruiseId !== expectedCruiseId || seen.has(selectionId)) throw invalidInsurance()
    seen.add(selectionId)
    const premiumPerPersonDayVnd = asOptNonNegNumber(row, 'premiumPerPersonDayVnd', invalidInsurance)
    const revision = asOptSafeInt(row, 'revision', invalidInsurance)
    const validFrom = asReqInstant(row, 'validFrom', invalidInsurance)
    const validTo = asReqInstant(row, 'validTo', invalidInsurance)
    const status = asReqText(row, 'status', invalidInsurance)
    if (premiumPerPersonDayVnd == null || revision == null || revision < 1 || Date.parse(validTo) <= Date.parse(validFrom)) {
      throw invalidInsurance()
    }
    const rawBlockers = row.blockers
    if (rawBlockers != null && (!Array.isArray(rawBlockers) || rawBlockers.some(b => typeof b !== 'string'))) {
      throw invalidInsurance()
    }
    return {
      selectionId,
      cruiseId,
      supplierId: asOptText(row, 'supplierId', invalidInsurance),
      planCode: asOptText(row, 'planCode', invalidInsurance),
      premiumPerPersonDayVnd,
      sumInsuredVnd: asOptNonNegNumber(row, 'sumInsuredVnd', invalidInsurance),
      validFrom,
      validTo,
      policyReference: asOptText(row, 'policyReference', invalidInsurance),
      coverageTerms: asOptText(row, 'coverageTerms', invalidInsurance),
      exclusions: asOptText(row, 'exclusions', invalidInsurance),
      status,
      revision,
      canUpdate: typeof row.canUpdate === 'boolean' ? row.canUpdate : undefined,
      canRetire: typeof row.canRetire === 'boolean' ? row.canRetire : undefined,
      blockers: rawBlockers as string[] | undefined,
    }
  })
}

export function bookingV3AddonsErrors(
  passengers: readonly V3PersonAddonFields[],
  cruiseId: string,
  bundles: readonly PublicBundleView[] | null | undefined,
  insuranceAddons: readonly PublicOptionalInsuranceAddon[] | null | undefined,
  options?: { bundlesUnavailable?: boolean; insuranceUnavailable?: boolean },
): Record<string, string> {
  const errors: Record<string, string> = {}
  const bundleUsage = new Map<string, number>()

  passengers.forEach((person, index) => {
    const voucher = normalizeVoucherCode(person.packageVoucherCode)
    if (voucher && !person.servicePackageId) {
      errors[`person-${index}-packageVoucherCode`] = 'Chỉ nhập mã ưu đãi khi đã chọn gói dịch vụ bổ sung.'
    }
    if (voucher && voucher.length > 64) {
      errors[`person-${index}-packageVoucherCode`] = 'Mã ưu đãi tối đa 64 ký tự.'
    }
    if (person.servicePackageId) {
      if (!Number.isSafeInteger(person.servicePackageRevision) || (person.servicePackageRevision ?? 0) < 1) {
        errors[`person-${index}-servicePackageId`] = 'Thiếu phiên bản thương mại của gói dịch vụ bổ sung. Hãy chọn lại gói.'
      } else if (!bundles || options?.bundlesUnavailable) {
        errors[`person-${index}-servicePackageId`] = 'Chưa xác minh được danh mục gói dịch vụ bổ sung hiện hành. Hãy tải lại danh mục hoặc bỏ chọn gói.'
      } else {
        const match = bundles.find(b => b.packageId === person.servicePackageId)
        if (!match || !isBundleSelectable(match, cruiseId)) {
          errors[`person-${index}-servicePackageId`] = 'Gói dịch vụ bổ sung đã chọn không còn mở bán hoặc đã hết lượt.'
        } else if (match.commercialRevision !== person.servicePackageRevision) {
          errors[`person-${index}-servicePackageId`] = 'Phiên bản gói dịch vụ đã thay đổi. Vui lòng chọn lại gói hiện hành.'
        } else {
          const used = (bundleUsage.get(match.packageId) ?? 0) + 1
          bundleUsage.set(match.packageId, used)
          if (match.quotaRemaining != null && used > match.quotaRemaining) {
            errors[`person-${index}-servicePackageId`] = `Gói "${match.packageName}" chỉ còn ${match.quotaRemaining} lượt bán.`
          }
        }
      }
    }
    if (person.optionalInsuranceSelectionId) {
      if (!insuranceAddons || options?.insuranceUnavailable) {
        errors[`person-${index}-optionalInsuranceSelectionId`] = 'Chưa xác minh được danh mục bảo hiểm bổ sung hiện hành. Hãy tải lại danh mục hoặc bỏ chọn bảo hiểm.'
      } else {
        const addon = insuranceAddons.find(a => a.selectionId === person.optionalInsuranceSelectionId)
        if (!addon || !isOptionalInsuranceSelectable(addon, cruiseId)) {
          errors[`person-${index}-optionalInsuranceSelectionId`] = 'Phương án bảo hiểm bổ sung đã chọn không còn hiệu lực cho chuyến này.'
        }
      }
    }
  })

  return errors
}

export const v3AddonsApi = {
  async availableBundles(cruiseId: string, signal?: AbortSignal): Promise<PublicBundleView[]> {
    if (!cruiseId) return []
    const data = await apiRequest<unknown>(`/cruise/${encodeURIComponent(cruiseId)}/service-packages/available`, { signal })
    return decodePublicBundles(data, cruiseId)
  },
  async optionalInsuranceAddons(cruiseId: string, signal?: AbortSignal): Promise<PublicOptionalInsuranceAddon[]> {
    if (!cruiseId) return []
    const data = await apiRequest<unknown>(`/cruise/${encodeURIComponent(cruiseId)}/insurance/optional-addons`, { signal })
    return decodePublicOptionalInsuranceAddons(data, cruiseId)
  },
}
