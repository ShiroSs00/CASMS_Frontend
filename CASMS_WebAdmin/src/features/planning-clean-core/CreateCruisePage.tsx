import { useEffect, useState, type FormEvent } from 'react'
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
}: {
  loadShips: (signal?: AbortSignal) => Promise<readonly PlanningShipOption[]>
  loadShipsAvailability: (
    departureAt: string,
    returnAt: string,
    signal?: AbortSignal,
  ) => Promise<readonly PlanningShipAvailability[]>
}) {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const [templates, setTemplates] = useState<readonly CruiseTemplateSummary[]>([])
  const [versions, setVersions] = useState<readonly TemplateVersionView[]>([])
  const [ships, setShips] = useState<readonly PlanningShipOption[]>([])
  const [loadingInit, setLoadingInit] = useState(true)
  const [initError, setInitError] = useState<string | null>(null)

  const hasPreselectedTemplate = Boolean(searchParams.get('templateId') && searchParams.get('versionId'))
  const [editingTemplateChoice, setEditingTemplateChoice] = useState(!hasPreselectedTemplate)
  const [templateId, setTemplateId] = useState(searchParams.get('templateId') ?? '')
  const [templateVersionId, setTemplateVersionId] = useState(searchParams.get('versionId') ?? '')
  const [shipId, setShipId] = useState('')
  const [departureLocal, setDepartureLocal] = useState('')
  const [scopeCountry, setScopeCountry] = useState('VN')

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
    ])
      .then(([tpls, shipList]) => {
        if (!controller.signal.aborted) {
          const activeTpls = tpls.filter(t => t.status === 'ACTIVE')
          setTemplates(activeTpls)
          setShips(shipList)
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
  }, [loadShips])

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
    const departureIso = new Date(departureLocal).toISOString()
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
        saleOpenAt: new Date(saleOpenLocal).toISOString(),
        saleCloseAt: new Date(saleCloseLocal).toISOString(),
        scopeCountry,
        maxPassengers: maxPax,
      })
      navigate(`/cm/cruises/${created.id}`, { replace: true })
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
