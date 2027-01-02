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
  recordCleanCoreServerDate,
  trackCleanCoreController,
} from './clean-core-session.ts'

const DEFAULT_TIMEOUT_MS = 15000

const ALLOWED_HEADER_NAMES = new Set(['idempotency-key', 'accept'])

const UUID_SEG = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

// Extensible per batch; P04 WebBooking Clean Core explicit allowlist (zero wildcards, zero internal paths).
const APPROVED_JSON_PATHS: readonly RegExp[] = [
  // Auth & Passenger Identity
  /^\/auth\/register$/,
  /^\/auth\/login$/,
  /^\/auth\/activate$/,
  /^\/auth\/me$/,
  /^\/auth\/register-phone$/,
  /^\/auth\/activate-passenger$/,
  /^\/auth\/activate-passenger\/resend$/,
  /^\/auth\/forgot-password$/,
  /^\/auth\/reset-password$/,
  /^\/auth\/change-password$/,
  // Public Cruise Discovery, Detail, Availability & Quote
  /^\/public\/cruises$/,
  new RegExp(`^/public/cruises/${UUID_SEG}$`, 'i'),
  new RegExp(`^/public/cruises/${UUID_SEG}/available-cabins$`, 'i'),
  new RegExp(`^/public/cruises/${UUID_SEG}/quote$`, 'i'),
  // Passenger Bookings Lifecycle
  /^\/bookings$/,
  /^\/bookings\/me$/,
  new RegExp(`^/bookings/${UUID_SEG}$`, 'i'),
  new RegExp(`^/bookings/${UUID_SEG}/cancel$`, 'i'),
  new RegExp(`^/bookings/${UUID_SEG}/entitlements$`, 'i'),
  new RegExp(`^/bookings/${UUID_SEG}/provisioning-status$`, 'i'),
  new RegExp(`^/bookings/${UUID_SEG}/passengers/${UUID_SEG}/qr$`, 'i'),
  new RegExp(`^/bookings/${UUID_SEG}/passengers/${UUID_SEG}/qr/revoke$`, 'i'),
  // Passenger Personal Workspace & Claims
  /^\/passenger\/me\/home$/,
  /^\/passenger\/me\/profile$/,
  /^\/passenger\/me\/trips$/,
  new RegExp(`^/passenger/me/trips/${UUID_SEG}$`, 'i'),
  new RegExp(`^/passenger/me/trips/${UUID_SEG}/ship-map$`, 'i'),
  /^\/passenger\/me\/claims\/request$/,
  /^\/passenger\/me\/claims\/verify$/,
]

