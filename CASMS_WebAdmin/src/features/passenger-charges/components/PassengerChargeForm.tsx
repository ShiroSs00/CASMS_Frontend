import { useCallback, useId, useRef, useState, type FormEvent } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, Loading, Modal, Notice, PageHeader, Panel } from '@/shared/ui'
import { passengerChargeApi, type ChargeFilters, type PortOption } from '../api/passenger-charge-api'
import { canonicalDecimal, effectiveLabel, eventLabels, exactAmount, isTax, passengerLabels, shiftDecimal,
  sourceHref, sourceLabels, trafficLabels, type Charge, type ChargeKind, type ChargeRecord, type Fee } from '../model/passenger-charge'
import styles from './PassengerCharges.module.css'

const labels = {
  tax: { title: 'Danh mục thuế', path: '/operations/tax-rates' },
  fee: { title: 'Phí hành khách tại cảng', path: '/operations/port-passenger-fees' },
}
const regionNames = new Intl.DisplayNames('vi-VN', { type: 'region' })
const countryName = (code: string) => /^[A-Z]{2}$/.test(code) ? regionNames.of(code) ?? code : 'Chưa xác minh'
const options = (rows: Record<string, string>) => Object.entries(rows).map(([value, label]) => <option key={value} value={value}>{label}</option>)
const date = (value: string | null) => value ? value.split('-').reverse().join('/') : 'Không giới hạn'

export function PassengerChargeCatalog({ kind }: { kind: ChargeKind }) {
  const access = useSessionAccess()
  return <Catalog key={`${access.userId}:${kind}`} kind={kind}/>
}

