import { ApiError, apiRequest } from '@/shared/api'
import { cruisePackageApi } from '@/domain/cruise-package'
import { CRUISE_STATUSES } from './cruise-record'
import type { CruiseOpenSaleResponseDto } from '../api/dto'

export type SaleScope = 'WHOLE_CRUISE' | 'CABIN_ONLY' | 'SELECTED_PACKAGES'

export type SaleRecord = {
  cruiseId: string
  revision: number
  status: string
  saleScope: string | null
  openedForSaleAt: string | null
  saleEventIdentity?: string | null
  stoppedAt?: string | null
  stopReason?: string | null
}

export type OpenSaleResult =
  | { outcome: 'CONFIRMED'; record: SaleRecord }
  | { outcome: 'CONFIRMED_WITH_NEWER_REVISION'; record: SaleRecord }
  | { outcome: 'SUBSEQUENTLY_STOPPED'; record: SaleRecord }
  | { outcome: 'READBACK_UNVERIFIED'; record: SaleRecord }

export type ReconcilePendingResult =
  | { outcome: 'CONFIRMED'; record: SaleRecord }
  | { outcome: 'SUBSEQUENTLY_STOPPED'; record: SaleRecord }
  | { outcome: 'NOT_COMMITTED'; record: SaleRecord }

export function decodeSaleRecord(value: SaleRecord, id: string): SaleRecord {
  if (
    !value ||
    value.cruiseId !== id ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 0 ||
    !CRUISE_STATUSES.includes(value.status as (typeof CRUISE_STATUSES)[number]) ||
    (value.saleScope != null && !['WHOLE_CRUISE', 'CABIN_ONLY', 'SELECTED_PACKAGES'].includes(value.saleScope)) ||
    (value.openedForSaleAt != null &&
      (typeof value.openedForSaleAt !== 'string' || !Number.isFinite(Date.parse(value.openedForSaleAt)))) ||
    (value.stoppedAt != null &&
      (typeof value.stoppedAt !== 'string' || !Number.isFinite(Date.parse(value.stoppedAt))))
  ) {
    throw new ApiError('Chưa đọc được quyết định mở bán của đúng chuyến. Tải lại dữ liệu.', 502)
  }
  return {
    ...value,
    openedForSaleAt: value.openedForSaleAt ?? null,
    saleScope: value.saleScope ?? null,
    saleEventIdentity: value.saleEventIdentity ?? null,
    stoppedAt: value.stoppedAt ?? null,
    stopReason: value.stopReason ?? null,
  }
}

function sameInstant(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  return Date.parse(a) === Date.parse(b)
}

export type ExecuteOpenSaleParams = {
  cruiseId: string
  expectedRevision: number
  saleScope: SaleScope
  packageIds: string[]
  cruisePackageOfferIds: string[]
  needsFares: boolean
  approvedCabinOnly?: boolean
  unified?: boolean
  fingerprint: string
  eventIdentity: string
}

