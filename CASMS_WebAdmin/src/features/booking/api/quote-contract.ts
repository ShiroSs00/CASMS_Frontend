import {ApiError} from '@/shared/api'
import {decodeCruisePackagePurchaseSelection,decodeCabinSelectionMode,fareUuid,type CruisePackagePurchaseSelection,type CabinSelectionMode} from '@/domain/cruise-package'

import { cabinKey, isCabinUuid, isWholeVnd, roomLimit } from '../model/cabin-only-booking'

export type QuoteRequest={
  cruiseId:string
  cabinOnly?:true
  currency?:string|null
  paymentPlan?:'FULL'|'DEPOSIT'|'STAGES'|null
  passengers:{
    cabinId:string|null
    tourPackageId?:string|null
    cabinSelectionMode?:CabinSelectionMode
    cabinGroupKey?:string
    farePackageOfferId?:string
    farePackagePriceRevisionId?:string
    servicePackageId?:string|null
    servicePackageRevision?:number|null
    packageVoucherCode?:string|null
    optionalInsuranceSelectionId?:string|null
  }[]
}

export type QuoteLine={
  cabinId:string|null
  cabinNumber:string|null
  cabinType:string|null
  deckNumber:number|null
  baseFare:number|null
  priceMultiplier:number|null
  cabinPrice:number|null
  tourPackageId:string|null
  packageName:string|null
  packagePrice:number|null
  itemTotal:number|null
  fareSelection:CruisePackagePurchaseSelection|null
  cabinSelectionMode:CabinSelectionMode|null
  cabinGroupKey:string|null
  roomRateApprovalRevision:number|null
  servicePackageId:string|null
  servicePackageRevision:number|null
  servicePackageGrossPrice:number|null
  servicePackageDiscountAmount:number|null
  servicePackageVoucherCode:string|null
  optionalInsuranceSelectionId:string|null
  optionalInsuranceAmount:number|null
  cabinTaxAmount:number|null
  packageTaxAmount:number|null
  cabinTaxCode:string|null
  cabinTaxRate:number|null
  packageTaxCode:string|null
  packageTaxRate:number|null
}

export type Quote={
  quoteId:string
  cruiseId:string
  quoteCode:string|null
  cruiseCode:string|null
  departureDatetime:string|null
  policyVersion:string|null
  currency:string|null
  lineItems:QuoteLine[]|null
  subtotalCabinAmount:number|null
  subtotalPackageGrossAmount:number|null
  packageDiscountAmount:number|null
  subtotalPackageAmount:number|null
  subtotalInsuranceAmount:number|null
  subtotalAmount:number|null
  portFeesAmount:number|null
  taxesAmount:number|null
  taxesAndFeesAmount:number|null
  totalAmount:number|null
  paymentPlan:string|null
  depositAmount:number|null
  remainingAmount:number|null
  finalPaymentDueAt:string|null
  fingerprint:string|null
  issuedAt:string|null
  expiresAt:string|null
  status:string|null
}

type Row=Record<string,unknown>
const invalid=()=>new ApiError('Thông tin báo giá chưa khớp hoặc không đầy đủ. Không thể dùng báo giá này để đặt chỗ.',502)
function object(value:unknown):Row {if(!value||typeof value!=='object'||Array.isArray(value))throw invalid();return value as Row}
function text(r:Row,key:string){const v=r[key];if(v==null)return null;if(typeof v!=='string')throw invalid();return v}
function number(r:Row,key:string){const v=r[key];if(v==null)return null;if(typeof v!=='number'||!Number.isFinite(v)||v<0)throw invalid();return v}
function revision(r:Row,key:string){const v=r[key];if(v==null)return null;if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0)throw invalid();return v}
function instant(r:Row,key:string){const v=text(r,key);if(v!=null&&!Number.isFinite(Date.parse(v)))throw invalid();return v}

