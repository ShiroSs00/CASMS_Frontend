import { create } from 'zustand';
import { api, ApiError, getApiUrl } from '@/lib/api';
import { registerSessionCleanup, useAuth } from '@/features/auth/session-store';
import type { HumanRole } from '@/features/auth/session-model';
import {
  createDurableJournalRecord,
  findJournalRecordByClientEventId,
  getJournalRecordById,
  listUnresolvedJournalRecords,
  recoverInterruptedTransactions,
  updateDurableJournalRecord,
  type JournalRecord,
} from '@/features/offline-clean-core/transaction-journal';
import {
  acquirePosMutationLock,
  generateUuidV4,
  isUncertainMutationError,
  releasePosMutationLock,
  resolveMonotonicFailureState,
  validateIsoTimestamp,
  validateOpaqueQrToken,
  type IntentLifecycleState,
} from './pos-device-api';

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const VALID_LOCATION_CONTEXTS = new Set(['ONBOARD', 'ONSHORE']);
// FIX-09: Exact Clean Core Backend literal from TripOperationsService.java:1066 ('ATTENDED').
const VALID_ATTENDANCE_STATUSES = new Set(['ATTENDED']);

function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_PATTERN.test(v.trim());
}

function isObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export type OperationalCapabilities = {
  canAccessWorkspace: boolean;
  canCheckIn: boolean;
  canRecordAttendance: boolean;
  canProvisionDevice: boolean;
};

/**
 * FIX-R09: Approved target mobile product role policy.
 * - OPERATIONS_MANAGER: check-in, attendance, device provisioning.
 * - ACTIVITY_SERVICE_MANAGER: attendance (server enforces cruise assignment).
 * - SHIP_MANAGER: device provisioning ONLY (no check-in or attendance).
 * - STAFF_MANAGER is NOT enabled in active target mobile product scope.
 * - PASSENGER and all other roles are denied operational access.
 */
export function resolveOperationalCapabilities(role: HumanRole | null | undefined): OperationalCapabilities {
  const canCheckIn = role === 'OPERATIONS_MANAGER';
  const canRecordAttendance = role === 'OPERATIONS_MANAGER' || role === 'ACTIVITY_SERVICE_MANAGER';
  const canProvisionDevice = role === 'OPERATIONS_MANAGER' || role === 'SHIP_MANAGER';
  return {
    canAccessWorkspace: canCheckIn || canRecordAttendance || canProvisionDevice,
    canCheckIn,
    canRecordAttendance,
    canProvisionDevice,
  };
}

// --- Exact Clean Core DTOs (TripOpsDtos.java / CruiseDtos.java) ---

export type OperationalCruiseSummary = {
  id: string;
  code: string;
  title: string;
  status: string;
  shipId: string | null;
};

export type OperationalOfferingSummary = {
  id: string;
  name: string;
  benefitCategory: string;
};

export type OperationalWindowSummary = {
  id: string;
  cruiseOfferingId: string;
  seq: number;
  startsAt: string;
  endsAt: string;
};

export type CheckinView = {
  eventId: string;
  cruiseId: string;
  bookingId: string;
  bookingPassengerId: string;
  checkinStatus: string;
  occurredAt: string;
  actorUserId: string;
};

export type AttendanceRequest = {
  clientEventId: string;
  cruiseOfferingId: string;
  offeringWindowId: string;
  qrToken: string;
  occurredAt: string;
};

export type AttendanceView = {
  id: string;
  clientEventId: string;
  cruiseId: string;
  bookingPassengerId: string;
  entitlementId: string;
  cruiseOfferingId: string;
  offeringWindowId: string;
  locationContext: string;
  cruisePortId: string | null;
  attendanceStatus: string;
  occurredAt: string;
  receivedAt: string;
};

export type ManifestPassengerEntry = {
  cruiseId: string;
  bookingId: string;
  bookingCode: string;
  bookingPassengerId: string;
  fullName: string;
  cabinCode: string | null;
  checkinStatus: string;
  passengerStatus: string;
};

export type FrozenAttendanceIntent = {
  readonly cruiseId: string;
  readonly request: Readonly<AttendanceRequest>;
  readonly actorUserId: string;
  readonly signedInAt: number;
  readonly apiUrl: string;
};

export type UncertainCheckinRecord = {
  cruiseId: string;
  bookingPassengerId: string;
  atMs: number;
  seq: number;
  reason: string;
};

let operationsOrderSeq = 0;

type OperationsIntentState = {
  lastAttendanceIntent: {
    intent: FrozenAttendanceIntent;
    state: IntentLifecycleState;
    result: AttendanceView | null;
    error: string | null;
  } | null;
  confirmedAttendances: AttendanceView[];
  confirmedCheckins: CheckinView[];
  uncertainCheckins: Record<string, UncertainCheckinRecord>;
};

export const useOperationsIntentStore = create<OperationsIntentState>(() => ({
  lastAttendanceIntent: null,
  confirmedAttendances: [],
  confirmedCheckins: [],
  uncertainCheckins: {},
}));

