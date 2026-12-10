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
