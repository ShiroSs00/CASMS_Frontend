import { ApiError, getApiUrl } from '@/lib/api';
import { useAuth } from '@/features/auth/session-store';
import type { HumanRole } from '@/features/auth/session-model';
import { usePosDeviceStore } from '@/features/pos-clean-core/device-credential-store';
import { validateOpaqueQrToken, validateServiceUsageItems, type UsageItemInput } from '@/features/pos-clean-core/pos-device-api';

import { generateSecureUuidV4, sha256Hex } from './crypto-vault';
import type { PersistedOfflineSessionBundle } from './offline-session-api';
import type { SnapshotOffering, SnapshotPassengerEntry } from './offline-snapshot-verifier';
import {
  advanceClockHighWaterMarkMs,
  createDurableJournalRecord,
  getJournalRecordById,
  listScopedJournalRecords,
  readClockHighWaterMarkMs,
  type JournalRecord,
} from './transaction-journal';
import { resolveCanonicalVerifiedBundle } from './offline-session-api';

const FUTURE_SKEW_MS = 30_000;
const ROLLBACK_TOLERANCE_MS = 60_000;

let clockHighWaterMarkMs = 0;

export function __resetCaptureClockHighWaterMarkForTest(): void {
  clockHighWaterMarkMs = 0;
}

export type OfflineEventType = 'SERVICE_USAGE' | 'ACTIVITY_ATTENDANCE' | 'CHECK_IN';

/** Exact match: TripOpsDtos.OfflineEventEnvelope */
export type OfflineEventEnvelope = {
  clientEventId: string;
  eventType: OfflineEventType;
  occurredAt: string;
  cruiseOfferingId: string | null;
  offeringWindowId: string | null;
  bookingPassengerId: string | null;
  qrToken: string | null;
  items: UsageItemInput[] | null;
  note: string | null;
};

/**
 * G3: Strict actor-to-offline-event permission matrix.
 */
export function isOfflineEventAllowedForActor(
  actorType: 'DEVICE' | 'HUMAN',
  humanRole: HumanRole | null | undefined,
  eventType: OfflineEventType,
): boolean {
  if (actorType === 'DEVICE') {
    return eventType === 'SERVICE_USAGE';
  }
  if (humanRole === 'OPERATIONS_MANAGER') {
    return eventType === 'CHECK_IN' || eventType === 'ACTIVITY_ATTENDANCE';
  }
  if (humanRole === 'ACTIVITY_SERVICE_MANAGER') {
    return eventType === 'ACTIVITY_ATTENDANCE';
  }
  return false;
}

/**
 * FIX-09 (D01): Validates LIVE local POS device authority before & after durable capture.
 * Never authorizes capture solely because a caller passed a bundle object.
 */
function assertLiveDeviceCaptureAuthority(bundle: PersistedOfflineSessionBundle, nowMs: number): void {
  const configuredApiUrl = getApiUrl();
  if (bundle.principalType !== 'DEVICE' || bundle.apiUrl !== configuredApiUrl) {
    throw new ApiError('Gói phiên ngoại tuyến không khớp môi trường máy chủ hoặc loại thiết bị.', 403, 'BUNDLE_SCOPE_MISMATCH');
  }
  const devState = usePosDeviceStore.getState();
  const cred = devState.credential;
  if (devState.status !== 'paired' || !cred || cred.expiresAtMs <= nowMs) {
    throw new ApiError('Thiết bị POS chưa ghép nối hoặc khóa thiết bị đã hết hạn; không thể ghi nhận ngoại tuyến.', 401, 'DEVICE_NOT_AUTHORIZED');
  }
  if (
    cred.apiUrl !== configuredApiUrl
    || cred.deviceId.toLowerCase() !== bundle.principalId.toLowerCase()
    || (bundle.snapshot.metadata.deviceId ?? '').toLowerCase() !== cred.deviceId.toLowerCase()
    || bundle.snapshot.metadata.shipId.toLowerCase() !== cred.shipId.toLowerCase()
    || (cred.cruiseId && cred.cruiseId.toLowerCase() !== bundle.session.cruiseId.toLowerCase())
  ) {
    throw new ApiError('Thiết bị POS hiện tại không khớp phạm vi phiên ngoại tuyến đã ký.', 403, 'DEVICE_SCOPE_MISMATCH');
  }
  if (!bundle.snapshot.metadata.posPlacementId || !bundle.snapshot.payload.shipAreaId) {
    throw new ApiError('Snapshot thiết bị POS thiếu thông tin vị trí đặt máy hoặc khu vực tàu.', 409, 'MISSING_POS_PLACEMENT');
  }
}

