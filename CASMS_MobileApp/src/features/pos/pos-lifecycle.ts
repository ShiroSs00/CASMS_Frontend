import {
  productReviewPrice,
  salePrice,
  type ActivityAction,
  type AttendanceAction,
  type AvailableMenuItem,
  type PosActivity,
  type PosParticipation,
  type PosRegistration,
  type PosRequest,
  type PosStatement,
  type ProductReviewPrice,
  type ProductSaleInput,
  type RequestAction,
  type Sale,
  type SaleInput,
  type SalePrice,
} from './pos-contracts';
import { ApiError } from '../../lib/api/api-client';

export function fulfillmentInput(row: PosRequest, value: string) {
  if (!row.fareBenefitSnapshotId) return undefined;
  const quantity = Number(value.trim());
  if (!/^\d+$/.test(value.trim()) || !Number.isSafeInteger(quantity) || quantity !== row.quantity || !row.fulfillmentUnitCode?.trim()) {
    throw new ApiError('Cần xác nhận đủ số lượng và đơn vị phục vụ.', 422, 'POS_FULFILLMENT_REQUIRED');
  }
  return { fulfilledQuantity: quantity, unitCode: row.fulfillmentUnitCode };
}

export function activityActions(activity: PosActivity['activity'], now: number): ActivityAction[] {
  if (['COMPLETED', 'CANCELLED'].includes(activity.status)) return [];
  if (activity.status === 'PLANNED') return ['open', 'cancel'];
  if (['OPEN', 'FULL'].includes(activity.status)) return Date.parse(activity.startTime) <= now ? ['start', 'cancel'] : ['cancel'];
  return activity.status === 'IN_PROGRESS' ? ['complete', 'cancel'] : [];
}

export function requestActions(row: PosRequest, owner: string, permissions: readonly string[]): RequestAction[] {
  if (row.status === 'REQUESTED' && !row.assignedUserId) return permissions.includes('SERVICE_REQUEST_ASSIGN') ? ['assign'] : [];
  if (row.assignedUserId !== owner || !permissions.includes('SERVICE_REQUEST_EXECUTE')) return [];
  if (row.status === 'REQUESTED') return ['accept','reject','cancel'];
  if (row.status === 'ACCEPTED') return ['start','cancel'];
  return row.status === 'IN_PROGRESS' ? ['complete'] : [];
}
export function verifyRequestOutcome(before: PosRequest, after: PosRequest, action: RequestAction, owner: string) {
  const status = { assign: 'REQUESTED', accept: 'ACCEPTED', reject: 'REJECTED', start: 'IN_PROGRESS', complete: 'COMPLETED', cancel: 'CANCELLED' }[action];
  if (after.id !== before.id || after.serviceId !== before.serviceId || after.bookingPassengerId !== before.bookingPassengerId
    || after.scheduleId !== before.scheduleId || after.quantity !== before.quantity || after.status !== status
    || after.fareBenefitSnapshotId !== before.fareBenefitSnapshotId || after.fulfillmentUnitCode !== before.fulfillmentUnitCode
    || (action === 'assign' && after.assignedUserId !== owner)
    || (action === 'complete' && after.fulfilledQuantity !== before.quantity)) invalidOutcome();
  return after;
}
export function attendanceActions(row: PosParticipation, activity: PosActivity['activity'], now: number): AttendanceAction[] {
  if (activity.status === 'CANCELLED') return [];
  if (row.status === 'CHECKED_IN') return ['checkout'];
  if (row.status === 'IN_PROGRESS') return ['complete'];
  if (row.status !== 'REGISTERED') return [];
  return [...(activity.status === 'IN_PROGRESS' ? ['check-in' as const] : []), ...(Date.parse(activity.endTime) <= now ? ['no-show' as const] : [])];
}
export function verifyRegistrationOutcome(before: PosRegistration, after: PosRegistration, action: 'confirm' | 'cancel' | 'update', quantity = before.quantity) {
  if (after.id !== before.id || after.bookingPassengerId !== before.bookingPassengerId || after.activityId !== before.activityId
    || after.excursionId !== before.excursionId || after.quantity !== quantity
    || after.status !== (action === 'confirm' ? 'CONFIRMED' : action === 'cancel' ? 'CANCELLED' : 'PENDING')) invalidOutcome();
  return after;
}
export function verifyAttendanceOutcome(before: PosParticipation, after: PosParticipation, action: AttendanceAction) {
  const status = { 'check-in': 'CHECKED_IN', checkout: 'IN_PROGRESS', complete: 'COMPLETED', 'no-show': 'NO_SHOW' }[action];
  if (after.id !== before.id || after.registrationId !== before.registrationId || after.status !== status) invalidOutcome();
  return after;
}
export function verifySalePreflight(service: { unitPrice: number | null; currency: string | null }, budget: PosStatement['budget'], reviewed: SalePrice | undefined, replay = false) {
  const expected = salePrice.safeParse(reviewed);
  if (!expected.success) throw new ApiError('Hồ sơ chưa có đơn giá và loại tiền đã xác nhận. Cần quản lý đối soát.', 409, 'POS_PRICE_CONFIRMATION_REQUIRED');
  const current = salePrice.safeParse({ amount: service.unitPrice, currency: service.currency });
  if (!current.success || current.data.currency !== budget.currency) {
    throw new ApiError('Đơn giá và hạn mức chưa cùng loại tiền được hỗ trợ. Chưa gửi giao dịch.', 409, 'POS_CURRENCY_MISMATCH');
  }
  if (current.data.currency !== expected.data.currency || current.data.amount !== expected.data.amount) {
    throw new ApiError('Đơn giá hoặc loại tiền đã thay đổi. Cần đối soát trước khi gửi.', 409, 'POS_PRICE_CHANGED');
  }
  // A previous attempt may already have consumed the allowance. Its exact-key
  // reconciliation must not be mistaken for a second purchase/funds check.
  if (!replay && (expected.data.amount > budget.accountRemaining || expected.data.amount > budget.remainingAmount)) {
    throw new ApiError('Cần kiểm tra lại hạn mức.', 409, 'POS_ALLOWANCE_RECHECK');
  }
  return expected.data;
}

