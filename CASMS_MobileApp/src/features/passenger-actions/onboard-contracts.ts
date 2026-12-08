import { z } from 'zod';

const uuid = z.guid();
const stamp = z.iso.datetime({ offset: true });
const text = z.string().nullable().default(null);
const integer = z.number().int().safe().nonnegative();
const amount = z.number().finite().nonnegative().lt(2 ** 39).nullable().default(null);
const currency = z.string().regex(/^[A-Z]{3}$/).nullable().default(null);
export const serviceSchema = z.object({
  id: uuid, code: z.string(), name: z.string().min(1), description: text, type: text,
  price: amount, currency, capacity: integer.nullable().default(null), status: z.enum(['ACTIVE','INACTIVE','SUSPENDED','CANCELLED']),
  requiresSchedule: z.boolean(), canBuyPreCruise: z.boolean(), canBuyOnboard: z.boolean().optional(),
  canSellIndependently: z.boolean().optional(), unitCode: text, categoryId: uuid.nullish(), categoryName: text,
  applicabilityScope: text, preCruiseUsagePolicy: z.enum(['UNLIMITED','PER_DAY','PER_CRUISE']).nullish(),
  preCruiseUsageLimit: integer.nullish(), usageTimeZone: text,
});
export const scheduleSchema = z.object({
  id: uuid, serviceId: uuid, cruiseId: uuid.nullable().default(null), startsAt: stamp, endsAt: stamp, location: z.string(),
  capacity: integer, remainingCapacity: integer, status: z.string(), timeZoneId: text,
  cruiseStopId: uuid.nullish(), portName: text,
}).refine(s => Date.parse(s.endsAt) > Date.parse(s.startsAt) && s.remainingCapacity <= s.capacity);
export const requestSchema = z.object({
  id: uuid, serviceId: uuid, passengerId: uuid, bookingId: uuid.nullable().default(null), bookingPassengerId: uuid.nullable().default(null),
  scheduleId: uuid.nullish(), quantity: integer.positive(), status: z.enum(['REQUESTED','ACCEPTED','IN_PROGRESS','COMPLETED','REJECTED','CANCELLED']),
  note: text, requestTime: stamp, completedAt: stamp.nullable().default(null),
  unitPriceSnapshot: amount.optional(), currencySnapshot: currency.optional(),
  fareBenefitSnapshotId: uuid.nullish(), usageMode: z.enum(['LEGACY','PRE_CRUISE','ONBOARD']).nullish(),
  usagePolicySnapshot: z.enum(['UNLIMITED','PER_DAY','PER_CRUISE']).nullish(), usageLimitSnapshot: integer.positive().nullish(),
  usageTimeZoneSnapshot: text, fulfilledQuantity: integer.nullish(), fulfillmentUnitCode: text,
}).passthrough();
export const activitySchema = z.object({
  id: uuid, code: z.string(), name: z.string().min(1), description: text, startTime: stamp, endTime: stamp,
  location: text, capacity: integer.nullable().default(null), price: amount, currencyCode: currency, cruiseId: uuid,
  status: z.enum(['PLANNED','OPEN','FULL','IN_PROGRESS','COMPLETED','CANCELLED']),
  meetingPoint: text, deckNumber: z.number().int().nullish(), deckName: text, cabinNumber: text,
});
export const activityAvailabilitySchema = z.object({ activityId: uuid, capacity: integer, availableSeats: integer,
  status: z.enum(['PLANNED','OPEN','FULL','IN_PROGRESS','COMPLETED','CANCELLED']) }).refine(v => v.availableSeats <= v.capacity);
