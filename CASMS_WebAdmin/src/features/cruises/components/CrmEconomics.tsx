import { useCallback, useId, useRef, useState, type ReactNode } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { cabinTypeLabel } from '@/shared/i18n/business-copy'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel, RecordFacts, useFormChanges } from '@/shared/ui'
import {
  crmV3Api,
  type Assumption,
  type CabinProposal,
  type CostInput,
  type CostLine,
  type CrmRead,
  type Forecast,
  type ShipCabin,
  type SupplyCosts,
} from '../api/crm-v3-api'
import type { PlanView } from '../api/mainflow-api'
import {
  assumptionToFormValues,
  buildSaveAssumptionPayload,
  canonicalCabinTypes,
  decimalText,
  economicsWarnings,
  evaluateRoomMixEstimate,
  formatDecimal,
  formatMoney,
  readDecimalInput,
  roomFieldKey,
  summarizeShipCabinInventory,
  supplyComponents,
  validateAssumptionDraft,
} from '../model/crm-v3-economics'
import { classifyV3CommercialMode } from '../model/v3-commercial-classification'
import styles from './CrmV3.module.css'

type ReadState = { loading: boolean; refreshing?: boolean; error: Error | null; retry: () => void }
export function CrmReadFeedback({ query, label }: { query: ReadState; label: string }) {
  if (query.error instanceof ApiError && [401, 403].includes(query.error.status)) return <p role="status" className={styles.muted}>{`Chưa có quyền đọc ${label}.`}</p>
  if (query.error) return <Notice title={`Chưa tải được ${label}`} tone="error">
    <p>{query.error.message}</p><Button tone="secondary" size="compact" onClick={query.retry}>Tải lại</Button>
  </Notice>
  if (query.loading) return <Loading label={`Đang tải ${label}…`} />
  return query.refreshing ? <p role="status" className={styles.muted}>Đang cập nhật {label}…</p> : null
}

type EditorFields = {
  values: Record<string, string>; errors: Record<string, string>; change: (name: string, value: string) => void
  id: (name: string) => string
}

export function CrmRevisionEditor({ title, initial, revision, latestRevision, latestBasis, writable, review, onClose, onSaved, onRead, validate, save, children }: {
  title: string; initial: Record<string, string>; revision: number; latestRevision: number | undefined
  latestBasis?: string; writable: boolean; review?: ReactNode; onClose: () => void; onSaved: () => void; onRead: () => void
  validate: (values: Record<string, string>) => Record<string, string>
  save: (values: Record<string, string>, revision: number) => Promise<unknown>
  children: (fields: EditorFields) => ReactNode
}) {
  const form = useId()
  const id = (name: string) => `${form}-${name}`
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [expected, setExpected] = useState(revision)
  const [basis, setBasis] = useState(latestBasis)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [needsReadback, setNeedsReadback] = useState(false)
  const lock = useRef(false)
  const dirty = Object.keys(values).some(key => values[key] !== initial[key])
  useFormChanges(dirty, busy)
  const changed = latestRevision != null && (latestRevision !== expected || latestBasis !== basis)
  const usable = writable && latestRevision != null

  return <Modal wide title={title} busy={busy} dirty={dirty} onClose={onClose} footer={<>
    <Button tone="secondary" data-overlay-dismiss onClick={onClose}>Hủy</Button>
    <Button type="submit" form={form} busy={busy} disabled={!usable || changed || needsReadback}>Lưu thay đổi</Button>
  </>}>
    <form id={form} className={styles.form} noValidate autoComplete="off" onSubmit={async event => {
      event.preventDefault()
      if (!usable || changed || needsReadback || lock.current) return
      const invalid = validate(values)
      setErrors(invalid)
      const first = Object.keys(invalid)[0]
      if (first) {
        document.getElementById(id(first))?.focus()
        return
      }
      lock.current = true
      setBusy(true)
      setFailure('')
      try {
        await save(values, expected)
        onSaved()
        onClose()
      } catch (cause) {
        setFailure(cause instanceof Error ? cause.message : 'Chưa lưu được thay đổi.')
        if (mutationOutcomeUnknown(cause) || cause instanceof ApiError && [403, 409, 412].includes(cause.status)) {
          setNeedsReadback(true)
          onRead()
        }
      } finally {
        lock.current = false
        setBusy(false)
      }
    }}>
      <fieldset disabled={busy} className={styles.formGrid}>
        {children({ values, errors, id, change: (name, value) => {
          setValues(previous => ({ ...previous, [name]: value }))
          setErrors(previous => ({ ...previous, [name]: '' }))
        } })}
      </fieldset>
      {failure && <Notice title="Chưa xác nhận đã lưu" tone="error">{failure}</Notice>}
      {(changed || needsReadback) && <Notice title="Đối chiếu dữ liệu trước khi lưu lại" tone="warning">
        {review}
        <p>Nội dung đang nhập vẫn được giữ. Kiểm tra dữ liệu hiện hành trước khi gửi lại.</p>
        <div className={styles.head}>
          <Button tone="secondary" size="compact" disabled={busy} onClick={onRead}>Đọc lại dữ liệu</Button>
          <Button tone="secondary" size="compact" disabled={!usable || busy} onClick={() => {
            if (latestRevision == null) return
            setExpected(latestRevision)
            setBasis(latestBasis)
            setNeedsReadback(false)
            setFailure('')
          }}>Đã đối chiếu, tiếp tục sửa</Button>
        </div>
      </Notice>}
      {!usable && <p role="status">Chỉ xem khi chưa xác minh được dữ liệu mới nhất hoặc hồ sơ đang khóa chỉnh sửa.</p>}
    </form>
  </Modal>
}

