/**
 * Clean Core Finance Operations API adapters (BE07-05, BE07-06, BE07-07, BE07-12).
 * Pure module (zero React/DOM imports) for direct Node testability.
 */

import { cleanCoreRequest } from '@/shared/api/clean-core-client'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function str(o: Record<string, unknown>, key: string, fallback = ''): string {
  const v = o[key]
  return typeof v === 'string' ? v : fallback
}

function optStr(o: Record<string, unknown>, key: string): string | null {
  const v = o[key]
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

function num(o: Record<string, unknown>, key: string, fallback = 0): number {
  const v = o[key]
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return fallback
}

function optNum(o: Record<string, unknown>, key: string): number | null {
  const v = o[key]
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && Number.isFinite(Number(v))) return Number(v)
  return null
}

function malformed(code: string, message: string): never {
  throw new CleanCoreApiError({ message, status: 502, kind: 'malformed', code })
}

export type FinanceCostVerificationView = {
  id: string
  cruiseId: string
  cruiseCode: string | null
  cruiseTitle: string | null
  costGroup: string
  costType: string
  description: string
  estimatedVnd: number
  actualVnd: number | null
  verificationStatus: string
  evidenceRef: string | null
  submittedBy: string | null
  submittedAt: string | null
  verifiedBy: string | null
  verifiedAt: string | null
  returnReason: string | null
  revision: number
}

export type FinanceCostHistoryItem = {
  id: string
  cruiseCostId: string
  cruiseId: string
  action: string
  previousActualVnd: number | null
  newActualVnd: number | null
  previousStatus: string | null
  newStatus: string | null
  evidenceRef: string | null
  note: string | null
  actorUserId: string | null
  occurredAt: string
}

export type SettlementReadinessView = {
  cruiseId: string
  cruiseCode: string
  cruiseStatus: string
  ready: boolean
  blockingIssues: readonly string[]
  warningIssues: readonly string[]
  commercialSourceCount: number
  crewSourceCount: number
  affectedSupplierIds: readonly string[]
  requiredActions: readonly string[]
}

export type SettlementLineView = {
  id: string
  sourceType: string
  sourceRefId: string | null
  description: string
  grossVnd: number
  commissionVnd: number
  payableVnd: number
  adjustmentReason: string | null
  createdAt: string | null
}

export type SettlementPaymentView = {
  id: string
  clientPaymentId: string | null
  amountVnd: number
  paymentDate: string
  evidenceRef: string | null
  note: string | null
  recordedAt: string | null
}

export type SupplierSettlementView = {
  id: string
  settlementCode: string
  cruiseId: string
  cruiseCode: string | null
  supplierId: string
  supplierName: string | null
  settlementType: string
  status: string
  paymentProgressStatus: string
  grossAmountVnd: number
  commissionAmountVnd: number
  payableAmountVnd: number
  adjustmentAmountVnd: number
  approvedAmountVnd: number
  paidAmountVnd: number
  outstandingAmountVnd: number
  revision: number
  createdAt: string | null
  finalizedAt: string | null
  lines: readonly SettlementLineView[]
  payments: readonly SettlementPaymentView[]
}

export type SupplierPayableRow = {
  supplierId: string
  supplierName: string
  supplierKind: string
  accruedPayableVnd: number
  approvedSettlementVnd: number
  paidVnd: number
  outstandingVnd: number
  unsettledAccruedVnd: number
  discrepancyVnd: number
}

export type SupplierPayablesPage = {
  totalAccruedPayableVnd: number
  totalPaidVnd: number
  totalOutstandingVnd: number
  totalSuppliers: number
  page: number
  size: number
  items: readonly SupplierPayableRow[]
}

export type SupplierStatementView = {
  supplierId: string
  supplierName: string
  commercialGrossVnd: number
  commercialCommissionVnd: number
  commercialPayableVnd: number
  crewRentalPayableVnd: number
  totalPayableVnd: number
  approvedSettlementVnd: number
  paidVnd: number
  outstandingVnd: number
  settlements: readonly SupplierSettlementView[]
}