export const excursionSchema = z.object({
  shoreExcursionId: uuid, cruiseStopId: uuid, excursionName: z.string().min(1),
  startTime: stamp, plannedReturnTime: stamp, meetingPoint: text,
  status: z.enum(['PLANNED','OPEN','FULL','CLOSED','IN_PROGRESS','COMPLETED','CANCELLED']),
  price: amount, currencyCode: currency, availableCapacity: integer.nullable().default(null), maximumCapacity: integer.nullish(), cancellationReason: text,
});
export const registrationSchema = z.object({
  id: uuid, passengerId: uuid, bookingPassengerId: uuid, activityId: uuid.nullable().default(null), excursionId: uuid.nullable().default(null),
  quantity: integer.positive(), status: z.enum(['PENDING','CONFIRMED','CANCELLED','COMPLETED']), registeredAt: stamp, notes: text,
}).refine(r => Boolean(r.activityId) !== Boolean(r.excursionId));
export const entitlementSchema = z.object({
  grantId: uuid, bookingPassengerId: uuid, benefitName: z.string(), inclusion: z.string(), sourcePackageName: z.string().nullable().default(null),
  grantedAt: stamp.nullable().default(null), status: z.string(), usagePolicy: text, usageUnit: text, serviceUnitCode: text,
  grantedQuantity: integer.nullable().default(null), usedQuantity: integer.nullable().default(null), remainingQuantity: integer.nullable().default(null),
  requiresReservation: z.boolean().nullable().default(null), usageStartsAt: stamp.nullable().default(null), usageEndsAt: stamp.nullable().default(null),
  occurrences: z.array(z.object({ resourceType: z.enum(['SERVICE','ACTIVITY','EXCURSION']), resourceId: uuid, name: z.string() })),
  registrations: z.array(z.object({ operation_id: uuid, operation_type: z.string(), status: z.string(), quantity: integer.positive() })),
  blockers: z.array(z.object({ code: z.string(), message: z.string(), dependencyId: uuid.nullish() })), canRegister: z.boolean(),
});
export type Entitlement = z.infer<typeof entitlementSchema>;

export const KNOWN_ENTITLEMENT_INCLUSIONS = new Set([
  'INCLUDED',
  'UNLIMITED_INCLUDED',
  'LIMITED_INCLUDED',
  'OPTIONAL',
  'NOT_INCLUDED',
]);

export const KNOWN_ENTITLEMENT_STATUSES = new Set(['ACTIVE', 'INACTIVE']);

export type EntitlementStateKind =
  | 'inactive'
  | 'expired'
  | 'not-started'
  | 'excluded'
  | 'unknown'
  | 'blocked'
  | 'exhausted'
  | 'unlimited'
  | 'limited'
  | 'unverified-quota';

const ACTIVE_PENDING_SERVICE_STATUSES = new Set(['REQUESTED', 'ACCEPTED', 'IN_PROGRESS']);
const ACTIVE_PENDING_REG_STATUSES = new Set(['PENDING', 'CONFIRMED']);
const COMPLETED_OP_STATUSES = new Set(['COMPLETED']);
const CLOSED_OP_STATUSES = new Set(['CANCELLED', 'REJECTED']);

export function activePendingReservations(row: Entitlement) {
  return row.registrations.filter(op => {
    const st = op.status.toUpperCase();
    if (op.operation_type === 'REGISTRATION') return ACTIVE_PENDING_REG_STATUSES.has(st);
    return ACTIVE_PENDING_SERVICE_STATUSES.has(st) || st === 'PENDING';
  });
}

export function completedEntitlementOperations(row: Entitlement) {
  return row.registrations.filter(op => COMPLETED_OP_STATUSES.has(op.status.toUpperCase()));
}

export function closedEntitlementOperations(row: Entitlement) {
  return row.registrations.filter(op => CLOSED_OP_STATUSES.has(op.status.toUpperCase()));
}

/**
 * Shared Backend-aligned service reservation quota check (CruisePackageEntitlementService.requirePendingServiceQuantity):
 * availableToReserve = max(0, remainingQuantity - otherPendingQuantity)
 * where remainingQuantity = grantedQuantity - consumedQuantity and otherPendingQuantity excludes the edited request.
 */
