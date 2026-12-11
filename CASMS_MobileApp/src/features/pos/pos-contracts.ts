import { z } from 'zod';
import { ApiError } from '../../lib/api/api-client';

export const uuid = z.guid();
const text = z.string();
const permissions = z.array(text);
const instant = z.iso.datetime({ offset: true });
// Binary64 must retain the Backend NUMERIC(19,4) unit. Signed ledger rows remain signed.
const amount = z.number().finite().gt(-(2 ** 39)).lt(2 ** 39);
// Jackson omits null fields on this backend.
const optionalId = uuid.nullable().default(null);
const optionalText = text.nullable().default(null);
const optionalInstant = instant.nullable().default(null);
export const terminal = z.object({
  terminalId: uuid, shipId: uuid, areaId: uuid, code: text, name: text,
  enabled: z.boolean(), permissions,
});
export const service = z.object({
  serviceId: uuid, code: text, name: text, unitPrice: amount.nonnegative().nullable().default(null),
  currency: text.regex(/^[A-Z]{3}$/).nullable().default(null), permissions,
});
export const posSession = z.object({
  sessionToken: text.min(1).max(128), expiresAt: instant, terminal,
  cruiseId: uuid, staffAssignmentId: optionalId,
});
export const context = z.object({
  terminal, cruiseId: uuid, staffAssignmentId: optionalId, services: z.array(service),
});
export const request = z.object({
  id: uuid, serviceId: uuid, quantity: z.number().int().positive().max(2147483647), status: z.enum(['REQUESTED','ACCEPTED','IN_PROGRESS','COMPLETED','REJECTED','CANCELLED']),
  assignedUserId: optionalId, requestTime: instant, note: optionalText,
  bookingPassengerId: optionalId, scheduleId: optionalId,
  passengerId: optionalId, bookingId: optionalId, completedAt: optionalInstant,
  usageMode: z.enum(['LEGACY','PRE_CRUISE','ONBOARD']).nullable().default(null),
  unitPriceSnapshot: amount.nullable().default(null), currencySnapshot: optionalText,
  fareBenefitSnapshotId: optionalId, fulfillmentUnitCode: optionalText,
  fulfilledQuantity: z.number().int().nonnegative().nullable().default(null),
});
export const activity = z.object({
  id: uuid, name: text, code: text, startTime: instant, endTime: instant,
  location: optionalText, status: z.enum(['PLANNED','OPEN','FULL','IN_PROGRESS','COMPLETED','CANCELLED']),
  cruiseId: optionalId, capacity: z.number().int().nonnegative().nullable().default(null), meetingPoint: optionalText,
});
export const activityEntry = z.object({ activity, permissions });
export const registration = z.object({
  id: uuid, bookingPassengerId: uuid, quantity: z.number().int().positive().max(2147483647),
  status: z.enum(['PENDING','CONFIRMED','CANCELLED','COMPLETED']), activityId: uuid, excursionId: optionalId,
  registeredAt: optionalInstant, notes: optionalText,
});
export const participation = z.object({
  id: uuid, registrationId: uuid, status: z.enum(['REGISTERED','CHECKED_IN','IN_PROGRESS','COMPLETED','NO_SHOW','CANCELLED']),
  checkInTime: optionalInstant, checkOutTime: optionalInstant,
});
export const saleKind = z.enum(['SERVICE', 'PRODUCT']);
export const reversalKind = z.enum(['REFUND_ONLY', 'PHYSICAL_RETURN']);
export const availableMenuItem = z.object({
  selectionId: uuid,
  menuId: uuid,
  menuCode: text,
  menuVersion: z.number().int().nonnegative(),
  menuItemId: uuid,
  productId: uuid,
  productCode: optionalText,
  itemCode: optionalText,
  displayName: text.min(1),
  portionDescription: optionalText,
  unitCode: optionalText,
  supplierId: optionalId,
  supplierName: optionalText,
  serviceId: optionalId,
  areaId: uuid,
  terminalId: uuid,
  approvedUnitPrice: amount.positive(),
  currency: text.regex(/^[A-Z]{3}$/),
  taxCode: optionalText,
  taxIncluded: z.boolean().default(false),
  stockLimit: z.number().int().nonnegative().nullable().default(null),
  soldQuantity: z.number().int().nonnegative(),
  remainingStock: z.number().int().nonnegative().nullable().default(null),
  available: z.boolean(),
  approvalRevision: z.number().int().nonnegative(),
}).superRefine((value, ctx) => {
  if (value.stockLimit !== null) {
    if (value.remainingStock === null) {
      ctx.addIssue({ code: 'custom', message: 'Thiếu tồn kho còn lại cho giới hạn tồn hữu hạn.' });
      return;
    }
    const expectedRemaining = Math.max(0, value.stockLimit - value.soldQuantity);
    if (value.remainingStock !== expectedRemaining) {
      ctx.addIssue({ code: 'custom', message: 'Tồn kho còn lại không khớp với giới hạn và số lượng đã bán.' });
      return;
    }
    if (expectedRemaining === 0 && value.available) {
      ctx.addIssue({ code: 'custom', message: 'Sản phẩm đã hết tồn kho nhưng vẫn đánh dấu khả dụng.' });
    }
  } else if (value.remainingStock !== null) {
    ctx.addIssue({ code: 'custom', message: 'Sản phẩm không giới hạn tồn không được có tồn kho hữu hạn.' });
  }
});
/**
 * Allow-listed public receipt snapshot fields only.
 * Confidential supplier cost/margin fields (e.g. unitCostVnd, costComponent) are stripped on decode.
 */