export function CrmTextField({ fields, name, label, maxLength, hint, inputMode, multiline = false }: {
  fields: EditorFields; name: string; label: string; maxLength: number; hint?: string
  inputMode?: 'numeric' | 'decimal'; multiline?: boolean
}) {
  const id = fields.id(name)
  const error = fields.errors[name]
  const props = { id, name, maxLength, value: fields.values[name] ?? '', 'aria-invalid': Boolean(error),
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => fields.change(name, event.target.value) }
  return <Field htmlFor={id} label={label} error={error} hint={hint}>
    {multiline ? <textarea {...props} rows={5} /> : <input {...props} inputMode={inputMode} />}
  </Field>
}

const basisLabel = { FIXED: 'Cố định', VARIABLE: 'Biến đổi' }
const costStatus: Record<string, string> = { DRAFT: 'Dự toán', APPROVED: 'Đã duyệt' }
const forecastLabels = {
  COMPLETE: 'Đủ dữ liệu dự báo',
  INCOMPLETE: 'Thiếu dữ liệu dự báo',
  NO_FINITE_BREAK_EVEN: 'Không xác định được điểm hòa vốn hữu hạn',
}
const costFields = { category: 'Nhóm chi phí', unit: 'Đơn vị', description: 'Diễn giải', estimateBasis: 'Căn cứ dự toán' }

function costValues(line: CostLine | null): Record<string, string> {
  return {
    category: line?.category ?? '', description: line?.description ?? '', unit: line?.unit ?? '', basis: line?.basis ?? '',
    quantity: decimalText(line?.quantity), unitCost: decimalText(line?.unitCost), estimateBasis: line?.estimateBasis ?? '', changeReason: '',
  }
}

