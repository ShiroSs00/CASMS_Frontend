import { z } from 'zod';
import { ApiError } from '../../lib/api/api-client';
import {
  reversalKind,
  uuid,
  type ReversalKind,
  type Sale,
} from './pos-contracts';

const amount = z.number().finite().positive().lt(2 ** 39);
const instant = z.iso.datetime({ offset: true });

export const originalProductSaleSnapshot = z.object({
  saleId: uuid,
  saleKind: z.literal('PRODUCT'),
  terminalId: uuid,
  areaId: uuid,
  productId: uuid,
  menuItemSelectionId: uuid,
  bookingPassengerId: uuid,
  onboardAccountId: uuid,
  employeeId: uuid,
  chargeId: uuid,
  quantity: z.number().int().min(1).max(500),
  unitPrice: amount,
  amount,
  currency: z.enum(['USD', 'VND']),
  createdAt: instant,
  displayName: z.string().nullable().default(null),
  unitCode: z.string().nullable().default(null),
});

export type OriginalProductSaleSnapshot = z.infer<typeof originalProductSaleSnapshot>;

export const pendingReversalSchema = z.object({
  backend: z.string(),
  version: z.literal(1),
  state: z.literal('PENDING_VERIFICATION'),
  owner: uuid,
  signedInAt: z.number().optional(),
  terminalId: uuid,
  areaId: uuid,
  cruiseId: uuid,
  originalSale: originalProductSaleSnapshot,
  reversalKind,
  reason: z.string().trim().min(1).max(500),
  returnedQuantity: z.number().int().min(1).max(500).optional(),
}).superRefine((value, ctx) => {
  if (value.reversalKind === 'PHYSICAL_RETURN') {
    if (value.returnedQuantity === undefined || value.returnedQuantity > value.originalSale.quantity) {
      ctx.addIssue({ code: 'custom', message: 'Số lượng hàng trả thực tế không hợp lệ.' });
    }
  } else if (value.returnedQuantity !== undefined) {
    ctx.addIssue({ code: 'custom', message: 'Hoàn tiền không hoàn kho không kèm số lượng trả hàng.' });
  }
});

export type PendingReversalRecordData = z.infer<typeof pendingReversalSchema>;
export type PendingReversal = Omit<
  PendingReversalRecordData,
  'backend' | 'owner' | 'signedInAt' | 'terminalId' | 'areaId' | 'cruiseId'
>;

export function snapshotOriginalProductSale(sale: Sale): OriginalProductSaleSnapshot {
  if (sale.saleKind !== 'PRODUCT' || !sale.productId || !sale.menuItemSelectionId) {
    throw new ApiError('Chỉ giao dịch sản phẩm mới hỗ trợ thao tác hoàn trả.', 422, 'POS_REVERSE_PRODUCT_ONLY');
  }
  return originalProductSaleSnapshot.parse({
    saleId: sale.saleId,
    saleKind: 'PRODUCT',
    terminalId: sale.terminalId,
    areaId: sale.areaId,
    productId: sale.productId,
    menuItemSelectionId: sale.menuItemSelectionId,
    bookingPassengerId: sale.bookingPassengerId,
    onboardAccountId: sale.onboardAccountId,
    employeeId: sale.employeeId,
    chargeId: sale.chargeId,
    quantity: sale.quantity,
    unitPrice: sale.unitPrice,
    amount: sale.amount,
    currency: sale.currency,
    createdAt: sale.createdAt,
    displayName: sale.menuItemSnapshot?.displayName ?? null,
    unitCode: sale.menuItemSnapshot?.unitCode ?? null,
  });
}

/**
 * Verify that a returned Sale matches every immutable identity & monetary field
 * of the original PRODUCT sale. Preserves distinction between original sale employeeId
 * and the current employee performing an authorized reversal.
 */
export function verifyReversalSaleIdentity(
  original: Pick<
    OriginalProductSaleSnapshot,
    | 'saleId'
    | 'saleKind'
    | 'terminalId'
    | 'areaId'
    | 'productId'
    | 'menuItemSelectionId'
    | 'bookingPassengerId'
    | 'onboardAccountId'
    | 'employeeId'
    | 'chargeId'
    | 'quantity'
    | 'unitPrice'
    | 'amount'
    | 'currency'
  >,
  returned: Sale,
  requireReversedAt = true,
): Sale {
  if (
    returned.saleId.toLowerCase() !== original.saleId.toLowerCase()
    || returned.saleKind !== 'PRODUCT'
    || returned.terminalId.toLowerCase() !== original.terminalId.toLowerCase()
    || returned.areaId.toLowerCase() !== original.areaId.toLowerCase()
    || !returned.productId
    || returned.productId.toLowerCase() !== original.productId.toLowerCase()
    || !returned.menuItemSelectionId
    || returned.menuItemSelectionId.toLowerCase() !== original.menuItemSelectionId.toLowerCase()
    || returned.bookingPassengerId.toLowerCase() !== original.bookingPassengerId.toLowerCase()
    || returned.onboardAccountId.toLowerCase() !== original.onboardAccountId.toLowerCase()
    || returned.employeeId.toLowerCase() !== original.employeeId.toLowerCase()
    || returned.chargeId.toLowerCase() !== original.chargeId.toLowerCase()
    || returned.quantity !== original.quantity
    || returned.unitPrice !== original.unitPrice
    || returned.amount !== original.amount
    || returned.currency !== original.currency
  ) {
    throw new ApiError('Kết quả hoàn trả không khớp thông tin giao dịch gốc.', 502, 'POS_INVALID_RESPONSE');
  }
  if (requireReversedAt && !returned.reversedAt) {
    throw new ApiError('Máy chủ chưa xác nhận thời điểm đảo giao dịch.', 502, 'POS_INVALID_RESPONSE');
  }
  return returned;
}

export function reversalKindLabel(kind: ReversalKind) {
  return kind === 'PHYSICAL_RETURN'
    ? 'Trả hàng vật lý & hoàn kho'
    : 'Hoàn ghi nhận không trả kho';
}