function Catalog({ kind }: { kind: ChargeKind }) {
  const access = useSessionAccess()
  const canEdit = access.roles.includes('OPERATIONS_MANAGER') && access.has('PORT_UPDATE')
  const [filters, setFilters] = useState<ChargeFilters>({})
  const [page, setPage] = useState(0)
  const [editor, setEditor] = useState<{ record?: ChargeRecord; replace: boolean } | null>(null)
  const [notice, setNotice] = useState('')
  const list = useReadQuery(JSON.stringify(['ops-charge', kind, filters]),
    useCallback(signal => passengerChargeApi.list(kind, filters, signal), [kind, filters]))
  const ports = useReadQuery('ops-charge-active-ports', passengerChargeApi.ports)
  const countries = [...new Set((ports.data ?? []).map(port => port.countryCode))].sort()
  const portNames = new Map(ports.data?.map(port => [port.portId, port.portName]))
  const rows = list.data ?? []
  const last = Math.max(0, Math.ceil(rows.length / 15) - 1)
  const current = Math.min(page, last)
  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setFilters(Object.fromEntries(Array.from(fields, ([key, value]) => [key, String(value).trim() || undefined])))
    setPage(0)
  }
  return <div className={styles.workspace}>
    <PageHeader title={labels[kind].title} breadcrumbItems={[{ label: 'Điều hành', to: '/operations' }, { label: labels[kind].title, to: labels[kind].path }]}
      actions={canEdit && <Button disabled={list.stale} onClick={() => { setNotice(''); setEditor({ replace: false }) }}>Thêm {kind === 'tax' ? 'mức thuế' : 'khoản phí'}</Button>}/>
    <nav aria-label="Thuế và phí cảng" className={styles.actions}>
      <ButtonLink tone={kind === 'tax' ? 'primary' : 'secondary'} to={labels.tax.path}>Thuế</ButtonLink>
      <ButtonLink tone={kind === 'fee' ? 'primary' : 'secondary'} to={labels.fee.path}>Phí hành khách tại cảng</ButtonLink>
    </nav>
    {notice && <Notice title="Kết quả cập nhật" tone="success">{notice}</Notice>}
    <Panel>
      <form className={styles.filters} onSubmit={applyFilters}>
        {kind === 'tax' ? <Field htmlFor="charge-code" label="Mã thuế"><input id="charge-code" name="taxCode" maxLength={80} pattern="[A-Z0-9_]+" /></Field>
          : <Field htmlFor="charge-keyword" label="Tìm khoản phí"><input id="charge-keyword" name="keyword" type="search"/></Field>}
        <Field htmlFor="charge-country" label="Mã quốc gia"><input id="charge-country" name="countryCode" list="ops-countries" maxLength={2} pattern="[A-Z]{2}"/></Field>
        <datalist id="ops-countries">{countries.map(code => <option key={code} value={code}>{countryName(code)}</option>)}</datalist>
        {kind === 'fee' && <>
          <Field htmlFor="filter-port" label="Cảng"><select id="filter-port" name="portId"><option value="">Tất cả</option>{(ports.data ?? []).map(row => <option key={row.portId} value={row.portId}>{row.portName}</option>)}</select></Field>
          <Field htmlFor="filter-traffic" label="Tuyến"><select id="filter-traffic" name="trafficScope"><option value="">Tất cả</option>{options(trafficLabels)}</select></Field>
          <Field htmlFor="filter-passenger" label="Hành khách"><select id="filter-passenger" name="passengerScope"><option value="">Tất cả</option>{options(passengerLabels)}</select></Field>
          <Field htmlFor="filter-event" label="Thời điểm thu"><select id="filter-event" name="chargeEvent"><option value="">Tất cả</option>{options(eventLabels)}</select></Field>
        </>}
        <Field htmlFor="charge-date" label="Hiệu lực vào ngày"><input id="charge-date" type="date" name="effectiveOn"/></Field>
        <Field htmlFor="charge-active" label="Kích hoạt"><select id="charge-active" name="active"><option value="">Tất cả</option><option value="true">Đã kích hoạt</option><option value="false">Đã tắt</option></select></Field>
        <Button type="submit" autoWidth>Áp dụng bộ lọc</Button>
      </form>
      {ports.error && kind === 'fee' && <Notice title="Chưa đọc được tên cảng" tone="warning"><Button tone="secondary" onClick={ports.retry}>Tải lại danh mục cảng</Button></Notice>}
      {(list.loading || list.refreshing) && <Loading label="Đang tải danh mục…"/>}
      {list.error && <Notice title="Chưa tải được danh mục" tone="error">{list.error.message}<Button tone="secondary" onClick={list.retry}>Tải lại</Button></Notice>}
      {!list.stale && !rows.length && <Empty title="Không có bản ghi phù hợp"/>}
      {rows.length > 0 && <>
        <DataTable label={labels[kind].title} headers={['Tên và mã', kind === 'tax' ? 'Quốc gia' : 'Cảng và đối tượng thu', kind === 'tax' ? 'Thuế suất' : 'Khoản thu', 'Hiệu lực', 'Căn cứ', ...(canEdit ? ['Thao tác'] : [])]} numericColumns={[2]}>
          {rows.slice(current * 15, current * 15 + 15).map(record => {
            const data = record.data, tax = isTax(data), href = sourceHref(data.sourceUrl)
            return <tr key={record.id}>
              <th scope="row">{data.nameVi}<p>{tax ? data.taxCode : data.feeCode}</p></th>
              <td>{tax ? countryName(data.countryCode) : <>{portNames.get(data.portId) ?? 'Chưa xác minh tên cảng'}<p>{trafficLabels[data.trafficScope]} · {passengerLabels[data.passengerScope]} · {eventLabels[data.chargeEvent]}</p></>}</td>
              <td>{tax ? exactAmount(shiftDecimal(data.rate, 2)) + '%' : <>{exactAmount(data.amount)} {data.currencyCode}<p>{data.vatIncluded ? 'Đã gồm VAT' : 'Chưa gồm VAT'}</p></>}</td>
              <td><p>{date(data.effectiveFrom)} – {date(data.effectiveTo)}</p><Badge label={effectiveLabel(data)}/><p>{data.active ? 'Đã kích hoạt' : 'Đã tắt'}</p></td>
              <td>{href ? <a href={href} target="_blank" rel="noreferrer">{data.sourceRef}</a> : data.sourceRef}{!tax && <p>{sourceLabels[data.sourceKind]}</p>}<p>{data.applicabilityNote}</p></td>
              {canEdit && <td><div className={styles.actions}>
                <Button tone="secondary" size="compact" disabled={list.stale} onClick={() => setEditor({ record, replace: false })}>Sửa hiệu lực</Button>
                <Button tone="secondary" size="compact" disabled={list.stale} onClick={() => setEditor({ record, replace: true })}>Mức mới</Button>
              </div></td>}
            </tr>
          })}
        </DataTable>
        <div className={styles.actions}><span role="status">{rows.length} bản ghi · Trang {current + 1}/{last + 1}</span>
          <Button size="compact" tone="secondary" disabled={current === 0} onClick={() => setPage(current - 1)}>Trang trước</Button>
          <Button size="compact" tone="secondary" disabled={current >= last} onClick={() => setPage(current + 1)}>Trang sau</Button>
        </div>
      </>}
    </Panel>
    {editor && <ChargeEditor kind={kind} countries={countries} ports={ports.data ?? []} portsReady={!ports.stale} canEdit={canEdit} {...editor}
      onClose={() => setEditor(null)} onReload={list.retry} onSaved={saved => {
        setEditor(null); setNotice('Đã đọc lại bản ghi ' + saved.data.nameVi + ' và hiệu lực từ máy chủ.'); list.retry()
      }}/>}
  </div>
}

