import { z } from 'zod';
import {
  productReviewPrice,
  productSaleInput,
  saleInput,
  salePrice,
  uuid,
  type Sale,
} from './pos-contracts';
import { verifySaleIntent } from './pos-lifecycle';

export const reviewedSaleInput = saleInput.extend({
  saleKind: z.literal('SERVICE').optional(),
  expectedUnitPrice: salePrice.shape.amount,
  expectedCurrency: salePrice.shape.currency,
});

export const reviewedProductSaleInput = productSaleInput.extend({
  reviewedUnitPrice: productReviewPrice.shape.amount,
  expectedCurrency: productReviewPrice.shape.currency,
  expectedApprovalRevision: productReviewPrice.shape.approvalRevision,
});

export const servicePendingSale = z.object({
  backend: z.string(),
  version: z.literal(2).optional(),
  state: z.literal('PENDING_VERIFICATION').optional(),
  endpoint: z.enum(['legacy', 'reviewed']).optional(),
  saleKind: z.literal('SERVICE').optional(),
  input: saleInput,
  serviceName: z.string(),
  reviewPrice: salePrice.optional(),
  originalRequest: reviewedSaleInput.optional(),
}).superRefine((value, ctx) => {
  if (value.endpoint !== 'reviewed') {
    if (value.originalRequest) ctx.addIssue({ code: 'custom', message: 'Legacy payload cannot become reviewed' });
    return;
  }
  const expected = value.reviewPrice;
  const request = value.originalRequest;
  if (
    value.version !== 2
    || value.state !== 'PENDING_VERIFICATION'
    || !expected
    || !request
    || request.expectedUnitPrice !== expected.amount
    || request.expectedCurrency !== expected.currency
    || JSON.stringify(saleInput.parse(request)) !== JSON.stringify(value.input)
  ) {
    ctx.addIssue({ code: 'custom', message: 'Reviewed request must match the immutable confirmation' });
  }
});

export const productPendingSale = z.object({
  backend: z.string(),
  version: z.literal(3),
  state: z.literal('PENDING_VERIFICATION'),
  endpoint: z.literal('reviewed'),
  saleKind: z.literal('PRODUCT'),
  input: productSaleInput,
  productId: uuid,
  serviceName: z.string(),
  unitCode: z.string().nullable().default(null),
  taxIncluded: z.boolean().default(false),
  reviewPrice: productReviewPrice,
  originalRequest: reviewedProductSaleInput,
}).superRefine((value, ctx) => {
  const expected = value.reviewPrice;
  const request = value.originalRequest;
  if (
    request.reviewedUnitPrice !== expected.amount
    || request.expectedCurrency !== expected.currency
    || request.expectedApprovalRevision !== expected.approvalRevision
    || request.menuItemSelectionId !== value.input.menuItemSelectionId
    || request.bookingPassengerId !== value.input.bookingPassengerId
    || request.onboardAccountId !== value.input.onboardAccountId
    || request.quantity !== value.input.quantity
    || request.idempotencyKey !== value.input.idempotencyKey
  ) {
    ctx.addIssue({ code: 'custom', message: 'Reviewed product request must match the immutable confirmation' });
  }
});

export const pendingSale = z.union([servicePendingSale, productPendingSale]);

export type ServicePendingSale = Omit<z.infer<typeof servicePendingSale>, 'backend'>;
export type ProductPendingSale = Omit<z.infer<typeof productPendingSale>, 'backend'>;
export type PendingSale = ServicePendingSale | ProductPendingSale;

export function isProductPendingSale(value: PendingSale): value is ProductPendingSale {
  return value.saleKind === 'PRODUCT';
}

export async function recoverPendingSale(
  client: { saleByIdempotencyKey(key: string): Promise<Sale> },
  pending: PendingSale,
  scope: { terminalId: string; areaId: string; owner: string },
) {
  // Recovery has no mutation capability and never consults current catalogue prices.
  const result = await client.saleByIdempotencyKey(pending.input.idempotencyKey);
  if (isProductPendingSale(pending)) {
    return verifySaleIntent(result, pending.input, scope, pending.reviewPrice, {
      productId: pending.productId,
      approvalRevision: pending.reviewPrice.approvalRevision,
    });
  }
  return verifySaleIntent(result, pending.input, scope, pending.reviewPrice);
}
