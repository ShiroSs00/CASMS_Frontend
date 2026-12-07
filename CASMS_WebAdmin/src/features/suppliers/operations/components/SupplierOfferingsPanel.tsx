import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Badge, Button, DataTable, Empty, Field, Loading, Notice, Panel } from '@/shared/ui'
import controls from '@/shared/ui/Controls.module.css'
import {
  supplierV3Api,
  type ReferenceOption,
  type ShipAreaReference,
  type ShipReference,
} from '../api/supplier-v3-api'
import {
  contractStatusTone,
  COST_COMPONENT_LABELS,
  formatContractStatus,
  formatCostComponent,
  formatEngagement,
  formatIsoDate,
  formatMoney,
  formatSupplierV3Error,
  FULFILLMENT_MODE_LABELS,
  hasWorkforceCapability,
  OFFERING_SOURCE_LABELS,
  offeringSourceKind,
  WORKFORCE_POSITION_SUGGESTIONS,
  type FulfillmentMode,
  type OfferingSourceKind,
  type SupplierClassificationDto,
  type SupplierContractDto,
  type SupplierCostComponent,
  type SupplierCurrency,
  type SupplierOfferingCreateRequest,
  type SupplierOfferingDto,
} from '../model/supplier-v3'
import styles from './SupplierOperations.module.css'

type CatalogState = {
  loading: boolean
  error: string | null
  items: ReferenceOption[]
}

const initialCatalogState: CatalogState = { loading: false, error: null, items: [] }

