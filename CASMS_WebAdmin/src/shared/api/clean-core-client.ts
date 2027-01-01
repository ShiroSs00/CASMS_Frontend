/**
 * Clean Core typed HTTP client (CC-FE-01C).
 * - Raw JSON responses (NO ApiEnvelope<T> unwrap, NO null->0 coercion).
 * - Explicit relative path allowlist (fail closed on absolute/traversal/unregistered paths).
 * - Public requests NEVER attach Authorization headers.
 * - Session-generation checked before & after fetch; stale completions discarded.
 * - Generic Idempotency-Key & revision helpers (zero auto-retry on mutations).
 */

import { resolveCleanCoreApiBaseUrl } from './clean-core-env'
import { CleanCoreApiError, parseCleanCoreHttpError, type CleanCoreErrorContext } from './clean-core-errors'
import {
  getCleanCoreAccessToken,
  getCleanCoreSessionGeneration,
  notifyCleanCoreUnauthorized,
  recordCleanCoreServerDate,
  trackCleanCoreController,
} from './clean-core-session'

const DEFAULT_TIMEOUT_MS = 15000

const ALLOWED_HEADER_NAMES = new Set(['idempotency-key', 'if-match', 'accept'])

const UUID_SEG = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

// Extensible per slice; P01 + P02 register exact verified BE V25 paths (no wildcard all).
const APPROVED_JSON_PATHS: readonly RegExp[] = [
  // P01 IAM, Admin Account Management, Assignment Candidates, V37 Change Password
  /^\/auth\/register$/,
  /^\/auth\/login$/,
  /^\/auth\/activate$/,
  /^\/auth\/me$/,
  /^\/auth\/change-password$/,
  /^\/admin\/users$/,
  new RegExp(`^/admin/users/${UUID_SEG}/(reset|role|disable|enable)$`, 'i'),
  /^\/admin\/suppliers\/lookup$/,
  /^\/assignments\/candidates$/,
  // P02-A Fleet Models, Ships, Decks, Areas, Cabin Types, Cabins, POS, Handoff, Maintenance & Availability (V26–V28)
  /^\/ship-models$/,
  /^\/ship-models\/import-bundle$/,
  new RegExp(`^/ship-models/${UUID_SEG}$`, 'i'),
  new RegExp(`^/ship-models/${UUID_SEG}/retire$`, 'i'),
  new RegExp(`^/ship-models/${UUID_SEG}/versions$`, 'i'),
  new RegExp(`^/ship-models/${UUID_SEG}/versions/import-bundle$`, 'i'),
  new RegExp(`^/ship-models/${UUID_SEG}/versions/${UUID_SEG}$`, 'i'),
  new RegExp(`^/ship-models/${UUID_SEG}/versions/${UUID_SEG}/(cabin-profiles|standard-eligibility)$`, 'i'),
  /^\/ships$/,
  /^\/ships\/availability$/,
  new RegExp(`^/ships/${UUID_SEG}$`, 'i'),
  new RegExp(`^/ships/${UUID_SEG}/(availability|model-binding|model-bindings|model-cabin-candidates|maintenance-blocks|planning-speed)$`, 'i'),
  new RegExp(`^/ships/${UUID_SEG}/model-cutover/(dry-run|apply)$`, 'i'),
  new RegExp(`^/ships/${UUID_SEG}/maintenance-blocks/${UUID_SEG}/cancel$`, 'i'),
  new RegExp(`^/ships/${UUID_SEG}/manager/(reassign|history)$`, 'i'),
  new RegExp(`^/ships/${UUID_SEG}/decommission$`, 'i'),
  new RegExp(`^/ships/${UUID_SEG}/(decks|areas|cabins|offering-placements|offering-placement-candidates|pos-devices)$`, 'i'),
  new RegExp(`^/ships/${UUID_SEG}/offering-placements/${UUID_SEG}$`, 'i'),
  new RegExp(`^/ships/${UUID_SEG}/offering-placements/${UUID_SEG}/retire$`, 'i'),
  new RegExp(`^/ships/${UUID_SEG}/areas/${UUID_SEG}$`, 'i'),
  new RegExp(`^/ships/${UUID_SEG}/cabins/${UUID_SEG}$`, 'i'),
  new RegExp(`^/ships/${UUID_SEG}/pos-devices/${UUID_SEG}$`, 'i'),
  new RegExp(`^/ships/${UUID_SEG}/pos-devices/${UUID_SEG}/(placements|credentials|offering-scope)$`, 'i'),
  new RegExp(`^/ships/${UUID_SEG}/pos-devices/${UUID_SEG}/credentials/revoke$`, 'i'),
  new RegExp(`^/ships/${UUID_SEG}/pos-placements/${UUID_SEG}$`, 'i'),
  /^\/cabin-types$/,
  /^\/pos-device-types$/,
  new RegExp(`^/cabin-types/${UUID_SEG}$`, 'i'),
  // P02-C1 Ports & Destinations + P03 Route Legs
  /^\/ports$/,
  new RegExp(`^/ports/${UUID_SEG}$`, 'i'),
  new RegExp(`^/ports/${UUID_SEG}/destinations$`, 'i'),
  /^\/route-legs$/,
  new RegExp(`^/route-legs/${UUID_SEG}/retire$`, 'i'),
  // SC-FE-R1 Draft Itinerary Leg Preview
  /^\/itinerary\/legs\/preview$/,
  // P02-B Suppliers, Contracts, Rates, Teams, Offerings, Products, Menus, Ship Activities
  /^\/suppliers$/,
  new RegExp(`^/suppliers/${UUID_SEG}$`, 'i'),
  new RegExp(`^/suppliers/${UUID_SEG}/(capabilities|activate|deactivate|contracts|offerings|products|menus|teams)$`, 'i'),
  new RegExp(`^/suppliers/${UUID_SEG}/(offerings|products|menus)/${UUID_SEG}$`, 'i'),
  new RegExp(`^/suppliers/${UUID_SEG}/contracts/${UUID_SEG}$`, 'i'),
  new RegExp(`^/suppliers/${UUID_SEG}/contracts/${UUID_SEG}/(submit|approve|terminate|rates)$`, 'i'),
  new RegExp(`^/suppliers/${UUID_SEG}/contracts/${UUID_SEG}/rates/${UUID_SEG}/(approve|reject|retire)$`, 'i'),
  new RegExp(`^/suppliers/${UUID_SEG}/teams/${UUID_SEG}/(approve|retire)$`, 'i'),
  new RegExp(`^/offerings/${UUID_SEG}/shore-terms$`, 'i'),
  /^\/supplier\/me\/(contracts|offerings|products|menus|teams|dashboard|analytics|shore-confirmation-cruises)$/,
  new RegExp(`^/internal/suppliers/${UUID_SEG}/dashboard$`, 'i'),
  /^\/dashboards\/(admin|cruise-manager|operations|ship-manager|staff-manager)$/,
  /^\/internal\/finance\/dashboard$/,
  /^\/internal\/finance\/costs$/,
  /^\/internal\/finance\/reconciliations$/,
  new RegExp(`^/internal/finance/reconciliations/${UUID_SEG}$`, 'i'),
  new RegExp(`^/internal/finance/reconciliations/${UUID_SEG}/resolve$`, 'i'),
  /^\/internal\/finance\/bank-transactions$/,
  new RegExp(`^/internal/finance/bank-transactions/${UUID_SEG}$`, 'i'),
  /^\/internal\/finance\/settlements$/,
  new RegExp(`^/internal/finance/settlements/${UUID_SEG}$`, 'i'),
  new RegExp(`^/internal/finance/settlements/${UUID_SEG}/(finalize|payments|adjustments)$`, 'i'),
  new RegExp(`^/internal/finance/cruises/${UUID_SEG}/settlement-readiness$`, 'i'),
  new RegExp(`^/internal/finance/cruises/${UUID_SEG}/settlements/generate$`, 'i'),
  /^\/internal\/finance\/supplier-payables$/,
  new RegExp(`^/internal/finance/suppliers/${UUID_SEG}/statement$`, 'i'),
  /^\/cruises\/summary$/,
  new RegExp(`^/cruises/${UUID_SEG}/(usage-metrics|settlement-handoff)$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/offline-reviews$`, 'i'),
  new RegExp(`^/supplier/me/contracts/${UUID_SEG}/rates$`, 'i'),
  new RegExp(`^/supplier/me/contracts/${UUID_SEG}/rates/${UUID_SEG}$`, 'i'),
  new RegExp(`^/supplier/me/offerings/${UUID_SEG}$`, 'i'),
  new RegExp(`^/supplier/me/offerings/${UUID_SEG}/(activate|retire|shore-location|shore-terms)$`, 'i'),
  new RegExp(`^/supplier/me/products/${UUID_SEG}$`, 'i'),
  new RegExp(`^/supplier/me/menus/${UUID_SEG}$`, 'i'),
  new RegExp(`^/supplier/me/menus/${UUID_SEG}/(items|publish|retire|versions)$`, 'i'),
  /^\/internal\/ship-activities$/,
  new RegExp(`^/internal/ship-activities/${UUID_SEG}$`, 'i'),
  new RegExp(`^/internal/ship-activities/${UUID_SEG}/(activate|retire)$`, 'i'),
  // P03 Cruise Planning Studio (V28 -> V37)
  /^\/regulations$/,
  /^\/inspection-checklist-templates$/,
  /^\/cruise-templates$/,
  new RegExp(`^/cruise-templates/${UUID_SEG}$`, 'i'),
  new RegExp(`^/cruise-templates/${UUID_SEG}/retire$`, 'i'),
  new RegExp(`^/cruise-templates/${UUID_SEG}/versions$`, 'i'),
  new RegExp(`^/cruise-templates/${UUID_SEG}/versions/${UUID_SEG}$`, 'i'),
  new RegExp(`^/cruise-templates/${UUID_SEG}/versions/${UUID_SEG}/retire$`, 'i'),
  new RegExp(`^/cruise-templates/${UUID_SEG}/materialize-preview$`, 'i'),
  /^\/cruises$/,
  new RegExp(`^/cruises/${UUID_SEG}$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/(itinerary|ports|cabins|cabin-prices|assignments|manager|teams|offerings|windows|packages|costs|readiness|departure-readiness|review-history|submit|approve|reject|cancel|economics|offering-window-preview|weather-references|weather-reviews|shore-confirmations|ship-replacement|regulations)$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/itinerary/(insert-stop-preview|preview)$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/ship-replacement/preview$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/cabins/reconcile$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/cabin-prices/${UUID_SEG}$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/teams/(batch|SHIP_CREW|HOUSEKEEPING_CREW)$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/shore-confirmations/${UUID_SEG}/revoke$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/stops/${UUID_SEG}/(eligible-activities|shore-confirmation-candidates)$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/offerings/${UUID_SEG}$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/offerings/${UUID_SEG}/windows$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/windows/${UUID_SEG}$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/packages/${UUID_SEG}$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/costs/${UUID_SEG}$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/sale/(open|suspend|close)$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/weather-references/refresh$`, 'i'),
  // SC-FE-R1 FE-08 Port & Trip Operations + Post-Approval Voyage Execution & Sync Closure
  new RegExp(`^/cruises/${UUID_SEG}/(operational-timeline|timing-incidents|operational-estimates|actual-itinerary|start|complete|inspection|sync-status)$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/inspection/items$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/costs/${UUID_SEG}/(actual|submit-actual|verify|return|history)$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/offline-reviews/${UUID_SEG}/resolve$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/sync/(close|reopen|confirm-zero-sources)$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/sync/sources/${UUID_SEG}/diagnostic$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/timing-incidents/${UUID_SEG}$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/operational-estimates/preview$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/stops/${UUID_SEG}/actual-events$`, 'i'),
  // Weather Monitoring & Alerts (OPS)
  /^\/ops\/weather-monitoring\/run$/,
  /^\/ops\/weather-bulletins$/,
  new RegExp(`^/ops/weather-bulletins/${UUID_SEG}/retract$`, 'i'),
  /^\/ops\/weather-alerts$/,
  new RegExp(`^/ops/weather-alerts/${UUID_SEG}/(history|acknowledge|review)$`, 'i'),
  new RegExp(`^/cruises/${UUID_SEG}/weather-reschedule-preview$`, 'i'),
]

