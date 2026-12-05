import { ApiError, apiRequestRaw } from '@/shared/api'
import { decodeCruisePackageCatalog } from './purchase-contract'
import {decodeEntitlement} from './entitlement-contract'

export type ResourceType = 'ACTIVITY' | 'EXCURSION' | 'SERVICE'
export type AddonCandidate = {resourceType:ResourceType;resourceId:string;name:string;unitCode:string|null;cutoffLimit:string|null;eligible:boolean;blocker:string|null;allowedStages:('BOOKING'|'PRE_DEPARTURE'|'ONBOARD')[]}
export type AddonConfiguration = {cruiseId:string;shipId:string|null;canCreate:boolean;reason:string|null;currencyCode:'VND';departureAt:string|null;returnAt:string|null;bookingOpensAt:string|null;bookingClosesAt:string|null;candidates:AddonCandidate[]}
export type Inclusion = 'INCLUDED' | 'LIMITED_INCLUDED' | 'OPTIONAL' | 'NOT_INCLUDED'
export type ResourceOption = { id: string; name: string;unitCode:string|null }
export type CruisePackageTemplate = { id: string; code: string; revision: number }
export type BenefitUsage={usagePolicy:'UNLIMITED'|'LIMITED'|null;usageUnit:'PARTICIPATION'|'SERVICE_UNIT'|null;serviceUnitCode:string|null;requiresReservation:boolean|null;usageStartsAt:string|null;usageEndsAt:string|null}
export type Benefit = BenefitUsage & { id: string; inclusion: Inclusion; onboardActivityId?: string | null; shoreExcursionId?: string | null; serviceId?: string | null; quantityLimit?: number | null; eligibility: string }
const cabinTypes = ['INTERIOR', 'OCEAN_VIEW', 'BALCONY', 'SUITE'] as const
export type CabinType = typeof cabinTypes[number]
export type LogicalCategoryReference = {
  id: string
  templateVersionId: string
  name: string
  packageName: string
  cabinType: CabinType | null
}
export type ShipOption = {
  id: string
  name: string
  code: string | null
  totalCapacity: number | null
}
export type ShipCabinItem = {
  cabinNumber: string
  deckName: string
  capacity: number
}
export type ShipCabinOption = {
  type: CabinType
  count: number
  totalCapacity: number
  cabins: ShipCabinItem[]
}
export type CabinMappingEvidence={mappingId:string|null;cabinIds:string[];revision:number|null;confirmedBy:string|null;confirmedAt:string|null;blockers:{code:string;message:string}[]}
export type CruisePackageVersion = { logicalCategoryReferences:LogicalCategoryReference[]; version: { id: string; templateId: string; sourceShipId: string | null; revision: number; versionNumber: number; name: string; description?: string | null; logicalCategories: string[]; status: 'DRAFT' | 'PUBLISHED' | 'SUPERSEDED' }; sourceShipName: string | null; benefits: Benefit[]; resourceNames: Record<string,string> }
export type CruisePackagePrice = { id: string; offerId: string; templateVersionId: string; offerCommercialRevision: number; revision: number; revisionNumber: number; amount: string; createdBy:string; submittedBy:string|null; currencyCode: 'USD' | 'VND'; priceUnit: 'PERSON'; status: 'DRAFT' | 'READY' | 'SUBMITTED' | 'APPROVED' | 'RETURNED'; reviewReason?: string | null }
export type CruisePackageContext = { currency:'VND'|'USD'; cruiseId:string; shipId:string|null; planStatus:string; canConfigure:boolean; canCreatePrice:boolean; canReviewPrice:boolean; unifiedPackageReview:boolean; departureDatetime?:string|null; returnDatetime?:string|null; bookingOpensAt?:string|null; bookingClosesAt?:string|null }
export type CruisePackageOffer = { template:CruisePackageVersion; bindingNames:Record<string,string>; cabinMapping:CabinMappingEvidence;offer: { logicalCategoryId:string|null;id: string; cruiseId: string; templateVersionId: string; revision: number; commercialRevision: number; shipId: string; logicalCategory: string; proposedCabinType: string; salesStart: string; salesEnd: string; status: 'DRAFT' | 'PUBLISHED'; saleEnabled:boolean; maxSaleQuantity:number|null; maxCabins:number|null }; bindings: { id: string; benefitId: string; onboardActivityId?: string | null; shoreExcursionId?: string | null; serviceId?: string | null }[]; prices: CruisePackagePrice[]; currentApprovedPriceRevisionId?: string | null; publicationEligible?: boolean; eligibility: { eligible: boolean; blockers: { code: string; message: string; dependencyId: string | null }[] }; preparationEligibility?: { eligible: boolean; blockers: { code: string; message: string; dependencyId: string | null }[] } | null }
export type BenefitInput = BenefitUsage & { resourceType: ResourceType; resourceId: string; inclusion: Inclusion; quantityLimit: number | null; eligibility: string }
export type ShipBackedVersionInput = {
  expectedTemplateRevision: number
  name: string
  description: string
  sourceShipId: string
  cabinTypes: CabinType[]
  benefits: BenefitInput[]
}
export type OfferInput = { logicalCategoryId:string;templateVersionId: string; logicalCategory: string; proposedCabinType: string; salesStart: string; salesEnd: string }
export type ProgramResourceType = 'ACTIVITY' | 'SERVICE'
export type ProgramTarget = { offerId: string; offerRevision: number; benefitId: string; offerName: string }
export type ProgramTargetRevision = { offerId: string; offerRevision: number; benefitId: string }
export type ProgramItem = { resourceType: ProgramResourceType; resourceId: string; resourceName: string; requiresSchedule: boolean; targets: ProgramTarget[]; required: boolean }
export type ProgramCheck = { cruiseRevision: number; canUpdate: boolean; items: ProgramItem[] }
export type ProgramActivitySchedule = {
  startTime: string
  endTime: string
  location: string
  deckId?: string | null
  cabinId?: string | null
  capacity?: number | null
  meetingPoint?: string | null
  requiredStaffCount?: number | null
  areaId?: string | null
}
export type ProgramServiceSchedule = {
  startsAt: string
  endsAt: string
  location: string
  capacity: number
  requiredStaffCount?: number | null
  supplierId?: string | null
}
export type ProgramUpdateItem = {
  resourceType: ProgramResourceType
  resourceId: string
  targets: ProgramTargetRevision[]
  activitySchedule?: ProgramActivitySchedule | null
  serviceSchedule?: ProgramServiceSchedule | null
  serviceDeckId?: string | null
  serviceLocationNote?: string | null
}
export type ProgramUpdate = { expectedCruiseRevision: number; items: ProgramUpdateItem[] }

