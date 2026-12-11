import { ApiError, apiRequest } from '@/shared/api';
import { decodeBookingContext, decodeBookingSummary, type BookingContext, type BookingSummary } from '@/domain/booking-context';
import { decodeCruisePackageBookingFields, type CabinSelectionMode, type CruisePackageCatalog, type CruisePackageBookingFields } from '@/domain/cruise-package';
import { financialAmount, financialFlag } from '../model/booking-financials';
import { normalizeVoucherCode } from './v3-addons-api';
export type BookingSaleScope = 'WHOLE_CRUISE' | 'CABIN_ONLY' | 'SELECTED_PACKAGES';
export type AvailableCabin = {
    cabinId: string;
    cabinNumber: string;
    deckId: string | null;
    deckNumber: number | null;
    deckName: string | null;
    cabinType: string;
    capacity: number;
    remainingCapacity: number;
    isAccessible: boolean | null;
    priceMultiplier?: number | null;
    estimatedPrice?: number | null;
    approvedRoomPriceVnd?: number | string | null;
};
export function approvedRoomPriceAmount(cabin: Pick<AvailableCabin, 'approvedRoomPriceVnd'> | null | undefined): number | null {
    const raw = cabin?.approvedRoomPriceVnd;
    if (raw == null) return null;
    if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? raw : null;
    if (typeof raw === 'string' && /^\d+(?:\.\d+)?$/.test(raw.trim())) {
        const parsed = Number(raw.trim());
        return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    }
    return null;
}
export function parseBookingSaleScope(value: unknown): BookingSaleScope | null {
    return value === 'WHOLE_CRUISE' || value === 'CABIN_ONLY' || value === 'SELECTED_PACKAGES' ? value : null;
}
export type BookingListItem = BookingSummary & {
    holdExpiresAt: string | null;
    contractStatus: string | null;
    outstandingBalance: number | null;
    collectibleOutstanding: number | null;
    fullyPaid: boolean | null;
    createdAt: string | null;
    agreedFareAmount: number | null;
    currency: string | null;
    departureDatetime: string | null;
    passengerCount: number | null;
};
type BookingProfile = BookingContext['passengers'][number] & CruisePackageBookingFields & {
    dateOfBirth: string | null;
    nationality: string | null;
    email: string | null;
    phoneNumber: string | null;
    cabinType?: string | null;
    requestedCabinCategory?: string | null;
    tourPackageType?: string | null;
    agreedPackagePrice?: number | null;
};
export type BookingDetail = Omit<BookingContext, 'passengers'> & {
    passengers: BookingProfile[];
    agreedFareAmount: number;
    currency: string;
    requiredDepositAmount: number;
    totalPaidAmount: number | null;
    outstandingBalance: number | null;
    fullyPaid: boolean | null;
    finalPaymentDueAt: string | null;
    grossCollectedAmount?: number | null;
    completedRefundAmount?: number | null;
    collectibleOutstanding?: number | null;
    holdExpiresAt?: string | null;
    bookedByUserId?: string | null;
    contractReference: string | null;
    contractDocumentReference?: string | null;
    contractStatus: string | null;
    paymentPlan: string | null;
    contractSigningInstructions: string | null;
    departureDatetime: string | null;
    returnDatetime: string | null;
    cancellationReason: string | null;
    installments: {
        sequenceNo: number;
        requiredAmount: number;
        paidAmount: number | null;
        outstandingAmount: number | null;
        paid: boolean | null;
        currency: string;
        dueAt: string | null;
        status: string;
        installmentType: string;
        description: string | null;
    }[];
};
export type BookingPersonDraft = {
    fullName: string;
    dateOfBirth: string;
    nationality: string;
    documentType: '' | 'NationalID' | 'Passport';
    documentNumber: string;
    email: string;
    phoneNumber: string;
    cabinId: string;
    tourPackageId: string;
    cabinSelectionMode?: CabinSelectionMode;
    cabinGroupKey?: string;
    farePackageOfferId?: string;
    farePackagePriceRevisionId?: string;
    servicePackageId?: string;
    servicePackageRevision?: number;
    packageVoucherCode?: string;
    optionalInsuranceSelectionId?: string;
};
export type BookingDraft = {
    cruiseId: string;
    currency: string;
    paymentPlan: 'FULL' | 'DEPOSIT' | 'STAGES';
    notes: string;
    bookForOthers?: boolean;
    passengers: BookingPersonDraft[];
};
export type BookingCruiseOption = {
    saleCurrency?: 'VND' | 'USD';
    sellable?: boolean;
    saleScope?: BookingSaleScope | null;
    pricingPolicyVersion?: string;
    cabinTypes?: { cabinType: string; approvedRoomPriceVnd?: number | null; baseFare?: number | null; sellable?: boolean }[];
    cruiseId: string;
    cruiseCode: string;
    cruiseName: string;
    status: string;
    shipId: string | null;
    shipName?: string | null;
    departurePortName?: string | null;
    returnPortName?: string | null;
    departureDatetime: string;
    returnDatetime?: string;
};
export type BookingSaleMode =
    | 'cabin-only'
    | 'legacy-cabin-only'
    | 'fare'
    | 'legacy'
    | 'unverified';
