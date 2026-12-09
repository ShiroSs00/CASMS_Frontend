import { ApiError } from '@/shared/api'
import { decodeCruisePackagePurchaseSelection, decodeCabinSelectionMode, fareUuid, type CruisePackagePurchaseSelection, type CabinSelectionMode } from '@/domain/cruise-package'
import { cabinKey, isCabinUuid, isWholeVnd, roomLimit } from '../model/cabin-only-booking'

export type QuoteRequest = {
  cruiseId: string
  cabinOnly?: true
  currency?: string | null
  paymentPlan?: 'FULL' | 'DEPOSIT' | 'STAGES' | null
  passengers: {
    cabinId: string | null
    tourPackageId?: string | null
    cabinSelectionMode?: CabinSelectionMode
    cabinGroupKey?: string
    farePackageOfferId?: string
    farePackagePriceRevisionId?: string
    servicePackageId?: string
    servicePackageRevision?: number
    packageVoucherCode?: string
    optionalInsuranceSelectionId?: string
  }[]
}

export type QuoteInstallmentPreview = {
  sequenceNo: number
  installmentType: string
  label: string
  percentage: number | null
  amount: number
  dueAt: string | null
}

export type QuoteLine = {
  cabinId: string | null
  cabinNumber: string | null
  cabinType: string | null
  deckNumber: number | null
  baseFare: number | null
  priceMultiplier: number | null
  cabinPrice: number | null
  tourPackageId: string | null
  packageName: string | null
  packagePrice: number | null
  itemTotal: number | null
  fareSelection: CruisePackagePurchaseSelection | null
  cabinSelectionMode: CabinSelectionMode | null
  cabinGroupKey: string | null
  roomRateApprovalRevision: number | null
  servicePackageId: string | null
  servicePackageRevision: number | null
  servicePackageGrossPrice: number | null
  servicePackageDiscountAmount: number | null
  servicePackageVoucherCode: string | null
  optionalInsuranceSelectionId: string | null
  optionalInsuranceAmount: number | null
  cabinTaxAmount: number | null
  packageTaxAmount: number | null
  cabinTaxCode: string | null
  cabinTaxRate: number | null
  packageTaxCode: string | null
  packageTaxRate: number | null
}

export type Quote = {
  quoteId: string
  cruiseId: string
  quoteCode: string | null
  cruiseCode: string | null
  departureDatetime: string | null
  policyVersion: string | null
  currency: string | null
  lineItems: QuoteLine[] | null
  subtotalCabinAmount: number | null
  subtotalPackageGrossAmount: number | null
  packageDiscountAmount: number | null
  subtotalPackageAmount: number | null
  subtotalInsuranceAmount: number | null
  subtotalAmount: number | null
  portFeesAmount: number | null
  taxesAmount: number | null
  taxesAndFeesAmount: number | null
  totalAmount: number | null
  paymentPlan: string | null
  depositAmount: number | null
  remainingAmount: number | null
  finalPaymentDueAt: string | null
  installments: QuoteInstallmentPreview[]
  eligiblePaymentPlans: ('FULL' | 'DEPOSIT' | 'STAGES')[]
  fingerprint: string | null
  issuedAt: string | null
  expiresAt: string | null
  status: string | null
}

type Row = Record<string, unknown>
const invalid = () => new ApiError('Thông tin báo giá chưa khớp hoặc không đầy đủ. Không thể dùng báo giá này để đặt chỗ.', 502)
function object(value: unknown): Row { if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid(); return value as Row }
function text(r: Row, key: string) { const v = r[key]; if (v == null) return null; if (typeof v !== 'string') throw invalid(); return v }
function number(r: Row, key: string) { const v = r[key]; if (v == null) return null; if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw invalid(); return v }
function safeInt(r: Row, key: string) { const v = r[key]; if (v == null) return null; if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) throw invalid(); return v }
function instant(r: Row, key: string) { const v = text(r, key); if (v != null && !Number.isFinite(Date.parse(v))) throw invalid(); return v }