export function decodeQuote(value:unknown,cruiseId:string,quoteId?:string):Quote {
  const r=object(value),id=text(r,'quoteId'),cruise=text(r,'cruiseId')
  if(!id||cruise!==cruiseId||quoteId&&id!==quoteId)throw invalid()
  const raw=r.lineItems;if(raw!=null&&!Array.isArray(raw))throw invalid()
  const lineItems=(raw as unknown[]|null|undefined)?.map(value=>{
    const l=object(value),fareSelection=l.fareSelection==null?null:decodeCruisePackagePurchaseSelection(l.fareSelection)
    const cabinSelectionMode=l.cabinSelectionMode==null?null:decodeCabinSelectionMode(l.cabinSelectionMode),cabinGroupKey=text(l,'cabinGroupKey')
    const roomRateApprovalRevision=number(l,'roomRateApprovalRevision')
    const result:QuoteLine={
      roomRateApprovalRevision,
      cabinId:text(l,'cabinId'),
      cabinNumber:text(l,'cabinNumber'),
      cabinType:text(l,'cabinType'),
      deckNumber:number(l,'deckNumber'),
      baseFare:number(l,'baseFare'),
      priceMultiplier:number(l,'priceMultiplier'),
      cabinPrice:number(l,'cabinPrice'),
      tourPackageId:text(l,'tourPackageId'),
      packageName:text(l,'packageName'),
      packagePrice:number(l,'packagePrice'),
      itemTotal:number(l,'itemTotal'),
      fareSelection,
      cabinSelectionMode,
      cabinGroupKey,
      servicePackageId:text(l,'servicePackageId'),
      servicePackageRevision:revision(l,'servicePackageRevision'),
      servicePackageGrossPrice:number(l,'servicePackageGrossPrice'),
      servicePackageDiscountAmount:number(l,'servicePackageDiscountAmount'),
      servicePackageVoucherCode:text(l,'servicePackageVoucherCode'),
      optionalInsuranceSelectionId:text(l,'optionalInsuranceSelectionId'),
      optionalInsuranceAmount:number(l,'optionalInsuranceAmount'),
      cabinTaxAmount:number(l,'cabinTaxAmount'),
      packageTaxAmount:number(l,'packageTaxAmount'),
      cabinTaxCode:text(l,'cabinTaxCode'),
      cabinTaxRate:number(l,'cabinTaxRate'),
      packageTaxCode:text(l,'packageTaxCode'),
      packageTaxRate:number(l,'packageTaxRate'),
    }
    if(fareSelection){
      if(roomRateApprovalRevision!=null||!cabinSelectionMode||!cabinGroupKey||result.cabinType!==fareSelection.cabinType||result.itemTotal!==Number(fareSelection.amount)||result.baseFare!=null||result.cabinPrice!=null||result.packagePrice!=null||result.tourPackageId!=null||result.servicePackageId!=null||result.optionalInsuranceSelectionId!=null)throw invalid()
      if(cabinSelectionMode==='CATEGORY_HOLD'&&(result.cabinId!=null||result.cabinNumber!=null||result.deckNumber!=null))throw invalid()
      if(!fareSelection.logicalCategoryId||!fareSelection.cabinMappingId||!fareSelection.physicalCabinIds.length)throw invalid()
      if(cabinSelectionMode==='PHYSICAL_CABIN'){
        const cabinId=fareUuid(result.cabinId)
        if(!result.cabinNumber||!fareSelection.physicalCabinIds.includes(cabinId))throw invalid()
      }
    } else if (roomRateApprovalRevision != null) {
      if (!Number.isSafeInteger(roomRateApprovalRevision) || roomRateApprovalRevision <= 0
        || !isCabinUuid(result.cabinId) || !result.cabinNumber || !result.cabinType
        || cabinSelectionMode !== 'PHYSICAL_CABIN' || cabinGroupKey !== cabinKey(result.cabinId)
        || result.tourPackageId != null
        || result.baseFare != null || result.priceMultiplier != null
        || !isWholeVnd(result.cabinPrice) || result.itemTotal == null) throw invalid()
      if (result.servicePackageId != null) {
        fareUuid(result.servicePackageId)
        if (result.servicePackageRevision == null || result.servicePackageRevision < 1) throw invalid()
        if (result.servicePackageGrossPrice != null && result.servicePackageDiscountAmount != null && result.packagePrice != null) {
          if (Math.abs((result.servicePackageGrossPrice - result.servicePackageDiscountAmount) - result.packagePrice) > 0.01) throw invalid()
        }
      } else if (result.packagePrice != null && result.packagePrice > 0) {
        throw invalid()
      }
      if (result.optionalInsuranceSelectionId != null) {
        fareUuid(result.optionalInsuranceSelectionId)
        if (result.optionalInsuranceAmount == null || result.optionalInsuranceAmount <= 0) throw invalid()
      } else if (result.optionalInsuranceAmount != null && result.optionalInsuranceAmount > 0) {
        throw invalid()
      }
      const expectedTotal = result.cabinPrice + (result.packagePrice ?? 0) + (result.optionalInsuranceAmount ?? 0)
      if (Math.abs(expectedTotal - result.itemTotal) > 0.01) throw invalid()
    } else if (cabinSelectionMode != null || cabinGroupKey != null) throw invalid()
    return result
  })??null
  if(lineItems?.some(line=>line.fareSelection)&&lineItems.some(line=>!line.fareSelection))throw invalid()
  const roomLines = lineItems?.filter(line => line.roomRateApprovalRevision != null) ?? []
  const subtotalCabinAmount = number(r, 'subtotalCabinAmount')
  const subtotalPackageGrossAmount = number(r, 'subtotalPackageGrossAmount')
  const packageDiscountAmount = number(r, 'packageDiscountAmount')
  const subtotalPackageAmount = number(r, 'subtotalPackageAmount')
  const subtotalInsuranceAmount = number(r, 'subtotalInsuranceAmount')
  if (subtotalPackageGrossAmount != null && packageDiscountAmount != null && subtotalPackageAmount != null
    && Math.abs((subtotalPackageGrossAmount - packageDiscountAmount) - subtotalPackageAmount) > 0.01) throw invalid()
  if (roomLines.length) {
    if (roomLines.length !== lineItems?.length || r.currency !== 'VND') throw invalid()
    const byCabin = new Map<string, QuoteLine[]>()
    let cabinSubtotal = 0
    let lineSubtotal = 0
    for (const line of roomLines) {
      const cabinId = line.cabinId!
      if (line.roomRateApprovalRevision !== roomLines[0].roomRateApprovalRevision) throw invalid()
      const list = byCabin.get(cabinId) ?? []
      list.push(line)
      byCabin.set(cabinId, list)
      cabinSubtotal += line.cabinPrice ?? 0
      lineSubtotal += line.itemTotal ?? 0
    }
    for (const room of byCabin.values()) {
      if (room.length < 1 || room.length > 2) throw invalid()
      const first = room[0]
      if (room.some(l => l.cabinType !== first.cabinType || l.cabinNumber !== first.cabinNumber)) throw invalid()
      const positiveCabinLines = room.filter(l => (l.cabinPrice ?? 0) > 0)
      if (positiveCabinLines.length !== 1) throw invalid()
    }
    const amounts = [r.subtotalAmount, r.taxesAndFeesAmount, r.totalAmount, r.depositAmount, r.remainingAmount]
    const hasBreakdown = r.taxesAmount != null || r.portFeesAmount != null
    if (hasBreakdown && (number(r, 'taxesAmount') == null || number(r, 'portFeesAmount') == null
      || Math.abs(((r.taxesAmount as number) + (r.portFeesAmount as number)) - (r.taxesAndFeesAmount as number)) > 0.01)) throw invalid()
    if (byCabin.size > roomLimit || amounts.some(amount => typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0)) throw invalid()
    if (Math.abs((r.subtotalAmount as number) - lineSubtotal) > 0.01) throw invalid()
    if (subtotalCabinAmount != null && Math.abs(subtotalCabinAmount - cabinSubtotal) > 0.01) throw invalid()
    if (subtotalCabinAmount != null && subtotalPackageAmount != null && subtotalInsuranceAmount != null
      && Math.abs((subtotalCabinAmount + subtotalPackageAmount + subtotalInsuranceAmount) - (r.subtotalAmount as number)) > 0.01) throw invalid()
    if (Math.abs(((r.subtotalAmount as number) + (r.taxesAndFeesAmount as number)) - (r.totalAmount as number)) > 0.01
      || Math.abs(((r.depositAmount as number) + (r.remainingAmount as number)) - (r.totalAmount as number)) > 0.01) throw invalid()
  }
  return {
    quoteId:id,
    cruiseId,
    quoteCode:text(r,'quoteCode'),
    cruiseCode:text(r,'cruiseCode'),
    departureDatetime:instant(r,'departureDatetime'),
    policyVersion:text(r,'policyVersion'),
    currency:text(r,'currency'),
    lineItems,
    subtotalCabinAmount,
    subtotalPackageGrossAmount,
    packageDiscountAmount,
    subtotalPackageAmount,
    subtotalInsuranceAmount,
    subtotalAmount:number(r,'subtotalAmount'),
    portFeesAmount:number(r,'portFeesAmount'),
    taxesAmount:number(r,'taxesAmount'),
    taxesAndFeesAmount:number(r,'taxesAndFeesAmount'),
    totalAmount:number(r,'totalAmount'),
    paymentPlan:text(r,'paymentPlan'),
    depositAmount:number(r,'depositAmount'),
    remainingAmount:number(r,'remainingAmount'),
    finalPaymentDueAt:instant(r,'finalPaymentDueAt'),
    fingerprint:text(r,'fingerprint'),
    issuedAt:instant(r,'issuedAt'),
    expiresAt:instant(r,'expiresAt'),
    status:text(r,'status'),
  }
}
