/**
 * Internal Clean Core H03-ASSET GLB Binary Transport Helper (CC-FE-01G).
 *
 * Canonical BE endpoint: GET /api/ship-models/{modelId}/versions/{versionId}/asset
 * BE Authorization (FleetModels.java @ 9d2cbd76 V25 RBAC-R2):
 * - Strictly INTERNAL: ADMIN, OPERATIONS_MANAGER, CRUISE_MANAGER, ACTIVITY_SERVICE_MANAGER,
 *   STAFF_MANAGER, and SHIP_MANAGER (provisionable active model or assigned pinned version).
 * - Anonymous -> 401; PASSENGER / FINANCE_OFFICER / SUPPLIER -> 403.
 * - Metadata-only model versions -> 404.
 *
 * Scope boundary: TRANSPORT_READY only in P01.
 * Full metadata/manifest & Three.js viewer integration stays in P02.
 * Public WebBooking 3D Explorer remains WAIT_BE (CF-06) — NEVER use this helper for public/customer access.
 */

import { resolveCleanCoreApiBaseUrl } from './clean-core-env'
import { CleanCoreApiError, parseCleanCoreHttpError } from './clean-core-errors'
import {
  getCleanCoreAccessToken,
  getCleanCoreSessionGeneration,
  notifyCleanCoreUnauthorized,
  trackCleanCoreController,
} from './clean-core-session'

const STRICT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const GLB_MAGIC_LE = 0x46546c67 // ASCII "glTF"
const GLB_VERSION_2 = 2
const GLB_HEADER_BYTES = 12

export type CleanCoreModelAssetResult = {
  bytes: ArrayBuffer
  contentType: string
  etag: string | null
  byteLength: number
}

export type FetchModelVersionAssetOptions = {
  modelId: string
  versionId: string
  signal?: AbortSignal
  timeoutMs?: number
  stallTimeoutMs?: number
  onProgress?: (loaded: number, total: number | null) => void
  fetchImpl?: typeof fetch
}

export function buildInternalModelAssetPath(modelId: string, versionId: string): string {
  if (!STRICT_UUID.test(modelId) || !STRICT_UUID.test(versionId)) {
    throw new CleanCoreApiError({
      message: 'Mã mô hình hoặc mã phiên bản 3D không hợp lệ (yêu cầu UUID chuẩn).',
      status: 400,
      kind: 'config',
      code: 'INVALID_ASSET_UUID',
    })
  }
  return `/ship-models/${modelId}/versions/${versionId}/asset`
}

export function assertValidGlb2Binary(buffer: ArrayBuffer): void {
  if (buffer.byteLength < GLB_HEADER_BYTES) {
    throw new CleanCoreApiError({
      message: 'Tệp mô hình 3D không hợp lệ hoặc bị cắt ngắn.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_GLB_HEADER',
    })
  }
  const view = new DataView(buffer)
  const magic = view.getUint32(0, true)
  const version = view.getUint32(4, true)
  const declaredLength = view.getUint32(8, true)
  if (magic !== GLB_MAGIC_LE || version !== GLB_VERSION_2 || declaredLength < GLB_HEADER_BYTES || declaredLength > buffer.byteLength) {
    throw new CleanCoreApiError({
      message: 'Dữ liệu trả về không phải tệp GLB 2.0 hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_GLB_MAGIC',
    })
  }
}

export async function fetchModelVersionAsset(options: FetchModelVersionAssetOptions): Promise<CleanCoreModelAssetResult> {
  const safePath = buildInternalModelAssetPath(options.modelId, options.versionId)
  const baseUrl = resolveCleanCoreApiBaseUrl('/api')
  const url = `${baseUrl}${safePath}`

  const generation = getCleanCoreSessionGeneration()
  const token = getCleanCoreAccessToken()
  if (!token) {
    throw new CleanCoreApiError({
      message: 'Cần đăng nhập tài khoản nội bộ để tải tài nguyên mô hình 3D.',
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
      // Prevent cross-account browser HTTP cache reuse when switching roles/users on same workstation.
      cache: 'no-store',
    })
    resetStallTimer()

    if (generation !== getCleanCoreSessionGeneration()) {
      throw new CleanCoreApiError({
        message: 'Phiên đăng nhập đã thay đổi. Tải mô hình 3D đã được hủy.',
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

    const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
    if (contentType.includes('text/html') || contentType.includes('application/json') || contentType.includes('text/plain')) {
      throw new CleanCoreApiError({
        message: 'Máy chủ trả về nội dung không phải tệp nhị phân GLB.',
        status: response.status,
        kind: 'malformed',
        code: 'UNEXPECTED_ASSET_CONTENT_TYPE',
      })
    }

    const contentLengthHeader = response.headers.get('content-length')
    const parsedLength = contentLengthHeader ? Number(contentLengthHeader) : NaN
    const total = Number.isFinite(parsedLength) && parsedLength > 0 ? parsedLength : null

    let buffer: ArrayBuffer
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
              message: 'Phiên đăng nhập đã thay đổi trong lúc tải mô hình 3D.',
              status: 0,
              kind: 'abort',
              code: 'SESSION_CHANGED',
            })
          }
          if (value) {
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
      buffer = merged.buffer
    } else {
      buffer = await response.arrayBuffer()
      options.onProgress?.(buffer.byteLength, total ?? buffer.byteLength)
    }

    if (generation !== getCleanCoreSessionGeneration()) {
      throw new CleanCoreApiError({
        message: 'Phiên đăng nhập đã thay đổi. Dữ liệu mô hình 3D cũ bị loại bỏ.',
        status: 0,
        kind: 'abort',
        code: 'SESSION_CHANGED',
      })
    }

    assertValidGlb2Binary(buffer)

    return {
      bytes: buffer,
      contentType: contentType || 'model/gltf-binary',
      etag: response.headers.get('etag'),
      byteLength: buffer.byteLength,
    }
  } catch (err) {
    if (err instanceof CleanCoreApiError) throw err
    if (timedOut) {
      throw new CleanCoreApiError({
        message: 'Hết thời gian kết nối tải mô hình 3D. Vui lòng thử tải lại.',
        status: 0,
        kind: 'timeout',
        code: 'ASSET_TIMEOUT',
        retryableRead: true,
      })
    }
    if (controller.signal.aborted) {
      throw new CleanCoreApiError({
        message: 'Quá trình tải mô hình 3D bị gián đoạn. Vui lòng thử tải lại.',
        status: 0,
        kind: 'abort',
        code: 'ASSET_ABORTED',
      })
    }
    throw new CleanCoreApiError({
      message: 'Không thể tải tệp mô hình 3D từ máy chủ.',
      status: 0,
      kind: 'network',
      code: 'ASSET_NETWORK_ERROR',
      retryableRead: true,
    })
  } finally {
    clearTimeout(totalTimer)
    if (stallTimer !== undefined) clearTimeout(stallTimer)
    untrack()
    options.signal?.removeEventListener('abort', onExternalAbort)
  }
}