export function parseProductQuantity(raw: string, remainingStock: number | null): { quantity?: number; error?: string } {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return { error: 'Số lượng phải là số nguyên dương từ 1 đến 500.' };
  const quantity = Number(trimmed);
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 500) {
    return { error: 'Số lượng phải từ 1 đến 500.' };
  }
  if (remainingStock !== null && quantity > remainingStock) {
    return { error: remainingStock <= 0 ? 'Sản phẩm đã hết hàng.' : `Chỉ còn tối đa ${remainingStock} sản phẩm khả dụng.` };
  }
  return { quantity };
}

export function verifyProductSalePreflight(
  item: AvailableMenuItem | undefined,
  scope: { terminalId: string; areaId: string },
  expected: {
    selectionId: string;
    productId: string;
    quantity: number;
    reviewed: ProductReviewPrice;
  },
  budget?: PosStatement['budget'],
  replay = false,
) {
  const parsedReview = productReviewPrice.safeParse(expected.reviewed);
  if (!parsedReview.success) {
    throw new ApiError('Hồ sơ chưa có đơn giá và phiên bản duyệt hợp lệ.', 409, 'POS_PRICE_CONFIRMATION_REQUIRED');
  }
  if (!item) {
    throw new ApiError('Món hàng không còn trong thực đơn được duyệt của điểm phục vụ này.', 409, 'POS_MENU_ITEM_DISABLED');
  }
  if (
    item.selectionId.toLowerCase() !== expected.selectionId.toLowerCase()
    || item.productId.toLowerCase() !== expected.productId.toLowerCase()
    || item.terminalId.toLowerCase() !== scope.terminalId.toLowerCase()
    || item.areaId.toLowerCase() !== scope.areaId.toLowerCase()
  ) {
    throw new ApiError('Món hàng không khớp thiết bị hoặc khu vực hiện tại.', 409, 'POS_MENU_TERMINAL_MISMATCH');
  }
  if (item.stockLimit !== null) {
    if (item.remainingStock === null || item.remainingStock !== Math.max(0, item.stockLimit - item.soldQuantity)) {
      throw new ApiError('Dữ liệu tồn kho của sản phẩm không nhất quán. Vui lòng tải lại thực đơn.', 502, 'POS_INVALID_RESPONSE');
    }
  } else if (item.remainingStock !== null) {
    throw new ApiError('Dữ liệu tồn kho của sản phẩm không nhất quán. Vui lòng tải lại thực đơn.', 502, 'POS_INVALID_RESPONSE');
  }
  if (!item.available || (item.remainingStock !== null && item.remainingStock <= 0)) {
    throw new ApiError('Sản phẩm hiện đã hết hàng hoặc tạm ngừng phục vụ.', 409, 'POS_STOCK_EXHAUSTED');
  }
  if (!Number.isInteger(expected.quantity) || expected.quantity < 1 || expected.quantity > 500) {
    throw new ApiError('Số lượng sản phẩm phải từ 1 đến 500.', 422, 'POS_QUANTITY_INVALID');
  }
  if (item.remainingStock !== null && expected.quantity > item.remainingStock) {
    throw new ApiError(`Số lượng vượt quá tồn kho còn lại (${item.remainingStock}).`, 409, 'POS_STOCK_EXHAUSTED');
  }
  const currentPrice = salePrice.safeParse({ amount: item.approvedUnitPrice, currency: item.currency });
  if (!currentPrice.success) {
    throw new ApiError('Đơn giá sản phẩm chưa được hỗ trợ.', 409, 'POS_PRICE_CONFIRMATION_INVALID');
  }
  if (
    currentPrice.data.amount !== parsedReview.data.amount
    || currentPrice.data.currency !== parsedReview.data.currency
    || item.approvalRevision !== parsedReview.data.approvalRevision
  ) {
    throw new ApiError('Đơn giá hoặc phiên bản duyệt thực đơn đã thay đổi. Vui lòng xem lại trước khi xác nhận.', 409, 'POS_PRICE_CHANGED');
  }
  if (budget) {
    if (currentPrice.data.currency !== budget.currency) {
      throw new ApiError('Đơn giá và hạn mức dùng khác loại tiền. Không tự quy đổi tiền tệ.', 409, 'POS_CURRENCY_MISMATCH');
    }
    const baseSubtotal = parsedReview.data.amount * expected.quantity;
    if (!replay && (baseSubtotal > budget.accountRemaining || baseSubtotal > budget.remainingAmount)) {
      throw new ApiError('Cần kiểm tra lại hạn mức.', 409, 'POS_ALLOWANCE_RECHECK');
    }
  }
  return parsedReview.data;
}

