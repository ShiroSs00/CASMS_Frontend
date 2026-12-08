import { z } from 'zod';
import { ApiError } from '../../lib/api/api-client';

const uuid = z.guid();
const instant = z.iso.datetime({ offset: true });
const isoDate = z.iso.date();
const nonNegativeAmount = z
  .number()
  .finite()
  .nonnegative()
  .lt(2 ** 39)
  .refine(value => Number(value.toFixed(4)) === value);
const nonNegativeInt = z.number().int().safe().nonnegative();
const currency = z.enum(['USD', 'VND']);

export const bundleComponentKind = z.enum(['SERVICE', 'ACTIVITY']);
export const bundleVoucherType = z.enum(['NONE', 'PERCENT', 'FIXED']);

export const bundleComponentSchema = z.object({
  componentKey: z.string().min(1),
  kind: bundleComponentKind,
  resourceId: uuid,
  occurrenceId: uuid.nullable().default(null),
  resourceName: z.string().min(1),
  quantityLimit: nonNegativeInt,
  unitCode: z.string().nullable().default(null),
  unitPrice: nonNegativeAmount,
  currency,
  lineGrossAmount: nonNegativeAmount,
});

export const publicBundleSchema = z.object({
  packageId: uuid,
  cruiseId: uuid,
  packageCode: z.string().min(1),
  packageName: z.string().min(1),
  description: z.string().nullable().default(null),
  status: z.string().min(1),
  commercialRevision: nonNegativeInt,
  currency,
  grossPrice: nonNegativeAmount,
  voucherType: bundleVoucherType.nullable().default('NONE'),
  voucherValue: nonNegativeAmount.nullable().default(null),
  requiresVoucherCode: z.boolean().default(false),
  voucherMaxDiscount: nonNegativeAmount.nullable().default(null),
  voucherValidFrom: instant.nullable().default(null),
  voucherValidTo: instant.nullable().default(null),
  discountAmount: nonNegativeAmount,
  netPrice: nonNegativeAmount,
  maxSaleQuantity: nonNegativeInt,
  soldOrHeldCount: nonNegativeInt,
  quotaRemaining: nonNegativeInt,
  startDate: isoDate.nullable().default(null),
  endDate: isoDate.nullable().default(null),
  components: z.array(bundleComponentSchema).default([]),
}).superRefine((value, ctx) => {
  if (value.requiresVoucherCode && (value.discountAmount !== 0 || value.netPrice !== value.grossPrice)) {
    ctx.addIssue({
      code: 'custom',
      message: 'Gói yêu cầu mã voucher không được hiển thị giảm giá công khai trước khi xác thực mã.',
    });
  }
  if (value.netPrice > value.grossPrice) {
    ctx.addIssue({
      code: 'custom',
      message: 'Giá sau ưu đãi không thể vượt giá gốc của gói.',
    });
  }
  if (new Set(value.components.map(c => c.componentKey)).size !== value.components.length) {
    ctx.addIssue({
      code: 'custom',
      message: 'Thành phần trong gói dịch vụ bị trùng mã.',
    });
  }
});

export type BundleComponent = z.infer<typeof bundleComponentSchema>;
export type PublicBundle = z.infer<typeof publicBundleSchema>;

export function readPublicBundles(value: unknown, expectedCruiseId: string): PublicBundle[] {
  const parsed = z.array(publicBundleSchema).safeParse(value);
  if (!parsed.success) {
    throw new ApiError('Danh sách gói dịch vụ của chuyến chưa hợp lệ. Vui lòng tải lại.', 502, 'BUNDLE_INVALID');
  }
  const expected = expectedCruiseId.toLowerCase();
  const rows = parsed.data;
  if (rows.some(row => row.cruiseId.toLowerCase() !== expected)) {
    throw new ApiError('Danh sách gói dịch vụ không khớp chuyến đi hiện tại.', 502, 'BUNDLE_SCOPE');
  }
  if (new Set(rows.map(row => row.packageId.toLowerCase())).size !== rows.length) {
    throw new ApiError('Danh sách gói dịch vụ bị trùng mã gói.', 502, 'BUNDLE_DUPLICATE');
  }
  return rows;
}
