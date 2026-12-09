import { useCallback, useId, useMemo, useRef, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, Loading, Modal, Notice, Panel, useUnsavedFormGuard } from '@/shared/ui'
import { serviceTypes } from '@/shared/i18n/service-labels'
import { asmSupplyApi } from '../api/asm-v3-api'
import {
  evaluateProgramRemovalReadback,
  extractAffectedPackages,
  formatProgramRemovalError,
  listPendingProgramRemovals,
  savePendingProgramRemoval,
  type AffectedPackage,
  type PendingProgramRemoval,
} from '../model/asm-v3-program'
import { formatOperatingBudget } from '../api/preparation-api'
import {
  addProposalSelection,
  addProposalSelections,
  applyBulkDeckToChecked,
  applyDraftRowErrors,
  markDraftsSubmitting,
  pruneCatalogSelection,
  removeConfirmedSavedDrafts,
  removeDraft,
  toggleAllDraftsChecked,
  toggleCatalogChoice,
  toggleCatalogPage,
  toggleDraftChecked,
  updateDraftDeck,
  updateDraftNote,
  validateCheckedDrafts,
  confirmedProposalIds,
  proposalErrorField,
  type BatchRowError,
  type ProposalDraft,
  type ServiceChoice,
} from '../model/service-location-selection'
import styles from './ServiceLocations.module.css'

type Option = { id: string; name: string }
type ActualPlacement = {
  deckId: string
  deckName: string
  areaId: string
  areaName: string
  terminalId: string | null
  terminalName: string | null
  valid: boolean
}
type Request = {
  serviceId: string
  serviceName: string
  deckName: string | null
  status: 'PENDING' | 'CONFIRMED' | 'RETURNED' | 'WITHDRAWN'
  note: string
  reviewNote: string | null
  revision: number
  proposedDeckId?: string | null
  actualPlacement?: ActualPlacement | null
}
type View = {
  canPropose: boolean
  canReview: boolean
  decks: Option[]
  requests: Request[]
  operatingBudgetVnd?: string | null
  shipAssigned?: boolean
  shipId: string | null
  deckBlocker: 'SHIP_REQUIRED' | 'SHIP_DECK_REQUIRED' | null
  cruiseRevision?: number | null
  assignmentRequestId?: string | null
  canAssign?: boolean
  assignmentBlocker?: string | null
}
type Options = { content: ServiceChoice[]; page: number; totalPages: number; totalElements: number }
type BatchResult = { view: View; rowErrors: BatchRowError[] }

const DRAFT_PAGE_SIZE = 10
const SENT_PAGE_SIZE = 10
const MAX_NOTE_LENGTH = 500
const statusLabels = { PENDING: 'Chờ Quản lý tàu', CONFIRMED: 'Đã ghi nhận đề xuất', RETURNED: 'Cần bổ sung', WITHDRAWN: 'Đã thu hồi' } as const
const shipManagerStatusLabels = { PENDING: 'Chờ phân công vị trí', CONFIRMED: 'Đã ghi nhận đề xuất', RETURNED: 'Cần bổ sung', WITHDRAWN: 'Đã thu hồi' } as const
const statusTones = { PENDING: 'warning', CONFIRMED: 'success', RETURNED: 'error', WITHDRAWN: 'neutral' } as const
const assignmentBlockerCopy: Record<string, string> = {
  STAFFING_REQUEST_REQUIRED: 'Chờ Quản lý lịch trình gửi yêu cầu phương án tàu/nhân sự để mở phân công vị trí thực tế.',
  ASM_COMPLETION_REQUIRED: 'Chờ Quản lý dịch vụ hoàn tất chương trình trước khi Quản lý tàu phân công vị trí.',
  STAFFING_STAGE_LOCKED: 'Phương án tàu đã chuyển sang bước tiếp theo nên hiện chỉ đọc.',
  SHIP_MANAGER_ASSIGNMENT_REQUIRED: 'Cần tài khoản Quản lý tàu được phân công cho chuyến này để thao tác.',
  CRUISE_NOT_EDITABLE: 'Chuyến không còn ở trạng thái chuẩn bị.',
}

function extractBatchRowErrors(cause: unknown): Map<string, BatchRowError> {
  const map = new Map<string, BatchRowError>()
  if (!(cause instanceof ApiError) || !cause.details || typeof cause.details !== 'object') return map
  const details = cause.details as { rowErrors?: unknown }
  if (!Array.isArray(details.rowErrors)) return map
  for (const item of details.rowErrors) {
    if (item && typeof item === 'object') {
      const row = item as { serviceId?: unknown; message?: unknown; code?: unknown }
      if (typeof row.serviceId === 'string' && typeof row.message === 'string') {
        map.set(row.serviceId, {serviceId:row.serviceId,message:row.message,code:typeof row.code==='string'?row.code:''})
      }
    }
  }
  return map
}

function buildBatchSignature(items: readonly ProposalDraft[]): string {
  return [...items]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(item => `${item.id}:${item.deckId}:${item.note.trim()}`)
    .join('|')
}

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `sl-batch-${Date.now()}`
}

type ServiceLocationRequestsProps = {
  cruiseId: string
  focusService?: { id: string; name: string } | null
  onChanged?: () => void
  unavailable?: boolean
  shipManagerMode?: boolean
  placedServiceIds?: ReadonlySet<string>
  onAssignService?: (serviceId: string, assignmentRequestId: string | null) => void
  onOpenPackages?: () => void
}

export function ServiceLocationRequests(props: ServiceLocationRequestsProps) {
  const access = useSessionAccess()
  // Keying by cruiseId + userId guarantees isolated draft/selection state across cruise and account switches.
  return <ServiceLocationRequestsInner key={`${props.cruiseId}:${access.userId ?? 'anon'}`} {...props} />
}