function ChargeEditor({ kind, record, replace, countries, ports, portsReady, canEdit, onClose, onReload, onSaved }: {
  kind: ChargeKind; record?: ChargeRecord; replace: boolean; countries: string[]; ports: PortOption[]; portsReady: boolean; canEdit: boolean
  onClose: () => void; onReload: () => void; onSaved: (row: ChargeRecord) => void
}) {
  const id = useId(), lock = useRef(false)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [amountError, setAmountError] = useState('')
  const [unknown, setUnknown] = useState(false), [stale, setStale] = useState(false)
  const old = record?.data, tax = kind === 'tax'
  const oldTax = old && isTax(old) ? old : null
  const oldFee = old && !isTax(old) ? old : null
  const periodOnly = !!old && !replace
  const fixed = (key: string) => !!old && (periodOnly || ['taxCode', 'countryCode', 'portId', 'trafficScope', 'passengerScope', 'chargeEvent'].includes(key))

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canEdit || lock.current || unknown || stale || (!tax && !oldFee && !portsReady)) return
    const form = new FormData(event.currentTarget)
    const get = (key: string) => String(form.get(key) ?? (old as unknown as Record<string, unknown> | undefined)?.[key] ?? '').trim()
    const raw = tax ? get('rate') : get('amount')
    const decimal = raw.replace(',', '.')
    setAmountError(''); setError('')
    if (!(tax ? /^\d{1,3}(?:\.\d{1,4})?$/.test(decimal) && Number(decimal) <= 100
      : /^\d{1,15}(?:\.\d{1,4})?$/.test(decimal) && (get('currencyCode') !== 'VND' || !canonicalDecimal(decimal).includes('.')))) {
      setAmountError(tax ? 'Nhập phần trăm từ 0 đến 100, tối đa 4 chữ số thập phân.' : 'Nhập số không âm, tối đa 15 chữ số nguyên và 4 số thập phân. VND dùng số đồng nguyên.')
      return
    }
    const common = { nameVi: get('nameVi'), nameEn: get('nameEn'), effectiveFrom: get('effectiveFrom'), effectiveTo: String(form.get('effectiveTo') ?? '') || null,
      active: get('active') === 'true', sourceRef: get('sourceRef'), sourceUrl: get('sourceUrl') || null, applicabilityNote: get('applicabilityNote') }
    if (common.effectiveTo && common.effectiveTo <= common.effectiveFrom) { setError('Ngày hết hiệu lực phải sau ngày bắt đầu.'); return }
    if (replace && old && common.effectiveFrom <= old.effectiveFrom) { setError('Ngày áp dụng mức mới phải sau ngày bắt đầu của bản ghi cũ.'); return }
    if (common.sourceUrl && !sourceHref(common.sourceUrl) || !common.sourceUrl && (tax || get('sourceKind') === 'PUBLISHED')) {
      setError('Nhập URL căn cứ hợp lệ (HTTP hoặc HTTPS).'); return
    }
    const input: Charge = periodOnly && old ? { ...old, active: common.active, effectiveTo: common.effectiveTo } : tax ? { ...common, taxCode: get('taxCode'), countryCode: get('countryCode'), rate: periodOnly && oldTax ? oldTax.rate : shiftDecimal(decimal, -2) } :
      { ...common, portId: get('portId'), feeCode: get('feeCode'), trafficScope: get('trafficScope') as Fee['trafficScope'],
        passengerScope: get('passengerScope') as Fee['passengerScope'], chargeEvent: get('chargeEvent') as Fee['chargeEvent'],
        amount: canonicalDecimal(decimal), currencyCode: get('currencyCode') as Fee['currencyCode'], vatIncluded: get('vatIncluded') === 'true',
        sourceKind: get('sourceKind') as Fee['sourceKind'] }
    lock.current = true; setBusy(true)
    try { onSaved(await passengerChargeApi.save(kind, input, record)) }
    catch (cause) {
      setUnknown(mutationOutcomeUnknown(cause))
      setStale(cause instanceof ApiError && cause.status === 409 && !cause.code)
      setError(cause instanceof Error ? cause.message : 'Chưa lưu được bản ghi.')
    } finally { lock.current = false; setBusy(false) }
  }

  const textField = (name: string, label: string, value = '', maxLength = 200, required = true, type = 'text') =>
    <Field label={label} htmlFor={id + name} error={name === 'amount' || name === 'rate' ? amountError : undefined}>
      <input id={id + name} name={name} type={type} inputMode={name === 'amount' || name === 'rate' ? 'decimal' : undefined} maxLength={maxLength}
        pattern={name === 'taxCode' ? '[A-Z0-9_]+' : undefined} readOnly={fixed(name)} required={required} defaultValue={value}/></Field>
  const selectField = (name: string, label: string, data: Record<string, string>, value = '') =>
    <Field label={label} htmlFor={id + name}><select id={id + name} name={name} defaultValue={value} disabled={fixed(name)} required>
      <option value="">Chọn</option>{value && !(value in data) && <option value={value}>Giá trị hiện hành</option>}{options(data)}
    </select></Field>
  return <Modal variant="drawer" title={replace ? 'Tạo mức có hiệu lực mới' : periodOnly ? 'Sửa thời hạn và trạng thái' : tax ? 'Thêm mức thuế' : 'Thêm phí hành khách'}
    busy={busy} onClose={onClose} footer={<>
      <Button tone="secondary" data-overlay-dismiss disabled={busy} onClick={onClose}>Đóng</Button>
      <Button type="submit" form={id} busy={busy} disabled={!canEdit || unknown || stale || !tax && !oldFee && !portsReady}>Lưu</Button>
    </>}>
    {error && <Notice title="Chưa lưu được bản ghi" tone="error">{error}</Notice>}
    {(unknown || stale) && <Notice title="Cần đối chiếu lại danh mục" tone="warning">
      <p>Nội dung nhập được giữ trong biểu mẫu. Tải lại danh mục để kiểm tra bản ghi trước khi thực hiện thao tác khác.</p>
      <Button tone="secondary" onClick={onReload}>Tải lại danh mục</Button>
    </Notice>}
    <form id={id} onSubmit={event => void save(event)}>
      <fieldset className={styles.form} disabled={busy || !canEdit}>
        {tax ? <>{textField('taxCode', 'Mã thuế', oldTax?.taxCode, 80)}<Field htmlFor={id + 'countryCode'} label="Mã quốc gia">
          <input id={id + 'countryCode'} name="countryCode" list={id + 'countries'} pattern="[A-Z]{2}" maxLength={2}
            required readOnly={fixed('countryCode')} defaultValue={oldTax?.countryCode}/>
          <datalist id={id + 'countries'}>{countries.map(code => <option key={code} value={code}>{countryName(code)}</option>)}</datalist>
        </Field>
          {textField('rate', 'Thuế suất (%)', oldTax ? shiftDecimal(oldTax.rate, 2) : '', 8)}</> : <>
          {selectField('portId', 'Cảng', Object.fromEntries(ports.map(port => [port.portId, port.portName])), oldFee?.portId)}
          {textField('feeCode', 'Mã phí', oldFee?.feeCode, 80)}
          {selectField('trafficScope', 'Tuyến', trafficLabels, oldFee?.trafficScope)}
          {selectField('passengerScope', 'Đối tượng', passengerLabels, oldFee?.passengerScope)}
          {selectField('chargeEvent', 'Thời điểm thu', eventLabels, oldFee?.chargeEvent)}
          {textField('amount', 'Số tiền mỗi hành khách', oldFee?.amount, 20)}
          {selectField('currencyCode', 'Tiền tệ', { VND: 'VND', USD: 'USD' }, oldFee?.currencyCode)}
          {selectField('vatIncluded', 'Thuế VAT', { true: 'Đã gồm VAT', false: 'Chưa gồm VAT' }, oldFee ? String(oldFee.vatIncluded) : '')}
          {selectField('sourceKind', 'Loại căn cứ', sourceLabels, oldFee?.sourceKind)}
        </>}
        {textField('nameVi', 'Tên tiếng Việt', old?.nameVi)}
        {textField('nameEn', 'Tên tiếng Anh', old?.nameEn)}
        <Field htmlFor={id + 'from'} label="Hiệu lực từ"><input id={id + 'from'} name="effectiveFrom" type="date" readOnly={periodOnly} required defaultValue={replace ? '' : old?.effectiveFrom}/></Field>
        <Field htmlFor={id + 'to'} label="Hết hiệu lực từ" hint="Khoản thu không áp dụng vào ngày này."><input id={id + 'to'} name="effectiveTo" type="date" defaultValue={replace ? '' : old?.effectiveTo ?? ''}/></Field>
        <Field htmlFor={id + 'active'} label="Kích hoạt"><select id={id + 'active'} name="active" defaultValue={String(replace || (old?.active ?? true))}><option value="true">Đã kích hoạt</option><option value="false">Ngừng sử dụng</option></select></Field>
        {textField('sourceRef', 'Căn cứ', old?.sourceRef, 1500)}
        {textField('sourceUrl', 'URL căn cứ', old?.sourceUrl ?? '', 1500, tax, 'url')}
        <Field htmlFor={id + 'note'} label="Phạm vi áp dụng"><textarea id={id + 'note'} name="applicabilityNote" readOnly={periodOnly} maxLength={4000} required defaultValue={old?.applicabilityNote}/></Field>
      </fieldset>
    </form>
  </Modal>
}