/**
 * FIX-09 (D01): Validates LIVE human operational authority before & after durable capture.
 * Never trusts caller-supplied humanRole alone — derives authority from live verified session.
 */
function assertLiveHumanCaptureAuthority(
  bundle: PersistedOfflineSessionBundle,
  eventType: 'ACTIVITY_ATTENDANCE' | 'CHECK_IN',
  nowMs: number,
  callerRole?: HumanRole,
): HumanRole {
  const configuredApiUrl = getApiUrl();
  if (bundle.principalType !== 'HUMAN' || bundle.apiUrl !== configuredApiUrl) {
    throw new ApiError('Gói phiên ngoại tuyến không khớp môi trường máy chủ hoặc loại tài khoản.', 403, 'BUNDLE_SCOPE_MISMATCH');
  }
  const auth = useAuth.getState();
  // MOB07-R02: Allow offline capture under EITHER LIVE_VERIFIED OR OFFLINE_RESUMED_VALID human authority.
  const activeSession =
    auth.status === 'authenticated' && auth.session && auth.session.expiresAt > nowMs
      ? auth.session
      : auth.mode === 'offline'
          && auth.offlineAuthority?.state === 'OFFLINE_RESUMED_VALID'
          && auth.offlineResumedSession
          && auth.offlineResumedSession.expiresAt > nowMs
        ? auth.offlineResumedSession
        : null;
  if (!activeSession) {
    throw new ApiError('Phiên đăng nhập vận hành đã hết hạn hoặc đã đăng xuất; không thể ghi nhận ngoại tuyến.', 401, 'HUMAN_NOT_AUTHORIZED');
  }
  if (
    activeSession.user.id.toLowerCase() !== bundle.principalId.toLowerCase()
    || (bundle.snapshot.metadata.actorUserId ?? '').toLowerCase() !== activeSession.user.id.toLowerCase()
  ) {
    throw new ApiError('Tài khoản hiện tại không khớp chủ sở hữu phiên ngoại tuyến đã ký.', 403, 'HUMAN_SCOPE_MISMATCH');
  }
  if (callerRole && callerRole !== activeSession.user.role) {
    throw new ApiError('Vai trò yêu cầu không khớp vai trò đã xác thực của phiên hiện tại.', 403, 'ROLE_MISMATCH');
  }
  if (!isOfflineEventAllowedForActor('HUMAN', activeSession.user.role, eventType)) {
    throw new ApiError('Vai trò hiện tại không có quyền thực hiện nghiệp vụ ngoại tuyến này.', 403, 'FORBIDDEN');
  }
  return activeSession.user.role;
}