export function verifySaleIntent(
  result: Sale,
  input: SaleInput | ProductSaleInput,
  scope?: { terminalId: string; areaId: string; owner: string },
  reviewed?: SalePrice | ProductReviewPrice,
  productMeta?: { productId?: string; approvalRevision?: number },
) {
  const expectedKind = input.saleKind === 'PRODUCT' ? 'PRODUCT' : 'SERVICE';
  if (
    result.saleKind !== expectedKind
    || result.bookingPassengerId.toLowerCase() !== input.bookingPassengerId.toLowerCase()
    || result.onboardAccountId.toLowerCase() !== input.onboardAccountId.toLowerCase()
    || result.quantity !== input.quantity
    || (reviewed && (result.currency !== reviewed.currency || result.unitPrice !== reviewed.amount))
    || (scope && (
      result.terminalId.toLowerCase() !== scope.terminalId.toLowerCase()
      || result.areaId.toLowerCase() !== scope.areaId.toLowerCase()
      || result.employeeId.toLowerCase() !== scope.owner.toLowerCase()
    ))
  ) {
    invalidOutcome();
  }

  if (expectedKind === 'SERVICE') {
    const svcInput = input as SaleInput;
    if (!result.serviceId || result.serviceId.toLowerCase() !== svcInput.serviceId.toLowerCase() || result.quantity !== 1) {
      invalidOutcome();
    }
    return result;
  }

  const prodInput = input as ProductSaleInput;
  if (
    !result.menuItemSelectionId
    || result.menuItemSelectionId.toLowerCase() !== prodInput.menuItemSelectionId.toLowerCase()
    || !result.productId
    || (productMeta?.productId && result.productId.toLowerCase() !== productMeta.productId.toLowerCase())
  ) {
    invalidOutcome();
  }
  const snap = result.menuItemSnapshot;
  if (snap) {
    const expectedRev = productMeta?.approvalRevision ?? (reviewed && 'approvalRevision' in reviewed ? reviewed.approvalRevision : undefined);
    if (expectedRev !== undefined && snap.approvalRevision !== null && snap.approvalRevision !== expectedRev) {
      invalidOutcome();
    }
    if (snap.payableTotalVnd !== null && snap.payableTotalVnd !== result.amount) {
      invalidOutcome();
    }
  }
  return result;
}
function invalidOutcome(): never { throw new ApiError('Kết quả POS không khớp thao tác.', 502, 'POS_INVALID_RESPONSE'); }
