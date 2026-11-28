import { domainStatus } from '@/shared/i18n/business-copy'

/** The sellability response is authoritative; publication dates do not imply a sale state. */
export function saleStateLabel(state: string | null | undefined): string {
  return state ? domainStatus('cruise.sale', state) : 'Chưa đọc được trạng thái bán'
}
