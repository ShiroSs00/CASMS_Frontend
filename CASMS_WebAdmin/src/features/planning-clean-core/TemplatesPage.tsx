import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import {
  Badge,
  Button,
  DataTable,
  Empty,
  EntityIdentity,
  Field,
  ListFooter,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { isCleanCoreUuid } from '@/shared/lib/clean-core-date-input'
import {
  evaluateTemplateStopTimingsInline,
  findMatchingConfirmedRouteLegs,
  matchesVietnameseSearch,
  normalizeFlexibleClockHm,
  parseFlexibleClockToOffset,
  resolveDefaultTemplateVersionStops,
  sanitizeInternalReturnPath,
  validateTemplateVersionDraft,
} from './planning-integrity'
import {
  dayHourMinToOffsetMinutes,
  formatDurationHmVi,
  offsetMinutesToDayHourMin,
  suggestBusinessCode,
} from '@/shared/lib/smart-data-entry'
import {
  createCruiseTemplate,
  createTemplateVersion,
  formatLocalDateVi,
  formatPlanningSourceVi,
  formatRelativeOffsetVi,
  listCruiseTemplates,
  listRegulations,
  listRouteLegs,
  listTemplateVersions,
  formatVndAmount,
  patchCruiseTemplate,
  retireCruiseTemplate,
  retireCruiseTemplateVersion,
  ROUTE_LEG_STATUS_LABELS,
  type CruiseRegulationView,
  type CruiseTemplateSummary,
  type RouteLegView,
  type TemplateVersionView,
} from './planning-api'
import type { PlanningPortOption } from './RouteLegsPage'
import styles from './PlanningWorkspace.module.css'

type DraftStopRow = {
  clientKey: string
  portId: string
  arrivalDay: number
  arrivalTime: string
  departureDay: number
  departureTime: string
  disembarkPrepMinutes: string
  allAboardBufferMinutes: string
  shipPortFeeVnd: string
}

let draftStopKeySeq = 0
function nextDraftStopKey(): string {
  draftStopKeySeq += 1
  return `tpl-stop-${draftStopKeySeq}`
}

function makeDraftStopFromOffsets(params: {
  portId: string
  arrivalOffsetMinutes: number
  departureOffsetMinutes: number
  disembarkPrepMinutes?: number | null
  allAboardBufferMinutes?: number | null
  shipPortFeeVnd?: number | null
}): DraftStopRow {
  const arr = offsetMinutesToDayHourMin(params.arrivalOffsetMinutes)
  const dep = offsetMinutesToDayHourMin(params.departureOffsetMinutes)
  const stayMin = Math.max(0, params.departureOffsetMinutes - params.arrivalOffsetMinutes)
  const pad = (n: number) => String(n).padStart(2, '0')
  return {
    clientKey: nextDraftStopKey(),
    portId: params.portId,
    arrivalDay: arr.day,
    arrivalTime: `${pad(arr.hours)}:${pad(arr.minutes)}`,
    departureDay: dep.day,
    departureTime: `${pad(dep.hours)}:${pad(dep.minutes)}`,
    disembarkPrepMinutes:
      stayMin > 0
        ? (params.disembarkPrepMinutes != null ? String(params.disembarkPrepMinutes) : stayMin >= 45 ? '15' : '')
        : '',
    allAboardBufferMinutes:
      stayMin > 0
        ? (params.allAboardBufferMinutes != null ? String(params.allAboardBufferMinutes) : stayMin >= 45 ? '30' : '')
        : '',
    shipPortFeeVnd: params.shipPortFeeVnd != null ? String(params.shipPortFeeVnd) : '2000000',
  }
}

function sanitizeStopRowTiming(row: DraftStopRow): DraftStopRow {
  const arrMin = parseFlexibleClockToOffset(row.arrivalDay, row.arrivalTime)
  const depMin = parseFlexibleClockToOffset(row.departureDay, row.departureTime)
  if (arrMin !== null && depMin !== null && depMin <= arrMin && (row.disembarkPrepMinutes !== '' || row.allAboardBufferMinutes !== '')) {
    return { ...row, disembarkPrepMinutes: '', allAboardBufferMinutes: '' }
  }
  return row
}

export function TemplatesPage({
  actorMode,
  loadPorts,
}: {
  actorMode?: 'ops' | 'cm'
  loadPorts: (signal?: AbortSignal) => Promise<readonly PlanningPortOption[]>
}) {
  const navigate = useNavigate()
  const location = useLocation()
  const basePath = actorMode === 'ops' || (!actorMode && location.pathname.startsWith('/ops/templates'))
    ? '/ops/templates'
    : '/cm/templates'
  // BE PR #163 (BE-01): Only CRUISE_MANAGER may create/edit/retire cruise templates & versions;
  // OPERATIONS_MANAGER has read-only access + materialize-preview.
  const canManageTemplates = basePath === '/cm/templates'
  const canLaunchCruiseFromTemplate = basePath === '/cm/templates'
  const { templateId: rawRouteTemplateId } = useParams<{ templateId?: string }>()
  const invalidRouteTemplateId = Boolean(rawRouteTemplateId && !isCleanCoreUuid(rawRouteTemplateId))
  const routeTemplateId = invalidRouteTemplateId ? undefined : rawRouteTemplateId
  const [searchParams, setSearchParams] = useSearchParams()
  const [reloadTick, setReloadTick] = useState(0)
  const [templates, setTemplates] = useState<readonly CruiseTemplateSummary[]>([])
  const [versionsState, setVersionsState] = useState<{ templateId: string; items: readonly TemplateVersionView[]; error: string | null }>({
    templateId: '',
    items: [],
    error: null,
  })
  const [settledVersionsKey, setSettledVersionsKey] = useState('')
  const [ports, setPorts] = useState<readonly PlanningPortOption[]>([])
  const [routeLegs, setRouteLegs] = useState<readonly RouteLegView[]>([])
  const [regulations, setRegulations] = useState<readonly CruiseRegulationView[]>([])
  const [settledTick, setSettledTick] = useState(-1)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [modal, setModal] = useState<'create-template' | 'edit-template' | 'create-version' | null>(null)
  const rawStatusParam = searchParams.get('status') || 'ALL'
  const statusFilter: 'ALL' | 'ACTIVE' | 'RETIRED' =
    rawStatusParam === 'ACTIVE' || rawStatusParam === 'RETIRED' ? rawStatusParam : 'ALL'
  const searchQuery = searchParams.get('q') ?? ''
  const parsedPage = Number.parseInt(searchParams.get('page') ?? '0', 10)
  const pageIndex = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 0
  const templatesReturnTo = sanitizeInternalReturnPath(
    (location.state as { returnTo?: string } | null)?.returnTo,
    basePath,
  )
  const [showRawOffsets, setShowRawOffsets] = useState(false)
  const [saving, setSaving] = useState(false)
  const saveLockRef = useRef(false)
  const [formError, setFormError] = useState<string | null>(null)
  // FE-PLAN-04: Confirmation modals for irreversible retire transitions
  const [retireTemplateConfirmOpen, setRetireTemplateConfirmOpen] = useState(false)
  const [retireVersionTarget, setRetireVersionTarget] = useState<TemplateVersionView | null>(null)
  const [retireError, setRetireError] = useState<string | null>(null)

  function updateTemplateFilters(values: Record<string, string>) {
    const next = new URLSearchParams(searchParams)
    next.delete('page')
    for (const [key, value] of Object.entries(values)) {
      if (!value || value === 'ALL') next.delete(key)
      else next.set(key, value)
    }
    setSearchParams(next, { replace: true })
  }

  function setTemplatePage(index: number) {
    const next = new URLSearchParams(searchParams)
    const safe = Math.max(0, index)
    if (safe === 0) next.delete('page')
    else next.set('page', String(safe))
    setSearchParams(next, { replace: true })
  }

  // Template create/edit form
  const [tplCode, setTplCode] = useState('')
  const [tplName, setTplName] = useState('')
  const [tplDays, setTplDays] = useState('3')
  const [tplFieldErrors, setTplFieldErrors] = useState<{ code?: string; name?: string; days?: string }>({})

  // Template version create form
  const [verDays, setVerDays] = useState('3')
  const [verNights, setVerNights] = useState('2')
  const [verSourceRef, setVerSourceRef] = useState('')
  const [selectedRegulationIds, setSelectedRegulationIds] = useState<string[]>([])
  const [stopRows, setStopRows] = useState<DraftStopRow[]>([])
  const [legRouteIds, setLegRouteIds] = useState<string[]>([])
  const [versionDraftTouched, setVersionDraftTouched] = useState(false)
  const [confirmCloneVersion, setConfirmCloneVersion] = useState(false)

  const loading = settledTick !== reloadTick
  const portById = new Map(ports.map(p => [p.id, p]))
  const activePorts = ports.filter(p => p.status !== 'RETIRED' && p.pointKind !== 'WAYPOINT')
  const selectedTemplate = routeTemplateId ? templates.find(t => t.id === routeTemplateId) ?? null : null

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      listCruiseTemplates({ status: statusFilter, signal: controller.signal }),
      loadPorts(controller.signal).catch(() => [] as readonly PlanningPortOption[]),
      listRouteLegs({ signal: controller.signal }).catch(() => [] as readonly RouteLegView[]),
      listRegulations({ signal: controller.signal }).catch(() => [] as readonly CruiseRegulationView[]),
    ])
      .then(([tpls, portList, legs, regList]) => {
        if (!controller.signal.aborted) {
          setTemplates(tpls)
          setPorts(portList)
          setRouteLegs(legs)
          setRegulations(regList)
          setError(null)
          setSettledTick(reloadTick)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải thư viện khung chuyến.')
        setSettledTick(reloadTick)
      })
    return () => controller.abort()
  }, [reloadTick, statusFilter, loadPorts])

  const filteredTemplates = templates.filter(
    t => !searchQuery.trim() || matchesVietnameseSearch(t.code, searchQuery) || matchesVietnameseSearch(t.name, searchQuery),
  )

  const versions = routeTemplateId && versionsState.templateId === routeTemplateId ? versionsState.items : []
  const versionsError = routeTemplateId && versionsState.templateId === routeTemplateId ? versionsState.error : null
  const versionsLoading = Boolean(routeTemplateId) && settledVersionsKey !== `${routeTemplateId}|${reloadTick}`

  useEffect(() => {
    if (!routeTemplateId) return
    const controller = new AbortController()
    const reqKey = `${routeTemplateId}|${reloadTick}`
    listTemplateVersions({ templateId: routeTemplateId, signal: controller.signal })
      .then(v => {
        if (!controller.signal.aborted) {
          setVersionsState({ templateId: routeTemplateId, items: v, error: null })
          setSettledVersionsKey(reqKey)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setVersionsState({
          templateId: routeTemplateId,
          items: [],
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách phiên bản khung chuyến.',
        })
        setSettledVersionsKey(reqKey)
      })
    return () => controller.abort()
  }, [routeTemplateId, reloadTick])

  async function handleCreateTemplate(e: FormEvent) {
    e.preventDefault()
    if (!canManageTemplates || saveLockRef.current || saving) return
    const days = Number(tplDays.trim())
    const nextErrors: { code?: string; name?: string; days?: string } = {}
    if (!tplCode.trim()) nextErrors.code = 'Vui lòng nhập mã khung chuyến.'
    if (!tplName.trim()) nextErrors.name = 'Vui lòng nhập tên khung chuyến.'
    if (!/^\d+$/.test(tplDays.trim()) || !Number.isInteger(days) || days < 1 || days > 30) {
      nextErrors.days = 'Số ngày dự kiến phải là số nguyên từ 1 đến 30.'
    }
    if (nextErrors.code || nextErrors.name || nextErrors.days) {
      setTplFieldErrors(nextErrors)
      setFormError('Vui lòng kiểm tra lại các trường đánh dấu lỗi trước khi lưu.')
      return
    }
    saveLockRef.current = true
    setSaving(true)
    setTplFieldErrors({})
    setFormError(null)
    try {
      const created = await createCruiseTemplate({ code: tplCode, name: tplName, durationDays: days })
      setFeedback(`Đã tạo khung chuyến ${created.name} (${created.code}). Tiếp theo hãy tạo phiên bản lịch trình chuẩn.`)
      setModal(null)
      setReloadTick(t => t + 1)
      navigate(`${basePath}/${created.id}`)
    } catch (err) {
      if (err instanceof CleanCoreApiError && (err.code === 'TEMPLATE_CODE_EXISTS' || err.field === 'code')) {
        setTplFieldErrors({ code: err.message })
        setFormError(err.message)
        window.requestAnimationFrame(() => document.getElementById('tpl-code')?.focus())
      } else {
        setFormError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo khung chuyến.')
      }
    } finally {
      saveLockRef.current = false
      setSaving(false)
    }
  }

  function openCreateVersionModal(cloneFrom?: TemplateVersionView) {
    if (!selectedTemplate) return
    if (cloneFrom && cloneFrom.stops.length >= 2) {
      setVerDays(String(cloneFrom.durationDays))
      setVerNights(String(cloneFrom.durationNights))
      setVerSourceRef(cloneFrom.sourceReference ?? '')
      const clonedStops = cloneFrom.stops.map(s =>
        makeDraftStopFromOffsets({
          portId: s.portId,
          arrivalOffsetMinutes: s.arrivalOffsetMinutes,
          departureOffsetMinutes: s.departureOffsetMinutes,
          disembarkPrepMinutes: s.disembarkPrepMinutes,
          allAboardBufferMinutes: s.allAboardBufferMinutes,
          shipPortFeeVnd: s.shipPortFeeVnd,
        }),
      )
      setStopRows(clonedStops)
      setLegRouteIds(
        clonedStops.slice(0, -1).map((fromRow, idx) => {
          const toRow = clonedStops[idx + 1]
          const clonedLegId = cloneFrom.legs[idx]?.routeLegVersionId ?? ''
          const matching = findMatchingConfirmedRouteLegs(routeLegs, fromRow.portId, toRow.portId)
          if (clonedLegId && matching.some(rl => rl.id === clonedLegId)) return clonedLegId
          return matching[0]?.id ?? ''
        }),
      )
      const cloneRegIds = cloneFrom.standardRegulationIds ?? []
      setSelectedRegulationIds(
        cloneRegIds.length > 0
          ? [...cloneRegIds]
          : regulations.filter(r => r.scopeKind === 'COMMON').map(r => r.regulationId),
      )
    } else {
      const days = Math.max(1, Math.min(30, selectedTemplate.durationDays))
      setVerDays(String(days))
      setVerNights(String(Math.max(0, days - 1)))
      setVerSourceRef('')
      const defaultStopSpecs = resolveDefaultTemplateVersionStops(activePorts, days)
      const draftStops = defaultStopSpecs.map(s => makeDraftStopFromOffsets(s))
      setStopRows(draftStops)
      // FE-PLAN-04: Pre-select ONLY confirmed route legs matching each adjacent port pair (never arbitrary routeLegs[0]/[1])
      setLegRouteIds(
        draftStops.slice(0, -1).map((fromRow, idx) => {
          const toRow = draftStops[idx + 1]
          return findMatchingConfirmedRouteLegs(routeLegs, fromRow.portId, toRow.portId)[0]?.id ?? ''
        }),
      )
      setSelectedRegulationIds(regulations.filter(r => r.scopeKind === 'COMMON').map(r => r.regulationId))
    }
    setVersionDraftTouched(false)
    setConfirmCloneVersion(false)
    setFormError(null)
    setModal('create-version')
  }

  async function handleCreateVersion(e: FormEvent) {
    e.preventDefault()
    if (saveLockRef.current || saving || !selectedTemplate) return
    const normalizedStopRows = stopRows.map(row => ({
      ...row,
      arrivalTime: normalizeFlexibleClockHm(row.arrivalTime) ?? row.arrivalTime,
      departureTime: normalizeFlexibleClockHm(row.departureTime) ?? row.departureTime,
    }))
    setStopRows(normalizedStopRows)
    const validation = validateTemplateVersionDraft({
      durationDaysRaw: verDays,
      durationNightsRaw: verNights,
      stops: normalizedStopRows.map(row => {
        const arrOffset = parseFlexibleClockToOffset(row.arrivalDay, row.arrivalTime)
        const depOffset = parseFlexibleClockToOffset(row.departureDay, row.departureTime)
        const hasStay = arrOffset !== null && depOffset !== null && depOffset > arrOffset
        return {
          portId: row.portId,
          arrivalOffsetMinutes: arrOffset,
          departureOffsetMinutes: depOffset,
          disembarkPrepRaw: hasStay ? row.disembarkPrepMinutes : '',
          allAboardBufferRaw: hasStay ? row.allAboardBufferMinutes : '',
          shipPortFeeRaw: row.shipPortFeeVnd,
        }
      }),
      legRouteIds,
      routeLegs,
    })
    if (!validation.valid) {
      setFormError(validation.error)
      return
    }
    saveLockRef.current = true
    setSaving(true)
    setFormError(null)
    try {
      const legs = validation.stops.slice(0, -1).map((_, idx) => ({
        seq: idx + 1,
        fromStopSeq: idx + 1,
        toStopSeq: idx + 2,
        routeLegVersionId: legRouteIds[idx] || null,
      }))
      const created = await createTemplateVersion({
        templateId: selectedTemplate.id,
        durationDays: validation.durationDays,
        durationNights: validation.durationNights,
        stops: [...validation.stops],
        legs,
        standardRegulationIds: selectedRegulationIds,
        sourceReference: verSourceRef || null,
      })
      setFeedback(`Đã phát hành phiên bản v${created.version} cho khung chuyến ${selectedTemplate.name}.`)
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setFormError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo phiên bản khung chuyến.')
    } finally {
      saveLockRef.current = false
      setSaving(false)
    }
  }

  async function confirmRetireTemplate() {
    if (!selectedTemplate || saveLockRef.current || saving) return
    saveLockRef.current = true
    setSaving(true)
    setRetireError(null)
    try {
      await retireCruiseTemplate({ templateId: selectedTemplate.id })
      setRetireTemplateConfirmOpen(false)
      setFeedback(`Đã ngừng sử dụng khung "${selectedTemplate.name}". Các chuyến đã lập trước đó vẫn giữ nguyên bản chụp lịch trình.`)
      setReloadTick(t => t + 1)
    } catch (err) {
      setRetireError(err instanceof CleanCoreApiError ? err.message : 'Không thể ngừng sử dụng khung chuyến.')
    } finally {
      saveLockRef.current = false
      setSaving(false)
    }
  }

  async function confirmRetireTemplateVersion() {
    if (!selectedTemplate || !retireVersionTarget || saveLockRef.current || saving) return
    saveLockRef.current = true
    setSaving(true)
    setRetireError(null)
    try {
      await retireCruiseTemplateVersion({ templateId: selectedTemplate.id, versionId: retireVersionTarget.id })
      const verNum = retireVersionTarget.version
      setRetireVersionTarget(null)
      setFeedback(`Đã ngừng áp dụng phiên bản v${verNum}. Các chuyến đã tạo từ phiên bản này không bị ảnh hưởng.`)
      setReloadTick(t => t + 1)
    } catch (err) {
      setRetireError(err instanceof CleanCoreApiError ? err.message : 'Không thể ngừng áp dụng phiên bản.')
    } finally {
      saveLockRef.current = false
      setSaving(false)
    }
  }

  if (invalidRouteTemplateId) {
    return (
      <div className={styles.stack}>
        <PageHeader
          title="Mã khung chuyến không hợp lệ"
          breadcrumbItems={[{ label: 'Thư viện khung chuyến', to: basePath }]}
        />
        <Panel>
          <Empty title="Đường dẫn khung chuyến không hợp lệ">
            <p style={{ margin: '0 0 12px' }}>Mã khung chuyến trên đường dẫn không đúng định dạng. Vui lòng chọn một khung chuyến từ thư viện.</p>
            <Button type="button" tone="secondary" autoWidth onClick={() => navigate(basePath)}>
              Quay lại thư viện khung chuyến
            </Button>
          </Empty>
        </Panel>
      </div>
    )
  }

  return (
    <div className={styles.stack}>
      {!routeTemplateId ? (
        <>
          <PageHeader
            title="Thư viện khung chuyến"
            description={
              canManageTemplates
                ? 'Mọi chuyến du thuyền mới đều được khởi tạo từ khung chuyến và một phiên bản đang áp dụng cụ thể. Chọn một khung để xem chi tiết điểm dừng, chặng và các phiên bản.'
                : 'Tra cứu danh mục khung chuyến và các phiên bản lịch trình chuẩn do Quản lý chuyến du thuyền ban hành (chế độ chỉ xem).'
            }
            actions={
              canManageTemplates ? (
                <Button
                  type="button"
                  tone="primary"
                  autoWidth
                  onClick={() => {
                    setTplCode('')
                    setTplName('')
                    setTplDays('3')
                    setTplFieldErrors({})
                    setFormError(null)
                    setModal('create-template')
                  }}
                >
                  Tạo khung chuyến
                </Button>
              ) : undefined
            }
          />

          {feedback && <Notice tone="success" title="Đã cập nhật">{feedback}</Notice>}
          {error && <Notice tone="error" title="Không thể tải dữ liệu">{error}</Notice>}

          <Panel title={`Khung chuyến hiện có (${filteredTemplates.length})`}>
            <div className={styles.formGrid} style={{ marginBottom: 12 }}>
              <Field htmlFor="tpl-search" label="Tìm theo mã hoặc tên khung">
                <input
                  id="tpl-search"
                  type="search"
                  value={searchQuery}
                  onChange={e => updateTemplateFilters({ q: e.target.value })}
                  placeholder="VD: TPL-HL hoặc Hạ Long…"
                />
              </Field>
              <Field htmlFor="tpl-status-filter" label="Trạng thái khung">
                <select
                  id="tpl-status-filter"
                  value={statusFilter}
                  onChange={e => updateTemplateFilters({ status: e.target.value })}
                >
                  <option value="ALL">Tất cả trạng thái</option>
                  <option value="ACTIVE">Đang áp dụng</option>
                  <option value="RETIRED">Đã ngừng áp dụng</option>
                </select>
              </Field>
              <div className={styles.actionRow} style={{ alignSelf: 'end' }}>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  disabled={!searchQuery.trim() && statusFilter === 'ALL'}
                  onClick={() => updateTemplateFilters({ q: '', status: 'ALL' })}
                >
                  Đặt lại
                </Button>
              </div>
            </div>
            {loading && templates.length === 0 ? (
              <Loading label="Đang tải thư viện khung chuyến…" />
            ) : error && templates.length === 0 ? null : filteredTemplates.length === 0 ? (
              <Empty title={templates.length > 0 ? 'Không có khung chuyến phù hợp bộ lọc' : 'Chưa có khung chuyến nào'}>
                <p style={{ margin: '8px 0 0' }}>
                  {templates.length > 0
                    ? 'Hãy xóa từ khóa hoặc chọn "Đặt lại" để xem toàn bộ thư viện khung chuyến.'
                    : 'Hãy tạo khung chuyến đầu tiên và phát hành phiên bản lịch trình chuẩn để lập chuyến du thuyền.'}
                </p>
              </Empty>
            ) : (() => {
              const tplPageCount = Math.max(1, Math.ceil(filteredTemplates.length / 20))
              const tplCurrentPage = Math.min(pageIndex, tplPageCount - 1)
              const tplStart = tplCurrentPage * 20
              const tplPageRows = filteredTemplates.slice(tplStart, tplStart + 20)
              return (
                <>
                  <div className={styles.desktopTableOnly}>
                    <DataTable label="Danh sách khung chuyến" headers={['Khung chuyến', 'Thời lượng', 'Trạng thái', '']} numericColumns={[1]} compact stickyLastColumn>
                      {tplPageRows.map(t => (
                        <tr key={t.id}>
                          <td>
                            <EntityIdentity name={t.name} code={t.code} />
                          </td>
                          <td className={styles.numericCell}>{t.durationDays} ngày {Math.max(0, t.durationDays - 1)} đêm</td>
                          <td className={styles.nowrap}>
                            <Badge label={t.status === 'ACTIVE' ? 'Đang áp dụng' : 'Ngừng áp dụng'} tone={t.status === 'ACTIVE' ? 'success' : 'neutral'} />
                          </td>
                          <td className={styles.nowrap}>
                            <div className={styles.actionRow}>
                              <Button
                                type="button"
                                tone="secondary"
                                size="compact"
                                autoWidth
                                onClick={() => navigate(`${basePath}/${t.id}`, { state: { returnTo: `${basePath}${location.search}` } })}
                              >
                                Mở chi tiết
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </DataTable>
                  </div>

                  <div className={styles.mobileCardList} aria-label="Danh sách khung chuyến (giao diện di động)">
                    {tplPageRows.map(t => (
                      <div key={t.id} className={styles.readinessCard}>
                        <div className={styles.cardHeaderRow}>
                          <EntityIdentity name={t.name} code={t.code} />
                          <Badge label={t.status === 'ACTIVE' ? 'Đang áp dụng' : 'Ngừng áp dụng'} tone={t.status === 'ACTIVE' ? 'success' : 'neutral'} />
                        </div>
                        <div className={styles.actionRow} style={{ marginTop: 8, justifyContent: 'space-between' }}>
                          <span className={styles.metaText}>
                            Thời lượng: <strong>{t.durationDays} ngày {Math.max(0, t.durationDays - 1)} đêm</strong>
                          </span>
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            onClick={() => navigate(`${basePath}/${t.id}`, { state: { returnTo: `${basePath}${location.search}` } })}
                          >
                            Mở chi tiết
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <ListFooter summary={<>Hiển thị {tplStart + 1}–{Math.min(tplStart + 20, filteredTemplates.length)} / {filteredTemplates.length} khung chuyến</>}>
                    <Button type="button" tone="secondary" size="compact" autoWidth disabled={tplCurrentPage === 0} onClick={() => setTemplatePage(tplCurrentPage - 1)}>Trang trước</Button>
                    <span>Trang {tplCurrentPage + 1} / {tplPageCount}</span>
                    <Button type="button" tone="secondary" size="compact" autoWidth disabled={tplCurrentPage + 1 >= tplPageCount} onClick={() => setTemplatePage(tplCurrentPage + 1)}>Trang sau</Button>
                  </ListFooter>
                </>
              )
            })()}
          </Panel>
        </>
      ) : (
        <>
          <PageHeader
            title={selectedTemplate ? `${selectedTemplate.name} (${selectedTemplate.code})` : 'Chi tiết khung chuyến'}
            description={
              canManageTemplates
                ? 'Xem chi tiết các phiên bản lịch trình chuẩn, mốc thời gian tương đối theo ngày/giờ, chặng kết nối và khởi tạo chuyến mới từ phiên bản cụ thể.'
                : 'Tra cứu chi tiết các phiên bản lịch trình chuẩn, mốc thời gian tương đối và chặng kết nối của khung chuyến (chế độ chỉ xem).'
            }
            breadcrumbItems={[{ label: 'Thư viện khung chuyến', to: templatesReturnTo }]}
            actions={
              <div className={styles.actionRow}>
                <Button type="button" tone="text" autoWidth onClick={() => navigate(templatesReturnTo)}>
                  Quay lại danh sách
                </Button>
                {canManageTemplates && selectedTemplate && (
                  <>
                    {selectedTemplate.status === 'ACTIVE' && (
                      <>
                        <Button
                          type="button"
                          tone="secondary"
                          autoWidth
                          onClick={() => {
                            setTplName(selectedTemplate.name)
                            setTplDays(String(selectedTemplate.durationDays))
                            setTplFieldErrors({})
                            setFormError(null)
                            setModal('edit-template')
                          }}
                        >
                          Sửa thông tin khung
                        </Button>
                        <Button
                          type="button"
                          tone="danger"
                          autoWidth
                          disabled={saving}
                          onClick={() => {
                            setRetireError(null)
                            setRetireTemplateConfirmOpen(true)
                          }}
                        >
                          Ngừng sử dụng khung
                        </Button>
                        <Button type="button" tone="primary" autoWidth onClick={() => openCreateVersionModal()}>
                          Tạo phiên bản mới
                        </Button>
                      </>
                    )}
                  </>
                )}
              </div>
            }
          />

          {feedback && <Notice tone="success" title="Đã cập nhật">{feedback}</Notice>}
          {error && <Notice tone="error" title="Không thể tải dữ liệu">{error}</Notice>}

          {loading && !selectedTemplate ? (
            <Panel><Loading label="Đang tải chi tiết khung chuyến…" /></Panel>
          ) : error && !selectedTemplate ? null : !selectedTemplate ? (
            <Panel><Empty title="Không tìm thấy khung chuyến yêu cầu" /></Panel>
          ) : (
            <Panel title={`Phiên bản lịch trình (${versions.length})`}>
              {versionsError ? (
                <Notice tone="error" title="Không thể tải danh sách phiên bản">
                  <div>{versionsError}</div>
                  <div style={{ marginTop: 8 }}>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                      Thử tải lại
                    </Button>
                  </div>
                </Notice>
              ) : versionsLoading && versions.length === 0 ? (
                <Loading label="Đang tải danh sách phiên bản…" />
              ) : versions.length === 0 ? (
                <Empty title="Khung chuyến chưa có phiên bản lịch trình chuẩn nào" />
              ) : (
                <div className={styles.stack}>
                  {versions.map(ver => (
                    <div key={ver.id} className={styles.readinessCard}>
                      <div className={styles.cardHeaderRow}>
                        <strong>
                          Phiên bản {ver.version} · {ver.durationDays} ngày {ver.durationNights} đêm
                        </strong>
                        <div className={styles.actionRow}>
                          <Badge
                            label={ver.status === 'ACTIVE' ? 'Đang áp dụng' : 'Ngừng áp dụng'}
                            tone={ver.status === 'ACTIVE' ? 'success' : 'neutral'}
                          />
                          {ver.status === 'ACTIVE' && selectedTemplate.status === 'ACTIVE' && (
                            <>
                              {canManageTemplates && (
                                <Button
                                  type="button"
                                  tone="danger"
                                  size="compact"
                                  autoWidth
                                  disabled={saving}
                                  onClick={() => {
                                    setRetireError(null)
                                    setRetireVersionTarget(ver)
                                  }}
                                >
                                  Ngừng phiên bản
                                </Button>
                              )}
                              {canLaunchCruiseFromTemplate && (
                                <Button
                                  type="button"
                                  tone="primary"
                                  size="compact"
                                  autoWidth
                                  onClick={() =>
                                    navigate(`/cm/cruises/new?templateId=${selectedTemplate.id}&versionId=${ver.id}`, {
                                      state: { returnTo: `${basePath}/${selectedTemplate.id}` },
                                    })
                                  }
                                >
                                  Lập chuyến từ phiên bản này
                                </Button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                      <div className={styles.metaText} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                        <span>
                          {ver.stops.length} điểm dừng · {ver.legs.length} chặng kết nối
                          {ver.sourceReference
                            ? ` · Nguồn xác nhận: ${/f1\s*demo|do not use to dispatch|synthetic|simulation/i.test(ver.sourceReference) ? formatPlanningSourceVi(ver.sourceReference).label : ver.sourceReference}`
                            : ''}
                        </span>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                          <input type="checkbox" checked={showRawOffsets} onChange={e => setShowRawOffsets(e.target.checked)} />
                          Hiện mốc phút quy đổi chi tiết
                        </label>
                      </div>
                      {ver.stops.length > 0 && (
                        <DataTable
                          label={`Điểm dừng phiên bản ${ver.version}`}
                          headers={['Thứ tự', 'Cảng dừng', 'Mốc đến dự kiến', 'Mốc rời dự kiến', 'Đệm xuống / lên tàu', 'Phí cảng dự kiến']}
                          numericColumns={[0, 5]}
                          compact
                        >
                          {ver.stops.map(s => {
                            const port = portById.get(s.portId)
                            const fmtDay = (min: number) => {
                              const full = formatRelativeOffsetVi(min)
                              return showRawOffsets ? full : full.replace(/\s*\([^)]*\)$/, '')
                            }
                            const bufferParts = [
                              s.disembarkPrepMinutes != null ? `Xuống: ${s.disembarkPrepMinutes}p` : null,
                              s.allAboardBufferMinutes != null ? `Lên tàu: ${s.allAboardBufferMinutes}p` : null,
                            ].filter(Boolean)
                            return (
                              <tr key={s.seq}>
                                <td className={styles.numericCell}>#{s.seq}</td>
                                <td>
                                  <EntityIdentity name={port?.name ?? 'Cảng dừng'} code={port?.code ?? '—'} />
                                </td>
                                <td className={styles.nowrap}>{fmtDay(s.arrivalOffsetMinutes)}</td>
                                <td className={styles.nowrap}>{fmtDay(s.departureOffsetMinutes)}</td>
                                <td className={styles.nowrap}>
                                  <span className={styles.metaText}>
                                    {bufferParts.length > 0 ? bufferParts.join(' · ') : '—'}
                                  </span>
                                </td>
                                <td className={styles.numericCell}>{formatVndAmount(s.shipPortFeeVnd ?? 0)}</td>
                              </tr>
                            )
                          })}
                        </DataTable>
                      )}
                      {ver.legs.length > 0 && (
                        <div className={styles.metaText} style={{ marginTop: 8 }}>
                          {ver.legs.map(legSpec => {
                            const refLeg = legSpec.routeLegVersionId
                              ? routeLegs.find(r => r.id === legSpec.routeLegVersionId)
                              : null
                            if (!legSpec.routeLegVersionId) {
                              return <div key={legSpec.seq}>Chặng #{legSpec.seq}: Chưa gắn phiên bản chặng</div>
                            }
                            if (!refLeg) {
                              return <div key={legSpec.seq}>Chặng #{legSpec.seq}: Tham chiếu phiên bản chặng lịch sử (không còn trong danh sách hiện hành)</div>
                            }
                            const oName = portById.get(refLeg.originPortId)?.name ?? refLeg.originPortCode
                            const dName = portById.get(refLeg.destinationPortId)?.name ?? refLeg.destinationPortCode
                            const stLabel = ROUTE_LEG_STATUS_LABELS[refLeg.status] ?? 'Đang cập nhật'
                            return (
                              <div key={legSpec.seq}>
                                Chặng #{legSpec.seq}: <strong>{oName} → {dName}</strong> (Phiên bản {refLeg.version} · {stLabel})
                              </div>
                            )
                          })}
                        </div>
                      )}
                      {(ver.standardRegulationIds?.length ?? 0) > 0 && (
                        <div className={styles.metaText} style={{ marginTop: 8 }}>
                          <strong>Quy định tiêu chuẩn áp dụng ({ver.standardRegulationIds!.length}):</strong>{' '}
                          {ver.standardRegulationIds!
                            .map(regId => {
                              const reg = regulations.find(r => r.regulationId === regId)
                              return reg ? `${reg.title} (${reg.code})` : 'Quy định chuẩn'
                            })
                            .join(' · ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          )}
        </>
      )}

      {modal === 'edit-template' && selectedTemplate && (() => {
        const editTemplateDirty =
          tplName.trim() !== selectedTemplate.name
          || tplDays.trim() !== String(selectedTemplate.durationDays)
        return (
        <Modal
          title={`Chỉnh sửa thông tin khung — ${selectedTemplate.code}`}
          onClose={() => { if (!saving) setModal(null) }}
          busy={saving}
          dirty={editTemplateDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={saving} onClick={() => setModal(null)}>Hủy</Button>
              <Button type="submit" form="cc-edit-tpl-form" tone="primary" autoWidth busy={saving} disabled={saving || !editTemplateDirty}>Lưu thông tin khung</Button>
            </div>
          }
        >
          <form
            id="cc-edit-tpl-form"
            className={styles.formStack}
            noValidate
            onSubmit={async (e: FormEvent) => {
              e.preventDefault()
              if (saveLockRef.current || saving) return
              const days = Number(tplDays.trim())
              const nextErrors: { name?: string; days?: string } = {}
              if (!tplName.trim()) nextErrors.name = 'Vui lòng nhập tên khung chuyến.'
              if (!/^\d+$/.test(tplDays.trim()) || !Number.isInteger(days) || days < 1 || days > 30) {
                nextErrors.days = 'Số ngày tham chiếu phải là số nguyên từ 1 đến 30.'
              }
              if (nextErrors.name || nextErrors.days) {
                setTplFieldErrors(nextErrors)
                setFormError('Vui lòng kiểm tra lại các trường đánh dấu lỗi trước khi lưu.')
                return
              }
              if (!editTemplateDirty) return
              saveLockRef.current = true
              setSaving(true)
              setTplFieldErrors({})
              setFormError(null)
              try {
                await patchCruiseTemplate({
                  templateId: selectedTemplate.id,
                  name: tplName,
                  durationDays: days,
                  revision: selectedTemplate.revision,
                })
                setModal(null)
                setFeedback('Đã cập nhật thông tin khung chuyến (không làm thay đổi các chuyến đã khởi tạo).')
                setReloadTick(t => t + 1)
              } catch (err) {
                setFormError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật khung chuyến.')
              } finally {
                saveLockRef.current = false
                setSaving(false)
              }
            }}
          >
            {formError && <Notice tone="error" title="Không thể cập nhật">{formError}</Notice>}
            <p className={styles.metaText} style={{ margin: 0 }}>
              Chỉnh sửa tên hoặc thời lượng tham chiếu không làm thay đổi lịch trình các phiên bản cũ hay các chuyến đã lập. Tạo phiên bản mới khi cần đổi cấu trúc điểm dừng/chặng.
            </p>
            <Field htmlFor="edit-tpl-name" label="Tên khung chuyến *" error={tplFieldErrors.name}>
              <input
                id="edit-tpl-name"
                type="text"
                maxLength={200}
                value={tplName}
                onChange={e => {
                  setTplName(e.target.value)
                  if (tplFieldErrors.name) setTplFieldErrors(prev => ({ ...prev, name: undefined }))
                }}
                disabled={saving}
              />
            </Field>
            <Field htmlFor="edit-tpl-days" label="Số ngày tham chiếu *" hint="Từ 1 đến 30 ngày" error={tplFieldErrors.days}>
              <input
                id="edit-tpl-days"
                type="number"
                min={1}
                max={30}
                value={tplDays}
                onChange={e => {
                  setTplDays(e.target.value)
                  if (tplFieldErrors.days) setTplFieldErrors(prev => ({ ...prev, days: undefined }))
                }}
                disabled={saving}
              />
            </Field>
          </form>
        </Modal>
        )
      })()}

      {modal === 'create-template' && (
        <Modal
          title="Tạo khung chuyến mới"
          onClose={() => { if (!saving) setModal(null) }}
          busy={saving}
          dirty={Boolean(tplCode.trim() || tplName.trim() || tplDays.trim() !== '2')}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={saving} onClick={() => setModal(null)}>Hủy</Button>
              <Button type="submit" form="cc-tpl-create-form" tone="primary" autoWidth busy={saving}>Lưu khung chuyến</Button>
            </div>
          }
        >
          <form id="cc-tpl-create-form" className={styles.formStack} onSubmit={handleCreateTemplate} noValidate>
            {formError && <Notice tone="error" title="Không thể tạo khung chuyến">{formError}</Notice>}
            <Field htmlFor="tpl-name" label="Tên khung chuyến *" error={tplFieldErrors.name}>
              <input
                id="tpl-name"
                type="text"
                maxLength={200}
                value={tplName}
                onChange={e => {
                  setTplName(e.target.value)
                  if (tplFieldErrors.name) setTplFieldErrors(prev => ({ ...prev, name: undefined }))
                }}
                disabled={saving}
                placeholder="VD: Hạ Long 3 ngày 2 đêm"
              />
            </Field>
            <Field htmlFor="tpl-code" label="Mã khung chuyến *" hint="Ví dụ: TPL-HA-LONG-3N2D" error={tplFieldErrors.code}>
              <div className={styles.actionRow}>
                <input
                  id="tpl-code"
                  type="text"
                  maxLength={64}
                  value={tplCode}
                  onChange={e => {
                    setTplCode(e.target.value.toUpperCase())
                    if (tplFieldErrors.code) setTplFieldErrors(prev => ({ ...prev, code: undefined }))
                  }}
                  disabled={saving}
                  style={{ flex: 1 }}
                />
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  disabled={saving || !tplName.trim()}
                  onClick={() => {
                    setTplCode(suggestBusinessCode(tplName, 'TPL'))
                    if (tplFieldErrors.code) setTplFieldErrors(prev => ({ ...prev, code: undefined }))
                  }}
                >
                  Gợi ý mã
                </Button>
              </div>
            </Field>
            <Field htmlFor="tpl-days" label="Số ngày dự kiến *" hint="Từ 1 đến 30 ngày" error={tplFieldErrors.days}>
              <input
                id="tpl-days"
                type="number"
                min={1}
                max={30}
                value={tplDays}
                onChange={e => {
                  setTplDays(e.target.value)
                  if (tplFieldErrors.days) setTplFieldErrors(prev => ({ ...prev, days: undefined }))
                }}
                disabled={saving}
              />
            </Field>
          </form>
        </Modal>
      )}

      {modal === 'create-version' && selectedTemplate && (
        <Modal
          title={`Tạo phiên bản lịch trình — ${selectedTemplate.code}`}
          onClose={() => { if (!saving) setModal(null) }}
          busy={saving}
          dirty={versionDraftTouched}
          large
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={saving} onClick={() => setModal(null)}>Hủy</Button>
              <Button type="submit" form="cc-tpl-ver-form" tone="primary" autoWidth busy={saving}>Phát hành phiên bản</Button>
            </div>
          }
        >
          <form id="cc-tpl-ver-form" className={styles.formStack} onSubmit={handleCreateVersion} noValidate>
            {formError && <Notice tone="error" title="Không thể tạo phiên bản">{formError}</Notice>}
            {activePorts.length === 0 && (
              <Notice tone="warning" title="Chưa có cảng dừng khả dụng">
                Danh mục cảng hiện chưa có cảng hoặc điểm neo đậu nào đang hoạt động (không bao gồm điểm trung chuyển hành trình). Vui lòng bổ sung cảng trước khi phát hành phiên bản.
              </Notice>
            )}
            {versions.length > 0 && (
              <div className={styles.actionRow} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <span className={styles.metaText}>
                  Nhập lịch trình theo ngày tương đối và giờ 24h dự kiến (hệ thống tự tính khoảng thời gian di chuyển).
                </span>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  disabled={saving}
                  onClick={() => {
                    if (versionDraftTouched && !confirmCloneVersion) {
                      setConfirmCloneVersion(true)
                      return
                    }
                    openCreateVersionModal(versions[0])
                  }}
                >
                  {confirmCloneVersion ? `Xác nhận ghi đè từ v${versions[0].version}` : `Kế thừa từ v${versions[0].version}`}
                </Button>
              </div>
            )}
            {confirmCloneVersion && (
              <Notice tone="warning" title="Xác nhận thay thế bản nháp hiện tại">
                Bạn đã chỉnh sửa dữ liệu trong biểu mẫu. Bấm <strong>Xác nhận ghi đè từ v{versions[0]?.version}</strong> lần nữa nếu muốn thay toàn bộ điểm dừng, chặng và quy định bằng bản sao từ phiên bản trước.
              </Notice>
            )}
            <div className={styles.formGrid}>
              <Field htmlFor="ver-days" label="Số ngày *">
                <input id="ver-days" type="number" min={1} max={30} value={verDays} onChange={e => { setVerDays(e.target.value); setVersionDraftTouched(true); setConfirmCloneVersion(false) }} disabled={saving} />
              </Field>
              <Field htmlFor="ver-nights" label="Số đêm *">
                <input id="ver-nights" type="number" min={0} max={30} value={verNights} onChange={e => { setVerNights(e.target.value); setVersionDraftTouched(true); setConfirmCloneVersion(false) }} disabled={saving} />
              </Field>
              <Field htmlFor="ver-src" label="Nguồn tham chiếu">
                <input id="ver-src" type="text" maxLength={500} value={verSourceRef} onChange={e => { setVerSourceRef(e.target.value); setVersionDraftTouched(true); setConfirmCloneVersion(false) }} disabled={saving} placeholder="VD: Phương án tuyến 2026" />
              </Field>
            </div>

            {(() => {
              const stopTimings = evaluateTemplateStopTimingsInline(stopRows)
              return stopRows.map((row, idx) => {
                const timing = stopTimings[idx]
                const arrMin = timing.arrivalOffset
                const depMin = timing.departureOffset
                const stayMin = timing.stayMinutes !== null && timing.stayMinutes > 0 ? timing.stayMinutes : 0
                const nextStopRow = stopRows[idx + 1]
                const compatibleLegs = nextStopRow
                  ? findMatchingConfirmedRouteLegs(routeLegs, row.portId, nextStopRow.portId)
                  : []
                const matchedLeg = compatibleLegs.find(rl => rl.id === legRouteIds[idx])
                const stopPort = portById.get(row.portId)
                return (
                  <div key={row.clientKey} className={`${styles.stopCard} ${timing.hasError ? styles.stopCardError : ''}`.trim()}>
                    <div className={styles.stopCardHeader}>
                      <div className={styles.stopCardHeading}>
                        <span className={styles.stopSeqBadge}>#{idx + 1}</span>
                        <strong>{stopPort ? `${stopPort.name} (${stopPort.code})` : `Điểm dừng #${idx + 1}`}</strong>
                        <span className={styles.stopStayPill}>
                          {timing.hasError
                            ? 'Cần chỉnh mốc thời gian'
                            : stayMin > 0
                              ? `Lưu cảng ${formatDurationHmVi(stayMin)}`
                              : 'Điểm xuất phát / kết thúc'}
                        </span>
                      </div>
                      {stopRows.length > 2 && (
                        <Button
                          type="button"
                          tone="danger"
                          size="compact"
                          autoWidth
                          disabled={saving}
                          onClick={() => {
                            setVersionDraftTouched(true)
                            setConfirmCloneVersion(false)
                            const nextStops = stopRows.filter((_, i) => i !== idx)
                            setStopRows(nextStops)
                            setLegRouteIds(prev => {
                              const next = [...prev]
                              if (idx === 0) {
                                next.shift()
                              } else if (idx >= prev.length) {
                                next.pop()
                              } else {
                                const bridged = findMatchingConfirmedRouteLegs(
                                  routeLegs,
                                  nextStops[idx - 1]?.portId ?? '',
                                  nextStops[idx]?.portId ?? '',
                                )
                                next.splice(idx - 1, 2, bridged[0]?.id ?? '')
                              }
                              return next
                            })
                          }}
                        >
                          Xóa điểm dừng
                        </Button>
                      )}
                    </div>
                    <div className={styles.stopTimingGrid}>
                      <Field htmlFor={`stop-port-${idx}`} label="Cảng dừng *">
                        <select
                          id={`stop-port-${idx}`}
                          value={row.portId}
                          onChange={e => {
                            setVersionDraftTouched(true)
                            setConfirmCloneVersion(false)
                            const nextPortId = e.target.value
                            const updatedStops = stopRows.map((r, i) => (i === idx ? { ...r, portId: nextPortId } : r))
                            setStopRows(updatedStops)
                            // FE-PLAN-04: Re-match or clear adjacent legs when stop port changes so mismatched legs are never kept
                            setLegRouteIds(prev =>
                              prev.map((legId, legIdx) => {
                                if (legIdx !== idx - 1 && legIdx !== idx) return legId
                                const fromPort = updatedStops[legIdx]?.portId ?? ''
                                const toPort = updatedStops[legIdx + 1]?.portId ?? ''
                                const validLegs = findMatchingConfirmedRouteLegs(routeLegs, fromPort, toPort)
                                if (legId && validLegs.some(rl => rl.id === legId)) return legId
                                return validLegs[0]?.id ?? ''
                              }),
                            )
                          }}
                        >
                          {activePorts.length === 0 && <option value="">-- Chưa có cảng hợp lệ --</option>}
                          {activePorts.map(p => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
                          {row.portId && !activePorts.some(p => p.id === row.portId) && portById.get(row.portId) && (
                            <option value={row.portId}>{portById.get(row.portId)!.name} ({portById.get(row.portId)!.code})</option>
                          )}
                        </select>
                      </Field>
                      <Field
                        htmlFor={`stop-arr-time-${idx}`}
                        label="Mốc đến (Ngày · Giờ 24h)"
                        hint={
                          arrMin !== null
                            ? `Sau giờ khởi hành: ${formatDurationHmVi(arrMin)}`
                            : 'Nhập giờ 24h HH:mm (VD: 08:30, tự chuẩn hóa khi rời ô)'
                        }
                        error={timing.arrivalError}
                      >
                        <div className={styles.stopDayTimeGroup}>
                          <div className={styles.stopMiniField}>
                            <span className={styles.stopMiniLabel}>Ngày thứ</span>
                            <input
                              id={`stop-arr-day-${idx}`}
                              type="number"
                              min={1}
                              max={30}
                              aria-label={`Ngày đến điểm dừng ${idx + 1}`}
                              aria-invalid={timing.arrivalError ? true : undefined}
                              value={row.arrivalDay}
                              onChange={e => {
                                setVersionDraftTouched(true)
                                setConfirmCloneVersion(false)
                                setStopRows(prev =>
                                  prev.map((r, i) =>
                                    i === idx ? sanitizeStopRowTiming({ ...r, arrivalDay: Math.max(1, Number(e.target.value) || 1) }) : r,
                                  ),
                                )
                              }}
                            />
                          </div>
                          <div className={styles.stopMiniField}>
                            <span className={styles.stopMiniLabel}>Giờ (24h)</span>
                            <input
                              id={`stop-arr-time-${idx}`}
                              type="text"
                              inputMode="numeric"
                              placeholder="08:30"
                              aria-label={`Giờ đến điểm dừng ${idx + 1} (định dạng 24h HH:mm)`}
                              aria-invalid={timing.arrivalError ? true : undefined}
                              value={row.arrivalTime}
                              onChange={e => {
                                setVersionDraftTouched(true)
                                setConfirmCloneVersion(false)
                                setStopRows(prev =>
                                  prev.map((r, i) =>
                                    i === idx ? sanitizeStopRowTiming({ ...r, arrivalTime: e.target.value }) : r,
                                  ),
                                )
                              }}
                              onBlur={() => {
                                const normalized = normalizeFlexibleClockHm(row.arrivalTime)
                                if (normalized && normalized !== row.arrivalTime) {
                                  setStopRows(prev =>
                                    prev.map((r, i) => (i === idx ? sanitizeStopRowTiming({ ...r, arrivalTime: normalized }) : r)),
                                  )
                                }
                              }}
                            />
                          </div>
                        </div>
                      </Field>
                      <Field
                        htmlFor={`stop-dep-time-${idx}`}
                        label="Mốc rời (Ngày · Giờ 24h)"
                        hint={
                          depMin !== null
                            ? `Sau giờ khởi hành: ${formatDurationHmVi(depMin)}`
                            : 'Nhập giờ 24h HH:mm (VD: 12:00, tự chuẩn hóa khi rời ô)'
                        }
                        error={timing.departureError}
                      >
                        <div className={styles.stopDayTimeGroup}>
                          <div className={styles.stopMiniField}>
                            <span className={styles.stopMiniLabel}>Ngày thứ</span>
                            <input
                              id={`stop-dep-day-${idx}`}
                              type="number"
                              min={1}
                              max={30}
                              aria-label={`Ngày rời điểm dừng ${idx + 1}`}
                              aria-invalid={timing.departureError ? true : undefined}
                              value={row.departureDay}
                              onChange={e => {
                                setVersionDraftTouched(true)
                                setConfirmCloneVersion(false)
                                setStopRows(prev =>
                                  prev.map((r, i) =>
                                    i === idx ? sanitizeStopRowTiming({ ...r, departureDay: Math.max(1, Number(e.target.value) || 1) }) : r,
                                  ),
                                )
                              }}
                            />
                          </div>
                          <div className={styles.stopMiniField}>
                            <span className={styles.stopMiniLabel}>Giờ (24h)</span>
                            <input
                              id={`stop-dep-time-${idx}`}
                              type="text"
                              inputMode="numeric"
                              placeholder="12:00"
                              aria-label={`Giờ rời điểm dừng ${idx + 1} (định dạng 24h HH:mm)`}
                              aria-invalid={timing.departureError ? true : undefined}
                              value={row.departureTime}
                              onChange={e => {
                                setVersionDraftTouched(true)
                                setConfirmCloneVersion(false)
                                setStopRows(prev =>
                                  prev.map((r, i) =>
                                    i === idx ? sanitizeStopRowTiming({ ...r, departureTime: e.target.value }) : r,
                                  ),
                                )
                              }}
                              onBlur={() => {
                                const normalized = normalizeFlexibleClockHm(row.departureTime)
                                if (normalized && normalized !== row.departureTime) {
                                  setStopRows(prev =>
                                    prev.map((r, i) => (i === idx ? sanitizeStopRowTiming({ ...r, departureTime: normalized }) : r)),
                                  )
                                }
                              }}
                            />
                          </div>
                        </div>
                      </Field>
                      <Field
                        htmlFor={`stop-fee-${idx}`}
                        label="Phí cảng dự kiến (VND)"
                        hint={row.shipPortFeeVnd.trim() && Number.isFinite(Number(row.shipPortFeeVnd)) ? `Hiển thị: ${formatVndAmount(Number(row.shipPortFeeVnd))}` : undefined}
                      >
                        <input
                          id={`stop-fee-${idx}`}
                          type="number"
                          min={0}
                          value={row.shipPortFeeVnd}
                          onChange={e => setStopRows(prev => prev.map((r, i) => (i === idx ? { ...r, shipPortFeeVnd: e.target.value } : r)))}
                        />
                      </Field>
                      {stayMin > 0 && (
                        <>
                          <Field htmlFor={`stop-disembark-${idx}`} label="Chuẩn bị xuống bờ (phút)">
                            <input
                              id={`stop-disembark-${idx}`}
                              type="number"
                              min={0}
                              placeholder="VD: 15"
                              value={row.disembarkPrepMinutes}
                              onChange={e => setStopRows(prev => prev.map((r, i) => (i === idx ? { ...r, disembarkPrepMinutes: e.target.value } : r)))}
                            />
                          </Field>
                          <Field htmlFor={`stop-allaboard-${idx}`} label="Đệm trở lại tàu (phút)">
                            <input
                              id={`stop-allaboard-${idx}`}
                              type="number"
                              min={0}
                              placeholder="VD: 30"
                              value={row.allAboardBufferMinutes}
                              onChange={e => setStopRows(prev => prev.map((r, i) => (i === idx ? { ...r, allAboardBufferMinutes: e.target.value } : r)))}
                            />
                          </Field>
                        </>
                      )}
                    </div>
                    {idx < stopRows.length - 1 && (
                      <Field
                        htmlFor={`leg-ref-${idx}`}
                        label={`Chặng nối #${idx + 1} → #${idx + 2}`}
                        hint={
                          matchedLeg
                            ? `Hành trình chuẩn: ${formatDurationHmVi(matchedLeg.requiredSailingMinutes)} (di chuyển ${matchedLeg.confirmedTravelMinutes}p + dự phòng ${matchedLeg.planningBufferMinutes}p).${
                                matchedLeg.effectiveFrom || matchedLeg.effectiveTo
                                  ? ` Cần ngày khởi hành để kiểm tra hiệu lực (${matchedLeg.effectiveFrom ? formatLocalDateVi(matchedLeg.effectiveFrom) : 'không giới hạn'} → ${matchedLeg.effectiveTo ? formatLocalDateVi(matchedLeg.effectiveTo) : 'không giới hạn'}).`
                                  : ''
                              }`
                            : compatibleLegs.length === 0
                              ? 'Chưa có chặng di chuyển đã xác nhận khớp cặp cảng này — hệ thống sẽ tự khớp hoặc báo điểm chặn khi lập chuyến.'
                              : 'Chưa ghim chặng cụ thể; hệ thống sẽ tự chọn chặng xác nhận còn hiệu lực theo ngày khởi hành thực tế.'
                        }
                      >
                        <select
                          id={`leg-ref-${idx}`}
                          value={matchedLeg ? matchedLeg.id : ''}
                          onChange={e => setLegRouteIds(prev => prev.map((id, i) => (i === idx ? e.target.value : id)))}
                        >
                          <option value="">— Tự khớp chặng đã xác nhận khi lập chuyến —</option>
                          {compatibleLegs.map(rl => (
                            <option key={rl.id} value={rl.id}>
                              {portById.get(rl.originPortId)?.name ?? rl.originPortCode} ({rl.originPortCode}) → {portById.get(rl.destinationPortId)?.name ?? rl.destinationPortCode} ({rl.destinationPortCode}) — Phiên bản {rl.version}, {formatDurationHmVi(rl.requiredSailingMinutes)}
                              {rl.effectiveFrom || rl.effectiveTo ? ` (${rl.effectiveFrom ? formatLocalDateVi(rl.effectiveFrom) : '…'} → ${rl.effectiveTo ? formatLocalDateVi(rl.effectiveTo) : '…'})` : ''}
                            </option>
                          ))}
                        </select>
                      </Field>
                    )}
                  </div>
                )
              })
            })()}

            <div>
              <Button
                type="button"
                tone="secondary"
                size="compact"
                autoWidth
                disabled={saving}
                onClick={() => {
                  setVersionDraftTouched(true)
                  setConfirmCloneVersion(false)
                  const last = stopRows[stopRows.length - 1]
                  const nextDay = last ? last.departureDay + 1 : 1
                  const portPool = activePorts
                  const nextPortId = (last ? portPool.find(p => p.id !== last.portId)?.id : null) ?? portPool[0]?.id ?? ''
                  const autoLeg = last
                    ? findMatchingConfirmedRouteLegs(routeLegs, last.portId, nextPortId)[0]?.id ?? ''
                    : ''
                  setStopRows(prev => [
                    ...prev,
                    makeDraftStopFromOffsets({
                      portId: nextPortId,
                      arrivalOffsetMinutes: dayHourMinToOffsetMinutes(nextDay, 8, 0),
                      departureOffsetMinutes: dayHourMinToOffsetMinutes(nextDay, 12, 0),
                      shipPortFeeVnd: 2000000,
                    }),
                  ])
                  setLegRouteIds(prev => [...prev, autoLeg])
                }}
              >
                + Thêm điểm dừng
              </Button>
            </div>

            {regulations.length > 0 && (
              <div className={styles.readinessCard}>
                <strong>Quy định tiêu chuẩn áp dụng ({selectedRegulationIds.length}/{regulations.length})</strong>
                <div className={styles.stack} style={{ gap: 6, marginTop: 8 }}>
                  {regulations.map(reg => {
                    const checked = selectedRegulationIds.includes(reg.regulationId)
                    return (
                      <label key={reg.regulationId} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={e => {
                            setVersionDraftTouched(true)
                            setConfirmCloneVersion(false)
                            setSelectedRegulationIds(prev =>
                              e.target.checked
                                ? [...prev, reg.regulationId]
                                : prev.filter(id => id !== reg.regulationId),
                            )
                          }}
                        />
                        <span>
                          <strong>{reg.title}</strong>{' '}
                          <span className={styles.metaText}>
                            ({reg.code} · Phiên bản {reg.version} · {reg.scopeKind === 'COMMON' ? 'Quy định chung' : 'Quy định riêng'})
                          </span>
                        </span>
                      </label>
                    )
                  })}
                </div>
              </div>
            )}

            {(() => {
              const routeNames = stopRows.map(r => portById.get(r.portId)?.name ?? 'Cảng dừng').join(' → ')
              const lastStop = stopRows[stopRows.length - 1]
              const totalElapsedMin = lastStop ? (parseFlexibleClockToOffset(lastStop.departureDay, lastStop.departureTime) ?? 0) : 0
              const totalFeesVnd = stopRows.reduce((sum, r) => sum + (Number(r.shipPortFeeVnd) || 0), 0)
              return (
                <div className={styles.readinessCard}>
                  <strong>Tóm tắt trước khi phát hành phiên bản</strong>
                  <div className={styles.metaText} style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <span><strong>Tuyến dự kiến ({stopRows.length} điểm dừng):</strong> {routeNames}</span>
                    <span>
                      <strong>Thời lượng tương đối tổng cộng:</strong> {formatDurationHmVi(totalElapsedMin)} ·{' '}
                      <strong>Tổng phí cảng dự kiến:</strong> {formatVndAmount(totalFeesVnd)} ·{' '}
                      <strong>Quy định đính kèm:</strong> {selectedRegulationIds.length}
                    </span>
                  </div>
                </div>
              )
            })()}
          </form>
        </Modal>
      )}

      {/* FE-PLAN-04: Confirmation modal for irreversible template retirement */}
      {retireTemplateConfirmOpen && selectedTemplate && (
        <Modal
          title="Xác nhận ngừng sử dụng khung chuyến"
          description="Thao tác này không thể hoàn tác. Các chuyến du thuyền đã tạo trước đó vẫn giữ nguyên bản chụp lịch trình."
          onClose={() => { if (!saving) { setRetireError(null); setRetireTemplateConfirmOpen(false) } }}
          busy={saving}
          protectChanges={false}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={saving} onClick={() => { setRetireError(null); setRetireTemplateConfirmOpen(false) }}>
                Hủy
              </Button>
              <Button type="button" tone="danger" autoWidth busy={saving} onClick={() => void confirmRetireTemplate()}>
                Xác nhận ngừng sử dụng
              </Button>
            </div>
          }
        >
          <div className={styles.stack} style={{ gap: 8 }}>
            {retireError && <Notice tone="error" title="Không thể ngừng sử dụng khung">{retireError}</Notice>}
            <p style={{ margin: 0 }}>
              Ngừng sử dụng khung chuyến <strong>{selectedTemplate.name}</strong> ({selectedTemplate.code})? Sau khi ngừng, khung này sẽ không còn hiển thị để khởi tạo chuyến mới.
            </p>
          </div>
        </Modal>
      )}

      {/* FE-PLAN-04: Confirmation modal for irreversible template version retirement */}
      {retireVersionTarget && selectedTemplate && (
        <Modal
          title={`Xác nhận ngừng áp dụng phiên bản v${retireVersionTarget.version}`}
          description="Thao tác này không thể hoàn tác. Các chuyến đã khởi tạo từ phiên bản này vẫn giữ nguyên lịch trình."
          onClose={() => { if (!saving) { setRetireError(null); setRetireVersionTarget(null) } }}
          busy={saving}
          protectChanges={false}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={saving} onClick={() => { setRetireError(null); setRetireVersionTarget(null) }}>
                Hủy
              </Button>
              <Button type="button" tone="danger" autoWidth busy={saving} onClick={() => void confirmRetireTemplateVersion()}>
                Xác nhận ngừng phiên bản
              </Button>
            </div>
          }
        >
          <div className={styles.stack} style={{ gap: 8 }}>
            {retireError && <Notice tone="error" title="Không thể ngừng phiên bản">{retireError}</Notice>}
            <p style={{ margin: 0 }}>
              Ngừng áp dụng <strong>phiên bản {retireVersionTarget.version}</strong> ({retireVersionTarget.durationDays} ngày {retireVersionTarget.durationNights} đêm) của khung <strong>{selectedTemplate.name}</strong>?
            </p>
          </div>
        </Modal>
      )}
    </div>
  )
}