export type BankTransactionView = {
  id: string
  providerEventId: string | null
  bookingId: string | null
  bookingCode: string | null
  cruiseId: string | null
  cruiseCode: string | null
  bankReferenceCode: string | null
  maskedAccount: string | null
  amountVnd: number
  currency: string
  verifiedAt: string | null
  transactionAt: string | null
}

export function decodeCostRow(raw: unknown): FinanceCostVerificationView {
  if (!isRecord(raw)) malformed('INVALID_FIN_COST', 'Dữ liệu khoản chi phí không hợp lệ.')
  return {
    id: str(raw, 'id'),
    cruiseId: str(raw, 'cruiseId'),
    cruiseCode: optStr(raw, 'cruiseCode'),
    cruiseTitle: optStr(raw, 'cruiseTitle'),
    costGroup: str(raw, 'costGroup'),
    costType: str(raw, 'costType'),
    description: str(raw, 'description'),
    estimatedVnd: num(raw, 'estimatedVnd'),
    actualVnd: optNum(raw, 'actualVnd'),
    verificationStatus: str(raw, 'verificationStatus', 'MISSING'),
    evidenceRef: optStr(raw, 'evidenceRef'),
    submittedBy: optStr(raw, 'submittedBy'),
    submittedAt: optStr(raw, 'submittedAt'),
    verifiedBy: optStr(raw, 'verifiedBy'),
    verifiedAt: optStr(raw, 'verifiedAt'),
    returnReason: optStr(raw, 'returnReason'),
    revision: num(raw, 'revision', 0),
  }
}

export function decodeSettlement(raw: unknown): SupplierSettlementView {
  if (!isRecord(raw)) malformed('INVALID_SETTLEMENT', 'Dữ liệu phiếu quyết toán không hợp lệ.')
  return {
    id: str(raw, 'id'),
    settlementCode: str(raw, 'settlementCode'),
    cruiseId: str(raw, 'cruiseId'),
    cruiseCode: optStr(raw, 'cruiseCode'),
    supplierId: str(raw, 'supplierId'),
    supplierName: optStr(raw, 'supplierName'),
    settlementType: str(raw, 'settlementType'),
    status: str(raw, 'status'),
    paymentProgressStatus: str(raw, 'paymentProgressStatus'),
    grossAmountVnd: num(raw, 'grossAmountVnd'),
    commissionAmountVnd: num(raw, 'commissionAmountVnd'),
    payableAmountVnd: num(raw, 'payableAmountVnd'),
    adjustmentAmountVnd: num(raw, 'adjustmentAmountVnd'),
    approvedAmountVnd: num(raw, 'approvedAmountVnd'),
    paidAmountVnd: num(raw, 'paidAmountVnd'),
    outstandingAmountVnd: num(raw, 'outstandingAmountVnd'),
    revision: num(raw, 'revision', 0),
    createdAt: optStr(raw, 'createdAt'),
    finalizedAt: optStr(raw, 'finalizedAt'),
    lines: Array.isArray(raw.lines)
      ? raw.lines.filter(isRecord).map(l => ({
          id: str(l, 'id'),
          sourceType: str(l, 'sourceType'),
          sourceRefId: optStr(l, 'sourceRefId'),
          description: str(l, 'description'),
          grossVnd: num(l, 'grossVnd'),
          commissionVnd: num(l, 'commissionVnd'),
          payableVnd: num(l, 'payableVnd'),
          adjustmentReason: optStr(l, 'adjustmentReason'),
          createdAt: optStr(l, 'createdAt'),
        }))
      : [],
    payments: Array.isArray(raw.payments)
      ? raw.payments.filter(isRecord).map(p => ({
          id: str(p, 'id'),
          clientPaymentId: optStr(p, 'clientPaymentId'),
          amountVnd: num(p, 'amountVnd'),
          paymentDate: str(p, 'paymentDate'),
          evidenceRef: optStr(p, 'evidenceRef'),
          note: optStr(p, 'note'),
          recordedAt: optStr(p, 'recordedAt'),
        }))
      : [],
  }
}

