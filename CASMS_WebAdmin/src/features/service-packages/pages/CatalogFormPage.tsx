import { ServiceHoursEditor } from '../components/ServiceHoursEditor'
import { ApiError, apiRequest } from '@/shared/api'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { EditorLayout, useUnsavedFormGuard } from '@/shared/ui'
import { FormErrorSummary } from '@/shared/ui'
import { useCallback, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { readinessContextReturn } from '@/shared/lib/cruise-context'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Button, ButtonLink, Field, FormSection, Notice, PageHeader, Panel } from '@/shared/ui'
import { servicePackageApi } from '../api/service-package-api'
import { CatalogFrame, CatalogState } from '../components/CatalogUI'
import { formatCatalogType, catalogConfig, servicePurchaseFlags, serviceUsagePolicyLabels, type CatalogItem, type CatalogKind } from '../model/catalog'
import { catalogDraft, packageTypes, serviceTypes, productTypes, catalogPermission, emptyCatalogDraft, validateCatalogDraft, catalogMatchesDraft, type CatalogDraft } from '../model/catalog-editor'
import styles from '../components/Catalog.module.css'

const serviceCategoryLabelsVi: Record<string, string> = {
  'beverage': 'Đồ uống',
  'cabin services': 'Dịch vụ cabin',
  'dining': 'Ẩm thực',
  'entertainment and activities': 'Giải trí & Hoạt động',
  'entertainment': 'Giải trí',
  'food & beverage': 'Ẩm thực & Đồ uống',
  'internet': 'Internet & Kết nối',
  'internet and connectivity': 'Internet & Kết nối',
  'connectivity': 'Internet & Kết nối',
  'kids & family': 'Trẻ em & Gia đình',
  'childcare & family': 'Trẻ em & Gia đình',
  'childcare and family': 'Trẻ em & Gia đình',
  'laundry': 'Giặt là',
  'medical': 'Y tế',
  'medical assistance': 'Hỗ trợ y tế',
  'photography': 'Nhiếp ảnh',
  'retail': 'Mua sắm',
  'shopping and retail': 'Mua sắm & Bán lẻ',
  'shore excursion': 'Tham quan bờ',
  'shore excursions': 'Tour tham quan bờ',
  'spa & wellness': 'Spa & Chăm sóc sức khỏe',
  'spa and wellness': 'Spa & Chăm sóc sức khỏe',
  'transportation': 'Đưa đón',
  'wellness': 'Chăm sóc sức khỏe',
}
const serviceUnitPresets = [
  { code: 'SESSION', label: 'Buổi / lượt phục vụ' },
  { code: 'HOUR', label: 'Giờ' },
  { code: 'DAY', label: 'Ngày' },
  { code: 'TRIP', label: 'Trọn chuyến' },
  { code: 'ITEM', label: 'Món / sản phẩm' },
  { code: 'GLASS', label: 'Ly' },
  { code: 'BOTTLE', label: 'Chai' },
  { code: 'PERSON', label: 'Hành khách' },
  { code: 'CABIN', label: 'Phòng' },
  { code: 'GB', label: 'Dung lượng Internet (GB)' },
] as const

const serviceTimeZoneOptions = [
  { value: 'Asia/Ho_Chi_Minh', label: 'Giờ Việt Nam (UTC+7 · Asia/Ho_Chi_Minh)' },
  { value: 'Asia/Bangkok', label: 'Giờ Bangkok (UTC+7 · Asia/Bangkok)' },
  { value: 'Asia/Singapore', label: 'Giờ Singapore (UTC+8 · Asia/Singapore)' },
  { value: 'Asia/Hong_Kong', label: 'Giờ Hồng Kông (UTC+8 · Asia/Hong_Kong)' },
  { value: 'Asia/Tokyo', label: 'Giờ Tokyo (UTC+9 · Asia/Tokyo)' },
  { value: 'Asia/Seoul', label: 'Giờ Seoul (UTC+9 · Asia/Seoul)' },
  { value: 'UTC', label: 'Giờ phối hợp quốc tế (UTC)' },
] as const

const localizeCategoryName = (name: string) => serviceCategoryLabelsVi[name.trim().toLowerCase()] ?? name