export const publicMenuItemSnapshot = z.object({
  selectionId: optionalId,
  menuId: optionalId,
  menuCode: optionalText,
  menuVersion: z.number().int().nonnegative().nullable().default(null),
  menuItemId: optionalId,
  productId: optionalId,
  productCode: optionalText,
  itemCode: optionalText,
  displayName: optionalText,
  portionDescription: optionalText,
  unitCode: optionalText,
  saleUnitPriceVnd: amount.nonnegative().nullable().default(null),
  quantity: z.number().int().positive().max(500).nullable().default(null),
  baseAmountVnd: amount.nonnegative().nullable().default(null),
  taxCode: optionalText,
  taxRate: z.number().finite().nonnegative().nullable().default(null),
  taxIncluded: z.boolean().nullable().default(null),
  taxBasis: optionalText,
  taxAmountVnd: amount.nonnegative().nullable().default(null),
  payableTotalVnd: amount.nonnegative().nullable().default(null),
  currency: optionalText,
  approvalRevision: z.number().int().nonnegative().nullable().default(null),
  areaId: optionalId,
  terminalId: optionalId,
});
export const idempotencyKeySchema = text.min(1).max(100).refine(value => value.trim() === value);
export const serviceSaleInput = z.object({
  saleKind: z.literal('SERVICE').optional(),
  serviceId: uuid,
  bookingPassengerId: uuid,
  onboardAccountId: uuid,
  scheduleId: uuid.optional(),
  quantity: z.literal(1),
  idempotencyKey: idempotencyKeySchema,
});
export const productSaleInput = z.object({
  saleKind: z.literal('PRODUCT'),
  menuItemSelectionId: uuid,
  bookingPassengerId: uuid,
  onboardAccountId: uuid,
  quantity: z.number().int().min(1).max(500),
  idempotencyKey: idempotencyKeySchema,
});
export const saleInput = serviceSaleInput;
// Local confirmation snapshots, never unapproved Backend fields.
export const salePrice = z.object({
  amount: amount.positive().refine(value => Number(value.toFixed(4)) === value),
  currency: z.enum(['USD', 'VND']),
});
export const productReviewPrice = salePrice.extend({
  approvalRevision: z.number().int().nonnegative(),
});
export const reverseSaleInput = z.object({
  reversalKind,
  reason: text.trim().min(1).max(500),
  returnedQuantity: z.number().int().min(1).max(500).optional(),
}).superRefine((value, ctx) => {
  if (value.reversalKind === 'PHYSICAL_RETURN' && value.returnedQuantity === undefined) {
    ctx.addIssue({ code: 'custom', message: 'Cần nhập số lượng hàng trả thực tế.' });
  }
  if (value.reversalKind === 'REFUND_ONLY' && value.returnedQuantity !== undefined) {
    ctx.addIssue({ code: 'custom', message: 'Hoàn tiền không hoàn kho không kèm số lượng trả hàng.' });
  }
});
export const sale = z.object({
  saleId: uuid,
  terminalId: uuid,
  areaId: uuid,
  serviceId: optionalId,
  serviceRequestId: optionalId,
  onboardAccountId: uuid,
  bookingPassengerId: uuid,
  employeeId: uuid,
  chargeId: uuid,
  unitPrice: amount.positive(),
  quantity: z.number().int().min(1).max(500),
  amount: amount.positive(),
  currency: z.enum(['USD', 'VND']),
  createdAt: instant,
  reversedAt: optionalInstant,
  saleKind: saleKind.default('SERVICE'),
  productId: optionalId,
  menuItemSelectionId: optionalId,
  menuItemSnapshot: publicMenuItemSnapshot.nullable().default(null),
}).superRefine((value, ctx) => {
  if (value.saleKind === 'SERVICE') {
    if (!value.serviceId || !value.serviceRequestId || value.quantity !== 1) {
      ctx.addIssue({ code: 'custom', message: 'Bản ghi dịch vụ thiếu thông tin bắt buộc.' });
    }
  } else {
    if (!value.productId || !value.menuItemSelectionId) {
      ctx.addIssue({ code: 'custom', message: 'Bản ghi sản phẩm thiếu mã sản phẩm hoặc mã thực đơn.' });
    }
  }
});
export const statement = z.object({
  budget: z.object({
    accountId: uuid, passengerId: uuid, allocatedAmount: amount, usedAmount: amount,
    accountRemaining: amount, remainingAmount: amount, currency: text.regex(/^[A-Z]{3}$/),
  }),
  history: z.array(z.object({
    transactionId: uuid, type: text, amount, sourceType: optionalText,
    sourceReferenceId: optionalId, recordedAt: instant,
  })),
});

