import type { WorkforceDuty } from './supplier-workforce'

export type PendingWorkforceMutation =
  | {
      kind: 'TEAM'
      actorId: string
      cruiseId: string
      teamId: string
      expectedTeamRevision: number
      planningMode: boolean
      existingAssignmentIds: ReadonlySet<string>
    }
  | {
      kind: 'INDIVIDUAL'
      actorId: string
      cruiseId: string
      offeringId: string
      duty: WorkforceDuty
      memberIds: string[]
      existingAssignmentIds: ReadonlySet<string>
    }
  | {
      kind: 'CANCEL'
      actorId: string
      cruiseId: string
      assignmentId: string
    }


const key = (actorId: string, cruiseId: string) => `casms:workforce-pending:${actorId}:${cruiseId}`
type StorageAccess = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
export function persistWorkforcePending(actorId: string, cruiseId: string, intent: PendingWorkforceMutation | null, storage?: StorageAccess): boolean {
  try {
    const target = storage ?? window.sessionStorage
    if (!intent) { target.removeItem(key(actorId, cruiseId)); return target.getItem(key(actorId, cruiseId)) === null }
    const data = JSON.stringify({ ...intent, ...('existingAssignmentIds' in intent ? { existingAssignmentIds: [...intent.existingAssignmentIds] } : {}) })
    target.setItem(key(actorId, cruiseId), data)
    return target.getItem(key(actorId, cruiseId)) === data
  } catch { return false }
}
export function readWorkforcePending(actorId: string, cruiseId: string, storage?: StorageAccess): { intent: PendingWorkforceMutation | null; invalid: boolean } {
  if (typeof window === 'undefined' && !storage) return { intent: null, invalid: false }
  try {
    const raw = (storage ?? window.sessionStorage).getItem(key(actorId, cruiseId))
    if (!raw) return { intent: null, invalid: false }
    const r = JSON.parse(raw)
    const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0
    if (!r || r.actorId !== actorId || r.cruiseId !== cruiseId) throw Error('Invalid scope')
    if (r.kind === 'CANCEL' && text(r.assignmentId)) return { intent: r, invalid: false }
    if (!Array.isArray(r.existingAssignmentIds) || !r.existingAssignmentIds.every(text)) throw Error('Invalid assignments')
    if (r.kind === 'TEAM' && text(r.teamId) && Number.isSafeInteger(r.expectedTeamRevision) && r.expectedTeamRevision >= 0 && typeof r.planningMode === 'boolean'
      || r.kind === 'INDIVIDUAL' && text(r.offeringId) && ['CAPTAIN', 'SHIP_CREW', 'HOUSEKEEPING'].includes(r.duty) && Array.isArray(r.memberIds) && r.memberIds.length > 0 && r.memberIds.every(text)) {
      return { intent: { ...r, existingAssignmentIds: new Set(r.existingAssignmentIds) }, invalid: false }
    }
    throw Error('Invalid intent')
  } catch { return { intent: null, invalid: true } }
}

export type PendingCompanyStaffMutation = {
  actorId: string; cruiseId: string
} & ({ kind: 'MANAGERS'; financeOfficerId: string; shipManagerId: string; operationsManagerId: string }
  | { kind: 'ADD'; userId: string; roleInCruise: string }
  | { kind: 'REMOVE'; userId: string })
const companyKey = (actorId: string, cruiseId: string) => `casms:company-staff-pending:${actorId}:${cruiseId}`
export function persistCompanyStaffPending(actorId: string, cruiseId: string, intent: PendingCompanyStaffMutation | null, storage?: StorageAccess): boolean {
  try {
    const target = storage ?? window.sessionStorage, key = companyKey(actorId, cruiseId)
    if (!intent) { target.removeItem(key); return target.getItem(key) === null }
    const raw = JSON.stringify(intent); target.setItem(key, raw); return target.getItem(key) === raw
  } catch { return false }
}
export function readCompanyStaffPending(actorId: string, cruiseId: string, storage?: StorageAccess): { intent: PendingCompanyStaffMutation | null; invalid: boolean } {
  try {
    const raw = (storage ?? window.sessionStorage).getItem(companyKey(actorId, cruiseId))
    if (!raw) return { intent: null, invalid: false }
    const r = JSON.parse(raw), text = (v: unknown) => typeof v === 'string' && v.trim().length > 0
    if (r?.actorId !== actorId || r?.cruiseId !== cruiseId) throw Error('Invalid scope')
    if (r.kind === 'MANAGERS' && [r.financeOfficerId,r.shipManagerId,r.operationsManagerId].every(text)
      || r.kind === 'ADD' && text(r.userId) && text(r.roleInCruise)
      || r.kind === 'REMOVE' && text(r.userId)) return { intent: r, invalid: false }
    throw Error('Invalid intent')
  } catch { return { intent: null, invalid: true } }
}
export function companyStaffMutationConfirmed(intent: PendingCompanyStaffMutation, summary: import('./supplier-workforce').WorkforceSummary): boolean {
  if (intent.kind === 'MANAGERS') return summary.managers.financeOfficerId === intent.financeOfficerId
    && summary.managers.shipManagerId === intent.shipManagerId && summary.managers.operationsManagerId === intent.operationsManagerId
  if (intent.kind === 'ADD') return summary.companyStaff.some(row => row.userId === intent.userId && row.roleInCruise === intent.roleInCruise)
  return !summary.companyStaff.some(row => row.userId === intent.userId)
}