export function listFinanceCosts(params: {
  cruiseId?: string
  verificationStatus?: string
  costGroup?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  const query: Record<string, string | undefined> = {}
  if (params.cruiseId) query.cruiseId = params.cruiseId
  if (params.verificationStatus) query.verificationStatus = params.verificationStatus
  if (params.costGroup) query.costGroup = params.costGroup
  return cleanCoreRequest({
    method: 'GET',
    path: '/internal/finance/costs',
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => (Array.isArray(raw) ? raw.map(decodeCostRow) : []),
    fetchImpl: params.fetchImpl,
  })
}

export function verifyCruiseCost(params: {
  cruiseId: string
  costId: string
  revision: number
  note?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/costs/${params.costId}/verify`,
    auth: 'required',
    body: {
      revision: params.revision,
      ...(params.note?.trim() ? { note: params.note.trim() } : {}),
    },
    signal: params.signal,
    decode: decodeCostRow,
    fetchImpl: params.fetchImpl,
  })
}

export function returnCruiseCost(params: {
  cruiseId: string
  costId: string
  revision: number
  reason: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const trimmed = params.reason.trim()
  if (!trimmed) {
    throw new CleanCoreApiError({
      message: 'Vui lòng nhập lý do trả lại khoản chi phí.',
      status: 400,
      kind: 'config',
      code: 'RETURN_REASON_REQUIRED',
    })
  }
  return cleanCoreRequest({
    method: 'POST',
    path: `/cruises/${params.cruiseId}/costs/${params.costId}/return`,
    auth: 'required',
    body: { revision: params.revision, reason: trimmed },
    signal: params.signal,
    decode: decodeCostRow,
    fetchImpl: params.fetchImpl,
  })
}

export function listCruiseCostHistory(params: {
  cruiseId: string
  costId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/cruises/${params.cruiseId}/costs/${params.costId}/history`,
    auth: 'required',
    signal: params.signal,
    decode: (raw): readonly FinanceCostHistoryItem[] =>
      Array.isArray(raw)
        ? raw.filter(isRecord).map(h => ({
            id: str(h, 'id'),
            cruiseCostId: str(h, 'cruiseCostId'),
            cruiseId: str(h, 'cruiseId'),
            action: str(h, 'action'),
            previousActualVnd: optNum(h, 'previousActualVnd'),
            newActualVnd: optNum(h, 'newActualVnd'),
            previousStatus: optStr(h, 'previousStatus'),
            newStatus: optStr(h, 'newStatus'),
            evidenceRef: optStr(h, 'evidenceRef'),
            note: optStr(h, 'note'),
            actorUserId: optStr(h, 'actorUserId'),
            occurredAt: str(h, 'occurredAt'),
          }))
        : [],
    fetchImpl: params.fetchImpl,
  })
}

export function getCruiseSettlementReadiness(params: {
  cruiseId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/internal/finance/cruises/${params.cruiseId}/settlement-readiness`,
    auth: 'required',
    signal: params.signal,
    decode: (raw): SettlementReadinessView => {
      if (!isRecord(raw)) malformed('INVALID_SETTLEMENT_READINESS', 'Dữ liệu điều kiện quyết toán không hợp lệ.')
      const strList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
      return {
        cruiseId: str(raw, 'cruiseId', params.cruiseId),
        cruiseCode: str(raw, 'cruiseCode'),
        cruiseStatus: str(raw, 'cruiseStatus'),
        ready: raw.ready === true,
        blockingIssues: strList(raw.blockingIssues),
        warningIssues: strList(raw.warningIssues),
        commercialSourceCount: num(raw, 'commercialSourceCount', 0),
        crewSourceCount: num(raw, 'crewSourceCount', 0),
        affectedSupplierIds: strList(raw.affectedSupplierIds),
        requiredActions: strList(raw.requiredActions),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export function generateCruiseSettlements(params: {
  cruiseId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/internal/finance/cruises/${params.cruiseId}/settlements/generate`,
    auth: 'required',
    signal: params.signal,
    decode: raw => (Array.isArray(raw) ? raw.map(decodeSettlement) : []),
    fetchImpl: params.fetchImpl,
  })
}

