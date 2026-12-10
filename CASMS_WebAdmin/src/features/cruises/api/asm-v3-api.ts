import { ApiError, apiRequest } from '@/shared/api'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import type { CruiseWorkTask } from '../components/CruiseWorkHandoff'

import { quantityError, selectionKind, selectionOccurrenceId, type ServiceSupplySelection, type ServiceSupplyOption, type SupplyOccurrence } from '../model/service-supply'
export type SupplyTarget = Pick<SupplyOccurrence, 'kind' | 'id' | 'name'>
export type SupplySelection = ServiceSupplySelection
export type SupplyOption = ServiceSupplyOption

type Row = Record<string, unknown>
const row = (value: unknown): value is Row => value !== null && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown): value is string => typeof value === 'string'
const nullableText = (value: unknown): value is string | null => value === null || text(value)
const decimal = (value: unknown): value is string | number => (typeof value === 'number'
  || typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value)) && Number.isFinite(Number(value)) && Number(value) >= 0
const nullableDecimal = (value: unknown) => value === null || decimal(value)
const invalid = () => new ApiError('Chưa xác minh được dữ liệu nguồn cung dịch vụ. Tải lại trước khi thao tác.', 502)
function selection(value: unknown): value is ServiceSupplySelection {
  return row(value) && text(value.assignmentId) && nullableText(value.serviceScheduleId)
    && nullableText(value.supplierId) && nullableText(value.offeringId) && nullableText(value.stationId) && decimal(value.quantity)
    && Number(value.quantity) > 0 && nullableDecimal(value.unitCost) && nullableText(value.currency)
    && nullableText(value.unit) && nullableText(value.costComponent) && nullableText(value.engagementType)
    && text(value.status) && nullableText(value.activityId) && nullableText(value.excursionId)
}
export function decodeServiceSupply(value: unknown): ServiceSupplySelection[] {
  if (!Array.isArray(value) || !value.every(selection)) throw invalid()
  return value
}
export function decodeServiceSupplyOptions(value: unknown): ServiceSupplyOption[] {
  if (!Array.isArray(value) || !value.every((item): item is ServiceSupplyOption => row(item)
    && text(item.offeringId) && text(item.code) && text(item.supplierId) && text(item.supplierName)
    && nullableText(item.stationId) && decimal(item.unitCost) && text(item.currency) && text(item.unit)
    && text(item.costComponent) && nullableText(item.engagementType) && typeof item.selectable === 'boolean'
    && typeof item.planningReady === 'boolean' && typeof item.operationalReady === 'boolean'
    && (item.dataOrigin === 'OPERATIONAL' || item.dataOrigin === 'ESTIMATE')
    && Array.isArray(item.operationalBlockers) && item.operationalBlockers.every(text)
    && (item.maxQuantity === null || typeof item.maxQuantity === 'number'
      && Number.isSafeInteger(item.maxQuantity) && item.maxQuantity > 0))) throw invalid()
  return value
}
export type ServiceSalePriceView = { scheduleId: string; amount: string | number; currency: string; reason: string; cruiseRevision: number }
const selectionPath = (cruiseId: string) => '/cruise-plans/' + encodeURIComponent(cruiseId) + '/service-supply'

function targetPath(cruiseId: string, target: SupplyTarget) {
  const id = encodeURIComponent(target.id)
  return selectionPath(cruiseId) + (target.kind === 'SERVICE' ? '/' + id : '/programs/' + target.kind + '/' + id)
}

export function selectionsFor(rows: SupplySelection[], target: SupplyTarget) {
  const key = target.kind === 'SERVICE' ? 'serviceScheduleId' : target.kind === 'ACTIVITY' ? 'activityId' : 'excursionId'
  return rows.filter(row => selectionKind(row) === target.kind && row[key] === target.id)
}