async function validateCaptureTimestamp(
  bundle: PersistedOfflineSessionBundle,
  occurredAtIso: string,
  nowMs: number,
): Promise<void> {
  const occurredMs = Date.parse(occurredAtIso);
  if (!Number.isFinite(occurredMs)) {
    throw new ApiError('Thời điểm ghi nhận sự kiện không hợp lệ.', 400, 'INVALID_TIMESTAMP');
  }
  if (occurredMs > nowMs + FUTURE_SKEW_MS) {
    throw new ApiError('Thời điểm ghi nhận nằm ở tương lai vượt ngưỡng cho phép.', 400, 'FUTURE_TIMESTAMP');
  }
  // MOB062-F02 (T19): Load durable clock high-water mark from encrypted SQLite so app restart NEVER resets rollback detection.
  const persistedHwm = await readClockHighWaterMarkMs(bundle.apiUrl);
  const effectiveHwm = Math.max(clockHighWaterMarkMs, persistedHwm);
  if (effectiveHwm > 0 && occurredMs < effectiveHwm - ROLLBACK_TOLERANCE_MS) {
    throw new ApiError('Phát hiện đồng hồ thiết bị bị lùi bất thường; tạm khóa ghi nhận ngoại tuyến.', 409, 'CLOCK_ROLLBACK_DETECTED');
  }
  const validFromMs = Date.parse(bundle.snapshot.metadata.captureValidFrom);
  const validUntilMs = Date.parse(bundle.snapshot.metadata.captureValidUntil);
  if (nowMs < validFromMs || occurredMs < validFromMs) {
    throw new ApiError('Chưa đến thời điểm bắt đầu hiệu lực ghi nhận ngoại tuyến.', 409, 'CAPTURE_NOT_YET_VALID');
  }
  if (nowMs > validUntilMs || occurredMs > validUntilMs) {
    throw new ApiError('Phiên ghi nhận ngoại tuyến đã hết hạn; các bản ghi cũ vẫn được giữ để đồng bộ.', 409, 'CAPTURE_WINDOW_EXPIRED');
  }
  if (occurredMs > effectiveHwm) {
    clockHighWaterMarkMs = await advanceClockHighWaterMarkMs(bundle.apiUrl, occurredMs);
  }
}

async function verifyCheckinDependencyForPassenger(
  bundle: PersistedOfflineSessionBundle,
  pendingCheckinLocalTxId: string | null | undefined,
  bookingPassengerId: string,
): Promise<string> {
  if (!pendingCheckinLocalTxId) {
    throw new ApiError('Hành khách chưa check-in trong snapshot và chưa có bản ghi check-in phụ thuộc hợp lệ.', 409, 'CHECKIN_REQUIRED');
  }
  const depRec = await getJournalRecordById(pendingCheckinLocalTxId);
  const depPaxId =
    typeof depRec?.payload?.bookingPassengerId === 'string'
      ? depRec.payload.bookingPassengerId
      : (depRec?.payload?.envelope as OfflineEventEnvelope | undefined)?.bookingPassengerId ?? null;
  if (
    !depRec
    || (depRec.operationKind !== 'OFFLINE_CHECK_IN' && depRec.operationKind !== 'ONLINE_CHECK_IN')
    || depRec.apiUrl !== bundle.apiUrl
    || depRec.cruiseId.toLowerCase() !== bundle.session.cruiseId.toLowerCase()
    || !depPaxId
    || depPaxId.toLowerCase() !== bookingPassengerId.toLowerCase()
  ) {
    throw new ApiError('Bản ghi check-in phụ thuộc không khớp loại nghiệp vụ, chuyến đi hoặc hành khách.', 409, 'INVALID_CHECKIN_DEPENDENCY');
  }
  return depRec.localTxId;
}

function findVerifiedQrPassenger(
  bundle: PersistedOfflineSessionBundle,
  qrToken: string,
  occurredAtMs: number,
): SnapshotPassengerEntry {
  const cleanQr = validateOpaqueQrToken(qrToken);
  const hash = sha256Hex(cleanQr);
  const pax = bundle.snapshot.payload.passengers.find(
    p => typeof p.qrTokenHash === 'string' && p.qrTokenHash.toLowerCase() === hash,
  );
  if (!pax) {
    throw new ApiError('Mã QR không khớp với hành khách nào trong snapshot đã xác minh.', 401, 'QR_NOT_IN_SNAPSHOT');
  }
  if (pax.qrIssuedAt && occurredAtMs < Date.parse(pax.qrIssuedAt)) {
    throw new ApiError('Mã QR chưa có hiệu lực tại thời điểm ghi nhận.', 401, 'QR_NOT_YET_ISSUED');
  }
  // FIX-09: Exclusive QR expiry boundary matching Backend (!occurredAt.isBefore(expiresAt) => expired).
  if (pax.qrExpiresAt && occurredAtMs >= Date.parse(pax.qrExpiresAt)) {
    throw new ApiError('Mã QR hành khách đã hết hạn.', 401, 'QR_EXPIRED');
  }
  return pax;
}