const APPROVED_BINARY_PATHS: readonly RegExp[] = [
  new RegExp(`^/passenger/me/trips/${UUID_SEG}/ship-map/asset$`, 'i'),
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
      if (response.status === 401 && options.auth === 'required' && context !== 'change-password') {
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
      message: 'Không thể kết nối tới máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.',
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

export type CleanCoreBinaryAssetResult = {
  bytes: ArrayBuffer
  mimeType: string
  sha256: string | null
  byteLength: number
}

export function validateCleanCoreBinaryPath(path: string): string {
  return validateCleanCoreRelativePath(path, APPROVED_BINARY_PATHS)
}

/**
 * Dedicated authenticated binary downloader for GLB ship-map assets.
 * Never parses binary through the JSON client and validates Content-Type strictly.
 */
export async function cleanCoreBinaryRequest(options: {
  path: string
  signal?: AbortSignal
  timeoutMs?: number
  stallTimeoutMs?: number
  onProgress?: (loaded: number, total: number | null) => void
  bearerOverride?: string
  expectedGeneration?: number
  fetchImpl?: typeof fetch
}): Promise<CleanCoreBinaryAssetResult> {
  const safePath = validateCleanCoreBinaryPath(options.path)
  const baseUrl = resolveCleanCoreApiBaseUrl('/api')
  const url = `${baseUrl}${safePath}`

  const generation = options.expectedGeneration ?? getCleanCoreSessionGeneration()
  const token = options.bearerOverride ?? getCleanCoreAccessToken()
  if (!token) {
    throw new CleanCoreApiError({
      message: 'Vui lòng đăng nhập để tải sơ đồ tàu 3D.',
      status: 401,
      kind: 'http',
      code: 'MISSING_SESSION',
    })
  }

  const controller = new AbortController()
  const untrack = trackCleanCoreController(controller)
  const onExternalAbort = () => controller.abort()
  options.signal?.addEventListener('abort', onExternalAbort, { once: true })
  if (options.signal?.aborted) controller.abort()

  let timedOut = false
  const timeoutMs = options.timeoutMs ?? 90_000
  const stallTimeoutMs = options.stallTimeoutMs ?? 25_000
  const totalTimer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  let stallTimer: ReturnType<typeof setTimeout> | undefined
  const resetStallTimer = () => {
    if (stallTimer !== undefined) clearTimeout(stallTimer)
    stallTimer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, stallTimeoutMs)
  }
  resetStallTimer()

  const doFetch = options.fetchImpl ?? fetch

  try {
    const response = await doFetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'model/gltf-binary, application/octet-stream',
      },
      signal: controller.signal,
      credentials: 'same-origin',
      cache: 'no-store',
    })
    resetStallTimer()

    recordCleanCoreServerDate(response.headers.get('date'))

    if (generation !== getCleanCoreSessionGeneration()) {
      throw new CleanCoreApiError({
        message: 'Phiên đăng nhập đã thay đổi. Tải sơ đồ đã bị hủy.',
        status: 0,
        kind: 'abort',
        code: 'SESSION_CHANGED',
      })
    }

    if (!response.ok) {
      const errorText = await response.text().catch(() => '')
      if (response.status === 401) {
        notifyCleanCoreUnauthorized(generation)
      }
      throw parseCleanCoreHttpError(response.status, errorText, response.headers.get('content-type'), 'asset')
    }

    const mimeType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (mimeType !== 'model/gltf-binary' && mimeType !== 'application/octet-stream') {
      throw new CleanCoreApiError({
        message: 'Tệp mô hình tàu 3D từ máy chủ không đúng định dạng hợp lệ.',
        status: response.status,
        kind: 'malformed',
        code: 'INVALID_BINARY_CONTENT_TYPE',
      })
    }

    const contentLengthHeader = response.headers.get('content-length')
    const parsedLength = contentLengthHeader ? Number(contentLengthHeader) : NaN
    const total = Number.isFinite(parsedLength) && parsedLength > 0 ? parsedLength : null

    let bytes: ArrayBuffer
    if (response.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader()
      const chunks: Uint8Array[] = []
      let loaded = 0
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          resetStallTimer()
          if (generation !== getCleanCoreSessionGeneration()) {
            await reader.cancel().catch(() => {})
            throw new CleanCoreApiError({
              message: 'Phiên đăng nhập đã thay đổi. Tải sơ đồ đã bị hủy.',
              status: 0,
              kind: 'abort',
              code: 'SESSION_CHANGED',
            })
          }
          if (value && value.byteLength > 0) {
            chunks.push(value)
            loaded += value.byteLength
            options.onProgress?.(loaded, total)
          }
        }
      } finally {
        reader.releaseLock()
      }
      const merged = new Uint8Array(loaded)
      let offset = 0
      for (const chunk of chunks) {
        merged.set(chunk, offset)
        offset += chunk.byteLength
      }
      bytes = merged.buffer
    } else {
      bytes = await response.arrayBuffer()
      options.onProgress?.(bytes.byteLength, total ?? bytes.byteLength)
    }

    if (generation !== getCleanCoreSessionGeneration()) {
      throw new CleanCoreApiError({
        message: 'Phiên đăng nhập đã thay đổi. Tải sơ đồ đã bị hủy.',
        status: 0,
        kind: 'abort',
        code: 'SESSION_CHANGED',
      })
    }

    // Validate GLB magic header ("glTF" = 0x67 0x6C 0x54 0x46) when buffer has >= 12 bytes
    if (bytes.byteLength < 12) {
      throw new CleanCoreApiError({
        message: 'Dữ liệu mô hình tàu không đầy đủ.',
        status: response.status,
        kind: 'malformed',
        code: 'INVALID_GLB_PAYLOAD',
      })
    }
    const header = new Uint8Array(bytes, 0, 4)
    if (header[0] !== 0x67 || header[1] !== 0x6c || header[2] !== 0x54 || header[3] !== 0x46) {
      throw new CleanCoreApiError({
        message: 'Tệp mô hình tàu 3D không hợp lệ hoặc bị hỏng.',
        status: response.status,
        kind: 'malformed',
        code: 'INVALID_GLB_MAGIC',
      })
    }

    const shaHeader = response.headers.get('x-asset-sha256')
    return {
      bytes,
      mimeType,
      sha256: shaHeader && shaHeader.trim() ? shaHeader.trim() : null,
      byteLength: bytes.byteLength,
    }
  } catch (err) {
    if (err instanceof CleanCoreApiError) throw err
    if (timedOut) {
      throw new CleanCoreApiError({
        message: 'Hết thời gian chờ tải mô hình tàu 3D. Bạn có thể thử tải lại hoặc xem danh sách boong bên dưới.',
        status: 0,
        kind: 'timeout',
        code: 'REQUEST_TIMEOUT',
        retryableRead: true,
      })
    }
    if (controller.signal.aborted) {
      throw new CleanCoreApiError({
        message: 'Quá trình tải mô hình tàu 3D bị gián đoạn. Vui lòng thử tải lại.',
        status: 0,
        kind: 'abort',
        code: 'REQUEST_ABORTED',
      })
    }
    throw new CleanCoreApiError({
      message: 'Không thể tải tệp mô hình tàu 3D. Bạn vẫn có thể xem danh sách boong và khu vực.',
      status: 0,
      kind: 'network',
      code: 'NETWORK_ERROR',
      retryableRead: true,
    })
  } finally {
    clearTimeout(totalTimer)
    if (stallTimer !== undefined) clearTimeout(stallTimer)
    untrack()
    options.signal?.removeEventListener('abort', onExternalAbort)
  }
}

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
