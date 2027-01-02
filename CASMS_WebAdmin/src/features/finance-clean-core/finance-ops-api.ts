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

function strictSafeInt(
  o: Record<string, unknown>,
  key: string,
  code: string,
  label: string,
  options: { nonNegative?: boolean } = {},
): number {
  const v = o[key]
  if (typeof v !== 'number' || !Number.isFinite(v) || !Number.isSafeInteger(v)) {
    malformed(code, `${label} không hợp lệ (yêu cầu số nguyên an toàn VND cho trường ${key}).`)
  }
  if (options.nonNegative && v < 0) {
    malformed(code, `${label} không hợp lệ (giá trị âm không được phép cho trường ${key}).`)
  }
  return v
}

function strictRequiredStr(
  o: Record<string, unknown>,
  key: string,
  code: string,
  label: string,
): string {
  const v = o[key]
  if (typeof v !== 'string' || !v.trim()) {
    malformed(code, `${label} thiếu định danh hợp lệ cho trường ${key}.`)
  }
  return v.trim()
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

export type FinanceObligationGrainView = {
  supplierId: string
  cruiseId: string
  cruiseCode: string
  cruiseStatus: string
  settlementType: string
  settlementId: string | null
  settlementCode: string | null
  settlementStatus: string | null
  obligationStatus: string
  paymentProgressStatus: string
  canRecordPayment: boolean
  readinessBlocker: string | null
  baseAmountVnd: number
  adjustmentVnd: number
  finalizedApprovedVnd: number
  plannedCommittedVnd: number
  inProgressVnd: number
  pendingSettlementVnd: number
  paidVnd: number
  outstandingFinalizedVnd: number
  totalOpenObligationVnd: number
  discrepancyVnd: number
  dueDate: string | null
  dueDateStatus: string | null
  isOverdue: boolean | null
  overdueDays: number | null
  overdueFinalizedVnd: number
  unknownDueDateOutstandingVnd: number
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
  obligationStatus: string | null
  canRecordPayment: boolean
  dueDate: string | null
  dueDateStatus: string | null
  isOverdue: boolean | null
  overdueDays: number | null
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
  plannedCommittedVnd: number
  inProgressVnd: number
  pendingSettlementVnd: number
  outstandingFinalizedVnd: number
  totalOpenObligationVnd: number
  adjustmentVnd: number
  overdueFinalizedVnd: number
  unknownDueDateOutstandingVnd: number
  hasCanonicalBreakdown: boolean
}

export type SupplierPayablesPage = {
  totalAccruedPayableVnd: number
  totalPaidVnd: number
  totalOutstandingVnd: number
  totalFinalizedApprovedVnd: number
  totalFinalizedOutstandingVnd: number
  totalPendingSettlementVnd: number
  totalPlannedCommittedVnd: number
  totalInProgressVnd: number
  totalOpenObligationVnd: number
  totalDiscrepancyVnd: number
  totalOverdueFinalizedVnd: number
  totalUnknownDueDateOutstandingVnd: number
  hasCanonicalBreakdown: boolean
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
  plannedCommittedVnd: number
  inProgressVnd: number
  pendingSettlementVnd: number
  outstandingFinalizedVnd: number
  totalOpenObligationVnd: number
  adjustmentVnd: number
  discrepancyVnd: number
  overdueFinalizedVnd: number
  unknownDueDateOutstandingVnd: number
  hasCanonicalBreakdown: boolean
  obligationBreakdown: readonly FinanceObligationGrainView[]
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

function decodeObligationGrain(raw: Record<string, unknown>): FinanceObligationGrainView {
  return {
    supplierId: str(raw, 'supplierId'),
    cruiseId: str(raw, 'cruiseId'),
    cruiseCode: str(raw, 'cruiseCode'),
    cruiseStatus: str(raw, 'cruiseStatus'),
    settlementType: str(raw, 'settlementType'),
    settlementId: optStr(raw, 'settlementId'),
    settlementCode: optStr(raw, 'settlementCode'),
    settlementStatus: optStr(raw, 'settlementStatus'),
    obligationStatus: str(raw, 'obligationStatus'),
    paymentProgressStatus: str(raw, 'paymentProgressStatus', 'NOT_PAYABLE'),
    canRecordPayment: raw.canRecordPayment === true,
    readinessBlocker: optStr(raw, 'readinessBlocker'),
    baseAmountVnd: num(raw, 'baseAmountVnd', 0),
    adjustmentVnd: num(raw, 'adjustmentVnd', 0),
    finalizedApprovedVnd: num(raw, 'finalizedApprovedVnd', 0),
    plannedCommittedVnd: num(raw, 'plannedCommittedVnd', 0),
    inProgressVnd: num(raw, 'inProgressVnd', 0),
    pendingSettlementVnd: num(raw, 'pendingSettlementVnd', 0),
    paidVnd: num(raw, 'paidVnd', 0),
    outstandingFinalizedVnd: num(raw, 'outstandingFinalizedVnd', 0),
    totalOpenObligationVnd: num(raw, 'totalOpenObligationVnd', 0),
    discrepancyVnd: num(raw, 'discrepancyVnd', 0),
    dueDate: optStr(raw, 'dueDate'),
    dueDateStatus: optStr(raw, 'dueDateStatus'),
    isOverdue: typeof raw.isOverdue === 'boolean' ? raw.isOverdue : null,
    overdueDays: optNum(raw, 'overdueDays'),
    overdueFinalizedVnd: num(raw, 'overdueFinalizedVnd', 0),
    unknownDueDateOutstandingVnd: num(raw, 'unknownDueDateOutstandingVnd', 0),
  }
}

export function decodeSettlement(raw: unknown): SupplierSettlementView {
  if (!isRecord(raw)) malformed('INVALID_SETTLEMENT', 'Dữ liệu phiếu quyết toán không hợp lệ.')
  const status = str(raw, 'status')
  const outstandingAmountVnd = num(raw, 'outstandingAmountVnd')
  const approvedAmountVnd = num(raw, 'approvedAmountVnd')
  const paidAmountVnd = num(raw, 'paidAmountVnd')
  const obligationStatus = optStr(raw, 'obligationStatus')
    ?? ((status === 'FINALIZED' || status === 'PAID') && approvedAmountVnd === 0 ? 'ZERO_OBLIGATION' : null)
  const canRecordPayment =
    typeof raw.canRecordPayment === 'boolean'
      ? raw.canRecordPayment
      : status.trim().toUpperCase() === 'FINALIZED' && outstandingAmountVnd > 0 && approvedAmountVnd > 0
  return {
    id: str(raw, 'id'),
    settlementCode: str(raw, 'settlementCode'),
    cruiseId: str(raw, 'cruiseId'),
    cruiseCode: optStr(raw, 'cruiseCode'),
    supplierId: str(raw, 'supplierId'),
    supplierName: optStr(raw, 'supplierName'),
    settlementType: str(raw, 'settlementType'),
    status,
    paymentProgressStatus: str(raw, 'paymentProgressStatus'),
    obligationStatus,
    canRecordPayment,
    dueDate: optStr(raw, 'dueDate'),
    dueDateStatus: optStr(raw, 'dueDateStatus'),
    isOverdue: typeof raw.isOverdue === 'boolean' ? raw.isOverdue : null,
    overdueDays: optNum(raw, 'overdueDays'),
    grossAmountVnd: num(raw, 'grossAmountVnd'),
    commissionAmountVnd: num(raw, 'commissionAmountVnd'),
    payableAmountVnd: num(raw, 'payableAmountVnd'),
    adjustmentAmountVnd: num(raw, 'adjustmentAmountVnd'),
    approvedAmountVnd,
    paidAmountVnd,
    outstandingAmountVnd,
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
  dueDate?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const trimmedDue = params.dueDate?.trim() ?? ''
  return cleanCoreRequest({
    method: 'POST',
    path: `/internal/finance/settlements/${params.settlementId}/finalize`,
    auth: 'required',
    body: {
      revision: params.revision,
      ...(trimmedDue ? { dueDate: trimmedDue } : {}),
    },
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
      const PAGE_CANONICAL_KEYS = [
        'totalFinalizedApprovedVnd',
        'totalFinalizedOutstandingVnd',
        'totalPendingSettlementVnd',
        'totalPlannedCommittedVnd',
        'totalInProgressVnd',
        'totalOpenObligationVnd',
        'totalDiscrepancyVnd',
        'totalOverdueFinalizedVnd',
        'totalUnknownDueDateOutstandingVnd',
      ] as const
      const presentPageCanonical = PAGE_CANONICAL_KEYS.filter(k => raw[k] !== undefined)
      if (presentPageCanonical.length > 0 && presentPageCanonical.length < PAGE_CANONICAL_KEYS.length) {
        malformed(
          'PARTIAL_CANONICAL_SUPPLIER_PAYABLES',
          'Dữ liệu tổng hợp công nợ đối tác thiếu trường chuẩn V52 (không trộn dữ liệu thiếu với mặc định 0).',
        )
      }
      const hasCanonicalBreakdown = presentPageCanonical.length === PAGE_CANONICAL_KEYS.length

      const totalAccruedPayableVnd = strictSafeInt(raw, 'totalAccruedPayableVnd', 'INVALID_PAYABLES_ACCRUED', 'Tổng phát sinh phải trả', { nonNegative: true })
      const totalPaidVnd = strictSafeInt(raw, 'totalPaidVnd', 'INVALID_PAYABLES_PAID', 'Tổng đã thanh toán', { nonNegative: true })
      const totalOutstandingVnd = strictSafeInt(raw, 'totalOutstandingVnd', 'INVALID_PAYABLES_OUTSTANDING', 'Tổng còn phải trả', { nonNegative: true })
      const totalSuppliers = strictSafeInt(raw, 'totalSuppliers', 'INVALID_PAYABLES_COUNT', 'Tổng số đối tác', { nonNegative: true })
      const page = strictSafeInt(raw, 'page', 'INVALID_PAYABLES_PAGE', 'Chỉ số trang công nợ', { nonNegative: true })
      const size = strictSafeInt(raw, 'size', 'INVALID_PAYABLES_SIZE', 'Kích thước trang công nợ', { nonNegative: true })

      const totalFinalizedApprovedVnd = hasCanonicalBreakdown
        ? strictSafeInt(raw, 'totalFinalizedApprovedVnd', 'INVALID_PAYABLES_FINALIZED_APPROVED', 'Tổng đã chốt duyệt', { nonNegative: true })
        : 0
      const totalFinalizedOutstandingVnd = hasCanonicalBreakdown
        ? strictSafeInt(raw, 'totalFinalizedOutstandingVnd', 'INVALID_PAYABLES_FINALIZED_OUTSTANDING', 'Tổng đã chốt chờ trả', { nonNegative: true })
        : totalOutstandingVnd
      const totalPendingSettlementVnd = hasCanonicalBreakdown
        ? strictSafeInt(raw, 'totalPendingSettlementVnd', 'INVALID_PAYABLES_PENDING_SETTLEMENT', 'Tổng chờ lập/chốt quyết toán', { nonNegative: true })
        : 0
      const totalPlannedCommittedVnd = hasCanonicalBreakdown
        ? strictSafeInt(raw, 'totalPlannedCommittedVnd', 'INVALID_PAYABLES_PLANNED', 'Tổng dự kiến đã cam kết', { nonNegative: true })
        : 0
      const totalInProgressVnd = hasCanonicalBreakdown
        ? strictSafeInt(raw, 'totalInProgressVnd', 'INVALID_PAYABLES_IN_PROGRESS', 'Tổng chuyến đang chạy', { nonNegative: true })
        : 0
      const totalOpenObligationVnd = hasCanonicalBreakdown
        ? strictSafeInt(raw, 'totalOpenObligationVnd', 'INVALID_PAYABLES_OPEN_OBLIGATION', 'Tổng nghĩa vụ mở', { nonNegative: true })
        : totalOutstandingVnd
      const totalDiscrepancyVnd = hasCanonicalBreakdown
        ? strictSafeInt(raw, 'totalDiscrepancyVnd', 'INVALID_PAYABLES_DISCREPANCY', 'Tổng chênh lệch quyết toán')
        : 0
      const totalOverdueFinalizedVnd = hasCanonicalBreakdown
        ? strictSafeInt(raw, 'totalOverdueFinalizedVnd', 'INVALID_PAYABLES_OVERDUE', 'Tổng quá hạn thanh toán', { nonNegative: true })
        : 0
      const totalUnknownDueDateOutstandingVnd = hasCanonicalBreakdown
        ? strictSafeInt(raw, 'totalUnknownDueDateOutstandingVnd', 'INVALID_PAYABLES_UNKNOWN_DUE', 'Tổng chưa rõ hạn thanh toán', { nonNegative: true })
        : 0

      const ROW_CANONICAL_KEYS = [
        'plannedCommittedVnd',
        'inProgressVnd',
        'pendingSettlementVnd',
        'outstandingFinalizedVnd',
        'totalOpenObligationVnd',
        'adjustmentVnd',
        'overdueFinalizedVnd',
        'unknownDueDateOutstandingVnd',
      ] as const

      const items = raw.items.map((entry, idx) => {
        if (!isRecord(entry)) {
          malformed('MALFORMED_SUPPLIER_PAYABLE_ROW', `Dòng công nợ đối tác #${idx + 1} không hợp lệ.`)
        }
        const supplierId = strictRequiredStr(entry, 'supplierId', 'INVALID_PAYABLE_ROW_SUPPLIER_ID', `Dòng công nợ #${idx + 1}`)
        const supplierName = strictRequiredStr(entry, 'supplierName', 'INVALID_PAYABLE_ROW_SUPPLIER_NAME', `Dòng công nợ #${idx + 1}`)
        const supplierKind = strictRequiredStr(entry, 'supplierKind', 'INVALID_PAYABLE_ROW_SUPPLIER_KIND', `Dòng công nợ #${idx + 1}`)

        const accruedPayableVnd = strictSafeInt(entry, 'accruedPayableVnd', 'INVALID_PAYABLE_ROW_ACCRUED', `Phát sinh của ${supplierName}`, { nonNegative: true })
        const approvedSettlementVnd = strictSafeInt(entry, 'approvedSettlementVnd', 'INVALID_PAYABLE_ROW_APPROVED', `Đã quyết toán của ${supplierName}`, { nonNegative: true })
        const paidVnd = strictSafeInt(entry, 'paidVnd', 'INVALID_PAYABLE_ROW_PAID', `Đã thanh toán của ${supplierName}`, { nonNegative: true })
        const outstandingVnd = strictSafeInt(entry, 'outstandingVnd', 'INVALID_PAYABLE_ROW_OUTSTANDING', `Còn phải trả của ${supplierName}`, { nonNegative: true })
        const unsettledAccruedVnd = strictSafeInt(entry, 'unsettledAccruedVnd', 'INVALID_PAYABLE_ROW_UNSETTLED', `Chưa lập phiếu của ${supplierName}`, { nonNegative: true })
        const discrepancyVnd = strictSafeInt(entry, 'discrepancyVnd', 'INVALID_PAYABLE_ROW_DISCREPANCY', `Chênh lệch của ${supplierName}`)

        const presentRowCanonical = ROW_CANONICAL_KEYS.filter(k => entry[k] !== undefined)
        if (presentRowCanonical.length > 0 && presentRowCanonical.length < ROW_CANONICAL_KEYS.length) {
          malformed(
            'PARTIAL_CANONICAL_SUPPLIER_PAYABLE_ROW',
            `Dòng công nợ của ${supplierName} thiếu trường chuẩn V52 (không trộn dữ liệu thiếu với mặc định 0).`,
          )
        }
        const rowCanonical = presentRowCanonical.length === ROW_CANONICAL_KEYS.length
        if (hasCanonicalBreakdown && !rowCanonical) {
          malformed(
            'PARTIAL_CANONICAL_SUPPLIER_PAYABLE_ROW',
            `Dòng công nợ của ${supplierName} thiếu cấu trúc chuẩn V52 so với phần tổng hợp.`,
          )
        }

        return {
          supplierId,
          supplierName,
          supplierKind,
          accruedPayableVnd,
          approvedSettlementVnd,
          paidVnd,
          outstandingVnd,
          unsettledAccruedVnd,
          discrepancyVnd,
          plannedCommittedVnd: rowCanonical
            ? strictSafeInt(entry, 'plannedCommittedVnd', 'INVALID_PAYABLE_ROW_PLANNED', `Dự kiến cam kết của ${supplierName}`, { nonNegative: true })
            : 0,
          inProgressVnd: rowCanonical
            ? strictSafeInt(entry, 'inProgressVnd', 'INVALID_PAYABLE_ROW_IN_PROGRESS', `Đang chạy của ${supplierName}`, { nonNegative: true })
            : 0,
          pendingSettlementVnd: rowCanonical
            ? strictSafeInt(entry, 'pendingSettlementVnd', 'INVALID_PAYABLE_ROW_PENDING', `Chờ quyết toán của ${supplierName}`, { nonNegative: true })
            : unsettledAccruedVnd,
          outstandingFinalizedVnd: rowCanonical
            ? strictSafeInt(entry, 'outstandingFinalizedVnd', 'INVALID_PAYABLE_ROW_FINALIZED_OUTSTANDING', `Đã chốt chờ trả của ${supplierName}`, { nonNegative: true })
            : outstandingVnd,
          totalOpenObligationVnd: rowCanonical
            ? strictSafeInt(entry, 'totalOpenObligationVnd', 'INVALID_PAYABLE_ROW_OPEN_OBLIGATION', `Tổng nghĩa vụ mở của ${supplierName}`, { nonNegative: true })
            : outstandingVnd,
          adjustmentVnd: rowCanonical
            ? strictSafeInt(entry, 'adjustmentVnd', 'INVALID_PAYABLE_ROW_ADJUSTMENT', `Điều chỉnh của ${supplierName}`)
            : 0,
          overdueFinalizedVnd: rowCanonical
            ? strictSafeInt(entry, 'overdueFinalizedVnd', 'INVALID_PAYABLE_ROW_OVERDUE', `Quá hạn thanh toán của ${supplierName}`, { nonNegative: true })
            : 0,
          unknownDueDateOutstandingVnd: rowCanonical
            ? strictSafeInt(entry, 'unknownDueDateOutstandingVnd', 'INVALID_PAYABLE_ROW_UNKNOWN_DUE', `Chưa rõ hạn thanh toán của ${supplierName}`, { nonNegative: true })
            : 0,
          hasCanonicalBreakdown: rowCanonical,
        }
      })

      return {
        totalAccruedPayableVnd,
        totalPaidVnd,
        totalOutstandingVnd,
        totalFinalizedApprovedVnd,
        totalFinalizedOutstandingVnd,
        totalPendingSettlementVnd,
        totalPlannedCommittedVnd,
        totalInProgressVnd,
        totalOpenObligationVnd,
        totalDiscrepancyVnd,
        totalOverdueFinalizedVnd,
        totalUnknownDueDateOutstandingVnd,
        hasCanonicalBreakdown,
        totalSuppliers,
        page,
        size,
        items,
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
      const hasCanonicalBreakdown =
        Array.isArray(raw.obligationBreakdown)
        || typeof raw.outstandingFinalizedVnd === 'number'
      const approvedSettlementVnd = num(raw, 'approvedSettlementVnd', 0)
      const paidVnd = num(raw, 'paidVnd', 0)
      const outstandingVnd = num(raw, 'outstandingVnd', 0)
      return {
        supplierId: str(raw, 'supplierId', params.supplierId),
        supplierName: str(raw, 'supplierName'),
        commercialGrossVnd: num(raw, 'commercialGrossVnd', 0),
        commercialCommissionVnd: num(raw, 'commercialCommissionVnd', 0),
        commercialPayableVnd: num(raw, 'commercialPayableVnd', 0),
        crewRentalPayableVnd: num(raw, 'crewRentalPayableVnd', 0),
        totalPayableVnd: num(raw, 'totalPayableVnd', 0),
        approvedSettlementVnd,
        paidVnd,
        outstandingVnd,
        plannedCommittedVnd: num(raw, 'plannedCommittedVnd', 0),
        inProgressVnd: num(raw, 'inProgressVnd', 0),
        pendingSettlementVnd: num(raw, 'pendingSettlementVnd', 0),
        outstandingFinalizedVnd: hasCanonicalBreakdown
          ? num(raw, 'outstandingFinalizedVnd', 0)
          : Math.max(0, approvedSettlementVnd - paidVnd),
        totalOpenObligationVnd: hasCanonicalBreakdown ? num(raw, 'totalOpenObligationVnd', 0) : outstandingVnd,
        adjustmentVnd: num(raw, 'adjustmentVnd', 0),
        discrepancyVnd: num(raw, 'discrepancyVnd', 0),
        overdueFinalizedVnd: num(raw, 'overdueFinalizedVnd', 0),
        unknownDueDateOutstandingVnd: num(raw, 'unknownDueDateOutstandingVnd', 0),
        hasCanonicalBreakdown,
        obligationBreakdown: Array.isArray(raw.obligationBreakdown)
          ? raw.obligationBreakdown.filter(isRecord).map(decodeObligationGrain)
          : [],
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
