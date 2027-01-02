import { create } from 'zustand';
import { api, ApiError, getApiUrl } from '@/lib/api';
import { registerSessionCleanup, useAuth } from '@/features/auth/session-store';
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
  posDeviceActions,
  registerPosDeviceCleanup,
  usePosDeviceStore,
} from './device-credential-store';

import { isObject, isTrimmedUuid as isUuid } from '@/lib/validators';

const OPAQUE_QR_PATTERN = /^[A-Za-z0-9._-]{4,256}$/;
const ISO_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/** FIX-R06 (A09): Strict opaque QR validation (rejects URLs, whitespace, schemes, empty/oversized input). */
export function validateOpaqueQrToken(raw: string): string {
  const qr = typeof raw === 'string' ? raw.trim() : '';
  if (!qr || qr.includes('://') || qr.includes('/') || !OPAQUE_QR_PATTERN.test(qr)) {
    throw new ApiError('Mã QR hành khách không đúng định dạng hợp lệ.', 400, 'INVALID_QR_TOKEN');
  }
  return qr;
}

/** FIX-R06 (A09): Strict ISO-8601 timestamp validation. */
export function validateIsoTimestamp(ts: string, label = 'thời gian'): string {
  const clean = typeof ts === 'string' ? ts.trim() : '';
  if (!ISO_TIMESTAMP_PATTERN.test(clean) || !Number.isFinite(Date.parse(clean))) {
    throw new ApiError(`Giá trị ${label} không đúng định dạng ISO-8601 hợp lệ.`, 400, 'INVALID_TIMESTAMP');
  }
  return clean;
}

/** FIX-R06 + V5.3.1 R13: Parse strict positive integer quantity 1..100 (rejects leading zeros like "01", decimals, or silent defaults). */
export function parseStrictQuantity(raw: string): number {
  const clean = raw.trim();
  if (!/^[1-9]\d*$/.test(clean)) {
    throw new ApiError('Số lượng sản phẩm phải là số nguyên dương từ 1 đến 100 (không có số 0 đầu).', 400, 'INVALID_QUANTITY');
  }
  const n = Number(clean);
  if (!Number.isInteger(n) || n < 1 || n > 100) {
    throw new ApiError('Số lượng sản phẩm phải từ 1 đến 100.', 400, 'INVALID_QUANTITY');
  }
  return n;
}

/** Generate an RFC 4122 UUID v4 once per explicit operational intent. */
export function generateUuidV4(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// --- FIX-R02: Reusable Immutable Device Scope Snapshot ---
export type DeviceScopeSnapshot = {
  readonly apiUrl: string;
  readonly credentialId: string;
  readonly deviceId: string;
  readonly shipId: string;
  readonly generation: number;
  readonly cruiseId: string | null;
  readonly expiresAtMs: number;
};

export function captureLiveDeviceScope(nowMs = Date.now()): DeviceScopeSnapshot {
  const state = usePosDeviceStore.getState();
  const cred = state.credential;
  const liveApiUrl = getApiUrl();
  if (state.status !== 'paired' || !cred || cred.apiUrl !== liveApiUrl || cred.expiresAtMs <= nowMs) {
    if (cred && cred.expiresAtMs <= nowMs) {
      posDeviceActions.markExpired('Khóa thiết bị POS đã hết hạn. Vui lòng ghép nối lại.');
    }
    throw new ApiError('Thiết bị POS chưa được xác thực hoặc khóa đã hết hạn.', 401, 'DEVICE_UNAUTHORIZED');
  }
  return Object.freeze({
    apiUrl: cred.apiUrl,
    credentialId: cred.credentialId,
    deviceId: cred.deviceId,
    shipId: cred.shipId,
    generation: cred.generation,
    cruiseId: cred.cruiseId,
    expiresAtMs: cred.expiresAtMs,
  });
}

export function isLiveDeviceScope(snapshot: DeviceScopeSnapshot, nowMs = Date.now()): boolean {
  const state = usePosDeviceStore.getState();
  const cred = state.credential;
  return Boolean(
    state.status === 'paired'
      && cred
      && getApiUrl() === snapshot.apiUrl
      && cred.apiUrl === snapshot.apiUrl
      && cred.credentialId === snapshot.credentialId
      && cred.deviceId === snapshot.deviceId
      && cred.shipId === snapshot.shipId
      && cred.generation === snapshot.generation
      && cred.cruiseId === snapshot.cruiseId
      && cred.expiresAtMs > nowMs,
  );
}

// --- Exact Clean Core DTOs (TripOpsDtos.java) ---

export type UsageItemInput = {
  productId: string;
  quantity: number;
};

export type ServiceUsageRequest = {
  clientEventId: string;
  cruiseId: string;
  cruiseOfferingId: string;
  qrToken: string;
  occurredAt: string;
  items: UsageItemInput[];
};

export type ServiceUsageItemView = {
  productId: string;
  quantity: number;
};

export type ServiceUsageView = {
  id: string;
  clientEventId: string;
  cruiseId: string;
  bookingPassengerId: string;
  entitlementId: string;
  cruiseOfferingId: string;
  menuId: string | null;
  deviceId: string;
  posPlacementId: string;
  shipId: string;
  occurredAt: string;
  receivedAt: string;
  syncStatus: string;
  reversed: boolean;
  items: ServiceUsageItemView[];
};

export type UsageReversalRequest = {
  clientReversalId: string;
  reason: string;
};

export type UsageReversalView = {
  reversalId: string;
  usageEventId: string;
  clientReversalId: string;
  reason: string;
  reversedAt: string;
};

export type FrozenUsageIntent = {
  readonly request: Readonly<ServiceUsageRequest>;
  readonly scope: DeviceScopeSnapshot;
};

export type HumanReversalScope = {
  readonly apiUrl: string;
  readonly actorUserId: string;
  readonly signedInAt: number;
};

export type FrozenReversalIntent =
  | {
      readonly authMode: 'device';
      readonly usageId: string;
      readonly request: Readonly<UsageReversalRequest>;
      readonly principalKey: string;
      readonly deviceScope: DeviceScopeSnapshot;
    }
  | {
      readonly authMode: 'human';
      readonly usageId: string;
      readonly request: Readonly<UsageReversalRequest>;
      readonly principalKey: string;
      readonly humanScope: HumanReversalScope;
    };

export type IntentLifecycleState = 'pending' | 'confirmed' | 'uncertain' | 'rejected';

/** FIX-R04 (A07): Potentially committed outcomes MUST be classified as uncertain, never definitive rejection. */
export function isUncertainMutationError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  if (error.code === 'PRE_SEND_ABORTED') return false;
  return (
    error.status === 0
    || error.status >= 500
    || error.code === 'NETWORK_ERROR'
    || error.code === 'TIMEOUT'
    || error.code === 'ABORTED'
    || error.code === 'BODY_READ_FAILED'
    || error.code === 'CONTRACT_VIOLATION'
  );
}