export type CleanCoreResponseMeta = {
  status: number
  headers: Headers
  cruiseRevision: number | null
}

/**
 * Parses canonical cruise revision from BE V30+ response headers:
 * prefers X-Cruise-Revision, falls back to integer ETag ("5" or 5).
 * Returns null if header is missing, CORS-hidden, or non-integer (never guesses).
 */
export function parseCruiseRevisionHeader(headers: Headers): number | null {
  const rawRev = headers.get('x-cruise-revision')
  if (rawRev && /^\d+$/.test(rawRev.trim())) {
    const parsed = Number(rawRev.trim())
    if (Number.isSafeInteger(parsed) && parsed >= 0) return parsed
  }
  const rawEtag = headers.get('etag')
  if (rawEtag) {
    const trimmed = rawEtag.trim().replace(/^W\//i, '').replace(/^"(.*)"$/, '$1').trim()
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number(trimmed)
      if (Number.isSafeInteger(parsed) && parsed >= 0) return parsed
    }
  }
  return null
}

export type CleanCoreRequestOptions<T> = {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  path: string
  auth: 'public' | 'required'
  query?: Record<string, string | number | boolean | undefined>
  body?: unknown
  headers?: Record<string, string>
  idempotencyKey?: string
  signal?: AbortSignal
  timeoutMs?: number
  context?: CleanCoreErrorContext
  bearerOverride?: string
  expectedGeneration?: number
  directUploadOrigin?: string
  onResponseMeta?: (meta: CleanCoreResponseMeta) => void
  decode: (raw: unknown, status: number) => T
  fetchImpl?: typeof fetch
}

