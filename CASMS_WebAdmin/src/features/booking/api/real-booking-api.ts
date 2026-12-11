import { ApiError, apiRequest } from '@/shared/api';
import { decodeBookingContext, decodeBookingSummary, type BookingContext, type BookingSummary } from '@/domain/booking-context';
import { decodeCruisePackageBookingFields, type CabinSelectionMode, type CruisePackageCatalog, type CruisePackageBookingFields } from '@/domain/cruise-package';
import { isPricedRoom, isWholeVnd, roomCapacity, roomLimit } from '../model/cabin-only-booking'
import { normalizeVoucherCode } from './v3-addons-api'

export type AvailableCabin = { cabinId: string; cabinNumber: string; deckId: string | null; deckNumber: number | null; deckName: string | null; cabinType: string; capacity: number; remainingCapacity: number; isAccessible: boolean | null; priceMultiplier?: number | null; estimatedPrice?: number | null; approvedRoomPriceVnd?: number | null }
export function approvedRoomPriceAmount(cabin: Pick<AvailableCabin, 'approvedRoomPriceVnd'> | null | undefined): number | null {
  const value = cabin?.approvedRoomPriceVnd
  return isWholeVnd(value) && value > 0 ? value : null
}

export type CabinAllocationGroupOption = {
  cabinGroupKey: string
  cabinType: string | null
  logicalCategory: string | null
  allocated: boolean
  assignedCabinId: string | null
  assignedCabinNumber: string | null
  assignedDeckNumber: number | null
  blockerCode?: string | null
  blockerMessage?: string | null
  members: {
    bookingPassengerId: string
    fullName: string
    participationStatus: string
    assignedCabinId?: string | null
    assignedCabinNumber?: string | null
  }[]
  eligibleCabins: AvailableCabin[]
}
export type CabinAllocationOptions = {
  bookingId: string
  bookingReference: string
  bookingStatus: string
  cruiseId: string
  cruiseStatus?: string | null
  shipId: string | null
  shipName: string | null
  canAllocate: boolean
  blockerCode?: string | null
  blockerMessage?: string | null
  groups: CabinAllocationGroupOption[]
}
export type BookingListItem = BookingSummary & { createdAt: string | null; agreedFareAmount: number | null; currency: string | null; departureDatetime: string | null; passengerCount: number | null }
type BookingProfile = BookingContext['passengers'][number] & CruisePackageBookingFields & { dateOfBirth: string | null; nationality: string | null; email: string | null; phoneNumber: string | null; deckNumber: number | null; cabinType: string | null; requestedCabinCategory: string | null; roomGroupEvidence: boolean; tourPackageType: string | null; agreedPackagePrice: number | null }
export type BookingInstallment = {
  installmentId: string | null
  sequenceNo: number
  requiredAmount: number
  currency: string
  dueAt: string | null
  status: string
  installmentType: string
  description: string | null
  paidAmount: number | null
  outstandingAmount: number | null
  paid: boolean | null
}
export type BookingDetail = { holdExpiresAt?: string | null; representativeBookingPassengerId?: string | null } & Omit<BookingContext, 'passengers'> & { passengers: BookingProfile[]; shipName?: string | null; cruiseCode?: string | null; contractDocumentReference?: string | null; contractAcceptedAt?: string | null; grossCollectedAmount?: number | null; completedRefundAmount?: number | null; totalPaidAmount?: number | null; outstandingBalance?: number | null; collectibleOutstanding?: number | null; agreedFareAmount: number; currency: string; requiredDepositAmount: number; finalPaymentDueAt: string | null; contractReference: string | null; contractStatus: string | null; paymentPlan: string | null; contractSigningInstructions: string | null; departureDatetime: string | null; returnDatetime: string | null; cancellationReason: string | null; installments: BookingInstallment[] }
export type BookingPersonDraft = { fullName: string; dateOfBirth: string; nationality: string; documentType: '' | 'NationalID' | 'Passport'; documentNumber: string; email: string; phoneNumber: string; cabinId: string; tourPackageId: string; cabinSelectionMode?:CabinSelectionMode; cabinGroupKey?:string; farePackageOfferId?:string; farePackagePriceRevisionId?:string; servicePackageId?:string; servicePackageRevision?:number; packageVoucherCode?:string; optionalInsuranceSelectionId?:string }
export type BookingDraft = { cabinOnly?: boolean; legacyCabinOnly?: boolean; cruiseId: string; currency: string; paymentPlan: 'FULL' | 'DEPOSIT' | 'STAGES'; notes: string; passengers: BookingPersonDraft[] }
export type BookingCruiseOption = { saleScope?: string | null; pricingPolicyVersion?: string; cabinTypes?: { cabinType: string; approvedRoomPriceVnd?: number | null; baseFare: number | null; sellable: boolean }[]; saleCurrency?: 'VND' | 'USD'; sellable?: boolean; saleState?: string; stopReason?: string | null; remainingCapacity?: number; evaluatedAt?: string; cruiseId: string; cruiseCode: string; cruiseName: string; status: string; shipId: string | null; shipName?: string | null; departureDatetime: string; returnDatetime?: string }
export function decodeBookingDetail(value: unknown): BookingDetail {
  const context = decodeBookingContext(value), row = value as Record<string, unknown>
  const validMoney = (amount: unknown) => typeof amount === 'number' && Number.isFinite(amount) && amount >= 0
  if (['agreedFareAmount', 'requiredDepositAmount'].some(key => !validMoney(row[key])) || typeof row.currency !== 'string' || !Array.isArray(row.installments)) throw new Error('Thông tin giá và hợp đồng đặt chỗ không đầy đủ.')
  if (!/^[A-Z]{3}$/.test(row.currency) || (row.agreedFareAmount as number) < 0 || (row.requiredDepositAmount as number) < 0
    || (row.paymentPlan != null && !['FULL', 'DEPOSIT', 'STAGES'].includes(String(row.paymentPlan)))
    || (row.contractStatus != null && !['Draft', 'Accepted', 'Cancelled'].includes(String(row.contractStatus)))
    || ['contractReference', 'contractStatus', 'contractSigningInstructions', 'cancellationReason', 'shipName', 'cruiseCode', 'contractDocumentReference', 'representativeBookingPassengerId'].some(key => row[key] != null && typeof row[key] !== 'string')
    || ['totalPaidAmount', 'outstandingBalance'].some(key => row[key] != null && !validMoney(row[key]))
    || ['departureDatetime', 'returnDatetime', 'finalPaymentDueAt', 'contractAcceptedAt', 'holdExpiresAt'].some(key => row[key] != null && (typeof row[key] !== 'string' || !Number.isFinite(Date.parse(row[key] as string))))
    || row.installments.some(item =>
      !item
      || !Number.isSafeInteger(item.sequenceNo)
      || item.sequenceNo < 1
      || typeof item.requiredAmount !== 'number'
      || !Number.isFinite(item.requiredAmount)
      || item.requiredAmount < 0
      || typeof item.currency !== 'string'
      || !/^[A-Z]{3}$/.test(item.currency)
      || !['Scheduled', 'Cancelled'].includes(item.status)
      || !['Deposit', 'FinalFare'].includes(item.installmentType)
      || (item.installmentId != null && typeof item.installmentId !== 'string')
      || (item.description != null && typeof item.description !== 'string')
      || (item.paidAmount != null && (typeof item.paidAmount !== 'number' || !Number.isFinite(item.paidAmount) || item.paidAmount < 0 || (item.paidAmount >= 2 ** 39 && !(item.currency === 'VND' && isWholeVnd(item.paidAmount)))))
      || (item.outstandingAmount != null && (typeof item.outstandingAmount !== 'number' || !Number.isFinite(item.outstandingAmount) || item.outstandingAmount < 0 || (item.outstandingAmount >= 2 ** 39 && !(item.currency === 'VND' && isWholeVnd(item.outstandingAmount)))))
      || (item.paid != null && typeof item.paid !== 'boolean')
      || (item.dueAt != null && (typeof item.dueAt !== 'string' || !Number.isFinite(Date.parse(item.dueAt)))))) throw new Error('Thông tin giá và hợp đồng đặt chỗ không hợp lệ.')
  const installments: BookingInstallment[] = (row.installments as Record<string, unknown>[]).map(item => ({
    installmentId: typeof item.installmentId === 'string' ? item.installmentId : null,
    sequenceNo: item.sequenceNo as number,
    requiredAmount: item.requiredAmount as number,
    currency: item.currency as string,
    dueAt: typeof item.dueAt === 'string' ? item.dueAt : null,
    status: item.status as string,
    installmentType: item.installmentType as string,
    description: typeof item.description === 'string' ? item.description : null,
    paidAmount: typeof item.paidAmount === 'number' ? item.paidAmount : null,
    outstandingAmount: typeof item.outstandingAmount === 'number' ? item.outstandingAmount : null,
    paid: typeof item.paid === 'boolean' ? item.paid : null,
  }))
  const passengers = context.passengers.map((person, index) => {
    const source = (row.passengers as Record<string, unknown>[])[index]
    if (['dateOfBirth', 'nationality', 'email', 'phoneNumber', 'cabinType', 'requestedCabinCategory'].some(key => source[key] != null && typeof source[key] !== 'string')
      || (source.dateOfBirth != null && (!/^\d{4}-\d{2}-\d{2}$/.test(String(source.dateOfBirth)) || !Number.isFinite(Date.parse(String(source.dateOfBirth))) || new Date(String(source.dateOfBirth)).toISOString().slice(0, 10) !== source.dateOfBirth))) throw new Error('Thông tin hồ sơ hành khách không hợp lệ.')
    // Do not render or carry the Backend's protected document-number field.
    return { ...person, cabinType: typeof source.cabinType === 'string' ? source.cabinType : null,
      requestedCabinCategory: typeof source.requestedCabinCategory === 'string' ? source.requestedCabinCategory : null,
      roomGroupEvidence: source.farePackageOfferId == null && (source.cabinSelectionMode != null || source.cabinGroupKey != null),
      tourPackageType: typeof source.tourPackageType === 'string' && source.tourPackageType ? source.tourPackageType : null,
      agreedPackagePrice: typeof source.agreedPackagePrice === 'number' && Number.isFinite(source.agreedPackagePrice) && source.agreedPackagePrice >= 0 ? source.agreedPackagePrice : null,
      ...decodeCruisePackageBookingFields(source,person.bookingPassengerId,context.bookingId,context.bookingStatus), dateOfBirth: source.dateOfBirth ?? null, nationality: source.nationality ?? null, email: source.email ?? null, phoneNumber: source.phoneNumber ?? null, deckNumber: typeof source.deckNumber === 'number' && Number.isSafeInteger(source.deckNumber) ? source.deckNumber : null }
  })
  return {
    ...row,
    ...context,
    grossCollectedAmount: validMoney(row.grossCollectedAmount) ? row.grossCollectedAmount : null,
    completedRefundAmount: validMoney(row.completedRefundAmount) ? row.completedRefundAmount : null,
    collectibleOutstanding: validMoney(row.collectibleOutstanding) ? row.collectibleOutstanding : null,
    passengers,
    installments,
    paymentPlan: row.paymentPlan ?? null,
  } as BookingDetail
}
function decodeListItem(value: unknown): BookingListItem {
  const summary = decodeBookingSummary(value), row = value as Record<string, unknown>
  if ((row.agreedFareAmount != null && (typeof row.agreedFareAmount !== 'number' || !Number.isFinite(row.agreedFareAmount) || row.agreedFareAmount < 0))
    || (row.currency != null && (typeof row.currency !== 'string' || !/^[A-Z]{3}$/.test(row.currency)))
    || ['departureDatetime','createdAt'].some(key => row[key] != null && (typeof row[key] !== 'string' || !Number.isFinite(Date.parse(row[key] as string))))
    || (row.passengerCount != null && (!Number.isSafeInteger(row.passengerCount) || (row.passengerCount as number) < 0))) throw new Error('Thông tin tóm tắt đặt chỗ không hợp lệ.')
  return { ...summary, createdAt: row.createdAt as string ?? null, agreedFareAmount: row.agreedFareAmount as number ?? null, currency: row.currency as string ?? null, departureDatetime: row.departureDatetime as string ?? null, passengerCount: row.passengerCount as number ?? null }
}
const path = (id: string) => '/booking/' + encodeURIComponent(id)
export function serializeCabinSelection(person:BookingPersonDraft,quote=false,options?:{cabinOnly?:boolean}) {
  if(options?.cabinOnly){
    return {
      cabinId:person.cabinId,
      cabinSelectionMode:'PHYSICAL_CABIN' as const,
      cabinGroupKey:person.cabinId?`CABIN:${person.cabinId}`:undefined,
    }
  }
  const fare=Boolean(person.farePackageOfferId||person.farePackagePriceRevisionId||person.cabinSelectionMode==='CATEGORY_HOLD')
  if(!fare)return {cabinId:person.cabinId,tourPackageId:person.tourPackageId||(quote?null:undefined)}
  return {cabinId:person.cabinSelectionMode==='CATEGORY_HOLD'?null:person.cabinId,tourPackageId:person.tourPackageId||undefined,
    cabinSelectionMode:person.cabinSelectionMode,cabinGroupKey:person.cabinGroupKey?.trim()||undefined,
    farePackageOfferId:person.farePackageOfferId,farePackagePriceRevisionId:person.farePackagePriceRevisionId}
}
export function serializeV3PersonAddons(person: BookingPersonDraft) {
  const addons: {
    servicePackageId?: string
    servicePackageRevision?: number
    packageVoucherCode?: string
    optionalInsuranceSelectionId?: string
  } = {}
  if (person.servicePackageId) {
    addons.servicePackageId = person.servicePackageId
    if (typeof person.servicePackageRevision === 'number' && Number.isSafeInteger(person.servicePackageRevision) && person.servicePackageRevision >= 1) {
      addons.servicePackageRevision = person.servicePackageRevision
    }
    const voucher = normalizeVoucherCode(person.packageVoucherCode)
    if (voucher) addons.packageVoucherCode = voucher
  }
  if (person.optionalInsuranceSelectionId) {
    addons.optionalInsuranceSelectionId = person.optionalInsuranceSelectionId
  }
  return addons
}
export function serializeBooking(draft: BookingDraft) {
  return { ...(draft.cabinOnly ? { cabinOnly: true } : {}), cruiseId: draft.cruiseId, currency: draft.currency, paymentPlan: draft.paymentPlan, notes: draft.notes.trim() || undefined, passengers: draft.passengers.map(person => ({ fullName: person.fullName.trim(), ...(draft.cabinOnly ? { cabinId: person.cabinId, ...serializeV3PersonAddons(person) } : draft.legacyCabinOnly ? { cabinId: person.cabinId } : serializeCabinSelection(person)), dateOfBirth: person.dateOfBirth || undefined, nationality: person.nationality.trim() || undefined, documentType: person.documentType || undefined, documentNumber: person.documentNumber.trim() || undefined, email: person.email.trim() || undefined, phoneNumber: person.phoneNumber.trim() || undefined })) }
}
export function bookingCruisePackageSelectionErrors(draft:BookingDraft,catalog:CruisePackageCatalog|null|undefined):Record<string,string> {
  const errors:Record<string,string>={}
  if(draft.cabinOnly)return errors
  if(!catalog||catalog.cruiseId!==draft.cruiseId){if(draft.cruiseId)errors['real-booking-cruise']='Cần đối chiếu danh mục gói vé của đúng chuyến khởi hành.';return errors}
  const groups=new Map<string,string>()
  const physicalCabinOwners=new Map<string,string>()
  draft.passengers.forEach((person,index)=>{
    const fare=catalog.offers.find(o=>o.selection.offerId===person.farePackageOfferId)?.selection
    if(catalog.fareManaged&&(!fare||fare.priceRevisionId!==person.farePackagePriceRevisionId))errors[`person-${index}-farePackageOfferId`]='Chọn gói vé và giá hiện hành của chuyến; không tự dùng giá mới khi lựa chọn cũ đã thay đổi.'
    if(!catalog.fareManaged&&(person.farePackageOfferId||person.cabinSelectionMode==='CATEGORY_HOLD'))errors[`person-${index}-farePackageOfferId`]='Lựa chọn gói vé không khớp phạm vi bán của chuyến khởi hành.'
    if(person.farePackageOfferId&&fare){
      const key=person.cabinGroupKey?.trim()||(person.cabinSelectionMode==='CATEGORY_HOLD'?'BOOKING_GROUP':'CABIN:'+person.cabinId)
      const resource=person.cabinSelectionMode+':'+(person.cabinSelectionMode==='CATEGORY_HOLD'?fare.cabinType:person.cabinId)
      const previous=groups.get(key)
      if(previous&&previous!==resource)errors[`person-${index}-cabinGroupKey`]='Một nhóm phải giữ nguyên trong một hạng/cabin; không tự chia nhóm.'
      groups.set(key,resource)
      if(person.cabinSelectionMode==='PHYSICAL_CABIN'&&person.cabinId){
        if(Array.isArray(fare.physicalCabinIds)&&!fare.physicalCabinIds.includes(person.cabinId)){
          errors[`person-${index}-cabinId`]='Phòng đã chọn không thuộc hạng cabin của gói du thuyền này.'
        } else {
          const owner=physicalCabinOwners.get(person.cabinId)
          if(owner&&owner!==key)errors[`person-${index}-cabinId`]='Mỗi nhóm cần một phòng riêng; phòng này đã được chọn cho nhóm khác.'
          else physicalCabinOwners.set(person.cabinId,key)
        }
      }
    }
  })
  return errors
}
export function bookingPackageErrors(draft: BookingDraft, packages: { id: string; currency: string }[] | null): Record<string, string> {
  const errors: Record<string, string> = {}
  draft.passengers.forEach((person, index) => {
    if (!person.tourPackageId) return
    const pack = packages?.find(item => item.id === person.tourPackageId)
    if (!pack) errors[`person-${index}-tourPackageId`] = 'Gói đã chọn chưa tải được hoặc không còn hoạt động. Bỏ chọn hoặc tải lại gói.'
    else if (pack.currency !== draft.currency) errors[`person-${index}-tourPackageId`] = `Gói dùng ${pack.currency}, khác tiền tệ đặt chỗ ${draft.currency}. Chọn gói cùng tiền tệ hoặc bỏ chọn gói.`
  })
  return errors
}
export function bookingFieldErrors(draft: BookingDraft, cruise: BookingCruiseOption | undefined, cabins: AvailableCabin[] | null, now = Date.now(), step = 3): Record<string, string> {
  const errors: Record<string, string> = {}
  const used = new Map<string, number>(), cabinOwners = new Map<string, string>(), documents = new Set<string>()
  if (step !== 2) {
    if (!draft.cruiseId) {
      errors['real-booking-cruise'] = 'Vui lòng chọn chuyến khởi hành đang mở bán trước khi tiếp tục.'
    } else if (!cruise || cruise.cruiseId !== draft.cruiseId || cruise.status !== 'PUBLISHED' || cruise.sellable !== true || !cruise.shipId || !Number.isFinite(Date.parse(cruise.departureDatetime)) || Date.parse(cruise.departureDatetime) <= now) {
      errors['real-booking-cruise'] = 'Chọn chuyến khởi hành đang mở bán và còn chỗ theo dữ liệu máy chủ.'
    } else if (!cabins || !draft.passengers.length) {
      errors['real-booking-cruise'] = 'Cần danh sách phòng trống và ít nhất một hành khách.'
    }
    if (!errors['real-booking-cruise']) {
      const isCabinOnly = cruise?.saleScope === 'CABIN_ONLY'
      draft.passengers.forEach(person => { if (person.cabinId) used.set(person.cabinId, (used.get(person.cabinId) ?? 0) + 1) })
      if (draft.cabinOnly && used.size > roomLimit) errors['real-booking-cruise'] = 'Chọn tối đa 50 phòng cho mỗi yêu cầu báo giá.'
      draft.passengers.forEach((person, index) => {
        const fare=Boolean(person.farePackageOfferId||person.farePackagePriceRevisionId||person.cabinSelectionMode==='CATEGORY_HOLD')
        if (cruise?.saleScope === 'CABIN_ONLY' && person.tourPackageId) {
          errors[`person-${index}-tourPackageId`] = 'Chuyến chỉ bán chỗ trong phòng. Hãy chọn lại phòng để bỏ gói kèm theo.'
        }
        if (draft.cabinOnly && (fare || person.tourPackageId || person.cabinGroupKey || person.cabinSelectionMode)) {
          errors[`person-${index}-cabinId`] = 'Đặt phòng độc lập chỉ nhận phòng vật lý đã chọn.'
          return
        }
        if(fare&&(!person.farePackageOfferId||!person.farePackagePriceRevisionId))errors[`person-${index}-farePackageOfferId`]='Chọn đúng gói vé và phiên bản giá cho hành khách.'
        if(fare&&!person.cabinSelectionMode)errors[`person-${index}-cabinSelectionMode`]='Chọn cabin vật lý ngay hoặc giữ chỗ theo hạng.'
        if(fare&&person.tourPackageId)errors[`person-${index}-tourPackageId`]='Cần bỏ lựa chọn gói dịch vụ cũ trước khi dùng gói vé.'
        if(person.cabinSelectionMode==='CATEGORY_HOLD'){if(person.cabinId)errors[`person-${index}-cabinId`]='Không đồng thời chọn cabin vật lý và giữ chỗ theo hạng.';return}
        const cabin = cabins?.find(item => item.cabinId === person.cabinId)
        const groupKey = person.cabinGroupKey?.trim() || (person.cabinId ? 'CABIN:' + person.cabinId : `UNASSIGNED_PHYSICAL:${index}`)
        const existingOwner = cabin ? cabinOwners.get(cabin.cabinId) : undefined
        const cabinCount = cabin ? (used.get(cabin.cabinId) ?? 0) : 0
        if (!cabin) errors[`person-${index}-cabinId`] = 'Vui lòng chọn phòng còn trống.'
        else if (draft.cabinOnly && (!isPricedRoom(cabin) || (used.get(cabin.cabinId) ?? 0) > roomCapacity(cabin))) errors[`person-${index}-cabinId`] = 'Chọn phòng trống nguyên phòng, có giá đã duyệt và đủ chỗ cho nhóm tối đa hai khách.'
        else if (existingOwner && existingOwner !== groupKey) errors[`person-${index}-cabinId`] = `Phòng ${cabin.cabinNumber} đã được chọn cho nhóm khác; mỗi nhóm cần một phòng riêng.`
        else if (isCabinOnly && cabin.remainingCapacity !== cabin.capacity) errors[`person-${index}-cabinId`] = `Phòng ${cabin.cabinNumber} không còn trống nguyên phòng.`
        else if (isCabinOnly && approvedRoomPriceAmount(cabin) === null) errors[`person-${index}-cabinId`] = `Phòng ${cabin.cabinNumber} chưa có giá phòng được xác nhận.`
        else if (isCabinOnly && cabinCount > 2) errors[`person-${index}-cabinId`] = `Phòng độc lập nhận tối đa 2 khách mỗi phòng (đang chọn ${cabinCount} khách cho phòng ${cabin.cabinNumber}).`
        else if (cabinCount > cabin.remainingCapacity) errors[`person-${index}-cabinId`] = `Phòng ${cabin.cabinNumber} chỉ còn ${cabin.remainingCapacity} chỗ cho nhóm của bạn.`
        else if(fare&&cabin.remainingCapacity!==cabin.capacity)errors[`person-${index}-cabinId`]='Cabin đã có phân bổ khác; chọn cabin còn nguyên khả năng đáp ứng nhóm.'
        if (cabin && !existingOwner) cabinOwners.set(cabin.cabinId, groupKey)
      })
    }
  }
  if (step !== 1) {
    if (!/^[A-Z]{3}$/.test(draft.currency)) errors['real-booking-currency'] = 'Tiền tệ phải là mã 3 chữ cái in hoa.'
    if (!['FULL', 'DEPOSIT', 'STAGES'].includes(draft.paymentPlan)) errors['real-booking-plan'] = 'Chọn hình thức thanh toán hợp lệ.'
    if (draft.notes.length > 500) errors['real-booking-notes'] = 'Ghi chú không được vượt quá 500 ký tự.'
    if (!draft.passengers[0]?.email.trim() && !draft.passengers[0]?.phoneNumber.trim()) errors['person-0-email'] = 'Người đại diện cần email hoặc số điện thoại liên hệ.'
    draft.passengers.forEach((person, index) => {
      const field = (key: keyof BookingPersonDraft, message: string) => { errors[`person-${index}-${key}`] = message }
      if (person.fullName.trim().length < 2 || person.fullName.trim().length > 100) field('fullName', 'Họ tên cần từ 2 đến 100 ký tự.')
      if (person.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(person.email.trim())) field('email', 'Email chưa đúng định dạng.')
      if (person.phoneNumber.trim() && !/^(\+?[0-9]{8,15})$/.test(person.phoneNumber.trim())) field('phoneNumber', 'Số điện thoại cần 8–15 chữ số, có thể bắt đầu bằng +.')
      if (person.dateOfBirth) {
        const birth = Date.parse(person.dateOfBirth)
        const today = new Date(now); today.setHours(0, 0, 0, 0)
        if (!/^\d{4}-\d{2}-\d{2}$/.test(person.dateOfBirth) || !Number.isFinite(birth) || new Date(birth).toISOString().slice(0, 10) !== person.dateOfBirth || birth >= today.getTime()) field('dateOfBirth', 'Ngày sinh cần là ngày hợp lệ trong quá khứ.')
      }
      if (person.documentType && !person.documentNumber.trim()) field('documentNumber', 'Nhập số giấy tờ cho loại đã chọn.')
      const number = person.documentNumber.trim().toUpperCase()
      if (number.length > 30) field('documentNumber', 'Số giấy tờ tối đa 30 ký tự.')
      if (number && documents.has(number)) field('documentNumber', 'Số giấy tờ trùng với hành khách khác.')
      if (number) documents.add(number)
      if (person.nationality.trim() && (person.nationality.trim().length < 2 || person.nationality.trim().length > 10)) field('nationality', 'Mã quốc tịch cần từ 2 đến 10 ký tự (VD: VN).')
    })
  }
  return errors
}
export function validateBooking(draft: BookingDraft, cruise: BookingCruiseOption | undefined, cabins: AvailableCabin[] | null, now = Date.now()): string[] {
  return Object.values(bookingFieldErrors(draft, cruise, cabins, now))
}
export const realBookingApi = {
  async list(page: number, status?: string, cruiseId?: string, signal?: AbortSignal): Promise<{ content: BookingListItem[]; totalPages: number; totalElements: number }> {
    const data = await apiRequest<{ content: unknown[]; number?: number; totalPages: number; totalElements: number }>('/booking', { query: { page, size: 20, sort: 'createdAt,desc', status, cruiseId }, signal })
    if (!Array.isArray(data?.content) || !Number.isSafeInteger(data.totalPages) || data.totalPages < 0 || !Number.isSafeInteger(data.totalElements) || data.totalElements < 0) throw new Error('Danh sách đặt chỗ không hợp lệ.')
    if (data.number != null && data.number !== page) throw new Error('Phản hồi không thuộc trang đặt chỗ yêu cầu.')
    return { ...data, content: data.content.map(decodeListItem) }
  },
  async get(id: string, signal?: AbortSignal) { const data = decodeBookingDetail(await apiRequest<unknown>(path(id), { signal })); if (data.bookingId !== id) throw new Error('Không đúng đặt chỗ yêu cầu.'); return data },
  async historyCruises(signal?: AbortSignal) {
    // /cruise is sale-only for Booking Agents. Derive history from the scoped
    // booking register, across every page, without querying an invented endpoint.
    const choices = new Map<string, { cruiseId: string; cruiseName: string }>()
    for (let page = 0, pages = 1; page < pages; page++) {
      const data = await realBookingApi.list(page, undefined, undefined, signal)
      data.content.forEach(item => choices.set(item.cruiseId, { cruiseId: item.cruiseId, cruiseName: item.cruiseName }))
      pages = data.totalPages
    }
    return [...choices.values()].sort((a, b) => a.cruiseName.localeCompare(b.cruiseName, 'vi'))
  },
  async lookup(reference: string, email: string, phoneNumber: string, signal?: AbortSignal) { const data = decodeBookingDetail(await apiRequest<unknown>('/booking/lookup', { query: { reference: reference.trim(), email: email.trim() || undefined, phoneNumber: phoneNumber.trim() || undefined }, signal })); if (data.bookingReference !== reference.trim()) throw new Error('Mã đặt chỗ trả về không khớp yêu cầu.'); return data },
  async cabins(cruiseId: string, signal?: AbortSignal, filters?: { cabinType?: string; deckId?: string; minCapacity?: number; bookingPassengerId?:string }, view: 'list' | 'model' = 'list'): Promise<AvailableCabin[]> {
    const data = await apiRequest<AvailableCabin[]>(view === 'model' ? '/booking/3d-available-cabins' : '/booking/available-cabins', { query: { cruiseId, ...filters }, signal })
    if (!Array.isArray(data) || data.some(item => !item || typeof item.cabinId !== 'string' || !item.cabinId || typeof item.cabinNumber !== 'string' || !item.cabinNumber || !Number.isSafeInteger(item.remainingCapacity) || item.remainingCapacity < 0 || !Number.isSafeInteger(item.capacity) || item.capacity < 1 || item.remainingCapacity > item.capacity)) throw new Error('Thông tin phòng trống chưa đầy đủ.')
    if (data.some(item => ['estimatedPrice', 'priceMultiplier'].some(key => { const value = item[key as 'estimatedPrice' | 'priceMultiplier']; return value != null && (typeof value !== 'number' || !Number.isFinite(value) || value < 0) }) || (item.deckNumber != null && !Number.isSafeInteger(item.deckNumber)) || (item.isAccessible != null && typeof item.isAccessible !== 'boolean') || ['deckId', 'deckName', 'cabinType'].some(key => { const value = item[key as 'deckId' | 'deckName' | 'cabinType']; return value != null && typeof value !== 'string' }))) throw new Error('Thông tin boong hoặc giá tham chiếu phòng không hợp lệ.')
    if (new Set(data.map(cabin => cabin.cabinId)).size !== data.length) throw new ApiError('Danh sách phòng bị trùng.', 502)
    return data.map(cabin => ({ ...cabin, approvedRoomPriceVnd: isWholeVnd(cabin.approvedRoomPriceVnd) ? cabin.approvedRoomPriceVnd : null }))
  },
  async saleCruises(signal?: AbortSignal) {
    const items: BookingCruiseOption[] = []
    for (let page = 0, pages = 1; page < pages; page++) { const data = await apiRequest<{ content: BookingCruiseOption[]; totalPages: number }>('/cruise', { query: { page, size: 100, status: 'PUBLISHED' }, signal }); if (!Array.isArray(data?.content) || !Number.isSafeInteger(data.totalPages) || data.totalPages < 0 || data.content.some(item => !item || !item.cruiseId || !item.cruiseName || item.status !== 'PUBLISHED' || !Number.isFinite(Date.parse(item.departureDatetime)))) throw new Error('Không tải được chuyến đã công bố.'); items.push(...data.content); pages = data.totalPages }
    const available=await Promise.all(items.map(async (item): Promise<BookingCruiseOption> => {
      const state=await apiRequest<{cruiseId:string;sellable:boolean;saleState?:string;stopReason?:string|null;remainingCapacity?:number;currency?:string;evaluatedAt?:string;saleScope?:unknown;cabinTypes?:unknown;pricingPolicyVersion?:unknown}>(`/cruise/${encodeURIComponent(item.cruiseId)}/sellability`,{signal})
      if(state.cruiseId!==item.cruiseId||typeof state.sellable!=='boolean')throw new ApiError('',502)
      const cabinTypes = Array.isArray(state.cabinTypes) ? state.cabinTypes.flatMap((row: unknown) => {
        if (!row || typeof row !== 'object') return []
        const value = row as Record<string, unknown>
        if (typeof value.cabinType !== 'string' || typeof value.sellable !== 'boolean') return []
        return [{ cabinType: value.cabinType, sellable: value.sellable,
          approvedRoomPriceVnd: value.approvedRoomPriceVnd == null ? null : isWholeVnd(value.approvedRoomPriceVnd) ? value.approvedRoomPriceVnd : undefined,
          baseFare: typeof value.baseFare === 'number' && Number.isFinite(value.baseFare) && value.baseFare >= 0 ? value.baseFare : null }]
      }) : undefined
      return {...item, cabinTypes, pricingPolicyVersion: typeof state.pricingPolicyVersion === 'string' ? state.pricingPolicyVersion : undefined, saleScope: typeof state.saleScope === 'string' ? state.saleScope : state.saleScope == null ? null : undefined, sellable:state.sellable,saleState:state.saleState,stopReason:state.stopReason,
        remainingCapacity:Number.isSafeInteger(state.remainingCapacity)&&state.remainingCapacity!>=0?state.remainingCapacity:undefined,
        saleCurrency:state.currency==='VND'||state.currency==='USD'?state.currency:undefined,evaluatedAt:state.evaluatedAt}
    }))
    return available
  },
  async cruises(signal?: AbortSignal) { return (await realBookingApi.saleCruises(signal)).filter(item => item.sellable === true) },
  async packages(signal?: AbortSignal) { const data = await apiRequest<{ id: string; name: string; status: string; price: number; currency: string }[]>('/servicepackage/packages', { signal }); if (!Array.isArray(data) || data.some(item => !item || !item.id || !item.name || typeof item.status !== 'string' || typeof item.price !== 'number' || !Number.isFinite(item.price) || item.price < 0 || typeof item.currency !== 'string' || !/^[A-Z]{3}$/.test(item.currency))) throw new Error('Không tải được gói dịch vụ.'); return data.filter(item => item.status === 'ACTIVE') },
  async create(draft: BookingDraft) {
    if (draft.cabinOnly) throw new ApiError('Cần báo giá hợp lệ trước khi đặt phòng độc lập.', 422)
    if (draft.passengers.some(person => person.tourPackageId)) {
      // This read happens before any write. A failure here is safe to retry.
      const packages = await realBookingApi.packagesForCruise(draft.cruiseId).catch(() => { throw new ApiError('Chưa kiểm tra được gói dịch vụ. Đặt chỗ chưa được gửi; hãy tải lại gói và thử lại.', 422) })
      const errors = bookingPackageErrors(draft, packages)
      if (Object.keys(errors).length) throw new ApiError(Object.values(errors)[0], 422)
    }
    const data = decodeBookingDetail(await apiRequest<unknown>('/booking', { method: 'POST', body: serializeBooking(draft) }))
    if (data.cruiseId !== draft.cruiseId) throw new Error('Chuyến khởi hành trả về không khớp yêu cầu đặt chỗ; cần kiểm tra kết quả trước khi gửi lại.')
    return data
  },
  async packagesForCruise(cruiseId: string, signal?: AbortSignal) {
    if (!cruiseId) return []
    const links = await apiRequest<unknown>('/cruise/' + encodeURIComponent(cruiseId) + '/packages', { signal })
    if (!Array.isArray(links) || links.some(item => !item || item.cruiseId !== cruiseId || typeof item.tourPackageId !== 'string' || !item.tourPackageId || typeof item.active !== 'boolean')) throw new ApiError('Chưa xác định được gói dịch vụ áp dụng cho chuyến khởi hành.', 502)
    const ids = new Set(links.filter(item => item.active).map(item => item.tourPackageId))
    // Assignment + ACTIVE is a prerequisite, not proof that sale/booking is open.
    const catalog = await realBookingApi.packages(signal)
    return catalog.filter(item => ids.has(item.id))
  },
  confirm: async (id: string) => decodeBookingDetail(await apiRequest<unknown>(path(id) + '/confirm', { method: 'POST' })),
  acceptContract: async (id:string,documentReference:string) => {
    const saved=decodeBookingDetail(await apiRequest<unknown>(path(id)+'/contract/accept',{method:'POST',body:{documentReference:documentReference.trim()}}))
    if(saved.bookingId!==id||saved.contractStatus!=='Accepted')throw new ApiError('Chưa xác nhận được việc ghi nhận hợp đồng. Tải lại hồ sơ để đối chiếu.',502)
    return saved
  },
  cancel: async (id: string, reason: string) => decodeBookingDetail(await apiRequest<unknown>(path(id) + '/cancel', { method: 'POST', body: { reason: reason.trim() } })),
  changeCabin: async (bookingPassengerId: string, newCabinId: string, changeReason: string,assignWholeGroup?:boolean) => decodeBookingDetail(await apiRequest<unknown>('/booking/change-cabin', { method: 'POST', body: { bookingPassengerId, newCabinId, changeReason: changeReason.trim() || undefined,assignWholeGroup } })),
  cabinAllocationOptions: async (bookingId: string, signal?: AbortSignal): Promise<CabinAllocationOptions> => {
    const data = await apiRequest<CabinAllocationOptions>(path(bookingId) + '/cabin-allocation-options', { signal })
    if (!data || data.bookingId !== bookingId || !Array.isArray(data.groups)) {
      throw new ApiError('Chưa đọc được danh sách nhóm giữ chỗ cần phân cabin.', 502)
    }
    return data
  },
  allocateInitialCabin: async (bookingId: string, groupKey: string, cabinId: string, reason?: string): Promise<BookingDetail> => {
    const saved = decodeBookingDetail(
      await apiRequest<unknown>(`${path(bookingId)}/cabin-allocations/${encodeURIComponent(groupKey)}`, {
        method: 'PUT',
        body: { cabinId, reason: reason?.trim() || undefined },
      }),
    )
    if (saved.bookingId !== bookingId) {
      throw new ApiError('Phản hồi phân bổ cabin không khớp đặt chỗ yêu cầu.', 502)
    }
    return saved
  },
}
