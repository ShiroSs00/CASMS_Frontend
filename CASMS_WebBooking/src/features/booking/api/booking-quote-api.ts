import {ApiError,apiRequest} from '@/shared/api'
import {decodeQuote,type Quote,type QuoteLine} from './quote-contract'
import { decodeBookingDetail, serializeBooking, serializeCabinSelection, type BookingDraft } from './real-booking-api'
import { normalizeVoucherCode } from './v3-addons-api'

export type BookingQuoteIntent={quote:Quote;selection:string;guestToken?:string;idempotencyKey:string}
export type QuoteRequestOptions={cabinOnly?:boolean}
export type BookingRecoveryEvidence={
 cruiseId:string
 idempotencyKey:string
 guestToken?:string
 cabinOnly?:boolean
 quoteId?:string
 fingerprint?:string|null
 expectedTotalAmount?:number|null
 expectedCurrency?:string|null
 expectedRooms?:{cabinId:string;passengerCount:number;cabinType?:string|null;packages?:{packageId:string;netPrice:number}[]}[]
 hasOptionalInsurance?:boolean
}
export function isCabinOnlyQuote(quote:Pick<Quote,'lineItems'>|null|undefined){
 return Boolean(quote?.lineItems?.some(line=>line.roomRateApprovalRevision!=null))
}
function hasInvalidCabinOnlyDraft(draft:BookingDraft){
 const counts=new Map<string,number>()
 const owners=new Map<string,string>()
 for(let i=0;i<draft.passengers.length;i++){
  const p=draft.passengers[i]
  if(!p.cabinId||p.tourPackageId||p.farePackageOfferId||p.farePackagePriceRevisionId||p.cabinSelectionMode==='CATEGORY_HOLD')return true
  const count=(counts.get(p.cabinId)??0)+1
  if(count>2)return true
  counts.set(p.cabinId,count)
  const uiGroup=p.cabinGroupKey?.trim()
  if(uiGroup){
   const prev=owners.get(p.cabinId)
   if(prev&&prev!==uiGroup)return true
   owners.set(p.cabinId,uiGroup)
  }
 }
 return draft.passengers.length===0
}
export const quoteSelection=(draft:BookingDraft,options?:QuoteRequestOptions)=>{
 if(options?.cabinOnly){
  return JSON.stringify({
   cruiseId:draft.cruiseId,
   currency:'VND',
   cabinOnly:true,
   paymentPlan:draft.paymentPlan,
   passengers:draft.passengers.map(p=>serializeCabinSelection(p,true,{cabinOnly:true})),
  })
 }
 return JSON.stringify({cruiseId:draft.cruiseId,currency:draft.currency,paymentPlan:draft.paymentPlan,passengers:draft.passengers.map(p=>serializeCabinSelection(p,true))})
}
function matchV3QuoteLines(passengers: BookingDraft['passengers'], lines: QuoteLine[]): boolean {
 if (passengers.length !== lines.length) return false
 const specs = passengers.map(p => ({
  cabinId: p.cabinId,
  servicePackageId: p.servicePackageId ?? null,
  servicePackageRevision: p.servicePackageId ? (p.servicePackageRevision ?? null) : null,
  requestedVoucher: p.servicePackageId ? (normalizeVoucherCode(p.packageVoucherCode) ?? null) : null,
  optionalInsuranceSelectionId: p.optionalInsuranceSelectionId ?? null,
 }))
 specs.sort((a, b) => Number(b.requestedVoucher != null) - Number(a.requestedVoucher != null))
 const used = new Array<boolean>(lines.length).fill(false)
 for (const spec of specs) {
  const idx = lines.findIndex((line, i) => {
   if (used[i]) return false
   if ((line.cabinId ?? '') !== spec.cabinId) return false
   if ((line.servicePackageId ?? null) !== spec.servicePackageId) return false
   if (spec.servicePackageId && (line.servicePackageRevision ?? null) !== spec.servicePackageRevision) return false
   if ((line.optionalInsuranceSelectionId ?? null) !== spec.optionalInsuranceSelectionId) return false
   if (spec.requestedVoucher != null && normalizeVoucherCode(line.servicePackageVoucherCode) !== spec.requestedVoucher) return false
   return true
  })
  if (idx < 0) return false
  used[idx] = true
 }
 return true
}
function valid(quote:Quote,draft:BookingDraft,options?:QuoteRequestOptions){
 if(options?.cabinOnly&&hasInvalidCabinOnlyDraft(draft))throw new ApiError('',400,'CABIN_ONLY_SELECTION_INVALID')
 const expectedCurrency=options?.cabinOnly?'VND':draft.currency
 if(quote.currency!==expectedCurrency||quote.status!=='ACTIVE'||!quote.expiresAt||Date.parse(quote.expiresAt)<=Date.now()||quote.totalAmount===null||!quote.policyVersion||!quote.fingerprint||quote.paymentPlan!==draft.paymentPlan||!quote.lineItems||quote.lineItems.length!==draft.passengers.length)throw new ApiError('',409,'QUOTE_INVALIDATED')
 if(options?.cabinOnly){
  if(quote.lineItems.some(line=>line.roomRateApprovalRevision==null||line.fareSelection!=null||line.cabinSelectionMode!=='PHYSICAL_CABIN'||!line.cabinId||(line.tourPackageId??'')!==''||line.cabinGroupKey!=='CABIN:'+line.cabinId))throw new ApiError('',409,'QUOTE_INVALIDATED')
  if(!matchV3QuoteLines(draft.passengers,quote.lineItems))throw new ApiError('',409,'QUOTE_INVALIDATED')
  return
 }
 if(quote.lineItems.some((line,i)=>{
  const p=draft.passengers[i]
  const fare=Boolean(p.farePackageOfferId)
  if(line.roomRateApprovalRevision!=null||(line.cabinId??'')!==p.cabinId||(line.tourPackageId??'')!==p.tourPackageId||Boolean(line.fareSelection)!==fare)return true
  if(!fare)return false
  const captured=line.fareSelection;if(!captured)return true
  const mode=p.cabinSelectionMode??'PHYSICAL_CABIN',group=p.cabinGroupKey?.trim()||(mode==='CATEGORY_HOLD'?'BOOKING_GROUP':'CABIN:'+p.cabinId)
  return captured.offerId!==p.farePackageOfferId||captured.priceRevisionId!==p.farePackagePriceRevisionId||line.cabinSelectionMode!==mode||line.cabinGroupKey!==group
 }))throw new ApiError('',409,'QUOTE_INVALIDATED')
}
const quoteEvidence=(quote:Quote)=>JSON.stringify({
 currency:quote.currency,
 paymentPlan:quote.paymentPlan,
 subtotalAmount:quote.subtotalAmount,
 taxesAndFeesAmount:quote.taxesAndFeesAmount,
 totalAmount:quote.totalAmount,
 depositAmount:quote.depositAmount,
 remainingAmount:quote.remainingAmount,
 finalPaymentDueAt:quote.finalPaymentDueAt,
 installments:quote.installments,
 lines:quote.lineItems?.map(line=>[
  line.cabinId,line.cabinType,line.cabinSelectionMode,line.cabinGroupKey,line.roomRateApprovalRevision,
  line.cabinPrice,line.packagePrice,line.itemTotal,line.servicePackageId,line.servicePackageRevision,
  line.servicePackageGrossPrice,line.servicePackageDiscountAmount,line.servicePackageVoucherCode,
  line.optionalInsuranceSelectionId,line.optionalInsuranceAmount,
  line.cabinTaxAmount,line.packageTaxAmount,line.cabinTaxCode,line.cabinTaxRate,line.packageTaxCode,line.packageTaxRate,
  line.fareSelection,
 ]),
})
function sameOptionalBreakdown(first:Quote,second:Quote){
 const optMatch=(a:number|null,b:number|null)=>b==null||a==null||a===b
 return optMatch(first.taxesAmount,second.taxesAmount)
  &&optMatch(first.portFeesAmount,second.portFeesAmount)
  &&optMatch(first.subtotalCabinAmount,second.subtotalCabinAmount)
  &&optMatch(first.subtotalPackageGrossAmount,second.subtotalPackageGrossAmount)
  &&optMatch(first.packageDiscountAmount,second.packageDiscountAmount)
  &&optMatch(first.subtotalPackageAmount,second.subtotalPackageAmount)
  &&optMatch(first.subtotalInsuranceAmount,second.subtotalInsuranceAmount)
}
function fareLineKey(line:Pick<QuoteLine,'cabinId'|'cabinSelectionMode'|'cabinGroupKey'|'fareSelection'>){
 return JSON.stringify([line.cabinId??null,line.cabinSelectionMode,line.cabinGroupKey,line.fareSelection])
}
export function matchesBookedFares(quote:Quote,booking:ReturnType<typeof decodeBookingDetail>){
 const lines=quote.lineItems?.filter(line=>line.fareSelection)??[]
 if(!lines.length)return true
 const quoted=lines.map(fareLineKey).sort()
 const booked=booking.passengers.map(person=>fareLineKey({
  cabinId:person.cabinId??null,
  cabinSelectionMode:person.cabinSelectionMode,
  cabinGroupKey:person.cabinGroupKey,
  fareSelection:person.selectedFare,
 })).sort()
 return quoted.length===booked.length&&quoted.every((line,index)=>line===booked[index])
}
export function matchesBookedCabinRooms(quote:Quote,booking:ReturnType<typeof decodeBookingDetail>){
 if(!isCabinOnlyQuote(quote))return true
 const lines=quote.lineItems??[]
 if(!booking.bookingId||!booking.bookingReference||!lines.length||booking.passengers.length!==lines.length)return false
 if((quote.cruiseId&&booking.cruiseId!==quote.cruiseId)||booking.currency!==quote.currency||booking.agreedFareAmount!==quote.totalAmount)return false
 const quotedRooms=new Map<string,{count:number;cabinType:string|null;packages:{packageId:string;netPrice:number}[]}>()
 for(const line of lines){
  if(!line.cabinId||line.roomRateApprovalRevision==null||line.fareSelection!=null||line.cabinSelectionMode!=='PHYSICAL_CABIN'||line.cabinGroupKey!==`CABIN:${line.cabinId}`)return false
  const prev=quotedRooms.get(line.cabinId)
  if(prev&&prev.cabinType&&line.cabinType&&prev.cabinType!==line.cabinType)return false
  const count=(prev?.count??0)+1
  if(count>2)return false
  const packages=prev?.packages??[]
  if(line.servicePackageId)packages.push({packageId:line.servicePackageId,netPrice:line.packagePrice??0})
  quotedRooms.set(line.cabinId,{count,cabinType:prev?.cabinType??line.cabinType??null,packages})
 }
 const bookedRooms=new Map<string,{count:number;cabinTypes:Set<string>;packages:{packageId:string;agreedPrice:number|null}[]}>()
 for(const person of booking.passengers){
  if(!person.cabinId||person.selectedFare!=null||person.farePackageOfferId!=null)return false
  if(person.cabinSelectionMode!=null&&person.cabinSelectionMode!=='PHYSICAL_CABIN')return false
  if(person.cabinGroupKey!=null&&person.cabinGroupKey!==`CABIN:${person.cabinId}`)return false
  if(person.tourPackageId&&person.tourPackageType!=null&&person.tourPackageType!=='SERVICE_BUNDLE')return false
  const entry=bookedRooms.get(person.cabinId)??{count:0,cabinTypes:new Set<string>(),packages:[]}
  entry.count+=1
  if(entry.count>2)return false
  const type=person.cabinType??person.requestedCabinCategory??null
  if(type)entry.cabinTypes.add(type)
  if(person.tourPackageId)entry.packages.push({packageId:person.tourPackageId,agreedPrice:person.agreedPackagePrice??null})
  bookedRooms.set(person.cabinId,entry)
 }
 if(quotedRooms.size!==bookedRooms.size)return false
 for(const [cabinId,expected] of quotedRooms.entries()){
  const actual=bookedRooms.get(cabinId)
  if(!actual||actual.count!==expected.count)return false
  if(expected.cabinType&&actual.cabinTypes.size>0){
   for(const type of actual.cabinTypes){
    if(type!==expected.cabinType)return false
   }
  }
  const remaining=[...expected.packages]
  for(const pkg of actual.packages){
   const idx=remaining.findIndex(e=>e.packageId===pkg.packageId&&(pkg.agreedPrice==null||pkg.agreedPrice===e.netPrice))
   if(idx<0)return false
   remaining.splice(idx,1)
  }
  if(remaining.length!==0)return false
 }
 return true
}
export function buildRecoveryRooms(quote:Quote){
 const map=new Map<string,{cabinId:string;passengerCount:number;cabinType?:string|null;packages:{packageId:string;netPrice:number}[]}>()
 for(const line of quote.lineItems??[]){
  if(!line.cabinId)continue
  const prev=map.get(line.cabinId)
  const packages=prev?.packages??[]
  if(line.servicePackageId)packages.push({packageId:line.servicePackageId,netPrice:line.packagePrice??0})
  map.set(line.cabinId,{cabinId:line.cabinId,passengerCount:(prev?.passengerCount??0)+1,cabinType:prev?.cabinType??line.cabinType??null,packages})
 }
 return [...map.values()]
}
export function reconcileRecoveredBooking(intent:BookingRecoveryEvidence,saved:ReturnType<typeof decodeBookingDetail>){
 const hasEvidence=intent.expectedTotalAmount!=null||intent.expectedCurrency!=null||Boolean(intent.expectedRooms?.length)
 if(!hasEvidence)return {verified:false,partial:true as const}
 if(intent.expectedCurrency&&saved.currency!==intent.expectedCurrency)return {verified:false,partial:false as const,mismatchReason:'Tiền tệ của đặt chỗ phục hồi không khớp báo giá đã gửi.'}
 if(intent.expectedTotalAmount!=null&&saved.agreedFareAmount!==intent.expectedTotalAmount)return {verified:false,partial:false as const,mismatchReason:'Tổng giá trị của đặt chỗ phục hồi không khớp báo giá đã gửi.'}
 if(intent.expectedRooms?.length){
  const actual=new Map<string,{count:number;types:Set<string>;packages:{packageId:string;agreedPrice:number|null}[]}>()
  for(const p of saved.passengers){
   if(!p.cabinId)return {verified:false,partial:false as const,mismatchReason:'Đặt chỗ phục hồi thiếu thông tin phòng đã chọn.'}
   if(p.tourPackageId&&p.tourPackageType!=null&&p.tourPackageType!=='SERVICE_BUNDLE')return {verified:false,partial:false as const,mismatchReason:'Đặt chỗ phục hồi chứa loại gói không khớp phương án V3.'}
   const entry=actual.get(p.cabinId)??{count:0,types:new Set<string>(),packages:[]}
   entry.count+=1
   const type=p.cabinType??p.requestedCabinCategory??null
   if(type)entry.types.add(type)
   if(p.tourPackageId)entry.packages.push({packageId:p.tourPackageId,agreedPrice:p.agreedPackagePrice??null})
   actual.set(p.cabinId,entry)
  }
  if(actual.size!==intent.expectedRooms.length)return {verified:false,partial:false as const,mismatchReason:'Danh sách phòng của đặt chỗ phục hồi không khớp số phòng đã gửi.'}
  for(const room of intent.expectedRooms){
   const got=actual.get(room.cabinId)
   if(!got||got.count!==room.passengerCount)return {verified:false,partial:false as const,mismatchReason:'Phân bổ phòng hoặc số khách trong đặt chỗ phục hồi không khớp yêu cầu ban đầu.'}
   if(room.cabinType&&got.types.size>0&&[...got.types].some(t=>t!==room.cabinType))return {verified:false,partial:false as const,mismatchReason:'Hạng phòng của đặt chỗ phục hồi không khớp báo giá đã gửi.'}
   if(room.packages){
    const remaining=[...room.packages]
    for(const pkg of got.packages){
     const idx=remaining.findIndex(e=>e.packageId===pkg.packageId&&(pkg.agreedPrice==null||pkg.agreedPrice===e.netPrice))
     if(idx<0)return {verified:false,partial:false as const,mismatchReason:'Gói dịch vụ bổ sung của đặt chỗ phục hồi không khớp báo giá đã gửi.'}
     remaining.splice(idx,1)
    }
    if(remaining.length!==0)return {verified:false,partial:false as const,mismatchReason:'Đặt chỗ phục hồi thiếu gói dịch vụ bổ sung đã chốt trong báo giá.'}
   }
  }
 }
 return {verified:true,partial:false as const}
}
export async function requestBookingQuote(draft:BookingDraft,options?:QuoteRequestOptions):Promise<BookingQuoteIntent>{
 if(options?.cabinOnly&&hasInvalidCabinOnlyDraft(draft))throw new ApiError('',400,'CABIN_ONLY_SELECTION_INVALID')
 const selection=quoteSelection(draft,options)
 const value=await apiRequest<Quote&{guestToken?:string}>('/booking/quotes',{method:'POST',body:JSON.parse(selection)})
 const quote=decodeQuote(value,draft.cruiseId);valid(quote,draft,options)
 const guestToken=typeof value.guestToken==='string'&&value.guestToken?value.guestToken:undefined
 const readback=decodeQuote(await apiRequest('/booking/quotes/'+encodeURIComponent(quote.quoteId),{guestToken}),draft.cruiseId,quote.quoteId)
 valid(readback,draft,options)
 if(readback.fingerprint!==quote.fingerprint||readback.totalAmount!==quote.totalAmount||readback.policyVersion!==quote.policyVersion||quoteEvidence(readback)!==quoteEvidence(quote)||!sameOptionalBreakdown(quote,readback))throw new ApiError('',502)
 // D06-BE-01: Preserve verified POST aggregate breakdown fields when GET readback omits them.
 const verified:Quote=options?.cabinOnly
  ? {
     ...readback,
     taxesAmount:readback.taxesAmount??quote.taxesAmount,
     portFeesAmount:readback.portFeesAmount??quote.portFeesAmount,
     subtotalCabinAmount:readback.subtotalCabinAmount??quote.subtotalCabinAmount,
     subtotalPackageGrossAmount:readback.subtotalPackageGrossAmount??quote.subtotalPackageGrossAmount,
     packageDiscountAmount:readback.packageDiscountAmount??quote.packageDiscountAmount,
     subtotalPackageAmount:readback.subtotalPackageAmount??quote.subtotalPackageAmount,
     subtotalInsuranceAmount:readback.subtotalInsuranceAmount??quote.subtotalInsuranceAmount,
    }
  : readback
 return {quote:verified,selection,guestToken,idempotencyKey:crypto.randomUUID()}
}
export async function createQuotedBooking(draft:BookingDraft,intent:BookingQuoteIntent,options?:QuoteRequestOptions & { beforeWrite?: () => void }){
 const quoteIsCabinOnly=isCabinOnlyQuote(intent.quote)
 const cabinOnly=Boolean(options?.cabinOnly??quoteIsCabinOnly)
 if(cabinOnly!==quoteIsCabinOnly)throw new ApiError('',409,'QUOTE_SELECTION_MISMATCH')
 const resolvedOptions={cabinOnly}
 if(intent.selection!==quoteSelection(draft,resolvedOptions))throw new ApiError('',409,'QUOTE_SELECTION_MISMATCH')
 valid(intent.quote,draft,resolvedOptions)
 const actual=decodeQuote(await apiRequest('/booking/quotes/'+encodeURIComponent(intent.quote.quoteId),{guestToken:intent.guestToken}),draft.cruiseId,intent.quote.quoteId)
 valid(actual,draft,resolvedOptions)
 if(actual.fingerprint!==intent.quote.fingerprint||actual.totalAmount!==intent.quote.totalAmount||actual.policyVersion!==intent.quote.policyVersion||quoteEvidence(actual)!==quoteEvidence(intent.quote)||!sameOptionalBreakdown(actual,intent.quote))throw new ApiError('',409,'QUOTE_INVALIDATED')
 options?.beforeWrite?.()
 const payload={...serializeBooking(draft,resolvedOptions),currency:cabinOnly?'VND':draft.currency,quoteId:actual.quoteId,quoteGuestToken:intent.guestToken}
 const saved=decodeBookingDetail(await apiRequest('/booking',{method:'POST',idempotencyKey:intent.idempotencyKey,body:payload}))
 if(saved.cruiseId!==draft.cruiseId||saved.currency!==actual.currency||saved.agreedFareAmount!==actual.totalAmount||!matchesBookedFares(actual,saved)||!matchesBookedCabinRooms(actual,saved))throw new ApiError('',502)
 return saved
}
export async function recoverQuotedBooking(intent:BookingRecoveryEvidence,signal?:AbortSignal){
 const saved=decodeBookingDetail(await apiRequest('/booking/recovery',{query:{idempotencyKey:intent.idempotencyKey},guestToken:intent.guestToken,signal}))
 if(saved.cruiseId!==intent.cruiseId)throw new ApiError('Kết quả phục hồi chưa khớp chuyến đã gửi. Không tạo lại đặt chỗ.',502)
 return saved
}