export type PosSession = z.infer<typeof posSession>;
export type PosContext = z.infer<typeof context>;
export type PosRequest = z.infer<typeof request>;
export type PosActivity = z.infer<typeof activityEntry>;
export type PosParticipation = z.infer<typeof participation>;
export type PosRegistration = z.infer<typeof registration>;
export type SaleKind = z.infer<typeof saleKind>;
export type ReversalKind = z.infer<typeof reversalKind>;
export type AvailableMenuItem = z.infer<typeof availableMenuItem>;
export type PublicMenuItemSnapshot = z.infer<typeof publicMenuItemSnapshot>;
export type ServiceSaleInput = z.infer<typeof serviceSaleInput>;
export type ProductSaleInput = z.infer<typeof productSaleInput>;
export type SaleInput = ServiceSaleInput;
export type Sale = z.infer<typeof sale>;
export type SalePrice = z.infer<typeof salePrice>;
export type ProductReviewPrice = z.infer<typeof productReviewPrice>;
export type ReverseSaleInput = z.infer<typeof reverseSaleInput>;
export type PosStatement = z.infer<typeof statement>;
export type RequestAction = 'assign' | 'accept' | 'reject' | 'start' | 'complete' | 'cancel';
export type AttendanceAction = 'check-in' | 'checkout' | 'complete' | 'no-show';
export type ActivityAction = 'open' | 'start' | 'complete' | 'cancel';
export type Credential = { deviceSecret: string } | { deviceAccessToken: string };
export const loginInput = z.object({
  deviceSecret: z.string().trim().min(1).max(128).optional(),
  deviceAccessToken: z.string().trim().min(1).max(4096).optional(),
  areaId: uuid.optional(), cruiseId: uuid.optional(),
}).refine(value => !!value.deviceSecret !== !!value.deviceAccessToken);

export function matchesPosSession(context: PosContext, session: PosSession) {
  return context.terminal.enabled && context.terminal.terminalId === session.terminal.terminalId
    && context.terminal.shipId === session.terminal.shipId && context.terminal.areaId === session.terminal.areaId
    && context.cruiseId === session.cruiseId && context.staffAssignmentId === session.staffAssignmentId;
}

export function decode<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError('Dữ liệu POS trả về không hợp lệ.', 502, 'POS_INVALID_RESPONSE');
  return result.data;
}

export function samePosScope(a: PosContext, b: PosContext) {
  return a.terminal.enabled && b.terminal.enabled && a.terminal.terminalId === b.terminal.terminalId
    && a.terminal.shipId === b.terminal.shipId && a.terminal.areaId === b.terminal.areaId
    && a.cruiseId === b.cruiseId && a.staffAssignmentId === b.staffAssignmentId;
}
