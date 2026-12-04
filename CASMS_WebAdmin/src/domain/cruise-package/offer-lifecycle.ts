import type { CruisePackageOffer } from './api'

export function appliedTemplateOffer(offers: readonly CruisePackageOffer[], templateId: string) {
  return offers.find(item => item.template.version.templateId === templateId && (item.offer.status as string) !== 'RETIRED')
}

export type OfferMutationIntent =
  | { kind: 'create'; templateId: string }
  | { kind: 'remove'; offerId: string }
  | { kind: 'upgrade'; offerId: string; templateVersionId: string }

export function confirmedOfferMutation(offers: readonly CruisePackageOffer[], intent: OfferMutationIntent) {
  switch (intent.kind) {
    case 'create': return Boolean(appliedTemplateOffer(offers, intent.templateId))
    case 'remove': return !offers.some(item => item.offer.id === intent.offerId)
    case 'upgrade': return offers.some(item => item.offer.id === intent.offerId && item.offer.templateVersionId === intent.templateVersionId)
  }
}