export function CrmEconomics({
  cruiseId,
  refreshKey,
  forecast,
  budget,
  capacity,
  expectedPassengers,
  canEdit,
  onChanged,
  anchorId,
  plan,
  cabins,
  shipCabins,
  shipId,
  canReadCabins,
  supplyCosts,
  currency,
  plannedScope,
}: {
  cruiseId: string
  refreshKey: string
  forecast: CrmRead<Forecast>
  budget: string | null
  capacity: number | null
  expectedPassengers: number | null
  canEdit: boolean
  onChanged: () => void
  anchorId?: string
  plan?: { data: PlanView | null; loading: boolean; refreshing?: boolean; error: Error | null }
  cabins?: CrmRead<CabinProposal[]>
  shipCabins?: CrmRead<ShipCabin[]>
  shipId?: string | null
  canReadCabins?: boolean
  supplyCosts?: CrmRead<SupplyCosts>
  currency?: string | null
  plannedScope?: string | null
}) {
  const lineKey = `crm-cost-lines:${cruiseId}`
  const assumptionKey = `crm-economics-assumption:${cruiseId}`
  const lines = useReadQuery(`${lineKey}:${refreshKey}`, useCallback(signal => crmV3Api.costLines(cruiseId, signal), [cruiseId]), lineKey)
  const assumption = useReadQuery(`${assumptionKey}:${refreshKey}`, useCallback(signal => crmV3Api.assumption(cruiseId, signal), [cruiseId]), assumptionKey)
  const [costEditor, setCostEditor] = useState<{ line: CostLine | null; initial: Record<string, string> } | null>(null)
  const [assumptionEditor, setAssumptionEditor] = useState<Assumption | null>(null)
  const [saved, setSaved] = useState('')
  const currentLine = lines.data?.find(line => line.lineKey === costEditor?.line?.lineKey)

  const commercialMode = classifyV3CommercialMode({
    plan: plan?.data,
    planLoading: plan?.loading,
    planError: plan?.error,
    planStale: Boolean(plan?.refreshing),
    roomProposals: cabins?.data,
    roomProposalsLoading: cabins?.loading,
    roomProposalsError: cabins?.error,
    roomProposalsStale: cabins?.stale,
  })
  // V3 confirmed OR new preparation (no staffing dispatched yet) uses room-mix editor.
  // Historical legacy cruises (V2/LEGACY staffing without room proposals) keep fare-based editor.
  const isHistoricalLegacy = commercialMode === 'LEGACY_CONFIRMED'
    && Boolean(plan?.data?.staffingApproval && plan.data.staffingApproval.workflowVersion !== 'V3')
    && !assumption.data?.forecastRoomsByType
  const useRoomMix = !isHistoricalLegacy
  const modeUnknown = commercialMode === 'UNKNOWN' && Boolean(plan)

  const linesWritable = canEdit && !lines.stale && Boolean(lines.data)
  const assumptionWritable = canEdit && !assumption.stale && Boolean(assumption.data) && !modeUnknown
  const refreshEconomics = (message: string, retry: () => void) => { setSaved(message); retry(); forecast.retry(); onChanged() }
  const forecastFresh = Boolean(forecast.data) && !forecast.loading && !forecast.refreshing && !forecast.stale && !forecast.error
  const f = forecastFresh ? forecast.data : null
  const a = assumption.data
  const cabinsFresh = Boolean(cabins?.data) && !cabins?.loading && !cabins?.refreshing && !cabins?.stale && !cabins?.error
  const shipCabinsFresh = Boolean(shipCabins?.data) && !shipCabins?.loading && !shipCabins?.refreshing && !shipCabins?.stale && !shipCabins?.error
  const verifiedInventory = shipCabinsFresh ? summarizeShipCabinInventory(shipCabins?.data) : null
  const cabinTypes = canonicalCabinTypes(cabins?.data, a?.forecastRoomsByType, verifiedInventory?.roomInventoryByType)
  const proposalByType = new Map((cabins?.data ?? []).map(row => [row.cabinType.trim().toUpperCase(), row]))
  const roomMixEstimate = evaluateRoomMixEstimate({
    roomsByType: a?.forecastRoomsByType,
    proposals: cabins?.data,
    proposalsFresh: cabinsFresh,
    expectedPassengers,
    maxPhysicalCapacityByType: verifiedInventory?.maxPhysicalCapacityByType,
  })

  const forecastBadge = forecast.error
    ? { label: 'Chưa xác minh dự báo', tone: 'warning' as const }
    : (forecast.loading || forecast.refreshing || forecast.stale)
      ? { label: 'Đang đối chiếu dự báo', tone: 'neutral' as const }
      : f
        ? {
            label: forecastLabels[f.status],
            tone: f.status === 'COMPLETE' ? 'success' as const : f.status === 'NO_FINITE_BREAK_EVEN' ? 'warning' as const : 'neutral' as const,
          }
        : { label: 'Chưa xác minh', tone: 'neutral' as const }

  const inventoryCellText = (type: string) => {
    if (verifiedInventory) {
      return formatDecimal(verifiedInventory.roomInventoryByType[type] ?? 0, 'phòng')
    }
    if (!shipId) return 'Chưa chọn tàu'
    if (canReadCabins === false || (shipCabins?.error instanceof ApiError && [401, 403].includes(shipCabins.error.status))) {
      return 'Cần quyền xem cabin'
    }
    if (shipCabins?.error) return 'Chưa tải được tồn phòng'
    if (shipCabins?.loading || shipCabins?.refreshing || shipCabins?.stale) return 'Đang tải tồn phòng…'
    return 'Chưa có dữ liệu tồn phòng'
  }

  const warnings = f ? economicsWarnings(f, capacity, budget) : []
  if (supplyCosts?.data?.status === 'INCOMPLETE') {
    warnings.push(`Còn ${supplyCosts.data.missingPriceCount} lựa chọn nguồn cung thiếu giá vốn; máy chủ sẽ trả dự báo thiếu dữ liệu cho đến khi bổ sung đủ.`)
  }
  if (currency && currency !== 'VND') {
    warnings.push(`Chuyến đang dùng tiền tệ ${currency}; dự báo hòa vốn hiện chỉ hỗ trợ chuyến nội địa dùng VND.`)
  }
  if (plannedScope && plannedScope !== 'DOMESTIC') {
    warnings.push('Dự báo hòa vốn tự động hiện chỉ áp dụng cho phạm vi chuyến nội địa (VND).')
  }

  return <Panel title="Hiệu quả kinh doanh chuyến" id={anchorId}>
    <div className={styles.section}>
      {saved && <Notice title="Đã lưu giả định" tone="success"><p>{saved}</p></Notice>}
      {!canEdit && <p className={styles.muted}>Quyền cập nhật phụ thuộc người phụ trách và trạng thái hồ sơ.</p>}
      {modeUnknown && (
        <Notice title="Đang xác minh nguồn giá thương mại" tone="info">
          <p>Chưa xác minh đầy đủ hồ sơ chuyến và đề xuất giá phòng từ máy chủ. Tạm khóa ghi đè giả định cho đến khi dữ liệu đồng bộ.</p>
        </Notice>
      )}

      {/* 1. Tổng quan dự báo */}
      <section className={styles.section} aria-label="Tổng quan dự báo">
        <div className={styles.head}>
          <h3>Tổng quan dự báo</h3>
          <Badge label={forecastBadge.label} tone={forecastBadge.tone} />
        </div>
        <CrmReadFeedback query={forecast} label="dự báo hiệu quả kinh doanh" />
        {!forecastFresh && forecast.data && !forecast.error && (
          <p role="status" className={styles.muted}>Kết quả dự báo đang được đối chiếu lại từ máy chủ; số liệu cũ không được coi là kết quả hiện hành.</p>
        )}
        <dl className={styles.economicTotals}>
          <div><dt>Khách dự kiến</dt><dd>{formatDecimal(expectedPassengers, 'khách')}</dd></div>
          <div><dt>Tổng chi phí dự toán</dt><dd>{formatMoney(f?.projectedCostVnd)}</dd></div>
          <div><dt>Khách tối thiểu vận hành</dt><dd>{formatDecimal(f?.minimumOperationalPassengers, 'khách')}</dd></div>
          <div>
            <dt>Khách cần để hòa vốn</dt>
            <dd>
              {f?.status === 'NO_FINITE_BREAK_EVEN'
                ? 'Không xác định hữu hạn'
                : formatDecimal(f?.breakEvenPassengers, 'khách')}
            </dd>
          </div>
          <div><dt>Doanh thu thuần cần đạt/khách</dt><dd>{formatMoney(f?.requiredAverageNetVnd)}</dd></div>
          <div><dt>Đóng góp bình quân/khách</dt><dd>{formatMoney(f?.contributionVnd)}</dd></div>
        </dl>
        {warnings.length > 0 && <Notice title="Các mốc cần cân nhắc" tone="warning">
          <ul>{warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>
        </Notice>}
      </section>

      {/* 2. Cơ cấu phòng dự kiến bán (V3) & 3. Doanh thu gói dịch vụ và phụ trợ */}
      <section className={styles.section} aria-label="Giả định doanh thu và cơ cấu phòng">
        <div className={styles.head}>
          <h3>{useRoomMix ? 'Cơ cấu phòng dự kiến bán' : 'Giả định doanh thu (chuyến lịch sử)'}</h3>
          {assumptionWritable && a && (
            <Button tone="secondary" size="compact" onClick={() => setAssumptionEditor(a)}>
              Cập nhật giả định kinh tế
            </Button>
          )}
        </div>
        <CrmReadFeedback query={assumption} label="giả định kinh tế" />
        {cabins && <CrmReadFeedback query={cabins} label="đề xuất giá phòng" />}
        {shipCabins && canReadCabins && shipId && <CrmReadFeedback query={shipCabins} label="tồn phòng vật lý của tàu" />}

        {a && useRoomMix && (
          <>
            {cabinTypes.length > 0 ? (
              <DataTable
                label="Cơ cấu phòng dự kiến bán theo hạng"
                headers={['Hạng phòng', 'Số phòng hiện có', 'Giá/phòng dự kiến', 'Số phòng dự kiến bán']}
                numericColumns={[2, 3]}
              >
                {cabinTypes.map(type => {
                  const prop = proposalByType.get(type)
                  const rate = prop?.enteredRoomAmountVnd ?? prop?.proposedRoomAmountVnd ?? null
                  const forecastCount = a.forecastRoomsByType?.[type]
                  return (
                    <tr key={type}>
                      <th scope="row">
                        {cabinTypeLabel(type)}
                        {prop?.stale && <p className={styles.muted}>Đề xuất giá cần đối chiếu lại</p>}
                      </th>
                      <td>{inventoryCellText(type)}</td>
                      <td>{rate != null ? formatMoney(rate) : 'Chưa có giá phòng'}</td>
                      <td>{forecastCount != null ? formatDecimal(forecastCount, 'phòng') : 'Chưa nhập'}</td>
                    </tr>
                  )
                })}
              </DataTable>
            ) : (
              <p className={styles.muted}>Chưa có danh mục đề xuất giá phòng để lập cơ cấu phòng dự kiến bán.</p>
            )}

            {roomMixEstimate.stalePriceTypes.length > 0 && (
              <Notice title="Giá phòng đang chờ đối chiếu lại" tone="warning">
                <p>Các hạng phòng có đề xuất giá đã cũ: {roomMixEstimate.stalePriceTypes.map(cabinTypeLabel).join(', ')}. Hệ thống không ước tính doanh thu phòng từ giá chưa đối chiếu lại.</p>
              </Notice>
            )}

            {roomMixEstimate.missingPriceTypes.length > 0 && (
              <Notice title="Thiếu giá phòng cho hạng đã chọn" tone="warning">
                <p>Các hạng phòng chưa có giá hợp lệ: {roomMixEstimate.missingPriceTypes.map(cabinTypeLabel).join(', ')}. Máy chủ sẽ đánh dấu dự báo thiếu dữ liệu.</p>
              </Notice>
            )}

            {roomMixEstimate.capacityInsufficient && roomMixEstimate.maxForecastCapacity != null && (
              <Notice title="Sức chứa cơ cấu phòng thấp hơn khách dự kiến" tone="warning">
                <p>Tổng sức chứa dự kiến theo cơ cấu phòng ({formatDecimal(roomMixEstimate.maxForecastCapacity, 'khách')}, tối đa 2 khách/phòng) nhỏ hơn số khách dự kiến ({formatDecimal(expectedPassengers, 'khách')}). Máy chủ sẽ đánh dấu dự báo thiếu dữ liệu.</p>
              </Notice>
            )}

            <p className={styles.muted}>
              Tổng phòng dự kiến: <strong>{formatDecimal(roomMixEstimate.totalRooms, 'phòng')}</strong>
              {roomMixEstimate.estimatedRoomRevenueVnd != null && (
                <> · Ước tính doanh thu phòng theo giả định (chưa gồm thuế/phí): <strong>{formatMoney(roomMixEstimate.estimatedRoomRevenueVnd)}</strong></>
              )}
              {roomMixEstimate.capacityVerified && roomMixEstimate.maxForecastCapacity != null ? (
                <> · Sức chứa tối đa theo cơ cấu phòng (tối đa 2 khách/phòng): <strong>{formatDecimal(roomMixEstimate.maxForecastCapacity, 'khách')}</strong></>
              ) : (
                <>{' · '}Sức chứa chi tiết từng hạng phòng do máy chủ kiểm tra theo công thức giới hạn tối đa 2 khách/phòng.</>
              )}
            </p>
          </>
        )}

        {a && (
          <>
            <h3>Doanh thu gói dịch vụ và phụ trợ</h3>
            <RecordFacts entries={[
              ...(!useRoomMix ? [['Doanh thu vé thuần mỗi khách', formatMoney(a.forecastNetFareVnd)] as [string, string]] : []),
              ['Số gói dịch vụ dự kiến bán', a.forecastPackageCount == null ? 'Chưa nhập' : formatDecimal(a.forecastPackageCount, 'gói')],
              ['Doanh thu thuần dự kiến mỗi gói', formatMoney(a.forecastPackageNetVnd)],
              ['Doanh thu phụ trợ thuần mỗi khách', formatMoney(a.forecastAncillaryNetVnd)],
              ['Số khách trung bình dự kiến mỗi phòng', a.forecastAvgOccupancy == null ? 'Chưa nhập' : formatDecimal(a.forecastAvgOccupancy, 'khách/phòng')],
            ]} />
            <p className={styles.muted}>
              Chỉ tiêu số khách trung bình mỗi phòng được lưu cùng giả định để tham khảo; công thức điểm hòa vốn hiện hành trên máy chủ chưa tự động điều chỉnh theo chỉ tiêu này.
            </p>
          </>
        )}
      </section>

      {/* 4. Chi phí và ngân sách */}
      <section className={styles.section} aria-label="Chi phí và ngân sách">
        <div className={styles.head}>
          <h3>Chi phí và ngân sách</h3>
          {linesWritable && <Button tone="secondary" size="compact" onClick={() => setCostEditor({ line: null, initial: costValues(null) })}>Thêm dòng chi phí</Button>}
        </div>
        <RecordFacts entries={[
          ['Ngân sách vận hành dự kiến', formatMoney(budget)],
          ['Tổng chi phí dự toán (máy chủ đã đối soát)', formatMoney(f?.projectedCostVnd)],
          ['Chi phí cố định (máy chủ)', formatMoney(f?.fixedVnd)],
          ['Chi phí biến đổi mỗi khách (máy chủ)', formatMoney(f?.variablePerPassengerVnd)],
          [
            'Tình trạng giá vốn nguồn cung',
            !supplyCosts?.data
              ? 'Chưa xác minh'
              : supplyCosts.data.status === 'NO_SELECTIONS'
                ? 'Chưa có lựa chọn nguồn cung (không mặc định bằng 0)'
                : supplyCosts.data.status === 'INCOMPLETE'
                  ? `Thiếu giá vốn cho ${supplyCosts.data.missingPriceCount} lựa chọn`
                  : supplyCosts.data.totals.map(t => `${supplyComponents[t.component] ?? t.component}: ${formatMoney(t.amount, t.currency)}`).join(' · '),
          ],
        ]} />
        <p className={styles.muted}>
          Ngân sách vận hành là hạn mức chi dự kiến, không cộng vào tổng chi phí. Máy chủ tự tổng hợp dòng chi phí nhập riêng với giá vốn nguồn cung VND và khử trùng lặp chi phí nhân công trọn gói.
        </p>

        <CrmReadFeedback query={lines} label="dòng chi phí" />
        {lines.data && (lines.data.length ? (
          <details open>
            <summary>Dòng chi phí dự toán nhập riêng ({lines.data.length})</summary>
            <DataTable label="Dòng chi phí chuyến" headers={['Chi phí và căn cứ', 'Cách tính', 'Số lượng', 'Đơn giá', 'Dự toán', 'Trạng thái và phiên bản', 'Thao tác']} numericColumns={[2, 3, 4]}>
              {lines.data.map(line => <tr key={line.lineKey}>
                <th scope="row">{line.description}<p className={styles.muted}>{line.category}</p><p className={styles.text}>{line.estimateBasis}</p></th>
                <td>{basisLabel[line.basis] ?? 'Chưa xác định'}</td><td>{formatDecimal(line.quantity, line.unit)}</td>
                <td>{formatMoney(line.unitCost)}</td><td>{formatMoney(line.estimatedVnd)}</td>
                <td>{costStatus[line.status] ?? 'Chưa xác định'}<p>Phiên bản {line.revision}</p>{line.ownerRole !== 'CRUISE_MANAGER' && <p>Do bộ phận khác phụ trách</p>}</td>
                <td>{linesWritable && line.ownerRole === 'CRUISE_MANAGER' && line.status === 'DRAFT' && <Button tone="text" size="compact"
                  aria-label={`Sửa chi phí ${line.description}`} onClick={() => setCostEditor({ line, initial: costValues(line) })}>Sửa</Button>}</td>
              </tr>)}
            </DataTable>
          </details>
        ) : <Empty title="Chưa có dòng chi phí nhập riêng" />)}
      </section>

      {/* 5. Điểm hòa vốn & 6. Căn cứ dự báo */}
      <section className={styles.section} aria-label="Điểm hòa vốn và căn cứ dự báo">
        <h3>Điểm hòa vốn và căn cứ dự báo</h3>
        <RecordFacts entries={[
          ['Sức chứa vật lý đã xác minh của tàu', formatDecimal(capacity, 'khách')],
          ['Số khách dùng trong dự báo máy chủ', formatDecimal(f?.passengers, 'khách')],
          ['Ngưỡng vận hành tối thiểu', formatDecimal(f?.minimumOperationalPassengers, 'khách')],
          ['Điểm hòa vốn dự báo', f?.status === 'NO_FINITE_BREAK_EVEN' ? 'Không xác định hữu hạn' : formatDecimal(f?.breakEvenPassengers, 'khách')],
        ]} />
        <p className={styles.muted}>
          Điểm hòa vốn được tính theo cơ cấu phòng, giá phòng và giả định hiện hành; kết quả không phải cam kết lợi nhuận nếu cơ cấu bán thực tế thay đổi.
        </p>
        {a && <p className={styles.text}><strong>Căn cứ dự báo:</strong> {a.assumptionNote ?? 'Chưa nhập căn cứ dự báo.'}</p>}
      </section>
    </div>

    {costEditor && <CrmRevisionEditor title={costEditor.line ? 'Điều chỉnh dòng chi phí' : 'Thêm dòng chi phí'}
      initial={costEditor.initial} revision={costEditor.line?.revision ?? 0} latestRevision={costEditor.line ? currentLine?.revision : 0}
      writable={linesWritable && (!costEditor.line || currentLine?.ownerRole === 'CRUISE_MANAGER' && currentLine.status === 'DRAFT')}
      review={currentLine ? <p>{currentLine.description} · {formatDecimal(currentLine.quantity, currentLine.unit)} × {formatMoney(currentLine.unitCost)}</p> : <details><summary>Đối chiếu các dòng chi phí đã lưu</summary>{lines.data?.length ? <ul>{lines.data.map(line=><li key={line.lineKey}>{line.description} · {formatDecimal(line.quantity, line.unit)} × {formatMoney(line.unitCost)}</li>)}</ul> : <p>Chưa thấy dòng chi phí đã lưu.</p>}</details>}
      onClose={() => setCostEditor(null)} onSaved={() => refreshEconomics('Đã lưu dòng chi phí.', lines.retry)} onRead={() => { lines.retry(); forecast.retry() }}
      validate={values => {
        const errors: Record<string, string> = {}
        for (const [name, label] of Object.entries(costFields)) if (!values[name].trim()) errors[name] = `Nhập ${label.toLocaleLowerCase('vi')}.`
        if (!['FIXED', 'VARIABLE'].includes(values.basis)) errors.basis = 'Chọn cách tính chi phí.'
        if (readDecimalInput(values.quantity, 10) == null) errors.quantity = 'Nhập từ 0, tối đa 10 chữ số nguyên và 4 chữ số thập phân.'
        if (readDecimalInput(values.unitCost, 15) == null) errors.unitCost = 'Nhập từ 0, tối đa 15 chữ số nguyên và 4 chữ số thập phân.'
        if (costEditor.line && !values.changeReason.trim()) errors.changeReason = 'Nhập lý do điều chỉnh.'
        return errors
      }}
      save={(v, expectedRevision) => {
        const body: CostInput = { expectedRevision, category: v.category.trim(), description: v.description.trim(), unit: v.unit.trim(),
          basis: v.basis === 'VARIABLE' ? 'VARIABLE' : 'FIXED', quantity: readDecimalInput(v.quantity, 10)!,
          unitCost: readDecimalInput(v.unitCost, 15)!, estimateBasis: v.estimateBasis.trim(),
          ...(costEditor.line ? { lineKey: costEditor.line.lineKey, changeReason: v.changeReason.trim() } : {}) }
        return crmV3Api.saveCost(cruiseId, body)
      }}>
      {fields => <>
        <CrmTextField fields={fields} name="category" label="Nhóm chi phí (bắt buộc)" maxLength={30} />
        <CrmTextField fields={fields} name="unit" label="Đơn vị (bắt buộc)" maxLength={30} />
        <Field htmlFor={fields.id('basis')} label="Cách tính (bắt buộc)" error={fields.errors.basis}>
          <select id={fields.id('basis')} name="basis" value={fields.values.basis} onChange={event => fields.change('basis', event.target.value)}>
            <option value="">Chọn cách tính</option><option value="FIXED">Cố định</option><option value="VARIABLE">Biến đổi</option>
          </select>
        </Field>
        <CrmTextField fields={fields} name="quantity" label="Số lượng (bắt buộc)" inputMode="decimal" maxLength={15} />
        <CrmTextField fields={fields} name="unitCost" label="Đơn giá (VND, bắt buộc)" inputMode="decimal" maxLength={20} />
        <div className={styles.block}><CrmTextField fields={fields} name="description" label="Diễn giải (bắt buộc)" maxLength={2000} multiline /></div>
        <div className={styles.block}><CrmTextField fields={fields} name="estimateBasis" label="Căn cứ dự toán (bắt buộc)" maxLength={2000} multiline /></div>
        {costEditor.line && <div className={styles.block}><CrmTextField fields={fields} name="changeReason" label="Lý do điều chỉnh (bắt buộc)" maxLength={2000} multiline /></div>}
      </>}
    </CrmRevisionEditor>}

    {assumptionEditor && <CrmRevisionEditor
      title="Cập nhật giả định kinh tế"
      initial={assumptionToFormValues(assumptionEditor, cabinTypes)}
      revision={assumptionEditor.revision}
      latestRevision={a?.revision}
      writable={assumptionWritable}
      review={a && <RecordFacts entries={[
        ['Phiên bản hiện hành trên máy chủ', String(a.revision)],
        ['Cơ cấu phòng hiện tại', a.forecastRoomsByType ? Object.entries(a.forecastRoomsByType).map(([k, v]) => `${cabinTypeLabel(k)}: ${v}`).join(' · ') : 'Chưa thiết lập'],
        ['Khách tối thiểu hiện tại', formatDecimal(a.minimumOperationalPassengers, 'khách')],
        ['Số gói dự kiến hiện tại', a.forecastPackageCount == null ? 'Chưa nhập' : formatDecimal(a.forecastPackageCount, 'gói')],
        ['Doanh thu thuần mỗi gói hiện tại', formatMoney(a.forecastPackageNetVnd)],
        ['Doanh thu phụ trợ thuần hiện tại', formatMoney(a.forecastAncillaryNetVnd)],
        ['Số khách TB/phòng hiện tại', a.forecastAvgOccupancy == null ? 'Chưa nhập' : formatDecimal(a.forecastAvgOccupancy, 'khách/phòng')],
        ['Căn cứ hiện tại', a.assumptionNote ?? 'Chưa nhập'],
      ]} />}
      onClose={() => setAssumptionEditor(null)}
      onSaved={() => refreshEconomics('Đã lưu giả định kinh tế. Hệ thống đang đối chiếu lại dự báo từ máy chủ.', assumption.retry)}
      onRead={() => { assumption.retry(); forecast.retry() }}
      validate={v => validateAssumptionDraft({
        values: v,
        cabinTypes,
        useRoomMix,
        expectedPassengers,
        roomInventoryByType: verifiedInventory?.roomInventoryByType ?? null,
      })}
      save={(v, expectedRevision) => crmV3Api.saveAssumption(cruiseId, buildSaveAssumptionPayload({
        values: v,
        expectedRevision,
        previous: a ?? assumptionEditor,
        cabinTypes,
        useRoomMix,
      }))}
    >
      {fields => <>
        {useRoomMix && cabinTypes.length > 0 && (
          <div className={styles.block}>
            <h4>Cơ cấu phòng dự kiến bán</h4>
            <p className={styles.muted}>Nhập số phòng nguyên không âm theo từng hạng phòng. Các trường còn lại luôn được giữ nguyên khi lưu.</p>
          </div>
        )}
        {useRoomMix && cabinTypes.map(type => {
          const prop = proposalByType.get(type)
          const rate = prop?.enteredRoomAmountVnd ?? prop?.proposedRoomAmountVnd ?? null
          const invCount = verifiedInventory ? (verifiedInventory.roomInventoryByType[type] ?? 0) : null
          const fieldKey = roomFieldKey(type)
          const serverUnloadedCount = !Object.prototype.hasOwnProperty.call(fields.values, fieldKey)
            ? a?.forecastRoomsByType?.[type]
            : undefined
          const hintParts: string[] = []
          if (invCount != null) hintParts.push(`Tồn vật lý: ${formatDecimal(invCount, 'phòng')}`)
          if (prop?.stale) hintParts.push('Giá phòng đang chờ đối chiếu lại')
          else if (rate != null) hintParts.push(`Giá dự kiến: ${formatMoney(rate)}/phòng`)
          else hintParts.push('Chưa có giá phòng hợp lệ')
          if (serverUnloadedCount != null) hintParts.push(`Máy chủ đang giữ: ${serverUnloadedCount} phòng`)
          return (
            <CrmTextField
              key={type}
              fields={fields}
              name={fieldKey}
              label={`Số phòng ${cabinTypeLabel(type)}`}
              inputMode="numeric"
              maxLength={9}
              hint={hintParts.join(' · ')}
            />
          )
        })}
        {!useRoomMix && (
          <CrmTextField fields={fields} name="fare" label="Doanh thu vé thuần mỗi khách (VND)" inputMode="decimal" maxLength={20} hint="Giá trị sau khi loại các khoản thu hộ." />
        )}
        <CrmTextField fields={fields} name="minimum" label="Khách tối thiểu vận hành" inputMode="numeric" maxLength={10} />
        <CrmTextField fields={fields} name="packageCount" label="Số gói dịch vụ dự kiến bán" inputMode="numeric" maxLength={9} hint={expectedPassengers != null ? `Tối đa ${expectedPassengers} gói theo số khách dự kiến.` : undefined} />
        <CrmTextField fields={fields} name="packageNet" label="Doanh thu thuần mỗi gói (VND)" inputMode="decimal" maxLength={20} hint="Bắt buộc > 0 khi số gói dự kiến lớn hơn 0." />
        <CrmTextField fields={fields} name="ancillary" label="Doanh thu phụ trợ thuần mỗi khách (VND)" inputMode="decimal" maxLength={20} />
        <CrmTextField fields={fields} name="avgOccupancy" label="Số khách trung bình mỗi phòng (0,01–2,00)" inputMode="decimal" maxLength={6} hint="Lưu tham khảo; máy chủ chưa dùng trực tiếp trong công thức hòa vốn." />
        <div className={styles.block}><CrmTextField fields={fields} name="note" label="Căn cứ dự báo (bắt buộc)" maxLength={2000} multiline /></div>
      </>}
    </CrmRevisionEditor>}
  </Panel>
}