export function listFinanceSettlements(params: {
  cruiseId?: string
  supplierId?: string
  status?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  const query: Record<string, string | undefined> = {}
  if (params.cruiseId) query.cruiseId = params.cruiseId
  if (params.supplierId) query.supplierId = params.supplierId
  if (params.status) query.status = params.status
  return cleanCoreRequest({
    method: 'GET',
    path: '/internal/finance/settlements',
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => (Array.isArray(raw) ? raw.map(decodeSettlement) : []),
    fetchImpl: params.fetchImpl,
  })
}

export function getFinanceSettlement(params: {
  settlementId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/internal/finance/settlements/${params.settlementId}`,
    auth: 'required',
    signal: params.signal,
    decode: decodeSettlement,
    fetchImpl: params.fetchImpl,
  })
}

export function finalizeSettlement(params: {
  settlementId: string
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/internal/finance/settlements/${params.settlementId}/finalize`,
    auth: 'required',
    body: { revision: params.revision },
    signal: params.signal,
    decode: decodeSettlement,
    fetchImpl: params.fetchImpl,
  })
}

export function recordSettlementPayment(params: {
  settlementId: string
  clientPaymentId: string
  amountVnd: number
  paymentDate: string
  evidenceRef?: string | null
  note?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/internal/finance/settlements/${params.settlementId}/payments`,
    auth: 'required',
    body: {
      clientPaymentId: params.clientPaymentId,
      amountVnd: params.amountVnd,
      paymentDate: params.paymentDate,
      evidenceRef: params.evidenceRef?.trim() || null,
      note: params.note?.trim() || null,
    },
    signal: params.signal,
    decode: decodeSettlement,
    fetchImpl: params.fetchImpl,
  })
}

export function addSettlementAdjustment(params: {
  settlementId: string
  revision: number
  amountVnd: number
  reason: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/internal/finance/settlements/${params.settlementId}/adjustments`,
    auth: 'required',
    body: {
      revision: params.revision,
      amountVnd: params.amountVnd,
      reason: params.reason.trim(),
    },
    signal: params.signal,
    decode: decodeSettlement,
    fetchImpl: params.fetchImpl,
  })
}

