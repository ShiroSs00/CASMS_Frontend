import { ApiError } from '@/shared/api'
import type { CruisePackageOffer } from '@/domain/cruise-package'

export type UnboundBenefitIssue = {
  benefitId: string | null
  packageName: string | null
  message: string
  /** Resolved offerId only when unambiguously matched to a single offer; null if ambiguous or not found. */
  offerId: string | null
  ambiguous: boolean
}

export type UnboundBenefitGroup = {
  key: string
  packageName: string
  offerId: string | null
  ambiguous: boolean
  items: UnboundBenefitIssue[]
}

function extractPackageNameFromMessage(message: string): string | null {
  const marker = 'cho gói:'
  const idx = message.lastIndexOf(marker)
  if (idx === -1) return null
  const name = message.slice(idx + marker.length).trim()
  return name || null
}

function resolveOfferForBenefit(
  benefitId: string | null,
  packageName: string | null,
  offers: readonly CruisePackageOffer[] | null | undefined,
): { offerId: string | null; ambiguous: boolean } {
  if (!offers || offers.length === 0) return { offerId: null, ambiguous: false }
  if (benefitId) {
    const matches = offers.filter(item => item.template.benefits.some(b => b.id === benefitId))
    if (matches.length === 1) return { offerId: matches[0].offer.id, ambiguous: false }
    if (matches.length > 1) return { offerId: null, ambiguous: true }
  }
  if (packageName) {
    const normalized = packageName.trim().toLowerCase()
    const matches = offers.filter(item => item.template.version.name.trim().toLowerCase() === normalized)
    if (matches.length === 1) return { offerId: matches[0].offer.id, ambiguous: false }
    if (matches.length > 1) return { offerId: null, ambiguous: true }
  }
  return { offerId: null, ambiguous: false }
}

/**
 * Parses PACKAGE_BENEFIT_UNBOUND errors whether returned as a top-level ApiError
 * or nested inside ITINERARY_PROGRAMS_INCOMPLETE's `details.issues` array.
 */
export function parsePackageBenefitUnboundErrors(
  error: unknown,
  offers?: readonly CruisePackageOffer[] | null,
): { unboundGroups: UnboundBenefitGroup[]; otherIssues: string[] } {
  if (!(error instanceof ApiError)) {
    return { unboundGroups: [], otherIssues: [] }
  }

  const rawUnbound: UnboundBenefitIssue[] = []
  const otherIssues: string[] = []

  if (error.code === 'PACKAGE_BENEFIT_UNBOUND') {
    const details = error.details && typeof error.details === 'object' ? (error.details as Record<string, unknown>) : {}
    const benefitId = typeof details.benefitId === 'string'
      ? details.benefitId
      : typeof details.itemId === 'string'
        ? details.itemId
        : null
    const packageName = typeof details.packageName === 'string'
      ? details.packageName
      : extractPackageNameFromMessage(error.message)
    const resolved = resolveOfferForBenefit(benefitId, packageName, offers)
    rawUnbound.push({
      benefitId,
      packageName,
      message: error.message,
      offerId: resolved.offerId,
      ambiguous: resolved.ambiguous,
    })
  } else if (error.code === 'ITINERARY_PROGRAMS_INCOMPLETE') {
    const details = error.details && typeof error.details === 'object' ? (error.details as Record<string, unknown>) : null
    const issues = details && Array.isArray(details.issues) ? details.issues : []
    for (const entry of issues) {
      if (!entry || typeof entry !== 'object') continue
      const row = entry as Record<string, unknown>
      const code = typeof row.code === 'string' ? row.code : ''
      const message = typeof row.message === 'string' ? row.message : ''
      if (code === 'PACKAGE_BENEFIT_UNBOUND') {
        const benefitId = typeof row.itemId === 'string'
          ? row.itemId
          : typeof row.benefitId === 'string'
            ? row.benefitId
            : null
        const packageName = typeof row.packageName === 'string'
          ? row.packageName
          : extractPackageNameFromMessage(message)
        const resolved = resolveOfferForBenefit(benefitId, packageName, offers)
        rawUnbound.push({
          benefitId,
          packageName,
          message: message || 'Cần liên kết quyền lợi với chương trình chuyến.',
          offerId: resolved.offerId,
          ambiguous: resolved.ambiguous,
        })
      } else if (message) {
        if (!otherIssues.includes(message)) otherIssues.push(message)
      }
    }
  }

  const grouped = new Map<string, UnboundBenefitGroup>()
  for (const item of rawUnbound) {
    const label = item.packageName ?? 'Gói du thuyền của chuyến'
    const key = item.offerId ? `offer:${item.offerId}` : `pkg:${label.toLowerCase()}`
    const existing = grouped.get(key)
    if (existing) {
      if (!existing.items.some(i => (item.benefitId && i.benefitId === item.benefitId) || i.message === item.message)) {
        existing.items.push(item)
      }
      if (item.ambiguous) {
        existing.ambiguous = true
        existing.offerId = null
      }
    } else {
      grouped.set(key, {
        key,
        packageName: label,
        offerId: item.offerId,
        ambiguous: item.ambiguous,
        items: [item],
      })
    }
  }

  return {
    unboundGroups: [...grouped.values()],
    otherIssues,
  }
}

export function buildAsmPackageLink(cruiseId: string, offerId?: string | null): string {
  const base = `/asm/preparation/${encodeURIComponent(cruiseId)}/packages`
  return offerId ? `${base}?offerId=${encodeURIComponent(offerId)}` : base
}