export type VerifiedQrSnapshotPreview =
  | {
      status: 'MATCHED';
      displayInitials: string;
      checkinStatus: string;
      offeringEligible: boolean | null;
      snapshotVersion: number;
      verifiedAtMs: number;
    }
  | {
      status: 'EXPIRED' | 'NOT_YET_ISSUED' | 'NOT_FOUND' | 'SNAPSHOT_UNAVAILABLE' | 'SNAPSHOT_EXPIRED';
      snapshotVersion: number | null;
    };

/**
 * V5.0 F05: Pure, read-only local QR preview against an already-verified offline snapshot.
 * - Zero journal writes, zero state mutation, zero clock-watermark updates.
 * - Never returns raw QR tokens, hashes, or PII (only snapshot displayInitials, checkinStatus, and eligibility).
 * - Non-authoritative: server remains source of truth upon online submission.
 */
export function previewVerifiedQrFromSnapshot(input: {
  bundle: PersistedOfflineSessionBundle | null | undefined;
  qrToken: string;
  cruiseOfferingId?: string | null;
  nowMs?: number;
}): VerifiedQrSnapshotPreview {
  const { bundle, qrToken, cruiseOfferingId } = input;
  const nowMs = input.nowMs ?? Date.now();
  if (!bundle || !bundle.session || !bundle.snapshot?.payload) {
    return { status: 'SNAPSHOT_UNAVAILABLE', snapshotVersion: null };
  }
  const captureValidUntilMs = Date.parse(bundle.session.captureValidUntil);
  if (!Number.isFinite(captureValidUntilMs) || nowMs >= captureValidUntilMs) {
    return { status: 'SNAPSHOT_EXPIRED', snapshotVersion: bundle.session.snapshotVersion };
  }
  try {
    const pax = findVerifiedQrPassenger(bundle, qrToken, nowMs);
    const trimmedOfferingId = cruiseOfferingId?.trim().toLowerCase() ?? '';
    const offeringEligible = trimmedOfferingId
      ? pax.eligibleCruiseOfferingIds.some(id => id.toLowerCase() === trimmedOfferingId)
      : null;
    return {
      status: 'MATCHED',
      displayInitials: pax.displayInitials,
      checkinStatus: pax.checkinStatus,
      offeringEligible,
      snapshotVersion: bundle.session.snapshotVersion,
      verifiedAtMs: bundle.snapshot.verifiedAtMs,
    };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === 'QR_EXPIRED') {
        return { status: 'EXPIRED', snapshotVersion: bundle.session.snapshotVersion };
      }
      if (error.code === 'QR_NOT_YET_ISSUED') {
        return { status: 'NOT_YET_ISSUED', snapshotVersion: bundle.session.snapshotVersion };
      }
    }
    return { status: 'NOT_FOUND', snapshotVersion: bundle.session.snapshotVersion };
  }
}

export type PosCatalogReadiness = {
  status: 'NO_CATALOG' | 'SCOPE_MISMATCH' | 'EXPIRED' | 'EMPTY_OFFERINGS' | 'READY';
  usableForNewCapture: boolean;
  label: string;
  tone: 'success' | 'warning' | 'error';
  detail: string | null;
};

/**
 * V5.1 R04: Strict scope + freshness evaluator for a persisted POS offline catalog bundle.
 * Fail-closed on missing/malformed timestamps or any apiUrl/device/ship/cruise mismatch.
 */
