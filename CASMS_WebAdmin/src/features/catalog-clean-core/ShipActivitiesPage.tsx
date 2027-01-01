import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import {
  ActionOverflowMenu,
  Badge,
  Button,
  DataTable,
  Empty,
  EntityIdentity,
  Field,
  HrPagination,
  ListFilters,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
  type OverflowMenuItem,
} from '@/shared/ui'
import { CleanCoreApiError, type CleanCoreOperationalBlocker } from '@/shared/api/clean-core-errors'
import {
  createOffering,
  editOffering,
  formatCatalogStatusLabel,
  getShipIncludedActivityDetail,
  listOfferings,
  parsePageIndexParam,
  parsePageSizeParam,
  transitionOffering,
  type CatalogOffering,
  type CatalogPage,
} from './catalog-api'
import { formatCatalogBlockerStatusVi, isValidCatalogCode } from './catalog-stage3-helpers'
import styles from './CatalogWorkspace.module.css'

const PAGE_SIZE_OPTIONS = [20, 50] as const

export function ShipActivitiesPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const appliedQuery = (searchParams.get('q') ?? '').trim()
  const page = parsePageIndexParam(searchParams.get('page'))
  const pageSize = parsePageSizeParam(searchParams.get('size'), PAGE_SIZE_OPTIONS, 20)

  const [draftQuery, setDraftQuery] = useState(appliedQuery)
  const prevAppliedRef = useRef(appliedQuery)
  useEffect(() => {
    if (prevAppliedRef.current !== appliedQuery) {
      prevAppliedRef.current = appliedQuery
      setDraftQuery(appliedQuery)
    }
  }, [appliedQuery])

  // Live debounced search on ship activities list
  useEffect(() => {
    const trimmed = draftQuery.trim()
    if (trimmed === appliedQuery) return
    const timer = window.setTimeout(() => {
      const next = new URLSearchParams()
      if (trimmed) next.set('q', trimmed)
      if (pageSize !== 20) next.set('size', String(pageSize))
      setSearchParams(next, { replace: true })
    }, 300)
    return () => window.clearTimeout(timer)
  }, [draftQuery, appliedQuery, pageSize, setSearchParams])

  const [reloadTick, setReloadTick] = useState(0)
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'DRAFT' | 'ACTIVE' | 'RETIRED'>('ALL')
  const listKey = `${appliedQuery}|${statusFilter}|${page}|${pageSize}|${reloadTick}`
  const [settledKey, setSettledKey] = useState('')
  const [activitiesPage, setActivitiesPage] = useState<CatalogPage<CatalogOffering> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const listSeqRef = useRef(0)

  const [openCreate, setOpenCreate] = useState(false)
  const [editTarget, setEditTarget] = useState<CatalogOffering | null>(null)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [cap, setCap] = useState('')
  const [dur, setDur] = useState('')
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<{
    code?: string
    name?: string
    description?: string
    cap?: string
    dur?: string
  }>({})
  const [detailItem, setDetailItem] = useState<CatalogOffering | null>(null)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [retireTarget, setRetireTarget] = useState<CatalogOffering | null>(null)
  const [retireBusy, setRetireBusy] = useState(false)
  const [retireError, setRetireError] = useState<string | null>(null)
  const [retireBlockers, setRetireBlockers] = useState<readonly CleanCoreOperationalBlocker[]>([])
  const detailSeqRef = useRef(0)
  const detailAbortRef = useRef<AbortController | null>(null)
  const lastDetailTriggerRef = useRef<HTMLButtonElement | null>(null)

  function updateListUrl(nextQ: string, nextPage: number, nextSize: number = pageSize) {
    const next = new URLSearchParams()
    const trimmed = nextQ.trim()
    if (trimmed) next.set('q', trimmed)
    if (nextPage > 0) next.set('page', String(nextPage + 1))
    if (nextSize !== 20) next.set('size', String(nextSize))
    setSearchParams(next, { replace: false })
  }

  async function openDetail(id: string, trigger?: HTMLButtonElement | null) {
    if (trigger) lastDetailTriggerRef.current = trigger
    detailAbortRef.current?.abort()
    const controller = new AbortController()
    detailAbortRef.current = controller
    const seq = ++detailSeqRef.current
    setDetailError(null)
    try {
      const full = await getShipIncludedActivityDetail({ activityId: id, signal: controller.signal })
      if (controller.signal.aborted || seq !== detailSeqRef.current) return
      setDetailItem(full)
    } catch (err) {
      if (controller.signal.aborted || seq !== detailSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      setDetailError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải chi tiết hoạt động.')
    }
  }

  function closeDetail() {
    detailAbortRef.current?.abort()
    detailSeqRef.current += 1
    setDetailItem(null)
    const trigger = lastDetailTriggerRef.current
    if (trigger) window.requestAnimationFrame(() => trigger.focus())
  }

  useEffect(() => {
    return () => {
      detailAbortRef.current?.abort()
    }
  }, [])

  const loading = settledKey !== listKey

  useEffect(() => {
    const controller = new AbortController()
    const seq = ++listSeqRef.current
    const loadPromise: Promise<CatalogPage<CatalogOffering>> = statusFilter === 'ALL'
      ? listOfferings({ scope: 'ship-included', q: appliedQuery, page, size: pageSize, signal: controller.signal })
      : (async () => {
          const collected: CatalogOffering[] = []
          const seen = new Set<string>()
          for (let pageIdx = 0; pageIdx < 20; pageIdx += 1) {
            const batch = await listOfferings({
              scope: 'ship-included',
              q: appliedQuery,
              page: pageIdx,
              size: 100,
              signal: controller.signal,
            })
            for (const item of batch.items) {
              if (!seen.has(item.id)) {
                seen.add(item.id)
                collected.push(item)
              }
            }
            if (collected.length >= batch.total || batch.items.length === 0) break
          }
          const filtered = collected.filter(it => it.status === statusFilter)
          const total = filtered.length
          const maxPage = Math.max(0, Math.ceil(total / pageSize) - 1)
          const safePage = Math.min(page, maxPage)
          const start = safePage * pageSize
          return {
            items: filtered.slice(start, start + pageSize),
            total,
            page: safePage,
            size: pageSize,
          }
        })()

    loadPromise
      .then(res => {
        if (controller.signal.aborted || seq !== listSeqRef.current) return
        setActivitiesPage(res)
        setError(null)
        setSettledKey(listKey)
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== listSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setActivitiesPage(null)
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách hoạt động trên tàu.')
        setSettledKey(listKey)
      })
    return () => controller.abort()
  }, [appliedQuery, statusFilter, page, pageSize, listKey])

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault()
    const trimmed = draftQuery.trim()
    if (!trimmed && !appliedQuery) {
      setDraftQuery('')
      return
    }
    setDraftQuery(trimmed)
    updateListUrl(trimmed, 0, pageSize)
  }

  function handleResetFilters() {
    setDraftQuery('')
    setStatusFilter('ALL')
    updateListUrl('', 0, 20)
  }

  function openEditModal(item: CatalogOffering) {
    setEditTarget(item)
    setCode(item.code)
    setName(item.name)
    setDescription(item.description ?? '')
    setCap(item.capacity !== null ? String(item.capacity) : '')
    setDur(item.durationMinutes !== null ? String(item.durationMinutes) : '')
    setFieldErrors({})
    setFormError(null)
    setOpenCreate(true)
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    if (savingRef.current) return
    const trimmedCode = code.trim()
    const trimmedName = name.trim()
    const trimmedDesc = description.trim()
    const nextFieldErrors: { code?: string; name?: string; description?: string; cap?: string; dur?: string } = {}
    if (!editTarget && trimmedCode && !isValidCatalogCode(trimmedCode)) {
      nextFieldErrors.code = 'Mã hoạt động bắt đầu bằng chữ/số, gồm A–Z, 0–9, _, ., - (tối đa 60 ký tự).'
    }
    if (!trimmedName || trimmedName.length > 200) {
      nextFieldErrors.name = 'Tên hoạt động là bắt buộc và không vượt quá 200 ký tự.'
    }
    if (trimmedDesc.length > 10000) {
      nextFieldErrors.description = 'Mô tả chi tiết không vượt quá 10.000 ký tự.'
    }
    const capTrim = cap.trim()
    const durTrim = dur.trim()
    const capVal = capTrim ? Number(capTrim) : null
    const durVal = durTrim ? Number(durTrim) : null
    if (capTrim && (!/^[1-9]\d*$/.test(capTrim) || capVal === null || capVal > 10000)) {
      nextFieldErrors.cap = 'Sức chứa phải là số nguyên dương (tối đa 10.000 khách).'
    }
    if (durTrim && (!/^[1-9]\d*$/.test(durTrim) || durVal === null || durVal > 1440)) {
      nextFieldErrors.dur = 'Thời lượng phải là số nguyên dương (tối đa 1.440 phút).'
    }
    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors)
      setFormError('Vui lòng kiểm tra lại các trường đánh dấu lỗi trước khi lưu.')
      return
    }
    savingRef.current = true
    setSaving(true)
    setFieldErrors({})
    setFormError(null)
    try {
      if (editTarget) {
        const updated = await editOffering({
          shipIncluded: true,
          offeringId: editTarget.id,
          revision: editTarget.revision,
          name: trimmedName,
          description: trimmedDesc || null,
          kind: 'ACTIVITY',
          locationType: 'ONBOARD',
          capacity: capVal,
          durationMinutes: durVal,
          requiresReservation: editTarget.requiresReservation,
        })
        setFeedback(`Đã cập nhật hoạt động trên tàu ${updated.name}.`)
      } else {
        const created = await createOffering({
          shipIncluded: true,
          code: trimmedCode || undefined,
          name: trimmedName,
          description: trimmedDesc || undefined,
          kind: 'ACTIVITY',
          locationType: 'ONBOARD',
          capacity: capVal,
          durationMinutes: durVal,
          requiresReservation: false,
        })
        setFeedback(`Đã tạo hoạt động trên tàu ${created.name} (${created.code}).`)
      }
      setOpenCreate(false)
      setEditTarget(null)
      setCode('')
      setName('')
      setDescription('')
      setCap('')
      setDur('')
      setReloadTick(t => t + 1)
    } catch (err) {
      setFormError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu hoạt động trên tàu.')
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  async function handleActivateActivity(item: CatalogOffering) {
    if (saving) return
    setSaving(true)
    setActionError(null)
    try {
      await transitionOffering({ shipIncluded: true, offeringId: item.id, action: 'activate', revision: item.revision })
      setFeedback(`Đã kích hoạt ${item.name}.`)
      setReloadTick(t => t + 1)
    } catch (err) {
      setFeedback(null)
      setActionError(err instanceof CleanCoreApiError ? err.message : 'Không thể kích hoạt.')
    } finally {
      setSaving(false)
    }
  }

  async function handleConfirmRetire() {
    if (!retireTarget || savingRef.current) return
    savingRef.current = true
    setRetireBusy(true)
    setRetireError(null)
    setRetireBlockers([])
    setActionError(null)
    try {
      await transitionOffering({
        shipIncluded: true,
        offeringId: retireTarget.id,
        action: 'retire',
        revision: retireTarget.revision,
      })
      setFeedback(`Đã ngừng áp dụng ${retireTarget.name}.`)
      setRetireTarget(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setFeedback(null)
      setRetireError(err instanceof CleanCoreApiError ? err.message : 'Không thể ngừng áp dụng.')
      if (err instanceof CleanCoreApiError && err.blockers?.length) {
        setRetireBlockers(err.blockers)
      }
    } finally {
      savingRef.current = false
      setRetireBusy(false)
    }
  }

  const items = activitiesPage?.items ?? []
  const activityFormDirty = editTarget
    ? name.trim() !== editTarget.name
      || description.trim() !== (editTarget.description ?? '')
      || cap.trim() !== (editTarget.capacity !== null ? String(editTarget.capacity) : '')
      || dur.trim() !== (editTarget.durationMinutes !== null ? String(editTarget.durationMinutes) : '')
    : Boolean(code.trim() || name.trim() || description.trim() || cap.trim() || dur.trim())

  return (
    <div className={styles.stack}>
      <PageHeader
        title="Hoạt động có sẵn trên tàu"
        description="Quản lý các hoạt động miễn phí đi kèm trên tàu (không tính giá thương mại riêng) để bố trí vào khu vực hoạt động."
        actions={
          <Button type="button" tone="primary" autoWidth onClick={() => { setEditTarget(null); setCode(''); setName(''); setDescription(''); setCap(''); setDur(''); setFieldErrors({}); setFormError(null); setOpenCreate(true) }}>
            Tạo hoạt động
          </Button>
        }
      />

      {feedback && <Notice tone="success" title="Đã cập nhật">{feedback}</Notice>}
      {actionError && <Notice tone="error" title="Chưa thể thực hiện thao tác">{actionError}</Notice>}

      <Panel title={`Danh sách hoạt động có sẵn trên tàu${activitiesPage ? ` (${activitiesPage.total})` : ''}`}>
        <ListFilters
          label="Tìm hoạt động trên tàu"
          onSubmit={handleSearchSubmit}
          actions={
            <div className={styles.actionRow}>
              <Button type="submit" tone="secondary" autoWidth>
                Tìm kiếm
              </Button>
              {(draftQuery || appliedQuery || statusFilter !== 'ALL' || page > 0 || pageSize !== 20) && (
                <Button type="button" tone="text" autoWidth onClick={handleResetFilters}>
                  Đặt lại
                </Button>
              )}
            </div>
          }
        >
          <Field htmlFor="ship-act-search" label="Tên hoạt động">
            <input
              id="ship-act-search"
              type="search"
              maxLength={100}
              placeholder="Nhập tên hoạt động…"
              value={draftQuery}
              onChange={e => setDraftQuery(e.target.value)}
            />
          </Field>
          <Field htmlFor="ship-act-status" label="Trạng thái">
            <select
              id="ship-act-status"
              value={statusFilter}
              onChange={e => {
                setStatusFilter(e.target.value as 'ALL' | 'DRAFT' | 'ACTIVE' | 'RETIRED')
                if (page > 0) updateListUrl(appliedQuery, 0, pageSize)
              }}
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="ACTIVE">Đang áp dụng</option>
              <option value="DRAFT">Bản nháp</option>
              <option value="RETIRED">Ngừng áp dụng</option>
            </select>
          </Field>
        </ListFilters>

        {(appliedQuery || statusFilter !== 'ALL') && !error && (
          <div className={styles.filterSummaryBar}>
            <div className={styles.filterChips}>
              {appliedQuery && <span className={styles.filterChip}>Từ khóa: “{appliedQuery}”</span>}
              {statusFilter !== 'ALL' && (
                <span className={styles.filterChip}>
                  Trạng thái: {formatCatalogStatusLabel(statusFilter)}
                </span>
              )}
            </div>
            {activitiesPage && <span>{activitiesPage.total} kết quả phù hợp</span>}
          </div>
        )}

        {error ? (
          <Notice tone="error" title="Không thể tải danh sách hoạt động">
            <div>{error}</div>
            <div className={styles.inlineActions}>
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                Thử lại
              </Button>
            </div>
          </Notice>
        ) : loading && !activitiesPage ? (
          <Loading label="Đang tải danh sách hoạt động…" />
        ) : items.length === 0 ? (
          appliedQuery || statusFilter !== 'ALL' ? (
            <Empty title="Không tìm thấy hoạt động phù hợp.">
              <div className={styles.inlineActions}>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={handleResetFilters}>
                  Đặt lại bộ lọc
                </Button>
              </div>
            </Empty>
          ) : (
            <Empty title="Chưa có hoạt động có sẵn trên tàu nào." />
          )
        ) : (
          <>
            <div className={styles.desktopTable}>
              <DataTable
                label="Hoạt động có sẵn trên tàu"
                headers={['Hoạt động', 'Sức chứa', 'Thời lượng', 'Trạng thái', '']}
                numericColumns={[1]}
                compact
                stickyLastColumn
              >
                {items.map(item => {
                  const menuItems: OverflowMenuItem[] = []
                  if (item.status === 'DRAFT') {
                    menuItems.push({
                      id: 'edit',
                      label: 'Chỉnh sửa',
                      onSelect: () => openEditModal(item),
                    })
                    menuItems.push({
                      id: 'activate',
                      label: 'Kích hoạt',
                      disabled: saving,
                      onSelect: () => {
                        void handleActivateActivity(item)
                      },
                    })
                  }
                  if (item.status === 'ACTIVE') {
                    menuItems.push({
                      id: 'retire',
                      label: 'Ngừng áp dụng',
                      danger: true,
                      disabled: retireBusy,
                      onSelect: () => {
                        setActionError(null)
                        setRetireTarget(item)
                      },
                    })
                  }
                  return (
                  <tr key={item.id}>
                    <td><EntityIdentity name={item.name} code={item.code} /></td>
                    <td className={styles.numericCell}>{item.capacity ?? '—'}</td>
                    <td className={styles.nowrap}>{item.durationMinutes ? `${item.durationMinutes} phút` : '—'}</td>
                    <td className={styles.nowrap}>
                      <Badge label={formatCatalogStatusLabel(item.status)} tone={item.status === 'ACTIVE' ? 'success' : 'neutral'} />
                    </td>
                    <td className={styles.nowrap}>
                      <div className={styles.actionRow}>
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          onClick={e => void openDetail(item.id, e.currentTarget)}
                        >
                          Chi tiết
                        </Button>
                        {menuItems.length > 0 && (
                          <ActionOverflowMenu items={menuItems} label={`Thao tác cho ${item.name}`} />
                        )}
                      </div>
                    </td>
                  </tr>
                  )
                })}
              </DataTable>
            </div>

            <div className={styles.mobileList} aria-label="Hoạt động có sẵn trên tàu">
              {items.map(item => (
                <article key={item.id} className={styles.mobileCard}>
                  <div className={styles.mobileCardTop}>
                    <EntityIdentity name={item.name} code={item.code} />
                    <Badge label={formatCatalogStatusLabel(item.status)} tone={item.status === 'ACTIVE' ? 'success' : 'neutral'} />
                  </div>
                  <div className={styles.mobileCardMeta}>
                    <span>Sức chứa: {item.capacity ?? '—'}</span>
                    <span>Thời lượng: {item.durationMinutes ? `${item.durationMinutes} phút` : '—'}</span>
                  </div>
                  <div className={styles.mobileCardActions}>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={e => void openDetail(item.id, e.currentTarget)}>
                      Chi tiết
                    </Button>
                    {item.status === 'DRAFT' && (
                      <>
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => openEditModal(item)}>
                          Chỉnh sửa
                        </Button>
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          busy={saving}
                          disabled={saving || retireBusy}
                          onClick={() => void handleActivateActivity(item)}
                        >
                          Kích hoạt
                        </Button>
                      </>
                    )}
                    {item.status === 'ACTIVE' && (
                      <Button
                        type="button"
                        tone="danger"
                        size="compact"
                        autoWidth
                        disabled={retireBusy}
                        onClick={() => {
                          setActionError(null)
                          setRetireTarget(item)
                        }}
                      >
                        Ngừng áp dụng
                      </Button>
                    )}
                  </div>
                </article>
              ))}
            </div>
            {activitiesPage && (
              <HrPagination
                page={page + 1}
                pageSize={pageSize}
                totalItems={activitiesPage.total}
                pageSizeOptions={PAGE_SIZE_OPTIONS}
                itemLabel="hoạt động"
                ariaLabel="Phân trang hoạt động có sẵn trên tàu"
                onPageChange={next1Based => updateListUrl(appliedQuery, Math.max(0, next1Based - 1), pageSize)}
                onPageSizeChange={nextSize => updateListUrl(appliedQuery, 0, nextSize)}
              />
            )}
          </>
        )}
      </Panel>

      {openCreate && (
        <Modal
          title={editTarget ? `Chỉnh sửa hoạt động — ${editTarget.code}` : 'Tạo hoạt động có sẵn trên tàu'}
          onClose={() => { if (!saving) { setOpenCreate(false); setEditTarget(null) } }}
          busy={saving}
          dirty={activityFormDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={saving} onClick={() => { setOpenCreate(false); setEditTarget(null) }}>Hủy</Button>
              <Button type="submit" form="cc-ship-act-form" tone="primary" autoWidth busy={saving} disabled={Boolean(editTarget && !activityFormDirty)}>
                {editTarget ? 'Lưu thay đổi' : 'Lưu hoạt động'}
              </Button>
            </div>
          }
        >
          <form id="cc-ship-act-form" className={styles.formStack} onSubmit={handleCreate} noValidate>
            {formError && <Notice tone="error" title="Không thể lưu">{formError}</Notice>}
            {!editTarget && (
              <Field htmlFor="sa-code" label="Mã hoạt động (tùy chọn)" hint="Có thể bỏ trống để hệ thống tự sinh mã (hoặc nhập A–Z, 0–9, _, ., - tối đa 60 ký tự)." error={fieldErrors.code}>
                <input
                  id="sa-code"
                  type="text"
                  maxLength={60}
                  placeholder="Để trống để hệ thống tự sinh mã"
                  value={code}
                  onChange={e => {
                    setCode(e.target.value.toUpperCase())
                    if (fieldErrors.code) setFieldErrors(prev => ({ ...prev, code: undefined }))
                  }}
                  disabled={saving}
                />
              </Field>
            )}
            <Field htmlFor="sa-name" label="Tên hoạt động *" error={fieldErrors.name}>
              <input
                id="sa-name"
                type="text"
                maxLength={200}
                value={name}
                onChange={e => {
                  setName(e.target.value)
                  if (fieldErrors.name) setFieldErrors(prev => ({ ...prev, name: undefined }))
                }}
                disabled={saving}
              />
            </Field>
            <Field htmlFor="sa-desc" label="Mô tả chi tiết (tùy chọn)" error={fieldErrors.description}>
              <textarea
                id="sa-desc"
                rows={3}
                maxLength={10000}
                value={description}
                onChange={e => {
                  setDescription(e.target.value)
                  if (fieldErrors.description) setFieldErrors(prev => ({ ...prev, description: undefined }))
                }}
                disabled={saving}
                placeholder="Mô tả nội dung hoạt động, lưu ý tham gia…"
              />
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="sa-cap" label="Sức chứa (khách)" hint="1 – 10.000 khách (tùy chọn)" error={fieldErrors.cap}>
                <input
                  id="sa-cap"
                  type="number"
                  min={1}
                  max={10000}
                  value={cap}
                  onChange={e => {
                    setCap(e.target.value)
                    if (fieldErrors.cap) setFieldErrors(prev => ({ ...prev, cap: undefined }))
                  }}
                  disabled={saving}
                  placeholder="Ví dụ: 30"
                />
              </Field>
              <Field htmlFor="sa-dur" label="Thời lượng (phút)" hint="1 – 1.440 phút (tùy chọn)" error={fieldErrors.dur}>
                <input
                  id="sa-dur"
                  type="number"
                  min={1}
                  max={1440}
                  value={dur}
                  onChange={e => {
                    setDur(e.target.value)
                    if (fieldErrors.dur) setFieldErrors(prev => ({ ...prev, dur: undefined }))
                  }}
                  disabled={saving}
                  placeholder="Ví dụ: 60"
                />
              </Field>
            </div>
          </form>
        </Modal>
      )}

      {detailError && <Notice tone="error" title="Không thể xem chi tiết">{detailError}</Notice>}

      {retireTarget && (
        <Modal
          title={`Ngừng áp dụng: ${retireTarget.name}`}
          description="Thao tác ngừng áp dụng không thể khôi phục thành đang hoạt động."
          onClose={() => { if (!retireBusy) { setRetireTarget(null); setRetireError(null); setRetireBlockers([]) } }}
          busy={retireBusy}
          protectChanges={false}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={retireBusy} onClick={() => { setRetireTarget(null); setRetireError(null); setRetireBlockers([]) }}>
                Hủy
              </Button>
              <Button type="button" tone="danger" autoWidth busy={retireBusy} onClick={() => void handleConfirmRetire()}>
                Xác nhận ngừng áp dụng
              </Button>
            </div>
          }
        >
          <div className={styles.stack}>
            {retireError && (
              <Notice tone="error" title="Không thể ngừng áp dụng">
                <div>{retireError}</div>
                {retireBlockers.length > 0 && (
                  <ul className={styles.blockerList}>
                    {retireBlockers.map(b => (
                      <li key={`${b.entityType}-${b.entityId}`}>
                        Chuyến <strong>{b.entityCode}</strong> ({formatCatalogBlockerStatusVi(b.entityStatus)})
                      </li>
                    ))}
                  </ul>
                )}
              </Notice>
            )}
            <Notice tone="warning" title="Lưu ý trước khi ngừng áp dụng">
              Hoạt động <strong>{retireTarget.name}</strong> ({retireTarget.code}) sẽ không còn xuất hiện khi bố trí mới cho các tàu hoặc chuyến sắp tạo.
            </Notice>
          </div>
        </Modal>
      )}

      {detailItem && (
        <Modal
          title={`Chi tiết hoạt động trên tàu — ${detailItem.name}`}
          onClose={closeDetail}
          protectChanges={false}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth onClick={closeDetail}>Đóng</Button>
            </div>
          }
        >
          <div className={styles.stack}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12 }}>
              <strong>{detailItem.code}</strong>
              <Badge label={formatCatalogStatusLabel(detailItem.status)} tone={detailItem.status === 'ACTIVE' ? 'success' : 'neutral'} />
            </div>
            <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: 12, textAlign: 'left', margin: 0 }}>
              <dt>Sức chứa</dt><dd style={{ margin: 0 }}>{detailItem.capacity !== null ? detailItem.capacity + ' khách' : 'Chưa giới hạn'}</dd>
              <dt>Thời lượng</dt><dd style={{ margin: 0 }}>{detailItem.durationMinutes !== null ? detailItem.durationMinutes + ' phút' : '—'}</dd>
              <dt>Đặt trước</dt><dd style={{ margin: 0 }}>{detailItem.requiresReservation ? 'Bắt buộc' : 'Không bắt buộc'}</dd>
              <dt>Mô tả</dt><dd style={{ margin: 0 }}>{detailItem.description ?? 'Chưa cập nhật'}</dd>
            </dl>
            <p className={styles.metaText}>
              Phạm vi: Hoạt động chung miễn phí đi kèm trên tàu — không tính giá thương mại riêng, không cộng vào giá gói nghỉ dưỡng và không yêu cầu hợp đồng/đơn giá nhà cung cấp.
            </p>
          </div>
        </Modal>
      )}
    </div>
  )
}
