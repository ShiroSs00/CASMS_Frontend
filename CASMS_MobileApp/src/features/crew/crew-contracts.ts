import { z } from 'zod';
import { ApiError } from '@/lib/api';

export const crewUuid = z.guid();
const text = z.string();
const optionalText = text.nullable().optional().transform(v => v ?? null);
const optionalUuid = crewUuid.nullable().optional().transform(v => v ?? null);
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

export function decodeCrew<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ApiError('Dữ liệu công việc trả về chưa hợp lệ.', 502, 'CREW_INVALID_RESPONSE');
  }
  return result.data;
}