export function evaluatePosCatalogReadiness(input: {
  bundle: PersistedOfflineSessionBundle | null | undefined;
  credential: {
    deviceId: string;
    shipId: string;
    cruiseId: string | null;
  } | null | undefined;
  apiUrl: string;
  nowMs?: number;
}): PosCatalogReadiness {
  const { bundle, credential, apiUrl } = input;
  const nowMs = input.nowMs ?? Date.now();
  if (!bundle || !bundle.session || !bundle.snapshot?.payload) {
    return {
      status: 'NO_CATALOG',
      usableForNewCapture: false,
      label: 'Chưa tải danh mục',
      tone: 'warning',
      detail: null,
    };
  }
  if (
    !credential
    || !credential.cruiseId
    || bundle.apiUrl !== apiUrl
    || bundle.principalType !== 'DEVICE'
    || bundle.principalId.toLowerCase() !== credential.deviceId.toLowerCase()
    || bundle.session.cruiseId.toLowerCase() !== credential.cruiseId.toLowerCase()
    || bundle.snapshot.payload.cruiseId.toLowerCase() !== credential.cruiseId.toLowerCase()
    || bundle.snapshot.payload.shipId.toLowerCase() !== credential.shipId.toLowerCase()
  ) {
    return {
      status: 'SCOPE_MISMATCH',
      usableForNewCapture: false,
      label: 'Danh mục lệch phạm vi',
      tone: 'error',
      detail: 'Danh mục hiện tại không khớp thiết bị, tàu hoặc chuyến đi đang hoạt động. Hãy tải lại danh mục.',
    };
  }
  const validUntilMs = Date.parse(bundle.session.captureValidUntil);
  if (!Number.isFinite(validUntilMs) || nowMs >= validUntilMs) {
    return {
      status: 'EXPIRED',
      usableForNewCapture: false,
      label: `Danh mục hết hạn v${bundle.session.snapshotVersion}`,
      tone: 'warning',
      detail: 'Snapshot danh mục đã hết hạn ghi nhận. Hãy kết nối mạng và tải lại danh mục mới.',
    };
  }
  if (bundle.snapshot.payload.offerings.length === 0) {
    return {
      status: 'EMPTY_OFFERINGS',
      usableForNewCapture: false,
      label: `Danh mục rỗng v${bundle.session.snapshotVersion}`,
      tone: 'warning',
      detail: 'Snapshot đã xác minh nhưng chưa có dịch vụ nào được cấp phép cho quầy POS này.',
    };
  }
  return {
    status: 'READY',
    usableForNewCapture: true,
    label: `Danh mục sẵn sàng v${bundle.session.snapshotVersion}`,
    tone: 'success',
    detail: null,
  };
}

function findSnapshotOffering(bundle: PersistedOfflineSessionBundle, cruiseOfferingId: string): SnapshotOffering {
  const off = bundle.snapshot.payload.offerings.find(
    o => o.cruiseOfferingId.toLowerCase() === cruiseOfferingId.trim().toLowerCase(),
  );
  if (!off) {
    throw new ApiError('Dịch vụ hoặc hoạt động không nằm trong phạm vi snapshot được cấp phép.', 403, 'OFFERING_NOT_IN_SNAPSHOT');
  }
  return off;
}

/**
 * G3.1 + FIX-09 (D01) + FIX-10: Offline POS Service Usage capture (DEVICE ONLY, live authority required).
 */