export function clearOperationsIntentStore() {
  useOperationsIntentStore.setState({
    lastAttendanceIntent: null,
    confirmedAttendances: [],
    confirmedCheckins: [],
    uncertainCheckins: {},
  });
}

registerSessionCleanup(async () => {
  clearOperationsIntentStore();
});

type HumanOriginScope = {
  actorUserId: string;
  signedInAt: number;
  apiUrl: string;
  role: HumanRole;
};

function requireAuthorizedHuman(capability: 'any' | 'checkIn' | 'attendance'): HumanOriginScope {
  const auth = useAuth.getState();
  if (auth.status !== 'authenticated' || !auth.session || auth.session.expiresAt <= Date.now()) {
    throw new ApiError('Phiên đăng nhập vận hành đã hết hạn hoặc không hợp lệ.', 401, 'UNAUTHORIZED');
  }
  const caps = resolveOperationalCapabilities(auth.session.user.role);
  if (capability === 'any' && !caps.canAccessWorkspace) {
    throw new ApiError('Vai trò hiện tại không có quyền truy cập không gian vận hành.', 403, 'FORBIDDEN');
  }
  if (capability === 'checkIn' && !caps.canCheckIn) {
    throw new ApiError('Vai trò hiện tại không có quyền thực hiện check-in hành khách.', 403, 'FORBIDDEN');
  }
  if (capability === 'attendance' && !caps.canRecordAttendance) {
    throw new ApiError('Vai trò hiện tại không có quyền ghi nhận điểm danh hoạt động.', 403, 'FORBIDDEN');
  }
  return {
    actorUserId: auth.session.user.id,
    signedInAt: auth.session.signedInAt,
    apiUrl: getApiUrl(),
    role: auth.session.user.role,
  };
}

function isSameHumanScope(origin: HumanOriginScope): boolean {
  const live = useAuth.getState();
  return Boolean(
    live.status === 'authenticated'
      && live.session
      && live.session.expiresAt > Date.now()
      && live.session.user.id === origin.actorUserId
      && live.session.signedInAt === origin.signedInAt
      && live.session.user.role === origin.role
      && getApiUrl() === origin.apiUrl,
  );
}

function assertSameHumanScope(origin: HumanOriginScope) {
  if (!isSameHumanScope(origin)) {
    throw new ApiError('Phiên vận hành đã thay đổi trong lúc xử lý yêu cầu.', 401, 'SCOPE_CHANGED');
  }
}

/**
 * FIX-R06 (A11): Strictly validates expectedCruiseId, expectedPassengerId, expectedActorUserId,
 * valid occurredAt, and confirmed CHECKED_IN status.
 */
export function validateCheckinView(
  raw: unknown,
  expectedCruiseId: string,
  expectedPassengerId: string,
  expectedActorUserId?: string,
): CheckinView {
  if (
    !isObject(raw)
    || !isUuid(raw.eventId)
    || !isUuid(raw.cruiseId)
    || raw.cruiseId.toLowerCase() !== expectedCruiseId.toLowerCase()
    || !isUuid(raw.bookingId)
    || !isUuid(raw.bookingPassengerId)
    || raw.bookingPassengerId.toLowerCase() !== expectedPassengerId.toLowerCase()
    || typeof raw.checkinStatus !== 'string'
    || raw.checkinStatus.trim().toUpperCase() !== 'CHECKED_IN'
    || typeof raw.occurredAt !== 'string' || !Number.isFinite(Date.parse(raw.occurredAt))
    || !isUuid(raw.actorUserId)
    || (expectedActorUserId && raw.actorUserId.toLowerCase() !== expectedActorUserId.toLowerCase())
  ) {
    throw new ApiError('Phản hồi check-in không hợp lệ, sai người thực hiện hoặc chưa đạt trạng thái CHECKED_IN.', 502, 'CONTRACT_VIOLATION');
  }
  return raw as unknown as CheckinView;
}

export function validateAttendanceView(
  raw: unknown,
  expected: { clientEventId: string; cruiseId: string; cruiseOfferingId: string; offeringWindowId: string },
): AttendanceView {
  if (
    !isObject(raw)
    || !isUuid(raw.id)
    || !isUuid(raw.clientEventId)
    || raw.clientEventId.toLowerCase() !== expected.clientEventId.toLowerCase()
    || !isUuid(raw.cruiseId)
    || raw.cruiseId.toLowerCase() !== expected.cruiseId.toLowerCase()
    || !isUuid(raw.bookingPassengerId)
    || !isUuid(raw.entitlementId)
    || !isUuid(raw.cruiseOfferingId)
    || raw.cruiseOfferingId.toLowerCase() !== expected.cruiseOfferingId.toLowerCase()
    || !isUuid(raw.offeringWindowId)
    || raw.offeringWindowId.toLowerCase() !== expected.offeringWindowId.toLowerCase()
    || typeof raw.locationContext !== 'string' || !VALID_LOCATION_CONTEXTS.has(raw.locationContext.trim().toUpperCase())
    || (raw.cruisePortId !== null && raw.cruisePortId !== undefined && !isUuid(raw.cruisePortId))
    || typeof raw.attendanceStatus !== 'string' || !VALID_ATTENDANCE_STATUSES.has(raw.attendanceStatus.trim().toUpperCase())
    || typeof raw.occurredAt !== 'string' || !Number.isFinite(Date.parse(raw.occurredAt))
    || typeof raw.receivedAt !== 'string' || !Number.isFinite(Date.parse(raw.receivedAt))
  ) {
    throw new ApiError('Phản hồi điểm danh hoạt động không đúng định dạng.', 502, 'CONTRACT_VIOLATION');
  }
  return raw as unknown as AttendanceView;
}