export const asmSupplyApi = {
  saveServiceSalePrice: async (cruiseId: string, scheduleId: string, revision: number, amount: string, reason: string): Promise<ServiceSalePriceView> => {
    if (!Number.isSafeInteger(revision) || revision < 0 || !/^\d{1,15}$/.test(amount.trim()) || !reason.trim() || reason.trim().length > 1000) {
      throw new ApiError('Nhập giá bán nguyên VND từ 0 trở lên, tối đa 15 chữ số và lý do không quá 1.000 ký tự.', 422)
    }
    const value = await apiRequest<unknown>(`/cruise-plans/${encodeURIComponent(cruiseId)}/service-schedules/${encodeURIComponent(scheduleId)}/sale-price`, {
      method: 'PUT', ifMatch: revision, body: { amount: Number(amount), reason: reason.trim() },
    })
    if (!row(value) || value.scheduleId !== scheduleId || !decimal(value.amount) || Number(value.amount) !== Number(amount)
      || value.currency !== 'VND' || value.reason !== reason.trim() || value.cruiseRevision !== revision + 1) throw new ApiError('Chưa đọc được xác nhận ghi giá bán từ máy chủ.', 502)
    return { scheduleId, amount: value.amount, currency: value.currency, reason: value.reason, cruiseRevision: revision + 1 }
  },
  async list(cruiseId: string, signal?: AbortSignal) {
    return decodeServiceSupply(await apiRequest<unknown>(selectionPath(cruiseId), { signal }))
  },
  async options(cruiseId: string, target: SupplyTarget, signal?: AbortSignal, includePlanning = false) {
    const query = includePlanning ? '?includePlanning=true' : ''
    return decodeServiceSupplyOptions(await apiRequest<unknown>(targetPath(cruiseId, target) + '/options' + query, { signal }))
  },
  async select(
    cruiseId: string,
    target: SupplyTarget,
    offeringId: string,
    quantity: string,
    options?: { allowPlanningEstimate?: boolean },
  ) {
    const problem = quantityError(quantity)
    if (problem) throw new ApiError(problem, 422)
    const body: { offeringId: string; quantity: number; allowPlanningEstimate?: true } = options?.allowPlanningEstimate === true
      ? { offeringId, quantity: Number(quantity), allowPlanningEstimate: true }
      : { offeringId, quantity: Number(quantity) }
    const value = await apiRequest<unknown>(targetPath(cruiseId, target), {
      method: 'POST', body,
    })
    if (!selection(value) || !value.supplierId || selectionKind(value) !== target.kind || selectionOccurrenceId(value) !== target.id
      || value.offeringId !== offeringId || value.status !== 'DRAFT' || Number(value.quantity) !== Number(quantity)) throw invalid()
    return value
  },
  cancel(cruiseId: string, target: SupplyTarget) {
    return apiRequest<void>(targetPath(cruiseId, target), { method: 'DELETE' })
  },
  removeCruiseService(cruiseId: string, serviceId: string, expectedCruiseRevision: number) {
    if (!Number.isSafeInteger(expectedCruiseRevision) || expectedCruiseRevision < 0) {
      throw new ApiError('Thiếu phiên bản chuyến khởi hành hợp lệ để gỡ dịch vụ.', 409, 'STALE_REVISION')
    }
    return apiRequest<void>(`/cruise-plans/${encodeURIComponent(cruiseId)}/services/${encodeURIComponent(serviceId)}`, {
      method: 'DELETE',
      ifMatch: expectedCruiseRevision,
    })
  },
  removeCruiseActivity(cruiseId: string, activityId: string, expectedCruiseRevision: number) {
    if (!Number.isSafeInteger(expectedCruiseRevision) || expectedCruiseRevision < 0) {
      throw new ApiError('Thiếu phiên bản chuyến khởi hành hợp lệ để gỡ hoạt động.', 409, 'STALE_REVISION')
    }
    return apiRequest<void>(`/cruise-plans/${encodeURIComponent(cruiseId)}/activities/${encodeURIComponent(activityId)}`, {
      method: 'DELETE',
      ifMatch: expectedCruiseRevision,
    })
  },
}

export type AsmHandoffIntent = {
  cruiseId: string
  action: 'ACCEPT' | 'COMPLETE' | 'RETURN'
  revision: number
  response: string
  actorId: string
}

function normalizedId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function hasAssigneeIdField(task: CruiseWorkTask | undefined): boolean {
  return Boolean(task && Object.prototype.hasOwnProperty.call(task, 'assigneeId') && task.assigneeId !== undefined)
}