function CatalogFormPage({ kind }: { kind: CatalogKind }) {
  const { id } = useParams()
  const access = useSessionAccess()
  const [params] = useSearchParams(), returnTo = readinessContextReturn(params, kind === 'packages' ? 'PACKAGE' : kind.toUpperCase(), id)
  const load = useCallback((signal: AbortSignal) => id ? servicePackageApi.get(kind, id, signal) : Promise.resolve(null), [kind, id])
  const query = useReadQuery(`catalog-form:${access.userId}:${kind}:${id}`, load)
  return <CatalogFrame><PageHeader title={`${id ? 'Chỉnh sửa' : 'Tạo'} ${catalogConfig[kind].label.toLocaleLowerCase('vi')}`} actions={<ButtonLink tone="secondary" to={returnTo ?? (id ? `${catalogConfig[kind].route}/${id}` : catalogConfig[kind].route)}>Quay lại</ButtonLink>} />
    {id && <CatalogState {...query} />}
    {(!id || query.data) && (kind === 'packages' && query.data && !['DRAFT', 'ACTIVE', 'INACTIVE'].includes(query.data.status) ? <Notice title="Không thể sửa gói này">Trạng thái gói chưa hỗ trợ chỉnh sửa trực tiếp.</Notice> : <CatalogEditor key={`${kind}:${id}`} kind={kind} initial={query.data ?? undefined} />)}
  </CatalogFrame>
}
function CatalogEditor({ kind, initial }: { kind: CatalogKind; initial?: CatalogItem }) {
  const access = useSessionAccess(), navigate = useNavigate()
  const [params] = useSearchParams(), returnTo = readinessContextReturn(params, kind === 'packages' ? 'PACKAGE' : kind.toUpperCase(), initial?.id)
  const [draft, setDraft] = useState<CatalogDraft>(() =>
    initial
      ? { ...catalogDraft(initial), currency: initial.currency?.trim() || 'VND' }
      : { ...emptyCatalogDraft, currency: 'VND' },
  )
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false)
  const [baseline] = useState(draft)
  const beforeIds = useRef<string[] | null>(null)
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline), guard = useUnsavedFormGuard(dirty, busy)
  const lock = useRef(false), form = useRef<HTMLFormElement>(null)
  const allowed = access.canDo(catalogPermission(kind, initial ? 'update' : 'create'))
  const canReadTypes = kind === 'services' ? access.canDo('SERVICE_READ') : kind === 'products' && access.canDo('PRODUCT_MANAGE')
  const knownTypes = useReadQuery(`catalog-types:${access.userId}:${kind}:${canReadTypes}`, useCallback(signal => canReadTypes ? servicePackageApi.list(kind, signal) : Promise.resolve([]), [kind, canReadTypes]))
  const categories = useReadQuery(`service-category-options:${access.userId}:${kind}`, useCallback(signal => kind === 'services' ? apiRequest<{ id: string; name: string }[]>('/servicepackage/service-categories', { signal }) : Promise.resolve([]), [kind]))
  const typeOptions = new Map(Object.entries(kind === 'packages' ? packageTypes : kind === 'services' ? serviceTypes : productTypes))
  for (const row of knownTypes.data ?? []) if (row.type.trim() && row.type.length <= 50 && !typeOptions.has(row.type)) typeOptions.set(row.type, formatCatalogType(row.type))
  if (initial?.type && !typeOptions.has(initial.type)) typeOptions.set(initial.type, formatCatalogType(initial.type))
  const activePackageMetadataOnly = kind === 'packages' && initial?.status === 'ACTIVE'
  const currencyLabel = draft.currency.trim() || 'VND'
  const showCurrencySelect = Boolean(initial && draft.currency && draft.currency !== 'VND')
  const kindLabelLower = catalogConfig[kind].label.toLocaleLowerCase('vi')
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (lock.current || !allowed || uncertain) return
    if (activePackageMetadataOnly && (draft.price !== baseline.price || draft.type !== baseline.type || draft.currency !== baseline.currency)) { setError('Giá và loại gói đang phát hành được khóa. Tải lại dữ liệu trước khi sửa mô tả.'); return }
    const invalid = validateCatalogDraft(kind, draft); setErrors(invalid); setError('')
    if (Object.keys(invalid).length) { form.current?.querySelector<HTMLElement>(`[name="${Object.keys(invalid)[0]}"]`)?.focus(); return }
    beforeIds.current = knownTypes.data?.map(row => row.id) ?? null
    lock.current = true; setBusy(true)
    try { if (initial && kind === 'packages') { const latest = await servicePackageApi.get(kind, initial.id); if (latest.status !== initial.status || !catalogMatchesDraft(kind, latest, baseline)) throw new Error('Gói đã thay đổi trên máy chủ. Nội dung nhập được giữ; tải lại và rà soát trước khi lưu.'); } const saved = await servicePackageApi.save(kind, draft, initial?.id); if (initial && saved.id !== initial.id || !catalogMatchesDraft(kind, saved, draft)) throw new Error('Phản hồi chưa xác nhận đúng nội dung đã lưu.'); const persisted = await servicePackageApi.get(kind, saved.id); if (persisted.id !== saved.id || !catalogMatchesDraft(kind, persisted, draft)) throw new Error('Chưa đối chiếu được nội dung danh mục đã lưu.'); guard.allowLeave(); navigate(returnTo ?? `${catalogConfig[kind].route}/${saved.id}`) }
    catch (reason) { setUncertain(mutationOutcomeUnknown(reason)); setError(reason instanceof ApiError && reason.code === 'PACKAGE_ACTIVE_COMMERCIAL_LOCKED' ? 'Giá gói đang phát hành được khóa. Nội dung nhập được giữ; tải lại gói để rà soát trước khi lưu.' : reason instanceof Error ? reason.message : 'Chưa lưu được danh mục. Dữ liệu đã nhập được giữ lại.') }
    finally { lock.current = false; setBusy(false) }
  }
  async function reconcile() {
    if (lock.current) return
    lock.current = true; setBusy(true)
    try {
      const rows = initial ? [await servicePackageApi.get(kind, initial.id)] : await servicePackageApi.list(kind)
      const matches = rows.filter(row => (initial ? row.id === initial.id : beforeIds.current !== null && !beforeIds.current.includes(row.id)) && catalogMatchesDraft(kind, row, draft))
      if (matches.length !== 1) { setError('Chưa xác định được đúng bản ghi đã lưu. Không tự gửi lại thao tác.'); return }
      setUncertain(false); guard.allowLeave(); navigate(returnTo ?? `${catalogConfig[kind].route}/${matches[0].id}`)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Chưa đối chiếu được dữ liệu.') }
    finally { lock.current = false; setBusy(false) }
  }
  const currencyField = showCurrencySelect && (
    <Field htmlFor="catalog-currency" label="Đơn vị tiền tệ" error={errors.currency}>
      <select id="catalog-currency" name="currency" disabled={busy || activePackageMetadataOnly} value={draft.currency || 'VND'} onChange={event => setDraft({ ...draft, currency: event.target.value })}>
        <option value="VND">VND · Đồng Việt Nam</option>
        {draft.currency === 'USD' && <option value="USD">USD · Đô la Mỹ (dữ liệu cũ)</option>}
      </select>
    </Field>
  )
  return <EditorLayout><Panel><form ref={form} onSubmit={submit} noValidate className={styles.editor}><fieldset disabled={busy || uncertain} className={styles.catalogFields}>
    <div className={styles.fullRow}><FormErrorSummary errors={errors} /></div>
    {knownTypes.error && <Notice title="Chưa cập nhật được các loại đang dùng" tone="warning">Bạn vẫn có thể chọn các loại có sẵn.<Button tone="secondary" onClick={knownTypes.retry}>Tải lại loại</Button></Notice>}
    {!allowed && <Notice title="Chưa có quyền lưu" tone="warning">{access.error || 'Đang tải quyền hoặc tài khoản chưa được cấp quyền thao tác này.'}</Notice>}

    {kind === 'services' && <>
      <FormSection title="1. Thông tin dịch vụ">
        <div data-span="full"><Field htmlFor="catalog-name" label="Tên dịch vụ *" error={errors.name}><input id="catalog-name" name="name" maxLength={200} required disabled={busy} value={draft.name} aria-invalid={Boolean(errors.name)} onChange={event => setDraft({ ...draft, name: event.target.value })} /></Field></div>
        <Field htmlFor="catalog-type" label="Loại dịch vụ *" error={errors.type}><select id="catalog-type" name="type" required aria-invalid={Boolean(errors.type)} value={draft.type} disabled={busy} onChange={event => setDraft({ ...draft, type: event.target.value })}><option value="">Chọn loại dịch vụ</option>{[...typeOptions].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
        <Field htmlFor="catalog-category" label="Nhóm dịch vụ"><select id="catalog-category" disabled={busy || categories.loading || Boolean(categories.error)} value={draft.categoryId} onChange={e => setDraft({ ...draft, categoryId: e.target.value })}><option value="">Chưa chọn nhóm</option>{categories.data?.map(c => <option key={c.id} value={c.id}>{localizeCategoryName(c.name)}</option>)}</select>{categories.error && <Button tone="text" onClick={categories.retry}>Tải lại nhóm dịch vụ</Button>}</Field>
        <div data-span="full"><Field htmlFor="catalog-description" label="Mô tả" error={errors.description}><textarea id="catalog-description" name="description" maxLength={1000} disabled={busy} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} /></Field></div>
      </FormSection>
      <FormSection title="2. Đơn vị, giá và nguồn lực mặc định" columns={showCurrencySelect ? 2 : 3}>
        <Field htmlFor="catalog-unit" label="Đơn vị tính" error={errors.unitCode}>
          <input id="catalog-unit" name="unitCode" list="catalog-unit-presets" maxLength={30} placeholder="VD: Buổi, Giờ, Ngày, Món…" disabled={busy} value={draft.unitCode} onChange={e => setDraft({ ...draft, unitCode: e.target.value })} />
          <datalist id="catalog-unit-presets">{serviceUnitPresets.map(unit => <option key={unit.code} value={unit.code}>{unit.label}</option>)}</datalist>
        </Field>
        <div data-size="compact"><Field htmlFor="catalog-price" label={`Giá (${currencyLabel})`} error={errors.price}><input id="catalog-price" name="price" type="number" min={0} step="any" disabled={busy} value={draft.price} aria-invalid={Boolean(errors.price)} onChange={event => setDraft({ ...draft, price: event.target.value })} /></Field></div>
        {currencyField}
        <div data-size="compact"><Field htmlFor="catalog-capacity" label="Sức chứa mặc định" error={errors.capacity}><input id="catalog-capacity" name="capacity" type="number" min={1} step={1} disabled={busy} value={draft.capacity} aria-invalid={Boolean(errors.capacity)} onChange={event => setDraft({ ...draft, capacity: event.target.value })} /></Field></div>
        <div data-size="compact"><Field htmlFor="catalog-defaultRequiredStaff" label="Số nhân viên cần thiết *" error={errors.defaultRequiredStaff}><input id="catalog-defaultRequiredStaff" name="defaultRequiredStaff" type="number" min={1} step={1} disabled={busy} value={draft.defaultRequiredStaff} aria-invalid={Boolean(errors.defaultRequiredStaff)} onChange={event => setDraft({ ...draft, defaultRequiredStaff: event.target.value })} /></Field></div>
      </FormSection>
      <FormSection title="3. Chính sách đặt trước">
        <Field htmlFor="catalog-schedule" label="Đặt dịch vụ theo lịch" error={errors.requiresSchedule}><select id="catalog-schedule" name="requiresSchedule" disabled={busy} value={draft.requiresSchedule} onChange={e => setDraft({ ...draft, requiresSchedule: e.target.value })}><option value="">{initial ? 'Giữ cấu hình hiện tại' : 'Không bắt buộc đặt lịch (mặc định)'}</option><option value="true">Bắt buộc đặt lịch trước</option><option value="false">Không bắt buộc đặt lịch trước</option></select></Field>
        {draft.requiresSchedule !== 'false' && (
          <>
            <Field htmlFor="catalog-duration" label="Thời lượng mỗi lượt (phút)" error={errors.durationMinutes} hint="Bắt buộc với dịch vụ đặt trước. Dùng để chia khung mở cửa thành các giờ khách có thể đặt."><input id="catalog-duration" type="number" min={1} step={1} disabled={busy} value={draft.durationMinutes} onChange={e=>setDraft({...draft,durationMinutes:e.target.value})}/></Field>
            <Field htmlFor="catalog-notice" label="Thời gian báo trước (phút)" error={errors.advanceNoticeMinutes} hint="Ví dụ: 30 nghĩa là ngừng nhận đặt trước giờ phục vụ 30 phút. Nhập 0 nếu không yêu cầu báo trước."><input id="catalog-notice" type="number" min={0} step={1} disabled={busy} value={draft.advanceNoticeMinutes} onChange={e=>setDraft({...draft,advanceNoticeMinutes:e.target.value})}/></Field>
          </>
        )}
      </FormSection>
      <div className={styles.fullRow}><ServiceHoursEditor value={draft.operatingWindows} periods={initial?.operatingPeriods} allowKeepExisting={Boolean(initial && initial.operatingWindows == null)} error={errors.operatingWindows} onChange={operatingWindows => setDraft({ ...draft, operatingWindows })} /></div>
      <section className={styles.serviceChannels} aria-label="Kênh phục vụ và định mức trước chuyến">
          <FormSection title="Kênh phục vụ và định mức trước chuyến">
            {(Object.keys(servicePurchaseFlags) as (keyof typeof servicePurchaseFlags)[]).map(key =>
              <Field key={key} htmlFor={`catalog-${key}`} label={servicePurchaseFlags[key]} error={errors[key]}>
                <select id={`catalog-${key}`} name={key} value={draft[key]} onChange={e => setDraft({ ...draft, [key]: e.target.value })}>
                  <option value="">{initial ? 'Giữ cấu hình hiện tại' : 'Theo quy tắc hệ thống'}</option><option value="true">Có</option><option value="false">Không</option>
                </select>
              </Field>)}
            <Field htmlFor="catalog-usage-policy" label="Định mức trước chuyến">
              <select id="catalog-usage-policy" value={draft.preCruiseUsagePolicy} onChange={e => setDraft({ ...draft, preCruiseUsagePolicy: e.target.value as CatalogDraft['preCruiseUsagePolicy'] })}>
                <option value="">{initial ? 'Giữ cấu hình hiện tại' : 'Không giới hạn (mặc định)'}</option>
                {Object.entries(serviceUsagePolicyLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </Field>
            {draft.preCruiseUsagePolicy && draft.preCruiseUsagePolicy !== 'UNLIMITED' && <Field htmlFor="catalog-usage-limit" label="Định mức tối đa *" error={errors.preCruiseUsageLimit}>
              <input id="catalog-usage-limit" name="preCruiseUsageLimit" type="number" min={1} step={1} required value={draft.preCruiseUsageLimit} onChange={e => setDraft({ ...draft, preCruiseUsageLimit: e.target.value })} />
            </Field>}
            <Field htmlFor="catalog-usage-zone" label="Múi giờ tính định mức" error={errors.usageTimeZone}>
              <select id="catalog-usage-zone" name="usageTimeZone" disabled={busy} value={draft.usageTimeZone} onChange={e => setDraft({ ...draft, usageTimeZone: e.target.value })}>
                <option value="">Giờ Việt Nam (UTC+7 · mặc định)</option>
                {draft.usageTimeZone && !serviceTimeZoneOptions.some(tz => tz.value === draft.usageTimeZone) && (
                  <option value={draft.usageTimeZone}>{draft.usageTimeZone}</option>
                )}
                {serviceTimeZoneOptions.map(tz => (
                  <option key={tz.value} value={tz.value}>{tz.label}</option>
                ))}
              </select>
            </Field>
          </FormSection>
      </section>
    </>}

    {kind === 'products' && <FormSection title="Thông tin mặt hàng">
      <div data-span="full"><Field htmlFor="catalog-name" label="Tên mặt hàng *" error={errors.name}><input id="catalog-name" name="name" maxLength={200} required disabled={busy} value={draft.name} aria-invalid={Boolean(errors.name)} onChange={event => setDraft({ ...draft, name: event.target.value })} /></Field></div>
      <Field htmlFor="catalog-type" label="Loại mặt hàng *" error={errors.type}><select id="catalog-type" name="type" required aria-invalid={Boolean(errors.type)} value={draft.type} disabled={busy} onChange={event => setDraft({ ...draft, type: event.target.value })}><option value="">Chọn loại mặt hàng</option>{[...typeOptions].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
      <Field htmlFor="catalog-price" label={`Giá bán (${currencyLabel}) *`} error={errors.price}><input id="catalog-price" name="price" type="number" min={0} step="any" required disabled={busy} value={draft.price} aria-invalid={Boolean(errors.price)} onChange={event => setDraft({ ...draft, price: event.target.value })} /></Field>
      {currencyField}
      <Field htmlFor="catalog-description" label="Mô tả" error={errors.description}><textarea id="catalog-description" name="description" maxLength={1000} disabled={busy} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} /></Field>
    </FormSection>}

    {kind === 'packages' && <>
      {activePackageMetadataOnly && <Notice title="Chỉ cập nhật thông tin mô tả" tone="info">Tên, mô tả và thời gian hiệu lực có thể thay đổi; giá, loại gói và quyền lợi đã phát hành được giữ nguyên.</Notice>}
      <FormSection title="Thông tin gói dịch vụ">
        <div data-span="full"><Field htmlFor="catalog-name" label="Tên gói dịch vụ *" error={errors.name}><input id="catalog-name" name="name" maxLength={200} required disabled={busy} value={draft.name} aria-invalid={Boolean(errors.name)} onChange={event => setDraft({ ...draft, name: event.target.value })} /></Field></div>
        <Field htmlFor="catalog-type" label="Loại gói *" error={errors.type}><select id="catalog-type" name="type" required aria-invalid={Boolean(errors.type)} value={draft.type} disabled={busy || activePackageMetadataOnly} onChange={event => setDraft({ ...draft, type: event.target.value })}><option value="">Chọn loại gói</option>{[...typeOptions].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
        <Field htmlFor="catalog-price" label={`Giá gói (${currencyLabel}) *`} error={errors.price}><input id="catalog-price" name="price" type="number" min={0} step="any" required disabled={busy || activePackageMetadataOnly} value={draft.price} aria-invalid={Boolean(errors.price)} onChange={event => setDraft({ ...draft, price: event.target.value })} /></Field>
        {currencyField}
        <Field htmlFor="catalog-description" label="Mô tả" error={errors.description}><textarea id="catalog-description" name="description" maxLength={1000} disabled={busy} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} /></Field>
      </FormSection>
      <FormSection title="Thời gian hiệu lực">
        <Field htmlFor="catalog-startDate" label="Có hiệu lực từ" error={errors.startDate}><input id="catalog-startDate" name="startDate" type="date" disabled={busy} value={draft.startDate} aria-invalid={Boolean(errors.startDate)} onChange={event => setDraft({ ...draft, startDate: event.target.value })} /></Field>
        <Field htmlFor="catalog-endDate" label="Đến hết ngày" error={errors.endDate}><input id="catalog-endDate" name="endDate" type="date" disabled={busy} value={draft.endDate} aria-invalid={Boolean(errors.endDate)} onChange={event => setDraft({ ...draft, endDate: event.target.value })} /></Field>
      </FormSection>
    </>}
  </fieldset>{error && <Notice title={`Chưa lưu được ${kindLabelLower}`} tone="error">{error}{uncertain && <Button tone="secondary" disabled={busy} onClick={() => void reconcile()}>Kiểm tra lại trạng thái vừa gửi</Button>}</Notice>}
    <div className={styles.editorActions}><ButtonLink tone="secondary" to={returnTo ?? (initial ? `${catalogConfig[kind].route}/${initial.id}` : catalogConfig[kind].route)}>Hủy</ButtonLink><Button type="submit" busy={busy} disabled={uncertain || !allowed}>{busy ? 'Đang lưu…' : initial ? 'Lưu thay đổi' : `Tạo ${kindLabelLower}`}</Button></div>
  </form></Panel>{guard.prompt}</EditorLayout>
}
export function ServiceFormPage() { return <CatalogFormPage kind="services" /> }
export function ProductFormPage() { return <CatalogFormPage kind="products" /> }
export function PackageFormPage() { return <CatalogFormPage kind="packages" /> }
