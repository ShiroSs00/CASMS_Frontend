export type ServiceChoice = {
  id: string
  name: string
  type: string
  capacity: number | null
  requiredStaff: number | null
  createdAt: string | null
}

export type ProposalRowStatus = 'idle' | 'submitting' | 'saved' | 'error'

export type ProposalDraft = ServiceChoice & {
  deckId: string
  note: string
  checked: boolean
  rowStatus: ProposalRowStatus
  rowError: string | null
  rowErrorCode?: string | null
}

export type BatchRowError = {
  serviceId: string
  code: string
  message: string
}

export function proposalErrorField(code?: string | null): 'note' | 'deck' | 'row' {
  if (code === 'SERVICE_LOCATION_NOTE_REQUIRED') return 'note'
  if (code === 'DECK_NOT_ON_CRUISE_SHIP') return 'deck'
  return 'row'
}

function clearEditedError(draft: ProposalDraft, field: 'note' | 'deck'): Partial<ProposalDraft> {
  return draft.rowErrorCode && proposalErrorField(draft.rowErrorCode) !== field
    ? {} : { rowStatus: 'idle', rowError: null, rowErrorCode: null }
}

/** A matching service ID alone never proves that this draft was saved. */
export function confirmedProposalIds(drafts: readonly ProposalDraft[], requests: readonly {
  serviceId: string; status: string; note: string; proposedDeckId?: string | null
}[]): Set<string> {
  const result = new Set<string>()
  for (const draft of drafts) {
    if (requests.some(request => request.serviceId === draft.id
      && (request.status === 'PENDING' || request.status === 'CONFIRMED')
      && request.proposedDeckId !== undefined
      && (request.proposedDeckId ?? '') === draft.deckId
      && request.note.trim() === draft.note.trim())) result.add(draft.id)
  }
  return result
}

/** Selection is independent of the visible results page and newly selected services appear first. */
export function addProposalSelection(selected: ProposalDraft[], service: ServiceChoice, initialNote = ''): ProposalDraft[] {
  if (selected.some(item => item.id === service.id)) return selected
  return [
    {
      ...service,
      deckId: '',
      note: initialNote,
      checked: true,
      rowStatus: 'idle',
      rowError: null,
    },
    ...selected,
  ]
}

/** Adds multiple catalog services into drafts in one action without duplicating existing drafts or sent requests. */
export function addProposalSelections(
  selected: ProposalDraft[],
  services: Iterable<ServiceChoice>,
  alreadySentIds: ReadonlySet<string> = new Set(),
): ProposalDraft[] {
  const existing = new Set(selected.map(item => item.id))
  const additions: ProposalDraft[] = []
  for (const service of services) {
    if (existing.has(service.id) || alreadySentIds.has(service.id)) continue
    existing.add(service.id)
    additions.push({
      ...service,
      deckId: '',
      note: '',
      checked: true,
      rowStatus: 'idle',
      rowError: null,
    })
  }
  if (additions.length === 0) return selected
  return [...additions, ...selected]
}

export function toggleCatalogChoice(
  picked: ReadonlyMap<string, ServiceChoice>,
  service: ServiceChoice,
): Map<string, ServiceChoice> {
  const next = new Map(picked)
  if (next.has(service.id)) next.delete(service.id)
  else next.set(service.id, service)
  return next
}

export function toggleCatalogPage(
  picked: ReadonlyMap<string, ServiceChoice>,
  pageServices: readonly ServiceChoice[],
  checked: boolean,
): Map<string, ServiceChoice> {
  const next = new Map(picked)
  for (const service of pageServices) {
    if (checked) next.set(service.id, service)
    else next.delete(service.id)
  }
  return next
}

export function pruneCatalogSelection(
  picked: ReadonlyMap<string, ServiceChoice>,
  excludedIds: ReadonlySet<string>,
): Map<string, ServiceChoice> {
  let changed = false
  const next = new Map<string, ServiceChoice>()
  for (const [id, service] of picked) {
    if (excludedIds.has(id)) {
      changed = true
    } else {
      next.set(id, service)
    }
  }
  return changed ? next : new Map(picked)
}

