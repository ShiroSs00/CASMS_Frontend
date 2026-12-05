import { apiRequest } from '@/shared/api'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import type { CruiseWorkTask } from '../components/CruiseWorkHandoff'

export type SupplyKind = 'SERVICE' | 'ACTIVITY' | 'SHORE'
export type SupplyTarget = { kind: SupplyKind; id: string; name: string }

type SupplyCommercialTerms = {
  supplierId: string
  offeringId: string
  stationId: string | null
  unitCost: number
  currency: string
  unit: string
  costComponent: string
  engagementType: string | null
}

export type SupplySelection = SupplyCommercialTerms & {
  assignmentId: string
  serviceScheduleId: string | null
  activityId: string | null
  excursionId: string | null
  quantity: number
  status: string
}

export type SupplyOption = SupplyCommercialTerms & {
  code: string
  supplierName: string
  maxQuantity: number | null
  selectable: boolean
}

const selectionPath = (cruiseId: string) => '/cruise-plans/' + encodeURIComponent(cruiseId) + '/service-supply'

function targetPath(cruiseId: string, target: SupplyTarget) {
  const id = encodeURIComponent(target.id)
  return selectionPath(cruiseId) + (target.kind === 'SERVICE' ? '/' + id : '/programs/' + target.kind + '/' + id)
}

export function selectionsFor(rows: SupplySelection[], target: SupplyTarget) {
  const key = target.kind === 'SERVICE' ? 'serviceScheduleId' : target.kind === 'ACTIVITY' ? 'activityId' : 'excursionId'
  return rows.filter(row => row[key] === target.id)
}

function validTerms(row: SupplyCommercialTerms | null) {
  return Boolean(row && typeof row.offeringId === 'string' && typeof row.supplierId === 'string' &&
    Number.isFinite(row.unitCost) && row.unitCost >= 0 && typeof row.currency === 'string' &&
    typeof row.unit === 'string' && typeof row.costComponent === 'string')
}

export const asmSupplyApi = {
  async list(cruiseId: string, signal?: AbortSignal) {
    const rows = await apiRequest<SupplySelection[]>(selectionPath(cruiseId), { signal })
    if (!Array.isArray(rows) || rows.some(row => !validTerms(row) || !row.assignmentId || !row.status || !Number.isFinite(row.quantity) || row.quantity <= 0)) {
      throw new Error('Dữ liệu nguồn cung chưa đọc được.')
    }
    return rows
  },
  async options(cruiseId: string, target: SupplyTarget, signal?: AbortSignal) {
    const rows = await apiRequest<SupplyOption[]>(targetPath(cruiseId, target) + '/options', { signal })
    if (!Array.isArray(rows) || rows.some(row => !validTerms(row) || typeof row.supplierName !== 'string' ||
        typeof row.selectable !== 'boolean' || (row.maxQuantity != null && !Number.isSafeInteger(row.maxQuantity)))) {
      throw new Error('Dữ liệu phương án cung ứng chưa đọc được.')
    }
    return rows
  },
  select(cruiseId: string, target: SupplyTarget, offeringId: string, quantity: string) {
    return apiRequest<SupplySelection>(targetPath(cruiseId, target), {
      method: 'POST', body: { offeringId, quantity },
    })
  },
  cancel(cruiseId: string, target: SupplyTarget) {
    return apiRequest<void>(targetPath(cruiseId, target), { method: 'DELETE' })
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
  }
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
