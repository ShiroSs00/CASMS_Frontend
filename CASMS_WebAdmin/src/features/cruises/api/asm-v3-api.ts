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
    && (item.maxQuantity === null || typeof item.maxQuantity === 'number'
      && Number.isSafeInteger(item.maxQuantity) && item.maxQuantity > 0))) throw invalid()
  return value
}
export type ServiceSalePriceView = { scheduleId: string; amount: string | number; currency: string; reason: string; cruiseRevision: number }
export type InternalGuidanceResult = {
  activityId: string
  internalGuidanceSource: boolean
  responsibleUserId: string
  price: string | number
  currencyCode: string
}
export type AssignedCompanyStaffCandidate = {
  userId: string
  cruiseId: string | null
  username: string | null
  fullName: string
  roleInCruise: string | null
  status: string
}

export function decodeInternalGuidanceResult(
  value: unknown,
  expectedActivityId: string,
  expectedUserId: string,
): InternalGuidanceResult {
  if (
    !row(value)
    || value.activityId !== expectedActivityId
    || value.internalGuidanceSource !== true
    || value.responsibleUserId !== expectedUserId
    || !decimal(value.price)
    || Number(value.price) !== 0
    || value.currencyCode !== 'VND'
  ) {
    throw new ApiError('Chưa xác minh được kết quả cấu hình hướng dẫn nội bộ từ máy chủ.', 502)
  }
  return {
    activityId: expectedActivityId,
    internalGuidanceSource: true,
    responsibleUserId: expectedUserId,
    price: value.price,
    currencyCode: 'VND',
  }
}

export function decodeAssignedStaffCandidates(
  value: unknown,
  expectedCruiseId?: string,
): AssignedCompanyStaffCandidate[] {
  if (!Array.isArray(value)) {
    throw new ApiError('Chưa xác minh được danh sách nhân viên công ty đã phân công cho chuyến.', 502)
  }
  const candidates: AssignedCompanyStaffCandidate[] = []
  for (const item of value) {
    if (!row(item) || !text(item.userId) || !item.userId.trim()) {
      throw new ApiError('Dữ liệu nhân viên phân công chuyến không hợp lệ.', 502)
    }
    const candidateCruiseId = item.cruiseId == null ? null : text(item.cruiseId) ? item.cruiseId.trim() : undefined
    if (candidateCruiseId === undefined) {
      throw new ApiError('Dữ liệu mã chuyến của nhân viên phân công không hợp lệ.', 502)
    }
    if (expectedCruiseId && candidateCruiseId && candidateCruiseId !== expectedCruiseId) {
      throw new ApiError('Danh sách nhân viên phân công không khớp với chuyến đang xem.', 502)
    }
    const status = text(item.status) ? item.status.trim().toUpperCase() : ''
    if (status !== 'ACTIVE') continue
    const fullName = text(item.fullName) && item.fullName.trim()
      ? item.fullName.trim()
      : text(item.staffName) && item.staffName.trim()
        ? item.staffName.trim()
        : text(item.username) && item.username.trim()
          ? item.username.trim()
          : item.userId
    candidates.push({
      userId: item.userId,
      cruiseId: candidateCruiseId,
      username: text(item.username) ? item.username : null,
      fullName,
      roleInCruise: text(item.roleInCruise) ? item.roleInCruise : null,
      status,
    })
  }
  return candidates
}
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
  async options(cruiseId: string, target: SupplyTarget, signal?: AbortSignal) {
    return decodeServiceSupplyOptions(await apiRequest<unknown>(targetPath(cruiseId, target) + '/options', { signal }))
  },
  async select(cruiseId: string, target: SupplyTarget, offeringId: string, quantity: string) {
    const problem = quantityError(quantity)
    if (problem) throw new ApiError(problem, 422)
    const value = await apiRequest<unknown>(targetPath(cruiseId, target), {
      method: 'POST', body: { offeringId, quantity: Number(quantity) },
    })
    if (!selection(value) || !value.supplierId || selectionKind(value) !== target.kind || selectionOccurrenceId(value) !== target.id
      || value.offeringId !== offeringId || value.status !== 'DRAFT' || Number(value.quantity) !== Number(quantity)) throw invalid()
    return value
  },
  cancel(cruiseId: string, target: SupplyTarget) {
    return apiRequest<void>(targetPath(cruiseId, target), { method: 'DELETE' })
  },
  async configureInternalGuidance(cruiseId: string, activityId: string, responsibleUserId: string): Promise<InternalGuidanceResult> {
    if (!responsibleUserId.trim()) {
      throw new ApiError('Chọn nhân viên công ty đã được CRM phân công vào chuyến.', 422)
    }
    const value = await apiRequest<unknown>(
      `${selectionPath(cruiseId)}/programs/ACTIVITY/${encodeURIComponent(activityId)}/internal-guidance`,
      { method: 'PUT', body: { responsibleUserId: responsibleUserId.trim() } },
    )
    return decodeInternalGuidanceResult(value, activityId, responsibleUserId.trim())
  },
  async assignedStaffCandidates(cruiseId: string, signal?: AbortSignal): Promise<AssignedCompanyStaffCandidate[]> {
    return decodeAssignedStaffCandidates(await apiRequest<unknown>(`/cruise/${encodeURIComponent(cruiseId)}/staff`, { signal }), cruiseId)
  },
}

export type AsmHandoffIntent = {
  cruiseId: string
  action: 'ACCEPT' | 'COMPLETE' | 'RETURN'
  revision: number
  response: string
}

function matchesHandoff(task: CruiseWorkTask | undefined, intent: AsmHandoffIntent) {
  const status = { ACCEPT: 'IN_PROGRESS', COMPLETE: 'COMPLETED', RETURN: 'RETURNED' }[intent.action]
  return !!task && task.cruiseId === intent.cruiseId && task.group === 'ASM' &&
    task.revision === intent.revision + 1 && task.status === status && !!task.assignee &&
    (intent.action === 'ACCEPT' ? task.canRespond === true : task.response === intent.response)
}

export async function readAsmHandoff(intent: AsmHandoffIntent) {
  const tasks = await apiRequest<CruiseWorkTask[]>('/cruise-work/inbox')
  if (!Array.isArray(tasks)) throw new Error('Chưa đọc được yêu cầu chuẩn bị hiện hành.')
  const task = tasks.find(row => row.cruiseId === intent.cruiseId && row.group === 'ASM')
  if (matchesHandoff(task, intent)) return 'confirmed'
  const expected = intent.action === 'ACCEPT' ? 'PENDING' : 'IN_PROGRESS'
  return task?.revision === intent.revision && task.status === expected &&
    (intent.action === 'ACCEPT' ? task.canAccept : task.canRespond) ? 'unchanged' : 'changed'
}

export async function respondAsmHandoff(intent: AsmHandoffIntent) {
  const { cruiseId, ...body } = intent
  try {
    const task = await apiRequest<CruiseWorkTask>('/cruise-work/' + encodeURIComponent(cruiseId) + '/ASM', { method: 'PUT', body })
    if (!matchesHandoff(task, intent)) throw new Error('Chưa xác nhận được trạng thái bàn giao.')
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
