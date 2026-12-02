import { useCallback, useId, useMemo, useRef, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, Loading, Modal, Notice, Panel, useUnsavedFormGuard } from '@/shared/ui'
import { serviceTypes } from '@/shared/i18n/service-labels'
import { formatOperatingBudget } from '../api/preparation-api'
import {
  addProposalSelection,
  applyBulkDeckToChecked,
  applyDraftRowErrors,
  markDraftsSubmitting,
  removeConfirmedSavedDrafts,
  removeDraft,
  toggleAllDraftsChecked,
  toggleDraftChecked,
  updateDraftDeck,
  updateDraftNote,
  validateCheckedDrafts,
  type BatchRowError,
  type ProposalDraft,
  type ServiceChoice,
} from '../model/service-location-selection'
import styles from './ServiceLocations.module.css'

type Option = { id: string; name: string }
type Request = {
  serviceId: string
  serviceName: string
  deckName: string
  status: 'PENDING' | 'CONFIRMED' | 'RETURNED'
  note: string
  reviewNote: string | null
  revision: number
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
}
type Options = { content: ServiceChoice[]; page: number; totalPages: number; totalElements: number }
type BatchResult = { view: View; rowErrors: BatchRowError[] }

const DRAFT_PAGE_SIZE = 10
const SENT_PAGE_SIZE = 10
const statusLabels = { PENDING: 'Chờ Quản lý tàu', CONFIRMED: 'Đã xác nhận', RETURNED: 'Cần bổ sung' } as const
const shipManagerStatusLabels = { PENDING: 'Chờ chấp thuận boong', CONFIRMED: 'Đã chấp thuận boong', RETURNED: 'Yêu cầu bổ sung' } as const
const statusTones = { PENDING: 'warning', CONFIRMED: 'success', RETURNED: 'error' } as const

function extractBatchRowErrors(cause: unknown): Map<string, string> {
  const map = new Map<string, string>()
  if (!(cause instanceof ApiError) || !cause.details || typeof cause.details !== 'object') return map
  const details = cause.details as { rowErrors?: unknown }
  if (!Array.isArray(details.rowErrors)) return map
  for (const item of details.rowErrors) {
    if (item && typeof item === 'object') {
      const row = item as { serviceId?: unknown; message?: unknown }
      if (typeof row.serviceId === 'string' && typeof row.message === 'string') {
        map.set(row.serviceId, row.message)
      }
    }
  }
  return map
}