export function SupplierOfferingsPanel({
  supplierId,
  classification,
  contracts,
  selectedContractId,
  onSelectContract,
  canUpdate,
  onOpenStations,
}: {
  supplierId: string
  classification: SupplierClassificationDto
  contracts: SupplierContractDto[]
  selectedContractId: string
  onSelectContract: (contractId: string) => void
  canUpdate: boolean
  onOpenStations: (contractId: string, offeringId: string) => void
}) {
  const effectiveContractId = useMemo(() => {
    if (selectedContractId && contracts.some((c) => c.contractId === selectedContractId)) {
      return selectedContractId
    }
    const draftFirst = contracts.find((c) => c.status === 'DRAFT')
    return draftFirst?.contractId ?? contracts[0]?.contractId ?? ''
  }, [contracts, selectedContractId])

  const selectedContract = useMemo(
    () => contracts.find((c) => c.contractId === effectiveContractId) ?? null,
    [contracts, effectiveContractId],
  )

  const [reloadKey, setReloadKey] = useState(0)
  const offeringsKey = effectiveContractId ? `${supplierId}|${effectiveContractId}|${reloadKey}` : ''
  const [offeringsState, setOfferingsState] = useState<{
    key: string
    items: SupplierOfferingDto[]
    error: string | null
  }>({ key: '', items: [], error: null })

  const [servicesCatalog, setServicesCatalog] = useState<CatalogState>(initialCatalogState)
  const [activitiesCatalog, setActivitiesCatalog] = useState<CatalogState>(initialCatalogState)
  const [excursionsCatalog, setExcursionsCatalog] = useState<CatalogState>(initialCatalogState)
  const [ships, setShips] = useState<ShipReference[]>([])
  const [areasState, setAreasState] = useState<{
    shipId: string
    items: ShipAreaReference[]
    error: string | null
  }>({ shipId: '', items: [], error: null })

  const [sourceKind, setSourceKind] = useState<OfferingSourceKind>('SERVICE')
  const [draft, setDraft] = useState({
    code: '',
    serviceId: '',
    activityId: '',
    excursionId: '',
    workforcePosition: '',
    unit: '',
    unitCost: '',
    currency: 'VND' as SupplierCurrency,
    costComponent: 'ALL_IN' as SupplierCostComponent,
    maxQuantity: '',
    shipId: '',
    areaId: '',
    terms: '',
    fulfillmentMode: 'SERVICE_ONLY' as FulfillmentMode,
    menuGoodsIncludedInContract: false,
  })
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null)
  const inFlight = useRef(false)

  useEffect(() => {
    if (!effectiveContractId) return
    const controller = new AbortController()
    void supplierV3Api
      .listOfferings(supplierId, effectiveContractId, controller.signal)
      .then((rows) => {
        if (controller.signal.aborted) return
        setOfferingsState({ key: offeringsKey, items: rows, error: null })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setOfferingsState({
          key: offeringsKey,
          items: [],
          error: formatSupplierV3Error(err, 'Không thể tải danh sách phạm vi cung ứng của hợp đồng.'),
        })
      })
    return () => controller.abort()
  }, [supplierId, effectiveContractId, offeringsKey])

  const loading = Boolean(effectiveContractId) && offeringsState.key !== offeringsKey
  const offerings = effectiveContractId && offeringsState.key === offeringsKey ? offeringsState.items : []
  const error = effectiveContractId && !loading ? offeringsState.error : null

  // Load reference catalogs independently so partial permission limitations do not block the workspace.
  useEffect(() => {
    const controller = new AbortController()
    void supplierV3Api
      .listServiceOptions(controller.signal)
      .then((items) => !controller.signal.aborted && setServicesCatalog({ loading: false, error: null, items }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setServicesCatalog({
          loading: false,
          error: formatSupplierV3Error(err, 'Chưa tải được danh mục dịch vụ.'),
          items: [],
        })
      })

    void supplierV3Api
      .listActivityCatalogOptions(controller.signal)
      .then((items) => !controller.signal.aborted && setActivitiesCatalog({ loading: false, error: null, items }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setActivitiesCatalog({
          loading: false,
          error: formatSupplierV3Error(err, 'Chưa tải được danh mục hoạt động.'),
          items: [],
        })
      })

    void supplierV3Api
      .listExcursionDefinitionOptions(supplierId, controller.signal)
      .then((items) => !controller.signal.aborted && setExcursionsCatalog({ loading: false, error: null, items }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setExcursionsCatalog({
          loading: false,
          error: formatSupplierV3Error(err, 'Chưa tải được danh mục tour trên bờ.'),
          items: [],
        })
      })

    void supplierV3Api
      .listShips(controller.signal)
      .then((items) => !controller.signal.aborted && setShips(items))
      .catch(() => {
        if (!controller.signal.aborted) setShips([])
      })

    return () => controller.abort()
  }, [supplierId])

  useEffect(() => {
    if (!draft.shipId) return
    const controller = new AbortController()
    const targetShipId = draft.shipId
    void supplierV3Api
      .listShipAreas(targetShipId, controller.signal)
      .then((areas) => {
        if (controller.signal.aborted) return
        setAreasState({ shipId: targetShipId, items: areas, error: null })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setAreasState({
          shipId: targetShipId,
          items: [],
          error: formatSupplierV3Error(err, 'Không tải được danh sách khu vực của tàu đã chọn.'),
        })
      })
    return () => controller.abort()
  }, [draft.shipId])

  const shipAreas = draft.shipId && areasState.shipId === draft.shipId ? areasState.items : []
  const areasError = draft.shipId && areasState.shipId === draft.shipId ? areasState.error : null

  const serviceNameMap = useMemo(() => new Map(servicesCatalog.items.map((i) => [i.id, i.label])), [servicesCatalog.items])
  const activityNameMap = useMemo(() => new Map(activitiesCatalog.items.map((i) => [i.id, i.label])), [activitiesCatalog.items])
  const excursionNameMap = useMemo(() => new Map(excursionsCatalog.items.map((i) => [i.id, i.label])), [excursionsCatalog.items])
  const shipNameMap = useMemo(() => new Map(ships.map((s) => [s.id, `${s.name} (${s.code})`])), [ships])

  const capabilityMatchesKind = (kind: OfferingSourceKind): boolean => {
    const caps = classification.capabilities
    if (kind === 'SERVICE') return caps.includes('ONBOARD_SERVICE')
    if (kind === 'ACTIVITY') return caps.includes('ONBOARD_ACTIVITY')
    if (kind === 'EXCURSION') return caps.includes('SHORE_TOUR')
    return hasWorkforceCapability(caps)
  }

  const resolveSourceLabel = (offering: SupplierOfferingDto): string => {
    if (offering.serviceId) return serviceNameMap.get(offering.serviceId) ?? offering.serviceId
    if (offering.activityId) return activityNameMap.get(offering.activityId) ?? offering.activityId
    if (offering.excursionId) return excursionNameMap.get(offering.excursionId) ?? offering.excursionId
    return offering.workforcePosition ?? '—'
  }

  const isDraftContract = selectedContract?.status === 'DRAFT'

  const handleCreateOffering = async (event: FormEvent) => {
    event.preventDefault()
    if (!canUpdate || !selectedContract || !isDraftContract || inFlight.current) return

    const unitCostNum = Number(draft.unitCost)
    if (!draft.code.trim() || !draft.unit.trim() || !Number.isFinite(unitCostNum) || unitCostNum < 0) {
      setSubmitError('Nhập mã offering, đơn vị tính và đơn giá không âm hợp lệ.')
      return
    }

    const maxQtyNum = draft.maxQuantity.trim() ? Number(draft.maxQuantity) : null
    if (maxQtyNum !== null && (!Number.isInteger(maxQtyNum) || maxQtyNum <= 0)) {
      setSubmitError('Số lượng tối đa phải là số nguyên dương.')
      return
    }

    if (draft.areaId && !draft.shipId) {
      setSubmitError('Cần chọn tàu trước khi giới hạn khu vực cung ứng.')
      return
    }

    const body: SupplierOfferingCreateRequest = {
      code: draft.code.trim(),
      unit: draft.unit.trim(),
      unitCost: unitCostNum,
      currency: draft.currency,
      costComponent: draft.costComponent,
      maxQuantity: maxQtyNum,
      shipId: draft.shipId || null,
      areaId: draft.areaId || null,
      terms: draft.terms.trim() || null,
    }

    if (sourceKind === 'SERVICE') {
      if (!draft.serviceId.trim()) {
        setSubmitError('Chọn dịch vụ trên tàu từ danh mục.')
        return
      }
      body.serviceId = draft.serviceId.trim()
      body.fulfillmentMode = draft.fulfillmentMode
      if (draft.fulfillmentMode === 'MENU_ONLY' || draft.fulfillmentMode === 'HYBRID') {
        body.menuGoodsIncludedInContract = draft.menuGoodsIncludedInContract
      }
    } else if (sourceKind === 'ACTIVITY') {
      if (!draft.activityId.trim()) {
        setSubmitError('Chọn hoạt động trên tàu từ danh mục.')
        return
      }
      body.activityId = draft.activityId.trim()
    } else if (sourceKind === 'EXCURSION') {
      if (!draft.excursionId.trim()) {
        setSubmitError('Chọn tour trên bờ từ danh mục.')
        return
      }
      body.excursionId = draft.excursionId.trim()
    } else {
      if (!draft.workforcePosition.trim()) {
        setSubmitError('Nhập hoặc chọn chức danh nhân sự cung ứng.')
        return
      }
      body.workforcePosition = draft.workforcePosition.trim()
    }

    setSubmitError(null)
    setSubmitSuccess(null)
    setBusy(true)
    inFlight.current = true
    try {
      const created = await supplierV3Api.createOffering(supplierId, selectedContract.contractId, body)
      const latest = await supplierV3Api.listOfferings(supplierId, selectedContract.contractId)
      setOfferingsState({ key: offeringsKey, items: latest, error: null })
      setDraft({
        code: '',
        serviceId: '',
        activityId: '',
        excursionId: '',
        workforcePosition: '',
        unit: '',
        unitCost: '',
        currency: 'VND',
        costComponent: 'ALL_IN',
        maxQuantity: '',
        shipId: '',
        areaId: '',
        terms: '',
        fulfillmentMode: 'SERVICE_ONLY',
        menuGoodsIncludedInContract: false,
      })
      setSubmitSuccess(`Đã thêm phạm vi cung ứng ${created.code} vào hợp đồng ${selectedContract.code}.`)
    } catch (err: unknown) {
      setSubmitError(formatSupplierV3Error(err, 'Không thể thêm phạm vi cung ứng vào hợp đồng.'))
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }

  if (contracts.length === 0) {
    return (
      <div className={styles.tabPanel}>
        <Panel title="Offering và phạm vi cung ứng">
          <Empty title="Chưa có hợp đồng để khai báo offering">
            <p className={styles.subtext}>
              Tạo hợp đồng bản nháp ở tab Hợp đồng cung ứng trước khi bổ sung phạm vi cung ứng.
            </p>
          </Empty>
        </Panel>
      </div>
    )
  }

  return (
    <div className={styles.tabPanel}>
      <Panel
        title="Danh sách offering theo hợp đồng"
        subtitle="Mỗi offering gắn chính xác một nguồn cung ứng (dịch vụ, hoạt động, tour bờ hoặc chức danh nhân sự) cùng đơn giá và thành phần giá vốn."
      >
        <div className={styles.selectorBar} style={{ marginBottom: 'var(--space-4)' }}>
          <Field htmlFor="offerings-contract-select" label="Hợp đồng đang xem">
            <select
              id="offerings-contract-select"
              className={controls.select}
              value={effectiveContractId}
              onChange={(e) => {
                setSubmitError(null)
                setSubmitSuccess(null)
                onSelectContract(e.target.value)
              }}
            >
              {contracts.map((c) => (
                <option key={c.contractId} value={c.contractId}>
                  {c.code} · v{c.version} · {formatContractStatus(c.status)} ({formatIsoDate(c.validFrom)} –{' '}
                  {formatIsoDate(c.validTo)})
                </option>
              ))}
            </select>
          </Field>

          {selectedContract && (
            <div className={styles.metaStrip} style={{ paddingBottom: '10px' }}>
              <Badge
                label={formatContractStatus(selectedContract.status)}
                tone={contractStatusTone(selectedContract.status)}
              />
              <Badge
                label={formatEngagement(selectedContract.engagementType)}
                tone={selectedContract.engagementType ? 'info' : 'warning'}
              />
              <Button tone="secondary" size="compact" onClick={() => setReloadKey((k) => k + 1)} disabled={loading}>
                Tải lại offering
              </Button>
            </div>
          )}
        </div>

        {loading ? (
          <Loading label="Đang tải danh sách offering…" />
        ) : error ? (
          <Notice tone="error" title="Không tải được offering">
            <p>{error}</p>
            <Button tone="secondary" size="compact" onClick={() => setReloadKey((k) => k + 1)}>
              Thử lại
            </Button>
          </Notice>
        ) : offerings.length === 0 ? (
          <Empty title="Hợp đồng chưa có phạm vi cung ứng (offering)">
            <p className={styles.subtext}>
              {isDraftContract
                ? 'Hợp đồng bản nháp cần ít nhất một offering phù hợp với năng lực nhà cung cấp trước khi kích hoạt.'
                : 'Không có offering nào được ghi nhận trên phiên bản hợp đồng này.'}
            </p>
          </Empty>
        ) : (
          <DataTable
            label="Danh sách offering của hợp đồng"
            headers={[
              'Mã offering',
              'Loại nguồn',
              'Đối tượng cung ứng',
              'Đơn vị',
              'Đơn giá',
              'Thành phần chi phí',
              'Giới hạn SL',
              'Phạm vi tàu / khu vực',
              '',
            ]}
            numericColumns={[4, 6]}
          >
            {offerings.map((offering) => {
              const kind = offeringSourceKind(offering)
              const stationEligible =
                selectedContract?.engagementType === 'LONG_TERM' && Boolean(offering.serviceId)
              return (
                <tr key={offering.offeringId}>
                  <td className={styles.mono}>{offering.code}</td>
                  <td>
                    <Badge label={OFFERING_SOURCE_LABELS[kind]} tone="info" />
                  </td>
                  <td>
                    <div className={styles.nameCell}>
                      <span>{resolveSourceLabel(offering)}</span>
                      {offering.terms && <span className={styles.subtext}>{offering.terms}</span>}
                    </div>
                  </td>
                  <td>{offering.unit}</td>
                  <td className={styles.numeric}>{formatMoney(offering.unitCost, offering.currency)}</td>
                  <td>
                    <Badge
                      label={formatCostComponent(offering.costComponent)}
                      tone={offering.costComponent ? 'neutral' : 'warning'}
                    />
                  </td>
                  <td className={styles.numeric}>{offering.maxQuantity ?? 'Không giới hạn'}</td>
                  <td>
                    {offering.shipId ? (
                      <div className={styles.nameCell}>
                        <span>{shipNameMap.get(offering.shipId) ?? offering.shipId}</span>
                        {offering.areaId && <span className={styles.subtext}>Khu vực: {offering.areaId}</span>}
                      </div>
                    ) : (
                      <span className={styles.subtext}>Áp dụng toàn đội tàu</span>
                    )}
                  </td>
                  <td>
                    {stationEligible && selectedContract && (
                      <Button
                        tone="secondary"
                        size="compact"
                        onClick={() => onOpenStations(selectedContract.contractId, offering.offeringId)}
                      >
                        Cấu hình station
                      </Button>
                    )}
                  </td>
                </tr>
              )
            })}
          </DataTable>
        )}
      </Panel>

      {canUpdate && selectedContract && isDraftContract ? (
        <Panel
          title={`Thêm offering vào hợp đồng nháp ${selectedContract.code} (v${selectedContract.version})`}
          subtitle="Chọn chính xác một nguồn cung ứng khớp với năng lực đã phân loại của nhà cung cấp."
        >
          {submitError && (
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <Notice tone="error" title="Không thể thêm offering">
                {submitError}
              </Notice>
            </div>
          )}
          {submitSuccess && (
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <Notice tone="success" title="Đã thêm offering">
                {submitSuccess}
              </Notice>
            </div>
          )}

          <form onSubmit={handleCreateOffering} style={{ display: 'grid', gap: 'var(--space-4)' }}>
            <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'grid', gap: 'var(--space-2)' }}>
              <legend style={{ fontWeight: 600, fontSize: 'var(--text-sm)', color: 'var(--fg)' }}>
                Chọn duy nhất một loại nguồn cung ứng *
              </legend>
              <div className={styles.choiceGrid}>
                {(['SERVICE', 'ACTIVITY', 'EXCURSION', 'WORKFORCE'] as const).map((kind) => {
                  const matched = capabilityMatchesKind(kind)
                  const selected = sourceKind === kind
                  return (
                    <label
                      key={kind}
                      className={`${styles.choiceOption} ${selected ? styles.choiceOptionSelected : ''}`.trim()}
                    >
                      <input
                        type="radio"
                        name="offering-source-kind"
                        checked={selected}
                        onChange={() => {
                          setSourceKind(kind)
                          setSubmitError(null)
                        }}
                      />
                      <span className={styles.choiceLabel}>
                        <span className={styles.choiceTitle}>{OFFERING_SOURCE_LABELS[kind]}</span>
                        <span className={matched ? styles.choiceDesc : styles.warningText}>
                          {matched
                            ? 'Khớp năng lực hiện tại của nhà cung cấp'
                            : 'Nhà cung cấp chưa có năng lực tương ứng (cần phân loại trước)'}
                        </span>
                      </span>
                    </label>
                  )
                })}
              </div>
            </fieldset>

            <div className={styles.formGrid}>
              <Field htmlFor="offering-code" label="Mã offering *" hint="Ví dụ: OFF-SPA-01 (duy nhất trong hợp đồng)">
                <input
                  id="offering-code"
                  className={controls.input}
                  maxLength={80}
                  value={draft.code}
                  onChange={(e) => setDraft((d) => ({ ...d, code: e.target.value }))}
                  required
                />
              </Field>

              {sourceKind === 'SERVICE' && (
                <Field
                  htmlFor="offering-service"
                  label="Dịch vụ trên tàu *"
                  error={servicesCatalog.error ?? undefined}
                >
                  {servicesCatalog.items.length > 0 ? (
                    <select
                      id="offering-service"
                      className={controls.select}
                      value={draft.serviceId}
                      onChange={(e) => setDraft((d) => ({ ...d, serviceId: e.target.value }))}
                      required
                    >
                      <option value="">— Chọn dịch vụ —</option>
                      {servicesCatalog.items.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="offering-service"
                      className={controls.input}
                      placeholder="Nhập UUID dịch vụ (nếu chưa tải được danh mục)"
                      value={draft.serviceId}
                      onChange={(e) => setDraft((d) => ({ ...d, serviceId: e.target.value }))}
                      required
                    />
                  )}
                </Field>
              )}

              {sourceKind === 'ACTIVITY' && (
                <Field
                  htmlFor="offering-activity"
                  label="Hoạt động trên tàu *"
                  error={activitiesCatalog.error ?? undefined}
                >
                  {activitiesCatalog.items.length > 0 ? (
                    <select
                      id="offering-activity"
                      className={controls.select}
                      value={draft.activityId}
                      onChange={(e) => setDraft((d) => ({ ...d, activityId: e.target.value }))}
                      required
                    >
                      <option value="">— Chọn hoạt động mẫu —</option>
                      {activitiesCatalog.items.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="offering-activity"
                      className={controls.input}
                      placeholder="Nhập UUID hoạt động mẫu"
                      value={draft.activityId}
                      onChange={(e) => setDraft((d) => ({ ...d, activityId: e.target.value }))}
                      required
                    />
                  )}
                </Field>
              )}

              {sourceKind === 'EXCURSION' && (
                <Field
                  htmlFor="offering-excursion"
                  label="Tour trên bờ *"
                  error={excursionsCatalog.error ?? undefined}
                >
                  {excursionsCatalog.items.length > 0 ? (
                    <select
                      id="offering-excursion"
                      className={controls.select}
                      value={draft.excursionId}
                      onChange={(e) => setDraft((d) => ({ ...d, excursionId: e.target.value }))}
                      required
                    >
                      <option value="">— Chọn danh mục tour trên bờ —</option>
                      {excursionsCatalog.items.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="offering-excursion"
                      className={controls.input}
                      placeholder="Nhập UUID danh mục tour trên bờ"
                      value={draft.excursionId}
                      onChange={(e) => setDraft((d) => ({ ...d, excursionId: e.target.value }))}
                      required
                    />
                  )}
                </Field>
              )}

              {sourceKind === 'WORKFORCE' && (
                <Field
                  htmlFor="offering-workforce-position"
                  label="Chức danh nhân sự *"
                  hint="Chọn hoặc nhập mã chức danh (ví dụ: CAPTAIN, HOUSEKEEPER, SHIP_CREW)"
                >
                  <input
                    id="offering-workforce-position"
                    list="ops-workforce-position-options"
                    className={controls.input}
                    maxLength={150}
                    value={draft.workforcePosition}
                    onChange={(e) => setDraft((d) => ({ ...d, workforcePosition: e.target.value }))}
                    required
                  />
                  <datalist id="ops-workforce-position-options">
                    {WORKFORCE_POSITION_SUGGESTIONS.map((item) => (
                      <option key={item.code} value={item.code}>
                        {item.label}
                      </option>
                    ))}
                  </datalist>
                </Field>
              )}

              {sourceKind === 'SERVICE' && (
                <>
                  <Field htmlFor="offering-fulfillment-mode" label="Hình thức cung ứng dịch vụ">
                    <select
                      id="offering-fulfillment-mode"
                      className={controls.select}
                      value={draft.fulfillmentMode}
                      onChange={(e) => setDraft((d) => ({ ...d, fulfillmentMode: e.target.value as FulfillmentMode }))}
                    >
                      {(Object.entries(FULFILLMENT_MODE_LABELS) as [FulfillmentMode, string][]).map(([mode, label]) => (
                        <option key={mode} value={mode}>{label}</option>
                      ))}
                    </select>
                  </Field>
                  {(draft.fulfillmentMode === 'MENU_ONLY' || draft.fulfillmentMode === 'HYBRID') && (
                    <Field htmlFor="offering-menu-goods-included" label="Nguyên vật liệu thực đơn trong hợp đồng">
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                        <input
                          id="offering-menu-goods-included"
                          type="checkbox"
                          checked={draft.menuGoodsIncludedInContract}
                          onChange={(e) => setDraft((d) => ({ ...d, menuGoodsIncludedInContract: e.target.checked }))}
                        />
                        <span>Chi phí nguyên vật liệu thực đơn đã bao gồm trong hợp đồng</span>
                      </label>
                    </Field>
                  )}
                </>
              )}

              <Field htmlFor="offering-unit" label="Đơn vị tính *" hint="Ví dụ: SESSION, DAY, TRIP, GUEST">
                <input
                  id="offering-unit"
                  className={controls.input}
                  maxLength={30}
                  value={draft.unit}
                  onChange={(e) => setDraft((d) => ({ ...d, unit: e.target.value }))}
                  required
                />
              </Field>

              <Field htmlFor="offering-cost" label="Đơn giá vốn *">
                <input
                  id="offering-cost"
                  type="number"
                  min={0}
                  step="any"
                  className={controls.input}
                  value={draft.unitCost}
                  onChange={(e) => setDraft((d) => ({ ...d, unitCost: e.target.value }))}
                  required
                />
              </Field>

              <Field htmlFor="offering-currency" label="Tiền tệ *">
                <select
                  id="offering-currency"
                  className={controls.select}
                  value={draft.currency}
                  onChange={(e) => setDraft((d) => ({ ...d, currency: e.target.value as SupplierCurrency }))}
                >
                  <option value="VND">VND</option>
                  <option value="USD">USD</option>
                </select>
              </Field>

              <Field htmlFor="offering-cost-component" label="Thành phần chi phí *">
                <select
                  id="offering-cost-component"
                  className={controls.select}
                  value={draft.costComponent}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, costComponent: e.target.value as SupplierCostComponent }))
                  }
                >
                  <option value="ALL_IN">{COST_COMPONENT_LABELS.ALL_IN}</option>
                  <option value="DIRECT_NON_LABOR">{COST_COMPONENT_LABELS.DIRECT_NON_LABOR}</option>
                </select>
              </Field>

              <Field htmlFor="offering-max-qty" label="Số lượng tối đa (tùy chọn)">
                <input
                  id="offering-max-qty"
                  type="number"
                  min={1}
                  step={1}
                  className={controls.input}
                  value={draft.maxQuantity}
                  onChange={(e) => setDraft((d) => ({ ...d, maxQuantity: e.target.value }))}
                />
              </Field>

              <Field htmlFor="offering-ship" label="Giới hạn tàu áp dụng (tùy chọn)">
                <select
                  id="offering-ship"
                  className={controls.select}
                  value={draft.shipId}
                  onChange={(e) => setDraft((d) => ({ ...d, shipId: e.target.value, areaId: '' }))}
                >
                  <option value="">Áp dụng mọi tàu</option>
                  {ships.map((ship) => (
                    <option key={ship.id} value={ship.id}>
                      {ship.name} ({ship.code})
                    </option>
                  ))}
                </select>
              </Field>

              <Field
                htmlFor="offering-area"
                label="Giới hạn khu vực trên tàu (tùy chọn)"
                error={areasError ?? undefined}
                hint={draft.shipId ? 'Chỉ chọn khu vực thuộc tàu đã chọn.' : 'Chọn tàu trước để lọc khu vực.'}
              >
                <select
                  id="offering-area"
                  className={controls.select}
                  value={draft.areaId}
                  disabled={!draft.shipId}
                  onChange={(e) => setDraft((d) => ({ ...d, areaId: e.target.value }))}
                >
                  <option value="">Không giới hạn khu vực</option>
                  {shipAreas.map((area) => (
                    <option key={area.id} value={area.id}>
                      {area.name ?? 'Khu vực chưa đặt tên'} · Boong {area.deckNumber} ({area.deckName})
                    </option>
                  ))}
                </select>
              </Field>

              <div className={styles.fullSpan}>
                <Field htmlFor="offering-terms" label="Điều khoản riêng của offering (tùy chọn)">
                  <textarea
                    id="offering-terms"
                    className={controls.textarea}
                    rows={3}
                    value={draft.terms}
                    onChange={(e) => setDraft((d) => ({ ...d, terms: e.target.value }))}
                  />
                </Field>
              </div>
            </div>

            <div className={styles.actionRow}>
              <Button type="submit" busy={busy}>
                Thêm phạm vi cung ứng
              </Button>
            </div>
          </form>
        </Panel>
      ) : selectedContract && !isDraftContract ? (
        <Notice tone="info" title="Hợp đồng đã chốt phạm vi">
          Hợp đồng {selectedContract.code} (v{selectedContract.version}) đang ở trạng thái{' '}
          <strong>{formatContractStatus(selectedContract.status)}</strong>. Chỉ có thể bổ sung offering trên phiên bản
          Bản nháp.
        </Notice>
      ) : null}
    </div>
  )
}
