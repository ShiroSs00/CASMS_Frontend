import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import {
  Badge,
  Button,
  CleanCoreDateTimeInput,
  DataTable,
  Empty,
  Field,
  Loading,
  Notice,
  PageHeader,
  Panel,
  useUnsavedFormGuard,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { isIncompleteOrInvalidDateSentinel } from '@/shared/lib/clean-core-date-input'
import {
  createCruise,
  formatCountryLabel,
  formatDurationVi,
  formatFeasibilityIssueVi,
  formatUnavailabilityReason,
  formatVnDateTime,
  formatVndAmount,
  listCruiseTemplates,
  listTemplateVersions,
  previewTemplateMaterialize,
  type CruiseTemplateSummary,
  type TemplateMaterializePreview,
  type TemplateVersionView,
} from './planning-api'
import {
  buildCreateCruisePreviewKey,
  detectAvailabilityCapacityContradiction,
  evaluateCreateCruiseEligibility,
  formatVietnamDateTimeConfirmation,
  isCreatePreviewCurrent,
  matchesVietnameseSearch,
  resolveSuggestedMaxPassengers,
  sanitizeInternalReturnPath,
} from './planning-integrity'
import type { PlanningPortOption } from './RouteLegsPage'
import {
  extractContiguousPreviewStops,
  isEligiblePlanningPort,
  toIctDateTimeLocal,
  toIctOffsetTimestamp,
  type EditablePreviewStop,
} from './draft-leg-preview-helpers'
import { useDraftLegsPreview } from './useDraftLegsPreview'
import { DraftLegPreviewCard } from './DraftLegPreviewCard'
import styles from './PlanningWorkspace.module.css'

export type PlanningShipOption = {
  id: string
  code: string
  name: string
  operatingCapacity: number
  status: string
}

export type PlanningShipAvailability = {
  shipId: string
  shipCode: string
  shipName: string
  shipStatus: string
  available: boolean
  unavailabilityReasons: readonly string[]
  modelDesignCapacity: number
  shipOperatingCapacity: number
  availableCabinCapacity: number
  feasibleGuestUpperBound: number
  cabinBreakdown: readonly {
    cabinTypeId: string
    cabinTypeCode: string
    cabinTypeName: string
    minOccupancy: number
    maxOccupancy: number
    totalCabins: number
    availableCabins: number
    unavailableCabins: number
    availableCapacity: number
  }[]
}

export function CreateCruisePage({
  loadShips,
  loadShipsAvailability,
  loadPorts,
}: {
  loadShips: (signal?: AbortSignal) => Promise<readonly PlanningShipOption[]>
  loadShipsAvailability: (
    departureAt: string,
    returnAt: string,
    signal?: AbortSignal,
  ) => Promise<readonly PlanningShipAvailability[]>
  loadPorts?: (signal?: AbortSignal) => Promise<readonly PlanningPortOption[]>
}) {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const returnTo = sanitizeInternalReturnPath(
    (location.state as { returnTo?: string } | null)?.returnTo,
    '/cm/cruises',
    ['/cm/templates'],
  )

  const [templates, setTemplates] = useState<readonly CruiseTemplateSummary[]>([])
  const [versionsState, setVersionsState] = useState<{ templateId: string; items: readonly TemplateVersionView[]; error: string | null }>({
    templateId: '',
    items: [],
    error: null,
  })
  const [settledVersionsKey, setSettledVersionsKey] = useState('')
  const [ships, setShips] = useState<readonly PlanningShipOption[]>([])
  const [shipsError, setShipsError] = useState<string | null>(null)
  const [shipSearch, setShipSearch] = useState('')
  const [ports, setPorts] = useState<readonly PlanningPortOption[]>([])
  const [settledInitTick, setSettledInitTick] = useState(-1)
  const [initError, setInitError] = useState<string | null>(null)
  const [initReloadTick, setInitReloadTick] = useState(0)
  const loadingInit = settledInitTick !== initReloadTick

  const hasPreselectedTemplate = Boolean(searchParams.get('templateId') && searchParams.get('versionId'))
  const [editingTemplateChoice, setEditingTemplateChoice] = useState(!hasPreselectedTemplate)
  const [templateId, setTemplateId] = useState(searchParams.get('templateId') ?? '')
  const [templateVersionId, setTemplateVersionId] = useState(searchParams.get('versionId') ?? '')
  const [shipId, setShipId] = useState('')
  const [departureLocal, setDepartureLocal] = useState('')
  const [scopeCountry, setScopeCountry] = useState('VN')

  // FE-04 Draft leg preview stops (no temporary cruise created)
  const [draftStops, setDraftStops] = useState<readonly EditablePreviewStop[]>([
    { seq: 1, portId: '', arrivalLocal: '', departureLocal: '' },
    { seq: 2, portId: '', arrivalLocal: '', departureLocal: '' },
  ])

  // Coupled preview + availability with race & stale protection (B03)
  const [preview, setPreview] = useState<TemplateMaterializePreview | null>(null)
  const [previewSelectionKey, setPreviewSelectionKey] = useState('')
  const [availabilityList, setAvailabilityList] = useState<readonly PlanningShipAvailability[]>([])
  const [availabilityError, setAvailabilityError] = useState<string | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const previewSeqRef = useRef(0)
  const previewAbortRef = useRef<AbortController | null>(null)
  const createLockRef = useRef(false)

  // Cruise metadata for POST /api/cruises
  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [saleOpenLocal, setSaleOpenLocal] = useState('')
  const [saleCloseLocal, setSaleCloseLocal] = useState('')
  const [maxPassengers, setMaxPassengers] = useState('')
  const [maxPassengersTouched, setMaxPassengersTouched] = useState(false)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [createUncertain, setCreateUncertain] = useState(false)

  const isDirty = Boolean(
    code.trim()
    || title.trim()
    || departureLocal
    || saleOpenLocal
    || saleCloseLocal
    || maxPassengersTouched,
  )
  const { prompt: unsavedPrompt, allowLeave } = useUnsavedFormGuard(isDirty, creating)

  const versions = versionsState.templateId === templateId ? versionsState.items : []
  const versionsError = versionsState.templateId === templateId ? versionsState.error : null
  const versionsKey = `${templateId}|${initReloadTick}`
  const versionsLoading = Boolean(templateId) && settledVersionsKey !== versionsKey

  useEffect(() => {
    const controller = new AbortController()
    Promise.allSettled([
      listCruiseTemplates({ signal: controller.signal }),
      loadShips(controller.signal),
      loadPorts ? loadPorts(controller.signal) : Promise.resolve([] as readonly PlanningPortOption[]),
    ])
      .then(([tplsRes, shipsRes, portsRes]) => {
        if (controller.signal.aborted) return
        if (tplsRes.status === 'fulfilled') {
          const activeTpls = tplsRes.value.filter(t => t.status === 'ACTIVE')
          setTemplates(activeTpls)
          setTemplateId(prev => (prev && activeTpls.some(t => t.id === prev) ? prev : activeTpls[0]?.id ?? ''))
          setInitError(null)
        } else {
          const err = tplsRes.reason
          if (!(err instanceof CleanCoreApiError && err.kind === 'abort')) {
            setInitError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh mục khung chuyến.')
          }
        }
        if (shipsRes.status === 'fulfilled') {
          const shipList = shipsRes.value
          setShips(shipList)
          setShipsError(null)
          setShipId(prev => (prev && shipList.some(s => s.id === prev) ? prev : shipList[0]?.id ?? ''))
        } else {
          const err = shipsRes.reason
          if (!(err instanceof CleanCoreApiError && err.kind === 'abort')) {
            setShips([])
            setShipId('')
            setShipsError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách đội tàu.')
          }
        }
        if (portsRes.status === 'fulfilled') {
          setPorts(portsRes.value)
        }
        setSettledInitTick(initReloadTick)
      })
    return () => controller.abort()
  }, [loadShips, loadPorts, initReloadTick])

  useEffect(() => {
    if (!templateId) return
    const controller = new AbortController()
    const reqKey = `${templateId}|${initReloadTick}`
    listTemplateVersions({ templateId, signal: controller.signal })
      .then(vers => {
        if (!controller.signal.aborted) {
          const activeVers = vers.filter(v => v.status === 'ACTIVE')
          setVersionsState({ templateId, items: activeVers, error: null })
          setTemplateVersionId(prev => (prev && activeVers.some(v => v.id === prev) ? prev : activeVers[0]?.id ?? ''))
          setSettledVersionsKey(reqKey)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setVersionsState({
          templateId,
          items: [],
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách phiên bản khung chuyến.',
        })
        setTemplateVersionId('')
        setSettledVersionsKey(reqKey)
      })
    return () => controller.abort()
  }, [templateId, initReloadTick])

  useEffect(() => {
    return () => {
      previewAbortRef.current?.abort()
    }
  }, [])

  function invalidatePreview() {
    previewAbortRef.current?.abort()
    previewSeqRef.current += 1
    setPreviewing(false)
    setPreview(null)
    setPreviewSelectionKey('')
    setAvailabilityList([])
    setAvailabilityError(null)
    setPreviewError(null)
    setCreateError(null)
    // U203: Never silently clear createUncertain on unrelated input changes; require explicit user confirmation.
  }

  const departureIso = useMemo(() => (departureLocal ? toIctOffsetTimestamp(departureLocal) : null), [departureLocal])
  const currentPreviewSelection = useMemo(
    () => ({ templateId, templateVersionId, shipId, departureIso, scopeCountry }),
    [templateId, templateVersionId, shipId, departureIso, scopeCountry],
  )

  const filteredShips = useMemo(() => {
    const q = shipSearch.trim()
    if (!q) return ships
    const matches = ships.filter(
      s => matchesVietnameseSearch(s.name, q) || matchesVietnameseSearch(s.code, q),
    )
    if (shipId && !matches.some(s => s.id === shipId)) {
      const selected = ships.find(s => s.id === shipId)
      if (selected) return [selected, ...matches]
    }
    return matches
  }, [ships, shipSearch, shipId])

  const selectedShipOption = useMemo(() => ships.find(s => s.id === shipId) ?? null, [ships, shipId])

  async function handleRunPreview() {
    if (!templateId || !templateVersionId || !shipId || !departureLocal) {
      setPreviewError('Vui lòng chọn đầy đủ khung chuyến, phiên bản đang áp dụng, tàu và thời điểm khởi hành.')
      return
    }
    if (!departureIso) {
      setPreviewError('Thời điểm khởi hành không hợp lệ.')
      return
    }
    previewAbortRef.current?.abort()
    const controller = new AbortController()
    previewAbortRef.current = controller
    const seq = ++previewSeqRef.current
    const snapshot = {
      templateId,
      templateVersionId,
      shipId,
      departureIso,
      scopeCountry,
    }
    const reqKey = buildCreateCruisePreviewKey(snapshot)

    setPreviewing(true)
    setPreviewError(null)
    setAvailabilityError(null)
    setCreateError(null)
    try {
      const mat = await previewTemplateMaterialize({
        templateId: snapshot.templateId,
        templateVersionId: snapshot.templateVersionId,
        shipId: snapshot.shipId,
        departureAt: snapshot.departureIso,
        scopeCountry: snapshot.scopeCountry,
        signal: controller.signal,
      })
      if (controller.signal.aborted || seq !== previewSeqRef.current) return
      setPreview(mat)
      setPreviewSelectionKey(reqKey)
      if (mat.stops.length >= 2) {
        setDraftStops(
          mat.stops.map(s => ({
            seq: s.seq,
            portId: s.portId,
            arrivalLocal: toIctDateTimeLocal(s.plannedArrivalAt),
            departureLocal: toIctDateTimeLocal(s.plannedDepartureAt),
          })),
        )
      }
      try {
        const avail = await loadShipsAvailability(snapshot.departureIso, mat.computedReturnAt, controller.signal)
        if (controller.signal.aborted || seq !== previewSeqRef.current) return
        setAvailabilityList(avail)
        setAvailabilityError(null)
        const selectedAvail = avail.find(a => a.shipId === snapshot.shipId) ?? null
        if (!maxPassengersTouched) {
          const suggested = resolveSuggestedMaxPassengers(selectedAvail)
          setMaxPassengers(suggested ?? '')
        }
      } catch (availErr) {
        if (controller.signal.aborted || seq !== previewSeqRef.current) return
        if (availErr instanceof CleanCoreApiError && availErr.kind === 'abort') return
        setAvailabilityList([])
        setAvailabilityError(
          availErr instanceof CleanCoreApiError
            ? availErr.message
            : 'Không thể kiểm tra sức chứa của tàu.',
        )
      }
    } catch (err) {
      if (controller.signal.aborted || seq !== previewSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      setPreview(null)
      setPreviewSelectionKey('')
      setAvailabilityList([])
      setAvailabilityError(null)
      setPreviewError(err instanceof CleanCoreApiError ? err.message : 'Không thể xem trước lịch trình từ khung chuyến.')
    } finally {
      if (seq === previewSeqRef.current) {
        setPreviewing(false)
      }
    }
  }

  const eligiblePorts = useMemo(() => ports.filter(isEligiblePlanningPort), [ports])
  const portById = useMemo(() => new Map(ports.map(p => [p.id, p])), [ports])
  const contiguousPreviewStops = useMemo(() => extractContiguousPreviewStops(draftStops), [draftStops])
  const legPreview = useDraftLegsPreview({
    shipId,
    cruiseId: null,
    stops: contiguousPreviewStops,
    enabled: Boolean(shipId && contiguousPreviewStops.length >= 2),
  })

  function updateDraftStop(seq: number, patch: Partial<EditablePreviewStop>) {
    setDraftStops(prev => prev.map(s => (s.seq === seq ? { ...s, ...patch } : s)))
  }

  function addDraftStop() {
    setDraftStops(prev => [...prev, { seq: prev.length + 1, portId: '', arrivalLocal: '', departureLocal: '' }])
  }

  function removeDraftStop(seq: number) {
    setDraftStops(prev => {
      if (prev.length <= 2) return prev
      return prev.filter(s => s.seq !== seq).map((s, i) => ({ ...s, seq: i + 1 }))
    })
  }

  function focusDraftStop(stopSeq: number, field?: string | null) {
    const suffix = field?.toLowerCase().includes('port') ? 'port' : field?.toLowerCase().includes('departure') ? 'dep' : 'arr'
    const el = document.getElementById(`draft-stop-${stopSeq}-${suffix}`)
    el?.focus()
  }

  const previewCurrent = isCreatePreviewCurrent(preview, previewSelectionKey, currentPreviewSelection)
  const selectedAvailability = previewCurrent ? (availabilityList.find(a => a.shipId === shipId) ?? null) : null
  const capacityContradiction = useMemo(
    () => detectAvailabilityCapacityContradiction(selectedAvailability),
    [selectedAvailability],
  )
  const saleOpenIso = useMemo(() => (saleOpenLocal ? toIctOffsetTimestamp(saleOpenLocal) : null), [saleOpenLocal])
  const saleCloseIso = useMemo(() => (saleCloseLocal ? toIctOffsetTimestamp(saleCloseLocal) : null), [saleCloseLocal])
  const hasValidActiveVersion = versions.some(v => v.id === templateVersionId && v.status === 'ACTIVE')

  const createEligibility = useMemo(
    () =>
      evaluateCreateCruiseEligibility({
        templateId,
        templateVersionId,
        hasValidActiveVersion,
        shipId,
        departureIso,
        scopeCountry,
        preview,
        previewSelectionKey,
        availabilityError,
        selectedAvailability,
        code,
        title,
        maxPassengersRaw: maxPassengers,
        saleOpenIso,
        saleCloseIso,
        creating,
        createUncertain,
      }),
    [
      templateId,
      templateVersionId,
      hasValidActiveVersion,
      shipId,
      departureIso,
      scopeCountry,
      preview,
      previewSelectionKey,
      availabilityError,
      selectedAvailability,
      code,
      title,
      maxPassengers,
      saleOpenIso,
      saleCloseIso,
      creating,
      createUncertain,
    ],
  )

  const manualMaxExceedsNewLimit = Boolean(
    maxPassengersTouched
    && selectedAvailability
    && /^\d+$/.test(maxPassengers.trim())
    && Number(maxPassengers.trim()) > selectedAvailability.feasibleGuestUpperBound,
  )

  async function handleCreateCruise(e: FormEvent) {
    e.preventDefault()
    if (createLockRef.current || creating || createUncertain || !preview) return
    if (!createEligibility.canSubmit) {
      setCreateError(createEligibility.blockingReasons[0] ?? 'Chưa đủ điều kiện khởi tạo chuyến du thuyền.')
      if (!code.trim()) document.getElementById('cr-code')?.focus()
      else if (!title.trim()) document.getElementById('cr-title')?.focus()
      else if (!/^\d+$/.test(maxPassengers.trim()) || Number(maxPassengers.trim()) < 1) document.getElementById('cr-maxpax')?.focus()
      else if (!saleOpenIso) document.getElementById('cr-sale-open')?.focus()
      else if (!saleCloseIso) document.getElementById('cr-sale-close')?.focus()
      return
    }
    const invalidDraftStop = draftStops.find(
      s => isIncompleteOrInvalidDateSentinel(s.arrivalLocal) || isIncompleteOrInvalidDateSentinel(s.departureLocal),
    )
    if (invalidDraftStop) {
      const badArr = isIncompleteOrInvalidDateSentinel(invalidDraftStop.arrivalLocal)
      setCreateError(
        `${badArr ? 'Giờ đến' : 'Giờ rời'} tại điểm dừng #${invalidDraftStop.seq} chưa hợp lệ (định dạng dd/MM/yyyy HH:mm). Vui lòng nhập đủ hoặc xóa trống trước khi tạo chuyến.`,
      )
      document.getElementById(`draft-stop-${invalidDraftStop.seq}-${badArr ? 'arr' : 'dep'}`)?.focus()
      return
    }
    const maxPax = Number(maxPassengers.trim())
    createLockRef.current = true
    setCreating(true)
    setCreateError(null)
    setCreateUncertain(false)
    try {
      const created = await createCruise({
        code,
        title,
        shipId,
        templateId,
        templateVersionId,
        departureAt: preview.departureAt,
        returnAt: preview.computedReturnAt,
        saleOpenAt: saleOpenIso!,
        saleCloseAt: saleCloseIso!,
        scopeCountry,
        maxPassengers: maxPax,
      })
      const carriedStops = draftStops
        .filter((s, idx) => {
          if (!s.portId) return false
          const arr = toIctOffsetTimestamp(s.arrivalLocal)
          const dep = toIctOffsetTimestamp(s.departureLocal)
          if (idx === 0) return Boolean(dep || arr)
          if (idx === draftStops.length - 1) return Boolean(arr || dep)
          return Boolean(arr && dep)
        })
        .map((s, idx, list) => {
          const arr = toIctOffsetTimestamp(s.arrivalLocal)
          const dep = toIctOffsetTimestamp(s.departureLocal)
          const fallbackStart = dep ?? arr!
          const fallbackEnd = arr ?? dep!
          return {
            seq: s.seq,
            portId: s.portId,
            arrivalAt: idx === 0 ? (arr ?? fallbackStart) : arr!,
            departureAt: idx === list.length - 1 ? (dep ?? fallbackEnd) : dep!,
          }
        })
      const sameInstant = (a: string | null | undefined, b: string | null | undefined) => {
        if (!a || !b) return a === b
        const ta = Date.parse(a)
        const tb = Date.parse(b)
        return Number.isFinite(ta) && Number.isFinite(tb) ? ta === tb : a === b
      }
      const hasCustomTiming = carriedStops.length >= 2 && (
        carriedStops.length !== preview.stops.length
        || carriedStops.some((s, idx) => {
          const orig = preview.stops[idx]
          return (
            !orig
            || orig.portId !== s.portId
            || !sameInstant(orig.plannedArrivalAt, s.arrivalAt)
            || !sameInstant(orig.plannedDepartureAt, s.departureAt)
          )
        })
      )
      allowLeave()
      navigate(
        hasCustomTiming ? `/cm/cruises/${created.id}?section=itinerary` : `/cm/cruises/${created.id}`,
        {
          replace: true,
          state: {
            returnTo,
            ...(hasCustomTiming ? { pendingDraftStops: carriedStops } : {}),
          },
        },
      )
    } catch (err) {
      if (err instanceof CleanCoreApiError && (err.kind === 'timeout' || err.kind === 'network')) {
        setCreateUncertain(true)
        setCreateError(
          'Chưa xác nhận được kết quả tạo chuyến. Hãy kiểm tra danh sách chuyến trước khi tạo lại.',
        )
      } else {
        setCreateError(
          err instanceof CleanCoreApiError
            ? err.message
            : 'Không thể khởi tạo chuyến du thuyền. Hãy kiểm tra lại thông tin trước khi thử lại.',
        )
      }
    } finally {
      createLockRef.current = false
      setCreating(false)
    }
  }

  return (
    <div className={styles.stack}>
      {unsavedPrompt}
      <PageHeader
        title="Lập chuyến du thuyền mới"
        description="Chọn khung chuyến, phiên bản cụ thể, tàu và ngày khởi hành để hệ thống tính toán ngày trở về, kiểm tra khả dụng tàu/phòng và khởi tạo bản nháp kế hoạch."
        breadcrumbItems={[{ label: 'Chuyến du thuyền', to: returnTo }]}
        actions={
          <Button type="button" tone="text" autoWidth onClick={() => navigate(returnTo)}>
            Quay lại danh sách
          </Button>
        }
      />

      {initError && (
        <Notice tone="error" title="Không thể tải danh mục khung chuyến">
          <div>{initError}</div>
          <div style={{ marginTop: 8 }}>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setInitReloadTick(t => t + 1)}>
              Thử tải lại
            </Button>
          </div>
        </Notice>
      )}
      {shipsError && (
        <Notice tone="error" title="Không thể tải đầy đủ danh sách đội tàu">
          <div>{shipsError}</div>
          <div style={{ marginTop: 8 }}>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setInitReloadTick(t => t + 1)}>
              Thử tải lại đội tàu
            </Button>
          </div>
        </Notice>
      )}
      {versionsError && (
        <Notice tone="error" title="Không thể tải danh sách phiên bản khung chuyến">
          <div>{versionsError}</div>
          <div style={{ marginTop: 8 }}>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setInitReloadTick(t => t + 1)}>
              Thử tải lại
            </Button>
          </div>
        </Notice>
      )}

      {loadingInit ? (
        <Panel><Loading label="Đang tải khung chuyến và danh sách tàu…" /></Panel>
      ) : templates.length === 0 ? (
        <Panel>
          <Empty title="Chưa có khung chuyến nào đang áp dụng">
            <p style={{ margin: '8px 0 12px' }}>
              Hệ thống yêu cầu mọi chuyến du thuyền phải khởi tạo từ khung chuyến và phiên bản cụ thể.
            </p>
            <Button type="button" tone="primary" autoWidth onClick={() => navigate('/cm/templates')}>
              Mở thư viện khung chuyến
            </Button>
          </Empty>
        </Panel>
      ) : (
        <>
          <Panel title="Bước 1 — Khung chuyến & điều kiện khai thác">
            <div className={styles.formStack}>
              {previewError && <Notice tone="error" title="Không thể xem trước lịch trình">{previewError}</Notice>}
              {!editingTemplateChoice && templateId && templateVersionId ? (
                <div className={styles.availabilityBanner}>
                  <div className={styles.stack} style={{ gap: 2 }}>
                    <strong>
                      Khung đã chọn: {templates.find(t => t.id === templateId)?.name ?? 'Khung chuyến'} ({templates.find(t => t.id === templateId)?.code ?? '—'})
                    </strong>
                    <span className={styles.metaText}>
                      Phiên bản v{versions.find(v => v.id === templateVersionId)?.version ?? 1} ·{' '}
                      {versions.find(v => v.id === templateVersionId)?.durationDays ?? templates.find(t => t.id === templateId)?.durationDays ?? 3} ngày{' '}
                      {versions.find(v => v.id === templateVersionId)?.durationNights ?? 2} đêm (đã ghim từ thư viện khung chuyến)
                    </span>
                  </div>
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setEditingTemplateChoice(true)}>
                    Đổi khung / phiên bản
                  </Button>
                </div>
              ) : (
                <div className={styles.formGrid}>
                  <Field htmlFor="cc-tpl" label="Khung chuyến *">
                    <select
                      id="cc-tpl"
                      value={templateId}
                      onChange={e => { setTemplateId(e.target.value); setTemplateVersionId(''); invalidatePreview() }}
                    >
                      {templates.map(t => (
                        <option key={t.id} value={t.id}>{t.name} ({t.code} · {t.durationDays} ngày)</option>
                      ))}
                    </select>
                  </Field>
                  <Field htmlFor="cc-ver" label="Phiên bản đang áp dụng *" hint="Chuyến mới sẽ sử dụng phiên bản này.">
                    <select
                      id="cc-ver"
                      value={templateVersionId}
                      disabled={versionsLoading}
                      onChange={e => { setTemplateVersionId(e.target.value); invalidatePreview() }}
                    >
                      {versions.length === 0 && (
                        <option value="">
                          {versionsLoading ? 'Đang tải phiên bản…' : versionsError ? '— Không tải được phiên bản —' : '— Khung chuyến chưa có phiên bản khả dụng —'}
                        </option>
                      )}
                      {versions.map(v => (
                        <option key={v.id} value={v.id}>Phiên bản v{v.version} ({v.durationDays}N{v.durationNights}Đ · {v.stops.length} điểm dừng)</option>
                      ))}
                    </select>
                  </Field>
                </div>
              )}
              <div className={styles.formGrid}>
                <Field
                  htmlFor="cc-ship-search"
                  label="Tìm tàu theo tên hoặc mã"
                  hint={`Đã tải ${ships.length} tàu được phép khai thác${shipSearch.trim() ? ` · khớp ${filteredShips.length} tàu` : ''}`}
                >
                  <input
                    id="cc-ship-search"
                    type="search"
                    placeholder="Nhập mã hoặc tên tàu…"
                    value={shipSearch}
                    onChange={e => setShipSearch(e.target.value)}
                  />
                </Field>
                <Field
                  htmlFor="cc-ship"
                  label="Tàu dự kiến *"
                  hint={
                    selectedShipOption
                      ? `Đang chọn: ${selectedShipOption.name} (${selectedShipOption.code}) · Khai thác tối đa ${selectedShipOption.operatingCapacity} khách`
                      : undefined
                  }
                >
                  <select
                    id="cc-ship"
                    value={shipId}
                    disabled={ships.length === 0}
                    onChange={e => { setShipId(e.target.value); invalidatePreview() }}
                  >
                    {ships.length === 0 && <option value="">— Chưa có tàu khả dụng trong phạm vi —</option>}
                    {filteredShips.map(s => {
                      const statusNote =
                        s.status === 'ACTIVE'
                          ? ''
                          : s.status === 'MAINTENANCE'
                            ? ' · Đang bảo trì'
                            : s.status === 'INACTIVE'
                              ? ' · Tạm ngưng'
                              : s.status === 'DECOMMISSIONED'
                                ? ' · Ngừng khai thác'
                                : ' · Không sẵn sàng'
                      return (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.code} · sức chứa {s.operatingCapacity}{statusNote})
                        </option>
                      )
                    })}
                  </select>
                </Field>
                <Field
                  htmlFor="cc-dep"
                  label="Thời điểm khởi hành *"
                  hint={formatVietnamDateTimeConfirmation(departureLocal) ?? 'Định dạng ngày/tháng/năm · giờ 24h (Giờ Việt Nam).'}
                >
                  <CleanCoreDateTimeInput
                    id="cc-dep"
                    value={departureLocal}
                    onChangeLocal={next => { setDepartureLocal(next); invalidatePreview() }}
                  />
                </Field>
                <Field htmlFor="cc-country" label="Quốc gia khai thác *" hint={`Đang chọn: ${formatCountryLabel(scopeCountry)}`}>
                  <select
                    id="cc-country"
                    value={scopeCountry}
                    onChange={e => { setScopeCountry(e.target.value); invalidatePreview() }}
                  >
                    <option value="VN">Việt Nam</option>
                  </select>
                </Field>
              </div>
              <div className={styles.actionRow}>
                <Button type="button" tone="primary" autoWidth busy={previewing} onClick={() => void handleRunPreview()}>
                  {previewing ? 'Đang xem trước lịch trình…' : 'Xem trước lịch trình'}
                </Button>
              </div>
            </div>
          </Panel>

          {/* R1.1-03: Thời gian di chuyển — liên kết trực tiếp với lịch trình bản nháp */}
          {ports.length > 0 && (
            <Panel
              title="Thời gian di chuyển"
              actions={
                <div className={styles.actionRow}>
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={addDraftStop}>
                    + Thêm điểm dừng
                  </Button>
                  {legPreview.error && (
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={legPreview.retry}>
                      Thử lại
                    </Button>
                  )}
                </div>
              }
            >
              <div className={styles.stack}>
                <p className={styles.metaText} style={{ margin: 0 }}>
                  Chọn tàu, các cảng dừng và giờ rời để đối chiếu giờ đến sớm nhất và giờ đề xuất theo giờ Việt Nam. Nếu bạn điều chỉnh giờ tại đây, lựa chọn sẽ được mang thẳng sang bước rà soát hải trình sau khi khởi tạo bản nháp.
                </p>
                {legPreview.loading && <Loading label="Đang tính thời gian di chuyển…" />}
                {legPreview.error && (
                  <Notice tone="error" title="Không thể kiểm tra thời gian di chuyển">
                    {legPreview.error}
                  </Notice>
                )}
                {legPreview.preview && legPreview.preview.issues.length > 0 && (
                  <Notice tone={legPreview.preview.overallStatus === 'BLOCKED' ? 'error' : 'warning'} title="Lưu ý cấp hải trình">
                    <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                      {legPreview.preview.issues.map((iss, idx) => (
                        <li key={`${iss.code}-${idx}`}>{formatFeasibilityIssueVi(iss)}</li>
                      ))}
                    </ul>
                  </Notice>
                )}

                <div className={styles.stack} style={{ gap: 12 }}>
                  {draftStops.map((stop, idx) => {
                    const isLast = idx === draftStops.length - 1
                    const matchedLeg = legPreview.preview?.legs.find(
                      l => l.fromStopSeq === stop.seq && l.toStopSeq === stop.seq + 1,
                    )
                    const nextStop = draftStops[idx + 1]
                    const fromPort = portById.get(stop.portId)
                    const toPort = nextStop ? portById.get(nextStop.portId) : undefined
                    const portOptions = stop.portId && !eligiblePorts.some(p => p.id === stop.portId) && fromPort
                      ? [fromPort, ...eligiblePorts]
                      : eligiblePorts

                    return (
                      <div key={stop.seq} className={styles.stack} style={{ gap: 8 }}>
                        <div className={styles.readinessCard}>
                          <div className={styles.cardHeaderRow}>
                            <strong>Điểm dừng #{stop.seq}</strong>
                            {draftStops.length > 2 && (
                              <Button type="button" tone="danger" size="compact" autoWidth onClick={() => removeDraftStop(stop.seq)}>
                                Xóa điểm dừng
                              </Button>
                            )}
                          </div>
                          <div className={styles.formGrid}>
                            <Field htmlFor={`draft-stop-${stop.seq}-port`} label="Cảng dừng *">
                              <select
                                id={`draft-stop-${stop.seq}-port`}
                                value={stop.portId}
                                onChange={e => updateDraftStop(stop.seq, { portId: e.target.value })}
                              >
                                <option value="">Chọn cảng đủ điều kiện…</option>
                                {portOptions.map(p => (
                                  <option key={p.id} value={p.id}>
                                    {p.name} ({p.code})
                                  </option>
                                ))}
                              </select>
                            </Field>
                            <Field htmlFor={`draft-stop-${stop.seq}-arr`} label={idx === 0 ? 'Giờ đến (tùy chọn)' : 'Giờ đến dự kiến (giờ VN)'}>
                              <CleanCoreDateTimeInput
                                id={`draft-stop-${stop.seq}-arr`}
                                emitSentinels
                                value={stop.arrivalLocal}
                                onChangeLocal={next => updateDraftStop(stop.seq, { arrivalLocal: next })}
                              />
                            </Field>
                            <Field htmlFor={`draft-stop-${stop.seq}-dep`} label={isLast ? 'Giờ rời (tùy chọn)' : 'Giờ rời cảng (giờ VN) *'}>
                              <CleanCoreDateTimeInput
                                id={`draft-stop-${stop.seq}-dep`}
                                emitSentinels
                                value={stop.departureLocal}
                                onChangeLocal={next => updateDraftStop(stop.seq, { departureLocal: next })}
                              />
                            </Field>
                          </div>
                        </div>

                        {matchedLeg && nextStop && (
                          <DraftLegPreviewCard
                            leg={matchedLeg}
                            fromPortLabel={fromPort ? `${fromPort.name} (${fromPort.code})` : matchedLeg.fromPortCode ?? `Điểm #${stop.seq}`}
                            toPortLabel={toPort ? `${toPort.name} (${toPort.code})` : matchedLeg.toPortCode ?? `Điểm #${nextStop.seq}`}
                            loading={legPreview.loading}
                            hasError={Boolean(legPreview.error)}
                            onApplyRecommended={iso => {
                              const nextLocal = toIctDateTimeLocal(iso)
                              if (nextLocal) {
                                updateDraftStop(nextStop.seq, { arrivalLocal: nextLocal })
                              }
                            }}
                            onFocusStop={focusDraftStop}
                          />
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            </Panel>
          )}

          {preview && previewCurrent && (
            <>
              <Panel title="Kết quả xem trước hải trình & khả dụng tàu">
                <div className={styles.stack}>
                  {availabilityError && (
                    <Notice tone="error" title="Không thể kiểm tra sức chứa của tàu">
                      <div>{availabilityError}</div>
                      <div style={{ marginTop: 8 }}>
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void handleRunPreview()}>
                          Thử tải lại
                        </Button>
                      </div>
                    </Notice>
                  )}
                  {!availabilityError && !selectedAvailability && (
                    <Notice tone="error" title="Chưa có dữ liệu khả dụng cho tàu đã chọn">
                      Phản hồi kiểm tra khả dụng không bao gồm tàu đang chọn. Không thể khởi tạo bản nháp cho đến khi xác minh được sức chứa và lịch tàu.
                    </Notice>
                  )}
                  {!availabilityError && selectedAvailability && capacityContradiction.contradictory && (
                    <Notice tone="error" title="Dữ liệu sức chứa không nhất quán">
                      <div>{capacityContradiction.reason}</div>
                      <div style={{ marginTop: 8 }}>
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void handleRunPreview()}>
                          Tải lại kiểm tra khả dụng
                        </Button>
                      </div>
                    </Notice>
                  )}
                  {createEligibility.warnings.length > 0 && (
                    <Notice tone="warning" title="Lưu ý từ bước xem trước hải trình">
                      {createEligibility.warnings.join(' ')}
                    </Notice>
                  )}
                  <div className={styles.kpiGrid}>
                    <div className={styles.kpiCard}>
                      <span className={styles.kpiLabel}>Thời điểm khởi hành</span>
                      <span className={styles.kpiValue}>{formatVnDateTime(preview.departureAt)}</span>
                    </div>
                    <div className={styles.kpiCard}>
                      <span className={styles.kpiLabel}>Thời điểm trở về (tính từ khung)</span>
                      <span className={styles.kpiValue}>{formatVnDateTime(preview.computedReturnAt)}</span>
                    </div>
                    <div className={styles.kpiCard}>
                      <span className={styles.kpiLabel}>Thời lượng khung</span>
                      <span className={styles.kpiValue}>{preview.durationDays} ngày {preview.durationNights} đêm</span>
                    </div>
                    <div className={styles.kpiCard}>
                      <span className={styles.kpiLabel}>Đánh giá hải trình khung</span>
                      <span className={styles.kpiValue}>
                        <Badge
                          label={preview.overallStatus === 'FEASIBLE' ? 'Khả thi' : preview.overallStatus === 'BLOCKED' ? 'Có cản trở' : 'Cần rà soát'}
                          tone={preview.overallStatus === 'FEASIBLE' ? 'success' : preview.overallStatus === 'BLOCKED' ? 'error' : 'warning'}
                        />
                      </span>
                    </div>
                  </div>

                  {selectedAvailability && (
                    <div className={styles.stack}>
                      {/* UXF-08 Decision-first availability banner */}
                      <div
                        className={`${styles.availabilityBanner} ${selectedAvailability.available ? styles.availabilityBannerOk : styles.availabilityBannerBlocked}`}
                      >
                        <div className={styles.stack} style={{ gap: 4 }}>
                          <div className={styles.actionRow}>
                            <Badge
                              label={selectedAvailability.available ? 'Tàu sẵn sàng khai thác' : 'Tàu không khả dụng trong khung ngày này'}
                              tone={selectedAvailability.available ? 'success' : 'error'}
                            />
                            <strong>{selectedAvailability.shipName} ({selectedAvailability.shipCode})</strong>
                          </div>
                          {!selectedAvailability.available && (
                            <span className={styles.metaText}>
                              Lý do: {selectedAvailability.unavailabilityReasons.map(formatUnavailabilityReason).join('; ') || 'Tàu bị trùng lịch hoặc đang bảo trì.'}
                            </span>
                          )}
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div className={styles.kpiLabel}>Số khách khả thi tối đa</div>
                          <div className={styles.kpiValue}>{selectedAvailability.feasibleGuestUpperBound} khách</div>
                        </div>
                      </div>

                      <div className={styles.metaText}>
                        Giải thích sức chứa: Thiết kế mô hình {selectedAvailability.modelDesignCapacity} khách · Khai thác tàu {selectedAvailability.shipOperatingCapacity} khách · Phòng khả dụng {selectedAvailability.availableCabinCapacity} khách (đã trừ phòng đang bảo trì).
                      </div>

                      {selectedAvailability.cabinBreakdown.length > 0 && (
                        <DataTable
                          label="Phân bổ phòng khả dụng theo hạng phòng"
                          headers={['Hạng phòng', 'Tổng phòng', 'Phòng khả dụng', 'Không khả dụng / Bảo trì', 'Sức chứa khả dụng']}
                          numericColumns={[1, 2, 3, 4]}
                        >
                          {selectedAvailability.cabinBreakdown.map(ct => (
                            <tr key={ct.cabinTypeId}>
                              <td className={styles.nowrap}><strong>{ct.cabinTypeName}</strong> ({ct.cabinTypeCode})</td>
                              <td className={styles.numericCell}>{ct.totalCabins}</td>
                              <td className={styles.numericCell}>{ct.availableCabins}</td>
                              <td className={styles.numericCell}>{ct.unavailableCabins}</td>
                              <td className={styles.numericCell}>{ct.availableCapacity} khách</td>
                            </tr>
                          ))}
                        </DataTable>
                      )}
                    </div>
                  )}

                  {preview.stops.length > 0 && (
                    <DataTable
                      label="Các điểm dừng dự kiến từ khung chuyến"
                      headers={['Thứ tự', 'Cảng dừng', 'Đến cảng', 'Rời cảng', 'Lưu cảng', 'Phí cảng']}
                      numericColumns={[0, 5]}
                    >
                      {preview.stops.map(s => (
                        <tr key={s.seq}>
                          <td className={styles.numericCell}>#{s.seq}</td>
                          <td className={styles.nowrap}><strong>{s.portCode}</strong> ({formatCountryLabel(s.countryCode)})</td>
                          <td className={styles.nowrap}>{formatVnDateTime(s.plannedArrivalAt)}</td>
                          <td className={styles.nowrap}>{formatVnDateTime(s.plannedDepartureAt)}</td>
                          <td className={styles.nowrap}>{formatDurationVi(s.portStayMinutes)}</td>
                          <td className={styles.numericCell}>{formatVndAmount(s.shipPortFeeVnd)}</td>
                        </tr>
                      ))}
                    </DataTable>
                  )}
                </div>
              </Panel>

              <Panel title="Bước 2 — Thông tin nhận diện chuyến & khởi tạo bản nháp">
                <form className={styles.formStack} onSubmit={handleCreateCruise} noValidate>
                  {createError && (
                    <Notice
                      tone={createUncertain ? 'warning' : 'error'}
                      title={createUncertain ? 'Chưa xác nhận được kết quả tạo chuyến' : 'Không thể tạo chuyến du thuyền'}
                    >
                      <div>{createError}</div>
                      {createUncertain && (
                        <div className={styles.actionRow} style={{ marginTop: 8 }}>
                          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => { allowLeave(); navigate('/cm/cruises') }}>
                            Kiểm tra danh sách chuyến
                          </Button>
                          <Button
                            type="button"
                            tone="text"
                            size="compact"
                            autoWidth
                            onClick={() => { setCreateUncertain(false); setCreateError(null) }}
                          >
                            Tôi đã kiểm tra danh sách, cho phép tạo mới
                          </Button>
                        </div>
                      )}
                    </Notice>
                  )}
                  {manualMaxExceedsNewLimit && selectedAvailability && (
                    <Notice tone="warning" title="Sức chứa đã nhập vượt trần tàu mới">
                      Giá trị bạn đã nhập ({maxPassengers} khách) vượt quá trần khả thi của tàu hiện tại ({selectedAvailability.feasibleGuestUpperBound} khách). Vui lòng điều chỉnh lại trước khi khởi tạo.
                    </Notice>
                  )}
                  <div className={styles.formGrid}>
                    <Field htmlFor="cr-code" label="Mã chuyến du thuyền *" hint="Ví dụ: OV-HL-2026-01">
                      <input id="cr-code" type="text" value={code} onChange={e => setCode(e.target.value)} disabled={creating} />
                    </Field>
                    <Field htmlFor="cr-title" label="Tên chuyến du thuyền *">
                      <input id="cr-title" type="text" value={title} onChange={e => setTitle(e.target.value)} disabled={creating} />
                    </Field>
                    <Field
                      htmlFor="cr-maxpax"
                      label="Sức chứa khách tối đa *"
                      hint={
                        selectedAvailability
                          ? `Sức chứa tối đa có thể khai thác: ${selectedAvailability.feasibleGuestUpperBound} khách.`
                          : 'Chưa xác minh được sức chứa tối đa có thể khai thác của tàu.'
                      }
                    >
                      <input
                        id="cr-maxpax"
                        type="number"
                        min={1}
                        value={maxPassengers}
                        onChange={e => { setMaxPassengers(e.target.value); setMaxPassengersTouched(true) }}
                        disabled={creating}
                      />
                    </Field>
                  </div>
                  <div className={styles.formGrid}>
                    <Field
                      htmlFor="cr-sale-open"
                      label="Thời điểm mở bán dự kiến *"
                      hint={formatVietnamDateTimeConfirmation(saleOpenLocal) ?? 'Giờ Việt Nam (24h).'}
                    >
                      <CleanCoreDateTimeInput id="cr-sale-open" value={saleOpenLocal} onChangeLocal={setSaleOpenLocal} disabled={creating} />
                    </Field>
                    <Field
                      htmlFor="cr-sale-close"
                      label="Thời điểm đóng bán dự kiến *"
                      hint={formatVietnamDateTimeConfirmation(saleCloseLocal) ? `${formatVietnamDateTimeConfirmation(saleCloseLocal)} · Phải trước hoặc bằng khởi hành.` : 'Phải trước hoặc bằng thời điểm khởi hành.'}
                    >
                      <CleanCoreDateTimeInput id="cr-sale-close" value={saleCloseLocal} onChangeLocal={setSaleCloseLocal} disabled={creating} />
                    </Field>
                  </div>
                  {!createEligibility.canSubmit && !creating && (
                    <div className={styles.metaText} role="status">
                      Điều kiện còn thiếu: {createEligibility.blockingReasons[0]}
                    </div>
                  )}
                  <div className={styles.actionRow}>
                    <Button
                      type="submit"
                      tone="primary"
                      autoWidth
                      busy={creating}
                      disabled={!createEligibility.canSubmit}
                    >
                      {creating ? 'Đang khởi tạo bản nháp…' : 'Khởi tạo bản nháp chuyến du thuyền'}
                    </Button>
                  </div>
                </form>
              </Panel>
            </>
          )}
        </>
      )}
    </div>
  )
}