/**
 * FIX-03 (B04): Monotonic logical state transition.
 * Once a logical transaction reaches `uncertain`, a later transport rejection (401/403/409)
 * MUST NOT downgrade it to `rejected`; it remains `uncertain` until authoritative confirmation.
 */
export function resolveMonotonicFailureState(
  previousState: IntentLifecycleState | undefined,
  error: unknown,
): IntentLifecycleState {
  if (previousState === 'uncertain') return 'uncertain';
  return isUncertainMutationError(error) ? 'uncertain' : 'rejected';
}
// --- FIX-02 (B03): Shared logical transaction coordinator locks (keyed by logical op, NOT clientEventId) ---
const activeMutationLocks = new Set<string>();

export function acquirePosMutationLock(lockKey: string): boolean {
  if (activeMutationLocks.has(lockKey)) return false;
  activeMutationLocks.add(lockKey);
  return true;
}

export function releasePosMutationLock(lockKey: string) {
  activeMutationLocks.delete(lockKey);
}

type UsageIntentEntry = {
  intent: FrozenUsageIntent;
  state: IntentLifecycleState;
  result: ServiceUsageView | null;
  error: string | null;
};

type ReversalIntentEntry = {
  intent: FrozenReversalIntent;
  state: IntentLifecycleState;
  result: UsageReversalView | null;
  error: string | null;
};

type PosIntentStoreState = {
  lastUsageIntent: UsageIntentEntry | null;
  /** C01: Retain all distinct usage intents by clientEventId so concurrent offerings never overwrite each other. */
  usageIntentsByEventId: Record<string, UsageIntentEntry>;
  lastDeviceReversal: ReversalIntentEntry | null;
  lastHumanReversal: ReversalIntentEntry | null;
  /** C02: Track reversals per usageId so an unresolved uncertain reversal blocks creating a new clientReversalId. */
  reversalsByUsageId: Record<string, ReversalIntentEntry>;
  confirmedUsages: ServiceUsageView[];
};

export const usePosIntentStore = create<PosIntentStoreState>(() => ({
  lastUsageIntent: null,
  usageIntentsByEventId: {},
  lastDeviceReversal: null,
  lastHumanReversal: null,
  reversalsByUsageId: {},
  confirmedUsages: [],
}));

export function clearDevicePosIntentStore() {
  usePosIntentStore.setState(s => ({
    lastUsageIntent: null,
    usageIntentsByEventId: {},
    lastDeviceReversal: null,
    reversalsByUsageId: Object.fromEntries(
      Object.entries(s.reversalsByUsageId).filter(([, v]) => v.intent.authMode !== 'device'),
    ),
    confirmedUsages: [],
  }));
}

registerPosDeviceCleanup(() => {
  clearDevicePosIntentStore();
});

registerSessionCleanup(async () => {
  usePosIntentStore.setState(s => ({
    lastHumanReversal: null,
    reversalsByUsageId: Object.fromEntries(
      Object.entries(s.reversalsByUsageId).filter(([, v]) => v.intent.authMode !== 'human'),
    ),
  }));
});

export function validateServiceUsageItems(items: UsageItemInput[]): UsageItemInput[] {
  if (!Array.isArray(items)) {
    throw new ApiError('Danh sách sản phẩm sử dụng không hợp lệ.', 400, 'INVALID_ITEMS');
  }
  const seen = new Set<string>();
  return items.map(item => {
    if (!isUuid(item.productId)) {
      throw new ApiError('Mã sản phẩm không hợp lệ.', 400, 'INVALID_PRODUCT_ID');
    }
    const normId = item.productId.trim().toLowerCase();
    if (seen.has(normId)) {
      throw new ApiError('Không được trùng lặp mã sản phẩm trong cùng một lần ghi nhận.', 400, 'DUPLICATE_PRODUCT_ID');
    }
    seen.add(normId);
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100) {
      throw new ApiError('Số lượng sản phẩm phải là số nguyên từ 1 đến 100.', 400, 'INVALID_QUANTITY');
    }
    return { productId: item.productId.trim(), quantity: item.quantity };
  });
}

