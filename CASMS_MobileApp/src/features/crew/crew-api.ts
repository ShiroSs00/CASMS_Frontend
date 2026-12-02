import { z } from 'zod';
import { useAuth } from '@/features/auth/session-store';
import { api, ApiError, getApiUrl } from '@/lib/api';

import {
  crewExcursionDetailSchema,
  crewUuid,
  decodeCrew,
  tourGroupPassengerSchema,
  tourGroupSchema,
  type CrewExcursionDetail,
  type TourGroup,
  type TourGroupPassenger,
} from './crew-contracts';

const employeeSchema = z.object({
  userId: crewUuid,
  username: z.string(),
  fullName: z.string().nullable().optional().transform(v => v ?? null),
  status: z.string(),
  roles: z.array(z.string()),
  effectivePermissions: z.array(z.string()),
});

export type CrewEmployee = z.infer<typeof employeeSchema>;

function requireCrewEmployee(owner: string, signedInAt: number) {
  const employee = useAuth.getState().session;
  if (
    useAuth.getState().status !== 'authenticated' ||
    employee?.user.id !== owner ||
    employee.signedInAt !== signedInAt ||
    employee.expiresAt <= Date.now()
  ) {
    throw new ApiError('Phiên đăng nhập nhân viên đã thay đổi.', 401);
  }
}

/** Crew APIs use employee JWT ONLY — never attach X-POS-Session. */
async function crewRequest<T>(
  owner: string,
  signedInAt: number,
  path: string,
  options: Parameters<typeof api.request>[1] = {},
): Promise<T> {
  const backend = getApiUrl();
  requireCrewEmployee(owner, signedInAt);
  const result = await api.request<T>(path, options);
  try {
    requireCrewEmployee(owner, signedInAt);
  } catch {
    throw new ApiError('Kết quả đến sau khi phiên nhân viên thay đổi.', 502, 'CREW_STALE_RESULT');
  }
  if (getApiUrl() !== backend) {
    throw new ApiError('Kết quả đến sau khi môi trường API thay đổi.', 502, 'CREW_STALE_RESULT');
  }
  return result;
}

export async function readCrewEmployee(signal?: AbortSignal): Promise<CrewEmployee> {
  return decodeCrew(employeeSchema, await api.request('/auth/me', { signal }));
}

export async function listAssignedTourGroups(
  owner: string,
  signedInAt: number,
  signal?: AbortSignal,
): Promise<TourGroup[]> {
  const safeOwner = crewUuid.parse(owner);
  const raw = await crewRequest<unknown>(
    owner,
    signedInAt,
    `/tour-groups?guideId=${encodeURIComponent(safeOwner)}`,
    { signal },
  );
  const rows = decodeCrew(z.array(tourGroupSchema), raw);
  // Defense-in-depth: retain only groups strictly assigned to the verified employee owner.
  const ownerLower = safeOwner.toLowerCase();
  return rows.filter(row => row.guideId?.toLowerCase() === ownerLower);
}

export async function readTourGroupDetail(
  owner: string,
  signedInAt: number,
  groupId: string,
  signal?: AbortSignal,
): Promise<TourGroup> {
  const safeGroupId = crewUuid.parse(groupId);
  const raw = await crewRequest<unknown>(owner, signedInAt, `/tour-groups/${safeGroupId}`, { signal });
  const group = decodeCrew(tourGroupSchema, raw);
  if (group.tourGroupId.toLowerCase() !== safeGroupId.toLowerCase()) {
    throw new ApiError('Thông tin đoàn tour không khớp yêu cầu.', 502, 'CREW_INVALID_RESPONSE');
  }
  if (group.guideId?.toLowerCase() !== owner.toLowerCase()) {
    throw new ApiError('Bạn không còn được phân công hướng dẫn đoàn tour này.', 403, 'CREW_GUIDE_REVOKED');
  }
  return group;
}

export async function listTourGroupPassengers(
  owner: string,
  signedInAt: number,
  groupId: string,
  expectedExcursionId: string,
  signal?: AbortSignal,
): Promise<TourGroupPassenger[]> {
  const safeGroupId = crewUuid.parse(groupId);
  const raw = await crewRequest<unknown>(
    owner,
    signedInAt,
    `/tour-group-passengers?groupId=${encodeURIComponent(safeGroupId)}`,
    { signal },
  );
  const rows = decodeCrew(z.array(tourGroupPassengerSchema), raw);
  const groupLower = safeGroupId.toLowerCase();
  const excursionLower = expectedExcursionId.toLowerCase();
  for (const row of rows) {
    if (
      row.tourGroupId.toLowerCase() !== groupLower ||
      row.shoreExcursionId.toLowerCase() !== excursionLower
    ) {
      throw new ApiError('Danh sách hành khách không khớp đoàn tour hiện tại.', 502, 'CREW_INVALID_RESPONSE');
    }
  }
  return rows;
}

export async function readTourGroupPassenger(
  owner: string,
  signedInAt: number,
  assignmentId: string,
  signal?: AbortSignal,
): Promise<TourGroupPassenger> {
  const safeId = crewUuid.parse(assignmentId);
  const raw = await crewRequest<unknown>(owner, signedInAt, `/tour-group-passengers/${safeId}`, { signal });
  const row = decodeCrew(tourGroupPassengerSchema, raw);
  if (row.tourGroupPassengerId.toLowerCase() !== safeId.toLowerCase()) {
    throw new ApiError('Thông tin hành khách không khớp hồ sơ.', 502, 'CREW_INVALID_RESPONSE');
  }
  return row;
}

export async function recordTourDeparture(
  owner: string,
  signedInAt: number,
  assignmentId: string,
): Promise<TourGroupPassenger> {
  const safeId = crewUuid.parse(assignmentId);
  const raw = await crewRequest<unknown>(
    owner,
    signedInAt,
    `/tour-group-passengers/${safeId}/departure`,
    { method: 'PATCH' },
  );
  return decodeCrew(tourGroupPassengerSchema, raw);
}

export async function recordTourReturn(
  owner: string,
  signedInAt: number,
  assignmentId: string,
): Promise<TourGroupPassenger> {
  const safeId = crewUuid.parse(assignmentId);
  const raw = await crewRequest<unknown>(
    owner,
    signedInAt,
    `/tour-group-passengers/${safeId}/return`,
    { method: 'PATCH' },
  );
  return decodeCrew(tourGroupPassengerSchema, raw);
}

export async function readCrewExcursion(
  owner: string,
  signedInAt: number,
  excursionId: string,
  signal?: AbortSignal,
): Promise<CrewExcursionDetail> {
  const safeId = crewUuid.parse(excursionId);
  const raw = await crewRequest<unknown>(owner, signedInAt, `/shore-excursions/${safeId}`, { signal });
  const detail = decodeCrew(crewExcursionDetailSchema, raw);
  if (detail.shoreExcursionId.toLowerCase() !== safeId.toLowerCase()) {
    throw new ApiError('Thông tin tour không khớp đoàn được giao.', 502, 'CREW_INVALID_RESPONSE');
  }
  return detail;
}