// --- FIX-R08: Authorized Named Catalog Reads ---

export async function listOperationalCruises(signal?: AbortSignal): Promise<OperationalCruiseSummary[]> {
  const origin = requireAuthorizedHuman('any');
  const raw = await api.request<unknown>('/cruises', { method: 'GET', signal });
  assertSameHumanScope(origin);
  if (!Array.isArray(raw)) throw new ApiError('Danh sách chuyến đi không đúng định dạng.', 502, 'CONTRACT_VIOLATION');
  const out: OperationalCruiseSummary[] = [];
  for (const row of raw) {
    if (!isObject(row) || !isUuid(row.id) || typeof row.title !== 'string') continue;
    out.push({
      id: row.id,
      code: typeof row.code === 'string' ? row.code : '',
      title: row.title,
      status: typeof row.status === 'string' ? row.status : 'UNKNOWN',
      shipId: isUuid(row.shipId) ? row.shipId : null,
    });
  }
  return out;
}

export async function listCruiseOfferings(cruiseId: string, signal?: AbortSignal): Promise<OperationalOfferingSummary[]> {
  const origin = requireAuthorizedHuman('attendance');
  if (!isUuid(cruiseId)) throw new ApiError('Mã chuyến đi không hợp lệ.', 400, 'INVALID_CRUISE_ID');
  const raw = await api.request<unknown>(`/cruises/${cruiseId.trim()}/offerings`, { method: 'GET', signal });
  assertSameHumanScope(origin);
  if (!Array.isArray(raw)) throw new ApiError('Danh sách hoạt động không đúng định dạng.', 502, 'CONTRACT_VIOLATION');
  const out: OperationalOfferingSummary[] = [];
  for (const row of raw) {
    if (!isObject(row) || !isUuid(row.id)) continue;
    const name = typeof row.offeringName === 'string'
      ? row.offeringName
      : typeof row.name === 'string'
        ? row.name
        : null;
    if (!name) continue;
    out.push({
      id: row.id,
      name,
      benefitCategory: typeof row.benefitCategory === 'string' ? row.benefitCategory : '',
    });
  }
  return out;
}

export async function listCruiseWindows(cruiseId: string, signal?: AbortSignal): Promise<OperationalWindowSummary[]> {
  const origin = requireAuthorizedHuman('attendance');
  if (!isUuid(cruiseId)) throw new ApiError('Mã chuyến đi không hợp lệ.', 400, 'INVALID_CRUISE_ID');
  const raw = await api.request<unknown>(`/cruises/${cruiseId.trim()}/windows`, { method: 'GET', signal });
  assertSameHumanScope(origin);
  if (!Array.isArray(raw)) throw new ApiError('Danh sách khung giờ không đúng định dạng.', 502, 'CONTRACT_VIOLATION');
  const out: OperationalWindowSummary[] = [];
  for (const row of raw) {
    if (
      !isObject(row)
      || !isUuid(row.id)
      || !isUuid(row.cruiseOfferingId)
      || typeof row.startsAt !== 'string'
      || typeof row.endsAt !== 'string'
    ) {
      continue;
    }
    out.push({
      id: row.id,
      cruiseOfferingId: row.cruiseOfferingId,
      seq: typeof row.seq === 'number' ? row.seq : 0,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
    });
  }
  return out;
}

/**
 * FIX-R06 (A10): Strict manifest validation — NEVER fabricates CONFIRMED or NOT_CHECKED_IN.
 * Fails closed on malformed booking or passenger records.
 */
