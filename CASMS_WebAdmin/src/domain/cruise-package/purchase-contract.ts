type FareCurrency = 'USD' | 'VND'
function fareCurrency(value: unknown): FareCurrency {
  if (value === 'USD' || value === 'VND') return value
  throw new Error('Đơn vị tiền tệ của gói không hợp lệ.')
}
export type CabinSelectionMode='PHYSICAL_CABIN'|'CATEGORY_HOLD'
export type CruisePackageOccurrence={resourceType:'ACTIVITY'|'EXCURSION'|'SERVICE';resourceId:string;name:string}
export type CapturedCruisePackageBenefit={sourceBenefitId:string;inclusion:'INCLUDED'|'LIMITED_INCLUDED'|'OPTIONAL'|'NOT_INCLUDED';onboardActivityId:string|null;shoreExcursionId:string|null;serviceId:string|null;quantityLimit:number|null;eligibility:string;resourceName:string;occurrences:CruisePackageOccurrence[];usagePolicy:'UNLIMITED'|'LIMITED'|null;usageUnit:'PARTICIPATION'|'SERVICE_UNIT'|null;serviceUnitCode:string|null;requiresReservation:boolean|null;usageStartsAt:string|null;usageEndsAt:string|null}
export type CruisePackagePurchaseSelection={logicalCategoryId:string|null;cabinMappingId:string|null;physicalCabinIds:string[];offerId:string;templateVersionId:string;priceRevisionId:string;shipId:string;logicalCategory:string;cabinType:string;amount:string;currencyCode:FareCurrency;templateName:string;templateDescription:string|null;templateVersionNumber:number;priceRevisionNumber:number;commercialRevision:number;benefits:CapturedCruisePackageBenefit[]}
export type AvailableCruisePackage={cruiseId:string;selection:CruisePackagePurchaseSelection;currencyCode:FareCurrency;priceUnit:'PERSON'}
export type CruisePackageCatalog={cruiseId:string;fareManaged:boolean;offers:AvailableCruisePackage[]}
export type CruisePackageBookingFields={cabinSelectionMode:CabinSelectionMode|null;cabinGroupKey:string|null;farePackageOfferId:string|null;fareCabinCategory:string|null;selectedFare:CruisePackagePurchaseSelection|null;canSelectFareCabin:boolean;purchasedFare:{fare:{offerId:string;templateVersionId:string;priceRevisionId:string;shipId:string;logicalCategory:string;cabinType:string;amount:string;currencyCode:FareCurrency;templateName:string;purchasedAt:string};benefits:CapturedCruisePackageBenefit[]}|null}
type Row=Record<string,unknown>
export function fareObject(value:unknown):Row {if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Thông tin gói du thuyền không hợp lệ.');return value as Row}
export function fareText(value:unknown):string {if(typeof value!=='string'||!value)throw new Error('Thiếu thông tin gói du thuyền.');return value}
export function fareUuid(value:unknown):string {const result=fareText(value);if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(result))throw new Error('Mã tham chiếu gói du thuyền không hợp lệ.');return result}
function usageInstant(value:unknown){if(value==null)return null;const text=fareText(value);if(!Number.isFinite(Date.parse(text)))throw new Error('Thời gian sử dụng quyền lợi không hợp lệ.');return text}
function optionalUuid(value:unknown){return value==null?null:fareUuid(value)}
function integer(value:unknown){if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)throw new Error('Phiên bản hoặc giới hạn gói du thuyền không hợp lệ.');return value}
function list<T>(value:unknown,decode:(value:unknown)=>T):T[]{if(!Array.isArray(value))throw new Error('Danh sách quyền lợi không hợp lệ.');return value.map(decode)}
export function fareAmount(value:unknown){const result=fareText(value);if(!/^\d{1,15}(\.\d{1,4})?$/.test(result))throw new Error('Giá gói du thuyền không hợp lệ.');return result}
export function decodeCabinSelectionMode(value:unknown):CabinSelectionMode {if(value!=='PHYSICAL_CABIN'&&value!=='CATEGORY_HOLD')throw new Error('Chế độ chọn cabin không hợp lệ.');return value}
export function decodeCruisePackageOccurrence(value:unknown):CruisePackageOccurrence {const r=fareObject(value);if(r.resourceType!=='ACTIVITY'&&r.resourceType!=='EXCURSION'&&r.resourceType!=='SERVICE')throw new Error('Loại quyền lợi không hợp lệ.');return {resourceType:r.resourceType,resourceId:fareUuid(r.resourceId),name:fareText(r.name)}}
export function decodeCapturedBenefit(value:unknown):CapturedCruisePackageBenefit {
  const r=fareObject(value)
  if(r.inclusion!=='INCLUDED'&&r.inclusion!=='LIMITED_INCLUDED'&&r.inclusion!=='OPTIONAL'&&r.inclusion!=='NOT_INCLUDED')throw new Error('Cách bao gồm quyền lợi không hợp lệ.')
  const onboardActivityId=optionalUuid(r.onboardActivityId),shoreExcursionId=optionalUuid(r.shoreExcursionId),serviceId=optionalUuid(r.serviceId),quantityLimit=r.quantityLimit==null?null:integer(r.quantityLimit)
  if([onboardActivityId,shoreExcursionId,serviceId].filter(Boolean).length!==1||quantityLimit===0||r.inclusion==='LIMITED_INCLUDED'&&quantityLimit==null)throw new Error('Tham chiếu hoặc giới hạn quyền lợi không hợp lệ.')
  const occurrences=list(r.occurrences,decodeCruisePackageOccurrence),type=onboardActivityId?'ACTIVITY':shoreExcursionId?'EXCURSION':'SERVICE'
  if(occurrences.some(o=>o.resourceType!==type)||new Set(occurrences.map(o=>o.resourceId)).size!==occurrences.length)throw new Error('Các lần phục vụ của quyền lợi không hợp lệ.')
  return {sourceBenefitId:fareUuid(r.sourceBenefitId),inclusion:r.inclusion,onboardActivityId,shoreExcursionId,serviceId,quantityLimit,eligibility:fareText(r.eligibility),resourceName:fareText(r.resourceName),occurrences,usagePolicy:r.usagePolicy==null?null:r.usagePolicy==='UNLIMITED'||r.usagePolicy==='LIMITED'?r.usagePolicy:(()=>{throw new Error('Chính sách sử dụng không hợp lệ.')})(),usageUnit:r.usageUnit==null?null:r.usageUnit==='PARTICIPATION'||r.usageUnit==='SERVICE_UNIT'?r.usageUnit:(()=>{throw new Error('Đơn vị sử dụng không hợp lệ.')})(),serviceUnitCode:r.serviceUnitCode==null?null:fareText(r.serviceUnitCode),requiresReservation:r.requiresReservation==null?null:typeof r.requiresReservation==='boolean'?r.requiresReservation:(()=>{throw new Error('Yêu cầu đăng ký không hợp lệ.')})(),usageStartsAt:usageInstant(r.usageStartsAt),usageEndsAt:usageInstant(r.usageEndsAt)}
}
export function decodeCruisePackagePurchaseSelection(value:unknown):CruisePackagePurchaseSelection {
  const r=fareObject(value),type=fareText(r.cabinType)
  if(!['INTERIOR','OCEAN_VIEW','BALCONY','SUITE'].includes(type)||r.templateDescription!=null&&typeof r.templateDescription!=='string')throw new Error('Nội dung hạng phòng của gói du thuyền không hợp lệ.')
  const benefits=list(r.benefits,decodeCapturedBenefit)
  if(new Set(benefits.map(b=>b.sourceBenefitId)).size!==benefits.length)throw new Error('Quyền lợi gói du thuyền bị trùng.')
  return {logicalCategoryId:optionalUuid(r.logicalCategoryId),cabinMappingId:optionalUuid(r.cabinMappingId),physicalCabinIds:r.physicalCabinIds==null?[]:list(r.physicalCabinIds,fareUuid),offerId:fareUuid(r.offerId),templateVersionId:fareUuid(r.templateVersionId),priceRevisionId:fareUuid(r.priceRevisionId),shipId:fareUuid(r.shipId),logicalCategory:fareText(r.logicalCategory),cabinType:type,amount:fareAmount(r.amount),currencyCode:fareCurrency(r.currencyCode ?? 'USD'),templateName:fareText(r.templateName),templateDescription:r.templateDescription==null?null:r.templateDescription as string,templateVersionNumber:integer(r.templateVersionNumber),priceRevisionNumber:integer(r.priceRevisionNumber),commercialRevision:integer(r.commercialRevision),benefits}
}
export function decodeCruisePackageCatalog(value:unknown,cruiseId:string):CruisePackageCatalog {
  const r=fareObject(value)
  if(r.cruiseId!==cruiseId||typeof r.fareManaged!=='boolean')throw new Error('Danh mục gói du thuyền không khớp chuyến khởi hành.')
  const offers=list(r.offers,value=>{const o=fareObject(value);if(o.cruiseId!==cruiseId||o.priceUnit!=='PERSON')throw new Error('Giá gói du thuyền không đúng đơn vị hoặc chuyến khởi hành.');const selection=decodeCruisePackagePurchaseSelection(o.selection);if(fareCurrency(o.currencyCode)!==selection.currencyCode||!selection.logicalCategoryId||!selection.physicalCabinIds.length)throw new Error('Gói du thuyền mở bán chưa có danh sách cabin phù hợp theo hạng phòng.');return {cruiseId,selection,currencyCode:selection.currencyCode,priceUnit:'PERSON' as const}})
  if(new Set(offers.map(o=>o.selection.offerId)).size!==offers.length)throw new Error('Danh mục gói du thuyền bị trùng.')
  return {cruiseId,fareManaged:r.fareManaged,offers}
}
export function decodeCruisePackageBookingFields(value:unknown,passengerId:string,bookingId:string,status:string):CruisePackageBookingFields {
  const r=fareObject(value)
  if (r.farePackageOfferId == null) {
    if (r.selectedFare != null || r.purchasedFare != null || r.cabinSelectionMode === 'CATEGORY_HOLD') throw new Error('Dữ liệu gói du thuyền hành khách không nhất quán.')
    const key = typeof r.cabinGroupKey === 'string' ? r.cabinGroupKey : ''
    const physicalGroup = r.cabinSelectionMode === 'PHYSICAL_CABIN'
      && /^CABIN:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(key)
      && ['INTERIOR', 'OCEAN_VIEW', 'BALCONY', 'SUITE'].includes(String(r.requestedCabinCategory))
      && (r.tourPackageId == null || r.tourPackageType === 'SERVICE_BUNDLE') && r.fareCabinCategory == null
    return { cabinSelectionMode: physicalGroup ? 'PHYSICAL_CABIN' : null, cabinGroupKey: physicalGroup ? key : null,
      farePackageOfferId: null, fareCabinCategory: null, selectedFare: null, canSelectFareCabin: false, purchasedFare: null }
  }
  const selected=decodeCruisePackagePurchaseSelection(r.selectedFare),mode=decodeCabinSelectionMode(r.cabinSelectionMode),id=fareUuid(r.farePackageOfferId)
  if(selected.offerId!==id||selected.cabinType!==r.fareCabinCategory||typeof r.canSelectFareCabin!=='boolean'||mode==='CATEGORY_HOLD'&&r.cabinId!=null&&status!=='Confirmed')throw new Error('Gói du thuyền không khớp nhu cầu cabin của hành khách.')
  let purchased:CruisePackageBookingFields['purchasedFare']=null
  if(r.purchasedFare!=null){const p=fareObject(r.purchasedFare),f=fareObject(p.fare);if(f.bookingPassengerId!==passengerId||f.bookingId!==bookingId||f.offerId!==id||f.priceRevisionId!==selected.priceRevisionId||f.templateVersionId!==selected.templateVersionId||f.shipId!==selected.shipId||f.logicalCategory!==selected.logicalCategory||f.cabinType!==selected.cabinType||fareCurrency(f.currencyCode)!==selected.currencyCode||f.priceUnit!=='PERSON'||fareAmount(f.amount)!==selected.amount||!Array.isArray(p.benefits))throw new Error('Bản ghi gói du thuyền đã mua không khớp hành khách.');const purchasedAt=fareText(f.purchasedAt);if(!Number.isFinite(Date.parse(purchasedAt)))throw new Error('Thời gian mua gói du thuyền không hợp lệ.');purchased={fare:{offerId:id,templateVersionId:fareUuid(f.templateVersionId),priceRevisionId:fareUuid(f.priceRevisionId),shipId:fareUuid(f.shipId),logicalCategory:fareText(f.logicalCategory),cabinType:fareText(f.cabinType),amount:fareAmount(f.amount),currencyCode:fareCurrency(f.currencyCode),templateName:fareText(f.templateName),purchasedAt},benefits:p.benefits.map(value=>{const b=fareObject(value);if(b.bookingPassengerId!==passengerId)throw new Error('Quyền lợi đã mua không khớp hành khách.');return decodeCapturedBenefit({...b,occurrences:b.occurrenceBindings})})}}
  if(status==='Confirmed'&&r.participationStatus!=='Cancelled'&&!purchased)throw new Error('Đặt chỗ đã xác nhận thiếu bản ghi gói du thuyền đã mua.')
  return {cabinSelectionMode:mode,cabinGroupKey:fareText(r.cabinGroupKey),farePackageOfferId:id,fareCabinCategory:fareText(r.fareCabinCategory),selectedFare:selected,canSelectFareCabin:r.canSelectFareCabin,purchasedFare:purchased}
}