type Row = Record<string, unknown>
function row(value: unknown): Row { if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Dữ liệu gói du thuyền không đúng định dạng.'); return value as Row }
function string(value: unknown): string { if (typeof value !== 'string' || !value) throw new Error('Thiếu thông tin gói du thuyền.'); return value }
function uuid(value: unknown): string { const text = string(value); if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(text)) throw new Error('Mã tham chiếu gói du thuyền không hợp lệ.'); return text }
function number(value: unknown): number { if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error('Giá hoặc phiên bản gói du thuyền không hợp lệ.'); return value }
function decimal(value:unknown):string { const result=string(value); if (!/^\d{1,15}(\.\d{1,4})?$/.test(result)) throw new Error('Giá gói du thuyền không hợp lệ.'); return result }
function revision(value: unknown): number { const result=number(value); if (!Number.isSafeInteger(result)) throw new Error('Revision không hợp lệ.'); return result }
function array<T>(value: unknown, decode: (item: unknown) => T): T[] { if (!Array.isArray(value)) throw new Error('Không đọc được danh sách gói du thuyền.'); return value.map(decode) }
function status<T extends string>(value: unknown, values: readonly T[]): T { if (typeof value !== 'string' || !values.includes(value as T)) throw new Error('Trạng thái gói du thuyền chưa được hỗ trợ.'); return value as T }
function optionalId(value: unknown) { return value == null ? null : uuid(value) }
function optionalText(value: unknown) { if (value == null) return null; if (typeof value !== 'string') throw new Error('Nội dung gói du thuyền không hợp lệ.'); return value }
function instant(value: unknown) { const result=string(value); if (!Number.isFinite(Date.parse(result))) throw new Error('Thời gian gói du thuyền không hợp lệ.'); return result }
function reference(value: Row) { const result={ onboardActivityId:optionalId(value.onboardActivityId), shoreExcursionId:optionalId(value.shoreExcursionId), serviceId:optionalId(value.serviceId) }; if (Object.values(result).filter(Boolean).length!==1) throw new Error('Tham chiếu quyền lợi không hợp lệ.'); return result }
const template = (value: unknown): CruisePackageTemplate => { const r=row(value); return { id:uuid(r.id), code:string(r.code), revision:revision(r.revision) } }
const benefit = (value: unknown): Benefit => { const r=row(value); return { id:uuid(r.id), usagePolicy:r.usagePolicy==null?null:status(r.usagePolicy,['UNLIMITED','LIMITED'] as const),usageUnit:r.usageUnit==null?null:status(r.usageUnit,['PARTICIPATION','SERVICE_UNIT'] as const),serviceUnitCode:optionalText(r.serviceUnitCode),requiresReservation:r.requiresReservation==null?null:typeof r.requiresReservation==='boolean'?r.requiresReservation:(()=>{throw new Error('Cấu hình đăng ký quyền lợi không hợp lệ.')})(),usageStartsAt:r.usageStartsAt==null?null:instant(r.usageStartsAt),usageEndsAt:r.usageEndsAt==null?null:instant(r.usageEndsAt), ...reference(r), inclusion:status(r.inclusion,['INCLUDED','LIMITED_INCLUDED','OPTIONAL','NOT_INCLUDED']), quantityLimit:r.quantityLimit==null?null:revision(r.quantityLimit), eligibility:string(r.eligibility) } }
function categoryReference(value: unknown): LogicalCategoryReference {
  const c = row(value)
  return {
    id: uuid(c.id),
    templateVersionId: uuid(c.templateVersionId),
    name: string(c.name),
    packageName: string(c.packageName),
    cabinType: c.cabinType == null ? null : status(c.cabinType, cabinTypes),
  }
}
function version(value: unknown): CruisePackageVersion {
  const r = row(value)
  const v = row(r.version)
  return {
    logicalCategoryReferences: array(r.logicalCategoryReferences, categoryReference),
    version: {
      id: uuid(v.id),
      templateId: uuid(v.templateId),
      sourceShipId: optionalId(v.sourceShipId),
      revision: revision(v.revision),
      versionNumber: revision(v.versionNumber),
      name: string(v.name),
      description: optionalText(v.description),
      logicalCategories: array(v.logicalCategories, string),
      status: status(v.status, ['DRAFT', 'PUBLISHED', 'SUPERSEDED']),
    },
    sourceShipName: optionalText(r.sourceShipName),
    benefits: array(r.benefits, benefit),
    resourceNames: Object.fromEntries(Object.entries(row(r.resourceNames)).map(([id, name]) => [uuid(id), string(name)])),
  }
}
function savedDraft(value: unknown, input: ShipBackedVersionInput, templateId?: string): CruisePackageVersion {
  const result = version(value)
  const savedTypes = result.logicalCategoryReferences.map(category => category.cabinType)
  if ((templateId && result.version.templateId !== templateId) || result.version.status !== 'DRAFT'
    || result.version.sourceShipId !== input.sourceShipId || savedTypes.length !== input.cabinTypes.length
    || input.cabinTypes.some(type => !savedTypes.includes(type))) {
    throw new Error('Chưa xác nhận đúng tàu và hạng phòng vừa lưu.')
  }
  return result
}
const price = (value: unknown): CruisePackagePrice => { const r=row(value); return { id:uuid(r.id), offerId:uuid(r.offerId), templateVersionId:uuid(r.templateVersionId), offerCommercialRevision:revision(r.offerCommercialRevision), revision:revision(r.revision), revisionNumber:revision(r.revisionNumber), amount:decimal(r.amount), createdBy:uuid(r.createdBy), submittedBy:optionalId(r.submittedBy), currencyCode:status(r.currencyCode,['USD','VND']), priceUnit:status(r.priceUnit,['PERSON']), status:status(r.status,['DRAFT','READY','SUBMITTED','APPROVED','RETURNED']), reviewReason:optionalText(r.reviewReason) } }
function optionalSaleCap(value: unknown): number | null {
  if (value == null) return null
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 2147483647) {
    throw new Error('Giới hạn bán của gói không hợp lệ.')
  }
  return value
}
export const decodeCruisePackageOffer = (value: unknown): CruisePackageOffer => {
  const r=row(value), o=row(r.offer), e=row(r.eligibility)
  if (typeof e.eligible!=='boolean'||typeof o.saleEnabled!=='boolean') throw new Error('Chưa xác định được điều kiện bán gói du thuyền.')
  const prices=array(r.prices,price)
  const id=uuid(o.id), cruiseId=uuid(o.cruiseId)
  if (prices.some(p=>p.offerId!==id)) throw new Error('Revision giá không khớp gói du thuyền.')
  const blockers=array(e.blockers, item=>{ const b=row(item); return { code:string(b.code), message:string(b.message), dependencyId:optionalId(b.dependencyId) } })
  if (e.eligible===Boolean(blockers.length)) throw new Error('Kết quả điều kiện bán không nhất quán.')
  const definition=version(r.template); if (definition.version.id!==o.templateVersionId) throw new Error('Phiên bản mẫu không khớp gói du thuyền.');
  const prep = r.preparationEligibility == null ? null : (() => {
    const pe = row(r.preparationEligibility)
    if (typeof pe.eligible !== 'boolean') throw new Error('Chưa xác định được điều kiện chuẩn bị gói du thuyền.')
    const pBlockers = array(pe.blockers, item => { const b = row(item); return { code: string(b.code), message: string(b.message), dependencyId: optionalId(b.dependencyId) } })
    return { eligible: pe.eligible, blockers: pBlockers }
  })()
  return { publicationEligible: r.publicationEligibility == null ? undefined : row(r.publicationEligibility).eligible === true, cabinMapping:decodeMapping(r.cabinMapping),template:definition, bindingNames:Object.fromEntries(Object.entries(row(r.bindingNames)).map(([key,name])=>[uuid(key),string(name)])), offer:{ logicalCategoryId:optionalId(o.logicalCategoryId),id, cruiseId, templateVersionId:uuid(o.templateVersionId), revision:revision(o.revision), commercialRevision:revision(o.commercialRevision), shipId:uuid(o.shipId), logicalCategory:string(o.logicalCategory), proposedCabinType:string(o.proposedCabinType), salesStart:instant(o.salesStart), salesEnd:instant(o.salesEnd), status:status(o.status,['DRAFT','PUBLISHED']), saleEnabled:o.saleEnabled, maxSaleQuantity:optionalSaleCap(o.maxSaleQuantity), maxCabins:optionalSaleCap(o.maxCabins) }, bindings:array(r.bindings,item=>{ const b=row(item); return { id:uuid(b.id), benefitId:uuid(b.benefitId), ...reference(b) } }), prices, currentApprovedPriceRevisionId:optionalId(r.currentApprovedPriceRevisionId), eligibility:{ eligible:e.eligible, blockers }, preparationEligibility: prep }
}
function decodeMapping(value:unknown):CabinMappingEvidence {const m=row(value);return{mappingId:optionalId(m.mappingId),cabinIds:array(m.cabinIds,uuid),revision:m.revision==null?null:revision(m.revision),confirmedBy:optionalId(m.confirmedBy),confirmedAt:m.confirmedAt==null?null:instant(m.confirmedAt),blockers:array(m.blockers,value=>{const b=row(value);return{code:string(b.code),message:string(b.message)}})}}
export function decodeProgramCheck(value: unknown): ProgramCheck {
  const r = row(value)
  if (typeof r.canUpdate !== 'boolean') throw new Error('Không xác định được quyền cập nhật chương trình chuyến.')
  return {
    cruiseRevision: revision(r.cruiseRevision),
    canUpdate: r.canUpdate,
    items: array(r.items, item => {
      const entry = row(item)
      if (typeof entry.requiresSchedule !== 'boolean') throw new Error('Thiếu thông tin lịch của thành phần chương trình.')
      return {
        resourceType: status(entry.resourceType, ['ACTIVITY', 'SERVICE'] as const),
        resourceId: uuid(entry.resourceId),
        resourceName: string(entry.resourceName),
        requiresSchedule: entry.requiresSchedule,
        required: entry.required !== false,
        targets: array(entry.targets, target => {
          const t = row(target)
          return {
            offerId: uuid(t.offerId),
            offerRevision: revision(t.offerRevision),
            benefitId: uuid(t.benefitId),
            offerName: string(t.offerName),
          }
        }),
      }
    }),
  }
}
function request<T>(path: string, decode: (value: unknown) => T, options: { method?: 'POST' | 'PATCH' | 'PUT' | 'DELETE'; body?: unknown; signal?: AbortSignal; query?: Record<string, number> } = {}) {
  return apiRequestRaw(path,(value,statusCode)=>{
    try { const envelope=row(value); if (envelope.success!==true) throw new Error('Server chưa xác nhận kết quả.'); return decode(envelope.data) }
    catch (error) { throw new ApiError(error instanceof Error?error.message:'Không đọc được dữ liệu gói du thuyền.',statusCode) }
  },options)
}
const root='/cruise-package-templates'
const departure=(id:string)=>`/cruise/${encodeURIComponent(id)}/cruise-package-offers`
const matchedOffer=(cruiseId:string,offerId?:string)=>(value:unknown)=>{ const result=decodeCruisePackageOffer(value); if (result.offer.cruiseId!==cruiseId||offerId&&result.offer.id!==offerId) throw new Error('Phản hồi không khớp chuyến hoặc gói du thuyền.'); return result }
export const cruisePackageApi = {
  addonConfiguration:(cruiseId:string,signal?:AbortSignal)=>request(`/cruise/${encodeURIComponent(cruiseId)}/cruise-package-addons/configuration`,value=>{
    const r=row(value)
    if(r.cruiseId!==cruiseId||typeof r.canCreate!=='boolean')throw new Error('Không xác định được khả năng cấu hình Add-on của chuyến.')
    if(r.currencyCode!=='VND')throw new Error('Máy chủ chưa xác nhận hỗ trợ giá dịch vụ mua thêm bằng VND. Cần cập nhật Backend trước khi tạo giá mới.')
    return {cruiseId,shipId:optionalId(r.shipId),canCreate:r.canCreate,reason:optionalText(r.reason),currencyCode:'VND',departureAt:r.departureAt==null?null:instant(r.departureAt),returnAt:r.returnAt==null?null:instant(r.returnAt),bookingOpensAt:r.bookingOpensAt==null?null:instant(r.bookingOpensAt),bookingClosesAt:r.bookingClosesAt==null?null:instant(r.bookingClosesAt),candidates:array(r.candidates,value=>{
      const c=row(value)
      if(typeof c.eligible!=='boolean')throw new Error('Chưa có kết quả đối chiếu nguồn Add-on.')
      return {resourceType:status(c.resourceType,['ACTIVITY','EXCURSION','SERVICE'] as const),resourceId:uuid(c.resourceId),name:string(c.name),unitCode:optionalText(c.unitCode),cutoffLimit:c.cutoffLimit==null?null:instant(c.cutoffLimit),eligible:c.eligible,blocker:optionalText(c.blocker),allowedStages:array(c.allowedStages,s=>status(s,['BOOKING','PRE_DEPARTURE','ONBOARD'] as const))}
    })} satisfies AddonConfiguration
  },{signal}),
  shipOptions: (signal?: AbortSignal) => request(`${root}/ship-options`, value => array<ShipOption>(value, item => {
    const ship = row(item)
    return {
      id: uuid(ship.id),
      name: string(ship.name),
      code: optionalText(ship.code),
      totalCapacity:
        typeof ship.totalCapacity === 'number' && Number.isSafeInteger(ship.totalCapacity) && ship.totalCapacity >= 0
          ? ship.totalCapacity
          : null,
    }
  }), { signal }),
  shipCabinTypes: (shipId: string, signal?: AbortSignal) => request(
    `${root}/ship-options/${encodeURIComponent(shipId)}/cabin-types`, value => array<ShipCabinOption>(value, item => {
      const cabin = row(item)
      const count = revision(cabin.count)
      if (!count) throw new Error('Số phòng trong danh mục tàu không hợp lệ.')
      const cabins = Array.isArray(cabin.cabins)
        ? cabin.cabins.map(entry => {
            const c = row(entry)
            return {
              cabinNumber: string(c.cabinNumber),
              deckName: string(c.deckName),
              capacity: revision(c.capacity),
            }
          })
        : []
      const totalCapacity =
        typeof cabin.totalCapacity === 'number' && Number.isSafeInteger(cabin.totalCapacity) && cabin.totalCapacity >= 0
          ? cabin.totalCapacity
          : cabins.reduce((sum, entry) => sum + entry.capacity, 0)
      return { type: status(cabin.type, cabinTypes), count, totalCapacity, cabins }
    }), { signal },
  ),
  entitlements:(bookingId:string,signal?:AbortSignal)=>request(`/booking/${encodeURIComponent(bookingId)}/cruise-package-entitlements`,v=>array(v,decodeEntitlement),{signal}),
  usageOptions:(signal?:AbortSignal)=>request(`${root}/benefit-usage-options`,v=>{const r=row(v);return {usagePolicies:array(r.usagePolicies,i=>status(i,['UNLIMITED','LIMITED'])),usageUnits:array(r.usageUnits,i=>status(i,['PARTICIPATION','SERVICE_UNIT']))}},{signal}),
  available:(cruiseId:string,signal?:AbortSignal)=>request(`${departure(cruiseId)}/available`,v=>decodeCruisePackageCatalog(v,cruiseId),{signal}),
  templates:(signal?:AbortSignal)=>request(root,v=>array(v,template),{signal}),
  versions:(id:string,signal?:AbortSignal)=>request(`${root}/${id}/versions`,v=>{ const result=array(v,version); if(result.some(r=>r.version.templateId!==id))throw new Error('Phiên bản không khớp mẫu.'); return result },{signal}),
  createTemplateWithVersion: (code: string, body: ShipBackedVersionInput) => request(
    `${root}/with-version`, value => savedDraft(value, body), { method: 'POST', body: { code, version: body } },
  ),
  createVersion: (id: string, body: ShipBackedVersionInput) => request(
    `${root}/${encodeURIComponent(id)}/versions`, value => savedDraft(value, body, id), { method: 'POST', body },
  ),
  publishVersion:(id:string,expectedRevision:number)=>request(`${root}/versions/${id}/publish`,v=>{const result=version(v);if(result.version.id!==id||result.version.status!=='PUBLISHED')throw new Error('Chưa xác nhận phát hành đúng phiên bản.');return result},{method:'POST',body:{expectedRevision}}),
  resources:(type:ResourceType,cruiseId?:string,signal?:AbortSignal)=>request(`${root}/benefit-resources?${new URLSearchParams({type,...(cruiseId?{cruiseId}:{})})}`,v=>array(v,item=>{const r=row(item);return{id:uuid(r.id),name:string(r.name),unitCode:optionalText(r.unitCode)}}),{signal}),
  context:(cruiseId:string,signal?:AbortSignal)=>request(`${departure(cruiseId)}/context`,v=>{const r=row(v);if(r.cruiseId!==cruiseId||typeof r.canConfigure!=='boolean'||typeof r.canCreatePrice!=='boolean'||typeof r.canReviewPrice!=='boolean')throw new Error('Không đọc được quyền cấu hình gói du thuyền.');return {cruiseId,currency:status(r.currency??'USD',['VND','USD']),shipId:optionalId(r.shipId),planStatus:string(r.planStatus),canConfigure:r.canConfigure,canCreatePrice:r.canCreatePrice,canReviewPrice:r.canReviewPrice,unifiedPackageReview:r.unifiedPackageReview===true,departureDatetime:r.departureDatetime==null?null:instant(r.departureDatetime),returnDatetime:r.returnDatetime==null?null:instant(r.returnDatetime),bookingOpensAt:r.bookingOpensAt==null?null:instant(r.bookingOpensAt),bookingClosesAt:r.bookingClosesAt==null?null:instant(r.bookingClosesAt)} satisfies CruisePackageContext},{signal}),
  offers:(cruiseId:string,signal?:AbortSignal)=>request(departure(cruiseId),v=>array(v,matchedOffer(cruiseId)),{signal}),
  cabinOptions:(cruiseId:string,signal?:AbortSignal)=>request(`${departure(cruiseId)}/cabin-options`,v=>array(v,item=>status(item,['INTERIOR','OCEAN_VIEW','BALCONY','SUITE'])),{signal}),
  createOffer:(cruiseId:string,body:OfferInput)=>request(departure(cruiseId),matchedOffer(cruiseId),{method:'POST',body}),
  removeOffer:(cruiseId:string,offerId:string,expectedRevision:number)=>request(`${departure(cruiseId)}/${encodeURIComponent(offerId)}`,value=>{
    if(value!=null)throw new Error('Chưa xác nhận được kết quả gỡ gói khỏi chuyến.')
  },{method:'DELETE',query:{expectedRevision}}),
  upgradeOffer:(cruiseId:string,offerId:string,expectedRevision:number,body:OfferInput)=>request(`${departure(cruiseId)}/${offerId}/upgrade-version`,matchedOffer(cruiseId,offerId),{method:'POST',body:{expectedRevision,offer:body}}),
  updateSaleCaps:(cruiseId:string,offerId:string,expectedOfferRevision:number,maxSaleQuantity:number,maxCabins:number)=>
    request(`${departure(cruiseId)}/${encodeURIComponent(offerId)}/sale-caps`,value=>{
      const result=matchedOffer(cruiseId,offerId)(value)
      if(result.offer.revision<=expectedOfferRevision || result.offer.maxSaleQuantity!==maxSaleQuantity || result.offer.maxCabins!==maxCabins)
        throw new Error('Chưa xác nhận được giới hạn bán vừa lưu.')
      return result
    },{method:'PUT',body:{expectedOfferRevision,maxSaleQuantity,maxCabins}}),
  updateSalesWindow:(cruiseId:string,offerId:string,expectedRevision:number,salesStart:string,salesEnd:string)=>request(`${departure(cruiseId)}/${offerId}/sales-window`,matchedOffer(cruiseId,offerId),{method:'PATCH',body:{expectedRevision,salesStart,salesEnd}}),
  createPrice:(cruiseId:string,offerId:string,expectedOfferRevision:number,amount:string)=>request(`${departure(cruiseId)}/${offerId}/prices`,matchedOffer(cruiseId,offerId),{method:'POST',body:{expectedOfferRevision,amount}}),
  reviewPrice:(cruiseId:string,offerId:string,priceId:string,expectedRevision:number,action:'submit'|'approve'|'return',reason?:string)=>request(`${departure(cruiseId)}/${offerId}/prices/${priceId}/${action}`,v=>{const result=matchedOffer(cruiseId,offerId)(v);const target=result.prices.find(p=>p.id===priceId);if(!target||target.status!==(action==='submit'?'SUBMITTED':action==='approve'?'APPROVED':'RETURNED'))throw new Error('Chưa xác nhận kết quả xét duyệt đúng revision giá.');return result},{method:'POST',body:{expectedRevision,reason}}),
  publishOffer:(cruiseId:string,offerId:string,expectedRevision:number)=>request(`${departure(cruiseId)}/${offerId}/publish`,v=>{const result=matchedOffer(cruiseId,offerId)(v);if(result.offer.status!=='PUBLISHED')throw new Error('Chưa xác nhận phát hành gói du thuyền.');return result},{method:'POST',body:{expectedRevision}}),
  programCheck:(cruiseId:string,signal?:AbortSignal)=>request<ProgramCheck>(`${departure(cruiseId)}/program-check`,decodeProgramCheck,{signal}),
  programUpdate:(cruiseId:string,body:ProgramUpdate)=>request<ProgramCheck>(`${departure(cruiseId)}/program-update`,decodeProgramCheck,{method:'POST',body}),
}