export function validateManifestBookingsResponse(raw: unknown, expectedCruiseId: string): ManifestPassengerEntry[] {
  if (!Array.isArray(raw)) {
    throw new ApiError('Danh sách hành khách chuyến đi không đúng định dạng.', 502, 'CONTRACT_VIOLATION');
  }
  const result: ManifestPassengerEntry[] = [];
  for (const booking of raw) {
    if (
      !isObject(booking)
      || !isUuid(booking.id)
      || typeof booking.bookingCode !== 'string' || !booking.bookingCode.trim()
      || !Array.isArray(booking.passengers)
    ) {
      throw new ApiError('Bản ghi đặt chỗ trong danh sách hành khách bị thiếu trường bắt buộc.', 502, 'CONTRACT_VIOLATION');
    }
    if (booking.cruiseId !== undefined && (!isUuid(booking.cruiseId) || booking.cruiseId.toLowerCase() !== expectedCruiseId.toLowerCase())) {
      throw new ApiError('Danh sách hành khách chứa đặt chỗ không thuộc chuyến đi đã chọn.', 502, 'CONTRACT_VIOLATION');
    }
    const roomCabinById = new Map<string, string | null>();
    if (Array.isArray(booking.rooms)) {
      for (const room of booking.rooms) {
        if (isObject(room) && isUuid(room.id)) {
          roomCabinById.set(room.id, typeof room.cabinCode === 'string' ? room.cabinCode : null);
        }
      }
    }
    for (const pax of booking.passengers) {
      if (
        !isObject(pax)
        || !isUuid(pax.id)
        || typeof pax.fullName !== 'string' || !pax.fullName.trim()
        || typeof pax.checkinStatus !== 'string' || !pax.checkinStatus.trim()
        || typeof pax.passengerStatus !== 'string' || !pax.passengerStatus.trim()
      ) {
        throw new ApiError('Bản ghi hành khách thiếu trạng thái check-in hoặc trạng thái hành khách.', 502, 'CONTRACT_VIOLATION');
      }
      result.push({
        cruiseId: expectedCruiseId,
        bookingId: booking.id,
        bookingCode: booking.bookingCode,
        bookingPassengerId: pax.id,
        fullName: pax.fullName,
        cabinCode: typeof pax.bookingRoomId === 'string' ? (roomCabinById.get(pax.bookingRoomId) ?? null) : null,
        checkinStatus: pax.checkinStatus,
        passengerStatus: pax.passengerStatus,
      });
    }
  }
  return result;
}

function checkinUncertaintyKey(cruiseId: string, bookingPassengerId: string): string {
  return `${cruiseId.toLowerCase()}:${bookingPassengerId.toLowerCase()}`;
}

export async function listCruiseManifestPassengers(
  cruiseId: string,
  signal?: AbortSignal,
): Promise<ManifestPassengerEntry[]> {
  const origin = requireAuthorizedHuman('checkIn');
  if (!isUuid(cruiseId)) throw new ApiError('Mã chuyến đi không hợp lệ.', 400, 'INVALID_CRUISE_ID');
  if (signal?.aborted) {
    throw new ApiError('Yêu cầu tải danh sách hành khách đã bị hủy.', 499, 'PRE_SEND_ABORTED');
  }
  const cId = cruiseId.trim();
  // C03: Capture monotonic sequence AND transport start time BEFORE GET so a pre-mutation manifest CANNOT clear a newer uncertain check-in.
  const requestSeq = ++operationsOrderSeq;
  const requestStartedAtMs = Date.now();
  const raw = await api.request<unknown>(`/internal/cruises/${cId}/bookings`, {
    method: 'GET',
    signal,
  });
  if (signal?.aborted) {
    throw new ApiError('Yêu cầu tải danh sách hành khách đã bị hủy.', 0, 'ABORTED');
  }
  assertSameHumanScope(origin);
  const rows = validateManifestBookingsResponse(raw, cId);
  // C03 + MOB062-F01: Reconcile BOTH in-memory uncertainCheckins AND durable ONLINE_CHECK_IN journal rows
  // ONLY when manifest request STARTED strictly AFTER uncertain check-in AND server confirms CHECKED_IN.
  const checkedInPaxIds = new Set(
    rows
      .filter(r => r.checkinStatus.trim().toUpperCase() === 'CHECKED_IN')
      .map(r => r.bookingPassengerId.toLowerCase()),
  );
  if (checkedInPaxIds.size > 0) {
    const durablePendingCheckins = await listUnresolvedJournalRecords({
      apiUrl: origin.apiUrl,
      principalType: 'HUMAN',
      principalId: origin.actorUserId,
      cruiseId: cId,
    }).catch(() => []);
    for (const rec of durablePendingCheckins) {
      if (rec.operationKind !== 'ONLINE_CHECK_IN') continue;
      const paxId = typeof rec.payload?.bookingPassengerId === 'string' ? rec.payload.bookingPassengerId.toLowerCase() : '';
      if (paxId && checkedInPaxIds.has(paxId) && requestStartedAtMs >= rec.updatedAtMs) {
        await updateDurableJournalRecord(rec.localTxId, () => ({
          state: 'CONFIRMED',
          reconciliationStatus: 'RECONCILED',
          serverReceived: true,
          lastError: null,
          appendAttempt: {
            attemptedAt: new Date().toISOString(),
            outcome: 'CONFIRMED',
            reasonCode: 'MANIFEST_RECONCILED',
            note: 'Đã đối soát xác nhận CHECKED_IN từ danh sách hành khách mới nhất.',
          },
        })).catch(() => {});
      }
    }
  }
  useOperationsIntentStore.setState(s => {
    const keys = Object.keys(s.uncertainCheckins);
    if (keys.length === 0) return s;
    let changed = false;
    const next = { ...s.uncertainCheckins };
    for (const row of rows) {
      const k = checkinUncertaintyKey(cId, row.bookingPassengerId);
      const existing = next[k];
      if (
        existing
        && requestSeq > existing.seq
        && requestStartedAtMs >= existing.atMs
        && row.checkinStatus.trim().toUpperCase() === 'CHECKED_IN'
      ) {
        delete next[k];
        changed = true;
      }
    }
    return changed ? { uncertainCheckins: next } : s;
  });
  return rows;
}

