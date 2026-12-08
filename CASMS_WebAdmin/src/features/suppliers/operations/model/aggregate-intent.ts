import type { AggregateMenuRequest } from './supply-catalog'
export type AggregateIntent = { key: string; scope: string; payload: string }
export const aggregateIntentScope = (backend: string, actor: string, supplier: string) => `ocevie.supplier-aggregate.v1:${encodeURIComponent(backend)}:${encodeURIComponent(actor)}:${encodeURIComponent(supplier)}`
export function readAggregateIntent(storage: Pick<Storage, 'getItem'>, scope: string): AggregateIntent | null {
  const raw = storage.getItem(scope)
  if (!raw) return null
  const value: unknown = JSON.parse(raw)
  if (!value || typeof value !== 'object' || !('scope' in value) || value.scope !== scope || !('key' in value) || typeof value.key !== 'string' || !/^[0-9a-f-]{36}$/i.test(value.key) || !('payload' in value) || typeof value.payload !== 'string') throw new Error('Không đọc được yêu cầu đang chờ. Không tạo yêu cầu mới trước khi đối chiếu với hỗ trợ.')
  const body = JSON.parse(value.payload)
  if (!body || typeof body !== 'object' || (body.retire === true ? typeof body.menuId !== 'string' || !Number.isSafeInteger(body.expectedVersion) : typeof body.menuName !== 'string' || !Array.isArray(body.items) || !Array.isArray(body.programItems))) throw new Error('Nội dung yêu cầu đang chờ không hợp lệ. Cần đối chiếu trước khi tiếp tục.')
  return value as AggregateIntent
}
export function createAggregateIntent(storage: Pick<Storage, 'getItem' | 'setItem'>, scope: string, body: AggregateMenuRequest): AggregateIntent {
  if (storage.getItem(scope)) throw new Error('Có yêu cầu chưa xác định kết quả. Kiểm tra lại yêu cầu đó trước khi lưu mới.')
  const intent = { key: crypto.randomUUID(), scope, payload: JSON.stringify(body) }
  storage.setItem(scope, JSON.stringify(intent))
  return Object.freeze(intent)
}
export function resolveAggregateIntent(storage: Pick<Storage, 'getItem' | 'removeItem'>, intent: AggregateIntent) {
  const current = readAggregateIntent(storage, intent.scope)
  if (current?.key === intent.key && current.payload === intent.payload) storage.removeItem(intent.scope)
}