function ServiceLocationRequestsInner({
  cruiseId,
  focusService,
  onChanged,
  unavailable = false,
  shipManagerMode = false,
  onAssignService,
  onOpenPackages,
}: ServiceLocationRequestsProps) {
  const access = useSessionAccess()
  const id = useId()
  const root = `/cruise/${encodeURIComponent(cruiseId)}/service-locations`
  const query = useReadQuery(`${root}:${access.userId}`, useCallback(signal => apiRequest<View>(root, { signal }), [root]))

  const [page, setPage] = useState(0)
  const [search, setSearch] = useState('')
  const [keyword, setKeyword] = useState('')
  const [catalogOpen, setCatalogOpen] = useState(false)
  const [catalogTypeFilter, setCatalogTypeFilter] = useState('')
  const [catalogPicked, setCatalogPicked] = useState<Map<string, ServiceChoice>>(() => new Map())
  const [selected, setSelected] = useState<ProposalDraft[]>([])
  const [draftPage, setDraftPage] = useState(0)
  const [bulkDeckId, setBulkDeckId] = useState('')
  const [noteDrawerId, setNoteDrawerId] = useState<string | null>(null)
  const [noteDrawerText, setNoteDrawerText] = useState('')

  const [sentSearch, setSentSearch] = useState('')
  const [sentFilter, setSentFilter] = useState<'ALL' | 'PENDING' | 'RETURNED' | 'CONFIRMED'>('ALL')
  const [sentPage, setSentPage] = useState(0)

  const [returnTarget, setReturnTarget] = useState<Request | null>(null)
  const [returnId, setReturnId] = useState('')
  const [reason, setReason] = useState('')
  const [removeTarget, setRemoveTarget] = useState<Request | null>(null)
  const [removeError, setRemoveError] = useState('')
  const [removeAffectedPackages, setRemoveAffectedPackages] = useState<AffectedPackage[]>([])
  const [pendingRemovals, setPendingRemovals] = useState<PendingProgramRemoval[]>(() =>
    listPendingProgramRemovals(access.userId, cruiseId, 'SERVICE'),
  )
  const upsertPendingRemoval = useCallback((targetId: string, next: PendingProgramRemoval | null) => {
    savePendingProgramRemoval(access.userId, cruiseId, 'SERVICE', targetId, next)
    setPendingRemovals(listPendingProgramRemovals(access.userId, cruiseId, 'SERVICE'))
  }, [access.userId, cruiseId])
  const pendingRemoveUnknown = removeTarget
    ? pendingRemovals.find(p => p.targetId === removeTarget.serviceId) ?? null
    : pendingRemovals[0] ?? null
  const removeUnknown = pendingRemovals.length > 0
  const [reconcilingRemove, setReconcilingRemove] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [pendingCheck,setPendingCheck]=useState(false)
  const [batchMessage, setBatchMessage] = useState<{ tone: 'success' | 'warning' | 'error'; title: string; detail: string } | null>(null)
  const [error, setError] = useState<{ target: string; message: string; code?: string } | null>(null)

  const reconcileUnknownRemoval = useCallback(async (targetIntent?: PendingProgramRemoval) => {
    const intent = targetIntent ?? pendingRemoveUnknown
    if (reconcilingRemove || !intent) return
    setReconcilingRemove(true)
    setRemoveError('')
    try {
      const latest = await apiRequest<View>(root)
      const verdict = evaluateProgramRemovalReadback(intent, latest)
      query.retry()
      onChanged?.()
      if (verdict.outcome === 'STILL_PRESENT') {
        upsertPendingRemoval(intent.targetId, {
          ...intent,
          status: 'STILL_PRESENT',
          observedRevision: verdict.observedRevision,
        })
        setRemoveError(
          `Đối chiếu cho thấy dịch vụ "${intent.targetName}" vẫn đang còn trong chuyến (phiên bản ${verdict.observedRevision ?? 'mới nhất'}). Nếu vẫn muốn gỡ, vui lòng xác nhận lại bằng phiên bản mới nhất.`,
        )
      } else {
        // INCONCLUSIVE: absence from service-locations alone does NOT prove complete cruise removal (D03-BE-PROGRAM-REMOVAL-READBACK-01).
        setRemoveError(verdict.outcome === 'INCONCLUSIVE' ? verdict.reason : 'Chưa thể xác nhận kết quả gỡ dịch vụ.')
      }
    } catch (cause) {
      setRemoveError(cause instanceof Error ? cause.message : 'Chưa thể đối chiếu dữ liệu chuyến từ máy chủ. Giữ khóa thao tác gỡ để tránh gửi trùng.')
    } finally {
      setReconcilingRemove(false)
    }
  }, [onChanged, pendingRemoveUnknown, query, reconcilingRemove, root, upsertPendingRemoval])

  const lock = useRef(false)
  const pendingBatchRef = useRef<{ signature: string; idempotencyKey: string; drafts: ProposalDraft[]; revision: number | undefined } | null>(null)
  const deckSelectRefs = useRef<Map<string, HTMLSelectElement>>(new Map())
  const noteInputRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map())

  const [focusedId, setFocusedId] = useState<string | null>(null)
  if (focusService && query.data && focusedId !== focusService.id) {
    setFocusedId(focusService.id)
    setSentSearch(focusService.name)
    setSentPage(0)
    const request = query.data.requests.find(row => row.serviceId === focusService.id)
    if (query.data.canPropose && (!request || request.status === 'RETURNED' || request.status === 'WITHDRAWN')) {
      setSelected(old => addProposalSelection(old, { id: focusService.id, name: focusService.name, type: 'OTHER', capacity: null, requiredStaff: null, createdAt: null }, request?.note ?? ''))
      setDraftPage(0)
    }
  }
  const view = query.data
  const busy = busyId !== null
  const current = !unavailable && !query.loading && !query.refreshing && !query.error
  const isShipReviewOnly = shipManagerMode
  const activeStatusLabels = isShipReviewOnly ? shipManagerStatusLabels : statusLabels
  const guard = useUnsavedFormGuard(selected.length > 0 || catalogPicked.size > 0 || Boolean(reason), busy)

  const choices = useReadQuery(
    `${root}:options:${page}:${keyword}:${!shipManagerMode && Boolean(view?.canPropose) && catalogOpen}`,
    useCallback(
      signal => (!shipManagerMode && view?.canPropose && catalogOpen
        ? apiRequest<Options>(`${root}/options`, { query: { page, size: 10, keyword }, signal })
        : Promise.resolve(null)),
      [root, page, keyword, shipManagerMode, view?.canPropose, catalogOpen],
    ),
  )

  const validDeckIds = useMemo(() => new Set((view?.decks ?? []).map(d => d.id)), [view?.decks])
  const alreadySentIds = useMemo(
    () => new Set((view?.requests ?? []).filter(r => r.status !== 'RETURNED' && r.status !== 'WITHDRAWN').map(r => r.serviceId)),
    [view?.requests],
  )
  const draftIds = useMemo(() => new Set(selected.map(item => item.id)), [selected])

  // Keep cross-page catalog selection free of services already in draft or sent.
  const effectiveCatalogPicked = useMemo(() => {
    const excluded = new Set<string>([...alreadySentIds, ...draftIds])
    return pruneCatalogSelection(catalogPicked, excluded)
  }, [catalogPicked, alreadySentIds, draftIds])

  const catalogTypeOptions = useMemo(() => {
    const set = new Set<string>()
    for (const service of choices.data?.content ?? []) {
      if (service.type) set.add(service.type)
    }
    return [...set]
  }, [choices.data?.content])

  const filteredCatalogRows = useMemo(
    () => (choices.data?.content ?? []).filter(service => !catalogTypeFilter || service.type === catalogTypeFilter),
    [choices.data?.content, catalogTypeFilter],
  )

  const selectableOnPage = useMemo(
    () => filteredCatalogRows.filter(service => !draftIds.has(service.id) && !alreadySentIds.has(service.id)),
    [filteredCatalogRows, draftIds, alreadySentIds],
  )
  const allSelectableOnPagePicked = selectableOnPage.length > 0 && selectableOnPage.every(service => effectiveCatalogPicked.has(service.id))

  const draftValidation = useMemo(
    () => validateCheckedDrafts(selected, validDeckIds, alreadySentIds),
    [selected, validDeckIds, alreadySentIds],
  )
  const validCheckedCount = draftValidation.valid.length
  const invalidCheckedCount = draftValidation.errors.size

  const draftTotalPages = Math.max(1, Math.ceil(selected.length / DRAFT_PAGE_SIZE))
  const safeDraftPage = Math.min(draftPage, draftTotalPages - 1)
  const visibleDrafts = selected.slice(safeDraftPage * DRAFT_PAGE_SIZE, (safeDraftPage + 1) * DRAFT_PAGE_SIZE)
  const checkedCount = selected.filter(item => item.checked).length
  const allVisibleDraftsChecked = visibleDrafts.length > 0 && visibleDrafts.every(item => item.checked)

  const filteredRequests = useMemo(() => {
    const kw = sentSearch.trim().toLowerCase()
    return (view?.requests ?? []).filter(req => {
      if (sentFilter !== 'ALL' && req.status !== sentFilter) return false
      if (kw && !`${req.serviceName} ${req.deckName} ${req.note}`.toLowerCase().includes(kw)) return false
      return true
    })
  }, [view?.requests, sentFilter, sentSearch])
  const sentTotalPages = Math.max(1, Math.ceil(filteredRequests.length / SENT_PAGE_SIZE))
  const safeSentPage = Math.min(sentPage, sentTotalPages - 1)
  const visibleRequests = filteredRequests.slice(safeSentPage * SENT_PAGE_SIZE, (safeSentPage + 1) * SENT_PAGE_SIZE)

  const noteDrawerDraft = noteDrawerId ? selected.find(item => item.id === noteDrawerId) ?? null : null

  function focusFirstInvalidDraft(drafts: readonly ProposalDraft[], errors: ReadonlyMap<string, string>, codes?: ReadonlyMap<string,string>) {
    const firstIndex = drafts.findIndex(item => errors.has(item.id))
    if (firstIndex < 0) return
    const targetDraft = drafts[firstIndex]
    const targetPage = Math.floor(firstIndex / DRAFT_PAGE_SIZE)
    if (targetPage !== safeDraftPage) setDraftPage(targetPage)
    requestAnimationFrame(() => {
      const deckInvalid = Boolean(targetDraft.deckId) && !validDeckIds.has(targetDraft.deckId)
      const field = codes ? proposalErrorField(codes.get(targetDraft.id))
        : deckInvalid ? 'deck' : !targetDraft.note.trim() || targetDraft.note.trim().length>MAX_NOTE_LENGTH ? 'note' : 'row'
      const control = field === 'row' ? document.getElementById(`${id}-draft-${targetDraft.id}`) : field === 'deck'
        ? deckSelectRefs.current.get(targetDraft.id)
        : noteInputRefs.current.get(targetDraft.id) ?? deckSelectRefs.current.get(targetDraft.id)
      control?.focus()
    })
  }

  function addPickedToDrafts() {
    if (effectiveCatalogPicked.size === 0 || busy || !current) return
    const items = Array.from(effectiveCatalogPicked.values())
    setSelected(old => addProposalSelections(old, items, alreadySentIds))
    setCatalogPicked(new Map())
    setDraftPage(0)
    setBatchMessage(null)
    setCatalogOpen(false)
  }

  function openNoteDrawer(draft: ProposalDraft) {
    setNoteDrawerId(draft.id)
    setNoteDrawerText(draft.note)
  }

  function saveNoteDrawer() {
    if (!noteDrawerId) return
    setSelected(old => updateDraftNote(old, noteDrawerId, noteDrawerText))
    setNoteDrawerId(null)
    setNoteDrawerText('')
  }

  async function submitBatch() {
    if (lock.current || pendingCheck || !current || !view?.canPropose || checkedCount === 0) return
    const { valid, errors: clientErrors } = validateCheckedDrafts(selected, validDeckIds, alreadySentIds)
    if (clientErrors.size > 0) {
      setSelected(old => applyDraftRowErrors(old, clientErrors))
      setBatchMessage({
        tone: 'error',
        title: 'Chưa thể gửi lô đề xuất',
        detail: `Có ${clientErrors.size} dịch vụ cần kiểm tra trước khi gửi. Xem hướng dẫn tại từng dòng; nội dung đang nhập vẫn được giữ.`,
      })
      focusFirstInvalidDraft(selected, clientErrors)
      return
    }
    if (valid.length === 0) return
    if (valid.length > 50) {
      setBatchMessage({
        tone: 'error',
        title: 'Vượt quá giới hạn lô',
        detail: 'Mỗi lô gửi tối đa 50 dịch vụ. Hãy bỏ bớt lựa chọn và gửi theo từng đợt.',
      })
      return
    }

    const submittingIds = new Set(valid.map(item => item.id))
    const signature = buildBatchSignature(valid)
    const idempotencyKey = pendingBatchRef.current?.signature === signature
      ? pendingBatchRef.current.idempotencyKey
      : createIdempotencyKey()
    pendingBatchRef.current = { signature, idempotencyKey, drafts:valid.map(item=>({...item})), revision:view.cruiseRevision??undefined }

    lock.current = true
    setBusyId('batch')
    setBatchMessage(null)
    setError(null)
    setSelected(old => markDraftsSubmitting(old, submittingIds))

    try {
      const result = await apiRequest<BatchResult>(`${root}/batch`, {
        method: 'POST',
        body: {
          expectedCruiseRevision: view.cruiseRevision ?? undefined,
          idempotencyKey,
          items: valid.map(item => ({
            serviceId: item.id,
            deckId: item.deckId || null,
            note: item.note.trim(),
          })),
        },
      })
      const latest = await apiRequest<View>(root)
      const confirmedIds = confirmedProposalIds(valid, latest.requests ?? [])
      if (confirmedIds.size !== submittingIds.size) {
        pendingBatchRef.current = null
        throw new ApiError('Nội dung đọc lại chưa khớp bản vừa gửi. Giữ bản nháp để đối chiếu.',409,'SERVICE_LOCATION_SAVED_CONTENT_CHANGED')
      }
      if (result.rowErrors.length) throw new ApiError('Máy chủ chưa xác nhận toàn bộ đề nghị.',502)
      pendingBatchRef.current = null
      setSelected(old => removeConfirmedSavedDrafts(old, confirmedIds))
      setBatchMessage({
        tone: 'success',
        title: 'Đã gửi lô đề xuất bố trí',
        detail: `Đã ghi nhận ${confirmedIds.size} đề nghị bố trí dịch vụ. Quản lý tàu sẽ chọn boong, khu vực và POS.`,
      })
      query.retry()
      choices.retry()
      onChanged?.()
    } catch (cause) {
      const uncertain = mutationOutcomeUnknown(cause)
      const isConflict = cause instanceof ApiError && cause.status === 409
      const serverErrors = extractBatchRowErrors(cause)
      const serverRowErrors = new Map([...serverErrors].map(([key,row])=>[key,row.message]))
      const serverRowCodes = new Map([...serverErrors].map(([key,row])=>[key,row.code]))
      if (serverRowErrors.size > 0) {
        pendingBatchRef.current = null
        setSelected(old => applyDraftRowErrors(old, serverRowErrors, serverRowCodes))
        setBatchMessage({
          tone: 'error',
          title: 'Lô đề xuất bị từ chối (chưa lưu dòng nào)',
          detail: cause instanceof Error ? cause.message : 'Có dòng đề xuất không hợp lệ. Kiểm tra lỗi từng dòng bên dưới.',
        })
        focusFirstInvalidDraft(selected, serverRowErrors, serverRowCodes)
      } else if (uncertain || isConflict) {
        // Reconcile against live server state before allowing retry; never claim unconfirmed success.
        let reconciledIds = new Set<string>()
        try {
          const latest = await apiRequest<View>(root)
          reconciledIds = confirmedProposalIds(valid, latest.requests ?? [])
        } catch {
          // If reconciliation GET also fails, keep all drafts intact.
        }
        if (reconciledIds.size > 0) {
          setSelected(old => applyDraftRowErrors(removeConfirmedSavedDrafts(old, reconciledIds), new Map()))
          if (reconciledIds.size === submittingIds.size) pendingBatchRef.current = null
        } else {
          setSelected(old => applyDraftRowErrors(old, new Map()))
        }
        setPendingCheck(uncertain && reconciledIds.size !== submittingIds.size)
        setBatchMessage({
          tone: 'warning',
          title: isConflict
            ? 'Cần đối chiếu đề nghị'
            : 'Chưa xác nhận được kết quả từ máy chủ',
          detail: isConflict
            ? (reconciledIds.size > 0
                ? `Đã tải lại dữ liệu mới nhất và đối chiếu ${reconciledIds.size} dòng đã lưu. Kiểm tra các dòng nháp còn lại trước khi gửi lại.`
                : 'Dữ liệu trên máy chủ chưa khớp bản đang nhập. Danh sách đã được làm mới; toàn bộ bản nháp vẫn được giữ để bạn đối chiếu trước khi gửi lại.')
            : (reconciledIds.size > 0
                ? `Đối chiếu lại máy chủ thấy ${reconciledIds.size} dòng đã được ghi nhận; các dòng chưa xác nhận vẫn được giữ nguyên trong bản nháp.`
                : 'Chưa xác nhận được lô đã lưu hay chưa. Toàn bộ bản nháp vẫn được giữ; đối chiếu bảng đã gửi trước khi gửi lại.'),
        })
      } else {
        pendingBatchRef.current = null
        setSelected(old => applyDraftRowErrors(old, new Map()))
        setBatchMessage({
          tone: 'error',
          title: 'Chưa gửi được lô đề xuất',
          detail: cause instanceof Error ? cause.message : 'Chưa lưu được lô đề xuất. Nội dung vẫn được giữ.',
        })
      }
      query.retry()
      choices.retry()
    } finally {
      lock.current = false
      setBusyId(null)
    }
  }

  async function checkPendingBatch() {
    const pending=pendingBatchRef.current
    if(!pending||lock.current)return
    lock.current=true;setBusyId('check')
    try{
      await apiRequest<BatchResult>(`${root}/batch`,{method:'POST',body:{expectedCruiseRevision:pending.revision,idempotencyKey:pending.idempotencyKey,items:pending.drafts.map(item=>({serviceId:item.id,deckId:item.deckId||null,note:item.note.trim()}))}})
      const latest=await apiRequest<View>(root)
      const saved=confirmedProposalIds(pending.drafts,latest.requests??[])
      if(saved.size!==pending.drafts.length){
        pendingBatchRef.current=null;setPendingCheck(false)
        setBatchMessage({tone:'warning',title:'Đề nghị cần đối chiếu',detail:'Nội dung trên máy chủ đã thay đổi. Bản nháp vẫn được giữ; kiểm tra các đề nghị đã gửi trước khi tiếp tục.'})
        return
      }
      setSelected(old=>removeConfirmedSavedDrafts(old,confirmedProposalIds(old.filter(item=>saved.has(item.id)),latest.requests??[])))
      pendingBatchRef.current=null;setPendingCheck(false)
      setBatchMessage({tone:'success',title:'Đã xác nhận kết quả gửi',detail:`Đã ghi nhận đúng ${saved.size} đề nghị. Nội dung được đối chiếu với bản vừa gửi.`})
      onChanged?.()
    }catch(cause){
      const errors=extractBatchRowErrors(cause)
      if(!mutationOutcomeUnknown(cause)){
        pendingBatchRef.current=null;setPendingCheck(false)
        setSelected(old=>applyDraftRowErrors(old,new Map([...errors].map(([key,row])=>[key,row.message])),new Map([...errors].map(([key,row])=>[key,row.code]))))
      }
      setBatchMessage({tone:'warning',title:'Chưa xác nhận được kết quả gửi',detail:cause instanceof Error?cause.message:'Bản nháp vẫn được giữ. Kiểm tra lại lần gửi trước khi thao tác tiếp.'})
    }finally{query.retry();choices.retry();lock.current=false;setBusyId(null)}
  }

  async function submitReview(url: string, body: object, target: string, done: () => void) {
    if (!shipManagerMode || !view?.canReview || lock.current || !current) return
    lock.current = true
    setBusyId(target)
    setError(null)
    try {
      await apiRequest<View>(url, { method: 'POST', body })
      done()
      query.retry()
      choices.retry()
      onChanged?.()
    } catch (cause) {
      const uncertain = mutationOutcomeUnknown(cause)
      setError({
        target,
        message: uncertain
          ? 'Chưa xác nhận được kết quả từ máy chủ. Hệ thống đang tải lại danh sách để đối chiếu trước khi gửi lại.'
          : cause instanceof Error ? cause.message : 'Chưa cập nhật được đề nghị. Nội dung vẫn được giữ.',
        code: cause instanceof ApiError ? cause.code : undefined,
      })
      query.retry()
      choices.retry()
    } finally {
      lock.current = false
      setBusyId(null)
    }
  }

  function review(request: Request, confirm: boolean, overrideNote?: string) {
    const trimmed = (overrideNote ?? reason).trim()
    if (!confirm && (!trimmed || trimmed.length > MAX_NOTE_LENGTH)) return
    void submitReview(
      `${root}/${encodeURIComponent(request.serviceId)}/review`,
      { revision: request.revision, confirm, note: confirm ? undefined : trimmed },
      request.serviceId,
      () => {
        setReturnId('')
        setReturnTarget(null)
        setReason('')
      },
    )
  }

  if (query.error instanceof ApiError && query.error.status === 403) {
    return (
      <Panel title={shipManagerMode ? 'Đề nghị bố trí dịch vụ' : 'Đề nghị bố trí'}>
        <Notice tone="warning" title="Chưa có quyền xử lý chuyến này">
          <p>{query.error.message}</p>
          {!shipManagerMode && (
            <ButtonLink to="/asm/preparation" tone="secondary">Yêu cầu chuẩn bị chuyến</ButtonLink>
          )}
        </Notice>
        {guard.prompt}
      </Panel>
    )
  }

  return (
    <Panel title={isShipReviewOnly ? 'Đề nghị bố trí dịch vụ' : undefined}>
      <div className={styles.workspace}>
        {query.loading && <Loading label="Đang tải đề nghị bố trí…" />}
        {query.error && (
          <Notice tone="error" title="Chưa tải được đề nghị">
            <p>{query.error.message}</p>
            <Button tone="secondary" onClick={query.retry}>Thử lại</Button>
          </Notice>
        )}

        {view && (
          <>
            {view.canPropose && view.operatingBudgetVnd && !isShipReviewOnly && (
              <p className={styles.budget}>
                Ngân sách vận hành: <strong>{formatOperatingBudget(view.operatingBudgetVnd)}</strong>
              </p>
            )}
            {view.canPropose && view.deckBlocker && (
              <Notice tone="warning" title={view.deckBlocker === 'SHIP_REQUIRED' ? 'Chuyến chưa có tàu' : 'Tàu chưa có boong phục vụ'}>
                Hoàn tất cấu hình tàu và boong trước khi đề xuất bố trí.
              </Notice>
            )}

            {!shipManagerMode && view.canPropose && (
              <div className={styles.heading}>
                <div>
                  <h3>Đề nghị bố trí</h3>
                  <p className={styles.sectionHint}>
                    Boong gợi ý không bắt buộc. Quản lý tàu quyết định boong, khu vực và POS thực tế.
                  </p>
                </div>
                <div className={styles.actions}>
                  <Button
                    type="button"
                    size="compact"
                    autoWidth
                    disabled={busy || pendingCheck || !current}
                    onClick={() => setCatalogOpen(true)}
                  >
                    + Chọn dịch vụ
                  </Button>
                </div>
              </div>
            )}

            <section aria-label={isShipReviewOnly ? 'Đề nghị bố trí dịch vụ' : 'Danh sách bản nháp'} className={styles.section}>
              {!isShipReviewOnly && view.canPropose && (
                <div className={styles.heading}>
                  <h3>Danh sách bản nháp ({selected.length})</h3>
                  {query.refreshing && <span className={styles.refreshingHint}>Đang đối chiếu với máy chủ…</span>}
                </div>
              )}
              {isShipReviewOnly && (
                <Notice tone="info" title="Phân công vị trí cung cấp dịch vụ">
                  Quản lý tàu chọn boong, khu vực và POS trong phương án bố trí. Boong do Quản lý dịch vụ gợi ý chỉ là thông tin tham khảo.
                </Notice>
              )}
              {!view.shipAssigned && Boolean(selected.length || view.requests.some(item => item.status === 'PENDING')) && (
                <Notice title="Chờ phân công Quản lý tàu">
                  Đề nghị được chuyển đến Quản lý tàu khi hoàn tất phân công.
                </Notice>
              )}
              {batchMessage && (
                <Notice tone={batchMessage.tone} title={batchMessage.title}>
                  {batchMessage.detail}
                </Notice>
              )}
              {pendingCheck&&<Notice tone="warning" title="Cần kiểm tra kết quả lần gửi trước"><p>Bản nháp đang được giữ để tránh gửi thành một đề nghị khác. Kiểm tra lại lần gửi để tiếp tục.</p><Button tone="secondary" autoWidth disabled={busy} onClick={()=>void checkPendingBatch()}>Kiểm tra lại lần gửi</Button></Notice>}

              {!shipManagerMode && view.canPropose && selected.length > 0 && (
                <>
                  <div className={styles.bulkBar}>
                    <Field htmlFor={`${id}-bulk-deck`} label="Gợi ý boong cho dịch vụ đã chọn (tùy chọn)">
                      <select
                        id={`${id}-bulk-deck`}
                        value={bulkDeckId}
                        disabled={busy || pendingCheck || !current}
                        onChange={e => setBulkDeckId(e.target.value)}
                      >
                        <option value="">Không gợi ý</option>
                        {view.decks.map(deck => (
                          <option key={deck.id} value={deck.id}>{deck.name}</option>
                        ))}
                      </select>
                    </Field>
                    <Button
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={busy || pendingCheck || !current || checkedCount === 0}
                      onClick={() => setSelected(old => applyBulkDeckToChecked(old, bulkDeckId))}
                    >
                      Áp dụng cho {checkedCount} dòng
                    </Button>
                  </div>

                  <div className={styles.draftTable}><DataTable
                    label="Danh sách nháp đề xuất bố trí theo lô"
                    headers={['Chọn', 'Dịch vụ', 'Boong gợi ý (tùy chọn)', 'Nhu cầu bố trí *', 'Thao tác']}
                  >
                    <tr>
                      <td className={styles.checkboxCell}>
                        <input
                          type="checkbox"
                          aria-label="Chọn tất cả dịch vụ nháp trên trang này"
                          checked={allVisibleDraftsChecked}
                          disabled={busy || pendingCheck || !current}
                          onChange={e => setSelected(old => toggleAllDraftsChecked(old, visibleDrafts.map(d => d.id), e.target.checked))}
                        />
                      </td>
                      <td colSpan={4}>
                        <small>
                          Chọn/bỏ chọn {visibleDrafts.length} dòng trên trang này · Đang chọn gửi {checkedCount}/{selected.length} dịch vụ (bản nhập được giữ khi chuyển trang).
                        </small>
                      </td>
                    </tr>
                    {visibleDrafts.map(draft => {
                      const trimmedLength = draft.note.trim().length
                      const noteOverLimit = trimmedLength > MAX_NOTE_LENGTH
                      const validationMsg = draftValidation.errors.get(draft.id) ?? null
                      const deckInvalid = Boolean(draft.deckId) && !validDeckIds.has(draft.deckId)
                      const noteInvalid = noteOverLimit || (draft.checked && !draft.note.trim()) || (draft.rowStatus === 'error' && proposalErrorField(draft.rowErrorCode)==='note')
                      return (
                        <tr key={draft.id} id={`${id}-draft-${draft.id}`} tabIndex={-1} className={draft.checked ? styles.selectedRow : undefined}>
                          <td className={styles.checkboxCell}>
                            <input
                              type="checkbox"
                              aria-label={`Chọn gửi ${draft.name}`}
                              checked={draft.checked}
                              disabled={busy || pendingCheck || !current}
                              onChange={() => setSelected(old => toggleDraftChecked(old, draft.id))}
                            />
                          </td>
                          <th scope="row">
                            <div className={styles.draftService}>
                              <strong>{draft.name}</strong>
                              <Badge label={draft.rowStatus==='submitting'?'Đang gửi…':draft.rowStatus==='error'?'Cần kiểm tra':!draft.checked?'Chưa chọn gửi':validationMsg?'Cần bổ sung':'Đủ thông tin để gửi'} tone={draft.rowStatus==='submitting'?'info':draft.rowStatus==='error'?'error':!draft.checked?'neutral':validationMsg?'warning':'neutral'}/>
                              {(draft.rowError || (draft.checked && validationMsg)) && (
                                <p role="alert" className={styles.rowError}>{draft.rowError ?? validationMsg}</p>
                              )}
                            </div>
                          </th>
                          <td>
                            <select
                              ref={el => {
                                if (el) deckSelectRefs.current.set(draft.id, el)
                                else deckSelectRefs.current.delete(draft.id)
                              }}
                              aria-label={`Boong đề xuất cho ${draft.name}`}
                              aria-invalid={deckInvalid || undefined}
                              className={styles.inlineSelect}
                              value={draft.deckId}
                              disabled={busy || pendingCheck || !current}
                              onChange={e => setSelected(old => updateDraftDeck(old, draft.id, e.target.value))}
                            >
                              <option value="">Không gợi ý</option>
                              {view.decks.map(deck => (
                                <option key={deck.id} value={deck.id}>{deck.name}</option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <div className={styles.noteCell}>
                              <textarea
                                ref={el => {
                                  if (el) noteInputRefs.current.set(draft.id, el)
                                  else noteInputRefs.current.delete(draft.id)
                                }}
                                aria-label={`Nhu cầu bố trí cho ${draft.name}`}
                                aria-invalid={noteInvalid || undefined}
                                className={styles.inlineNote}
                                rows={2}
                                placeholder="Nhập nhu cầu bố trí, khu vực gợi ý hoặc lưu ý vận hành…"
                                value={draft.note}
                                disabled={busy || pendingCheck || !current}
                                onChange={e => setSelected(old => updateDraftNote(old, draft.id, e.target.value))}
                              />
                              <div className={styles.noteMeta}>
                                <span className={noteOverLimit ? styles.noteCounterError : undefined}>
                                  {trimmedLength}/{MAX_NOTE_LENGTH} ký tự
                                </span>
                                <Button
                                  type="button"
                                  tone="text"
                                  size="compact"
                                  autoWidth
                                  aria-label={`Nhập chi tiết nhu cầu bố trí cho ${draft.name}`}
                                  disabled={busy || pendingCheck || !current}
                                  onClick={() => openNoteDrawer(draft)}
                                >
                                  Nhập chi tiết
                                </Button>
                              </div>
                            </div>
                          </td>
                          <td>
                            <Button
                              type="button"
                              tone="text"
                              size="compact"
                              disabled={busy || pendingCheck || !current}
                              onClick={() => {
                                if ((!draft.note && !draft.deckId) || window.confirm('Gỡ dịch vụ này khỏi danh sách bản nháp?')) {
                                  setSelected(old => removeDraft(old, draft.id))
                                }
                              }}
                            >
                              Gỡ
                            </Button>
                          </td>
                        </tr>
                      )
                    })}
                  </DataTable></div>

                  {draftTotalPages > 1 && (
                    <div className={styles.pagination}>
                      <span>{selected.length} dịch vụ nháp · Trang {safeDraftPage + 1}/{draftTotalPages}</span>
                      <Button tone="secondary" size="compact" disabled={safeDraftPage === 0} onClick={() => setDraftPage(p => Math.max(0, p - 1))}>
                        Trang trước
                      </Button>
                      <Button tone="secondary" size="compact" disabled={safeDraftPage + 1 >= draftTotalPages} onClick={() => setDraftPage(p => Math.min(draftTotalPages - 1, p + 1))}>
                        Trang sau
                      </Button>
                    </div>
                  )}

                  <div className={styles.draftFooter}>
                    <p className={styles.draftFooterSummary}>
                      Đã chọn <strong>{checkedCount}</strong> dịch vụ · Đủ thông tin để gửi <strong>{validCheckedCount}</strong> · Cần kiểm tra <strong>{invalidCheckedCount}</strong> (tối đa 50 dịch vụ/lần).
                    </p>
                    <Button
                      autoWidth
                      busy={busyId === 'batch'}
                      disabled={busy || pendingCheck || !current || !view.canPropose || validCheckedCount === 0 || invalidCheckedCount > 0 || validCheckedCount > 50}
                      onClick={() => void submitBatch()}
                    >
                      Gửi đề nghị ({validCheckedCount})
                    </Button>
                  </div>
                </>
              )}

              {!selected.length && !view.requests.length && (
                <p>
                  {view.canPropose
                    ? 'Bấm “+ Chọn dịch vụ” để chọn các dịch vụ cần bố trí trên tàu và soạn lô đề xuất.'
                    : 'Chưa có đề nghị bố trí dịch vụ.'}
                </p>
              )}

              {view.requests.length > 0 && (
                <>
                  <div className={styles.filterBar}>
                    <Field htmlFor={`${id}-sent-search`} label="Tìm đề nghị đã gửi">
                      <input
                        id={`${id}-sent-search`}
                        type="search"
                        placeholder="Tên dịch vụ, boong hoặc ghi chú…"
                        value={sentSearch}
                        onChange={e => { setSentSearch(e.target.value); setSentPage(0) }}
                      />
                    </Field>
                    <Field htmlFor={`${id}-sent-filter`} label="Trạng thái">
                      <select
                        id={`${id}-sent-filter`}
                        value={sentFilter}
                        onChange={e => { setSentFilter(e.target.value as 'ALL' | 'PENDING' | 'RETURNED' | 'CONFIRMED'); setSentPage(0) }}
                      >
                        <option value="ALL">Tất cả ({view.requests.length})</option>
                        <option value="PENDING">{activeStatusLabels.PENDING}</option>
                        <option value="RETURNED">{activeStatusLabels.RETURNED}</option>
                        <option value="CONFIRMED">{activeStatusLabels.CONFIRMED}</option>
                      </select>
                    </Field>
                  </div>

                  {isShipReviewOnly && view.assignmentBlocker && (
                    <Notice tone="info" title="Trạng thái mở phân công vị trí">
                      <p>{assignmentBlockerCopy[view.assignmentBlocker] ?? 'Chưa thể phân công vị trí ở giai đoạn hiện tại.'}</p>
                    </Notice>
                  )}

                  {visibleRequests.length === 0 ? (
                    <Empty title="Không có đề nghị khớp bộ lọc hiện tại" />
                  ) : (
                    <DataTable
                      label={isShipReviewOnly ? 'Dịch vụ cần bố trí theo đề xuất từ Quản lý dịch vụ' : 'Đề nghị đã gửi'}
                      headers={
                        isShipReviewOnly
                          ? ['Dịch vụ', 'Boong gợi ý (Tham khảo từ ASM)', 'Nhu cầu từ ASM', 'Vị trí & POS thực tế', 'Thao tác']
                          : ['Dịch vụ', 'Boong đề xuất', 'Nhu cầu và phản hồi', 'Trạng thái', 'Thao tác']
                      }
                    >
                      {visibleRequests.map(request => {
                        const actual = request.actualPlacement
                        const hasValidActual = Boolean(actual?.valid)
                        const differsFromProposal = Boolean(
                          hasValidActual && actual?.deckName && actual.deckName !== request.deckName,
                        )
                        return (
                          <tr key={request.serviceId}>
                            <th scope="row">{request.serviceName}</th>
                            <td>
                              <span>{request.deckName ?? 'Không gợi ý (Quản lý tàu tự chọn)'}</span>
                              {isShipReviewOnly && (
                                <span style={{ display: 'block', fontSize: '12px', color: 'var(--ui-muted)' }}>
                                  Tham khảo từ ASM
                                </span>
                              )}
                            </td>
                            <td>
                              <p>{request.note}</p>
                              {request.reviewNote && <p><strong>Phản hồi:</strong> {request.reviewNote}</p>}
                              {error?.target === request.serviceId && (
                                <Notice tone="error" title="Chưa cập nhật được bố trí">
                                  <p>{error.message}</p>
                                  {error.code === 'SERVICE_LOCATION_NOT_AVAILABLE' && (
                                    <ButtonLink tone="secondary" size="compact" to={view.shipId ? `/ship-management/ships/${encodeURIComponent(view.shipId)}?tab=areas` : '/ship-management/ships'}>
                                      Cấu hình khu vực trên tàu
                                    </ButtonLink>
                                  )}
                                </Notice>
                              )}
                              {!isShipReviewOnly && returnId === request.serviceId && (
                                <form onSubmit={e => { e.preventDefault(); if (reason.trim()) review(request, false) }}>
                                  <Field htmlFor={`${id}-reason`} label="Lý do trả lại *">
                                    <textarea
                                      id={`${id}-reason`}
                                      required
                                      rows={2}
                                      maxLength={MAX_NOTE_LENGTH}
                                      value={reason}
                                      disabled={busy || pendingCheck || !current}
                                      onChange={e => setReason(e.target.value)}
                                    />
                                  </Field>
                                  <Button type="submit" size="compact" disabled={busy || pendingCheck || !current || !reason.trim()}>Gửi trả lại</Button>
                                  <Button type="button" tone="text" disabled={busy || pendingCheck || !current} onClick={() => { setReturnId(''); setReason('') }}>Hủy</Button>
                                </form>
                              )}
                            </td>
                            <td>
                              {isShipReviewOnly ? (
                                <div>
                                  <Badge
                                    label={hasValidActual ? 'Đã phân công' : 'Chưa có phân công hợp lệ'}
                                    tone={hasValidActual ? 'success' : 'warning'}
                                  />
                                  {hasValidActual && actual && (
                                    <p style={{ marginTop: '4px', fontSize: '13px' }}>
                                      <strong>{actual.deckName}</strong> · {actual.areaName}
                                      {actual.terminalName ? ` · ${actual.terminalName}` : ''}
                                      {differsFromProposal && (
                                        <span style={{ display: 'block', fontSize: '12px', color: 'var(--fg-2)' }}>
                                          Khác boong gợi ý ({request.deckName})
                                        </span>
                                      )}
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <Badge
                                  label={request.status === 'PENDING' && view.shipAssigned === false ? 'Chờ phân công Quản lý tàu' : activeStatusLabels[request.status]}
                                  tone={statusTones[request.status]}
                                />
                              )}
                            </td>
                            <td>
                              {isShipReviewOnly ? (
                                view.canAssign && onAssignService ? (
                                  <Button
                                    size="compact"
                                    tone={hasValidActual ? 'secondary' : 'primary'}
                                    autoWidth
                                    disabled={busy || pendingCheck || !current}
                                    onClick={() => onAssignService(request.serviceId, view.assignmentRequestId ?? null)}
                                  >
                                    {hasValidActual ? 'Đổi vị trí' : 'Phân công vị trí'}
                                  </Button>
                                ) : (
                                  <span style={{ fontSize: '12px', color: 'var(--ui-muted)' }}>
                                    {view.assignmentBlocker ? 'Chưa thể phân công' : 'Chỉ đọc'}
                                  </span>
                                )
                              ) : (
                                <>
                                  {shipManagerMode && view.canReview && request.status === 'PENDING' && returnId !== request.serviceId && (
                                    <div className={styles.actions}>
                                      <Button
                                        tone="text"
                                        size="compact"
                                        disabled={busy || pendingCheck || !current}
                                        onClick={() => {
                                          setReason('')
                                          setError(null)
                                          setReturnId(request.serviceId)
                                        }}
                                      >
                                        Trả lại
                                      </Button>
                                    </div>
                                  )}
                                  {!shipManagerMode && view.canPropose && request.status === 'PENDING' && (
                                    <Button
                                      size="compact"
                                      tone="text"
                                      disabled={busy || pendingCheck || !current}
                                      onClick={async () => {
                                        if (lock.current) return
                                        lock.current = true
                                        setBusyId(request.serviceId)
                                        setError(null)
                                        try {
                                          await apiRequest<View>(`${root}/${encodeURIComponent(request.serviceId)}?expectedRevision=${request.revision}`, { method: 'DELETE' })
                                          query.retry()
                                          onChanged?.()
                                        } catch (cause) {
                                          setError({ target: request.serviceId, message: cause instanceof Error ? cause.message : 'Không thể thu hồi đề xuất.' })
                                        } finally {
                                          lock.current = false
                                          setBusyId(null)
                                        }
                                      }}
                                    >
                                      Thu hồi
                                    </Button>
                                  )}
                                  {!shipManagerMode && view.canPropose && typeof view.cruiseRevision === 'number' && (
                                    <Button
                                      size="compact"
                                      tone="text"
                                      disabled={busy || pendingCheck || removeUnknown || !current}
                                      onClick={() => {
                                        setRemoveTarget(request)
                                        setRemoveError('')
                                        setRemoveAffectedPackages([])
                                      }}
                                    >
                                      Gỡ dịch vụ khỏi chuyến
                                    </Button>
                                  )}
                                  {!shipManagerMode && view.canPropose && (request.status === 'RETURNED' || request.status === 'WITHDRAWN') && !selected.some(item => item.id === request.serviceId) && (
                                    <Button
                                      size="compact"
                                      tone="secondary"
                                      disabled={busy || pendingCheck || !current}
                                      onClick={() => {
                                        const matched = choices.data?.content.find(c => c.id === request.serviceId)
                                        setSelected(old => addProposalSelection(
                                          old,
                                          {
                                            id: request.serviceId,
                                            name: request.serviceName,
                                            type: matched?.type ?? 'OTHER',
                                            capacity: matched?.capacity ?? null,
                                            requiredStaff: matched?.requiredStaff ?? null,
                                            createdAt: matched?.createdAt ?? null,
                                          },
                                          request.note,
                                        ))
                                      }}
                                    >
                                      Đề xuất lại
                                    </Button>
                                  )}
                                </>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </DataTable>
                  )}

                  {sentTotalPages > 1 && (
                    <div className={styles.pagination}>
                      <span>{filteredRequests.length} đề nghị · Trang {safeSentPage + 1}/{sentTotalPages}</span>
                      <Button tone="secondary" size="compact" disabled={safeSentPage === 0} onClick={() => setSentPage(p => Math.max(0, p - 1))}>
                        Trang trước
                      </Button>
                      <Button tone="secondary" size="compact" disabled={safeSentPage + 1 >= sentTotalPages} onClick={() => setSentPage(p => Math.min(sentTotalPages - 1, p + 1))}>
                        Trang sau
                      </Button>
                    </div>
                  )}
                </>
              )}
            </section>
          </>
        )}

        {pendingRemoveUnknown && !removeTarget && (
          <Notice title="Chưa xác nhận được kết quả gỡ dịch vụ" tone="warning">
            <p>
              {pendingRemoveUnknown.status === 'STILL_PRESENT'
                ? <>Dịch vụ <strong>{pendingRemoveUnknown.targetName}</strong> vẫn còn trong chuyến sau lần kiểm tra gần nhất (phiên bản chuyến: {pendingRemoveUnknown.observedRevision ?? view?.cruiseRevision ?? 'đang tải'}). Vui lòng mở lại xác nhận gỡ bằng phiên bản mới nhất nếu vẫn cần gỡ.</>
                : <>Kết nối bị gián đoạn khi gỡ dịch vụ <strong>{pendingRemoveUnknown.targetName}</strong> khỏi chuyến (phiên bản dự kiến: {pendingRemoveUnknown.expectedRevision}). Thao tác gỡ đang được tạm khóa cho đến khi đối chiếu được dữ liệu xác thực từ máy chủ.</>}
            </p>
            {removeError && <p>{removeError}</p>}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
              <Button size="compact" tone="secondary" busy={reconcilingRemove} onClick={() => void reconcileUnknownRemoval()}>
                Đối chiếu lại dữ liệu chuyến
              </Button>
              {pendingRemoveUnknown.status === 'STILL_PRESENT' && (
                <Button
                  size="compact"
                  tone="text"
                  onClick={() => {
                    upsertPendingRemoval(pendingRemoveUnknown.targetId, null)
                    setRemoveError('')
                  }}
                >
                  Đóng cảnh báo (đã xác nhận còn trên chuyến)
                </Button>
              )}
            </div>
          </Notice>
        )}

        {removeTarget && (
          <Modal
            title="Gỡ dịch vụ khỏi chuyến khởi hành"
            description={removeTarget.serviceName}
            busy={busyId === `remove:${removeTarget.serviceId}`}
            onClose={() => {
              if (busyId === `remove:${removeTarget.serviceId}`) return
              setRemoveTarget(null)
              setRemoveError('')
              setRemoveAffectedPackages([])
            }}
            footer={
              <>
                <Button
                  tone="secondary"
                  disabled={busyId === `remove:${removeTarget.serviceId}`}
                  onClick={() => {
                    setRemoveTarget(null)
                    setRemoveError('')
                    setRemoveAffectedPackages([])
                  }}
                >
                  Đóng
                </Button>
                {removeUnknown ? (
                  <Button
                    tone="secondary"
                    busy={reconcilingRemove}
                    onClick={() => void reconcileUnknownRemoval()}
                  >
                    Đối chiếu lại dữ liệu chuyến
                  </Button>
                ) : (
                  <Button
                    tone="danger"
                    busy={busyId === `remove:${removeTarget.serviceId}`}
                    disabled={busy || removeUnknown || typeof view?.cruiseRevision !== 'number'}
                    onClick={async () => {
                      if (lock.current || removeUnknown || !removeTarget || typeof view?.cruiseRevision !== 'number') return
                      lock.current = true
                      setBusyId(`remove:${removeTarget.serviceId}`)
                      setRemoveError('')
                      setRemoveAffectedPackages([])
                      const removalIntent: PendingProgramRemoval = {
                        userId: access.userId ?? '',
                        cruiseId,
                        kind: 'SERVICE',
                        targetId: removeTarget.serviceId,
                        targetName: removeTarget.serviceName,
                        expectedRevision: view.cruiseRevision,
                        createdAtMs: Date.now(),
                        status: 'UNKNOWN',
                      }
                      savePendingProgramRemoval(access.userId, cruiseId, 'SERVICE', removeTarget.serviceId, removalIntent)
                      try {
                        await asmSupplyApi.removeCruiseService(cruiseId, removeTarget.serviceId, view.cruiseRevision)
                        upsertPendingRemoval(removeTarget.serviceId, null)
                        setRemoveTarget(null)
                        setBatchMessage({
                          tone: 'success',
                          title: 'Đã gỡ dịch vụ khỏi chuyến',
                          detail: `Dịch vụ "${removeTarget.serviceName}" đã được gỡ khỏi chương trình chuyến khởi hành (không xóa khỏi danh mục gốc).`,
                        })
                        query.retry()
                        onChanged?.()
                      } catch (cause) {
                        if (cause instanceof ApiError) {
                          setRemoveAffectedPackages(extractAffectedPackages(cause.details))
                          setRemoveError(formatProgramRemovalError(cause.code, cause.message || 'Không thể gỡ dịch vụ khỏi chuyến.'))
                        } else {
                          setRemoveError(cause instanceof Error ? cause.message : 'Không thể gỡ dịch vụ khỏi chuyến.')
                        }
                        if (mutationOutcomeUnknown(cause)) {
                          upsertPendingRemoval(removeTarget.serviceId, removalIntent)
                        } else {
                          upsertPendingRemoval(removeTarget.serviceId, null)
                        }
                        if (cause instanceof ApiError && cause.code === 'STALE_REVISION') {
                          query.retry()
                          onChanged?.()
                        }
                      } finally {
                        lock.current = false
                        setBusyId(null)
                      }
                    }}
                  >
                    Xác nhận gỡ dịch vụ khỏi chuyến
                  </Button>
                )}
              </>
            }
          >
            <div className={styles.section}>
              <Notice title="Phạm vi thao tác" tone="warning">
                <p>
                  Thao tác này gỡ dịch vụ <strong>{removeTarget.serviceName}</strong> khỏi chuyến khởi hành hiện tại (không xóa khỏi danh mục gốc của hệ thống).
                  Các phân công nháp và đề xuất bố trí liên quan có thể được hệ thống tự hủy; nếu dịch vụ đang nằm trong gói dịch vụ, đã có quyền lợi khách mua, nhân sự hoặc nhà cung cấp xác nhận, hệ thống sẽ chặn thao tác.
                </p>
              </Notice>
              {removeError && <Notice title="Không thể gỡ dịch vụ khỏi chuyến" tone="error"><p>{removeError}</p></Notice>}
              {removeAffectedPackages.length > 0 && (
                <Notice title="Các gói dịch vụ đang sử dụng dịch vụ này" tone="error">
                  <ul style={{ margin: '4px 0 8px', paddingLeft: '18px' }}>
                    {removeAffectedPackages.map(pkg => (
                      <li key={pkg.packageId}>
                        <strong>{pkg.packageName}</strong> ({pkg.packageCode}) · Trạng thái: {pkg.status}
                      </li>
                    ))}
                  </ul>
                  {onOpenPackages && (
                    <Button
                      size="compact"
                      tone="secondary"
                      onClick={() => {
                        setRemoveTarget(null)
                        onOpenPackages()
                      }}
                    >
                      Mở Gói và giá để điều chỉnh
                    </Button>
                  )}
                </Notice>
              )}
              {removeUnknown && (
                <Notice title="Chưa xác nhận được kết quả gỡ dịch vụ" tone="warning">
                  <p>Kết nối bị gián đoạn trước khi máy chủ phản hồi. Vui lòng đối chiếu lại dữ liệu chuyến trước khi thực hiện lại để tránh gửi trùng.</p>
                </Notice>
              )}
            </div>
          </Modal>
        )}

        {catalogOpen && !shipManagerMode && view?.canPropose && (
          <Modal
            large
            title="Chọn dịch vụ cần bố trí trên tàu"
            description="Đánh dấu dịch vụ ở nhiều trang rồi thêm vào danh sách bản nháp."
            busy={busy}
            onClose={() => setCatalogOpen(false)}
            footer={
              <>
                <Button tone="secondary" disabled={busy} onClick={() => setCatalogOpen(false)}>Đóng</Button>
                <Button
                  autoWidth
                  disabled={busy || pendingCheck || !current || effectiveCatalogPicked.size === 0}
                  onClick={addPickedToDrafts}
                >
                  Thêm vào bản nháp ({effectiveCatalogPicked.size})
                </Button>
              </>
            }
          >
            <div className={styles.section}>
              <form className={styles.search} onSubmit={e => { e.preventDefault(); setKeyword(search.trim()); setPage(0) }}>
                <Field htmlFor={`${id}-search`} label="Tìm dịch vụ">
                  <input
                    id={`${id}-search`}
                    type="search"
                    placeholder="Tên hoặc mã dịch vụ"
                    value={search}
                    maxLength={200}
                    onChange={e => setSearch(e.target.value)}
                  />
                </Field>
                <Field htmlFor={`${id}-type-filter`} label="Loại dịch vụ">
                  <select
                    id={`${id}-type-filter`}
                    value={catalogTypeFilter}
                    onChange={e => setCatalogTypeFilter(e.target.value)}
                  >
                    <option value="">Tất cả loại</option>
                    {catalogTypeOptions.map(type => (
                      <option key={type} value={type}>{serviceTypes[type] ?? type}</option>
                    ))}
                  </select>
                </Field>
                <Button type="submit" tone="secondary" autoWidth>Tìm kiếm</Button>
                {(keyword || catalogTypeFilter) && (
                  <Button type="button" tone="text" onClick={() => { setSearch(''); setKeyword(''); setCatalogTypeFilter(''); setPage(0) }}>
                    Xóa bộ lọc
                  </Button>
                )}
              </form>

              {choices.loading && <Loading label="Đang tải danh mục dịch vụ…" />}
              {choices.error && (
                <Notice tone="error" title="Chưa tải được danh mục dịch vụ">
                  <p>{choices.error.message}</p>
                  <Button tone="secondary" size="compact" onClick={choices.retry}>Thử lại</Button>
                </Notice>
              )}

              {!choices.loading && !choices.error && choices.data && (
                filteredCatalogRows.length ? (
                  <>
                    <div className={styles.catalogSelectionBar}>
                      <div className={styles.catalogSelectionSummary}>
                        <label className={styles.checkboxLabel}>
                          <input
                            type="checkbox"
                            aria-label={`Chọn trang này (${selectableOnPage.length})`}
                            checked={allSelectableOnPagePicked}
                            disabled={busy || pendingCheck || !current || selectableOnPage.length === 0}
                            onChange={e => setCatalogPicked(old => toggleCatalogPage(old, selectableOnPage, e.target.checked))}
                          />
                          <span>Chọn trang này ({selectableOnPage.length})</span>
                        </label>
                        <span aria-live="polite">
                          Đã chọn xuyên trang: <strong>{effectiveCatalogPicked.size}</strong> dịch vụ
                        </span>
                      </div>
                      {effectiveCatalogPicked.size > 0 && (
                        <Button
                          type="button"
                          tone="text"
                          size="compact"
                          disabled={busy}
                          onClick={() => setCatalogPicked(new Map())}
                        >
                          Bỏ chọn ({effectiveCatalogPicked.size})
                        </Button>
                      )}
                    </div>

                    <DataTable
                      label="Chọn dịch vụ"
                      headers={['Chọn', 'Dịch vụ', 'Loại', 'Sức chứa', 'Nhân sự mặc định', 'Trạng thái']}
                      numericColumns={[3, 4]}
                    >
                      {filteredCatalogRows.map(service => {
                        const alreadySelected = draftIds.has(service.id)
                        const sent = alreadySentIds.has(service.id)
                        const picked = effectiveCatalogPicked.has(service.id)
                        return (
                          <tr key={service.id} className={picked ? styles.selectedRow : undefined}>
                            <td className={styles.checkboxCell}>
                              <input
                                type="checkbox"
                                aria-label={`Chọn dịch vụ ${service.name}`}
                                checked={picked}
                                disabled={busy || pendingCheck || !current || alreadySelected || sent}
                                onChange={() => setCatalogPicked(old => toggleCatalogChoice(old, service))}
                              />
                            </td>
                            <th scope="row">{service.name}</th>
                            <td>{serviceTypes[service.type] ?? 'Dịch vụ khác'}</td>
                            <td data-numeric="">{service.capacity ?? 'Chưa cấu hình'}</td>
                            <td data-numeric="">{service.requiredStaff ?? 'Chưa cấu hình'}</td>
                            <td>
                              {sent ? (
                                <Badge label="Đã gửi" tone="success" />
                              ) : alreadySelected ? (
                                <Badge label="Trong bản nháp" tone="info" />
                              ) : picked ? (
                                <Badge label="Đang chọn" tone="warning" />
                              ) : (
                                <span>Chưa chọn</span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </DataTable>
                  </>
                ) : (
                  <Empty title="Không có dịch vụ phù hợp" />
                )
              )}

              {!choices.error && choices.data && (choices.data.totalPages > 1 || page > 0) && (
                <div className={styles.pagination}>
                  <span>
                    {choices.data.totalElements} dịch vụ · Trang {page + 1}
                    {page < choices.data.totalPages ? `/${choices.data.totalPages}` : ''}
                  </span>
                  <Button tone="secondary" size="compact" disabled={page === 0 || choices.loading} onClick={() => setPage(n => Math.max(0, n - 1))}>
                    Trang trước
                  </Button>
                  <Button tone="secondary" size="compact" disabled={page + 1 >= choices.data!.totalPages || choices.loading} onClick={() => setPage(n => n + 1)}>
                    Trang sau
                  </Button>
                </div>
              )}
            </div>
          </Modal>
        )}

        {noteDrawerDraft && (
          <Modal
            variant="drawer"
            title={`Nhu cầu bố trí — ${noteDrawerDraft.name}`}
            dirty={noteDrawerText !== noteDrawerDraft.note}
            onClose={() => { setNoteDrawerId(null); setNoteDrawerText('') }}
            footer={
              <>
                <Button tone="secondary" onClick={() => { setNoteDrawerId(null); setNoteDrawerText('') }}>Hủy</Button>
                <Button disabled={!noteDrawerText.trim() || noteDrawerText.trim().length > MAX_NOTE_LENGTH} onClick={saveNoteDrawer}>
                  Lưu vào bản nháp
                </Button>
              </>
            }
          >
            <Field htmlFor={`${id}-drawer-note`} label="Nhu cầu bố trí chi tiết *" hint={`${noteDrawerText.trim().length}/${MAX_NOTE_LENGTH} ký tự (chưa gửi lên máy chủ)`}>
              <textarea
                id={`${id}-drawer-note`}
                rows={6}
                required
                value={noteDrawerText}
                onChange={e => setNoteDrawerText(e.target.value)}
              />
            </Field>
          </Modal>
        )}

        {returnTarget && (
          <Modal
            title={`Yêu cầu bổ sung — ${returnTarget.serviceName}`}
            busy={busyId === returnTarget.serviceId}
            dirty={Boolean(reason)}
            onClose={() => { if (!busy) { setReturnTarget(null); setReason('') } }}
            footer={
              <>
                <Button tone="secondary" disabled={busy} onClick={() => { setReturnTarget(null); setReason('') }}>
                  Hủy
                </Button>
                <Button
                  busy={busyId === returnTarget.serviceId}
                  disabled={busy || pendingCheck || !current || !reason.trim() || reason.trim().length > MAX_NOTE_LENGTH}
                  onClick={() => review(returnTarget, false, reason)}
                >
                  Gửi yêu cầu bổ sung
                </Button>
              </>
            }
          >
            <p>
              Đề nghị boong hiện tại: <strong>{returnTarget.deckName}</strong>
            </p>
            <Field htmlFor={`${id}-modal-reason`} label="Lý do yêu cầu bổ sung *" hint={`${reason.trim().length}/${MAX_NOTE_LENGTH} ký tự`}>
              <textarea
                id={`${id}-modal-reason`}
                required
                rows={4}
                maxLength={MAX_NOTE_LENGTH}
                value={reason}
                disabled={busy || pendingCheck || !current}
                onChange={e => setReason(e.target.value)}
              />
            </Field>
            {error?.target === returnTarget.serviceId && (
              <Notice tone="error" title="Chưa gửi được yêu cầu bổ sung">
                <p>{error.message}</p>
              </Notice>
            )}
          </Modal>
        )}

        {guard.prompt}
      </div>
    </Panel>
  )
}