/**
 * Exact API: POST /api/cruises/{id}/passengers/{passengerId}/check-in (JWT only; no invented idempotency key).
 * FIX-05 (B06) + C03: Blocks fresh non-idempotent check-in while an earlier attempt is unresolved,
 * and distinguishes PRE_SEND_ABORTED from post-send ABORTED.
 */
export async function checkInCruisePassenger(
  cruiseId: string,
  bookingPassengerId: string,
  note?: string,
  signal?: AbortSignal,
): Promise<CheckinView> {
  const origin = requireAuthorizedHuman('checkIn');
  if (!isUuid(cruiseId) || !isUuid(bookingPassengerId)) {
    throw new ApiError('Mã chuyến đi hoặc mã hành khách không hợp lệ.', 400, 'INVALID_ID');
  }
  if (signal?.aborted) {
    throw new ApiError('Yêu cầu check-in đã bị hủy trước khi gửi.', 499, 'PRE_SEND_ABORTED');
  }
  const cId = cruiseId.trim();
  const pId = bookingPassengerId.trim();
  const uKey = checkinUncertaintyKey(cId, pId);
  // MOB062-F01: Durable journal guard for non-idempotent ONLINE_CHECK_IN (survives restart).
  try {
    await recoverInterruptedTransactions();
    const durableCheckins = await listUnresolvedJournalRecords({
      apiUrl: origin.apiUrl,
      principalType: 'HUMAN',
      principalId: origin.actorUserId,
      cruiseId: cId,
    });
    const blockingDurable = durableCheckins.find(
      r =>
        r.operationKind === 'ONLINE_CHECK_IN'
        && typeof r.payload?.bookingPassengerId === 'string'
        && r.payload.bookingPassengerId.toLowerCase() === pId.toLowerCase(),
    );
    if (blockingDurable) {
      throw new ApiError(
        'Nhật ký bền vững đang có lượt check-in chưa rõ kết quả cho hành khách này. Vui lòng tải lại danh sách hành khách để đối soát trước khi thao tác lại.',
        409,
        'UNRESOLVED_CHECKIN_BLOCKING',
      );
    }
  } catch (guardErr) {
    if (guardErr instanceof ApiError) throw guardErr;
    throw new ApiError('Không thể đọc nhật ký check-in cục bộ; tạm khóa gửi giao dịch.', 500, 'STORAGE_UNAVAILABLE');
  }
  // C03 / G0.4: Prevent fresh non-idempotent check-in while an earlier attempt remains unresolved.
  if (useOperationsIntentStore.getState().uncertainCheckins[uKey]) {
    throw new ApiError(
      'Lượt check-in trước đó của hành khách này chưa rõ kết quả. Vui lòng tải lại danh sách để đối chiếu trước khi thao tác lại.',
      409,
      'UNRESOLVED_CHECKIN_BLOCKING',
    );
  }
  const lockKey = `checkin:${origin.apiUrl}:${origin.actorUserId}:${cId.toLowerCase()}:${pId.toLowerCase()}`;
  if (!acquirePosMutationLock(lockKey)) {
    throw new ApiError('Yêu cầu check-in cho hành khách này đang được xử lý.', 409, 'MUTATION_IN_FLIGHT');
  }
  const cleanNote = typeof note === 'string' && note.trim() ? note.trim().slice(0, 500) : null;
  // FIX-03: Persist durable ONLINE_CHECK_IN record (clientEventId=null; never invent online check-in clientEventId).
  let checkinJournalId: string;
  try {
    const created = await createDurableJournalRecord({
      clientEventId: null,
      apiUrl: origin.apiUrl,
      principalType: 'HUMAN',
      principalId: origin.actorUserId,
      cruiseId: cId,
      operationKind: 'ONLINE_CHECK_IN',
      initialState: 'SENDING',
      payload: { bookingPassengerId: pId, note: cleanNote },
      conflictGuard: { kind: 'CHECK_IN', bookingPassengerId: pId },
    });
    checkinJournalId = created.localTxId;
  } catch (storageError) {
    releasePosMutationLock(lockKey);
    throw storageError;
  }
  try {
    const raw = await api.request<unknown>(`/cruises/${cId}/passengers/${pId}/check-in`, {
      method: 'POST',
      body: { note: cleanNote },
      signal,
    });
    if (signal?.aborted) {
      await updateDurableJournalRecord(checkinJournalId, () => ({
        state: 'UNCERTAIN',
        reconciliationStatus: 'PENDING',
        lastError: 'Yêu cầu check-in bị ngắt sau khi gửi.',
      })).catch(() => {});
      if (isSameHumanScope(origin)) {
        const seq = ++operationsOrderSeq;
        useOperationsIntentStore.setState(s => ({
          uncertainCheckins: {
            ...s.uncertainCheckins,
            [uKey]: {
              cruiseId: cId,
              bookingPassengerId: pId,
              atMs: Date.now(),
              seq,
              reason: 'Yêu cầu check-in bị ngắt sau khi gửi; hãy tải lại danh sách hành khách để đối chiếu.',
            },
          },
        }));
      }
      throw new ApiError('Yêu cầu check-in đã bị hủy sau khi gửi; cần đối chiếu lại danh sách hành khách.', 0, 'ABORTED');
    }
    assertSameHumanScope(origin);
    const validated = validateCheckinView(raw, cId, pId, origin.actorUserId);
    if (signal?.aborted) {
      throw new ApiError('Yêu cầu check-in đã bị hủy trước khi cập nhật trạng thái.', 0, 'ABORTED');
    }
    await updateDurableJournalRecord(checkinJournalId, () => ({
      state: 'CONFIRMED',
      reconciliationStatus: 'RECONCILED',
      createdDomainEntityId: validated.eventId,
      serverReceived: true,
      lastError: null,
    }));
    useOperationsIntentStore.setState(s => {
      const nextUncertain = { ...s.uncertainCheckins };
      delete nextUncertain[uKey];
      return {
        confirmedCheckins: [validated, ...s.confirmedCheckins.filter(c => c.eventId !== validated.eventId)].slice(0, 20),
        uncertainCheckins: nextUncertain,
      };
    });
    return validated;
  } catch (error) {
    const uncertain = isUncertainMutationError(error);
    const msg = error instanceof ApiError ? error.message : 'Chưa xác nhận được kết quả check-in.';
    await updateDurableJournalRecord(checkinJournalId, () => ({
      state: uncertain ? 'UNCERTAIN' : 'REJECTED',
      reconciliationStatus: uncertain ? 'PENDING' : 'NONE',
      serverReceived: false,
      lastError: msg,
      authoritativeRejection: !uncertain,
    })).catch(() => {});
    if (isSameHumanScope(origin) && uncertain) {
      const seq = ++operationsOrderSeq;
      useOperationsIntentStore.setState(s => ({
        uncertainCheckins: {
          ...s.uncertainCheckins,
          [uKey]: { cruiseId: cId, bookingPassengerId: pId, atMs: Date.now(), seq, reason: msg },
        },
      }));
    }
    throw error;
  } finally {
    releasePosMutationLock(lockKey);
  }
}