export function validateCleanCoreRelativePath(path: string, allowlist: readonly RegExp[] = APPROVED_JSON_PATHS): string {
  if (!path || !path.startsWith('/') || path.startsWith('//') || path.startsWith('/api/') || path === '/api') {
    throw new CleanCoreApiError({
      message: 'Đường dẫn yêu cầu không hợp lệ.',
      status: 400,
      kind: 'config',
      code: 'INVALID_CLEAN_CORE_PATH',
    })
  }
  if (path.includes('..') || path.includes('\\') || /[?#\s]/.test(path)) {
    throw new CleanCoreApiError({
      message: 'Đường dẫn yêu cầu chứa ký tự không được phép.',
      status: 400,
      kind: 'config',
      code: 'UNSAFE_CLEAN_CORE_PATH',
    })
  }
  for (let i = 0; i < path.length; i += 1) {
    const c = path.charCodeAt(i)
    if (c < 0x20 || c === 0x7f) {
      throw new CleanCoreApiError({
        message: 'Đường dẫn yêu cầu chứa ký tự điều khiển không hợp lệ.',
        status: 400,
        kind: 'config',
        code: 'UNSAFE_CLEAN_CORE_PATH',
      })
    }
  }
  if (!allowlist.some(pattern => pattern.test(path))) {
    throw new CleanCoreApiError({
      message: 'Yêu cầu này chưa được đăng ký trong phạm vi chức năng hiện tại.',
      status: 400,
      kind: 'config',
      code: 'UNAPPROVED_CLEAN_CORE_PATH',
    })
  }
  return path
}

function buildQueryString(query?: Record<string, string | number | boolean | undefined>): string {
  if (!query) return ''
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) params.append(key, String(value))
  }
  const str = params.toString()
  return str ? `?${str}` : ''
}

