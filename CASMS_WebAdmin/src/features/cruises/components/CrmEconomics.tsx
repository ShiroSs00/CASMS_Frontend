import { useCallback, useId, useRef, useState, type ReactNode } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel, RecordFacts, useFormChanges } from '@/shared/ui'
import { crmV3Api, type Assumption, type CostInput, type CostLine, type CrmRead, type Forecast } from '../api/crm-v3-api'
import { decimalText, economicsWarnings, formatDecimal, formatMoney, readDecimalInput } from '../model/crm-v3-economics'
import styles from './CrmV3.module.css'

type ReadState = { loading: boolean; refreshing: boolean; error: Error | null; retry: () => void }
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
  COMPLETE: 'Đủ dữ liệu dự báo', INCOMPLETE: 'Thiếu dữ liệu dự báo',
  NO_FINITE_BREAK_EVEN: 'Không có điểm hòa vốn hữu hạn',
}
const costFields = { category: 'Nhóm chi phí', unit: 'Đơn vị', description: 'Diễn giải', estimateBasis: 'Căn cứ dự toán' }

function costValues(line: CostLine | null): Record<string, string> {
  return {
    category: line?.category ?? '', description: line?.description ?? '', unit: line?.unit ?? '', basis: line?.basis ?? '',
    quantity: decimalText(line?.quantity), unitCost: decimalText(line?.unitCost), estimateBasis: line?.estimateBasis ?? '', changeReason: '',
  }
}

function assumptionValues(assumption: Assumption): Record<string, string> {
  return { minimum: decimalText(assumption.minimumOperationalPassengers), fare: decimalText(assumption.forecastNetFareVnd),
    ancillary: decimalText(assumption.forecastAncillaryNetVnd), note: assumption.assumptionNote ?? '' }
}