export async function executeOpenSale(params: ExecuteOpenSaleParams): Promise<OpenSaleResult> {
  const sortedOffers = [...params.cruisePackageOfferIds].sort()
  const saved = await apiRequest<CruiseOpenSaleResponseDto>(
    `/cruise/${encodeURIComponent(params.cruiseId)}/open-sale`,
    {
      method: 'POST',
      body: {
        expectedRevision: params.expectedRevision,
        saleScope: params.saleScope,
        ...(!params.approvedCabinOnly && (params.unified ? { farePackageOfferIds: sortedOffers } : {
          packageIds: params.saleScope === 'SELECTED_PACKAGES' ? params.packageIds : [],
          cruisePackageOfferIds: params.needsFares ? sortedOffers : [],
        })),
        fingerprint: params.fingerprint,
        eventIdentity: params.eventIdentity,
      },
    },
  )

  if (
    !saved ||
    saved.cruiseId !== params.cruiseId ||
    saved.status !== 'PUBLISHED' ||
    saved.saleEventIdentity !== params.eventIdentity ||
    saved.saleScope !== params.saleScope ||
    !Number.isSafeInteger(saved.revision) ||
    saved.revision <= params.expectedRevision ||
    !saved.openedForSaleAt ||
    !Number.isFinite(Date.parse(saved.openedForSaleAt))
  ) {
    throw new ApiError('Chưa đối chiếu được quyết định mở bán đã lưu.', 502)
  }

  const savedRecord: SaleRecord = decodeSaleRecord(
    {
      cruiseId: saved.cruiseId,
      revision: saved.revision,
      status: saved.status,
      saleScope: saved.saleScope,
      openedForSaleAt: saved.openedForSaleAt,
      saleEventIdentity: saved.saleEventIdentity,
      stoppedAt: null,
      stopReason: null,
    },
    params.cruiseId,
  )

  let actual: SaleRecord
  try {
    actual = decodeSaleRecord(
      await apiRequest<SaleRecord>(`/cruise/${encodeURIComponent(params.cruiseId)}`),
      params.cruiseId,
    )
  } catch {
    return { outcome: 'READBACK_UNVERIFIED', record: savedRecord }
  }

  if (actual.revision < savedRecord.revision) {
    throw new ApiError('Chưa đối chiếu được quyết định mở bán đã lưu.', 502)
  }

  if (actual.revision > savedRecord.revision) {
    if (actual.stoppedAt) {
      return { outcome: 'SUBSEQUENTLY_STOPPED', record: actual }
    }
    if (
      actual.status !== 'PUBLISHED' ||
      actual.saleEventIdentity !== params.eventIdentity ||
      actual.saleScope !== params.saleScope ||
      !sameInstant(actual.openedForSaleAt, savedRecord.openedForSaleAt)
    ) {
      throw new ApiError(
        'Trạng thái hiện tại của chuyến mâu thuẫn với quyết định mở bán vừa ghi nhận. Vui lòng tải lại để đối chiếu.',
        502,
      )
    }
    if (params.needsFares || params.approvedCabinOnly) {
      let actualOffers: string[]
      try {
        actualOffers = (await cruisePackageApi.offers(params.cruiseId))
          .filter((f) => f.offer.saleEnabled)
          .map((f) => f.offer.id)
          .sort()
      } catch {
        return { outcome: 'READBACK_UNVERIFIED', record: actual }
      }
      if (JSON.stringify(actualOffers) !== JSON.stringify(sortedOffers)) {
        throw new ApiError('Chưa xác nhận đúng phạm vi gói du thuyền mở bán.', 502)
      }
    }
    return { outcome: 'CONFIRMED_WITH_NEWER_REVISION', record: actual }
  }

  // Exact same revision
  if (
    actual.stoppedAt ||
    actual.status !== savedRecord.status ||
    actual.saleScope !== params.saleScope ||
    actual.saleEventIdentity !== params.eventIdentity ||
    !sameInstant(actual.openedForSaleAt, savedRecord.openedForSaleAt)
  ) {
    throw new ApiError('Chưa đối chiếu được quyết định mở bán đã lưu.', 502)
  }

  if (params.needsFares || params.approvedCabinOnly) {
    let actualOffers: string[]
    try {
      actualOffers = (await cruisePackageApi.offers(params.cruiseId))
        .filter((f) => f.offer.saleEnabled)
        .map((f) => f.offer.id)
        .sort()
    } catch {
      return { outcome: 'READBACK_UNVERIFIED', record: actual }
    }
    if (JSON.stringify(actualOffers) !== JSON.stringify(sortedOffers)) {
      throw new ApiError('Chưa xác nhận đúng phạm vi gói du thuyền mở bán.', 502)
    }
  }

  return { outcome: 'CONFIRMED', record: actual }
}

export async function reconcilePendingOpenSale(params: {
  cruiseId: string
  eventIdentity: string
  saleScope: SaleScope
  expectedRevision?: number
  offerIds?: string[]
}): Promise<ReconcilePendingResult> {
  const actual = decodeSaleRecord(
    await apiRequest<SaleRecord>(`/cruise/${encodeURIComponent(params.cruiseId)}`),
    params.cruiseId,
  )
  if (actual.saleEventIdentity === params.eventIdentity) {
    if (actual.stoppedAt) {
      return { outcome: 'SUBSEQUENTLY_STOPPED', record: actual }
    }
    if (actual.status === 'PUBLISHED' && actual.saleScope === params.saleScope && actual.openedForSaleAt &&
        (params.expectedRevision == null || actual.revision > params.expectedRevision)) {
      if (params.offerIds) {
        const current = (await cruisePackageApi.offers(params.cruiseId)).filter(item => item.offer.saleEnabled).map(item => item.offer.id).sort()
        if (JSON.stringify(current) !== JSON.stringify(params.offerIds)) throw new ApiError('Chưa xác minh được các gói đang bật bán.', 502)
      }
      return { outcome: 'CONFIRMED', record: actual }
    }
    throw new ApiError(
      'Sự kiện mở bán đã ghi nhận nhưng trạng thái hoặc phạm vi bán hiện tại không khớp. Vui lòng kiểm tra lại.',
      502,
    )
  }
  if (actual.openedForSaleAt || actual.status === 'PUBLISHED') throw new ApiError('Chuyến đã có quyết định mở bán khác. Tải lại để đối chiếu.', 502)
  return { outcome: 'NOT_COMMITTED', record: actual }
}