export async function captureOfflineServiceUsage(input: {
  bundle: PersistedOfflineSessionBundle;
  cruiseOfferingId: string;
  qrToken: string;
  items?: UsageItemInput[];
  note?: string | null;
  pendingCheckinLocalTxId?: string | null;
  occurredAt?: string;
  nowMs?: number;
}): Promise<JournalRecord> {
  const nowMs = input.nowMs ?? Date.now();
  // MOB07-R01: Always resolve and use the canonical persisted bundle from encrypted SQLite.
  const bundle = await resolveCanonicalVerifiedBundle(input.bundle);
  assertLiveDeviceCaptureAuthority(bundle, nowMs);

  const occurredAt = input.occurredAt ?? new Date(nowMs).toISOString();
  await validateCaptureTimestamp(bundle, occurredAt, nowMs);

  const offering = findSnapshotOffering(bundle, input.cruiseOfferingId);
  if (offering.locationType.toUpperCase() !== 'ONBOARD') {
    throw new ApiError('Thiết bị POS chỉ được ghi nhận dịch vụ trên tàu (ONBOARD).', 403, 'OFFERING_NOT_ONBOARD');
  }
  if (
    !offering.shipAreaId
    || offering.shipAreaId.toLowerCase() !== bundle.snapshot.payload.shipAreaId!.toLowerCase()
  ) {
    throw new ApiError('Dịch vụ không thuộc khu vực đặt máy POS đã xác minh.', 403, 'POS_AREA_MISMATCH');
  }

  const items = validateServiceUsageItems(input.items ?? []);
  // V5.1 R01: Match Backend OfflineSyncService/TripOperationsService — non-empty menuId requires >= 1 enabled product BEFORE journal write.
  const hasMenu = typeof offering.menuId === 'string' && offering.menuId.trim().length > 0;
  if (hasMenu && items.length === 0) {
    throw new ApiError(
      'Dịch vụ có thực đơn bắt buộc phải chọn ít nhất một món khả dụng.',
      400,
      'MENU_ITEM_REQUIRED',
    );
  }
  if (items.length > 0) {
    const enabledProducts = new Set(
      offering.menuItems.filter(m => m.enabled).map(m => m.productId.toLowerCase()),
    );
    for (const item of items) {
      if (!enabledProducts.has(item.productId.toLowerCase())) {
        throw new ApiError('Sản phẩm không thuộc thực đơn hợp lệ của dịch vụ trong snapshot.', 422, 'PRODUCT_NOT_IN_MENU');
      }
    }
  }

  const pax = findVerifiedQrPassenger(bundle, input.qrToken, Date.parse(occurredAt));
  const entitled = pax.eligibleCruiseOfferingIds.some(
    id => id.toLowerCase() === offering.cruiseOfferingId.toLowerCase(),
  );
  if (!entitled) {
    throw new ApiError('Hành khách không có quyền lợi cho dịch vụ này trong snapshot.', 403, 'NOT_ENTITLED_IN_SNAPSHOT');
  }

  const isCheckedInInSnapshot = pax.checkinStatus.trim().toUpperCase() === 'CHECKED_IN';
  let verifiedCheckinTxId: string | null = null;
  if (!isCheckedInInSnapshot) {
    verifiedCheckinTxId = await verifyCheckinDependencyForPassenger(
      bundle,
      input.pendingCheckinLocalTxId,
      pax.bookingPassengerId,
    );
  }

  const clientEventId = generateSecureUuidV4();
  const envelope: OfflineEventEnvelope = {
    clientEventId,
    eventType: 'SERVICE_USAGE',
    occurredAt,
    cruiseOfferingId: offering.cruiseOfferingId,
    offeringWindowId: null,
    bookingPassengerId: null,
    qrToken: input.qrToken.trim(),
    items,
    note: input.note?.trim() ? input.note.trim().slice(0, 500) : null,
  };

  const committed = await createDurableJournalRecord({
    clientEventId,
    apiUrl: bundle.apiUrl,
    principalType: 'DEVICE',
    principalId: bundle.principalId,
    cruiseId: bundle.session.cruiseId,
    shipId: bundle.snapshot.metadata.shipId,
    operationKind: 'OFFLINE_SERVICE_USAGE',
    initialState: 'READY',
    capturedAt: occurredAt,
    payload: {
      envelope,
      bookingPassengerId: pax.bookingPassengerId,
      pendingCheckinDependency: !isCheckedInInSnapshot,
      pendingCheckinLocalTxId: verifiedCheckinTxId,
      passengerInitials: pax.displayInitials,
    },
    offlineSessionId: bundle.session.sessionId,
    offlineSnapshotId: bundle.snapshot.metadata.snapshotId,
    conflictGuard: { kind: 'SERVICE_USAGE', cruiseOfferingId: offering.cruiseOfferingId },
  });

  // Reverify authority after durable write (record stays preserved if authority changed mid-commit).
  assertLiveDeviceCaptureAuthority(bundle, nowMs);
  return committed;
}

