import { z } from 'zod';
import { ApiError } from '@/lib/api';

export const crewUuid = z.guid();
const text = z.string();
const optionalText = text.nullable().optional().transform(v => v ?? null);
const optionalUuid = crewUuid.nullable().optional().transform(v => v ?? null);
const optionalInt = z.number().int().nullable().optional().transform(v => v ?? null);
const optionalNumber = z
  .union([z.number(), z.string().regex(/^\d+(?:\.\d+)?$/).transform(Number)])
  .nullable()
  .optional()
  .transform(v => (typeof v === 'number' && Number.isFinite(v) ? v : null));
const instant = z.iso.datetime({ offset: true });
const optionalInstant = instant.nullable().optional().transform(v => v ?? null);

export const tourGroupStatusSchema = z.enum([
  'PLANNED',
  'ASSEMBLING',
  'DEPARTED',
  'RETURNED',
  'CANCELLED',
]);
export type TourGroupStatus = z.infer<typeof tourGroupStatusSchema>;

export const tourGroupSchema = z.object({
  tourGroupId: crewUuid,
  shoreExcursionId: crewUuid,
  excursionName: optionalText,
  groupCode: text,
  maximumCapacity: z.number().int().nonnegative().nullable().optional().transform(v => v ?? null),
  assignedPassengers: z.number().int().nonnegative(),
  availableCapacity: z.number().int().nonnegative(),
  guideId: optionalUuid,
  vehicleId: optionalUuid,
  meetingPoint: optionalText,
  assemblyTime: optionalInstant,
  plannedDepartureTime: optionalInstant,
  plannedReturnTime: optionalInstant,
  actualDepartureTime: optionalInstant,
  actualReturnTime: optionalInstant,
  status: tourGroupStatusSchema,
  notes: optionalText,
  guideName: optionalText,
});
export type TourGroup = z.infer<typeof tourGroupSchema>;

export const tourGroupPassengerStatusSchema = z.enum([
  'ASSIGNED',
  'CHECKED_IN',
  'COMPLETED',
  'CANCELLED',
]);
export type TourGroupPassengerAssignmentStatus = z.infer<typeof tourGroupPassengerStatusSchema>;

export const tourGroupPassengerSchema = z.object({
  tourGroupPassengerId: crewUuid,
  tourGroupId: crewUuid,
  groupCode: optionalText,
  shoreExcursionId: crewUuid,
  passengerId: crewUuid,
  assignmentStatus: tourGroupPassengerStatusSchema,
  assignedAt: optionalInstant,
  checkedInAt: optionalInstant,
  returnedAt: optionalInstant,
  createdAt: optionalInstant,
  passengerName: optionalText,
});
export type TourGroupPassenger = z.infer<typeof tourGroupPassengerSchema>;

export const crewExcursionDetailSchema = z.object({
  shoreExcursionId: crewUuid,
  excursionName: optionalText,
  portName: optionalText,
  portTimeZoneId: optionalText,
  meetingPoint: optionalText,
  startTime: optionalInstant,
  plannedReturnTime: optionalInstant,
  status: optionalText,
  supplierName: optionalText,
});
export type CrewExcursionDetail = z.infer<typeof crewExcursionDetailSchema>;

/** Exact ActivityController.ActivityView DTO (all nullable fields respected). */
export const crewActivityStatusSchema = z.enum([
  'PLANNED',
  'OPEN',
  'FULL',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
]);
export type CrewActivityStatus = z.infer<typeof crewActivityStatusSchema>;

export const crewActivitySchema = z.object({
  id: crewUuid,
  code: text,
  name: text,
  description: optionalText,
  startTime: optionalInstant,
  endTime: optionalInstant,
  location: optionalText,
  meetingPoint: optionalText,
  deckId: optionalUuid,
  deckNumber: optionalInt,
  deckName: optionalText,
  cabinId: optionalUuid,
  cabinNumber: optionalText,
  capacity: z.number().int().nonnegative().nullable().optional().transform(v => v ?? null),
  price: optionalNumber,
  currencyCode: optionalText,
  status: crewActivityStatusSchema,
  cruiseId: optionalUuid,
  catalogEntry: z.boolean().optional().default(false),
  sourceActivityId: optionalUuid,
  areaId: optionalUuid,
  category: optionalText,
  responsibleUserId: optionalUuid,
  requiredStaffCount: z.number().int().nonnegative().nullable().optional().transform(v => v ?? null),
});
export type CrewActivity = z.infer<typeof crewActivitySchema>;

/** Exact ActivityController.RegistrationView DTO. */
export const crewRegistrationStatusSchema = z.enum([
  'PENDING',
  'CONFIRMED',
  'COMPLETED',
  'CANCELLED',
]);
export type CrewRegistrationStatus = z.infer<typeof crewRegistrationStatusSchema>;

export const crewActivityRegistrationSchema = z.object({
  id: crewUuid,
  passengerId: crewUuid,
  bookingPassengerId: crewUuid,
  activityId: optionalUuid,
  excursionId: optionalUuid,
  quantity: z.number().int().positive(),
  status: crewRegistrationStatusSchema,
  notes: optionalText,
  registeredAt: optionalInstant,
});
export type CrewActivityRegistration = z.infer<typeof crewActivityRegistrationSchema>;

/** Exact ActivityController.ParticipationView DTO. */
export const crewParticipationStatusSchema = z.enum([
  'REGISTERED',
  'CHECKED_IN',
  'IN_PROGRESS',
  'COMPLETED',
  'NO_SHOW',
  'CANCELLED',
]);
export type CrewParticipationStatus = z.infer<typeof crewParticipationStatusSchema>;

export const crewActivityParticipationSchema = z.object({
  id: crewUuid,
  registrationId: crewUuid,
  status: crewParticipationStatusSchema,
  checkInTime: optionalInstant,
  checkOutTime: optionalInstant,
});
export type CrewActivityParticipation = z.infer<typeof crewActivityParticipationSchema>;

export type CrewAttendanceAction = 'check-in' | 'checkout' | 'complete' | 'no-show';

export function decodeCrew<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ApiError('Dữ liệu công việc trả về chưa hợp lệ.', 502, 'CREW_INVALID_RESPONSE');
  }
  return result.data;
}