export const bookingSaleModeLabels: Record<BookingSaleMode, string> = {
    'cabin-only': 'Phòng độc lập — giá nguyên phòng',
    'legacy-cabin-only': 'Chỗ trong cabin — giá theo khách',
    fare: 'Gói du thuyền',
    legacy: 'Chỗ trong cabin — giá theo khách',
    unverified: 'Chưa thể xác minh phương thức bán',
};
export function isV3CabinOnlyCruise(
    cruise: Pick<BookingCruiseOption, 'saleScope' | 'saleCurrency' | 'pricingPolicyVersion' | 'cabinTypes'> | null | undefined,
    cabins?: readonly Pick<AvailableCabin, 'approvedRoomPriceVnd'>[] | null,
): boolean {
    if (!cruise || cruise.saleScope !== 'CABIN_ONLY' || cruise.saleCurrency !== 'VND' || Boolean(cruise.pricingPolicyVersion)) {
        return false;
    }
    if (cruise.cabinTypes?.length) {
        if (cruise.cabinTypes.some(type => type.baseFare != null || type.approvedRoomPriceVnd === undefined)) {
            return false;
        }
        return cruise.cabinTypes.some(type => approvedRoomPriceAmount(type) !== null);
    }
    if (cabins && cabins.length > 0) {
        return cabins.some(cabin => approvedRoomPriceAmount(cabin) !== null);
    }
    return false;
}
export function resolveBookingSaleMode(
    cruise: Pick<BookingCruiseOption, 'cruiseId' | 'saleScope' | 'saleCurrency' | 'pricingPolicyVersion' | 'cabinTypes'> | null | undefined,
    catalog?: CruisePackageCatalog | null,
    cabins?: readonly Pick<AvailableCabin, 'approvedRoomPriceVnd'>[] | null,
): BookingSaleMode {
    if (!cruise) return 'unverified';
    const { saleScope, saleCurrency, pricingPolicyVersion, cabinTypes } = cruise;
    const hasRoomEvidence = Boolean(
        cabinTypes?.some(type => approvedRoomPriceAmount(type) !== null)
        || cabins?.some(cabin => approvedRoomPriceAmount(cabin) !== null),
    );
    if (saleScope === 'CABIN_ONLY') {
        if (isV3CabinOnlyCruise(cruise, cabins)) {
            if (catalog && catalog.cruiseId !== cruise.cruiseId) return 'unverified';
            return 'cabin-only';
        }
        if (!saleCurrency || hasRoomEvidence || !pricingPolicyVersion) return 'unverified';
        if (catalog !== undefined) {
            if (!catalog || catalog.cruiseId !== cruise.cruiseId || catalog.fareManaged !== false || catalog.offers.length > 0) {
                return 'unverified';
            }
        }
        if (cabinTypes?.length && !cabinTypes.some(type => type.baseFare != null)) {
            return 'unverified';
        }
        return 'legacy-cabin-only';
    }
    if (saleScope != null && saleScope !== 'WHOLE_CRUISE' && saleScope !== 'SELECTED_PACKAGES') {
        return 'unverified';
    }
    if (hasRoomEvidence) return 'unverified';
    if (catalog !== undefined) {
        if (!catalog || catalog.cruiseId !== cruise.cruiseId) return 'unverified';
        if (catalog.fareManaged) return 'fare';
        if (saleScope === 'SELECTED_PACKAGES' || catalog.offers.length > 0) return 'unverified';
        return 'legacy';
    }
    if (saleScope === 'SELECTED_PACKAGES') return 'unverified';
    return 'legacy';
}
export function decodeBookingDetail(value: unknown): BookingDetail {
    const context = decodeBookingContext(value), row = value as Record<string, unknown>;
    if (['agreedFareAmount', 'requiredDepositAmount'].some(key => typeof row[key] !== 'number' || !Number.isFinite(row[key])) || typeof row.currency !== 'string' || !Array.isArray(row.installments))
        throw new Error('Thông tin giá và hợp đồng đặt chỗ không đầy đủ.');
    if (!/^[A-Z]{3}$/.test(row.currency) || (row.agreedFareAmount as number) < 0 || (row.requiredDepositAmount as number) < 0
        || (row.paymentPlan != null && !['FULL', 'DEPOSIT', 'STAGES'].includes(String(row.paymentPlan)))
        || (row.contractStatus != null && !['Draft', 'Accepted', 'Cancelled'].includes(String(row.contractStatus)))
        || ['contractReference', 'contractStatus', 'contractSigningInstructions', 'cancellationReason', 'bookedByUserId'].some(key => row[key] != null && typeof row[key] !== 'string')
        || ['departureDatetime', 'returnDatetime', 'finalPaymentDueAt', 'holdExpiresAt'].some(key => row[key] != null && (typeof row[key] !== 'string' || !Number.isFinite(Date.parse(row[key] as string))))
        || row.installments.some(item => !item || !Number.isSafeInteger(item.sequenceNo) || item.sequenceNo < 1 || typeof item.requiredAmount !== 'number' || !Number.isFinite(item.requiredAmount) || item.requiredAmount < 0 || typeof item.currency !== 'string' || !/^[A-Z]{3}$/.test(item.currency) || !['Scheduled', 'Cancelled'].includes(item.status) || !['Deposit', 'FinalFare'].includes(item.installmentType) || (item.description != null && typeof item.description !== 'string') || (item.dueAt != null && (typeof item.dueAt !== 'string' || !Number.isFinite(Date.parse(item.dueAt))))))
        throw new Error('Thông tin giá và hợp đồng đặt chỗ không hợp lệ.');
    const passengers = context.passengers.map((person, index) => {
        const source = (row.passengers as Record<string, unknown>[])[index];
        if (['dateOfBirth', 'nationality', 'email', 'phoneNumber', 'cabinType', 'requestedCabinCategory'].some(key => source[key] != null && typeof source[key] !== 'string')
            || (source.dateOfBirth != null && (!/^\d{4}-\d{2}-\d{2}$/.test(String(source.dateOfBirth)) || !Number.isFinite(Date.parse(String(source.dateOfBirth))) || new Date(String(source.dateOfBirth)).toISOString().slice(0, 10) !== source.dateOfBirth)))
            throw new Error('Thông tin hồ sơ hành khách không hợp lệ.');
        // Do not render or carry the Backend's protected document-number field.
        return {
            ...person,
            ...decodeCruisePackageBookingFields(source, person.bookingPassengerId, context.bookingId, context.bookingStatus),
            dateOfBirth: source.dateOfBirth ?? null,
            nationality: source.nationality ?? null,
            email: source.email ?? null,
            phoneNumber: source.phoneNumber ?? null,
            cabinType: typeof source.cabinType === 'string' && source.cabinType ? source.cabinType : null,
            requestedCabinCategory: typeof source.requestedCabinCategory === 'string' && source.requestedCabinCategory ? source.requestedCabinCategory : null,
            tourPackageType: typeof source.tourPackageType === 'string' && source.tourPackageType ? source.tourPackageType : null,
            agreedPackagePrice: typeof source.agreedPackagePrice === 'number' && Number.isFinite(source.agreedPackagePrice) && source.agreedPackagePrice >= 0 ? source.agreedPackagePrice : null,
        };
    });
    financialAmount(row.agreedFareAmount); financialAmount(row.requiredDepositAmount);
    const installments = row.installments.map(item => ({
        sequenceNo: item.sequenceNo, requiredAmount: financialAmount(item.requiredAmount), currency: item.currency,
        dueAt: item.dueAt ?? null, status: item.status, installmentType: item.installmentType, description: item.description ?? null,
        paidAmount: financialAmount(item.paidAmount), outstandingAmount: financialAmount(item.outstandingAmount), paid: financialFlag(item.paid),
    }));
    if (new Set(installments.map(item => item.sequenceNo)).size !== installments.length || installments.some(item => item.currency !== row.currency))
        throw new Error('Lịch thanh toán không khớp đặt chỗ.');
    // Allowlist the detail DTO: never carry setup tokens or unrelated server fields into booking state.
    return { ...context, passengers, installments,
        agreedFareAmount: row.agreedFareAmount, currency: row.currency, requiredDepositAmount: row.requiredDepositAmount,
        totalPaidAmount: financialAmount(row.totalPaidAmount), outstandingBalance: financialAmount(row.outstandingBalance), fullyPaid: financialFlag(row.fullyPaid),
        grossCollectedAmount: financialAmount(row.grossCollectedAmount),
        completedRefundAmount: financialAmount(row.completedRefundAmount),
        collectibleOutstanding: financialAmount(row.collectibleOutstanding),
        paymentPlan: row.paymentPlan ?? null, finalPaymentDueAt: row.finalPaymentDueAt ?? null,
        holdExpiresAt: (row.holdExpiresAt as string | null | undefined) ?? null,
        bookedByUserId: (row.bookedByUserId as string | null | undefined) ?? null,
        contractReference: row.contractReference ?? null,
        contractDocumentReference: typeof row.contractDocumentReference === 'string' ? row.contractDocumentReference : null,
        contractStatus: row.contractStatus ?? null,
        contractSigningInstructions: row.contractSigningInstructions ?? null, cancellationReason: row.cancellationReason ?? null,
        departureDatetime: row.departureDatetime ?? null, returnDatetime: row.returnDatetime ?? null,
    } as BookingDetail;
}
export function serializeV3PersonAddons(person: BookingPersonDraft) {
    const addons: {
        servicePackageId?: string;
        servicePackageRevision?: number;
        packageVoucherCode?: string;
        optionalInsuranceSelectionId?: string;
    } = {};
    if (person.servicePackageId) {
        addons.servicePackageId = person.servicePackageId;
        if (typeof person.servicePackageRevision === 'number' && Number.isSafeInteger(person.servicePackageRevision) && person.servicePackageRevision >= 1) {
            addons.servicePackageRevision = person.servicePackageRevision;
        }
        const voucher = normalizeVoucherCode(person.packageVoucherCode);
        if (voucher) addons.packageVoucherCode = voucher;
    }
    if (person.optionalInsuranceSelectionId) {
        addons.optionalInsuranceSelectionId = person.optionalInsuranceSelectionId;
    }
    return addons;
}
export function serializeCabinSelection(person: BookingPersonDraft, quote = false, options?: { cabinOnly?: boolean }) {
    if (options?.cabinOnly) {
        return {
            cabinId: person.cabinId,
            cabinSelectionMode: 'PHYSICAL_CABIN' as const,
            cabinGroupKey: person.cabinId ? `CABIN:${person.cabinId}` : undefined,
            ...serializeV3PersonAddons(person),
        };
    }
    const fare = Boolean(person.farePackageOfferId || person.farePackagePriceRevisionId || person.cabinSelectionMode === 'CATEGORY_HOLD');
    if (!fare)
        return { cabinId: person.cabinId, tourPackageId: person.tourPackageId || (quote ? null : undefined) };
    return { cabinId: person.cabinSelectionMode === 'CATEGORY_HOLD' ? null : person.cabinId, tourPackageId: person.tourPackageId || undefined,
        cabinSelectionMode: person.cabinSelectionMode, cabinGroupKey: person.cabinGroupKey?.trim() || undefined,
        farePackageOfferId: person.farePackageOfferId, farePackagePriceRevisionId: person.farePackagePriceRevisionId };
}
export function serializeBooking(draft: BookingDraft, options?: { cabinOnly?: boolean }) {
    const cabinOnly = Boolean(options?.cabinOnly);
    return {
        cruiseId: draft.cruiseId,
        currency: cabinOnly ? 'VND' : draft.currency,
        ...(cabinOnly ? { cabinOnly: true } : {}),
        paymentPlan: draft.paymentPlan,
        notes: draft.notes.trim() || undefined,
        ...(draft.bookForOthers ? { bookForOthers: true } : {}),
        passengers: draft.passengers.map(person => ({
            fullName: person.fullName.trim(),
            ...serializeCabinSelection(person, false, { cabinOnly }),
            dateOfBirth: person.dateOfBirth || undefined,
            nationality: person.nationality.trim() || undefined,
            documentType: person.documentType || undefined,
            documentNumber: person.documentNumber.trim() || undefined,
            email: person.email.trim() || undefined,
            phoneNumber: person.phoneNumber.replace(/[\s-]/g, '') || undefined,
        })),
    };
}
export function bookingCruisePackageSelectionErrors(draft: BookingDraft, catalog: CruisePackageCatalog | null | undefined): Record<string, string> {
    const errors: Record<string, string> = {};
    if (!catalog || catalog.cruiseId !== draft.cruiseId) {
        if (draft.cruiseId)
            errors['real-booking-cruise'] = 'Cần đối chiếu danh mục gói vé của đúng chuyến khởi hành.';
        return errors;
    }
    const groups = new Map<string, string>();
    const physicalCabinOwners = new Map<string, string>();
    draft.passengers.forEach((person, index) => {
        const fare = catalog.offers.find(o => o.selection.offerId === person.farePackageOfferId)?.selection;
        if (catalog.fareManaged && (!fare || fare.priceRevisionId !== person.farePackagePriceRevisionId))
            errors[`person-${index}-farePackageOfferId`] = 'Chọn gói vé và giá hiện hành của chuyến; không tự dùng giá mới khi lựa chọn cũ đã thay đổi.';
        if (!catalog.fareManaged && (person.farePackageOfferId || person.cabinSelectionMode === 'CATEGORY_HOLD'))
            errors[`person-${index}-farePackageOfferId`] = 'Lựa chọn gói vé không khớp phạm vi bán của chuyến khởi hành.';
        if (person.farePackageOfferId && fare) {
            const key = person.cabinGroupKey?.trim() || (person.cabinSelectionMode === 'CATEGORY_HOLD' ? 'BOOKING_GROUP' : 'CABIN:' + person.cabinId), resource = person.cabinSelectionMode + ':' + (person.cabinSelectionMode === 'CATEGORY_HOLD' ? fare.cabinType : person.cabinId);
            const previous = groups.get(key);
            if (previous && previous !== resource)
                errors[`person-${index}-cabinGroupKey`] = 'Một nhóm phải giữ nguyên trong một hạng/cabin; không tự chia nhóm.';
            groups.set(key, resource);
            if (person.cabinSelectionMode === 'PHYSICAL_CABIN' && person.cabinId) {
                if (!fare.physicalCabinIds.includes(person.cabinId)) {
                    errors[`person-${index}-cabinId`] = 'Phòng đã chọn không thuộc hạng cabin của gói du thuyền này.';
                } else {
                    const owner = physicalCabinOwners.get(person.cabinId);
                    if (owner && owner !== key) {
                        errors[`person-${index}-cabinId`] = 'Mỗi nhóm cần một phòng riêng; phòng này đã được chọn cho nhóm khác.';
                    } else {
                        physicalCabinOwners.set(person.cabinId, key);
                    }
                }
            }
        }
    });
    return errors;
}
export function bookingPackageErrors(draft: BookingDraft, packages: {
    id: string;
    currency: string;
}[] | null): Record<string, string> {
    const errors: Record<string, string> = {};
    draft.passengers.forEach((person, index) => {
        if (!person.tourPackageId)
            return;
        const pack = packages?.find(item => item.id === person.tourPackageId);
        if (!pack)
            errors[`person-${index}-tourPackageId`] = 'Gói đã chọn chưa tải được hoặc không còn hoạt động. Bỏ chọn hoặc tải lại gói.';
        else if (pack.currency !== draft.currency)
            errors[`person-${index}-tourPackageId`] = `Gói dùng ${pack.currency}, khác tiền tệ đặt chỗ ${draft.currency}. Chọn gói cùng tiền tệ hoặc bỏ chọn gói.`;
    });
    return errors;
}
export function bookingFieldErrors(draft: BookingDraft, cruise: BookingCruiseOption | undefined, cabins: AvailableCabin[] | null, now = Date.now(), step = 3, catalog?: CruisePackageCatalog | null): Record<string, string> {
    const errors: Record<string, string> = {};
    const used = new Map<string, number>(), cabinOwners = new Map<string, string>(), documents = new Set<string>();
    if (step !== 2) {
        if (!cruise || cruise.cruiseId !== draft.cruiseId || cruise.status !== 'PUBLISHED' || cruise.sellable !== true || !cruise.shipId || !Number.isFinite(Date.parse(cruise.departureDatetime)) || Date.parse(cruise.departureDatetime) <= now)
            errors['real-booking-cruise'] = 'Chọn chuyến khởi hành đang mở bán và còn chỗ theo dữ liệu máy chủ.';
        if (!cabins || !draft.passengers.length)
            errors['real-booking-cruise'] = 'Cần danh sách phòng trống và ít nhất một hành khách.';
        const saleMode = resolveBookingSaleMode(cruise, catalog, cabins);
        if (cruise && !errors['real-booking-cruise'] && saleMode === 'unverified')
            errors['real-booking-cruise'] = 'Chưa thể xác minh phương thức bán của chuyến khởi hành. Vui lòng tải lại dữ liệu trước khi tiếp tục.';
        const isV3CabinOnly = saleMode === 'cabin-only';
        const isAnyCabinOnly = saleMode === 'cabin-only' || saleMode === 'legacy-cabin-only';
        draft.passengers.forEach(person => { if (person.cabinId)
            used.set(person.cabinId, (used.get(person.cabinId) ?? 0) + 1); });
        draft.passengers.forEach((person, index) => {
            const fare = Boolean(person.farePackageOfferId || person.farePackagePriceRevisionId || person.cabinSelectionMode === 'CATEGORY_HOLD');
            if (isAnyCabinOnly) {
                if (person.cabinSelectionMode === 'CATEGORY_HOLD') {
                    errors[`person-${index}-cabinId`] = 'Chuyến bán phòng độc lập không hỗ trợ giữ chỗ theo hạng; vui lòng chọn phòng cụ thể.';
                    return;
                }
                if (person.farePackageOfferId || person.farePackagePriceRevisionId)
                    errors[`person-${index}-farePackageOfferId`] = 'Chuyến bán phòng độc lập không áp dụng gói du thuyền.';
                if (person.tourPackageId)
                    errors[`person-${index}-tourPackageId`] = 'Chuyến bán phòng độc lập không áp dụng gói dịch vụ bán kèm.';
            } else {
                if (fare && (!person.farePackageOfferId || !person.farePackagePriceRevisionId))
                    errors[`person-${index}-farePackageOfferId`] = 'Chọn đúng gói vé và phiên bản giá cho hành khách.';
                if (fare && !person.cabinSelectionMode)
                    errors[`person-${index}-cabinSelectionMode`] = 'Chọn cabin vật lý ngay hoặc giữ chỗ theo hạng.';
                if (fare && person.tourPackageId)
                    errors[`person-${index}-tourPackageId`] = 'Cần bỏ lựa chọn gói dịch vụ cũ trước khi dùng gói vé.';
                if (person.cabinSelectionMode === 'CATEGORY_HOLD') {
                    if (person.cabinId)
                        errors[`person-${index}-cabinId`] = 'Không đồng thời chọn cabin vật lý và giữ chỗ theo hạng.';
                    return;
                }
            }
            const cabin = cabins?.find(item => item.cabinId === person.cabinId);
            const groupKey = person.cabinGroupKey?.trim() || (person.cabinId ? 'CABIN:' + person.cabinId : 'BOOKING_GROUP');
            const existingOwner = cabin ? cabinOwners.get(cabin.cabinId) : undefined;
            const cabinCount = cabin ? (used.get(cabin.cabinId) ?? 0) : 0;
            if (!cabin)
                errors[`person-${index}-cabinId`] = 'Vui lòng chọn phòng còn trống.';
            else if (existingOwner && existingOwner !== groupKey)
                errors[`person-${index}-cabinId`] = `Phòng ${cabin.cabinNumber} đã được chọn cho nhóm khác; mỗi nhóm cần một phòng riêng.`;
            else if (isV3CabinOnly && cabin.remainingCapacity !== cabin.capacity)
                errors[`person-${index}-cabinId`] = `Phòng ${cabin.cabinNumber} không còn trống nguyên phòng.`;
            else if (isV3CabinOnly && approvedRoomPriceAmount(cabin) === null)
                errors[`person-${index}-cabinId`] = `Phòng ${cabin.cabinNumber} chưa có giá phòng được xác nhận.`;
            else if (isV3CabinOnly && cabinCount > 2)
                errors[`person-${index}-cabinId`] = `Phòng độc lập nhận tối đa 2 khách mỗi phòng (đang chọn ${cabinCount} khách cho phòng ${cabin.cabinNumber}).`;
            else if (cabinCount > cabin.remainingCapacity)
                errors[`person-${index}-cabinId`] = `Phòng ${cabin.cabinNumber} chỉ còn ${cabin.remainingCapacity} chỗ cho nhóm của bạn.`;
            else if (fare && cabin.remainingCapacity !== cabin.capacity)
                errors[`person-${index}-cabinId`] = 'Cabin đã có phân bổ khác; chọn cabin còn nguyên khả năng đáp ứng nhóm.';
            if (cabin && !existingOwner)
                cabinOwners.set(cabin.cabinId, groupKey);
        });
    }
    if (step !== 1) {
        if (!/^[A-Z]{3}$/.test(draft.currency))
            errors['real-booking-currency'] = 'Tiền tệ phải là mã 3 chữ cái in hoa.';
        if (!['FULL', 'DEPOSIT', 'STAGES'].includes(draft.paymentPlan))
            errors['real-booking-plan'] = 'Chọn hình thức thanh toán hợp lệ.';
        if (draft.notes.length > 500)
            errors['real-booking-notes'] = 'Ghi chú không được vượt quá 500 ký tự.';
        if (!draft.passengers[0]?.email.trim() && !draft.passengers[0]?.phoneNumber.trim())
            errors['person-0-email'] = 'Người đại diện cần email hoặc số điện thoại liên hệ.';
        const todayVn = new Intl.DateTimeFormat('sv-SE', {
            timeZone: 'Asia/Ho_Chi_Minh',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(new Date(now));
        draft.passengers.forEach((person, index) => {
            const trimmedName = person.fullName.trim();
            const who = trimmedName ? `Hành khách ${index + 1} (${trimmedName})` : `Hành khách ${index + 1}`;
            const field = (key: keyof BookingPersonDraft, message: string) => { errors[`person-${index}-${key}`] = `${who}: ${message}`; };
            if (trimmedName.length < 2 || trimmedName.length > 100)
                field('fullName', 'Họ tên cần từ 2 đến 100 ký tự.');
            else if (!/^[\p{L}\s.'-]+$/u.test(trimmedName) || !/\p{L}/u.test(trimmedName))
                field('fullName', 'Họ tên chỉ gồm chữ cái hợp lệ, không chứa chữ số hoặc ký tự đặc biệt.');
            if (person.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(person.email.trim()))
                field('email', 'Email chưa đúng định dạng.');
            if (person.phoneNumber.trim() && !/^(\+?[0-9]{8,15})$/.test(person.phoneNumber.replace(/[\s-]/g, '')))
                field('phoneNumber', 'Số điện thoại cần 8–15 chữ số, có thể bắt đầu bằng +.');
            if (person.dateOfBirth) {
                const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(person.dateOfBirth);
                let validDate = false;
                if (match) {
                    const y = Number(match[1]), m = Number(match[2]), d = Number(match[3]);
                    const probe = new Date(Date.UTC(y, m - 1, d));
                    validDate = probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d && y >= 1900 && person.dateOfBirth < todayVn;
                }
                if (!validDate)
                    field('dateOfBirth', 'Ngày sinh cần hợp lệ (từ năm 1900 đến trước hôm nay).');
            }
            const number = person.documentNumber.trim().toUpperCase();
            if (number && !person.documentType)
                field('documentType', 'Vui lòng chọn loại giấy tờ trước khi nhập số giấy tờ.');
            if (person.documentType && !number)
                field('documentNumber', 'Nhập số giấy tờ cho loại đã chọn.');
            else if (number && person.documentType === 'NationalID' && !/^\d{12}$/.test(number))
                field('documentNumber', 'Số CCCD cần gồm đúng 12 chữ số.');
            else if (number && person.documentType === 'Passport' && !/^[A-Z0-9]{6,12}$/.test(number))
                field('documentNumber', 'Số hộ chiếu cần gồm 6–12 ký tự chữ hoặc số (không dấu).');
            else if (number.length > 30)
                field('documentNumber', 'Số giấy tờ tối đa 30 ký tự.');
            if (number && documents.has(number))
                field('documentNumber', 'Số giấy tờ trùng với hành khách khác.');
            if (number)
                documents.add(number);
            if (person.nationality.trim() && (person.nationality.trim().length < 2 || person.nationality.trim().length > 10))
                field('nationality', 'Mã quốc tịch cần từ 2 đến 10 ký tự (VD: VN).');
        });
    }
    return errors;
}
export function validateBooking(draft: BookingDraft, cruise: BookingCruiseOption | undefined, cabins: AvailableCabin[] | null, now = Date.now()): string[] {
    return Object.values(bookingFieldErrors(draft, cruise, cabins, now));
}
export const realBookingApi = {
    async listMine(page = 0, signal?: AbortSignal, filters?: { status?: string; sort?: string }): Promise<{ content: BookingListItem[]; totalPages: number; totalElements: number }> {
        const data = await apiRequest<{ content: unknown[]; totalPages: number; totalElements: number }>('/booking', {
            query: {
                page,
                size: 12,
                sort: filters?.sort || 'createdAt,desc',
                ...(filters?.status ? { status: filters.status } : {}),
            },
            signal,
        });
        if (!data || !Array.isArray(data.content) || !Number.isSafeInteger(data.totalPages)) {
            throw new Error('Không tải được danh sách đặt chỗ của bạn.');
        }
        const content = data.content.map(item => {
            const summary = decodeBookingSummary(item);
            const row = item as Record<string, unknown>;
            return {
                ...summary,
                holdExpiresAt: typeof row.holdExpiresAt === 'string' && Number.isFinite(Date.parse(row.holdExpiresAt)) ? row.holdExpiresAt : null,
                contractStatus: typeof row.contractStatus === 'string' ? row.contractStatus : null,
                outstandingBalance: financialAmount(row.outstandingBalance),
                collectibleOutstanding: financialAmount(row.collectibleOutstanding),
                fullyPaid: financialFlag(row.fullyPaid),
                createdAt: typeof row.createdAt === 'string' ? row.createdAt : null,
                agreedFareAmount: typeof row.agreedFareAmount === 'number' && Number.isFinite(row.agreedFareAmount) ? row.agreedFareAmount : null,
                currency: typeof row.currency === 'string' ? row.currency : null,
                departureDatetime: typeof row.departureDatetime === 'string' ? row.departureDatetime : null,
                passengerCount: typeof row.passengerCount === 'number' && Number.isSafeInteger(row.passengerCount) ? row.passengerCount : null,
            } as BookingListItem;
        });
        return { content, totalPages: data.totalPages, totalElements: Number(data.totalElements ?? content.length) };
    },
    async getMine(bookingId: string, signal?: AbortSignal): Promise<BookingDetail> {
        const data = decodeBookingDetail(await apiRequest<unknown>(`/booking/${encodeURIComponent(bookingId)}`, { signal }));
        if (data.bookingId !== bookingId) {
            throw new Error('Chi tiết đặt chỗ trả về không khớp mã yêu cầu.');
        }
        return data;
    },
    async acceptContract(bookingId: string, documentReference?: string): Promise<BookingDetail> {
        const data = decodeBookingDetail(
            await apiRequest<unknown>(`/booking/${encodeURIComponent(bookingId)}/contract/accept`, {
                method: 'POST',
                body: { documentReference: documentReference?.trim() || undefined },
            }),
        );
        if (data.bookingId !== bookingId || data.contractStatus !== 'Accepted') {
            throw new ApiError('Chưa xác nhận được việc chấp nhận hợp đồng. Vui lòng tải lại hồ sơ để đối chiếu.', 502);
        }
        return data;
    },
    async lookup(reference: string, email: string, phoneNumber: string, signal?: AbortSignal) { const data = decodeBookingDetail(await apiRequest<unknown>('/booking/lookup', { query: { reference: reference.trim(), email: email.trim() || undefined, phoneNumber: phoneNumber.trim() || undefined }, signal })); if (data.bookingReference !== reference.trim())
        throw new Error('Mã đặt chỗ trả về không khớp yêu cầu.'); return data; },
    async cabins(cruiseId: string, signal?: AbortSignal, filters?: {
        cabinType?: string;
        deckId?: string;
        minCapacity?: number;
        bookingPassengerId?: string;
    }): Promise<AvailableCabin[]> {
        const data = await apiRequest<AvailableCabin[]>('/booking/available-cabins', { query: { cruiseId, ...filters }, signal });
        if (!Array.isArray(data) || data.some(item => !item || typeof item.cabinId !== 'string' || !item.cabinId || typeof item.cabinNumber !== 'string' || !item.cabinNumber || !Number.isSafeInteger(item.remainingCapacity) || item.remainingCapacity < 0 || !Number.isSafeInteger(item.capacity) || item.capacity < 1 || item.remainingCapacity > item.capacity))
            throw new Error('Thông tin phòng trống chưa đầy đủ.');
        if (data.some(item => ['estimatedPrice', 'priceMultiplier'].some(key => { const value = item[key as 'estimatedPrice' | 'priceMultiplier']; return value != null && (typeof value !== 'number' || !Number.isFinite(value) || value < 0); }) || (item.approvedRoomPriceVnd != null && approvedRoomPriceAmount(item) === null) || (item.deckNumber != null && !Number.isSafeInteger(item.deckNumber)) || (item.isAccessible != null && typeof item.isAccessible !== 'boolean') || ['deckId', 'deckName', 'cabinType'].some(key => { const value = item[key as 'deckId' | 'deckName' | 'cabinType']; return value != null && typeof value !== 'string'; })))
            throw new Error('Thông tin boong hoặc giá tham chiếu phòng không hợp lệ.');
        return data;
    },
    async cruises(signal?: AbortSignal) {
        const items: BookingCruiseOption[] = [];
        for (let page = 0, pages = 1; page < pages; page++) {
            const data = await apiRequest<{
                content: BookingCruiseOption[];
                totalPages: number;
            }>('/cruise', { query: { page, size: 100, status: 'PUBLISHED', saleState: 'OPEN_FOR_SALE' }, signal });
            if (!Array.isArray(data?.content) || !Number.isSafeInteger(data.totalPages) || data.totalPages < 0 || data.content.some(item => !item || !item.cruiseId || !item.cruiseName || item.status !== 'PUBLISHED' || !Number.isFinite(Date.parse(item.departureDatetime))))
                throw new Error('Không tải được chuyến đã công bố.');
            items.push(...data.content);
            pages = data.totalPages;
        }
        const settled = await Promise.allSettled(items.map(async (item) => {
            const state = await apiRequest<{
                cruiseId: string;
                sellable: boolean;
                transactionReady?: boolean;
                saleScope?: string | null;
                currency?: string;
            }>(`/cruise/${encodeURIComponent(item.cruiseId)}/sellability`, { signal });
            if (state.cruiseId !== item.cruiseId || typeof state.sellable !== 'boolean')
                throw new ApiError('', 502);
            return {
                ...item,
                sellable: state.sellable && state.transactionReady !== false,
                saleScope: parseBookingSaleScope(state.saleScope),
                saleCurrency: state.currency === 'VND' || state.currency === 'USD' ? state.currency : item.saleCurrency,
            };
        }));
        return settled.flatMap(r => r.status === 'fulfilled' && r.value.sellable ? [r.value] : []);
    },
    async packages(signal?: AbortSignal) { const data = await apiRequest<{
        id: string;
        name: string;
        status: string;
        price: number;
        currency: string;
    }[]>('/servicepackage/packages', { signal }); if (!Array.isArray(data) || data.some(item => !item || !item.id || !item.name || typeof item.status !== 'string' || typeof item.price !== 'number' || !Number.isFinite(item.price) || item.price < 0 || typeof item.currency !== 'string' || !/^[A-Z]{3}$/.test(item.currency)))
        throw new Error('Không tải được gói dịch vụ.'); return data.filter(item => item.status === 'ACTIVE'); },
    async packagesForCruise(cruiseId: string, signal?: AbortSignal) {
        if (!cruiseId)
            return [];
        const links = await apiRequest<unknown>('/cruise/' + encodeURIComponent(cruiseId) + '/packages', { signal });
        if (!Array.isArray(links) || links.some(item => !item || item.cruiseId !== cruiseId || typeof item.tourPackageId !== 'string' || !item.tourPackageId || typeof item.active !== 'boolean'))
            throw new ApiError('Chưa xác định được gói dịch vụ áp dụng cho chuyến khởi hành.', 502);
        const ids = new Set(links.filter(item => item.active).map(item => item.tourPackageId));
        // Assignment + ACTIVE is a prerequisite, not proof that sale/booking is open.
        const catalog = await realBookingApi.packages(signal);
        return catalog.filter(item => ids.has(item.id));
    }
};