/**
 * G3.2 + FIX-09 (D01): Offline Activity Attendance capture (live human authority required).
 */
export async function captureOfflineAttendance(input: {
  bundle: PersistedOfflineSessionBundle;
  humanRole?: HumanRole;
  cruiseOfferingId: string;
  offeringWindowId: string;
  qrToken: string;
  note?: string | null;
  pendingCheckinLocalTxId?: string | null;
  occurredAt?: string;
  nowMs?: number;
}): Promise<JournalRecord> {
  const nowMs = input.nowMs ?? Date.now();
  const bundle = await resolveCanonicalVerifiedBundle(input.bundle);
  assertLiveHumanCaptureAuthority(bundle, 'ACTIVITY_ATTENDANCE', nowMs, input.humanRole);

  const occurredAt = input.occurredAt ?? new Date(nowMs).toISOString();
  await validateCaptureTimestamp(bundle, occurredAt, nowMs);

  const offering = findSnapshotOffering(bundle, input.cruiseOfferingId);
  const win = offering.windows.find(
    w => w.windowId.toLowerCase() === input.offeringWindowId.trim().toLowerCase(),
  );
  if (!win) {
    throw new ApiError('Khung giờ hoạt động không nằm trong snapshot đã xác minh.', 404, 'WINDOW_NOT_IN_SNAPSHOT');
  }
  const occurredMs = Date.parse(occurredAt);
  if (occurredMs < Date.parse(win.startsAt) || occurredMs > Date.parse(win.endsAt)) {
    throw new ApiError('Thời điểm điểm danh nằm ngoài khung giờ hoạt động.', 422, 'OUTSIDE_ACTIVITY_WINDOW');
  }

  const pax = findVerifiedQrPassenger(bundle, input.qrToken, occurredMs);
  const entitled = pax.eligibleCruiseOfferingIds.some(
    id => id.toLowerCase() === offering.cruiseOfferingId.toLowerCase(),
  );
  if (!entitled) {
    throw new ApiError('Hành khách không đủ quyền lợi cho hoạt động này trong snapshot.', 403, 'NOT_ENTITLED_IN_SNAPSHOT');
  }
  const isCheckedInInSnapshot = pax.checkinStatus.trim().toUpperCase() === 'CHECKED_IN';
  let verifiedCheckinTxId: string | null = null;
  if (!isCheckedInInSnapshot) {
    verifiedCheckinTxId = await verifyCheckinDependencyForPassenger(
      bundle,
      input.pendingCheckinLocalTxId,
      pax.bookingPassengerId,
    );
  }

  const clientEventId = generateSecureUuidV4();
  const envelope: OfflineEventEnvelope = {
    clientEventId,
    eventType: 'ACTIVITY_ATTENDANCE',
    occurredAt,
    cruiseOfferingId: offering.cruiseOfferingId,
    offeringWindowId: win.windowId,
    bookingPassengerId: null,
    qrToken: input.qrToken.trim(),
    items: null,
    note: input.note?.trim() ? input.note.trim().slice(0, 500) : null,
  };

  const committed = await createDurableJournalRecord({
    clientEventId,
    apiUrl: bundle.apiUrl,
    principalType: 'HUMAN',
    principalId: bundle.principalId,
    cruiseId: bundle.session.cruiseId,
    shipId: bundle.snapshot.metadata.shipId,
    operationKind: 'OFFLINE_ATTENDANCE',
    initialState: 'READY',
    capturedAt: occurredAt,
    payload: {
      envelope,
      bookingPassengerId: pax.bookingPassengerId,
      pendingCheckinDependency: !isCheckedInInSnapshot,
      pendingCheckinLocalTxId: verifiedCheckinTxId,
      passengerInitials: pax.displayInitials,
    },
    offlineSessionId: bundle.session.sessionId,
    offlineSnapshotId: bundle.snapshot.metadata.snapshotId,
    conflictGuard: { kind: 'ATTENDANCE', cruiseOfferingId: offering.cruiseOfferingId, offeringWindowId: win.windowId },
  });

  assertLiveHumanCaptureAuthority(bundle, 'ACTIVITY_ATTENDANCE', nowMs, input.humanRole);
  return committed;
}