export function decodeQuote(value: unknown, cruiseId: string, quoteId?: string): Quote {
  const r = object(value), id = text(r, 'quoteId'), cruise = text(r, 'cruiseId')
  if (!id || cruise !== cruiseId || (quoteId && id !== quoteId)) throw invalid()
  const raw = r.lineItems
  if (raw != null && !Array.isArray(raw)) throw invalid()

  const lineItems: QuoteLine[] | null = (raw as unknown[] | null | undefined)?.map(item => {
    const l = object(item)
    const fareSelection = l.fareSelection == null ? null : decodeCruisePackagePurchaseSelection(l.fareSelection)
    const cabinSelectionMode = l.cabinSelectionMode == null ? null : decodeCabinSelectionMode(l.cabinSelectionMode)
    const cabinGroupKey = text(l, 'cabinGroupKey')
    const roomRateApprovalRevision = safeInt(l, 'roomRateApprovalRevision')
    const result: QuoteLine = {
      roomRateApprovalRevision,
      cabinId: text(l, 'cabinId'),
      cabinNumber: text(l, 'cabinNumber'),
      cabinType: text(l, 'cabinType'),
      deckNumber: number(l, 'deckNumber'),
      baseFare: number(l, 'baseFare'),
      priceMultiplier: number(l, 'priceMultiplier'),
      cabinPrice: number(l, 'cabinPrice'),
      tourPackageId: text(l, 'tourPackageId'),
      packageName: text(l, 'packageName'),
      packagePrice: number(l, 'packagePrice'),
      itemTotal: number(l, 'itemTotal'),
      fareSelection,
      cabinSelectionMode,
      cabinGroupKey,
      servicePackageId: text(l, 'servicePackageId'),
      servicePackageRevision: safeInt(l, 'servicePackageRevision'),
      servicePackageGrossPrice: number(l, 'servicePackageGrossPrice'),
      servicePackageDiscountAmount: number(l, 'servicePackageDiscountAmount'),
      servicePackageVoucherCode: text(l, 'servicePackageVoucherCode'),
      optionalInsuranceSelectionId: text(l, 'optionalInsuranceSelectionId'),
      optionalInsuranceAmount: number(l, 'optionalInsuranceAmount'),
      cabinTaxAmount: number(l, 'cabinTaxAmount'),
      packageTaxAmount: number(l, 'packageTaxAmount'),
      cabinTaxCode: text(l, 'cabinTaxCode'),
      cabinTaxRate: number(l, 'cabinTaxRate'),
      packageTaxCode: text(l, 'packageTaxCode'),
      packageTaxRate: number(l, 'packageTaxRate'),
    }

    if (fareSelection) {
      if (roomRateApprovalRevision != null || !cabinSelectionMode || !cabinGroupKey || result.cabinType !== fareSelection.cabinType
        || result.itemTotal !== Number(fareSelection.amount) || result.baseFare != null || result.cabinPrice != null
        || result.packagePrice != null || result.tourPackageId != null) throw invalid()
      if (cabinSelectionMode === 'CATEGORY_HOLD' && (result.cabinId != null || result.cabinNumber != null || result.deckNumber != null)) throw invalid()
      if (!fareSelection.logicalCategoryId || !fareSelection.cabinMappingId || !fareSelection.physicalCabinIds.length) throw invalid()
      if (cabinSelectionMode === 'PHYSICAL_CABIN') {
        const cabinId = fareUuid(result.cabinId)
        if (!result.cabinNumber || !fareSelection.physicalCabinIds.includes(cabinId)) throw invalid()
      }
    } else if (roomRateApprovalRevision != null) {
      if (roomRateApprovalRevision <= 0
        || !isCabinUuid(result.cabinId) || !result.cabinNumber || !result.cabinType
        || cabinSelectionMode !== 'PHYSICAL_CABIN' || cabinGroupKey !== cabinKey(result.cabinId)
        || result.tourPackageId != null || result.baseFare != null || result.priceMultiplier != null
        || !isWholeVnd(result.cabinPrice)) throw invalid()

      // V3 optional service bundle validation
      const hasBundle = result.servicePackageId != null
      const bundlePrice = result.packagePrice ?? 0
      if (hasBundle) {
        if (result.servicePackageRevision == null || result.servicePackageRevision <= 0 || !isWholeVnd(result.packagePrice)) throw invalid()
        if (result.servicePackageGrossPrice != null || result.servicePackageDiscountAmount != null) {
          if (!isWholeVnd(result.servicePackageGrossPrice) || !isWholeVnd(result.servicePackageDiscountAmount)) throw invalid()
          if (result.servicePackageGrossPrice - result.servicePackageDiscountAmount !== result.packagePrice) throw invalid()
        }
      } else {
        if (bundlePrice !== 0 || result.servicePackageRevision != null || result.servicePackageGrossPrice != null
          || result.servicePackageDiscountAmount != null || result.servicePackageVoucherCode != null) throw invalid()
      }

      // V3 optional insurance validation (excluded from itemTotal)
      const hasInsurance = result.optionalInsuranceSelectionId != null
      if (hasInsurance) {
        if (!isWholeVnd(result.optionalInsuranceAmount)) throw invalid()
      } else if ((result.optionalInsuranceAmount ?? 0) !== 0) {
        throw invalid()
      }

      if (result.itemTotal !== result.cabinPrice + bundlePrice) throw invalid()
    } else if (cabinSelectionMode != null || cabinGroupKey != null) {
      throw invalid()
    }
    return result
  }) ?? null

  if (lineItems?.some(line => line.fareSelection) && lineItems.some(line => !line.fareSelection)) throw invalid()

  const subtotalCabinAmount = number(r, 'subtotalCabinAmount')
  const subtotalPackageGrossAmount = number(r, 'subtotalPackageGrossAmount')
  const packageDiscountAmount = number(r, 'packageDiscountAmount')
  const subtotalPackageAmount = number(r, 'subtotalPackageAmount')
  const subtotalInsuranceAmount = number(r, 'subtotalInsuranceAmount')
  const subtotalAmount = number(r, 'subtotalAmount')
  const portFeesAmount = number(r, 'portFeesAmount')
  const taxesAmount = number(r, 'taxesAmount')
  const taxesAndFeesAmount = number(r, 'taxesAndFeesAmount')
  const totalAmount = number(r, 'totalAmount')
  const depositAmount = number(r, 'depositAmount')
  const remainingAmount = number(r, 'remainingAmount')

  const roomLines = lineItems?.filter(line => line.roomRateApprovalRevision != null) ?? []
  if (roomLines.length) {
    if (roomLines.length !== lineItems?.length || r.currency !== 'VND') throw invalid()
    const byCabin = new Map<string, QuoteLine[]>()
    let cabinSubtotal = 0
    let packageSubtotal = 0
    let packageGrossSubtotal = 0
    let packageDiscountSubtotal = 0
    let hasAllLineGross = true
    let hasAllLineDiscount = true
    let insuranceSubtotal = 0
    for (const line of roomLines) {
      if (line.roomRateApprovalRevision !== roomLines[0].roomRateApprovalRevision) throw invalid()
      const list = byCabin.get(line.cabinId!) ?? []
      list.push(line)
      byCabin.set(line.cabinId!, list)
      cabinSubtotal += line.cabinPrice ?? 0
      packageSubtotal += line.packagePrice ?? 0
      if (line.servicePackageId != null) {
        if (line.servicePackageGrossPrice == null) hasAllLineGross = false
        else packageGrossSubtotal += line.servicePackageGrossPrice
        if (line.servicePackageDiscountAmount == null) hasAllLineDiscount = false
        else packageDiscountSubtotal += line.servicePackageDiscountAmount
      }
      insuranceSubtotal += line.optionalInsuranceAmount ?? 0
    }
    if (byCabin.size > roomLimit) throw invalid()
    for (const room of byCabin.values()) {
      if (room.length < 1 || room.length > 2) throw invalid()
      const first = room[0]
      if (room.some(l => l.cabinType !== first.cabinType || l.cabinNumber !== first.cabinNumber)) throw invalid()
      const priced = room.filter(l => (l.cabinPrice ?? 0) > 0)
      if (priced.length !== 1) throw invalid()
    }

    const expectedSubtotal = cabinSubtotal + packageSubtotal
    const amounts = [subtotalAmount, taxesAndFeesAmount, totalAmount, depositAmount, remainingAmount]
    const hasBreakdown = taxesAmount != null || portFeesAmount != null
    if (hasBreakdown && (!isWholeVnd(taxesAmount) || !isWholeVnd(portFeesAmount)
      || taxesAmount + portFeesAmount !== taxesAndFeesAmount)) throw invalid()
    if (!isWholeVnd(cabinSubtotal) || !isWholeVnd(packageSubtotal) || !isWholeVnd(insuranceSubtotal)
      || !isWholeVnd(expectedSubtotal) || amounts.some(amount => !isWholeVnd(amount))) throw invalid()
    if (subtotalAmount !== expectedSubtotal) throw invalid()
    if (subtotalCabinAmount != null && (!isWholeVnd(subtotalCabinAmount) || subtotalCabinAmount !== cabinSubtotal)) throw invalid()
    if (subtotalPackageAmount != null && (!isWholeVnd(subtotalPackageAmount) || subtotalPackageAmount !== packageSubtotal)) throw invalid()
    if (subtotalInsuranceAmount != null && (!isWholeVnd(subtotalInsuranceAmount) || subtotalInsuranceAmount !== insuranceSubtotal)) throw invalid()
    if (subtotalPackageGrossAmount != null && (!isWholeVnd(subtotalPackageGrossAmount) || (hasAllLineGross && subtotalPackageGrossAmount !== packageGrossSubtotal))) throw invalid()
    if (packageDiscountAmount != null && (!isWholeVnd(packageDiscountAmount) || (hasAllLineDiscount && packageDiscountAmount !== packageDiscountSubtotal))) throw invalid()
    if (subtotalPackageGrossAmount != null && packageDiscountAmount != null) {
      if (subtotalPackageGrossAmount - packageDiscountAmount !== packageSubtotal) throw invalid()
    }
    if (expectedSubtotal + (taxesAndFeesAmount as number) + insuranceSubtotal !== totalAmount
      || (depositAmount as number) + (remainingAmount as number) !== totalAmount) throw invalid()
  }

  if (r.installments != null && !Array.isArray(r.installments)) throw invalid()
  const rawInst = Array.isArray(r.installments) ? r.installments : []
  const installments: QuoteInstallmentPreview[] = rawInst.map(item => {
    const row = object(item)
    const seq = safeInt(row, 'sequenceNo')
    const amount = number(row, 'amount')
    if (seq == null || seq < 1 || amount == null) throw invalid()
    return {
      sequenceNo: seq,
      installmentType: text(row, 'installmentType') ?? 'Deposit',
      label: text(row, 'label') ?? 'Đợt thanh toán',
      percentage: number(row, 'percentage'),
      amount,
      dueAt: instant(row, 'dueAt'),
    }
  })
  const rawEligible = Array.isArray(r.eligiblePaymentPlans) ? r.eligiblePaymentPlans : []
  const eligiblePaymentPlans = rawEligible.filter((p): p is 'FULL' | 'DEPOSIT' | 'STAGES' => p === 'FULL' || p === 'DEPOSIT' || p === 'STAGES')

  return {
    quoteId: id,
    cruiseId,
    quoteCode: text(r, 'quoteCode'),
    cruiseCode: text(r, 'cruiseCode'),
    departureDatetime: instant(r, 'departureDatetime'),
    policyVersion: text(r, 'policyVersion'),
    currency: text(r, 'currency'),
    lineItems,
    subtotalCabinAmount,
    subtotalPackageGrossAmount,
    packageDiscountAmount,
    subtotalPackageAmount,
    subtotalInsuranceAmount,
    subtotalAmount,
    portFeesAmount,
    taxesAmount,
    taxesAndFeesAmount,
    totalAmount,
    paymentPlan: text(r, 'paymentPlan'),
    depositAmount,
    remainingAmount,
    finalPaymentDueAt: instant(r, 'finalPaymentDueAt'),
    installments,
    eligiblePaymentPlans,
    fingerprint: text(r, 'fingerprint'),
    issuedAt: instant(r, 'issuedAt'),
    expiresAt: instant(r, 'expiresAt'),
    status: text(r, 'status'),
  }
}