/**
 * Unified Activity Attendance (ONBOARD & ONSHORE): POST /api/cruises/{id}/attendance (Human JWT ONLY).
 */
export function createAttendanceIntent(input: {
  cruiseId: string;
  cruiseOfferingId: string;
  offeringWindowId: string;
  qrToken: string;
  occurredAt?: string;
}): FrozenAttendanceIntent {
  const origin = requireAuthorizedHuman('attendance');
  if (!isUuid(input.cruiseId) || !isUuid(input.cruiseOfferingId) || !isUuid(input.offeringWindowId)) {
    throw new ApiError('Mã chuyến đi, hoạt động hoặc khung giờ không hợp lệ.', 400, 'INVALID_ID');
  }
  const qr = validateOpaqueQrToken(input.qrToken);
  const occurredAt = validateIsoTimestamp(input.occurredAt ?? new Date().toISOString(), 'thời điểm điểm danh');
  const request: AttendanceRequest = Object.freeze({
    clientEventId: generateUuidV4(),
    cruiseOfferingId: input.cruiseOfferingId.trim(),
    offeringWindowId: input.offeringWindowId.trim(),
    qrToken: qr,
    occurredAt,
  });
  return Object.freeze({
    cruiseId: input.cruiseId.trim(),
    request,
    actorUserId: origin.actorUserId,
    signedInAt: origin.signedInAt,
    apiUrl: origin.apiUrl,
  });
}

