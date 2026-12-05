import { ApiError, apiRequest, getApiAccessToken, getApiBaseUrl } from '@/shared/api'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { getSessionAccess, hasPermissions } from '@/shared/auth'
import { canonicalDecimal, isTax, type Charge, type ChargeKind, type ChargeRecord } from '../model/passenger-charge'

export type PortOption = { portId: string; portName: string; countryCode: string }

export type ChargeFilters = Record<string, string | boolean | undefined>
const path = (kind: ChargeKind) => kind === 'tax' ? '/tax-rates' : '/port-passenger-fees'
const invalid = () => new ApiError('Chưa xác minh được dữ liệu danh mục.', 502)

function decode(value: unknown, kind: ChargeKind): ChargeRecord {
  const row = value as ChargeRecord
  if (!row || typeof row.id !== 'string' || !row.data || !Number.isFinite(Date.parse(row.updatedAt)) ||
      typeof row.data.nameVi !== 'string' || typeof row.data.active !== 'boolean' ||
      typeof row.data.effectiveFrom !== 'string' || isTax(row.data) !== (kind === 'tax')) throw invalid()
  const amount = String(isTax(row.data) ? row.data.rate : row.data.amount)
  const exponent = /^(\d+)(?:\.(\d+))?e-(\d{1,2})$/i.exec(amount)
  const plain = exponent ? '0.' + '0'.repeat(Math.max(0, Number(exponent[3]) - exponent[1].length)) + exponent[1] + (exponent[2] ?? '') : amount
  if (!/^\d+(?:\.\d+)?$/.test(plain)) throw invalid()
  return { ...row, data: isTax(row.data) ? { ...row.data, rate: canonicalDecimal(plain) } : { ...row.data, amount: canonicalDecimal(plain) } }
}

async function readFees(filters: ChargeFilters, signal?: AbortSignal): Promise<unknown> {
  const token = getApiAccessToken()
  const access = getSessionAccess()
  const requirement = { mode: 'ALL', roles: ['OPERATIONS_MANAGER'], permissions: ['PORT_READ'] } as const
  if (!token || !hasPermissions(access, requirement)) throw new ApiError('Bạn không có quyền đọc danh mục phí.', 403)
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== '') query.set(key, String(value))
  const timeout = AbortSignal.timeout(20000)
  const response = await fetch(getApiBaseUrl() + path('fee') + (query.size ? '?' + query : ''), {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout, headers: { Accept: 'application/json', Authorization: 'Bearer ' + token },
  })
  // Preserve BigDecimal numeric tokens before parsing. Quoted strings are copied intact.
  const source = await response.text()
  if (signal?.aborted || getSessionAccess().userId !== access.userId || token !== getApiAccessToken() ||
      !hasPermissions(getSessionAccess(), requirement)) throw new ApiError('Phiên truy cập đã thay đổi.', 403)
  let payload: { success?: boolean; code?: string; data?: unknown }
  try {
    payload = JSON.parse(source.replace(/"(?:[^"\\]|\\.)*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
      item => item.startsWith('"') ? item : '"' + item + '"'))
  } catch {
    if (!response.ok) throw new ApiError('Không đọc được danh mục phí hành khách.', response.status)
    throw invalid()
  }
  if (!response.ok || !payload?.success) throw new ApiError(businessErrorMessage(payload?.code, ''), response.status, payload?.code)
  return payload.data
}

async function list(kind: ChargeKind, filters: ChargeFilters, signal?: AbortSignal) {
  const value = kind === 'fee' ? await readFees(filters, signal) : await apiRequest<unknown>(path(kind), { query: filters, signal })
  if (!Array.isArray(value)) throw invalid()
  return value.map(row => decode(row, kind))
}

export const passengerChargeApi = {
  list,
  ports: (signal: AbortSignal) => apiRequest<PortOption[]>('/ports/active', { signal }),
  async save(kind: ChargeKind, input: Charge, before?: ChargeRecord) {
    const scope = isTax(input) ? { taxCode: input.taxCode, countryCode: input.countryCode } :
      { portId: input.portId, trafficScope: input.trafficScope, passengerScope: input.passengerScope, chargeEvent: input.chargeEvent }
    if (before) {
      const current = (await list(kind, scope)).find(row => row.id === before.id)
      if (!current || current.updatedAt !== before.updatedAt) throw new ApiError('Bản ghi đã thay đổi. Tải lại danh mục trước khi lưu.', 409)
    }
    const saved = await apiRequest<unknown>(path(kind) + (before ? '/' + encodeURIComponent(before.id) : ''), {
      method: before ? 'PUT' : 'POST', body: input,
    })
    const savedId = (saved as Partial<ChargeRecord>)?.id
    if (typeof savedId !== 'string') throw invalid()
    const verified = (await list(kind, scope).catch(() => { throw invalid() })).find(row => row.id === savedId && row.data.effectiveFrom === input.effectiveFrom)
    if (!verified) throw invalid()
    const inputAmount = isTax(input) ? input.rate : input.amount
    const actualAmount = isTax(verified.data) ? verified.data.rate : verified.data.amount
    if (canonicalDecimal(inputAmount) !== actualAmount) throw invalid()
    return verified
  },
}