export function CrmEconomics({ cruiseId, refreshKey, forecast, budget, capacity, expectedPassengers, canEdit, onChanged, anchorId }: {
  cruiseId: string; refreshKey: string; forecast: CrmRead<Forecast>; budget: string | null; capacity: number | null; expectedPassengers: number | null
  canEdit: boolean; onChanged: () => void; anchorId?: string
}) {
  const lineKey = `crm-cost-lines:${cruiseId}`
  const assumptionKey = `crm-economics-assumption:${cruiseId}`
  const lines = useReadQuery(`${lineKey}:${refreshKey}`, useCallback(signal => crmV3Api.costLines(cruiseId, signal), [cruiseId]), lineKey)
  const assumption = useReadQuery(`${assumptionKey}:${refreshKey}`, useCallback(signal => crmV3Api.assumption(cruiseId, signal), [cruiseId]), assumptionKey)
  const [costEditor, setCostEditor] = useState<{ line: CostLine | null; initial: Record<string, string> } | null>(null)
  const [assumptionEditor, setAssumptionEditor] = useState<Assumption | null>(null)
  const [saved, setSaved] = useState('')
  const currentLine = lines.data?.find(line => line.lineKey === costEditor?.line?.lineKey)
  const linesWritable = canEdit && !lines.stale && Boolean(lines.data)
  const assumptionWritable = canEdit && !assumption.stale && Boolean(assumption.data)
  const refreshEconomics = (message: string, retry: () => void) => { setSaved(message); retry(); forecast.retry(); onChanged() }
  const f = forecast.data
  const a = assumption.data
  const warnings = f && !forecast.stale ? economicsWarnings(f, capacity, budget) : []

  return <Panel title="Phương án kinh tế" id={anchorId}>
    <div className={styles.section}>
      {saved && <p role="status">{saved}</p>}
      {!canEdit && <p className={styles.muted}>Quyền cập nhật phụ thuộc người phụ trách và trạng thái hồ sơ.</p>}
      <section className={styles.section} aria-label="Dự báo hòa vốn">
        <CrmReadFeedback query={forecast} label="dự báo hòa vốn" />
        <dl className={styles.economicTotals}>
          <div><dt>Ngân sách vận hành</dt><dd>{formatMoney(budget)}</dd></div>
          <div><dt>Chi phí dự toán</dt><dd>{formatMoney(f?.projectedCostVnd)}</dd></div>
          <div><dt>Khách dự kiến</dt><dd>{formatDecimal(expectedPassengers, 'khách')}</dd></div>
          <div><dt>Khách cần để hòa vốn</dt><dd>{formatDecimal(f?.breakEvenPassengers, 'khách')}</dd></div>
        </dl>
        <h3>Khả năng khai thác</h3>
        <RecordFacts entries={[
          ['Sức chứa của tàu', formatDecimal(capacity, 'khách')],
          ['Khách tối thiểu vận hành', formatDecimal(f?.minimumOperationalPassengers, 'khách')],
          ['Tình trạng dự báo', f ? forecastLabels[f.status] : 'Chưa xác minh'],
        ]} />
        {warnings.length > 0 && <Notice title="Các mốc cần cân nhắc" tone="warning">
          <ul>{warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>
        </Notice>}
        {f && <details><summary>Căn cứ dự báo hòa vốn</summary><RecordFacts entries={[
          ['Khách dùng trong dự báo', formatDecimal(f.passengers, 'khách')],
          ['Chi phí cố định', formatMoney(f.fixedVnd)],
          ['Chi phí biến đổi mỗi khách', formatMoney(f.variablePerPassengerVnd)],
          ['Phần đóng góp mỗi khách', formatMoney(f.contributionVnd)],
          ['Doanh thu thuần bình quân cần đạt mỗi khách', formatMoney(f.requiredAverageNetVnd)],
        ]} /></details>}
        <p className={styles.muted}>Dự báo dùng các dòng chi phí. Giá vốn nguồn cung được theo dõi tại Phối hợp chuyến.</p>
      </section>

      <section className={styles.section} aria-label="Giả định kinh tế">
        <div className={styles.head}><h3>Giả định kinh tế</h3>
          {assumptionWritable && a && <Button tone="secondary" size="compact" onClick={() => setAssumptionEditor(a)}>Cập nhật giả định</Button>}
        </div>
        <CrmReadFeedback query={assumption} label="giả định kinh tế" />
        {a && <><RecordFacts entries={[
          ['Khách tối thiểu vận hành', formatDecimal(a.minimumOperationalPassengers, 'khách')],
          ['Doanh thu vé thuần mỗi khách', formatMoney(a.forecastNetFareVnd)],
          ['Doanh thu phụ trợ thuần mỗi khách', formatMoney(a.forecastAncillaryNetVnd)],
        ]} /><p className={styles.text}>{a.assumptionNote ?? 'Chưa nhập căn cứ dự báo.'}</p></>}
      </section>

      <section className={styles.section} aria-label="Dòng chi phí">
        <div className={styles.head}><h3>Dòng chi phí</h3>
          {linesWritable && <Button tone="secondary" size="compact" onClick={() => setCostEditor({ line: null, initial: costValues(null) })}>Thêm dòng chi phí</Button>}
        </div>
        <CrmReadFeedback query={lines} label="dòng chi phí" />
        {lines.data && (lines.data.length ? <DataTable label="Dòng chi phí chuyến" headers={['Chi phí và căn cứ', 'Cách tính', 'Số lượng', 'Đơn giá', 'Dự toán', 'Trạng thái và phiên bản', 'Thao tác']} numericColumns={[2, 3, 4]}>
          {lines.data.map(line => <tr key={line.lineKey}>
            <th scope="row">{line.description}<p className={styles.muted}>{line.category}</p><p className={styles.text}>{line.estimateBasis}</p></th>
            <td>{basisLabel[line.basis] ?? 'Chưa xác định'}</td><td>{formatDecimal(line.quantity, line.unit)}</td>
            <td>{formatMoney(line.unitCost)}</td><td>{formatMoney(line.estimatedVnd)}</td>
            <td>{costStatus[line.status] ?? 'Chưa xác định'}<p>Phiên bản {line.revision}</p>{line.ownerRole !== 'CRUISE_MANAGER' && <p>Do bộ phận khác phụ trách</p>}</td>
            <td>{linesWritable && line.ownerRole === 'CRUISE_MANAGER' && line.status === 'DRAFT' && <Button tone="text" size="compact"
              aria-label={`Sửa chi phí ${line.description}`} onClick={() => setCostEditor({ line, initial: costValues(line) })}>Sửa</Button>}</td>
          </tr>)}
        </DataTable> : <Empty title="Chưa có dòng chi phí" />)}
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

    {assumptionEditor && <CrmRevisionEditor title="Cập nhật giả định kinh tế"
      initial={assumptionValues(assumptionEditor)} revision={assumptionEditor.revision} latestRevision={a?.revision}
      writable={assumptionWritable} review={a && <RecordFacts entries={[
        ['Khách tối thiểu hiện tại', formatDecimal(a.minimumOperationalPassengers, 'khách')],
        ['Doanh thu vé thuần hiện tại', formatMoney(a.forecastNetFareVnd)],
        ['Doanh thu phụ trợ thuần hiện tại', formatMoney(a.forecastAncillaryNetVnd)],
        ['Căn cứ hiện tại', a.assumptionNote ?? 'Chưa nhập'],
      ]} />}
      onClose={() => setAssumptionEditor(null)} onSaved={() => refreshEconomics('Đã lưu giả định kinh tế.', assumption.retry)}
      onRead={() => { assumption.retry(); forecast.retry() }}
      validate={v => {
        const errors: Record<string, string> = {}
        const minimum = v.minimum.trim()
        if (minimum && (readDecimalInput(minimum, 10, 0) == null || Number(minimum) > 2147483647)) errors.minimum = 'Nhập số nguyên dương tối đa 2.147.483.647.'
        for (const name of ['fare', 'ancillary']) {
          if (v[name].trim() && readDecimalInput(v[name], 15) == null) errors[name] = 'Nhập từ 0, tối đa 15 chữ số nguyên và 4 chữ số thập phân.'
        }
        if (!v.note.trim()) errors.note = 'Nhập căn cứ dự báo.'
        return errors
      }}
      save={(v, expectedRevision) => crmV3Api.saveAssumption(cruiseId, { expectedRevision,
        minimumOperationalPassengers: v.minimum.trim() ? Number(v.minimum) : null, forecastNetFareVnd: readDecimalInput(v.fare, 15),
        forecastAncillaryNetVnd: readDecimalInput(v.ancillary, 15), assumptionNote: v.note.trim() })}>
      {fields => <>
        <CrmTextField fields={fields} name="minimum" label="Khách tối thiểu vận hành" inputMode="numeric" maxLength={10} />
        <CrmTextField fields={fields} name="fare" label="Doanh thu vé thuần mỗi khách (VND)" inputMode="decimal" maxLength={20} hint="Giá trị sau khi loại các khoản thu hộ." />
        <CrmTextField fields={fields} name="ancillary" label="Doanh thu phụ trợ thuần mỗi khách (VND)" inputMode="decimal" maxLength={20} />
        <div className={styles.block}><CrmTextField fields={fields} name="note" label="Căn cứ dự báo (bắt buộc)" maxLength={2000} multiline /></div>
      </>}
    </CrmRevisionEditor>}
  </Panel>
}
