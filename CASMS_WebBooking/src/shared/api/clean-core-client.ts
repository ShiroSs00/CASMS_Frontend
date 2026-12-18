/**
 * Clean Core typed HTTP client (CC-FE-01C).
 * - Raw JSON responses (NO ApiEnvelope<T> unwrap, NO null->0 coercion).
 * - Explicit relative path allowlist (fail closed on absolute/traversal/unregistered paths).
 * - Public requests NEVER attach Authorization headers.
 * - Session-generation checked before & after fetch; stale completions discarded.
 * - Generic Idempotency-Key & revision helpers (zero auto-retry on mutations).
 */

import { resolveCleanCoreApiBaseUrl } from './clean-core-env.ts'
import { CleanCoreApiError, parseCleanCoreHttpError, type CleanCoreErrorContext } from './clean-core-errors.ts'
import {
  getCleanCoreAccessToken,
  getCleanCoreSessionGeneration,
  notifyCleanCoreUnauthorized,
  trackCleanCoreController,
} from './clean-core-session.ts'

const DEFAULT_TIMEOUT_MS = 15000

const ALLOWED_HEADER_NAMES = new Set(['idempotency-key', 'accept'])

const UUID_SEG = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

// Extensible per batch; CC-FE-01 IAM + SC-FE-R1 FE-09 P04 Public Catalog & Quote paths.
const APPROVED_JSON_PATHS: readonly RegExp[] = [
  /^\/auth\/register$/,
  /^\/auth\/login$/,
  /^\/auth\/activate$/,
  /^\/auth\/me$/,
  /^\/public\/cruises$/,
  new RegExp(`^/public/cruises/${UUID_SEG}$`, 'i'),
  new RegExp(`^/public/cruises/${UUID_SEG}/quote$`, 'i'),
  /^\/bookings$/,
  /^\/bookings\/me$/,
  new RegExp(`^/bookings/${UUID_SEG}$`, 'i'),
]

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
  decode: (raw: unknown, status: number) => T
  fetchImpl?: typeof fetch
}

export function validateCleanCoreRelativePath(path: string, allowlist: readonly RegExp[] = APPROVED_JSON_PATHS): string {
  if (!path || !path.startsWith('/') || path.startsWith('//') || path.startsWith('/api/') || path === '/api') {
    throw new CleanCoreApiError({
      message: 'Đường dẫn API Clean Core không hợp lệ.',
      status: 400,
      kind: 'config',
      code: 'INVALID_CLEAN_CORE_PATH',
    })
  }
  if (path.includes('..') || path.includes('\\') || /[?#\s]/.test(path)) {
    throw new CleanCoreApiError({
      message: 'Đường dẫn API chứa ký tự không được phép.',
      status: 400,
      kind: 'config',
      code: 'UNSAFE_CLEAN_CORE_PATH',
    })
  }
  for (let i = 0; i < path.length; i += 1) {
    const c = path.charCodeAt(i)
    if (c < 0x20 || c === 0x7f) {
      throw new CleanCoreApiError({
        message: 'Đường dẫn API chứa ký tự điều khiển không hợp lệ.',
        status: 400,
        kind: 'config',
        code: 'UNSAFE_CLEAN_CORE_PATH',
      })
    }
  }
  if (!allowlist.some(pattern => pattern.test(path))) {
    throw new CleanCoreApiError({
      message: 'Endpoint này chưa được đăng ký trong phạm vi Clean Core hiện tại.',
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

export async function cleanCoreRequest<T>(options: CleanCoreRequestOptions<T>): Promise<T> {
  const safePath = validateCleanCoreRelativePath(options.path)
  const baseUrl = resolveCleanCoreApiBaseUrl('/api')
  const url = `${baseUrl}${safePath}${buildQueryString(options.query)}`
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
      credentials: 'same-origin',
      cache: 'no-store',
    })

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
      if (response.status === 401 && options.auth === 'required') {
        notifyCleanCoreUnauthorized(generation)
      }
      throw parseCleanCoreHttpError(response.status, errorText, response.headers.get('content-type'), context)
    }

    if (response.status === 204) {
      return options.decode(undefined, 204)
    }

    const contentType = response.headers.get('content-type') ?? ''
    const rawText = await response.text()
    if (!contentType.toLowerCase().includes('application/json') || !rawText.trim()) {
      throw new CleanCoreApiError({
        message: 'Phản hồi từ máy chủ không đúng định dạng JSON hợp lệ.',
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
        message: 'Không thể đọc dữ liệu phản hồi JSON từ máy chủ.',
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
      message: 'Không thể kết nối tới máy chủ Clean Core. Vui lòng kiểm tra kết nối mạng.',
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

export function canonicalRevision(revision: number): number {
  if (!Number.isInteger(revision) || revision < 0) {
    throw new CleanCoreApiError({
      message: 'Giá trị revision không hợp lệ.',
      status: 400,
      kind: 'config',
      code: 'INVALID_REVISION',
    })
  }
  return revision
}
