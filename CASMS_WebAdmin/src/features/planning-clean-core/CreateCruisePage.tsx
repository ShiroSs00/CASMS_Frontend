import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import {
  Badge,
  Button,
  DataTable,
  Empty,
  Field,
  Loading,
  Notice,
  PageHeader,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  createCruise,
  formatCountryLabel,
  formatDurationVi,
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
  const [searchParams] = useSearchParams()

  const [templates, setTemplates] = useState<readonly CruiseTemplateSummary[]>([])
  const [versions, setVersions] = useState<readonly TemplateVersionView[]>([])
  const [ships, setShips] = useState<readonly PlanningShipOption[]>([])
  const [ports, setPorts] = useState<readonly PlanningPortOption[]>([])
  const [loadingInit, setLoadingInit] = useState(true)
  const [initError, setInitError] = useState<string | null>(null)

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

  // Coupled preview + availability (invalidated whenever template/version/ship/departure changes)
  const [preview, setPreview] = useState<TemplateMaterializePreview | null>(null)
  const [availabilityList, setAvailabilityList] = useState<readonly PlanningShipAvailability[]>([])
  const [previewing, setPreviewing] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)

  // Cruise metadata for POST /api/cruises
  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [saleOpenLocal, setSaleOpenLocal] = useState('')
  const [saleCloseLocal, setSaleCloseLocal] = useState('')
  const [maxPassengers, setMaxPassengers] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      listCruiseTemplates({ signal: controller.signal }),
      loadShips(controller.signal),
      loadPorts ? loadPorts(controller.signal).catch(() => [] as readonly PlanningPortOption[]) : Promise.resolve([] as readonly PlanningPortOption[]),
    ])
      .then(([tpls, shipList, portList]) => {
        if (!controller.signal.aborted) {
          const activeTpls = tpls.filter(t => t.status === 'ACTIVE')
          setTemplates(activeTpls)
          setShips(shipList)
          setPorts(portList)
          setTemplateId(prev => (prev && activeTpls.some(t => t.id === prev) ? prev : activeTpls[0]?.id ?? ''))
          setShipId(prev => (prev && shipList.some(s => s.id === prev) ? prev : shipList[0]?.id ?? ''))
          setInitError(null)
          setLoadingInit(false)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setInitError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh mục khung chuyến và đội tàu.')
        setLoadingInit(false)
      })
    return () => controller.abort()
  }, [loadShips, loadPorts])

  useEffect(() => {
    if (!templateId) return
    const controller = new AbortController()
    listTemplateVersions({ templateId, signal: controller.signal })
      .then(vers => {
        if (!controller.signal.aborted) {
          const activeVers = vers.filter(v => v.status === 'ACTIVE')
          setVersions(activeVers)
          setTemplateVersionId(prev => (prev && activeVers.some(v => v.id === prev) ? prev : activeVers[0]?.id ?? ''))
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setVersions([])
      })
    return () => controller.abort()
  }, [templateId])

  function invalidatePreview() {
    setPreview(null)
    setAvailabilityList([])
    setPreviewError(null)
    setCreateError(null)
  }

  async function handleRunPreview() {
    if (previewing) return
    if (!templateId || !templateVersionId || !shipId || !departureLocal) {
      setPreviewError('Vui lòng chọn đầy đủ khung chuyến, phiên bản đang áp dụng, tàu và thời điểm khởi hành.')
      return
    }
    const departureIso = toIctOffsetTimestamp(departureLocal)
    if (!departureIso) {
      setPreviewError('Thời điểm khởi hành không hợp lệ.')
      return
    }
    setPreviewing(true)
    setPreviewError(null)
    setCreateError(null)
    try {
      const mat = await previewTemplateMaterialize({
        templateId,
        templateVersionId,
        shipId,
        departureAt: departureIso,
        scopeCountry,
      })
      const avail = await loadShipsAvailability(departureIso, mat.computedReturnAt)
      setPreview(mat)
      setAvailabilityList(avail)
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
      const selectedAvail = avail.find(a => a.shipId === shipId)
      if (selectedAvail && !maxPassengers) {
        setMaxPassengers(String(selectedAvail.feasibleGuestUpperBound || selectedAvail.shipOperatingCapacity))
      }
    } catch (err) {
      setPreview(null)
      setAvailabilityList([])
      setPreviewError(err instanceof CleanCoreApiError ? err.message : 'Không thể xem trước lịch trình từ khung chuyến.')
    } finally {
      setPreviewing(false)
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

  const selectedAvailability = availabilityList.find(a => a.shipId === shipId) ?? null
  const hasStructuralBlocker = preview ? preview.overallStatus === 'BLOCKED' : false

  async function handleCreateCruise(e: FormEvent) {
    e.preventDefault()
    if (creating || !preview) return
    const maxPax = Number(maxPassengers)
    if (!code.trim() || !title.trim() || !saleOpenLocal || !saleCloseLocal || !Number.isInteger(maxPax) || maxPax < 1) {
      setCreateError('Vui lòng nhập đầy đủ mã chuyến, tên chuyến, thời gian mở/đóng bán và sức chứa tối đa hợp lệ.')
      return
    }
    setCreating(true)
    setCreateError(null)
    try {
      const created = await createCruise({
        code,
        title,
        shipId,
        templateId,
        templateVersionId,
        departureAt: preview.departureAt,
        returnAt: preview.computedReturnAt,
        saleOpenAt: toIctOffsetTimestamp(saleOpenLocal) ?? new Date(saleOpenLocal).toISOString(),
        saleCloseAt: toIctOffsetTimestamp(saleCloseLocal) ?? new Date(saleCloseLocal).toISOString(),
        scopeCountry,
        maxPassengers: maxPax,
      })
      const carriedStops = draftStops
        .filter(s => s.portId && toIctOffsetTimestamp(s.arrivalLocal) && toIctOffsetTimestamp(s.departureLocal))
        .map(s => ({
          seq: s.seq,
          portId: s.portId,
          arrivalAt: toIctOffsetTimestamp(s.arrivalLocal)!,
          departureAt: toIctOffsetTimestamp(s.departureLocal)!,
        }))
      const hasCustomTiming = carriedStops.length >= 2 && (
        carriedStops.length !== preview.stops.length
        || carriedStops.some((s, idx) => {
          const orig = preview.stops[idx]
          return !orig || orig.portId !== s.portId || orig.plannedArrivalAt !== s.arrivalAt || orig.plannedDepartureAt !== s.departureAt
        })
      )
      navigate(
        hasCustomTiming ? `/cm/cruises/${created.id}?section=itinerary` : `/cm/cruises/${created.id}`,
        {
          replace: true,
          state: hasCustomTiming ? { pendingDraftStops: carriedStops } : undefined,
        },
      )
    } catch (err) {
      setCreateError(
        err instanceof CleanCoreApiError
          ? err.message
          : 'Không thể khởi tạo chuyến du thuyền. Nếu gặp lỗi kết nối, hãy kiểm tra danh sách chuyến trước khi thử lại.',
      )
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className={styles.stack}>
      <PageHeader
        title="Lập chuyến du thuyền mới"
        description="Chọn khung chuyến, phiên bản cụ thể, tàu và ngày khởi hành để hệ thống tính toán ngày trở về, kiểm tra khả dụng tàu/phòng và khởi tạo bản nháp kế hoạch."
        breadcrumbItems={[{ label: 'Chuyến du thuyền', to: '/cm/cruises' }]}
        actions={
          <Button type="button" tone="text" autoWidth onClick={() => navigate('/cm/cruises')}>
            Quay lại danh sách
          </Button>
        }
      />

      {initError && <Notice tone="error" title="Không thể tải dữ liệu khởi tạo">{initError}</Notice>}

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
                  <Field htmlFor="cc-ver" label="Phiên bản đang áp dụng *" hint="Ghim cố định phiên bản khi tạo chuyến.">
                    <select
                      id="cc-ver"
                      value={templateVersionId}
                      onChange={e => { setTemplateVersionId(e.target.value); invalidatePreview() }}
                    >
                      {versions.length === 0 && <option value="">— Khung chuyến chưa có phiên bản khả dụng —</option>}
                      {versions.map(v => (
                        <option key={v.id} value={v.id}>Phiên bản v{v.version} ({v.durationDays}N{v.durationNights}Đ · {v.stops.length} điểm dừng)</option>
                      ))}
                    </select>
                  </Field>
                </div>
              )}
              <div className={styles.formGrid}>
                <Field htmlFor="cc-ship" label="Tàu dự kiến *">
                  <select
                    id="cc-ship"
                    value={shipId}
                    onChange={e => { setShipId(e.target.value); invalidatePreview() }}
                  >
                    {ships.map(s => (
                      <option key={s.id} value={s.id}>{s.name} ({s.code} · sức chứa {s.operatingCapacity})</option>
                    ))}
                  </select>
                </Field>
                <Field htmlFor="cc-dep" label="Thời điểm khởi hành *">
                  <input
                    id="cc-dep"
                    type="datetime-local"
                    value={departureLocal}
                    onChange={e => { setDepartureLocal(e.target.value); invalidatePreview() }}
                  />
                </Field>
                <Field htmlFor="cc-country" label="Quốc gia phạm vi *" hint={`Đang chọn: ${formatCountryLabel(scopeCountry)}`}>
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
                        <li key={`${iss.code}-${idx}`}>{iss.message}</li>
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
                              <Button type="button" tone="text" size="compact" autoWidth onClick={() => removeDraftStop(stop.seq)}>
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
                            <Field htmlFor={`draft-stop-${stop.seq}-arr`} label={idx === 0 ? 'Giờ đến (tùy chọn)' : 'Giờ đến dự kiến (ICT)'}>
                              <input
                                id={`draft-stop-${stop.seq}-arr`}
                                type="datetime-local"
                                value={stop.arrivalLocal}
                                onChange={e => updateDraftStop(stop.seq, { arrivalLocal: e.target.value })}
                              />
                            </Field>
                            <Field htmlFor={`draft-stop-${stop.seq}-dep`} label={isLast ? 'Giờ rời (tùy chọn)' : 'Giờ rời cảng (ICT) *'}>
                              <input
                                id={`draft-stop-${stop.seq}-dep`}
                                type="datetime-local"
                                value={stop.departureLocal}
                                onChange={e => updateDraftStop(stop.seq, { departureLocal: e.target.value })}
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

          {preview && (
            <>
              <Panel title="Kết quả xem trước hải trình & khả dụng tàu">
                <div className={styles.stack}>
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
                  {createError && <Notice tone="error" title="Không thể tạo chuyến du thuyền">{createError}</Notice>}
                  <div className={styles.formGrid}>
                    <Field htmlFor="cr-code" label="Mã chuyến du thuyền *" hint="Ví dụ: OV-HL-2026-01">
                      <input id="cr-code" type="text" value={code} onChange={e => setCode(e.target.value)} disabled={creating} />
                    </Field>
                    <Field htmlFor="cr-title" label="Tên chuyến du thuyền *">
                      <input id="cr-title" type="text" value={title} onChange={e => setTitle(e.target.value)} disabled={creating} />
                    </Field>
                    <Field htmlFor="cr-maxpax" label="Sức chứa khách tối đa *" hint="Không vượt quá trần khách khả thi của tàu.">
                      <input id="cr-maxpax" type="number" min={1} value={maxPassengers} onChange={e => setMaxPassengers(e.target.value)} disabled={creating} />
                    </Field>
                  </div>
                  <div className={styles.formGrid}>
                    <Field htmlFor="cr-sale-open" label="Thời điểm mở bán dự kiến *">
                      <input id="cr-sale-open" type="datetime-local" value={saleOpenLocal} onChange={e => setSaleOpenLocal(e.target.value)} disabled={creating} />
                    </Field>
                    <Field htmlFor="cr-sale-close" label="Thời điểm đóng bán dự kiến *" hint="Phải trước hoặc bằng thời điểm khởi hành.">
                      <input id="cr-sale-close" type="datetime-local" value={saleCloseLocal} onChange={e => setSaleCloseLocal(e.target.value)} disabled={creating} />
                    </Field>
                  </div>
                  <div className={styles.actionRow}>
                    <Button
                      type="submit"
                      tone="primary"
                      autoWidth
                      busy={creating}
                      disabled={hasStructuralBlocker || Boolean(selectedAvailability && !selectedAvailability.available)}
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
