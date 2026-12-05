import type { CruisePackageOffer } from './api'

export function appliedTemplateOffer(offers: readonly CruisePackageOffer[], templateId: string) {
  return offers.find(item => item.template.version.templateId === templateId && (item.offer.status as string) !== 'RETIRED')
}

export type OfferMutationIntent =
  | { kind: 'create'; templateId: string }
  | { kind: 'remove'; offerId: string }
  | { kind: 'upgrade'; offerId: string; templateVersionId: string }
  | { kind: 'sale-caps'; offerId: string; revision: number; maxSaleQuantity: number; maxCabins: number }
  | { kind: 'price'; offerId: string; templateVersionId: string; commercialRevision: number; previousVersion: number; amount: string; currency: string; actor: string }

function decimalValue(value: string) {
  const [whole, fraction = ''] = value.split('.')
  return whole.replace(/^0+(?=\d)/, '') + '.' + fraction.replace(/0+$/, '')
}

export function confirmedOfferMutation(offers: readonly CruisePackageOffer[], intent: OfferMutationIntent) {
  switch (intent.kind) {
    case 'create': return Boolean(appliedTemplateOffer(offers, intent.templateId))
    case 'remove': return !offers.some(item => item.offer.id === intent.offerId)
    case 'upgrade': return offers.some(item => item.offer.id === intent.offerId && item.offer.templateVersionId === intent.templateVersionId)
    case 'sale-caps': return offers.some(({ offer }) => offer.id === intent.offerId &&
      offer.revision > intent.revision && offer.maxSaleQuantity === intent.maxSaleQuantity && offer.maxCabins === intent.maxCabins)
    case 'price': return offers.some(({ offer, prices }) => offer.id === intent.offerId && prices.some(price =>
      price.revisionNumber === intent.previousVersion + 1 && price.createdBy === intent.actor &&
      price.templateVersionId === intent.templateVersionId && price.offerCommercialRevision === intent.commercialRevision &&
      price.status === 'READY' && price.currencyCode === intent.currency && decimalValue(price.amount) === decimalValue(intent.amount)))
  }
}
