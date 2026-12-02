import { benefitQuantity, offerConditionCopy, type Benefit, type CruisePackageOffer, type CruisePackagePrice, type Inclusion } from '@/domain/cruise-package'
import { cabinTypeLabel } from '@/shared/i18n/business-copy'
import type { Choice } from '../api/plan-packages'
import { DEFAULT_PAGE_SIZE, isOfferEligible, type OfferCandidate } from './batch04-pagination'

export type CatalogScopeFilter = 'ALL' | 'READY' | 'SELECTED' | 'NEEDS_RESOLUTION'
export type CatalogBenefitFilter = 'ALL' | 'SERVICE' | 'ACTIVITY' | 'EXCURSION'
export type CatalogSortOption = 'DEFAULT' | 'PRICE_ASC' | 'PRICE_DESC' | 'NAME_ASC'

export type StatusTone = 'success' | 'info' | 'warning' | 'error' | 'neutral'

export type DimensionStatus = {
  label: string
  tone: StatusTone
}

export type OfferDimensions = {
  lifecycle: DimensionStatus
  pricing: DimensionStatus
  selection: DimensionStatus
  canSelect: boolean
  isSelected: boolean
  staleSelection: boolean
  activePrice: CruisePackagePrice | null
  currentApprovedPrice: CruisePackagePrice | null
  latestPrice: CruisePackagePrice | null
  blockers: string[]
}

export type BenefitResourceKind = 'SERVICE' | 'ACTIVITY' | 'EXCURSION'

export type PresentedBenefit = {
  id: string
  inclusion: Inclusion
  resourceKind: BenefitResourceKind
  resourceKindLabel: string
  resourceName: string
  boundOccurrenceName: string | null
  quantityLabel: string | null
  unlimited: boolean
  requiresReservation: boolean | null
  eligibility: string
  usageStartsAt: string | null
  usageEndsAt: string | null
}

export type BenefitGroup = {
  inclusion: Inclusion
  title: string
  tone: StatusTone
  items: PresentedBenefit[]
}

const RESOURCE_KIND_LABELS: Record<BenefitResourceKind, string> = {
  SERVICE: 'Dịch vụ trên tàu',
  ACTIVITY: 'Hoạt động trên tàu',
  EXCURSION: 'Tour tham quan bờ',
}

const BENEFIT_GROUP_META: readonly { inclusion: Inclusion; title: string; tone: StatusTone }[] = [
  { inclusion: 'INCLUDED', title: 'Đã bao gồm', tone: 'success' },
  { inclusion: 'LIMITED_INCLUDED', title: 'Có giới hạn', tone: 'info' },
  { inclusion: 'OPTIONAL', title: 'Có thể mua thêm', tone: 'neutral' },
  { inclusion: 'NOT_INCLUDED', title: 'Không bao gồm', tone: 'neutral' },
]