export function validateServiceUsageView(
  raw: unknown,
  expected?: {
    clientEventId?: string;
    cruiseId?: string;
    cruiseOfferingId?: string;
    deviceId?: string;
    shipId?: string;
    items?: readonly UsageItemInput[];
  },
): ServiceUsageView {
  if (!isObject(raw)) throw new ApiError('Phản hồi ghi nhận dịch vụ không hợp lệ.', 502, 'CONTRACT_VIOLATION');
  if (
    !isUuid(raw.id)
    || !isUuid(raw.clientEventId)
    || !isUuid(raw.cruiseId)
    || !isUuid(raw.bookingPassengerId)
    || !isUuid(raw.entitlementId)
    || !isUuid(raw.cruiseOfferingId)
    || !isUuid(raw.deviceId)
    || !isUuid(raw.posPlacementId)
    || !isUuid(raw.shipId)
    || typeof raw.occurredAt !== 'string' || !Number.isFinite(Date.parse(raw.occurredAt))
    || typeof raw.receivedAt !== 'string' || !Number.isFinite(Date.parse(raw.receivedAt))
    || typeof raw.syncStatus !== 'string' || raw.syncStatus.trim().toUpperCase() !== 'ONLINE'
    || typeof raw.reversed !== 'boolean'
    || !Array.isArray(raw.items)
  ) {
    throw new ApiError('Phản hồi ghi nhận dịch vụ thiếu trường bắt buộc hoặc sai định dạng.', 502, 'CONTRACT_VIOLATION');
  }
  if (expected?.clientEventId && raw.clientEventId.toLowerCase() !== expected.clientEventId.toLowerCase()) {
    throw new ApiError('Phản hồi không khớp clientEventId đã gửi.', 502, 'CONTRACT_VIOLATION');
  }
  if (expected?.cruiseId && raw.cruiseId.toLowerCase() !== expected.cruiseId.toLowerCase()) {
    throw new ApiError('Phản hồi không khớp chuyến đi hiện tại.', 502, 'CONTRACT_VIOLATION');
  }
  if (expected?.cruiseOfferingId && raw.cruiseOfferingId.toLowerCase() !== expected.cruiseOfferingId.toLowerCase()) {
    throw new ApiError('Phản hồi không khớp dịch vụ đã chọn.', 502, 'CONTRACT_VIOLATION');
  }
  if (expected?.deviceId && raw.deviceId.toLowerCase() !== expected.deviceId.toLowerCase()) {
    throw new ApiError('Phản hồi không khớp thiết bị POS hiện tại.', 502, 'CONTRACT_VIOLATION');
  }
  if (expected?.shipId && raw.shipId.toLowerCase() !== expected.shipId.toLowerCase()) {
    throw new ApiError('Phản hồi không khớp tàu hiện tại.', 502, 'CONTRACT_VIOLATION');
  }

  // FIX-R06 (A08): Validate every item quantity >= 1..100 and exact productId/quantity match against intended payload.
  const actualMap = new Map<string, number>();
  for (const item of raw.items) {
    if (
      !isObject(item)
      || !isUuid(item.productId)
      || typeof item.quantity !== 'number'
      || !Number.isInteger(item.quantity)
      || item.quantity < 1
      || item.quantity > 100
    ) {
      throw new ApiError('Chi tiết sản phẩm hoặc số lượng trong phản hồi không hợp lệ.', 502, 'CONTRACT_VIOLATION');
    }
    const key = item.productId.toLowerCase();
    if (actualMap.has(key)) {
      throw new ApiError('Phản hồi chứa mã sản phẩm trùng lặp.', 502, 'CONTRACT_VIOLATION');
    }
    actualMap.set(key, item.quantity);
  }
  if (expected?.items) {
    if (actualMap.size !== expected.items.length) {
      throw new ApiError('Danh sách sản phẩm phản hồi không khớp với yêu cầu đã gửi.', 502, 'CONTRACT_VIOLATION');
    }
    for (const expItem of expected.items) {
      const actualQty = actualMap.get(expItem.productId.toLowerCase());
      if (actualQty !== expItem.quantity) {
        throw new ApiError('Mã sản phẩm hoặc số lượng phản hồi không khớp với yêu cầu đã gửi.', 502, 'CONTRACT_VIOLATION');
      }
    }
  }
  return raw as unknown as ServiceUsageView;
}

export function validateUsageReversalView(
  raw: unknown,
  expectedUsageId: string,
  expectedClientReversalId: string,
  expectedReason?: string,
): UsageReversalView {
  if (
    !isObject(raw)
    || !isUuid(raw.reversalId)
    || !isUuid(raw.usageEventId)
    || raw.usageEventId.toLowerCase() !== expectedUsageId.toLowerCase()
    || !isUuid(raw.clientReversalId)
    || raw.clientReversalId.toLowerCase() !== expectedClientReversalId.toLowerCase()
    || typeof raw.reason !== 'string'
    || (expectedReason !== undefined && raw.reason.trim() !== expectedReason.trim())
    || typeof raw.reversedAt !== 'string' || !Number.isFinite(Date.parse(raw.reversedAt))
  ) {
    throw new ApiError('Phản hồi hoàn tác sử dụng dịch vụ không hợp lệ.', 502, 'CONTRACT_VIOLATION');
  }
  return raw as unknown as UsageReversalView;
}

/**
 * FIX-R02 & FIX-R03: Dedicated Clean Core POS Device transport.
 * - Sends ONLY `X-Pos-Device-Token` header (never `Authorization` or `X-POS-Session`).
 * - Verifies immutable `DeviceScopeSnapshot` BEFORE fetch, AFTER headers, and AFTER reading body.
 * - Does NOT automatically mark device EXPIRED on ambiguous HTTP 401 (A13: BE returns 401 for both
 *   invalid device token AND invalid passenger QR).
 */