export function evaluateServiceReservationQuota(
  grant: Entitlement,
  requestedQuantity: number,
  excludeOperationId?: string,
): { eligible: boolean; availableToReserve: number | null; reason?: string } {
  if (grant.inclusion === 'UNLIMITED_INCLUDED') {
    return { eligible: true, availableToReserve: null };
  }
  if (grant.inclusion !== 'LIMITED_INCLUDED') {
    return { eligible: true, availableToReserve: grant.remainingQuantity };
  }
  if (grant.remainingQuantity === null) {
    return {
      eligible: false,
      availableToReserve: null,
      reason: 'Chưa xác minh được định mức còn lại từ hệ thống. Không thể tự coi là không giới hạn.',
    };
  }
  const otherPendingQuantity = activePendingReservations(grant)
    .filter(
      op =>
        op.operation_type === 'SERVICE_REQUEST'
        && (!excludeOperationId || op.operation_id.toLowerCase() !== excludeOperationId.toLowerCase()),
    )
    .reduce((sum, op) => sum + op.quantity, 0);
  const availableToReserve = Math.max(0, grant.remainingQuantity - otherPendingQuantity);
  if (requestedQuantity > availableToReserve) {
    return {
      eligible: false,
      availableToReserve,
      reason:
        availableToReserve === 0
          ? 'Định mức quyền lợi khả dụng đã được giữ chỗ hết bởi các yêu cầu đang chờ xử lý.'
          : `Số lượng yêu cầu vượt quá định mức có thể đặt thêm (${availableToReserve}).`,
    };
  }
  return { eligible: true, availableToReserve };
}

export function entitlementStateInfo(row: Entitlement, now = Date.now()): {
  kind: EntitlementStateKind;
  canReserve: boolean;
  canUseNow: boolean;
  canFulfill: boolean;
  label: string;
} {
  if (!KNOWN_ENTITLEMENT_STATUSES.has(row.status) || !KNOWN_ENTITLEMENT_INCLUSIONS.has(row.inclusion)) {
    return { kind: 'unknown', canReserve: false, canUseNow: false, canFulfill: false, label: 'Cần xác minh tại quầy' };
  }
  if (row.status !== 'ACTIVE') {
    return { kind: 'inactive', canReserve: false, canUseNow: false, canFulfill: false, label: 'Không còn hiệu lực' };
  }
  if (row.inclusion === 'OPTIONAL' || row.inclusion === 'NOT_INCLUDED') {
    return {
      kind: 'excluded',
      canReserve: false,
      canUseNow: false,
      canFulfill: false,
      label: row.inclusion === 'OPTIONAL' ? 'Cần mua thêm' : 'Không bao gồm',
    };
  }
  if (row.usageEndsAt && Number.isFinite(Date.parse(row.usageEndsAt)) && Date.parse(row.usageEndsAt) <= now) {
    return { kind: 'expired', canReserve: false, canUseNow: false, canFulfill: false, label: 'Đã hết thời hạn sử dụng' };
  }
  const exhaustedBlocker = row.blockers.some(b => b.code === 'ENTITLEMENT_EXHAUSTED');
  if (exhaustedBlocker || (row.inclusion !== 'UNLIMITED_INCLUDED' && row.remainingQuantity !== null && row.remainingQuantity <= 0)) {
    return { kind: 'exhausted', canReserve: false, canUseNow: false, canFulfill: true, label: 'Đã dùng hết định mức' };
  }
  const futureWindow = !!(row.usageStartsAt && Number.isFinite(Date.parse(row.usageStartsAt)) && Date.parse(row.usageStartsAt) > now);
  if (row.blockers.length > 0 || !row.canRegister) {
    return { kind: 'blocked', canReserve: false, canUseNow: false, canFulfill: true, label: 'Tạm bị chặn sử dụng' };
  }
  if (futureWindow) {
    // Future usage window: valid advance reservations may be permitted for scheduled services,
    // while immediate on-the-spot usage is not yet open.
    const hasQuota = row.inclusion === 'UNLIMITED_INCLUDED' || (row.remainingQuantity !== null && row.remainingQuantity > 0);
    return {
      kind: 'not-started',
      canReserve: hasQuota,
      canUseNow: false,
      canFulfill: false,
      label: 'Chưa đến thời hạn sử dụng',
    };
  }
  if (row.inclusion === 'UNLIMITED_INCLUDED') {
    return { kind: 'unlimited', canReserve: true, canUseNow: true, canFulfill: true, label: 'Không giới hạn theo gói' };
  }
  if (row.remainingQuantity === null) {
    return { kind: 'unverified-quota', canReserve: false, canUseNow: false, canFulfill: true, label: 'Chưa xác minh định mức còn lại' };
  }
  return { kind: 'limited', canReserve: true, canUseNow: true, canFulfill: true, label: 'Đang hiệu lực' };
}
export function decodeOnboard<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Error('Dữ liệu tiện ích chưa hợp lệ. Vui lòng tải lại để kiểm tra.');
  return parsed.data;
}
export function ownRequests<T extends { bookingId: string | null; bookingPassengerId: string | null }>(rows: T[], booking: string, person: string) {
  return booking && person ? rows.filter(r => r.bookingId === booking && r.bookingPassengerId === person) : [];
}
export function matchingEntitlements(rows: Entitlement[], person: string, kind: string, resource: string) {
  return rows.filter(r => r.bookingPassengerId === person && r.occurrences.some(o => o.resourceType === kind && o.resourceId === resource));
}
export function filterServices<T extends { name: string; description?: string | null; categoryId?: string | null; status: string }>(rows: T[], search: string, category: string) {
  const term = search.trim().toLocaleLowerCase('vi-VN');
  return rows.filter(s => s.status === 'ACTIVE' && (!category || s.categoryId === category)
    && `${s.name} ${s.description ?? ''}`.toLocaleLowerCase('vi-VN').includes(term));
}