export function formatPackagePrice(price: Pick<CruisePackagePrice, 'amount' | 'currencyCode'> | null | undefined): string {
  if (!price) return 'Chưa có giá bán được duyệt'
  const numeric = Number(price.amount)
  if (!Number.isFinite(numeric)) return 'Chưa có giá bán được duyệt'
  return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 4 }).format(numeric)} ${price.currencyCode}`
}

export function formatCabinCategory(rawCategory: string | null | undefined, proposedCabinType?: string | null): string {
  const source = (proposedCabinType || rawCategory || '').trim()
  if (!source) return 'Chưa xác định hạng cabin'
  const mapped = cabinTypeLabel(source)
  if (mapped !== source) return mapped
  const upper = source.toUpperCase()
  if (upper.includes('SUITE')) return cabinTypeLabel('SUITE')
  if (upper.includes('BALCONY')) return cabinTypeLabel('BALCONY')
  if (upper.includes('OCEAN')) return cabinTypeLabel('OCEAN_VIEW')
  if (upper.includes('INTERIOR')) return cabinTypeLabel('INTERIOR')
  return source
}

export function getBenefitResourceKind(benefit: Benefit): BenefitResourceKind {
  if (benefit.serviceId) return 'SERVICE'
  if (benefit.shoreExcursionId) return 'EXCURSION'
  return 'ACTIVITY'
}

export function groupPackageBenefits(product: CruisePackageOffer): BenefitGroup[] {
  const bindingsByBenefit = new Map(product.bindings.map(binding => [binding.benefitId, binding]))
  const byInclusion = new Map<Inclusion, PresentedBenefit[]>()
  for (const meta of BENEFIT_GROUP_META) {
    byInclusion.set(meta.inclusion, [])
  }

  for (const benefit of product.template.benefits) {
    const resourceKind = getBenefitResourceKind(benefit)
    const binding = bindingsByBenefit.get(benefit.id)
    const boundOccurrenceName = binding ? (product.bindingNames[binding.id] ?? null) : null
    const quantityLabel =
      benefit.quantityLimit != null ? benefitQuantity(benefit.quantityLimit, benefit) : null

    const presented: PresentedBenefit = {
      id: benefit.id,
      inclusion: benefit.inclusion,
      resourceKind,
      resourceKindLabel: RESOURCE_KIND_LABELS[resourceKind],
      resourceName: product.template.resourceNames[benefit.id] ?? RESOURCE_KIND_LABELS[resourceKind],
      boundOccurrenceName,
      quantityLabel,
      unlimited: benefit.usagePolicy === 'UNLIMITED',
      requiresReservation: benefit.requiresReservation,
      eligibility: benefit.eligibility,
      usageStartsAt: benefit.usageStartsAt,
      usageEndsAt: benefit.usageEndsAt,
    }
    byInclusion.get(benefit.inclusion)?.push(presented)
  }

  return BENEFIT_GROUP_META.map(meta => ({
    ...meta,
    items: byInclusion.get(meta.inclusion) ?? [],
  })).filter(group => group.items.length > 0)
}

export function resolveOfferDimensions(
  candidate: OfferCandidate,
  selected: readonly Choice[],
): OfferDimensions {
  const { product, eligiblePriceRevisionId, planEligibility } = candidate
  const id = product.offer.id
  const choice = selected.find(item => item.offerId === id) ?? null
  const isSelected = Boolean(choice)
  const canSelect = isOfferEligible(candidate)
  const staleSelection = Boolean(choice && choice.priceRevisionId !== eligiblePriceRevisionId)

  const currentApprovedPrice =
    product.prices.find(item => item.id === eligiblePriceRevisionId) ?? null
  const activePrice =
    product.prices.find(item => item.id === (choice?.priceRevisionId ?? eligiblePriceRevisionId))
    ?? null
  const latestPrice =
    [...product.prices].sort((a, b) => b.revisionNumber - a.revisionNumber)[0] ?? null

  // Dimension 1: Package commercial lifecycle
  let lifecycle: DimensionStatus
  if (product.offer.status === 'DRAFT') {
    lifecycle = { label: 'Gói chưa được phát hành', tone: 'warning' }
  } else if (!product.offer.saleEnabled) {
    lifecycle = { label: 'Gói hiện không được cung cấp', tone: 'neutral' }
  } else {
    lifecycle = { label: 'Đã phát hành thương mại', tone: 'success' }
  }

  // Dimension 2: Price availability / approval
  let pricing: DimensionStatus
  if (currentApprovedPrice && currentApprovedPrice.status === 'APPROVED') {
    pricing = { label: 'Giá bán đã được duyệt', tone: 'success' }
  } else if (latestPrice?.status === 'SUBMITTED') {
    pricing = { label: 'Giá bán đang chờ duyệt', tone: 'info' }
  } else if (latestPrice?.status === 'RETURNED') {
    pricing = { label: 'Bảng giá cần cập nhật', tone: 'warning' }
  } else {
    pricing = { label: 'Chưa có giá bán được duyệt', tone: 'warning' }
  }

  // Dimension 3: Selection state for current cruise
  let selection: DimensionStatus
  if (staleSelection) {
    selection = { label: 'Cần cập nhật theo phiên bản giá mới', tone: 'warning' }
  } else if (isSelected) {
    selection = { label: 'Đã thêm vào chuyến', tone: 'success' }
  } else if (canSelect) {
    selection = { label: 'Có thể thêm vào chuyến', tone: 'info' }
  } else {
    selection = { label: 'Chưa thể thêm vào chuyến', tone: 'neutral' }
  }

  const blockers = [
    ...new Set(
      planEligibility.blockers.map(blocker => offerConditionCopy[blocker.code] ?? blocker.message),
    ),
  ]

  return {
    lifecycle,
    pricing,
    selection,
    canSelect,
    isSelected,
    staleSelection,
    activePrice,
    currentApprovedPrice,
    latestPrice,
    blockers,
  }
}

export function extractCabinCategoryOptions(offers: readonly OfferCandidate[]): { value: string; label: string; count: number }[] {
  const counts = new Map<string, { label: string; count: number }>()
  for (const candidate of offers) {
    const raw = (candidate.product.offer.proposedCabinType || candidate.product.offer.logicalCategory || '').trim()
    if (!raw) continue
    const key = raw.toUpperCase()
    const existing = counts.get(key)
    if (existing) {
      existing.count += 1
    } else {
      counts.set(key, {
        label: formatCabinCategory(candidate.product.offer.logicalCategory, candidate.product.offer.proposedCabinType),
        count: 1,
      })
    }
  }
  return Array.from(counts.entries()).map(([value, entry]) => ({
    value,
    label: entry.label,
    count: entry.count,
  }))
}

export function hasAnyPackageBenefits(offers: readonly OfferCandidate[]): boolean {
  return offers.some(candidate => candidate.product.template.benefits.length > 0)
}

function numericPriceForSort(candidate: OfferCandidate, selected: readonly Choice[]): number | null {
  const choice = selected.find(item => item.offerId === candidate.product.offer.id)
  const price = candidate.product.prices.find(
    item => item.id === (choice?.priceRevisionId ?? candidate.eligiblePriceRevisionId),
  )
  if (!price) return null
  const amount = Number(price.amount)
  return Number.isFinite(amount) ? amount : null
}

export function filterSortAndPaginateCatalog(
  offers: readonly OfferCandidate[],
  options: {
    search: string
    scope: CatalogScopeFilter
    cabinCategory: string
    benefitCategory: CatalogBenefitFilter
    sortBy: CatalogSortOption
    selected: readonly Choice[]
    page: number
    pageSize?: number
  },
) {
  const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE
  const kw = options.search.trim().toLowerCase()
  const selectedIds = new Set(options.selected.map(choice => choice.offerId))

  const filtered = offers.filter(candidate => {
    const canSelect = isOfferEligible(candidate)
    const isSelected = selectedIds.has(candidate.product.offer.id)

    if (options.scope === 'READY' && !canSelect) return false
    if (options.scope === 'NEEDS_RESOLUTION' && canSelect) return false
    if (options.scope === 'SELECTED' && !isSelected) return false

    if (options.cabinCategory !== 'ALL') {
      const cat = (
        candidate.product.offer.proposedCabinType
        || candidate.product.offer.logicalCategory
        || ''
      )
        .trim()
        .toUpperCase()
      if (cat !== options.cabinCategory) return false
    }

    if (options.benefitCategory !== 'ALL') {
      const hasKind = candidate.product.template.benefits.some(
        benefit =>
          benefit.inclusion !== 'NOT_INCLUDED'
          && getBenefitResourceKind(benefit) === options.benefitCategory,
      )
      if (!hasKind) return false
    }

    if (!kw) return true
    const benefitNames = Object.values(candidate.product.template.resourceNames ?? {})
    const haystack = [
      candidate.product.template.version.name,
      candidate.product.template.version.description ?? '',
      candidate.product.offer.logicalCategory,
      candidate.product.offer.proposedCabinType,
      formatCabinCategory(
        candidate.product.offer.logicalCategory,
        candidate.product.offer.proposedCabinType,
      ),
      ...benefitNames,
    ]
      .join(' ')
      .toLowerCase()
    return haystack.includes(kw)
  })

  const sorted = [...filtered]
  if (options.sortBy === 'PRICE_ASC') {
    sorted.sort((a, b) => {
      const pa = numericPriceForSort(a, options.selected)
      const pb = numericPriceForSort(b, options.selected)
      if (pa === null && pb === null) return 0
      if (pa === null) return 1
      if (pb === null) return -1
      return pa - pb
    })
  } else if (options.sortBy === 'PRICE_DESC') {
    sorted.sort((a, b) => {
      const pa = numericPriceForSort(a, options.selected)
      const pb = numericPriceForSort(b, options.selected)
      if (pa === null && pb === null) return 0
      if (pa === null) return 1
      if (pb === null) return -1
      return pb - pa
    })
  } else if (options.sortBy === 'NAME_ASC') {
    sorted.sort((a, b) =>
      a.product.template.version.name.localeCompare(b.product.template.version.name, 'vi'),
    )
  }

  const totalFiltered = sorted.length
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize))
  const safePage = Math.max(0, Math.min(options.page, totalPages - 1))
  const startIndex = safePage * pageSize
  const visibleOffers = sorted.slice(startIndex, startIndex + pageSize)
  const visibleIds = new Set(visibleOffers.map(c => c.product.offer.id))
  const hiddenSelectedChoices = options.selected.filter(choice => !visibleIds.has(choice.offerId))

  return {
    filtered: sorted,
    visibleOffers,
    totalFiltered,
    totalPages,
    safePage,
    startIndex,
    hiddenSelectedChoices,
  }
}