export async function submitAttendanceIntent(
  intent: FrozenAttendanceIntent,
  signal?: AbortSignal,
): Promise<AttendanceView> {
  const origin = requireAuthorizedHuman('attendance');
  if (
    origin.actorUserId !== intent.actorUserId
    || origin.signedInAt !== intent.signedInAt
    || origin.apiUrl !== intent.apiUrl
  ) {
    throw new ApiError('Phiên đăng nhập vận hành đã thay đổi; không thể gửi lại điểm danh cũ.', 401, 'SCOPE_CHANGED');
  }
  if (signal?.aborted) {
    throw new ApiError('Yêu cầu điểm danh đã bị hủy trước khi gửi.', 0, 'ABORTED');
  }
  // MOB062-F01: Durable journal guard for ONLINE_ATTENDANCE (survives restart).
  const existing = useOperationsIntentStore.getState().lastAttendanceIntent;
  let priorStateForSameEvent: IntentLifecycleState | undefined =
    existing && existing.intent.request.clientEventId === intent.request.clientEventId
      ? existing.state
      : undefined;
  try {
    await recoverInterruptedTransactions();
    const durableAtt = await listUnresolvedJournalRecords({
      apiUrl: origin.apiUrl,
      principalType: 'HUMAN',
      principalId: origin.actorUserId,
      cruiseId: intent.cruiseId,
    });
    for (const rec of durableAtt) {
      if (rec.operationKind !== 'ONLINE_ATTENDANCE') continue;
      if (rec.clientEventId && rec.clientEventId.toLowerCase() === intent.request.clientEventId.toLowerCase()) {
        if (rec.state === 'UNCERTAIN' || rec.state === 'RECONCILIATION_REQUIRED') {
          priorStateForSameEvent = 'uncertain';
        }
        continue;
      }
      const req = rec.payload?.request as Partial<AttendanceRequest> | undefined;
      if (
        typeof req?.cruiseOfferingId === 'string'
        && req.cruiseOfferingId.toLowerCase() === intent.request.cruiseOfferingId.toLowerCase()
        && typeof req?.offeringWindowId === 'string'
        && req.offeringWindowId.toLowerCase() === intent.request.offeringWindowId.toLowerCase()
      ) {
        throw new ApiError(
          'Nhật ký bền vững đang có yêu cầu điểm danh chưa rõ kết quả cho khung hoạt động này. Vui lòng gửi lại đúng mã sự kiện cũ.',
          409,
          'UNRESOLVED_TRANSACTION_EXISTS',
        );
      }
    }
  } catch (guardErr) {
    if (guardErr instanceof ApiError) throw guardErr;
    throw new ApiError('Không thể đọc nhật ký điểm danh cục bộ; tạm khóa gửi giao dịch.', 500, 'STORAGE_UNAVAILABLE');
  }
  // FIX-02: Block overwriting an unresolved uncertain attendance intent with a different clientEventId.
  if (
    existing
    && existing.state === 'uncertain'
    && existing.intent.actorUserId === origin.actorUserId
    && existing.intent.apiUrl === origin.apiUrl
    && existing.intent.request.clientEventId !== intent.request.clientEventId
  ) {
    throw new ApiError(
      'Đang có yêu cầu điểm danh trước chưa rõ kết quả. Vui lòng gửi lại đúng yêu cầu cũ để đối chiếu trước khi tạo sự kiện mới.',
      409,
      'UNRESOLVED_TRANSACTION_EXISTS',
    );
  }

  // FIX-02: Logical lock by (apiUrl, actorUserId, cruiseId, cruiseOfferingId, offeringWindowId) — NOT clientEventId.
  const lockKey = `attendance:${origin.apiUrl}:${origin.actorUserId}:${intent.cruiseId}:${intent.request.cruiseOfferingId}:${intent.request.offeringWindowId}`;
  if (!acquirePosMutationLock(lockKey)) {
    throw new ApiError('Đang có yêu cầu điểm danh cho khung hoạt động này.', 409, 'MUTATION_IN_FLIGHT');
  }

  // FIX-03: Persist durable ONLINE_ATTENDANCE record BEFORE network dispatch.
  let attJournalId: string;
  try {
    const existingJournal = await findJournalRecordByClientEventId(intent.request.clientEventId, 'ONLINE_ATTENDANCE', {
      apiUrl: origin.apiUrl,
      principalType: 'HUMAN',
      principalId: origin.actorUserId,
    });
    if (existingJournal) {
      attJournalId = existingJournal.localTxId;
      await updateDurableJournalRecord(attJournalId, () => ({
        state: 'SENDING',
        appendAttempt: { attemptedAt: new Date().toISOString(), outcome: 'SENT' },
      }));
    } else {
      const created = await createDurableJournalRecord({
        clientEventId: intent.request.clientEventId,
        apiUrl: origin.apiUrl,
        principalType: 'HUMAN',
        principalId: origin.actorUserId,
        cruiseId: intent.cruiseId,
        operationKind: 'ONLINE_ATTENDANCE',
        initialState: 'SENDING',
        capturedAt: intent.request.occurredAt,
        payload: { request: intent.request },
        conflictGuard: {
          kind: 'ATTENDANCE',
          cruiseOfferingId: intent.request.cruiseOfferingId,
          offeringWindowId: intent.request.offeringWindowId,
        },
      });
      attJournalId = created.localTxId;
    }
  } catch (storageError) {
    releasePosMutationLock(lockKey);
    throw storageError;
  }

  useOperationsIntentStore.setState({
    lastAttendanceIntent: {
      intent,
      state: priorStateForSameEvent === 'uncertain' ? 'uncertain' : 'pending',
      result: null,
      error: null,
    },
  });
  try {
    const raw = await api.request<unknown>(`/cruises/${intent.cruiseId}/attendance`, {
      method: 'POST',
      body: intent.request,
      signal,
    });
    if (signal?.aborted) {
      throw new ApiError('Yêu cầu điểm danh bị ngắt sau khi gửi.', 0, 'ABORTED');
    }
    assertSameHumanScope(origin);
    const validated = validateAttendanceView(raw, {
      clientEventId: intent.request.clientEventId,
      cruiseId: intent.cruiseId,
      cruiseOfferingId: intent.request.cruiseOfferingId,
      offeringWindowId: intent.request.offeringWindowId,
    });
    await updateDurableJournalRecord(attJournalId, () => ({
      state: 'CONFIRMED',
      reconciliationStatus: 'RECONCILED',
      createdDomainEntityId: validated.id,
      serverReceived: true,
      lastError: null,
    }));
    useOperationsIntentStore.setState(s => ({
      lastAttendanceIntent: { intent, state: 'confirmed', result: validated, error: null },
      confirmedAttendances: [validated, ...s.confirmedAttendances.filter(a => a.id !== validated.id)].slice(0, 20),
    }));
    return validated;
  } catch (error) {
    const nextState = resolveMonotonicFailureState(priorStateForSameEvent, error);
    const msg = error instanceof ApiError ? error.message : 'Không thể ghi nhận điểm danh hoạt động.';
    await updateDurableJournalRecord(attJournalId, () => ({
      state: nextState === 'uncertain' ? 'UNCERTAIN' : 'REJECTED',
      serverReceived: false,
      lastError: msg,
      authoritativeRejection: nextState === 'rejected',
    })).catch(() => {});
    if (isSameHumanScope(origin)) {
      useOperationsIntentStore.setState({
        lastAttendanceIntent: { intent, state: nextState, result: null, error: msg },
      });
    }
    throw error;
  } finally {
    releasePosMutationLock(lockKey);
  }
}