function unverifiedIdentityError(task: CruiseWorkTask | undefined): ApiError {
  if (task && !hasAssigneeIdField(task)) {
    return new ApiError(
      'Máy chủ chưa trả định danh người phụ trách để xác minh thao tác. Tải lại và đối chiếu trạng thái trước khi thao tác tiếp.',
      502,
    )
  }
  return new ApiError(
    'Chưa xác minh được định danh người thực hiện cho trạng thái bàn giao. Đối chiếu lại trạng thái trước khi thao tác tiếp.',
    502,
  )
}

export function matchesHandoff(task: CruiseWorkTask | undefined, intent: AsmHandoffIntent): boolean {
  const actorId = normalizedId(intent.actorId)
  if (!actorId || !task || task.cruiseId !== intent.cruiseId || task.group !== 'ASM') return false
  const status = { ACCEPT: 'IN_PROGRESS', COMPLETE: 'COMPLETED', RETURN: 'RETURNED' }[intent.action]
  if (task.revision !== intent.revision + 1 || task.status !== status) return false
  const assigneeId = normalizedId(task.assigneeId)
  if (!assigneeId || assigneeId !== actorId) return false
  if (intent.action === 'ACCEPT') return task.canRespond === true
  return task.response === intent.response
}

export function classifyAsmHandoffReadback(
  task: CruiseWorkTask | undefined,
  intent: AsmHandoffIntent,
): 'confirmed' | 'unchanged' | 'changed' {
  const actorId = normalizedId(intent.actorId)
  if (!actorId || !task || task.cruiseId !== intent.cruiseId || task.group !== 'ASM') return 'changed'
  if (matchesHandoff(task, intent)) return 'confirmed'
  if (task.revision !== intent.revision) return 'changed'
  if (intent.action === 'ACCEPT') {
    const assigneeId = normalizedId(task.assigneeId)
    return task.status === 'PENDING' && task.canAccept === true && !assigneeId ? 'unchanged' : 'changed'
  }
  const assigneeId = normalizedId(task.assigneeId)
  return task.status === 'IN_PROGRESS' && task.canRespond === true && Boolean(assigneeId) && assigneeId === actorId
    ? 'unchanged'
    : 'changed'
}

export async function readAsmHandoff(intent: AsmHandoffIntent) {
  if (!normalizedId(intent.actorId)) {
    throw new ApiError('Chưa xác minh được tài khoản phiên hiện hành để đối chiếu bàn giao.', 401)
  }
  const tasks = await apiRequest<CruiseWorkTask[]>('/cruise-work/inbox')
  if (!Array.isArray(tasks)) throw new Error('Chưa đọc được yêu cầu chuẩn bị hiện hành.')
  const task = tasks.find(row => row.cruiseId === intent.cruiseId && row.group === 'ASM')
  return classifyAsmHandoffReadback(task, intent)
}

export async function respondAsmHandoff(intent: AsmHandoffIntent) {
  if (!normalizedId(intent.actorId)) {
    throw new ApiError('Chưa xác minh được phiên người dùng hiện hành. Vui lòng tải lại trang.', 401)
  }
  const { cruiseId, actorId: _actorId, ...body } = intent
  void _actorId
  try {
    const task = await apiRequest<CruiseWorkTask>('/cruise-work/' + encodeURIComponent(cruiseId) + '/ASM', { method: 'PUT', body })
    if (!matchesHandoff(task, intent)) throw unverifiedIdentityError(task)
  } catch (cause) {
    if (!mutationOutcomeUnknown(cause)) throw cause
    if (await readAsmHandoff(intent).catch(() => null) !== 'confirmed') throw cause
    return
  }
  if (await readAsmHandoff(intent) !== 'confirmed') throw new ApiError('Chưa xác nhận được trạng thái bàn giao từ dữ liệu hiện hành.', 502)
}

export type CompletionIssue = { code: string; kind: string; id: string | null; message: string }

export function decodeCompletionIssues(input: unknown): CompletionIssue[] | null {
  if (!Array.isArray(input)) return null
  const issues: CompletionIssue[] = []
  for (const value of input) {
    if (!value || typeof value !== 'object') return null
    const { code, kind, id, message } = value as Record<string, unknown>
    if (typeof code !== 'string' || typeof kind !== 'string' || typeof message !== 'string' ||
        (id != null && typeof id !== 'string')) return null
    issues.push({ code, kind, id: id ?? null, message })
  }
  return issues
}