const APPROVED_LARGE_UPLOAD_PATHS: readonly RegExp[] = [
  /^\/ship-models\/import-bundle$/,
  new RegExp(`^/ship-models/${UUID_SEG}/versions/import-bundle$`, 'i'),
]

const APPROVED_DIRECT_UPLOAD_ORIGINS = new Set(['https://fcraft.io.vn'])

export async function cleanCoreRequest<T>(options: CleanCoreRequestOptions<T>): Promise<T> {
  const safePath = validateCleanCoreRelativePath(options.path)
  const baseUrl = resolveCleanCoreApiBaseUrl('/api')
  const useDirectUpload = Boolean(
    options.directUploadOrigin
      && APPROVED_DIRECT_UPLOAD_ORIGINS.has(options.directUploadOrigin)
      && typeof FormData !== 'undefined'
      && options.body instanceof FormData
      && APPROVED_LARGE_UPLOAD_PATHS.some(pattern => pattern.test(safePath)),
  )
  const url = useDirectUpload
    ? `${options.directUploadOrigin}${baseUrl}${safePath}${buildQueryString(options.query)}`
    : `${baseUrl}${safePath}${buildQueryString(options.query)}`
  const context = options.context ?? 'default'

  const generation = options.expectedGeneration ?? getCleanCoreSessionGeneration()
  const token = options.auth === 'required' ? (options.bearerOverride ?? getCleanCoreAccessToken()) : null

  if (options.auth === 'required' && !token) {
    throw new CleanCoreApiError({
      message: 'Vui lòng đăng nhập để thực hiện thao tác này.',
      status: 401,
      kind: 'http',
      code: 'MISSING_SESSION',
    })
  }

  const headers: Record<string, string> = { Accept: 'application/json' }
  if (options.auth === 'required' && token) {
    headers.Authorization = `Bearer ${token}`
  }
  if (options.idempotencyKey && options.idempotencyKey.trim()) {
    headers['Idempotency-Key'] = options.idempotencyKey.trim()
  }
  if (options.headers) {
    for (const [k, v] of Object.entries(options.headers)) {
      if (ALLOWED_HEADER_NAMES.has(k.toLowerCase()) && v.trim()) {
        headers[k] = v.trim()
      }
    }
  }

  let body: BodyInit | undefined
  if (options.body !== undefined) {
    if (typeof FormData !== 'undefined' && options.body instanceof FormData) {
      body = options.body
    } else {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(options.body)
    }
  }

  const controller = new AbortController()
  const untrack = trackCleanCoreController(controller)
  const onExternalAbort = () => controller.abort()
  options.signal?.addEventListener('abort', onExternalAbort, { once: true })
  if (options.signal?.aborted) controller.abort()

  let timedOut = false
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  const doFetch = options.fetchImpl ?? fetch

  try {
    const response = await doFetch(url, {
      method: options.method,
      headers,
      body,
      signal: controller.signal,
      credentials: useDirectUpload ? 'omit' : 'same-origin',
      cache: 'no-store',
    })
    recordCleanCoreServerDate(response.headers.get('date'))

    if (generation !== getCleanCoreSessionGeneration()) {
      throw new CleanCoreApiError({
        message: 'Phiên đăng nhập đã thay đổi. Phản hồi cũ đã bị hủy bỏ.',
        status: 0,
        kind: 'abort',
        code: 'SESSION_CHANGED',
      })
    }

    if (!response.ok) {
      const errorText = await response.text().catch(() => '')
      // Do not treat wrong current password (401 in change-password) as expired session logout
      if (response.status === 401 && options.auth === 'required' && context !== 'change-password') {
        notifyCleanCoreUnauthorized(generation)
      }
      throw parseCleanCoreHttpError(response.status, errorText, response.headers.get('content-type'), context)
    }

    const responseMeta: CleanCoreResponseMeta = {
      status: response.status,
      headers: response.headers,
      cruiseRevision: parseCruiseRevisionHeader(response.headers),
    }

    if (response.status === 204) {
      if (generation !== getCleanCoreSessionGeneration()) {
        throw new CleanCoreApiError({
          message: 'Phiên đăng nhập đã thay đổi. Phản hồi cũ đã bị hủy bỏ.',
          status: 0,
          kind: 'abort',
          code: 'SESSION_CHANGED',
        })
      }
      options.onResponseMeta?.(responseMeta)
      return options.decode(undefined, 204)
    }

    const contentType = response.headers.get('content-type') ?? ''
    const rawText = await response.text()
    if (!contentType.toLowerCase().includes('application/json') || !rawText.trim()) {
      throw new CleanCoreApiError({
        message: 'Phản hồi từ máy chủ không đúng định dạng dữ liệu hợp lệ.',
        status: response.status,
        kind: 'malformed',
        code: 'NON_JSON_RESPONSE',
      })
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(rawText)
    } catch {
      throw new CleanCoreApiError({
        message: 'Không thể đọc dữ liệu phản hồi từ máy chủ.',
        status: response.status,
        kind: 'malformed',
        code: 'INVALID_JSON',
      })
    }

    if (generation !== getCleanCoreSessionGeneration()) {
      throw new CleanCoreApiError({
        message: 'Phiên đăng nhập đã thay đổi. Phản hồi cũ đã bị hủy bỏ.',
        status: 0,
        kind: 'abort',
        code: 'SESSION_CHANGED',
      })
    }

    options.onResponseMeta?.(responseMeta)
    return options.decode(parsed, response.status)
  } catch (err) {
    if (err instanceof CleanCoreApiError) throw err
    if (timedOut) {
      throw new CleanCoreApiError({
        message: 'Hết thời gian chờ phản hồi từ máy chủ. Vui lòng thử lại.',
        status: 0,
        kind: 'timeout',
        code: 'REQUEST_TIMEOUT',
        retryableRead: options.method === 'GET',
      })
    }
    if (controller.signal.aborted) {
      throw new CleanCoreApiError({
        message: 'Yêu cầu đã bị hủy.',
        status: 0,
        kind: 'abort',
        code: 'REQUEST_ABORTED',
      })
    }
    throw new CleanCoreApiError({
      message: 'Không thể kết nối tới máy chủ. Vui lòng kiểm tra kết nối mạng.',
      status: 0,
      kind: 'network',
      code: 'NETWORK_ERROR',
      retryableRead: options.method === 'GET',
    })
  } finally {
    clearTimeout(timer)
    untrack()
    options.signal?.removeEventListener('abort', onExternalAbort)
  }
}

