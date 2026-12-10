import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ActionOverflowMenu, Modal, Badge, Button, DataTable, Empty, Field, Loading, Notice, Panel } from '@/shared/ui'
import controls from '@/shared/ui/Controls.module.css'
import { ApiError } from '@/shared/api/client'
import {
  supplierV3Api,
  type PosTerminalReference,
  type ShipAreaReference,
  type ShipReference,
} from '../api/supplier-v3-api'
import {
  contractStatusTone,
  formatContractStatus,
  formatIsoDate,
  formatSupplierV3Error,
  isStationEligibleOffering,
  type SupplierClassificationDto,
  type SupplierContractDto,
  type SupplierOfferingDto,
  type SupplierStationDto,
} from '../model/supplier-v3'
import styles from './SupplierOperations.module.css'

export function SupplierStationsPanel({
  supplierId,
  classification,
  contracts,
  initialContractId,
  initialOfferingId,
  canUpdate,
  onChanged,
}: {
  supplierId: string
  classification: SupplierClassificationDto
  contracts: SupplierContractDto[]
  initialContractId?: string
  initialOfferingId?: string
  canUpdate: boolean
  onChanged?: () => void
}) {
  const longTermContracts = useMemo(
    () => contracts.filter((c) => c.engagementType === 'LONG_TERM'),
    [contracts],
  )

  const [selectedContractId, setSelectedContractId] = useState(initialContractId ?? '')
  const effectiveContractId = useMemo(() => {
    if (selectedContractId && longTermContracts.some((c) => c.contractId === selectedContractId)) {
      return selectedContractId
    }
    const activeFirst = longTermContracts.find((c) => c.status === 'ACTIVE')
    return activeFirst?.contractId ?? longTermContracts[0]?.contractId ?? ''
  }, [longTermContracts, selectedContractId])

  const selectedContract = useMemo(
    () => longTermContracts.find((c) => c.contractId === effectiveContractId) ?? null,
    [longTermContracts, effectiveContractId],
  )

  const [offeringsState, setOfferingsState] = useState<{
    contractId: string
    items: SupplierOfferingDto[]
    error: string | null
  }>({ contractId: '', items: [], error: null })

  const offeringsLoading = Boolean(effectiveContractId) && offeringsState.contractId !== effectiveContractId
  const offerings = useMemo(
    () => (effectiveContractId && offeringsState.contractId === effectiveContractId ? offeringsState.items : []),
    [effectiveContractId, offeringsState],
  )
  const offeringsError = effectiveContractId && !offeringsLoading ? offeringsState.error : null

  const eligibleOfferings = useMemo(
    () => offerings.filter((o) => isStationEligibleOffering(selectedContract, o)),
    [offerings, selectedContract],
  )

  const [selectedOfferingId, setSelectedOfferingId] = useState(initialOfferingId ?? '')
  const effectiveOfferingId = useMemo(() => {
    if (selectedOfferingId && eligibleOfferings.some((o) => o.offeringId === selectedOfferingId)) {
      return selectedOfferingId
    }
    return eligibleOfferings[0]?.offeringId ?? ''
  }, [eligibleOfferings, selectedOfferingId])

  const selectedOffering = useMemo(
    () => eligibleOfferings.find((o) => o.offeringId === effectiveOfferingId) ?? null,
    [eligibleOfferings, effectiveOfferingId],
  )

  const [stationsReloadKey, setStationsReloadKey] = useState(0)
  const stationsKey =
    effectiveContractId && effectiveOfferingId
      ? `${supplierId}|${effectiveContractId}|${effectiveOfferingId}|${stationsReloadKey}`
      : ''
  const [stationsState, setStationsState] = useState<{
    key: string
    items: SupplierStationDto[]
    error: string | null
  }>({ key: '', items: [], error: null })

  const stationsLoading = Boolean(stationsKey) && stationsState.key !== stationsKey
  const stations = useMemo(
    () => (stationsKey && stationsState.key === stationsKey ? stationsState.items : []),
    [stationsKey, stationsState],
  )
  const stationsError = stationsKey && !stationsLoading ? stationsState.error : null

  const [stationReferences,setStationReferences]=useState<{key:string;areas:Map<string,string>;terminals:Map<string,string>}>({key:'',areas:new Map(),terminals:new Map()})
  useEffect(()=>{
    if(!stations.length)return
    const controller=new AbortController()
    void Promise.all([...new Set(stations.map(station=>station.shipId))].map(async shipId=>{
      const results=await Promise.allSettled([supplierV3Api.listShipAreas(shipId,controller.signal),supplierV3Api.listShipPosTerminals(shipId,controller.signal)])
      return {areas:results[0].status==='fulfilled'?results[0].value:[],terminals:results[1].status==='fulfilled'?results[1].value:[]}
    })).then(rows=>{if(!controller.signal.aborted)setStationReferences({key:stationsKey,areas:new Map(rows.flatMap(row=>row.areas.map(area=>[area.id,area.name??'Khu vực chưa đặt tên'] as const))),terminals:new Map(rows.flatMap(row=>row.terminals.map(terminal=>[terminal.terminalId,terminal.name] as const)))})})
    return()=>controller.abort()
  },[stations,stationsKey])

  const [ships, setShips] = useState<ShipReference[]>([])
  const [selectedShipId, setSelectedShipId] = useState('')
  const [shipResState, setShipResState] = useState<{
    shipId: string
    areas: ShipAreaReference[]
    terminals: PosTerminalReference[]
    error: string | null
  }>({ shipId: '', areas: [], terminals: [], error: null })

  const shipResourcesLoading = Boolean(selectedShipId) && shipResState.shipId !== selectedShipId
  const areas = selectedShipId && shipResState.shipId === selectedShipId ? shipResState.areas : []
  const terminals = useMemo(
    () => (selectedShipId && shipResState.shipId === selectedShipId ? shipResState.terminals : []),
    [selectedShipId, shipResState],
  )
  const shipResourcesError = selectedShipId && !shipResourcesLoading ? shipResState.error : null

  const [areaId, setAreaId] = useState('')
  const [terminalId, setTerminalId] = useState('')
  const [expectedRevision, setExpectedRevision] = useState<number>(0)
  const [busy, setBusy] = useState(false)
  const [removeTarget, setRemoveTarget] = useState<SupplierStationDto | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null)
  const [unknownOutcome, setUnknownOutcome] = useState(false)
  const inFlight = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    void supplierV3Api
      .listShips(controller.signal)
      .then((list) => !controller.signal.aborted && setShips(list))
      .catch(() => !controller.signal.aborted && setShips([]))
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!effectiveContractId) return
    const controller = new AbortController()
    const targetContractId = effectiveContractId
    void supplierV3Api
      .listOfferings(supplierId, targetContractId, controller.signal)
      .then((rows) => {
        if (controller.signal.aborted) return
        setOfferingsState({ contractId: targetContractId, items: rows, error: null })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setOfferingsState({
          contractId: targetContractId,
          items: [],
          error: formatSupplierV3Error(err, 'Không tải được offering của hợp đồng dài hạn.'),
        })
      })
    return () => controller.abort()
  }, [supplierId, effectiveContractId])

  useEffect(() => {
    if (!effectiveContractId || !effectiveOfferingId) return
    const controller = new AbortController()
    void supplierV3Api
      .listStations(supplierId, effectiveContractId, effectiveOfferingId, controller.signal)
      .then((rows) => {
        if (controller.signal.aborted) return
        setStationsState({ key: stationsKey, items: rows, error: null })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setStationsState({
          key: stationsKey,
          items: [],
          error: formatSupplierV3Error(err, 'Không tải được danh sách station dịch vụ.'),
        })
      })
    return () => controller.abort()
  }, [supplierId, effectiveContractId, effectiveOfferingId, stationsKey])

  // Load areas and POS terminals when a ship is selected.
  useEffect(() => {
    if (!selectedShipId) return
    const controller = new AbortController()
    const targetShipId = selectedShipId
    void Promise.allSettled([
      supplierV3Api.listShipAreas(targetShipId, controller.signal),
      supplierV3Api.listShipPosTerminals(targetShipId, controller.signal),
    ]).then(([areasRes, posRes]) => {
      if (controller.signal.aborted) return
      const errors: string[] = []
      const nextAreas = areasRes.status === 'fulfilled' ? areasRes.value : []
      if (areasRes.status === 'rejected') {
        errors.push(formatSupplierV3Error(areasRes.reason, 'Không tải được khu vực dịch vụ trên tàu.'))
      }
      const nextTerminals = posRes.status === 'fulfilled' ? posRes.value : []
      if (posRes.status === 'rejected') {
        errors.push(formatSupplierV3Error(posRes.reason, 'Không tải được danh sách máy POS trên tàu.'))
      }
      setShipResState({
        shipId: targetShipId,
        areas: nextAreas,
        terminals: nextTerminals,
        error: errors.length > 0 ? errors.join(' ') : null,
      })
    })
    return () => controller.abort()
  }, [selectedShipId])

  const shipMap = useMemo(() => new Map(ships.map((s) => [s.id, s])), [ships])
  const stationByShipId = useMemo(() => new Map(stations.map((s) => [s.shipId, s])), [stations])

  const allowedShips = useMemo(() => {
    if (selectedOffering?.shipId) {
      return ships.filter((s) => s.id === selectedOffering.shipId)
    }
    return ships
  }, [ships, selectedOffering])

  const terminalsForSelectedArea = useMemo(() => {
    if (!areaId) return terminals
    return terminals.filter((t) => t.areaId === areaId)
  }, [terminals, areaId])

  const handleSelectShipForEdit = (shipId: string) => {
    setSelectedShipId(shipId)
    setSaveError(null)
    setSaveSuccess(null)
    const existing = stationByShipId.get(shipId)
    if (existing) {
      setAreaId(existing.areaId)
      setTerminalId(existing.terminalId)
      setExpectedRevision(existing.revision)
    } else {
      setAreaId(selectedOffering?.areaId ?? '')
      setTerminalId('')
      setExpectedRevision(0)
    }
  }

  const canSaveStation =
    canUpdate &&
    selectedContract?.status === 'ACTIVE' &&
    classification.status === 'ACTIVE' &&
    classification.verificationStatus === 'VERIFIED'

  const handleRemove = async () => {
    if (!canUpdate || !removeTarget || !selectedContract || !selectedOffering || inFlight.current || unknownOutcome) return
    inFlight.current = true; setBusy(true); setSaveError(null)
    try {
      await supplierV3Api.removeStation(supplierId, selectedContract.contractId, selectedOffering.offeringId, removeTarget.shipId)
      setRemoveTarget(null); setStationsReloadKey(k => k + 1); onChanged?.()
    } catch (error: unknown) { if (mutationOutcomeUnknown(error)) setUnknownOutcome(true); setSaveError(formatSupplierV3Error(error, 'Không thể gỡ station.')) }
    finally { inFlight.current = false; setBusy(false) }
  }

  const handleSaveStation = async (event: FormEvent) => {
    event.preventDefault()
    if (!canSaveStation || !selectedContract || !selectedOffering || inFlight.current || unknownOutcome) return
    if (!selectedShipId || !areaId || !terminalId) {
      setSaveError('Chọn đầy đủ tàu, khu vực dịch vụ và máy POS hoạt động tại khu vực đó.')
      return
    }

    setSaveError(null)
    setSaveSuccess(null)
    setBusy(true)
    inFlight.current = true
    try {
      const saved = await supplierV3Api.saveStation(
        supplierId,
        selectedContract.contractId,
        selectedOffering.offeringId,
        selectedShipId,
        {
          areaId,
          terminalId,
          expectedRevision,
        },
      )
      const latest = await supplierV3Api.listStations(
        supplierId,
        selectedContract.contractId,
        selectedOffering.offeringId,
      )
      setStationsState({ key: stationsKey, items: latest, error: null })
      setExpectedRevision(saved.revision)
      onChanged?.()
      setSaveSuccess(
        `Đã lưu cấu hình station cho tàu ${shipMap.get(selectedShipId)?.name ?? selectedShipId} (phiên bản rev.${saved.revision}).`,
      )
    } catch (err: unknown) {
      if (mutationOutcomeUnknown(err)) setUnknownOutcome(true)
      const isStale = err instanceof ApiError && (err.code === 'STALE_REVISION' || err.status === 409)
      if (isStale) {
        try {
          const latest = await supplierV3Api.listStations(
            supplierId,
            selectedContract.contractId,
            selectedOffering.offeringId,
          )
          setStationsState({ key: stationsKey, items: latest, error: null })
          const updated = latest.find((s) => s.shipId === selectedShipId)
          if (updated) setExpectedRevision(updated.revision)
        } catch {
          // Keep error visible even if background refresh fails
        }
      }
      setSaveError(formatSupplierV3Error(err, 'Không thể lưu cấu hình station dịch vụ.'))
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }

  if (longTermContracts.length === 0) {
    return (
      <div className={styles.tabPanel}>
      {unknownOutcome && <Notice tone="warning" title="Chưa xác định kết quả lưu">Yêu cầu có thể đã được máy chủ xử lý. Không gửi lại thao tác này. Tải lại dữ liệu và đối chiếu trước khi tiếp tục.</Notice>}
        <Panel title="Station dịch vụ cho hợp đồng dài hạn">
          <Empty title="Chưa có hợp đồng dài hạn (LONG_TERM)">
            <p className={styles.subtext}>
              Station dịch vụ cố định trên tàu chỉ áp dụng cho offering dịch vụ thuộc hợp đồng hợp tác dài hạn.
            </p>
          </Empty>
        </Panel>
      </div>
    )
  }

  return (
    <div className={styles.tabPanel}>
      {unknownOutcome && <Notice tone="warning" title="Chưa xác định kết quả lưu">Không gửi lại yêu cầu. Tải lại và đối chiếu cấu hình đã lưu trước khi tiếp tục.</Notice>}
      {removeTarget && <Modal title="Gỡ station khỏi mục cung ứng?" busy={busy} onClose={() => setRemoveTarget(null)}>
        <p>Station không còn dùng cho phân công mới. Máy chủ sẽ giữ lại dữ liệu cần thiết cho lịch sử.</p>
        {saveError && <Notice tone="error" title="Chưa thể gỡ station">{saveError}</Notice>}
        <div className={styles.actionRowEnd}><Button tone="secondary" disabled={busy} onClick={() => setRemoveTarget(null)}>Hủy</Button><Button tone="danger" busy={busy} onClick={() => void handleRemove()}>Gỡ station</Button></div>
      </Modal>}
      <Panel
        title="Station dịch vụ trên tàu"
        subtitle="Gắn khu vực dịch vụ thuộc mô hình tàu đã sẵn sàng và thiết bị bán hàng đang hoạt động cho gói cung ứng dịch vụ dài hạn."
      >
        <Notice tone="info" title="Phạm vi thao tác cấu hình station">
          Thao tác này chỉ liên kết offering dịch vụ dài hạn với khu vực và máy POS hiện có trên tàu. Không dùng màn
          hình này để di chuyển POS vật lý — việc di chuyển thiết bị POS tiếp tục thực hiện trong module quản lý POS.
        </Notice>

        <div className={styles.selectorBar} style={{ marginTop: 'var(--space-4)', marginBottom: 'var(--space-4)' }}>
          <Field htmlFor="station-contract-select" label="Hợp đồng dài hạn">
            <select
              id="station-contract-select"
              className={controls.select}
              value={effectiveContractId}
              onChange={(e) => {
                setSelectedContractId(e.target.value)
                setSelectedOfferingId('')
                setSaveError(null)
                setSaveSuccess(null)
              }}
            >
              {longTermContracts.map((c) => (
                <option key={c.contractId} value={c.contractId}>
                  {c.code} · v{c.version} · {formatContractStatus(c.status)} ({formatIsoDate(c.validFrom)} –{' '}
                  {formatIsoDate(c.validTo)})
                </option>
              ))}
            </select>
          </Field>

          <Field
            htmlFor="station-offering-select"
            label="Offering dịch vụ trên tàu"
            error={offeringsError ?? undefined}
          >
            <select
              id="station-offering-select"
              className={controls.select}
              value={effectiveOfferingId}
              disabled={offeringsLoading || eligibleOfferings.length === 0}
              onChange={(e) => {
                setSelectedOfferingId(e.target.value)
                setSaveError(null)
                setSaveSuccess(null)
              }}
            >
              {eligibleOfferings.length === 0 ? (
                <option value="">Không có offering dịch vụ phù hợp</option>
              ) : (
                eligibleOfferings.map((o) => (
                  <option key={o.offeringId} value={o.offeringId}>
                    {o.code} · {o.unit}
                  </option>
                ))
              )}
            </select>
          </Field>
        </div>

        {selectedContract && (
          <div className={styles.metaStrip} style={{ marginBottom: 'var(--space-3)' }}>
            <Badge
              label={`Hợp đồng: ${formatContractStatus(selectedContract.status)}`}
              tone={contractStatusTone(selectedContract.status)}
            />
            <Button
              tone="secondary"
              size="compact"
              onClick={() => setStationsReloadKey((k) => k + 1)}
              disabled={stationsLoading || !effectiveOfferingId}
            >
              Tải lại station
            </Button>
          </div>
        )}

        {stationsLoading || offeringsLoading ? (
          <Loading label="Đang tải cấu hình station…" />
        ) : stationsError ? (
          <Notice tone="error" title="Không tải được station">
            {stationsError}
          </Notice>
        ) : !selectedOffering ? (
          <Empty title="Chưa có offering dịch vụ dài hạn">
            <p className={styles.subtext}>
              Bổ sung offering nguồn Dịch vụ trên tàu trong hợp đồng dài hạn để cấu hình station.
            </p>
          </Empty>
        ) : stations.length === 0 ? (
          <Empty title="Chưa bố trí station nào cho offering này">
            <p className={styles.subtext}>
              Chọn tàu, khu vực dịch vụ và máy POS hoạt động bên dưới để khởi tạo station (expectedRevision = 0).
            </p>
          </Empty>
        ) : (
          <DataTable
            label="Danh sách station đã cấu hình"
            headers={['Tàu', 'Khu vực dịch vụ', 'Máy POS', 'Revision', 'Trạng thái sẵn sàng', '']}
            numericColumns={[3]}
          >
            {stations.map((station) => {
              const ship = shipMap.get(station.shipId)
              return (
                <tr key={station.stationId}>
                  <td>
                    <div className={styles.nameCell}>
                      <strong>{ship ? `${ship.name} (${ship.code})` : 'Chưa xác định tên tàu'}</strong>
                      <span className={styles.subtext}>Mã station: {station.stationId.slice(0, 8)}…</span>
                    </div>
                  </td>
                  <td>{stationReferences.key===stationsKey?stationReferences.areas.get(station.areaId)??'Chưa xác định khu vực':'Đang tải khu vực…'}<details><summary>Thông tin liên kết</summary><span className={styles.mono}>{station.areaId}</span></details></td>
                  <td>{stationReferences.key===stationsKey?stationReferences.terminals.get(station.terminalId)??'Chưa xác định máy POS':'Đang tải máy POS…'}<details><summary>Thông tin liên kết</summary><span className={styles.mono}>{station.terminalId}</span></details></td>
                  <td className={styles.numeric}>v{station.revision}</td>
                  <td>
                    {station.placementReady ? (
                      <Badge label="Sẵn sàng vận hành" tone="success" />
                    ) : (
                      <div className={styles.nameCell}>
                        <Badge label="Bố trí không còn hợp lệ" tone="error" />
                        <span className={styles.dangerText}>
                          POS có thể đã bị tắt, chuyển khu vực hoặc mất liên kết/quyền SERVICE_READ. Cần kiểm tra lại.
                        </span>
                      </div>
                    )}
                  </td>
                  <td>
                    {canUpdate && (
                      <ActionOverflowMenu label="Thao tác station" disabled={busy} items={[
                        { id: 'edit', label: 'Cập nhật station', onSelect: () => handleSelectShipForEdit(station.shipId) },
                        { id: 'remove', label: 'Gỡ station', danger: true, onSelect: () => { setSaveError(null); setRemoveTarget(station) } },
                      ]} />
                    )}
                  </td>
                </tr>
              )
            })}
          </DataTable>
        )}
      </Panel>

      {selectedOffering && canUpdate && (
        <Panel
          title="Cấu hình / cập nhật station theo tàu"
          subtitle="Station mới dùng expectedRevision = 0; station hiện hữu dùng revision mới nhất từ hệ thống."
        >
          {!canSaveStation && (
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <Notice tone="warning" title="Chưa thể lưu station">
                Cần hợp đồng đang hiệu lực (ACTIVE) và nhà cung cấp Đang hoạt động + Đã xác minh trước khi lưu cấu
                hình station.
              </Notice>
            </div>
          )}

          {saveError && (
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <Notice tone="error" title="Không thể lưu station">
                {saveError}
              </Notice>
            </div>
          )}

          {saveSuccess && (
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <Notice tone="success" title="Đã lưu station">
                {saveSuccess}
              </Notice>
            </div>
          )}

          {shipResourcesError && (
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <Notice tone="warning" title="Lưu ý dữ liệu tàu / POS">
                {shipResourcesError}
              </Notice>
            </div>
          )}

          <form onSubmit={handleSaveStation} style={{ display: 'grid', gap: 'var(--space-4)' }}>
            <div className={styles.formGrid}>
              <Field htmlFor="station-ship" label="Tàu áp dụng *">
                <select
                  id="station-ship"
                  className={controls.select}
                  value={selectedShipId}
                  disabled={!canSaveStation || busy}
                  onChange={(e) => handleSelectShipForEdit(e.target.value)}
                  required
                >
                  <option value="">— Chọn tàu —</option>
                  {allowedShips.map((ship) => {
                    const existing = stationByShipId.get(ship.id)
                    return (
                      <option key={ship.id} value={ship.id}>
                        {ship.name} ({ship.code}){existing ? ` · Đã có station (rev.${existing.revision})` : ' · Chưa bố trí'}
                      </option>
                    )
                  })}
                </select>
              </Field>

              <Field
                htmlFor="station-revision"
                label="Phiên bản đồng bộ (expectedRevision)"
                hint="Tự động đặt 0 cho station mới hoặc revision hiện hành của station đã có."
              >
                <input
                  id="station-revision"
                  className={controls.input}
                  value={String(expectedRevision)}
                  readOnly
                  aria-readonly="true"
                />
              </Field>

              <Field
                htmlFor="station-area"
                label="Khu vực dịch vụ thuộc mô hình READY *"
                hint={shipResourcesLoading ? 'Đang tải khu vực của tàu…' : 'Khu vực phải thuộc tàu đã chọn.'}
              >
                {areas.length > 0 ? (
                  <select
                    id="station-area"
                    className={controls.select}
                    value={areaId}
                    disabled={!canSaveStation || !selectedShipId || busy}
                    onChange={(e) => {
                      setAreaId(e.target.value)
                      setTerminalId('')
                    }}
                    required
                  >
                    <option value="">— Chọn khu vực dịch vụ —</option>
                    {areas.map((area) => (
                      <option key={area.id} value={area.id}>
                        {area.name ?? 'Khu vực chưa đặt tên'} · Boong {area.deckNumber} ({area.deckName})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="station-area"
                    className={controls.input}
                    placeholder="Chọn tàu để tải khu vực hoặc nhập UUID khu vực"
                    value={areaId}
                    disabled={!canSaveStation || !selectedShipId || busy}
                    onChange={(e) => setAreaId(e.target.value)}
                    required
                  />
                )}
              </Field>

              <Field
                htmlFor="station-pos"
                label="Máy POS tại khu vực *"
                hint="Yêu cầu POS đang bật tại đúng khu vực và có quyền SERVICE_READ."
              >
                {terminalsForSelectedArea.length > 0 ? (
                  <select
                    id="station-pos"
                    className={controls.select}
                    value={terminalId}
                    disabled={!canSaveStation || !selectedShipId || busy}
                    onChange={(e) => setTerminalId(e.target.value)}
                    required
                  >
                    <option value="">— Chọn máy POS —</option>
                    {terminalsForSelectedArea.map((pos) => {
                      const hasServiceRead = pos.permissions.includes('SERVICE_READ')
                      const readyFlag = pos.enabled && hasServiceRead
                      return (
                        <option key={pos.terminalId} value={pos.terminalId}>
                          {pos.name} ({pos.code}) · {readyFlag ? 'Đủ điều kiện' : !pos.enabled ? 'Đang tắt' : 'Thiếu SERVICE_READ'}
                        </option>
                      )
                    })}
                  </select>
                ) : (
                  <input
                    id="station-pos"
                    className={controls.input}
                    placeholder="Không thấy POS ở khu vực này — kiểm tra module POS hoặc nhập UUID POS"
                    value={terminalId}
                    disabled={!canSaveStation || !selectedShipId || busy}
                    onChange={(e) => setTerminalId(e.target.value)}
                    required
                  />
                )}
              </Field>
            </div>

            <div className={styles.actionRow}>
              <Button type="submit" busy={busy} disabled={!canSaveStation}>
                Lưu cấu hình station
              </Button>
            </div>
          </form>
        </Panel>
      )}
    </div>
  )
}