export function ServiceLocationRequests({
  cruiseId,
  onChanged,
  unavailable = false,
  shipManagerMode = false,
  placedServiceIds,
}: {
  cruiseId: string
  onChanged?: () => void
  unavailable?: boolean
  shipManagerMode?: boolean
  placedServiceIds?: ReadonlySet<string>
}) {
  const access = useSessionAccess()
  const id = useId()
  const root = `/cruise/${encodeURIComponent(cruiseId)}/service-locations`
  const query = useReadQuery(`${root}:${access.userId}`, useCallback(signal => apiRequest<View>(root, { signal }), [root]))

  const [page, setPage] = useState(0)
  const [search, setSearch] = useState('')
  const [keyword, setKeyword] = useState('')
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
  const [busyId, setBusyId] = useState<string | null>(null)
  const [batchMessage, setBatchMessage] = useState<{ tone: 'success' | 'warning' | 'error'; title: string; detail: string } | null>(null)
  const [error, setError] = useState<{ target: string; message: string; code?: string } | null>(null)

  const lock = useRef(false)
  const view = query.data
  const busy = busyId !== null
  const current = !unavailable && !query.loading && !query.refreshing && !query.error
  const isShipReviewOnly = shipManagerMode || Boolean(view && !view.canPropose && view.canReview)
  const activeStatusLabels = isShipReviewOnly ? shipManagerStatusLabels : statusLabels
  const guard = useUnsavedFormGuard(selected.length > 0 || Boolean(reason), busy)

  const choices = useReadQuery(
    `${root}:options:${page}:${keyword}:${!shipManagerMode && Boolean(view?.canPropose)}`,
    useCallback(
      signal => (!shipManagerMode && view?.canPropose ? apiRequest<Options>(`${root}/options`, { query: { page, size: 10, keyword }, signal }) : Promise.resolve(null)),
      [root, page, keyword, shipManagerMode, view?.canPropose],
    ),
  )

  const validDeckIds = useMemo(() => new Set((view?.decks ?? []).map(d => d.id)), [view?.decks])
  const alreadySentIds = useMemo(
    () => new Set((view?.requests ?? []).filter(r => r.status !== 'RETURNED').map(r => r.serviceId)),
    [view?.requests],
  )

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
    if (lock.current || !current || !view?.canPropose || checkedCount === 0) return
    const { valid, errors: clientErrors } = validateCheckedDrafts(selected, validDeckIds, alreadySentIds)
    if (clientErrors.size > 0) {
      setSelected(old => applyDraftRowErrors(old, clientErrors))
      setBatchMessage({
        tone: 'error',
        title: 'Chưa thể gửi lô đề xuất',
        detail: `Có ${clientErrors.size} dịch vụ được chọn chưa điền đủ boong hợp lệ hoặc nhu cầu bố trí. Toàn bộ bản nhập vẫn được giữ.`,
      })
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
    lock.current = true
    setBusyId('batch')
    setBatchMessage(null)
    setError(null)
    setSelected(old => markDraftsSubmitting(old, submittingIds))

    try {
      const idempotencyKey = typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `sl-batch-${Date.now()}`
      const result = await apiRequest<BatchResult>(`${root}/batch`, {
        method: 'POST',
        body: {
          expectedCruiseRevision: view.cruiseRevision ?? undefined,
          idempotencyKey,
          items: valid.map(item => ({
            serviceId: item.id,
            deckId: item.deckId,
            note: item.note.trim(),
          })),
        },
      })
      const confirmedIds = new Set(
        (result.view?.requests ?? [])
          .filter(req => submittingIds.has(req.serviceId) && req.status !== 'RETURNED')
          .map(req => req.serviceId),
      )
      setSelected(old => removeConfirmedSavedDrafts(old, confirmedIds))
      setBatchMessage({
        tone: 'success',
        title: 'Đã gửi lô đề xuất bố trí',
        detail: `Đã lưu thành công ${confirmedIds.size} đề xuất bố trí theo boong trong một giao dịch.`,
      })
      query.retry()
      choices.retry()
      onChanged?.()
    } catch (cause) {
      const uncertain = mutationOutcomeUnknown(cause)
      const serverRowErrors = extractBatchRowErrors(cause)
      if (serverRowErrors.size > 0) {
        setSelected(old => applyDraftRowErrors(old, serverRowErrors))
        setBatchMessage({
          tone: 'error',
          title: 'Lô đề xuất bị từ chối (chưa lưu dòng nào)',
          detail: cause instanceof Error ? cause.message : 'Có dòng đề xuất không hợp lệ. Kiểm tra lỗi từng dòng bên dưới.',
        })
      } else {
        setSelected(old => applyDraftRowErrors(old, new Map()))
        setBatchMessage({
          tone: uncertain ? 'warning' : 'error',
          title: uncertain ? 'Chưa xác nhận được kết quả từ máy chủ' : 'Chưa gửi được lô đề xuất',
          detail: uncertain
            ? 'Hệ thống đang tải lại danh sách để đối chiếu trước khi gửi lại. Toàn bộ bản nhập của bạn vẫn được giữ.'
            : cause instanceof Error ? cause.message : 'Chưa lưu được lô đề xuất. Nội dung vẫn được giữ.',
        })
      }
      query.retry()
      choices.retry()
    } finally {
      lock.current = false
      setBusyId(null)
    }
  }

  async function submitReview(url: string, body: object, target: string, done: () => void) {
    if (lock.current || !current) return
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
    if (!confirm && (!trimmed || trimmed.length > 500)) return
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
      <Panel title={shipManagerMode ? 'Đề nghị boong từ Quản lý dịch vụ' : 'Bố trí dịch vụ'}>
        <Notice tone="warning" title="Chưa có quyền xử lý chuyến này">
          <p>{query.error.message}</p>
          {!shipManagerMode && (
            <ButtonLink to="/admin/preparation-requests" tone="secondary">Yêu cầu chuẩn bị chương trình</ButtonLink>
          )}
        </Notice>
        {guard.prompt}
      </Panel>
    )
  }

  return (
    <Panel title={isShipReviewOnly ? 'Đề nghị boong từ Quản lý dịch vụ' : 'Bố trí dịch vụ'}>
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
            {view.operatingBudgetVnd && !isShipReviewOnly && (
              <p className={styles.budget}>
                Ngân sách vận hành: <strong>{formatOperatingBudget(view.operatingBudgetVnd)}</strong>
              </p>
            )}
            {view.deckBlocker && (
              <Notice tone="warning" title={view.deckBlocker === 'SHIP_REQUIRED' ? 'Chuyến chưa có tàu' : 'Tàu chưa có boong phục vụ'}>
                Hoàn tất cấu hình tàu và boong trước khi đề xuất bố trí.
              </Notice>
            )}

            {!shipManagerMode && view.canPropose && (
              <section aria-label="Dịch vụ có thể bố trí" className={styles.section}>
                <div className={styles.heading}>
                  <h3>Dịch vụ có thể bố trí</h3>
                  <Button tone="text" size="compact" onClick={choices.retry}>Tải lại danh mục</Button>
                </div>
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
                  <Button type="submit" tone="secondary" autoWidth>Tìm kiếm</Button>
                  {keyword && (
                    <Button type="button" tone="text" onClick={() => { setSearch(''); setKeyword(''); setPage(0) }}>
                      Xóa bộ lọc
                    </Button>
                  )}
                </form>
                {choices.loading && <Loading label="Đang tải dịch vụ…" />}
                {choices.error && (
                  <Notice tone="error" title="Chưa tải được dịch vụ">
                    <p>{choices.error.message}</p>
                    <Button onClick={choices.retry}>Thử lại</Button>
                  </Notice>
                )}
                {!choices.loading && !choices.error && choices.data && (
                  choices.data.content.length ? (
                    <DataTable label="Chọn dịch vụ" headers={['Dịch vụ', 'Loại', 'Sức chứa', 'Nhân sự mặc định', 'Thao tác']} numericColumns={[2, 3]}>
                      {choices.data.content.map(service => {
                        const alreadySelected = selected.some(item => item.id === service.id)
                        const sent = alreadySentIds.has(service.id)
                        return (
                          <tr key={service.id}>
                            <th scope="row">{service.name}</th>
                            <td>{serviceTypes[service.type] ?? 'Dịch vụ khác'}</td>
                            <td>{service.capacity ?? 'Chưa cấu hình'}</td>
                            <td>{service.requiredStaff ?? 'Không có nhu cầu'}</td>
                            <td>
                              <Button
                                tone="secondary"
                                size="compact"
                                disabled={busy || !current || alreadySelected || sent}
                                onClick={() => setSelected(old => addProposalSelection(old, service))}
                              >
                                {sent ? 'Đã gửi' : alreadySelected ? 'Đã chọn' : 'Thêm'}
                              </Button>
                            </td>
                          </tr>
                        )
                      })}
                    </DataTable>
                  ) : (
                    <Empty title="Không có dịch vụ phù hợp" />
                  )
                )}
                {choices.data && (choices.data.totalPages > 1 || page > 0) && (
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
              </section>
            )}

            <section aria-label={isShipReviewOnly ? 'Đề nghị boong theo dịch vụ' : 'Dịch vụ đã chọn'} className={styles.section}>
              {!isShipReviewOnly && (
                <div className={styles.heading}>
                  <h3>Dịch vụ đã chọn ({selected.length})</h3>
                </div>
              )}
              {isShipReviewOnly && (
                <Notice tone="info" title="Phân biệt chấp thuận boong và bố trí khu vực & POS">
                  Chấp thuận boong chỉ xác nhận vị trí boong dự kiến với Quản lý dịch vụ. Việc chọn khu vực vật lý cụ thể và gắn máy POS được thực hiện trong phần Phương án khu vực &amp; nhân sự.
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

              {!shipManagerMode && view.canPropose && selected.length > 0 && (
                <>
                  <div className={styles.bulkBar}>
                    <Field htmlFor={`${id}-bulk-deck`} label="Gán nhanh boong cho các dòng đã chọn">
                      <select
                        id={`${id}-bulk-deck`}
                        value={bulkDeckId}
                        disabled={busy || !current}
                        onChange={e => setBulkDeckId(e.target.value)}
                      >
                        <option value="">Chọn boong áp dụng hàng loạt</option>
                        {view.decks.map(deck => (
                          <option key={deck.id} value={deck.id}>{deck.name}</option>
                        ))}
                      </select>
                    </Field>
                    <Button
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={busy || !current || !bulkDeckId || checkedCount === 0}
                      onClick={() => setSelected(old => applyBulkDeckToChecked(old, bulkDeckId))}
                    >
                      Áp dụng boong ({checkedCount})
                    </Button>
                    <div className={styles.bulkPrimary}>
                      <Button
                        autoWidth
                        busy={busyId === 'batch'}
                        disabled={busy || !current || checkedCount === 0}
                        onClick={() => void submitBatch()}
                      >
                        Gửi đề xuất đã chọn ({checkedCount})
                      </Button>
                    </div>
                  </div>

                  <DataTable
                    label="Danh sách nháp đề xuất bố trí theo lô"
                    headers={['Chọn', 'Dịch vụ', 'Boong đề xuất *', 'Nhu cầu bố trí *', 'Thao tác']}
                  >
                    <tr>
                      <td>
                        <input
                          type="checkbox"
                          aria-label="Chọn tất cả dịch vụ nháp trên trang này"
                          checked={allVisibleDraftsChecked}
                          disabled={busy || !current}
                          onChange={e => setSelected(old => toggleAllDraftsChecked(old, visibleDrafts.map(d => d.id), e.target.checked))}
                        />
                      </td>
                      <td colSpan={4}>
                        <small>Chọn/bỏ chọn nhanh {visibleDrafts.length} dịch vụ trên trang này (lựa chọn và bản nhập được giữ khi chuyển trang).</small>
                      </td>
                    </tr>
                    {visibleDrafts.map(draft => (
                      <tr key={draft.id} className={draft.checked ? styles.selectedRow : undefined}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Chọn gửi ${draft.name}`}
                            checked={draft.checked}
                            disabled={busy || !current}
                            onChange={() => setSelected(old => toggleDraftChecked(old, draft.id))}
                          />
                        </td>
                        <th scope="row">
                          <div>
                            <strong>{draft.name}</strong>
                            {draft.rowError && <p role="alert" className={styles.rowError}>{draft.rowError}</p>}
                          </div>
                        </th>
                        <td>
                          <select
                            aria-label={`Boong đề xuất cho ${draft.name}`}
                            className={styles.inlineSelect}
                            value={draft.deckId}
                            disabled={busy || !current}
                            onChange={e => setSelected(old => updateDraftDeck(old, draft.id, e.target.value))}
                          >
                            <option value="">Chọn boong trên tàu</option>
                            {view.decks.map(deck => (
                              <option key={deck.id} value={deck.id}>{deck.name}</option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <div className={styles.noteCell}>
                            {draft.note.trim() ? (
                              <p className={styles.notePreview}>{draft.note}</p>
                            ) : (
                              <p className={styles.noteMissing}>Chưa nhập nhu cầu bố trí</p>
                            )}
                            <Button
                              type="button"
                              tone="secondary"
                              size="compact"
                              autoWidth
                              disabled={busy || !current}
                              onClick={() => openNoteDrawer(draft)}
                            >
                              {draft.note.trim() ? 'Sửa ghi chú' : 'Nhập ghi chú'}
                            </Button>
                          </div>
                        </td>
                        <td>
                          <Button
                            type="button"
                            tone="text"
                            size="compact"
                            disabled={busy || !current}
                            onClick={() => {
                              if (!draft.note && !draft.deckId || window.confirm('Bỏ dịch vụ và nội dung bố trí đang nhập?')) {
                                setSelected(old => removeDraft(old, draft.id))
                              }
                            }}
                          >
                            Bỏ chọn
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </DataTable>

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
                </>
              )}

              {!selected.length && !view.requests.length && (
                <p>
                  {view.canPropose
                    ? 'Chọn dịch vụ ở bảng trên để đề xuất boong và nhu cầu bố trí theo lô.'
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

                  {visibleRequests.length === 0 ? (
                    <Empty title="Không có đề nghị khớp bộ lọc hiện tại" />
                  ) : (
                    <DataTable
                      label={isShipReviewOnly ? 'Đề nghị boong từ Quản lý dịch vụ' : 'Đề nghị đã gửi'}
                      headers={
                        isShipReviewOnly && placedServiceIds
                          ? ['Dịch vụ', 'Đề nghị boong', 'Nhu cầu và phản hồi', 'Chấp thuận boong', 'Bố trí khu vực & POS', 'Thao tác']
                          : ['Dịch vụ', 'Boong đề xuất', 'Nhu cầu và phản hồi', 'Trạng thái', 'Thao tác']
                      }
                    >
                      {visibleRequests.map(request => (
                        <tr key={request.serviceId}>
                          <th scope="row">{request.serviceName}</th>
                          <td>{request.deckName}</td>
                          <td>
                            <p>{request.note}</p>
                            {request.reviewNote && <p><strong>Phản hồi:</strong> {request.reviewNote}</p>}
                            {error?.target === request.serviceId && (
                              <Notice tone="error" title="Chưa cập nhật được bố trí">
                                <p>{error.message}</p>
                                {error.code === 'SERVICE_LOCATION_NOT_AVAILABLE' && (
                                  <ButtonLink tone="secondary" size="compact" to={view.shipId ? `/admin/ships/${encodeURIComponent(view.shipId)}?tab=areas` : '/admin/ships'}>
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
                                    maxLength={500}
                                    value={reason}
                                    disabled={busy || !current}
                                    onChange={e => setReason(e.target.value)}
                                  />
                                </Field>
                                <Button type="submit" size="compact" disabled={busy || !current || !reason.trim()}>Gửi trả lại</Button>
                                <Button type="button" tone="text" disabled={busy || !current} onClick={() => { setReturnId(''); setReason('') }}>Hủy</Button>
                              </form>
                            )}
                          </td>
                          <td>
                            <Badge
                              label={request.status === 'PENDING' && view.shipAssigned === false ? 'Chờ phân công Quản lý tàu' : activeStatusLabels[request.status]}
                              tone={statusTones[request.status]}
                            />
                          </td>
                          {isShipReviewOnly && placedServiceIds && (
                            <td>
                              <Badge
                                label={placedServiceIds.has(request.serviceId) ? 'Đã bố trí khu vực & POS' : 'Chưa bố trí khu vực & POS'}
                                tone={placedServiceIds.has(request.serviceId) ? 'success' : 'neutral'}
                              />
                            </td>
                          )}
                          <td>
                            {view.canReview && request.status === 'PENDING' && (isShipReviewOnly || returnId !== request.serviceId) && (
                              <div className={styles.actions}>
                                <Button size="compact" disabled={busy || !current} busy={busyId === request.serviceId} onClick={() => review(request, true)}>
                                  {isShipReviewOnly ? 'Chấp thuận boong' : 'Xác nhận bố trí'}
                                </Button>
                                <Button
                                  tone={isShipReviewOnly ? 'secondary' : 'text'}
                                  size="compact"
                                  disabled={busy || !current}
                                  onClick={() => {
                                    setReason('')
                                    setError(null)
                                    if (isShipReviewOnly) setReturnTarget(request)
                                    else setReturnId(request.serviceId)
                                  }}
                                >
                                  {isShipReviewOnly ? 'Yêu cầu bổ sung' : 'Trả lại'}
                                </Button>
                              </div>
                            )}
                            {!shipManagerMode && view.canPropose && request.status === 'RETURNED' && !selected.some(item => item.id === request.serviceId) && (
                              <Button
                                size="compact"
                                tone="secondary"
                                disabled={busy || !current}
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
                          </td>
                        </tr>
                      ))}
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

        {noteDrawerDraft && (
          <Modal
            variant="drawer"
            title={`Nhu cầu bố trí — ${noteDrawerDraft.name}`}
            dirty={noteDrawerText !== noteDrawerDraft.note}
            onClose={() => { setNoteDrawerId(null); setNoteDrawerText('') }}
            footer={
              <>
                <Button tone="secondary" onClick={() => { setNoteDrawerId(null); setNoteDrawerText('') }}>Hủy</Button>
                <Button disabled={!noteDrawerText.trim() || noteDrawerText.trim().length > 500} onClick={saveNoteDrawer}>
                  Lưu ghi chú
                </Button>
              </>
            }
          >
            <Field htmlFor={`${id}-drawer-note`} label="Nhu cầu bố trí chi tiết *" hint={`${noteDrawerText.length}/500 ký tự`}>
              <textarea
                id={`${id}-drawer-note`}
                rows={5}
                maxLength={500}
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
                  disabled={busy || !current || !reason.trim() || reason.trim().length > 500}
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
            <Field htmlFor={`${id}-modal-reason`} label="Lý do yêu cầu bổ sung *" hint={`${reason.trim().length}/500 ký tự`}>
              <textarea
                id={`${id}-modal-reason`}
                required
                rows={4}
                maxLength={500}
                value={reason}
                disabled={busy || !current}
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