/**
 * G3.3 + FIX-09 (D01) + FIX-10: Offline Check-in capture (OPERATIONS_MANAGER ONLY, no duplicate unresolved check-in).
 */
export async function captureOfflineCheckIn(input: {
  bundle: PersistedOfflineSessionBundle;
  humanRole?: HumanRole;
  bookingPassengerId: string;
  note?: string | null;
  occurredAt?: string;
  nowMs?: number;
}): Promise<JournalRecord> {
  const nowMs = input.nowMs ?? Date.now();
  const bundle = await resolveCanonicalVerifiedBundle(input.bundle);
  assertLiveHumanCaptureAuthority(bundle, 'CHECK_IN', nowMs, input.humanRole);

  const occurredAt = input.occurredAt ?? new Date(nowMs).toISOString();
  await validateCaptureTimestamp(bundle, occurredAt, nowMs);

  const pax = bundle.snapshot.payload.passengers.find(
    p => p.bookingPassengerId.toLowerCase() === input.bookingPassengerId.trim().toLowerCase(),
  );
  if (!pax) {
    throw new ApiError('Hành khách không có trong snapshot chuyến đi.', 404, 'PASSENGER_NOT_IN_SNAPSHOT');
  }
  if (pax.checkinStatus.trim().toUpperCase() === 'CHECKED_IN') {
    throw new ApiError('Hành khách đã được check-in trong snapshot.', 409, 'ALREADY_CHECKED_IN');
  }

  // FIX-10: Prevent duplicate offline check-in for the same passenger & cruise when an unresolved check-in already exists.
  const existing = await listScopedJournalRecords({
    apiUrl: bundle.apiUrl,
    principalType: 'HUMAN',
    principalId: bundle.principalId,
    cruiseId: bundle.session.cruiseId,
  });
  const dup = existing.find(
    r =>
      r.operationKind === 'OFFLINE_CHECK_IN'
      && (r.state === 'READY' || r.state === 'SENDING' || r.state === 'UNCERTAIN' || r.state === 'CONFIRMED')
      && (r.payload.envelope as OfflineEventEnvelope | undefined)?.bookingPassengerId?.toLowerCase() === pax.bookingPassengerId.toLowerCase(),
  );
  if (dup) {
    throw new ApiError('Đã tồn tại bản ghi check-in ngoại tuyến cho hành khách này trên chuyến đi.', 409, 'DUPLICATE_OFFLINE_CHECKIN');
  }

  const clientEventId = generateSecureUuidV4();
  const envelope: OfflineEventEnvelope = {
    clientEventId,
    eventType: 'CHECK_IN',
    occurredAt,
    cruiseOfferingId: null,
    offeringWindowId: null,
    bookingPassengerId: pax.bookingPassengerId,
    qrToken: null,
    items: null,
    note: input.note?.trim() ? input.note.trim().slice(0, 500) : null,
  };

  const committed = await createDurableJournalRecord({
    clientEventId,
    apiUrl: bundle.apiUrl,
    principalType: 'HUMAN',
    principalId: bundle.principalId,
    cruiseId: bundle.session.cruiseId,
    shipId: bundle.snapshot.metadata.shipId,
    operationKind: 'OFFLINE_CHECK_IN',
    initialState: 'READY',
    capturedAt: occurredAt,
    payload: {
      envelope,
      bookingPassengerId: pax.bookingPassengerId,
      authoritativeCheckedIn: false,
      passengerInitials: pax.displayInitials,
    },
    offlineSessionId: bundle.session.sessionId,
    offlineSnapshotId: bundle.snapshot.metadata.snapshotId,
    conflictGuard: { kind: 'CHECK_IN', bookingPassengerId: pax.bookingPassengerId },
  });

  assertLiveHumanCaptureAuthority(bundle, 'CHECK_IN', nowMs, input.humanRole);
  return committed;
}