/**
 * MOB062-F01: Retries an unresolved ONLINE_ATTENDANCE from the durable journal with the EXACT original clientEventId & payload.
 */
export async function retryUnresolvedAttendanceFromJournal(
  localTxId: string,
  signal?: AbortSignal,
): Promise<AttendanceView> {
  const origin = requireAuthorizedHuman('attendance');
  const record = await getJournalRecordById(localTxId);
  if (
    !record
    || record.operationKind !== 'ONLINE_ATTENDANCE'
    || record.apiUrl !== origin.apiUrl
    || record.principalType !== 'HUMAN'
    || record.principalId.toLowerCase() !== origin.actorUserId.toLowerCase()
  ) {
    throw new ApiError('Không tìm thấy bản ghi điểm danh chưa xác nhận thuộc tài khoản hiện tại.', 404, 'TX_NOT_FOUND');
  }
  const savedRequest = record.payload?.request as AttendanceRequest | undefined;
  if (
    !savedRequest
    || !isUuid(savedRequest.clientEventId)
    || !isUuid(savedRequest.cruiseOfferingId)
    || !isUuid(savedRequest.offeringWindowId)
    || typeof savedRequest.qrToken !== 'string'
    || typeof savedRequest.occurredAt !== 'string'
  ) {
    throw new ApiError('Dữ liệu gốc của điểm danh không đầy đủ để gửi lại an toàn.', 409, 'INVALID_JOURNAL_PAYLOAD');
  }
  const frozenIntent: FrozenAttendanceIntent = Object.freeze({
    cruiseId: record.cruiseId,
    request: Object.freeze({ ...savedRequest }),
    actorUserId: origin.actorUserId,
    signedInAt: origin.signedInAt,
    apiUrl: origin.apiUrl,
  });
  return submitAttendanceIntent(frozenIntent, signal);
}

/**
 * MOB062-F01: Hydrates unresolved durable human operations (ONLINE_CHECK_IN, ONLINE_ATTENDANCE) on startup/login.
 */
export async function hydrateUnresolvedOperationsFromJournal(): Promise<JournalRecord[]> {
  const auth = useAuth.getState();
  if (auth.status !== 'authenticated' || !auth.session || auth.session.expiresAt <= Date.now()) {
    return [];
  }
  const apiUrl = getApiUrl();
  await recoverInterruptedTransactions();
  const unresolved = await listUnresolvedJournalRecords({
    apiUrl,
    principalType: 'HUMAN',
    principalId: auth.session.user.id,
  });
  const nextUncertainCheckins: Record<string, { cruiseId: string; bookingPassengerId: string; atMs: number; seq: number; reason: string }> = {};
  for (const rec of unresolved) {
    if (rec.operationKind === 'ONLINE_CHECK_IN' && typeof rec.payload?.bookingPassengerId === 'string') {
      const k = checkinUncertaintyKey(rec.cruiseId, rec.payload.bookingPassengerId);
      nextUncertainCheckins[k] = {
        cruiseId: rec.cruiseId,
        bookingPassengerId: rec.payload.bookingPassengerId,
        atMs: rec.updatedAtMs,
        seq: ++operationsOrderSeq,
        reason: rec.lastError ?? 'Lượt check-in từ phiên trước chưa rõ kết quả; vui lòng tải lại danh sách để đối soát.',
      };
    }
  }
  if (Object.keys(nextUncertainCheckins).length > 0) {
    useOperationsIntentStore.setState(s => ({
      uncertainCheckins: { ...nextUncertainCheckins, ...s.uncertainCheckins },
    }));
  }
  return unresolved;
}