export function listSupplierPayables(params: {
  page?: number
  size?: number
  q?: string
  supplierKind?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  const query: Record<string, string | number | undefined> = {
    page: params.page ?? 0,
    size: params.size ?? 20,
  }
  if (params.q?.trim()) query.q = params.q.trim()
  if (params.supplierKind) query.supplierKind = params.supplierKind
  return cleanCoreRequest({
    method: 'GET',
    path: '/internal/finance/supplier-payables',
    auth: 'required',
    query,
    signal: params.signal,
    decode: (raw): SupplierPayablesPage => {
      if (!isRecord(raw) || !Array.isArray(raw.items)) {
        malformed('INVALID_SUPPLIER_PAYABLES', 'Dữ liệu công nợ đối tác không hợp lệ.')
      }
      return {
        totalAccruedPayableVnd: num(raw, 'totalAccruedPayableVnd', 0),
        totalPaidVnd: num(raw, 'totalPaidVnd', 0),
        totalOutstandingVnd: num(raw, 'totalOutstandingVnd', 0),
        totalSuppliers: num(raw, 'totalSuppliers', 0),
        page: num(raw, 'page', 0),
        size: num(raw, 'size', 20),
        items: raw.items.filter(isRecord).map(r => ({
          supplierId: str(r, 'supplierId'),
          supplierName: str(r, 'supplierName'),
          supplierKind: str(r, 'supplierKind'),
          accruedPayableVnd: num(r, 'accruedPayableVnd', 0),
          approvedSettlementVnd: num(r, 'approvedSettlementVnd', 0),
          paidVnd: num(r, 'paidVnd', 0),
          outstandingVnd: num(r, 'outstandingVnd', 0),
          unsettledAccruedVnd: num(r, 'unsettledAccruedVnd', 0),
          discrepancyVnd: num(r, 'discrepancyVnd', 0),
        })),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export function getSupplierStatement(params: {
  supplierId: string
  from?: string
  to?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const query: Record<string, string | undefined> = {}
  if (params.from) query.from = params.from
  if (params.to) query.to = params.to
  return cleanCoreRequest({
    method: 'GET',
    path: `/internal/finance/suppliers/${params.supplierId}/statement`,
    auth: 'required',
    query,
    signal: params.signal,
    decode: (raw): SupplierStatementView => {
      if (!isRecord(raw)) malformed('INVALID_SUPPLIER_STATEMENT', 'Sao kê tài chính đối tác không hợp lệ.')
      return {
        supplierId: str(raw, 'supplierId', params.supplierId),
        supplierName: str(raw, 'supplierName'),
        commercialGrossVnd: num(raw, 'commercialGrossVnd', 0),
        commercialCommissionVnd: num(raw, 'commercialCommissionVnd', 0),
        commercialPayableVnd: num(raw, 'commercialPayableVnd', 0),
        crewRentalPayableVnd: num(raw, 'crewRentalPayableVnd', 0),
        totalPayableVnd: num(raw, 'totalPayableVnd', 0),
        approvedSettlementVnd: num(raw, 'approvedSettlementVnd', 0),
        paidVnd: num(raw, 'paidVnd', 0),
        outstandingVnd: num(raw, 'outstandingVnd', 0),
        settlements: Array.isArray(raw.settlements) ? raw.settlements.map(decodeSettlement) : [],
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export function listBankTransactions(params: {
  from?: string
  to?: string
  cruiseId?: string
  q?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  const query: Record<string, string | undefined> = {}
  if (params.from) query.from = params.from
  if (params.to) query.to = params.to
  if (params.cruiseId) query.cruiseId = params.cruiseId
  if (params.q?.trim()) query.q = params.q.trim()
  return cleanCoreRequest({
    method: 'GET',
    path: '/internal/finance/bank-transactions',
    auth: 'required',
    query,
    signal: params.signal,
    decode: (raw): readonly BankTransactionView[] =>
      Array.isArray(raw)
        ? raw.filter(isRecord).map(r => ({
            id: str(r, 'id'),
            providerEventId: optStr(r, 'providerEventId'),
            bookingId: optStr(r, 'bookingId'),
            bookingCode: optStr(r, 'bookingCode'),
            cruiseId: optStr(r, 'cruiseId'),
            cruiseCode: optStr(r, 'cruiseCode'),
            bankReferenceCode: optStr(r, 'bankReferenceCode'),
            maskedAccount: optStr(r, 'maskedAccount'),
            amountVnd: num(r, 'amountVnd', 0),
            currency: str(r, 'currency', 'VND'),
            verifiedAt: optStr(r, 'verifiedAt'),
            transactionAt: optStr(r, 'transactionAt'),
          }))
        : [],
    fetchImpl: params.fetchImpl,
  })
}

export type CompletedFinanceCruiseOption = {
  cruiseId: string
  cruiseCode: string
}

export function listCompletedCruisesForSettlement(params: {
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  return cleanCoreRequest({
    method: 'GET',
    path: '/internal/finance/dashboard',
    auth: 'required',
    query: { status: 'COMPLETED' },
    signal: params.signal,
    decode: (raw): readonly CompletedFinanceCruiseOption[] => {
      if (!isRecord(raw) || !Array.isArray(raw.revenueByCruise)) return []
      const seen = new Map<string, CompletedFinanceCruiseOption>()
      for (const item of raw.revenueByCruise) {
        if (!isRecord(item)) continue
        const cruiseId = optStr(item, 'cruiseId')
        const cruiseCode = optStr(item, 'cruiseCode')
        if (cruiseId && cruiseCode && !seen.has(cruiseId)) {
          seen.set(cruiseId, { cruiseId, cruiseCode })
        }
      }
      return [...seen.values()]
    },
    fetchImpl: params.fetchImpl,
  })
}

export function listFinanceCruiseLookup(params: {
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  return cleanCoreRequest({
    method: 'GET',
    path: '/internal/finance/dashboard',
    auth: 'required',
    signal: params.signal,
    decode: (raw): ReadonlyMap<string, string> => {
      const map = new Map<string, string>()
      if (!isRecord(raw) || !Array.isArray(raw.revenueByCruise)) return map
      for (const item of raw.revenueByCruise) {
        if (!isRecord(item)) continue
        const cruiseId = optStr(item, 'cruiseId')
        const cruiseCode = optStr(item, 'cruiseCode')
        if (cruiseId && cruiseCode) {
          map.set(cruiseId, cruiseCode)
        }
      }
      return map
    },
    fetchImpl: params.fetchImpl,
  })
}
