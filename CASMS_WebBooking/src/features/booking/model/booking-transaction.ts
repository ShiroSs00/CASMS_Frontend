import type { SetStateAction } from 'react'
import type { BookingDraft } from '../api/real-booking-api'
import { isCabinOnlyQuote, quoteSelection, type BookingQuoteIntent, type QuoteRequestOptions } from '../api/booking-quote-api'

/** Clock seam for event-time checks; never called by presentation during render. */
export const bookingNow = () => Date.now()

export function quoteUsable(draft: BookingDraft, intent: BookingQuoteIntent | null, now = Date.now(), options?: QuoteRequestOptions) {
  return Boolean(intent && intent.selection === quoteSelection(draft, options) && intent.quote.status === 'ACTIVE'
    && intent.quote.expiresAt && Date.parse(intent.quote.expiresAt) > now)
}
export function updateSelection(session: { draft: BookingDraft; intent: BookingQuoteIntent | null }, update: SetStateAction<BookingDraft>, options?: QuoteRequestOptions) {
  const draft = typeof update === 'function' ? update(session.draft) : update
  const resolved = options ?? (isCabinOnlyQuote(session.intent?.quote) ? { cabinOnly: true } : undefined)
  return { draft, intent: quoteSelection(draft, resolved) === quoteSelection(session.draft, resolved) ? session.intent : null }
}
export function transactionState({ busy, quoteUnknown, uncertain, saved }: { busy: boolean; quoteUnknown: boolean; uncertain: boolean; saved: unknown }) {
  if (saved) return 'received'
  if (uncertain) return 'booking-unknown'
  if (quoteUnknown) return 'quote-unknown'
  return busy ? 'pending' : 'editable'
}
