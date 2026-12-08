import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { useSupplierReferenceOptions } from '../model/useSupplierReferenceOptions'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ActionOverflowMenu, Modal, useUnsavedFormGuard, Badge, Button, DataTable, Empty, Field, Loading, Notice, Panel } from '@/shared/ui'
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
  eligibleOfferingKinds,
  formatContractStatus,
  formatCostComponent,
  formatEngagement,
  formatIsoDate,
  formatMoney,
  formatOfferingUnit,
  formatSupplierV3Error,
  FULFILLMENT_MODE_LABELS,
  OFFERING_SOURCE_LABELS,
  offeringSourceKind,
  shortOfferingUnitLabel,
  suggestCompatibleOfferingUnit,
  SUPPLIER_V3_ERROR_MESSAGES,
  supportsOnboardAreaRestriction,
  transitionOfferingDraftKind,
  supplierPositionOptions, WORKFORCE_POSITION_LABELS,
  type FulfillmentMode,
  type OfferingDraftState,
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
  onChanged,
}: {
  supplierId: string
  classification: SupplierClassificationDto
  contracts: SupplierContractDto[]
  selectedContractId: string
  onSelectContract: (contractId: string) => void
  canUpdate: boolean
  onChanged?: () => void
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

  const references = useSupplierReferenceOptions()
  const positionOptions = supplierPositionOptions(references.data, classification.capabilities)
  const [editTarget, setEditTarget] = useState<SupplierOfferingDto | null>(null)
  const [removeTarget, setRemoveTarget] = useState<{ offering: SupplierOfferingDto; retire: boolean } | null>(null)
  const [retireReason, setRetireReason] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [searchTerm, setSearchTerm] = useState('')
  const [kindFilter, setKindFilter] = useState<OfferingSourceKind | 'ALL'>('ALL')
  const [detailOffering, setDetailOffering] = useState<SupplierOfferingDto | null>(null)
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

  const eligibleKinds = useMemo(
    () => eligibleOfferingKinds(classification.capabilities),
    [classification.capabilities],
  )
  const [selectedKind, setSelectedKind] = useState<OfferingSourceKind | null>(null)
  const sourceKind: OfferingSourceKind | null =
    selectedKind && eligibleKinds.includes(selectedKind) ? selectedKind : (eligibleKinds[0] ?? null)
  const [draft, setDraft] = useState<OfferingDraftState>({
    code: '',
    serviceId: '',
    activityId: '',
    excursionId: '',
    workforcePosition: '',
    unit: '',
    customUnit: '',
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
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null)
  const [unknownOutcome, setUnknownOutcome] = useState(false)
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

  const resolveSourceDisplay = (offering: SupplierOfferingDto): { primary: string; referenceId?: string } => {
    if (offering.serviceId) {
      const name = serviceNameMap.get(offering.serviceId)
      return name ? { primary: name } : { primary: 'Chưa xác định tên nguồn cung', referenceId: offering.serviceId }
    }
    if (offering.activityId) {
      const name = activityNameMap.get(offering.activityId)
      return name ? { primary: name } : { primary: 'Chưa xác định tên nguồn cung', referenceId: offering.activityId }
    }
    if (offering.excursionId) {
      const name = excursionNameMap.get(offering.excursionId)
      return name ? { primary: name } : { primary: 'Chưa xác định tên nguồn cung', referenceId: offering.excursionId }
    }
    return { primary: WORKFORCE_POSITION_LABELS[offering.workforcePosition ?? ''] ?? 'Chức danh chưa xác định' }
  }

  const isDraftContract = selectedContract?.status === 'DRAFT'
  const showAreaRestriction = sourceKind ? supportsOnboardAreaRestriction(sourceKind) : false
  const unitOptions = (references.data?.units ?? []).map(code => ({ code, label: shortOfferingUnitLabel(code) ?? code, hint: undefined as string | undefined }))
  const effectiveUnit = draft.unit.trim()
  const activeUnitShort = shortOfferingUnitLabel(effectiveUnit)

  const handleCreateOffering = async (event: FormEvent) => {
    event.preventDefault()
    if (!canUpdate || !selectedContract || !isDraftContract || !sourceKind || inFlight.current || unknownOutcome) return

    if (!eligibleKinds.includes(sourceKind)) {
      setSubmitError(SUPPLIER_V3_ERROR_MESSAGES.SUPPLIER_OFFERING_SCOPE_INVALID)
      return
    }

    if (!references.data?.units.includes(draft.unit) || (sourceKind === 'WORKFORCE' && !positionOptions.includes(draft.workforcePosition))) {
      setSubmitError('Chọn đơn vị và chức danh được máy chủ hỗ trợ. Giá trị cũ không được tự động thay thế.')
      return
    }
    const unitCostNum = Number(draft.unitCost)
    if (!draft.code.trim() || !effectiveUnit || !draft.unitCost.trim() || !Number.isFinite(unitCostNum) || unitCostNum < 0) {
      setSubmitError('Nhập mã phạm vi cung ứng, đơn vị tính và đơn giá không âm hợp lệ.')
      return
    }

    const maxQtyNum = draft.maxQuantity.trim() ? Number(draft.maxQuantity) : null
    if (maxQtyNum !== null && (!Number.isInteger(maxQtyNum) || maxQtyNum <= 0)) {
      setSubmitError('Số lượng tối đa phải là số nguyên dương.')
      return
    }

    if (showAreaRestriction && draft.areaId && !draft.shipId) {
      setSubmitError('Cần chọn tàu trước khi giới hạn khu vực cung ứng.')
      return
    }

    const body: SupplierOfferingCreateRequest = {
      code: draft.code.trim(),
      unit: effectiveUnit,
      unitCost: unitCostNum,
      currency: draft.currency,
      costComponent: draft.costComponent,
      maxQuantity: maxQtyNum,
      shipId: draft.shipId || null,
      areaId: showAreaRestriction ? (draft.areaId || null) : null,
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
      body.fulfillmentMode = draft.fulfillmentMode
      body.menuGoodsIncludedInContract = draft.fulfillmentMode !== 'SERVICE_ONLY' && draft.menuGoodsIncludedInContract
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
      const created = await (editTarget ? supplierV3Api.updateOffering(supplierId, selectedContract.contractId, editTarget.offeringId, body) : supplierV3Api.createOffering(supplierId, selectedContract.contractId, body))
      setEditTarget(null)
      onChanged?.()
      const latest = await supplierV3Api.listOfferings(supplierId, selectedContract.contractId)
      setOfferingsState({ key: offeringsKey, items: latest, error: null })
      setDraft({
        code: '',
        serviceId: '',
        activityId: '',
        excursionId: '',
        workforcePosition: '',
        unit: '',
        customUnit: '',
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
      setSubmitSuccess(`Đã ${editTarget ? 'cập nhật' : 'thêm'} phạm vi cung ứng ${created.code} vào hợp đồng ${selectedContract.code}.`)
    } catch (err: unknown) {
      if (mutationOutcomeUnknown(err)) setUnknownOutcome(true)
      setSubmitError(formatSupplierV3Error(err, 'Không thể thêm phạm vi cung ứng vào hợp đồng.'))
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }

  const handleRemove = async () => {
    if (!canUpdate || !removeTarget || !selectedContract || inFlight.current || unknownOutcome) return
    inFlight.current = true; setBusy(true); setSubmitError(null)
    try {
      const target = removeTarget.offering
      if (removeTarget.retire) await supplierV3Api.retireOffering(supplierId, selectedContract.contractId, target.offeringId, retireReason)
      else await supplierV3Api.deleteOffering(supplierId, selectedContract.contractId, target.offeringId)
      setRemoveTarget(null); setDetailOffering(null); setReloadKey(k => k + 1); onChanged?.()
    } catch (error: unknown) { if (mutationOutcomeUnknown(error)) setUnknownOutcome(true); setSubmitError(formatSupplierV3Error(error, 'Không thể cập nhật mục cung ứng.')) }
    finally { inFlight.current = false; setBusy(false) }
  }

  const guard = useUnsavedFormGuard(Boolean(draft.code || draft.unitCost || editTarget), busy)

  if (contracts.length === 0) {
    return (
      <div className={styles.tabPanel}>
      {unknownOutcome && <Notice tone="warning" title="Chưa xác định kết quả lưu">Yêu cầu có thể đã được máy chủ xử lý. Không gửi lại thao tác này. Tải lại dữ liệu và đối chiếu trước khi tiếp tục.</Notice>}
        <Panel title="Danh mục cung ứng">
          <Empty title="Chưa có hợp đồng để khai báo mục cung ứng">
            <p className={styles.subtext}>
              Tạo hợp đồng bản nháp ở tab Hợp đồng cung ứng trước khi bổ sung mục cung ứng.
            </p>
          </Empty>
        </Panel>
      </div>
    )
  }

  const normalizedSearch = searchTerm.trim().toLowerCase()
  const filteredOfferings = offerings.filter((item) => {
    const kind = offeringSourceKind(item)
    if (kindFilter !== 'ALL' && kind !== kindFilter) return false
    if (!normalizedSearch) return true
    const display = resolveSourceDisplay(item)
    return (
      display.primary.toLowerCase().includes(normalizedSearch)
      || item.code.toLowerCase().includes(normalizedSearch)
      || (item.terms ?? '').toLowerCase().includes(normalizedSearch)
    )
  })

  return (
    <div className={styles.tabPanel}>
      {guard.prompt}
      {removeTarget && <Modal title={`${removeTarget.retire ? 'Ngừng cung ứng' : 'Xóa'} ${removeTarget.offering.code}?`} busy={busy} onClose={() => setRemoveTarget(null)}>
        <p>{removeTarget.retire ? 'Mục này sẽ không còn xuất hiện trong lựa chọn mới. Lịch sử phân công được giữ lại.' : 'Chỉ xóa mục thuộc hợp đồng nháp chưa được sử dụng. Thao tác này không thể hoàn tác.'}</p>
        {removeTarget.retire && <Field label="Lý do ngừng cung ứng" htmlFor="retire-reason"><textarea id="retire-reason" className={controls.textarea} value={retireReason} onChange={e => setRetireReason(e.target.value)} /></Field>}
        {submitError && <Notice tone="error" title="Chưa thể cập nhật">{submitError}</Notice>}
        <div className={styles.actionRowEnd}><Button tone="secondary" disabled={busy} onClick={() => setRemoveTarget(null)}>Hủy</Button><Button tone="danger" busy={busy} onClick={() => void handleRemove()}>{removeTarget.retire ? 'Ngừng cung ứng' : 'Xóa mục cung ứng'}</Button></div>
      </Modal>}
      <Panel
        title="Danh mục cung ứng"
        subtitle={`Các mục cung ứng thuộc hợp đồng của ${classification.supplierName}.`}
      >
        <div className={styles.catalogToolbar}>
          <Field htmlFor="offerings-contract-select" label="Hợp đồng đang xem">
            <select
              disabled={busy || unknownOutcome}
              id="offerings-contract-select"
              className={controls.select}
              value={effectiveContractId}
              onChange={(e) => {
                if ((draft.code || draft.unitCost || editTarget) && !window.confirm('Bỏ các thay đổi chưa lưu?')) return
                setEditTarget(null)
                setSubmitError(null)
                setSubmitSuccess(null)
                setDetailOffering(null)
                onSelectContract(e.target.value)
              }}
            >
              {contracts.map((c) => (
                <option key={c.contractId} value={c.contractId}>
                  {c.code} · v{c.version} ({formatIsoDate(c.validFrom)} – {formatIsoDate(c.validTo)})
                </option>
              ))}
            </select>
          </Field>

          <Field htmlFor="catalog-search" label="Tìm mục cung ứng">
            <input
              id="catalog-search"
              type="search"
              className={controls.input}
              placeholder="Tên hoặc mã cung ứng…"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </Field>

          {eligibleKinds.length > 1 ? (
            <Field htmlFor="catalog-kind-filter" label="Loại nguồn">
              <select
                id="catalog-kind-filter"
                className={controls.select}
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value as OfferingSourceKind | 'ALL')}
              >
                <option value="ALL">Tất cả năng lực phù hợp</option>
                {eligibleKinds.map((kind) => (
                  <option key={kind} value={kind}>{OFFERING_SOURCE_LABELS[kind]}</option>
                ))}
              </select>
            </Field>
          ) : (
            <div />
          )}

          <div style={{ paddingBottom: '2px' }}>
            <Button tone="secondary" size="compact" autoWidth onClick={() => setReloadKey((k) => k + 1)} disabled={loading}>
              Làm mới
            </Button>
          </div>
        </div>

        {selectedContract && (
          <div className={styles.catalogContextStrip}>
            <strong className={styles.mono}>{selectedContract.code} · v{selectedContract.version}</strong>
            <span>·</span>
            <span>{formatIsoDate(selectedContract.validFrom)} – {formatIsoDate(selectedContract.validTo)}</span>
            <Badge
              label={formatContractStatus(selectedContract.status)}
              tone={contractStatusTone(selectedContract.status)}
            />
            <Badge
              label={formatEngagement(selectedContract.engagementType)}
              tone={selectedContract.engagementType ? 'info' : 'warning'}
            />
          </div>
        )}

        {selectedContract && !isDraftContract && (
          <div style={{ marginBottom: 'var(--space-4)' }}>
            <Notice tone="info" title="Hợp đồng ở chế độ chỉ đọc">
              Hợp đồng {selectedContract.code} (v{selectedContract.version}) đã ban hành ({formatContractStatus(selectedContract.status)}) nên không thể thêm hoặc sửa mục cung ứng. Hãy tạo phiên bản gia hạn mới trong tab Hợp đồng nếu cần thay đổi.
            </Notice>
          </div>
        )}

        {loading ? (
          <Loading label="Đang tải danh mục cung ứng…" />
        ) : error ? (
          <Notice tone="error" title="Không tải được danh mục cung ứng">
            <p>{error}</p>
            <Button tone="secondary" size="compact" onClick={() => setReloadKey((k) => k + 1)}>
              Thử lại
            </Button>
          </Notice>
        ) : offerings.length === 0 ? (
          <Empty title="Hợp đồng chưa có mục cung ứng">
            <p className={styles.subtext}>
              {isDraftContract
                ? 'Hợp đồng bản nháp cần ít nhất một mục cung ứng phù hợp với năng lực nhà cung cấp trước khi kích hoạt.'
                : 'Không có mục cung ứng nào được ghi nhận trên phiên bản hợp đồng này.'}
            </p>
          </Empty>
        ) : filteredOfferings.length === 0 ? (
          <Empty title="Không tìm thấy mục cung ứng phù hợp">
            <p className={styles.subtext}>Thử từ khóa khác hoặc đặt lại bộ lọc tìm kiếm.</p>
            <Button tone="secondary" size="compact" autoWidth onClick={() => { setSearchTerm(''); setKindFilter('ALL') }}>
              Đặt lại bộ lọc
            </Button>
          </Empty>
        ) : (
          <DataTable
            label="Danh mục cung ứng của hợp đồng"
            headers={[
              'Tên cung ứng',
              'Mã cung ứng',
              'Loại',
              'Đơn vị',
              'Đơn giá',
              'Hạn mức cung ứng',
              'Trạng thái',
              'Thao tác',
            ]}
            numericColumns={[4, 5]}
          >
            {filteredOfferings.map((offering) => {
              const kind = offeringSourceKind(offering)
              const sourceDisplay = resolveSourceDisplay(offering)
              return (
                <tr key={offering.offeringId}>
                  <th scope="row">
                    <button
                      type="button"
                      className={styles.identityPrimary}
                      style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', cursor: 'pointer' }}
                      onClick={() => setDetailOffering(offering)}
                    >
                      {sourceDisplay.primary}
                    </button>
                  </th>
                  <td className={styles.mono}>{offering.code}</td>
                  <td>
                    <Badge label={OFFERING_SOURCE_LABELS[kind]} tone="info" />
                  </td>
                  <td>{shortOfferingUnitLabel(offering.unit)}</td>
                  <td className={styles.numeric}>{formatMoney(offering.unitCost, offering.currency)}</td>
                  <td className={styles.numeric}>{offering.maxQuantity ?? 'Không giới hạn'}</td>
                  <td>
                    <Badge
                      label={selectedContract ? formatContractStatus(selectedContract.status) : 'Đang áp dụng'}
                      tone={selectedContract ? contractStatusTone(selectedContract.status) : 'neutral'}
                    />
                  </td>
                  <td>
                    <ActionOverflowMenu label={`Thao tác ${offering.code}`} disabled={busy} items={[
                      { id: 'detail', label: 'Chi tiết', onSelect: () => setDetailOffering(offering) },
                      ...(canUpdate && isDraftContract ? [{ id: 'edit', label: 'Chỉnh sửa', onSelect: () => {
                        if ((draft.code || draft.unitCost || editTarget) && !window.confirm('Bỏ các thay đổi chưa lưu?')) return
                        setEditTarget(offering); setSelectedKind(kind); setSubmitError(null)
                        setDraft({ code: offering.code, serviceId: offering.serviceId ?? '', activityId: offering.activityId ?? '', excursionId: offering.excursionId ?? '', workforcePosition: offering.workforcePosition ?? '', unit: offering.unit, customUnit: '', unitCost: String(offering.unitCost), currency: offering.currency as SupplierCurrency, costComponent: offering.costComponent ?? 'ALL_IN', maxQuantity: offering.maxQuantity == null ? '' : String(offering.maxQuantity), shipId: offering.shipId ?? '', areaId: offering.areaId ?? '', terms: offering.terms ?? '', fulfillmentMode: offering.fulfillmentMode ?? 'SERVICE_ONLY', menuGoodsIncludedInContract: offering.menuGoodsIncludedInContract === true })
                        document.getElementById('offering-code')?.scrollIntoView({ block: 'center' })
                        document.getElementById('offering-code')?.focus()
                      } }] : []),
                      ...(canUpdate ? [{ id: 'retire', label: 'Ngừng cung ứng', danger: true, onSelect: () => { setSubmitError(null); setRetireReason(''); setRemoveTarget({ offering, retire: true }) } }] : []),
                      ...(canUpdate && isDraftContract ? [{ id: 'delete', label: 'Xóa mục cung ứng', danger: true, onSelect: () => { setSubmitError(null); setRemoveTarget({ offering, retire: false }) } }] : []),
                    ]} />
                  </td>
                </tr>
              )
            })}
          </DataTable>
        )}

        {detailOffering && (() => {
          const kind = offeringSourceKind(detailOffering)
          const sourceDisplay = resolveSourceDisplay(detailOffering)
          const stationEligible =
            selectedContract?.engagementType === 'LONG_TERM' && Boolean(detailOffering.serviceId)
          return (
            <div
              className={styles.drawerBackdrop}
              role="presentation"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setDetailOffering(null)
              }}
            >
              <div
                className={styles.drawerPanel}
                role="dialog"
                aria-modal="true"
                aria-label={`Chi tiết mục cung ứng ${detailOffering.code}`}
              >
                <div className={styles.drawerHeader}>
                  <div className={styles.drawerTitleGroup}>
                    <h2 className={styles.drawerTitle}>{sourceDisplay.primary}</h2>
                    <div className={styles.metaStrip}>
                      <Badge label={OFFERING_SOURCE_LABELS[kind]} tone="info" />
                      <span className={styles.mono}>{detailOffering.code}</span>
                    </div>
                  </div>
                  <Button tone="text" size="compact" autoWidth onClick={() => setDetailOffering(null)}>
                    Đóng
                  </Button>
                </div>

                <div className={styles.drawerBody}>
                  <section className={styles.drawerSection}>
                    <h3 className={styles.drawerSectionTitle}>Thông số thương mại &amp; phạm vi</h3>
                    <dl className={styles.defList}>
                      <div className={styles.defItem}>
                        <dt>Mã cung ứng</dt>
                        <dd className={styles.mono}>{detailOffering.code}</dd>
                      </div>
                      <div className={styles.defItem}>
                        <dt>Đơn giá</dt>
                        <dd>{formatMoney(detailOffering.unitCost, detailOffering.currency)}</dd>
                      </div>
                      <div className={styles.defItem}>
                        <dt>Đơn vị tính</dt>
                        <dd>{formatOfferingUnit(detailOffering.unit)}</dd>
                      </div>
                      <div className={styles.defItem}>
                        <dt>Hạn mức cung ứng</dt>
                        <dd>{detailOffering.maxQuantity ?? 'Không giới hạn'}</dd>
                      </div>
                      <div className={styles.defItem}>
                        <dt>Thành phần chi phí</dt>
                        <dd>{formatCostComponent(detailOffering.costComponent)}</dd>
                      </div>
                      <div className={styles.defItem}>
                        <dt>Phạm vi tàu / khu vực</dt>
                        <dd>
                          {detailOffering.shipId
                            ? `${shipNameMap.get(detailOffering.shipId) ?? 'Chưa xác định tên tàu'}${detailOffering.areaId ? ' · Khu vực áp dụng riêng' : ''}`
                            : 'Áp dụng toàn đội tàu'}
                        </dd>
                      </div>
                      {sourceDisplay.referenceId && (
                        <div className={`${styles.defItem} ${styles.fullSpan}`}>
                          <dt>Mã tham chiếu kỹ thuật (UUID)</dt>
                          <dd className={styles.mono}>{sourceDisplay.referenceId}</dd>
                        </div>
                      )}
                    </dl>
                  </section>

                  <section className={styles.drawerSection}>
                    <h3 className={styles.drawerSectionTitle}>Điều khoản &amp; ghi chú riêng</h3>
                    <div className={styles.termsReadingSurface} tabIndex={0}>
                      {detailOffering.terms || 'Không có điều khoản riêng ngoài hợp đồng chính.'}
                    </div>
                  </section>
                </div>

                <div className={styles.drawerFooter}>
                  <Button tone="secondary" size="compact" autoWidth onClick={() => setDetailOffering(null)}>
                    Đóng
                  </Button>
                  {stationEligible && selectedContract && (
                    <Button
                      size="compact"
                      autoWidth
                      onClick={() => {
                        const offeringId = detailOffering.offeringId
                        setDetailOffering(null)
                        onOpenStations(selectedContract.contractId, offeringId)
                      }}
                    >
                      Cấu hình Station
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )
        })()}
      </Panel>

      {canUpdate && selectedContract && isDraftContract ? (
        <Panel
          title={`Thêm phạm vi cung ứng vào hợp đồng nháp ${selectedContract.code} (v${selectedContract.version})`}
          subtitle="Chỉ hiển thị loại nguồn cung ứng và trường thông tin phù hợp với năng lực đã phân loại của nhà cung cấp."
        >
          {submitError && (
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <Notice tone="error" title="Không thể thêm phạm vi cung ứng">
                {submitError}
              </Notice>
            </div>
          )}
          {submitSuccess && (
            <div style={{ marginBottom: 'var(--space-3)' }}>
              <Notice tone="success" title="Đã thêm phạm vi cung ứng">
                {submitSuccess}
              </Notice>
            </div>
          )}

          {eligibleKinds.length === 0 || !sourceKind ? (
            <Empty title="Nhà cung cấp chưa có năng lực cung ứng phù hợp">
              Nhà cung cấp hiện chưa được phân loại năng lực nào có thể tạo phạm vi cung ứng hợp đồng (Dịch vụ trên tàu,
              Hoạt động trên tàu, Tour trên bờ hoặc Nhân sự tàu). Hãy cập nhật năng lực tại tab Phân loại năng lực trước
              khi bổ sung.
            </Empty>
          ) : (
          <>
            {references.error && <Notice tone="error" title="Không tải được dữ liệu tham chiếu">{references.error}</Notice>}
          {editTarget && <Notice tone="info" title={`Đang chỉnh sửa ${editTarget.code}`}>Các tham chiếu đã sử dụng sẽ được máy chủ kiểm tra trước khi lưu.</Notice>}
          <form onSubmit={handleCreateOffering} style={{ display: 'grid', gap: 'var(--space-4)' }}>
              {eligibleKinds.length === 1 ? (
                <div
                  data-testid="single-eligible-offering-kind"
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 'var(--space-2)',
                    padding: 'var(--space-2) var(--space-3)',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--surface-subtle)',
                  }}
                >
                  <span style={{ fontSize: 'var(--text-sm)', color: 'var(--fg-muted)' }}>
                    Loại nguồn cung ứng áp dụng:
                  </span>
                  <Badge label={OFFERING_SOURCE_LABELS[sourceKind]} tone="info" />
                </div>
              ) : (
                <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'grid', gap: 'var(--space-2)' }}>
                  <legend style={{ fontWeight: 600, fontSize: 'var(--text-sm)', color: 'var(--fg)' }}>
                    Chọn loại nguồn cung ứng *
                  </legend>
                  <div className={styles.choiceGrid}>
                    {eligibleKinds.map((kind) => {
                      const selected = sourceKind === kind
                      return (
                        <label
                          key={kind}
                          className={`${styles.choiceOption} ${selected ? styles.choiceOptionSelected : ''}`.trim()}
                        >
                          <input
                            type="radio"
                            name="offering-source-kind"
                            value={kind}
                            checked={selected}
                            onChange={() => {
                              setSelectedKind(kind)
                              setDraft((d) => transitionOfferingDraftKind(d, kind))
                              setSubmitError(null)
                            }}
                          />
                          <span className={styles.choiceLabel}>
                            <span className={styles.choiceTitle}>{OFFERING_SOURCE_LABELS[kind]}</span>
                            <span className={styles.choiceDesc}>Thuộc năng lực đã phân loại của nhà cung cấp</span>
                          </span>
                        </label>
                      )
                    })}
                  </div>
                </fieldset>
              )}

              <div className={styles.formGrid}>
                <Field
                  htmlFor="offering-code"
                  label="Mã phạm vi cung ứng *"
                  hint="Ví dụ: OFF-SPA-01 (duy nhất trong hợp đồng)"
                >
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
                      onChange={(e) => {
                        const nextServiceId = e.target.value
                        const chosen = servicesCatalog.items.find(item => item.id === nextServiceId)
                        const suggested = suggestCompatibleOfferingUnit('SERVICE', chosen?.unitCode)
                        setDraft((d) => ({
                          ...d,
                          serviceId: nextServiceId,
                          unit: !d.unit && suggested && references.data?.units.includes(suggested) ? suggested : d.unit,
                        }))
                      }}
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
                      onChange={(e) => {
                        const nextServiceId = e.target.value
                        const chosen = servicesCatalog.items.find(item => item.id === nextServiceId)
                        const suggested = suggestCompatibleOfferingUnit('SERVICE', chosen?.unitCode)
                        setDraft((d) => ({
                          ...d,
                          serviceId: nextServiceId,
                          unit: !d.unit && suggested && references.data?.units.includes(suggested) ? suggested : d.unit,
                        }))
                      }}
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
                  hint="Chọn chức danh phù hợp với năng lực nhà cung ứng."
                >
                  <select id="offering-workforce-position" className={controls.select} value={draft.workforcePosition} onChange={e => setDraft(d => ({ ...d, workforcePosition: e.target.value }))} required>
                    <option value="">Chọn chức danh</option>
                    {positionOptions.map(code => <option key={code} value={code}>{WORKFORCE_POSITION_LABELS[code] ?? code}</option>)}
                    {draft.workforcePosition && !positionOptions.includes(draft.workforcePosition) && <option value={draft.workforcePosition}>{draft.workforcePosition} — giá trị cũ chưa được hỗ trợ</option>}
                  </select>
                </Field>
              )}

              {(sourceKind === 'SERVICE' || sourceKind === 'ACTIVITY') && (
                <>
                  <Field htmlFor="offering-fulfillment-mode" label="Hình thức cung ứng dịch vụ">
                    <select
                      id="offering-fulfillment-mode"
                      className={controls.select}
                      value={draft.fulfillmentMode}
                      onChange={(e) => setDraft((d) => ({ ...d, fulfillmentMode: e.target.value as FulfillmentMode, menuGoodsIncludedInContract: e.target.value === 'SERVICE_ONLY' ? false : d.menuGoodsIncludedInContract }))}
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

              <Field
                htmlFor="offering-unit"
                label="Đơn vị tính *"
                hint={
                  unitOptions.find(opt => opt.code === draft.unit)?.hint
                  ?? (sourceKind === 'WORKFORCE'
                    ? 'Đơn vị tính quyết định cách tính số lượng và định mức chi phí nhân lực trên chuyến.'
                    : 'Chọn đơn vị tính chuẩn theo phạm vi cung ứng; hệ thống lưu mã đơn vị chuẩn với máy chủ.')
                }
              >
                <select
                  id="offering-unit"
                  className={controls.select}
                  value={draft.unit}
                  onChange={(e) => setDraft((d) => ({ ...d, unit: e.target.value }))}
                  required
                >
                  <option value="">— Chọn đơn vị tính —</option>
                  {unitOptions.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                  {draft.unit && !references.data?.units.includes(draft.unit) && <option value={draft.unit}>{draft.unit} — giá trị cũ chưa được hỗ trợ</option>}
                </select>
              </Field>

              <Field
                htmlFor="offering-cost"
                label={activeUnitShort ? `Đơn giá vốn (theo ${activeUnitShort}) *` : 'Đơn giá vốn *'}
              >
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

              <Field
                htmlFor="offering-max-qty"
                label={activeUnitShort ? `Số lượng tối đa (tùy chọn · theo ${activeUnitShort})` : 'Số lượng tối đa (tùy chọn)'}
              >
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

              {showAreaRestriction && (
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
              )}

              <div className={styles.fullSpan}>
                <Field htmlFor="offering-terms" label="Điều khoản riêng của phạm vi cung ứng (tùy chọn)">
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
              <Button type="submit" busy={busy} disabled={!references.data}>
                {editTarget ? 'Lưu thay đổi' : 'Thêm phạm vi cung ứng'}
              </Button>
            </div>
          </form>
          </>
          )}
        </Panel>
      ) : null}
    </div>
  )
}