/** Backward-compatible companion returning decoded payload alongside canonical HTTP metadata & revision header. */
export async function cleanCoreRequestWithMeta<T>(
  options: Omit<CleanCoreRequestOptions<T>, 'onResponseMeta'>,
): Promise<{ data: T; meta: CleanCoreResponseMeta }> {
  let capturedMeta: CleanCoreResponseMeta | null = null
  const data = await cleanCoreRequest({
    ...options,
    onResponseMeta: meta => {
      capturedMeta = meta
    },
  })
  return {
    data,
    meta: capturedMeta ?? { status: 200, headers: new Headers(), cruiseRevision: null },
  }
}

/**
 * Generic Idempotency-Key attempt tracker (CC-FE-01C; H05-ready for CC-FE-10).
 * Keeps the exact same key on retry for an identical payload fingerprint;
 * requires an explicit newAttempt() call when payload changes.
 */
export function createIdempotencyAttempt(generateKey: () => string = () => crypto.randomUUID()) {
  let currentKey: string | null = null
  let currentFingerprint: string | null = null
  return {
    keyFor(payloadFingerprint: string): string {
      if (currentKey && currentFingerprint === payloadFingerprint) {
        return currentKey
      }
      if (currentKey && currentFingerprint !== payloadFingerprint) {
        throw new CleanCoreApiError({
          message: 'Nội dung yêu cầu đã thay đổi so với lần thử trước. Vui lòng xác nhận tạo yêu cầu mới.',
          status: 409,
          kind: 'config',
          code: 'IDEMPOTENCY_PAYLOAD_CHANGED',
        })
      }
      currentKey = generateKey()
      currentFingerprint = payloadFingerprint
      return currentKey
    },
    reset(): void {
      currentKey = null
      currentFingerprint = null
    },
  }
}

/** Keeps canonical server revision integer untouched (never incremented client-side). */
export function canonicalRevision(revision: number): number {
  if (!Number.isInteger(revision) || revision < 0) {
    throw new CleanCoreApiError({
      message: 'Phiên bản dữ liệu không hợp lệ.',
      status: 400,
      kind: 'config',
      code: 'INVALID_REVISION',
    })
  }
  return revision
}
