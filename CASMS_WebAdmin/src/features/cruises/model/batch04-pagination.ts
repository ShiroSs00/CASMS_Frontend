import type { Choice, Selection } from '../api/plan-packages'

export const DEFAULT_PAGE_SIZE = 10

export type HandoffTaskStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'RETURNED'
export type InboxStatusFilter = 'ALL' | HandoffTaskStatus

export type HandoffInboxItem = {
  cruiseId: string
  cruiseName: string
  cruiseCode: string
  group: 'ASM' | 'SHIP'
  status: HandoffTaskStatus
  request: string
  assignee: string | null
  shipName?: string | null
}

export function handoffTaskKey(task: Pick<HandoffInboxItem, 'cruiseId' | 'group'>): string {
  return `${task.cruiseId}:${task.group}`
}

export function filterAndPaginateInbox<T extends HandoffInboxItem>(
  allTasks: readonly T[],
  options: {
    search: string
    statusFilter: InboxStatusFilter
    page: number
    pageSize?: number
    selectedKey: string
    statusLabels: Record<HandoffTaskStatus, string>
    groupLabels: Record<'ASM' | 'SHIP', string>
  },
) {
  const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE
  const kw = options.search.trim().toLowerCase()

  const filtered = allTasks.filter(task => {
    if (options.statusFilter !== 'ALL' && task.status !== options.statusFilter) return false
    if (!kw) return true
    const haystack = [
      task.cruiseCode,
      task.cruiseName,
      task.shipName ?? '',
      task.request,
      task.assignee ?? '',
      options.groupLabels[task.group],
      options.statusLabels[task.status],
    ]
      .join(' ')
      .toLowerCase()
    return haystack.includes(kw)
  })

  const totalFiltered = filtered.length
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize))
  const safePage = Math.max(0, Math.min(options.page, totalPages - 1))
  const startIndex = safePage * pageSize
  const visibleRows = filtered.slice(startIndex, startIndex + pageSize)

  // Preserve selected task context across page and filter changes.
  const selectedInAll = options.selectedKey
    ? allTasks.find(task => handoffTaskKey(task) === options.selectedKey) ?? null
    : null
  const activeTask = selectedInAll ?? visibleRows[0] ?? filtered[0] ?? null
  const selectedHiddenByFilterOrPage = Boolean(
    selectedInAll && !visibleRows.some(task => handoffTaskKey(task) === options.selectedKey),
  )

  return {
    filtered,
    visibleRows,
    totalFiltered,
    totalPages,
    safePage,
    startIndex,
    activeTask,
    selectedHiddenByFilterOrPage,
  }
}

export type OfferEligibilityFilter = 'ALL' | 'ELIGIBLE' | 'BLOCKED' | 'SELECTED'

export type OfferCandidate = Selection['offers'][number]

export function isOfferEligible(candidate: OfferCandidate): boolean {
  return Boolean(candidate.eligiblePriceRevisionId && candidate.planEligibility.eligible)
}

export function toggleOfferChoice(
  current: readonly Choice[],
  offerId: string,
  eligiblePriceRevisionId: string | null,
  checked: boolean,
): Choice[] {
  if (checked && eligiblePriceRevisionId) {
    if (current.some(item => item.offerId === offerId)) {
      return current.map(item =>
        item.offerId === offerId ? { offerId, priceRevisionId: eligiblePriceRevisionId } : item,
      )
    }
    return [...current, { offerId, priceRevisionId: eligiblePriceRevisionId }]
  }
  return current.filter(item => item.offerId !== offerId)
}

export function filterAndPaginateOffers(
  offers: readonly OfferCandidate[],
  options: {
    search: string
    eligibilityFilter: OfferEligibilityFilter
    selected: readonly Choice[]
    page: number
    pageSize?: number
  },
) {
  const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE
  const kw = options.search.trim().toLowerCase()
  const selectedIds = new Set(options.selected.map(choice => choice.offerId))

  const filtered = offers.filter(candidate => {
    const eligible = isOfferEligible(candidate)
    if (options.eligibilityFilter === 'ELIGIBLE' && !eligible) return false
    if (options.eligibilityFilter === 'BLOCKED' && eligible) return false
    if (options.eligibilityFilter === 'SELECTED' && !selectedIds.has(candidate.product.offer.id)) return false
    if (!kw) return true
    const haystack = [
      candidate.product.template.version.name,
      candidate.product.offer.logicalCategory,
    ]
      .join(' ')
      .toLowerCase()
    return haystack.includes(kw)
  })

  const totalFiltered = filtered.length
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize))
  const safePage = Math.max(0, Math.min(options.page, totalPages - 1))
  const startIndex = safePage * pageSize
  const visibleOffers = filtered.slice(startIndex, startIndex + pageSize)
  const visibleIds = new Set(visibleOffers.map(c => c.product.offer.id))
  const hiddenSelectedChoices = options.selected.filter(choice => !visibleIds.has(choice.offerId))

  return {
    filtered,
    visibleOffers,
    totalFiltered,
    totalPages,
    safePage,
    startIndex,
    hiddenSelectedChoices,
  }
}