export async function deviceRequest<T>(
  path: string,
  options: {
    method: 'POST' | 'GET';
    body?: unknown;
    signal?: AbortSignal;
    fetchImpl?: typeof fetch;
    expectedScope?: DeviceScopeSnapshot;
  },
): Promise<T> {
  if (options.signal?.aborted) {
    throw new ApiError('Yêu cầu thiết bị POS đã bị hủy trước khi gửi.', 499, 'PRE_SEND_ABORTED');
  }
  const scope = options.expectedScope ?? captureLiveDeviceScope();
  if (!isLiveDeviceScope(scope)) {
    throw new ApiError('Ngữ cảnh thiết bị POS không còn hợp lệ hoặc đã hết hạn.', 401, 'DEVICE_SCOPE_CHANGED');
  }
  const cred = usePosDeviceStore.getState().credential!;
  const fetchFn = options.fetchImpl ?? fetch;

  let response: Response;
  try {
    response = await fetchFn(`${scope.apiUrl}${path}`, {
      method: options.method,
      headers: {
        'X-Pos-Device-Token': cred.deviceToken,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: 'no-store',
      redirect: 'error',
      signal: options.signal,
    });
  } catch (error) {
    if (options.signal?.aborted) {
      throw new ApiError('Yêu cầu thiết bị POS bị ngắt sau khi gửi; kết quả trên máy chủ chưa rõ.', 0, 'ABORTED');
    }
    throw new ApiError(
      error instanceof Error ? `Không thể kết nối máy chủ (${error.message}).` : 'Không thể kết nối máy chủ.',
      0,
      'NETWORK_ERROR',
    );
  }

  // Check #2: Immediately after headers arrive (fixes A03/A04 and C05 post-send abort).
  if (options.signal?.aborted) {
    throw new ApiError('Yêu cầu thiết bị POS bị hủy sau khi gửi; kết quả trên máy chủ chưa rõ.', 0, 'ABORTED');
  }
  if (!isLiveDeviceScope(scope)) {
    throw new ApiError('Trạng thái thiết bị POS đã thay đổi hoặc hết hạn trong lúc gửi yêu cầu.', 401, 'DEVICE_SCOPE_CHANGED');
  }

  let text: string;
  try {
    text = await response.text();
  } catch {
    throw new ApiError('Lỗi đọc nội dung phản hồi từ máy chủ.', 502, 'BODY_READ_FAILED');
  }

  // Check #3: Immediately after response body is read (fixes A05 and C05).
  if (options.signal?.aborted) {
    throw new ApiError('Yêu cầu thiết bị POS bị hủy trong lúc đọc phản hồi; kết quả trên máy chủ chưa rõ.', 0, 'ABORTED');
  }
  if (!isLiveDeviceScope(scope)) {
    throw new ApiError('Trạng thái thiết bị POS đã thay đổi trong lúc đọc phản hồi.', 401, 'DEVICE_SCOPE_CHANGED');
  }

  // FIX-R03 (A13): Do NOT auto-expire device on ambiguous HTTP 401 from service-usage.
  if (response.status === 401) {
    throw new ApiError(
      'Máy chủ từ chối xác thực (401): mã QR hành khách không hợp lệ/đã thu hồi hoặc khóa thiết bị POS cần được kiểm tra lại.',
      401,
      'AMBIGUOUS_AUTH_401',
    );
  }

  let parsedBody: unknown = null;
  if (text) {
    try {
      parsedBody = JSON.parse(text);
    } catch {
      if (response.ok) {
        throw new ApiError('Phản hồi máy chủ không phải JSON hợp lệ.', 502, 'CONTRACT_VIOLATION');
      }
    }
  }

  if (!response.ok) {
    const errRec = isObject(parsedBody) ? parsedBody : {};
    const msg = typeof errRec.message === 'string'
      ? errRec.message
      : typeof errRec.error === 'string'
        ? errRec.error
        : `Máy chủ trả về lỗi (${response.status}).`;
    const code = typeof errRec.code === 'string' ? errRec.code : `HTTP_${response.status}`;
    throw new ApiError(msg, response.status, code);
  }

  return parsedBody as T;
}

export function createServiceUsageIntent(input: {
  cruiseId: string;
  cruiseOfferingId: string;
  qrToken: string;
  items?: UsageItemInput[];
  occurredAt?: string;
}): FrozenUsageIntent {
  const scope = captureLiveDeviceScope();
  if (!isUuid(input.cruiseId) || !isUuid(input.cruiseOfferingId)) {
    throw new ApiError('Mã chuyến đi hoặc dịch vụ không hợp lệ.', 400, 'INVALID_ID');
  }
  const normalizedCruiseId = input.cruiseId.trim();
  // FIX-04 (B05): When device has a configured cruise context, reject any mismatched cruiseId.
  if (scope.cruiseId && scope.cruiseId.toLowerCase() !== normalizedCruiseId.toLowerCase()) {
    throw new ApiError('Chuyến đi không khớp với ngữ cảnh chuyến đi đã cấu hình trên thiết bị POS.', 403, 'CRUISE_SCOPE_MISMATCH');
  }
  const qr = validateOpaqueQrToken(input.qrToken);
  const occurredAt = validateIsoTimestamp(input.occurredAt ?? new Date().toISOString(), 'thời điểm ghi nhận');
  const items = validateServiceUsageItems(input.items ?? []);
  const request: ServiceUsageRequest = Object.freeze({
    clientEventId: generateUuidV4(),
    cruiseId: normalizedCruiseId,
    cruiseOfferingId: input.cruiseOfferingId.trim(),
    qrToken: qr,
    occurredAt,
    items: Object.freeze(items.map(i => Object.freeze({ ...i }))) as UsageItemInput[],
  });
  return Object.freeze({ request, scope });
}

export async function submitServiceUsageIntent(
  intent: FrozenUsageIntent,
  options?: { signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<ServiceUsageView> {
  if (!isLiveDeviceScope(intent.scope)) {
    throw new ApiError('Ngữ cảnh thiết bị POS đã thay đổi hoặc hết hạn; không thể gửi ý định cũ.', 401, 'DEVICE_SCOPE_CHANGED');
  }
  // FIX-04 (B05): Re-verify cruise scope before any network call.
  if (intent.scope.cruiseId && intent.scope.cruiseId.toLowerCase() !== intent.request.cruiseId.toLowerCase()) {
    throw new ApiError('Chuyến đi không khớp với ngữ cảnh thiết bị POS.', 403, 'CRUISE_SCOPE_MISMATCH');
  }
  // FIX-02 (B03) + C01: Block overwriting an unresolved uncertain intent for the SAME (device, cruise, offering),
  // while allowing distinct offerings to coexist as separate records in usageIntentsByEventId without overwriting each other!
  const storeSnap = usePosIntentStore.getState();
  const eventId = intent.request.clientEventId;

  if (options?.signal?.aborted) {
    const failedEntry: UsageIntentEntry = {
      intent,
      state: 'rejected',
      result: null,
      error: 'Yêu cầu ghi nhận dịch vụ đã bị hủy trước khi gửi.',
    };
    usePosIntentStore.setState(s => ({
      lastUsageIntent: failedEntry,
      usageIntentsByEventId: { ...s.usageIntentsByEventId, [eventId]: failedEntry },
    }));
    throw new ApiError('Yêu cầu ghi nhận dịch vụ đã bị hủy trước khi gửi.', 499, 'PRE_SEND_ABORTED');
  }

  // MOB062-F01 (E01): Durable journal is the primary source of truth.
  // 1) Ensure cold-restart recovery ran before allowing any mutation; fail closed if storage is unreadable.
  // 2) Block creating/submitting a new clientEventId for the same logical offering while ANY durable unresolved record exists.
  let priorDurableState: IntentLifecycleState | undefined = storeSnap.usageIntentsByEventId[eventId]?.state;
  try {
    await recoverInterruptedTransactions();
    const durableUnresolved = await listUnresolvedJournalRecords({
      apiUrl: intent.scope.apiUrl,
      principalType: 'DEVICE',
      principalId: intent.scope.deviceId,
      cruiseId: intent.request.cruiseId,
    });
    for (const rec of durableUnresolved) {
      if (rec.operationKind !== 'ONLINE_SERVICE_USAGE') continue;
      const recReq = (rec.payload?.request ?? null) as Partial<ServiceUsageRequest> | null;
      const recOfferingId = typeof recReq?.cruiseOfferingId === 'string' ? recReq.cruiseOfferingId : '';
      if (rec.clientEventId && rec.clientEventId.toLowerCase() === eventId.toLowerCase()) {
        if (rec.state === 'UNCERTAIN' || rec.state === 'RECONCILIATION_REQUIRED') {
          priorDurableState = 'uncertain';
        }
        continue;
      }
      if (recOfferingId.toLowerCase() === intent.request.cruiseOfferingId.toLowerCase()) {
        throw new ApiError(
          'Nhật ký bền vững đang có giao dịch ghi nhận dịch vụ chưa rõ kết quả cho dịch vụ này. Vui lòng gửi lại đúng mã giao dịch cũ hoặc đối soát trước khi tạo mới.',
          409,
          'UNRESOLVED_TRANSACTION_EXISTS',
        );
      }
    }
  } catch (guardErr) {
    if (guardErr instanceof ApiError) throw guardErr;
    throw new ApiError('Không thể đọc nhật ký giao dịch cục bộ; tạm khóa gửi giao dịch.', 500, 'STORAGE_UNAVAILABLE');
  }

  const sameOfferingUncertain = Object.values(storeSnap.usageIntentsByEventId).find(
    entry =>
      entry.state === 'uncertain'
      && entry.intent.scope.deviceId === intent.scope.deviceId
      && entry.intent.request.cruiseId.toLowerCase() === intent.request.cruiseId.toLowerCase()
      && entry.intent.request.cruiseOfferingId.toLowerCase() === intent.request.cruiseOfferingId.toLowerCase()
      && entry.intent.request.clientEventId !== intent.request.clientEventId,
  );
  if (sameOfferingUncertain) {
    throw new ApiError(
      'Đang có giao dịch ghi nhận dịch vụ chưa rõ kết quả cho dịch vụ này. Vui lòng gửi lại đúng giao dịch trước hoặc đối soát trước khi tạo mới.',
      409,
      'UNRESOLVED_TRANSACTION_EXISTS',
    );
  }
  // FIX-02 (B03): Shared logical lock keyed by backend + device + cruise + offering (NOT clientEventId).
  const lockKey = `usage:${intent.scope.apiUrl}:${intent.scope.deviceId}:${intent.request.cruiseId.toLowerCase()}:${intent.request.cruiseOfferingId.toLowerCase()}`;
  if (!acquirePosMutationLock(lockKey)) {
    throw new ApiError('Yêu cầu ghi nhận dịch vụ cho mục này đang được xử lý.', 409, 'MUTATION_IN_FLIGHT');
  }

  const priorLogicalState = priorDurableState;

  // FIX-03 (D02): Persist durable ONLINE_SERVICE_USAGE journal record BEFORE any network dispatch.
  // If durable persistence fails, ZERO network request is sent.
  let journalLocalTxId: string;
  try {
    const existingJournal = await findJournalRecordByClientEventId(eventId, 'ONLINE_SERVICE_USAGE', {
      apiUrl: intent.scope.apiUrl,
      principalType: 'DEVICE',
      principalId: intent.scope.deviceId,
    });
    if (existingJournal) {
      journalLocalTxId = existingJournal.localTxId;
      await updateDurableJournalRecord(journalLocalTxId, () => ({
        state: 'SENDING',
        appendAttempt: { attemptedAt: new Date().toISOString(), outcome: 'SENT' },
      }));
    } else {
      const created = await createDurableJournalRecord({
        clientEventId: eventId,
        apiUrl: intent.scope.apiUrl,
        principalType: 'DEVICE',
        principalId: intent.scope.deviceId,
        cruiseId: intent.request.cruiseId,
        shipId: intent.scope.shipId,
        operationKind: 'ONLINE_SERVICE_USAGE',
        initialState: 'SENDING',
        capturedAt: intent.request.occurredAt,
        payload: { request: intent.request },
        conflictGuard: { kind: 'SERVICE_USAGE', cruiseOfferingId: intent.request.cruiseOfferingId },
      });
      journalLocalTxId = created.localTxId;
    }
  } catch (storageError) {
    releasePosMutationLock(lockKey);
    throw storageError;
  }

  // Reverify live authority after durable commit, before network dispatch.
  if (!isLiveDeviceScope(intent.scope)) {
    releasePosMutationLock(lockKey);
    throw new ApiError('Ngữ cảnh thiết bị POS đã thay đổi sau khi lưu nhật ký cục bộ.', 401, 'DEVICE_SCOPE_CHANGED');
  }

  const pendingEntry: UsageIntentEntry = {
    intent,
    state: priorLogicalState === 'uncertain' ? 'uncertain' : 'pending',
    result: null,
    error: null,
  };

  usePosIntentStore.setState(s => ({
    lastUsageIntent: pendingEntry,
    usageIntentsByEventId: { ...s.usageIntentsByEventId, [eventId]: pendingEntry },
  }));

  try {
    const raw = await deviceRequest<unknown>('/pos/service-usage', {
      method: 'POST',
      body: intent.request,
      signal: options?.signal,
      fetchImpl: options?.fetchImpl,
      expectedScope: intent.scope,
    });
    const validated = validateServiceUsageView(raw, {
      clientEventId: intent.request.clientEventId,
      cruiseId: intent.request.cruiseId,
      cruiseOfferingId: intent.request.cruiseOfferingId,
      deviceId: intent.scope.deviceId,
      shipId: intent.scope.shipId,
      items: intent.request.items,
    });
    if (options?.signal?.aborted) {
      throw new ApiError('Yêu cầu thiết bị POS bị hủy sau khi gửi; kết quả trên máy chủ chưa rõ.', 0, 'ABORTED');
    }
    if (!isLiveDeviceScope(intent.scope)) {
      throw new ApiError('Trạng thái thiết bị POS đã thay đổi trước khi cập nhật kết quả.', 401, 'DEVICE_SCOPE_CHANGED');
    }
    await updateDurableJournalRecord(journalLocalTxId, () => ({
      state: 'CONFIRMED',
      reconciliationStatus: 'RECONCILED',
      createdDomainEntityId: validated.id,
      serverReceived: true,
      lastError: null,
      appendAttempt: { attemptedAt: new Date().toISOString(), outcome: 'CONFIRMED', httpStatus: 201 },
    }));
    const confirmedEntry: UsageIntentEntry = { intent, state: 'confirmed', result: validated, error: null };
    usePosIntentStore.setState(s => ({
      lastUsageIntent: confirmedEntry,
      usageIntentsByEventId: { ...s.usageIntentsByEventId, [eventId]: confirmedEntry },
      confirmedUsages: [validated, ...s.confirmedUsages.filter(u => u.id !== validated.id)].slice(0, 20),
    }));
    return validated;
  } catch (error) {
    const nextState = resolveMonotonicFailureState(priorLogicalState, error);
    const msg = error instanceof ApiError ? error.message : 'Không thể ghi nhận sử dụng dịch vụ.';
    const isPreSendAbort = error instanceof ApiError && error.code === 'PRE_SEND_ABORTED';
    await updateDurableJournalRecord(journalLocalTxId, () => ({
      state: nextState === 'uncertain' ? 'UNCERTAIN' : 'REJECTED',
      serverReceived: false,
      lastError: msg,
      authoritativeRejection: nextState === 'rejected' && !isPreSendAbort,
      appendAttempt: {
        attemptedAt: new Date().toISOString(),
        outcome: nextState === 'uncertain' ? 'UNCERTAIN' : 'REJECTED',
        httpStatus: error instanceof ApiError ? error.status : undefined,
        reasonCode: error instanceof ApiError ? error.code : null,
        note: msg,
      },
    })).catch(() => {});
    if (isLiveDeviceScope(intent.scope)) {
      const failedEntry: UsageIntentEntry = { intent, state: nextState, result: null, error: msg };
      usePosIntentStore.setState(s => ({
        lastUsageIntent: failedEntry,
        usageIntentsByEventId: { ...s.usageIntentsByEventId, [eventId]: failedEntry },
      }));
    }
    throw error;
  } finally {
    releasePosMutationLock(lockKey);
  }
}

/**
 * FIX-R05 (A06): Bind reversal intent immutably to its originating principal (device OR human).
 */
export function createReversalIntent(
  usageId: string,
  reason: string,
  authMode: 'device' | 'human',
): FrozenReversalIntent {
  if (!isUuid(usageId)) {
    throw new ApiError('Mã lượt sử dụng dịch vụ không hợp lệ.', 400, 'INVALID_USAGE_ID');
  }
  const cleanReason = reason.trim();
  if (!cleanReason || cleanReason.length > 500) {
    throw new ApiError('Vui lòng nhập lý do hoàn tác hợp lệ (1–500 ký tự).', 400, 'INVALID_REVERSAL_REASON');
  }
  const request: UsageReversalRequest = Object.freeze({
    clientReversalId: generateUuidV4(),
    reason: cleanReason,
  });

  if (authMode === 'device') {
    const deviceScope = captureLiveDeviceScope();
    return Object.freeze({
      authMode: 'device',
      usageId: usageId.trim(),
      request,
      principalKey: `device:${deviceScope.apiUrl}:${deviceScope.deviceId}:${deviceScope.generation}`,
      deviceScope,
    });
  }

  const auth = useAuth.getState();
  const apiUrl = getApiUrl();
  if (auth.status !== 'authenticated' || !auth.session || auth.session.expiresAt <= Date.now()) {
    throw new ApiError('Phiên đăng nhập vận hành không hợp lệ.', 401, 'UNAUTHORIZED');
  }
  const humanScope: HumanReversalScope = Object.freeze({
    apiUrl,
    actorUserId: auth.session.user.id,
    signedInAt: auth.session.signedInAt,
  });
  return Object.freeze({
    authMode: 'human',
    usageId: usageId.trim(),
    request,
    principalKey: `human:${apiUrl}:${humanScope.actorUserId}:${humanScope.signedInAt}`,
    humanScope,
  });
}

function isReversalPrincipalLive(intent: FrozenReversalIntent): boolean {
  if (intent.authMode === 'device') {
    return isLiveDeviceScope(intent.deviceScope);
  }
  const live = useAuth.getState();
  return Boolean(
    live.status === 'authenticated'
      && live.session
      && live.session.expiresAt > Date.now()
      && live.session.user.id === intent.humanScope.actorUserId
      && live.session.signedInAt === intent.humanScope.signedInAt
      && getApiUrl() === intent.humanScope.apiUrl,
  );
}

/**
 * FIX-R05 (A06): Enforces immutable principal binding BEFORE any network request and AFTER response.
 */
export async function submitReversalIntent(
  intent: FrozenReversalIntent,
  options?: { signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<UsageReversalView> {
  if (!isReversalPrincipalLive(intent)) {
    throw new ApiError('Tài khoản hoặc thiết bị đã thay đổi; không thể gửi yêu cầu hoàn tác của phiên khác.', 401, 'PRINCIPAL_MISMATCH');
  }
  // C02 + MOB062-F01: Durable journal guard — block creating/submitting a NEW clientReversalId
  // for the same usageId while ANY durable unresolved ONLINE_USAGE_REVERSAL record exists (survives restart).
  const usageKey = intent.usageId.toLowerCase();
  const revApiUrl = intent.authMode === 'device' ? intent.deviceScope.apiUrl : intent.humanScope.apiUrl;
  const revPrincipalType = intent.authMode === 'device' ? 'DEVICE' : 'HUMAN';
  const revPrincipalId = intent.authMode === 'device' ? intent.deviceScope.deviceId : intent.humanScope.actorUserId;
  const revCruiseId = intent.authMode === 'device' ? (intent.deviceScope.cruiseId ?? intent.usageId) : intent.usageId;

  const existingForUsage = usePosIntentStore.getState().reversalsByUsageId[usageKey];
  let priorRevState: IntentLifecycleState | undefined =
    existingForUsage?.intent.request.clientReversalId === intent.request.clientReversalId
      ? existingForUsage.state
      : undefined;

  try {
    await recoverInterruptedTransactions();
    const durableUnresolvedRev = await listUnresolvedJournalRecords({
      apiUrl: revApiUrl,
      principalType: revPrincipalType,
      principalId: revPrincipalId,
    });
    for (const rec of durableUnresolvedRev) {
      if (rec.operationKind !== 'ONLINE_USAGE_REVERSAL') continue;
      const recUsageId = typeof rec.payload?.usageId === 'string' ? rec.payload.usageId.toLowerCase() : '';
      if (recUsageId !== usageKey) continue;
      if (rec.clientEventId && rec.clientEventId.toLowerCase() === intent.request.clientReversalId.toLowerCase()) {
        if (rec.state === 'UNCERTAIN' || rec.state === 'RECONCILIATION_REQUIRED') {
          priorRevState = 'uncertain';
        }
        continue;
      }
      throw new ApiError(
        'Nhật ký bền vững đang có yêu cầu hoàn tác chưa rõ kết quả cho lượt sử dụng này. Vui lòng gửi lại đúng mã hoàn tác cũ.',
        409,
        'UNRESOLVED_REVERSAL_BLOCKING',
      );
    }
  } catch (guardErr) {
    if (guardErr instanceof ApiError) throw guardErr;
    throw new ApiError('Không thể đọc nhật ký hoàn tác cục bộ; tạm khóa gửi giao dịch.', 500, 'STORAGE_UNAVAILABLE');
  }

  if (
    existingForUsage
    && existingForUsage.state === 'uncertain'
    && existingForUsage.intent.request.clientReversalId !== intent.request.clientReversalId
  ) {
    throw new ApiError(
      'Đang có yêu cầu hoàn tác trước đó chưa rõ kết quả cho lượt sử dụng này. Vui lòng gửi lại đúng mã hoàn tác cũ.',
      409,
      'UNRESOLVED_REVERSAL_BLOCKING',
    );
  }
  // FIX-02 (B03): Shared logical reversal lock by usageId (NOT clientReversalId).
  const lockKey = `reversal:${intent.principalKey}:${usageKey}`;
  if (!acquirePosMutationLock(lockKey)) {
    throw new ApiError('Yêu cầu hoàn tác cho lượt sử dụng này đang được xử lý.', 409, 'MUTATION_IN_FLIGHT');
  }

  const stateField = intent.authMode === 'device' ? 'lastDeviceReversal' : 'lastHumanReversal';

  // FIX-03: Persist durable ONLINE_USAGE_REVERSAL journal record BEFORE network dispatch.
  let revJournalTxId: string;
  try {
    const existingRevJournal = await findJournalRecordByClientEventId(
      intent.request.clientReversalId,
      'ONLINE_USAGE_REVERSAL',
      { apiUrl: revApiUrl, principalType: revPrincipalType, principalId: revPrincipalId },
    );
    if (existingRevJournal) {
      revJournalTxId = existingRevJournal.localTxId;
      await updateDurableJournalRecord(revJournalTxId, () => ({
        state: 'SENDING',
        appendAttempt: { attemptedAt: new Date().toISOString(), outcome: 'SENT' },
      }));
    } else {
      const created = await createDurableJournalRecord({
        clientEventId: intent.request.clientReversalId,
        apiUrl: revApiUrl,
        principalType: revPrincipalType,
        principalId: revPrincipalId,
        cruiseId: revCruiseId,
        operationKind: 'ONLINE_USAGE_REVERSAL',
        initialState: 'SENDING',
        payload: { usageId: intent.usageId, request: intent.request },
      });
      revJournalTxId = created.localTxId;
    }
  } catch (storageError) {
    releasePosMutationLock(lockKey);
    throw storageError;
  }

  const pendingRev: ReversalIntentEntry = {
    intent,
    state: priorRevState === 'uncertain' ? 'uncertain' : 'pending',
    result: null,
    error: null,
  };
  usePosIntentStore.setState(s => ({
    [stateField]: pendingRev,
    reversalsByUsageId: { ...s.reversalsByUsageId, [usageKey]: pendingRev },
  }));

  try {
    const raw = intent.authMode === 'device'
      ? await deviceRequest<unknown>(`/pos/service-usage/${intent.usageId}/reverse`, {
          method: 'POST',
          body: intent.request,
          signal: options?.signal,
          fetchImpl: options?.fetchImpl,
          expectedScope: intent.deviceScope,
        })
      : await api.request<unknown>(`/pos/service-usage/${intent.usageId}/reverse`, {
          method: 'POST',
          body: intent.request,
          signal: options?.signal,
        });
    const validated = validateUsageReversalView(raw, intent.usageId, intent.request.clientReversalId, intent.request.reason);
    if (options?.signal?.aborted) {
      throw new ApiError('Yêu cầu hoàn tác bị hủy sau khi gửi; kết quả trên máy chủ chưa rõ.', 0, 'ABORTED');
    }
    if (!isReversalPrincipalLive(intent)) {
      throw new ApiError('Phiên/thiết bị đã thay đổi trước khi cập nhật kết quả hoàn tác.', 401, 'PRINCIPAL_MISMATCH');
    }
    await updateDurableJournalRecord(revJournalTxId, () => ({
      state: 'CONFIRMED',
      reconciliationStatus: 'RECONCILED',
      createdDomainEntityId: validated.reversalId,
      serverReceived: true,
      lastError: null,
      appendAttempt: { attemptedAt: new Date().toISOString(), outcome: 'CONFIRMED', httpStatus: 201 },
    }));
    const confirmedRev: ReversalIntentEntry = { intent, state: 'confirmed', result: validated, error: null };
    usePosIntentStore.setState(s => ({
      [stateField]: confirmedRev,
      reversalsByUsageId: { ...s.reversalsByUsageId, [usageKey]: confirmedRev },
      confirmedUsages: intent.authMode === 'device'
        ? s.confirmedUsages.map(u => (u.id === intent.usageId ? { ...u, reversed: true } : u))
        : s.confirmedUsages,
    }));
    return validated;
  } catch (error) {
    const nextState = resolveMonotonicFailureState(priorRevState, error);
    const msg = error instanceof ApiError ? error.message : 'Không thể hoàn tác lượt sử dụng dịch vụ.';
    await updateDurableJournalRecord(revJournalTxId, () => ({
      state: nextState === 'uncertain' ? 'UNCERTAIN' : 'REJECTED',
      serverReceived: false,
      lastError: msg,
      authoritativeRejection: nextState === 'rejected',
      appendAttempt: {
        attemptedAt: new Date().toISOString(),
        outcome: nextState === 'uncertain' ? 'UNCERTAIN' : 'REJECTED',
        httpStatus: error instanceof ApiError ? error.status : undefined,
        reasonCode: error instanceof ApiError ? error.code : null,
        note: msg,
      },
    })).catch(() => {});
    if (isReversalPrincipalLive(intent)) {
      const failedRev: ReversalIntentEntry = { intent, state: nextState, result: null, error: msg };
      usePosIntentStore.setState(s => ({
        [stateField]: failedRev,
        reversalsByUsageId: { ...s.reversalsByUsageId, [usageKey]: failedRev },
      }));
    }
    throw error;
  } finally {
    releasePosMutationLock(lockKey);
  }
}

/**
 * MOB062-F01: Reconstructs and retries an unresolved ONLINE_SERVICE_USAGE from the durable journal
 * using the EXACT immutable clientEventId, occurredAt, qrToken, and items originally persisted.
 */
export async function retryUnresolvedServiceUsageFromJournal(
  localTxId: string,
  options?: { signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<ServiceUsageView> {
  const scope = captureLiveDeviceScope();
  const record = await getJournalRecordById(localTxId);
  if (
    !record
    || record.operationKind !== 'ONLINE_SERVICE_USAGE'
    || record.apiUrl !== scope.apiUrl
    || record.principalType !== 'DEVICE'
    || record.principalId.toLowerCase() !== scope.deviceId.toLowerCase()
  ) {
    throw new ApiError('Không tìm thấy bản ghi giao dịch dịch vụ chưa xác nhận thuộc thiết bị hiện tại.', 404, 'TX_NOT_FOUND');
  }
  const savedRequest = record.payload?.request as ServiceUsageRequest | undefined;
  if (
    !savedRequest
    || !isUuid(savedRequest.clientEventId)
    || !isUuid(savedRequest.cruiseId)
    || !isUuid(savedRequest.cruiseOfferingId)
    || typeof savedRequest.qrToken !== 'string'
    || typeof savedRequest.occurredAt !== 'string'
    || !Array.isArray(savedRequest.items)
  ) {
    throw new ApiError('Dữ liệu gốc của giao dịch không đầy đủ để gửi lại an toàn.', 409, 'INVALID_JOURNAL_PAYLOAD');
  }
  const frozenIntent: FrozenUsageIntent = Object.freeze({
    request: Object.freeze({ ...savedRequest }),
    scope,
  });
  return submitServiceUsageIntent(frozenIntent, options);
}

/**
 * MOB062-F01 + V5.3.1 F04 (R11/R15): Hydrates unresolved durable ONLINE_SERVICE_USAGE records
 * for the active POS device into volatile workspace state on startup / device restore.
 * Freezes `originScope` BEFORE any await and re-verifies `isLiveDeviceScope(originScope)` after
 * each await and before store publication so credential A records NEVER bind to or publish into B.
 */
export async function hydrateUnresolvedPosIntentsFromJournal(): Promise<JournalRecord[]> {
  const state = usePosDeviceStore.getState();
  const cred = state.credential;
  if (state.status !== 'paired' || !cred || cred.expiresAtMs <= Date.now()) {
    return [];
  }
  const originScope = captureLiveDeviceScope();
  await recoverInterruptedTransactions();
  if (!isLiveDeviceScope(originScope)) {
    return [];
  }
  const unresolved = await listUnresolvedJournalRecords({
    apiUrl: originScope.apiUrl,
    principalType: 'DEVICE',
    principalId: originScope.deviceId,
  });
  if (!isLiveDeviceScope(originScope)) {
    return [];
  }
  const usageMap: Record<string, UsageIntentEntry> = {};
  let latestUsage: UsageIntentEntry | null = null;
  for (const rec of unresolved) {
    if (rec.operationKind !== 'ONLINE_SERVICE_USAGE') continue;
    const req = rec.payload?.request as ServiceUsageRequest | undefined;
    if (!req || !isUuid(req.clientEventId)) continue;
    if (originScope.cruiseId && req.cruiseId && req.cruiseId.toLowerCase() !== originScope.cruiseId.toLowerCase()) {
      continue;
    }
    const entry: UsageIntentEntry = {
      intent: Object.freeze({ request: Object.freeze({ ...req }), scope: originScope }),
      state: 'uncertain',
      result: null,
      error: rec.lastError ?? 'Giao dịch từ phiên trước chưa rõ kết quả; vui lòng gửi lại đúng mã giao dịch.',
    };
    usageMap[req.clientEventId] = entry;
    latestUsage = entry;
  }
  if (Object.keys(usageMap).length > 0 && isLiveDeviceScope(originScope)) {
    usePosIntentStore.setState(s => {
      if (!isLiveDeviceScope(originScope)) return s;
      return {
        usageIntentsByEventId: { ...usageMap, ...s.usageIntentsByEventId },
        lastUsageIntent: s.lastUsageIntent ?? latestUsage,
      };
    });
  }
  return unresolved;
}