export const serviceOperationSchema = z.object({ key: z.string().trim().min(1).max(100), bookingId: uuid, bookingPassengerId: uuid, serviceId: uuid, payload: z.object({ quantity: integer.positive(), scheduleId: uuid.nullable(), noteFingerprint: z.string().regex(/^[0-9a-f]{16}$/) }).optional() });

export function matchesRequestIntent(row: { serviceId: string; bookingId: string | null; bookingPassengerId: string | null; quantity: number; scheduleId?: string | null; note?: string | null },
  expected: { serviceId: string; bookingId: string; bookingPassengerId: string; quantity: number; scheduleId?: string | null; note: string }) {
  return row.serviceId === expected.serviceId && row.bookingId === expected.bookingId && row.bookingPassengerId === expected.bookingPassengerId
    && row.quantity === expected.quantity && (row.scheduleId ?? '') === (expected.scheduleId ?? '') && (row.note ?? '') === expected.note.trim();
}

type ActionScope = { backend: string; owner?: string; epoch?: number; bookingId: string; bookingPassengerId: string; activationSeq?: number };
export function onboardScopeIsCurrent(
  expected: ActionScope,
  current: { backend: string; owner?: string; epoch?: number; expiresAt?: number; authenticated: boolean },
  selected: { apiUrl: string; owner: string; signedInAt: number; bookingId: string; bookingPassengerId: string; activationSeq?: number } | null,
  now: number,
) {
  return !!expected.owner
    && !!expected.bookingId
    && !!expected.bookingPassengerId
    && current.authenticated
    && current.backend === expected.backend
    && current.owner === expected.owner
    && current.epoch === expected.epoch
    && (current.expiresAt ?? 0) > now
    && !!selected
    && selected.apiUrl === expected.backend
    && selected.owner === expected.owner
    && selected.signedInAt === expected.epoch
    && selected.bookingId === expected.bookingId
    && selected.bookingPassengerId === expected.bookingPassengerId
    && (expected.activationSeq === undefined || selected.activationSeq === expected.activationSeq);
}

/** Advisory draft identity only; Backend SHA-256/idempotency remains authoritative. No raw note is persisted. */
export function serviceNoteFingerprint(note: string) {
  let hash = 0xcbf29ce484222325n;
  for (const character of note.trim()) hash = BigInt.asUintN(64, (hash ^ BigInt(character.codePointAt(0)!)) * 0x100000001b3n);
  return hash.toString(16).padStart(16, '0');
}