export function toggleDraftChecked(drafts: ProposalDraft[], serviceId: string): ProposalDraft[] {
  return drafts.map(item => (item.id === serviceId ? { ...item, checked: !item.checked } : item))
}

export function toggleAllDraftsChecked(drafts: ProposalDraft[], serviceIds: string[], checked: boolean): ProposalDraft[] {
  const target = new Set(serviceIds)
  return drafts.map(item => (target.has(item.id) ? { ...item, checked } : item))
}

export function updateDraftDeck(drafts: ProposalDraft[], serviceId: string, deckId: string): ProposalDraft[] {
  return drafts.map(item => (
    item.id === serviceId ? { ...item, deckId, ...clearEditedError(item, 'deck') } : item
  ))
}

export function applyBulkDeckToChecked(drafts: ProposalDraft[], deckId: string): ProposalDraft[] {
  return drafts.map(item => (
    item.checked ? { ...item, deckId, ...clearEditedError(item, 'deck') } : item
  ))
}

export function updateDraftNote(drafts: ProposalDraft[], serviceId: string, note: string): ProposalDraft[] {
  return drafts.map(item => (
    item.id === serviceId ? { ...item, note, ...clearEditedError(item, 'note') } : item
  ))
}

export function removeDraft(drafts: ProposalDraft[], serviceId: string): ProposalDraft[] {
  return drafts.filter(item => item.id !== serviceId)
}

export function validateCheckedDrafts(
  drafts: ProposalDraft[],
  validDeckIds: Set<string>,
  alreadySentIds: Set<string>,
): { valid: ProposalDraft[]; errors: Map<string, string> } {
  const valid: ProposalDraft[] = []
  const errors = new Map<string, string>()
  for (const draft of drafts) {
    if (!draft.checked) continue
    if (draft.rowStatus === 'error' && draft.rowErrorCode && proposalErrorField(draft.rowErrorCode) === 'row') {
      errors.set(draft.id, draft.rowError ?? 'Kiểm tra lại dịch vụ trước khi gửi.'); continue
    }
    if (alreadySentIds.has(draft.id)) {
      errors.set(draft.id, 'Dịch vụ đã có đề nghị trên máy chủ. Đối chiếu bảng đã gửi trước khi bỏ bản nhập này.')
      continue
    }
    if (draft.deckId && !validDeckIds.has(draft.deckId)) {
      errors.set(draft.id, 'Boong gợi ý không thuộc tàu của chuyến khởi hành này.')
      continue
    }
    if (!draft.note.trim()) {
      errors.set(draft.id, 'Nhập nhu cầu bố trí trước khi gửi.')
      continue
    }
    if (draft.note.trim().length > 500) {
      errors.set(draft.id, 'Nhu cầu bố trí tối đa 500 ký tự.')
      continue
    }
    valid.push(draft)
  }
  return { valid, errors }
}

export function markDraftsSubmitting(drafts: ProposalDraft[], submittingIds: Set<string>): ProposalDraft[] {
  return drafts.map(item => (
    submittingIds.has(item.id) ? { ...item, rowStatus: 'submitting', rowError: null } : item
  ))
}

export function applyDraftRowErrors(drafts: ProposalDraft[], errors: Map<string, string>, codes?: ReadonlyMap<string, string>): ProposalDraft[] {
  return drafts.map(item => {
    const message = errors.get(item.id)
    if (message) return { ...item, rowStatus: 'error', rowError: message, rowErrorCode: codes?.get(item.id) ?? null }
    if (item.rowStatus === 'submitting') return { ...item, rowStatus: 'idle', rowError: null, rowErrorCode: null }
    return item
  })
}

export function removeConfirmedSavedDrafts(drafts: ProposalDraft[], savedIds: Set<string>): ProposalDraft[] {
  return drafts.filter(item => !savedIds.has(item.id))
}
