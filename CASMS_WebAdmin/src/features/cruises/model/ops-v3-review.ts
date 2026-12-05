import { evidenceRow, evidenceRows, evidenceText } from './plan-evidence'
import { decodeSaleTermsResolution } from '../api/sale-terms'
import { decimalText } from './crm-v3-economics'

export function opsChargeCatalogTarget(code: string | null | undefined) {
  if (code === 'TAX_CATALOG_POLICY_MISSING' || code === 'INTERNAL_PORT_FEE_TAX_POLICY_MISSING') return '/operations/tax-rates'
  if (code && ['PORT_PASSENGER_FEE_MISSING', 'PORT_PASSENGER_FEE_AMBIGUOUS', 'PORT_FEE_CURRENCY_UNSUPPORTED',
    'PORT_FEE_VAT_UNSUPPORTED'].includes(code)) return '/operations/port-passenger-fees'
  return null
}

export function snapshotChargeCatalog(value: unknown) {
  try { return decodeSaleTermsResolution(value) } catch { return null }
}

export function snapshotProgramPrices(snapshot: unknown) {
  const source = evidenceRow(snapshot)
  if (!Object.hasOwn(source, 'programSalePricesV3')) return null
  if (!Array.isArray(source.programSalePricesV3)) return { prices: [], invalid: 1 }
  const lookup = (group: string, key: string) => new Map(evidenceRows(source[group]).map(row => [row[key], row]))
  const services = lookup('services', 'service_id')
  const schedules = lookup('servingWindows', 'service_schedule_id')
  const activities = lookup('activities', 'onboard_activity_id')
  const excursions = lookup('excursions', 'shore_excursion_id')
  const stops = lookup('stops', 'cruise_stop_id'), ports = lookup('ports', 'port_id')
  const seen = new Set<string>()
  let invalid = 0
  const prices = evidenceRows(source.programSalePricesV3).flatMap(row => {
    const { kind } = row
    const id = evidenceText(row.occurrence_id)
    if (!id || (kind !== 'SERVICE' && kind !== 'ACTIVITY' && kind !== 'SHORE') || seen.has(kind + ':' + id)) {
      invalid++
      return []
    }
    seen.add(kind + ':' + id)
    const entry = (kind === 'SERVICE' ? schedules : kind === 'ACTIVITY' ? activities : excursions).get(id)
    const name = kind === 'SERVICE' ? services.get(entry?.service_id)?.service_name
      : kind === 'ACTIVITY' ? entry?.activity_name : entry?.excursion_name
    const currency = evidenceText(row.currency)
    const unit = evidenceText(row.unit_code)
    const amount = typeof row.amount === 'number' || typeof row.amount === 'string' ? decimalText(row.amount) : ''
    if (!/^\d+(\.\d+)?$/.test(amount) || !currency || !/^[A-Z]{3}$/.test(currency) ||
        row.unit_code != null && !unit || row.adjustment_reason != null && typeof row.adjustment_reason !== 'string') invalid++
    return [{
      id: kind + ':' + id, kind: kind as 'SERVICE' | 'ACTIVITY' | 'SHORE', name: evidenceText(name), startsAt: evidenceText(entry?.starts_at ?? entry?.start_time),
      endsAt: evidenceText(entry?.ends_at ?? entry?.end_time ?? entry?.planned_return_time),
      zone: kind === 'SHORE' ? evidenceText(ports.get(stops.get(entry?.cruise_stop_id)?.port_id)?.time_zone_id) : 'Asia/Ho_Chi_Minh',
      amount: /^\d+(\.\d+)?$/.test(amount) ? amount : null, currency, unit, reason: evidenceText(row.adjustment_reason),
    }]
  })
  return { prices, invalid }
}
