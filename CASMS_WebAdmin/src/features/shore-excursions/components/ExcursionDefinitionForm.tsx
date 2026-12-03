import { useCallback, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { cruiseContextReturn } from '@/shared/lib/cruise-context'
import { Button, EditorLayout, Field, FormErrorSummary, Loading, Notice, useUnsavedFormGuard } from '@/shared/ui'
import { excursionContextApi } from '../api/excursion-context-api'
import {
  definitionStatusLabels,
  definitionStatuses,
  definitionToForm,
  emptyDefinitionForm,
  formToDefinitionRequest,
  validateDefinitionForm,
  type ShoreExcursionDefinition,
  type ShoreExcursionDefinitionFormValues,
  type ShoreExcursionDefinitionRequest,
} from '../model/shore-excursion'
import styles from './ShoreExcursions.module.css'

export function ExcursionDefinitionForm({
  initial,
  busy,
  pending = busy,
  onSave,
}: {
  initial?: ShoreExcursionDefinition
  busy: boolean
  pending?: boolean
  onSave: (request: ShoreExcursionDefinitionRequest, allowLeave: () => void) => Promise<void>
}) {
  const access = useSessionAccess()
  const [params] = useSearchParams()
  const returnTo = cruiseContextReturn(params.get('returnTo'), params.get('cruiseId'))
  const canReadDestinations = access.has('DESTINATION_READ')
  const canReadSuppliers = access.has('SUPPLIER_READ')

  const destinations = useReadQuery(
    `excursion-def-destinations:${access.userId}:${Boolean(initial)}:${canReadDestinations}`,
    useCallback(
      (signal: AbortSignal) => {
        if (!canReadDestinations) return Promise.resolve([])
        return initial ? excursionContextApi.destinations(signal) : excursionContextApi.activeDestinations(signal)
      },
      [canReadDestinations, initial],
    ),
  )
  const suppliers = useReadQuery(
    `excursion-def-suppliers:${access.userId}:${canReadSuppliers}`,
    useCallback(
      (signal: AbortSignal) => (canReadSuppliers ? excursionContextApi.suppliers(signal) : Promise.resolve([])),
      [canReadSuppliers],
    ),
  )

  const [values, setValues] = useState<ShoreExcursionDefinitionFormValues>(() =>
    initial ? definitionToForm(initial) : { ...emptyDefinitionForm },
  )
  const [baseline] = useState(() => structuredClone(values))
  const dirty = (Object.keys(values) as (keyof ShoreExcursionDefinitionFormValues)[]).some(
    (key) => !Object.is(values[key], baseline[key]),
  )
  const guard = useUnsavedFormGuard(dirty, pending)
  const [errors, setErrors] = useState<Partial<Record<keyof ShoreExcursionDefinitionFormValues, string>>>({})
  const [contextError, setContextError] = useState('')

  const permitted = access.roles.includes('ACTIVITY_SERVICE_MANAGER') && access.canDo(initial ? 'EXCURSION_UPDATE' : 'EXCURSION_CREATE')

  function change<K extends keyof ShoreExcursionDefinitionFormValues>(key: K, value: ShoreExcursionDefinitionFormValues[K]) {
    setValues((previous) => ({ ...previous, [key]: value }))
    setErrors((previous) => {
      if (!previous[key]) return previous
      const next = { ...previous }
      delete next[key]
      return next
    })
    setContextError('')
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !permitted) return
    if (destinations.loading || suppliers.loading || destinations.error || suppliers.error) {
      setContextError('Chưa tải đủ danh sách điểm đến và nhà cung cấp. Vui lòng thử tải lại.')
      return
    }
    setContextError('')
    const next = validateDefinitionForm(values)
    const selectedDest = destinations.data?.find((d) => d.destinationId === values.destinationId)
    if (!next.destinationId && (!selectedDest || (!initial && selectedDest.status && selectedDest.status !== 'ACTIVE'))) {
      next.destinationId = 'Chọn điểm đến đang hoạt động.'
    }
    if (!next.supplierId && !suppliers.data?.some((s) => s.supplierId === values.supplierId)) {
      next.supplierId = 'Chọn nhà cung cấp từ danh sách.'
    }
    setErrors(next)
    const first = Object.keys(next)[0]
    if (first) {
      event.currentTarget.querySelector<HTMLElement>(`[name="${first}"]`)?.focus()
      return
    }
    void onSave(formToDefinitionRequest(values), guard.allowLeave)
  }

  const showCurrencySelect = Boolean(values.defaultPrice.trim()) && values.currencyCode === 'USD'
  const currencyLabel = values.currencyCode || 'VND'
  const backTo = returnTo ?? (initial ? `/asm/catalog/excursions/${initial.definitionId}?kind=definition` : '/asm/catalog/excursions')

  return (
    <>
      {guard.prompt}
      {(destinations.loading || suppliers.loading) && <Loading label="Đang tải điểm đến và nhà cung cấp…" />}
      {[destinations, suppliers].map(
        (query, index) =>
          query.error && (
            <Notice key={index} tone="error" title={`Không tải được ${index ? 'nhà cung cấp' : 'điểm đến'}`}>
              {query.error.message}
              <Button tone="secondary" onClick={query.retry}>Thử lại</Button>
            </Notice>
          ),
      )}
      {!canReadDestinations && (
        <Notice tone="warning" title="Thiếu quyền đọc điểm đến">
          Cần quyền đọc danh mục điểm đến để tạo hoặc cập nhật tour trên bờ.
        </Notice>
      )}
      {!canReadSuppliers && (
        <Notice tone="warning" title="Thiếu quyền đọc nhà cung cấp">
          Cần quyền đọc nhà cung cấp để tạo hoặc cập nhật tour trên bờ.
        </Notice>
      )}
      {contextError && <Notice tone="error" title="Kiểm tra thông tin liên quan">{contextError}</Notice>}

      <EditorLayout>
        <form className={styles.form} onSubmit={submit} noValidate>
          <fieldset disabled={busy || !permitted}>
            <div className={styles.fullRow}><FormErrorSummary errors={errors} /></div>
            <Field htmlFor="def-destinationId" label="1. Điểm đến *" error={errors.destinationId}>
              <select
                id="def-destinationId"
                name="destinationId"
                required
                value={values.destinationId}
                disabled={!canReadDestinations || destinations.loading || Boolean(destinations.error)}
                aria-invalid={Boolean(errors.destinationId)}
                onChange={(e) => change('destinationId', e.target.value)}
              >
                <option value="">Chọn điểm đến</option>
                {(destinations.data ?? []).map((item) => (
                  <option key={item.destinationId} value={item.destinationId} disabled={item.status != null && item.status !== 'ACTIVE'}>
                    {item.destinationName}{item.country ? ` · ${item.country}` : ''}{item.status && item.status !== 'ACTIVE' ? ' · Ngừng hoạt động' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Field htmlFor="def-supplierId" label="2. Nhà cung cấp *" error={errors.supplierId}>
              <select
                id="def-supplierId"
                name="supplierId"
                required
                value={values.supplierId}
                disabled={!canReadSuppliers || suppliers.loading || Boolean(suppliers.error)}
                aria-invalid={Boolean(errors.supplierId)}
                onChange={(e) => change('supplierId', e.target.value)}
              >
                <option value="">Chọn nhà cung cấp</option>
                {(suppliers.data ?? []).map((item) => (
                  <option key={item.supplierId} value={item.supplierId}>
                    {item.supplierName}
                    {item.status !== 'ACTIVE' ? ' · Ngừng hoạt động' : item.verificationStatus !== 'VERIFIED' ? ' · Chưa xác minh' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <div className={styles.fullRow}>
              <Field htmlFor="def-excursionName" label="3. Tên tour trên bờ *" error={errors.excursionName}>
                <input
                  id="def-excursionName"
                  name="excursionName"
                  required
                  maxLength={250}
                  value={values.excursionName}
                  aria-invalid={Boolean(errors.excursionName)}
                  onChange={(e) => change('excursionName', e.target.value)}
                />
              </Field>
            </div>
            <Field htmlFor="def-defaultMeetingPoint" label="Điểm tập trung dự kiến" error={errors.defaultMeetingPoint}>
              <input
                id="def-defaultMeetingPoint"
                name="defaultMeetingPoint"
                maxLength={250}
                value={values.defaultMeetingPoint}
                aria-invalid={Boolean(errors.defaultMeetingPoint)}
                onChange={(e) => change('defaultMeetingPoint', e.target.value)}
              />
            </Field>
            <Field htmlFor="def-status" label="Trạng thái danh mục" hint="Chỉ tour Đang áp dụng mới được chọn khi bố trí vào lần ghé cảng.">
              <select
                id="def-status"
                name="status"
                value={values.status}
                onChange={(e) => change('status', e.target.value as ShoreExcursionDefinitionFormValues['status'])}
              >
                {definitionStatuses.map((status) => (
                  <option key={status} value={status}>{definitionStatusLabels[status]}</option>
                ))}
              </select>
            </Field>
            <Field htmlFor="def-estimatedDurationMinutes" label="4. Thời lượng dự kiến (phút) *" error={errors.estimatedDurationMinutes}>
              <input
                id="def-estimatedDurationMinutes"
                name="estimatedDurationMinutes"
                type="number"
                min={1}
                max={2147483647}
                step={1}
                required
                value={values.estimatedDurationMinutes}
                aria-invalid={Boolean(errors.estimatedDurationMinutes)}
                onChange={(e) => change('estimatedDurationMinutes', e.target.value)}
              />
            </Field>
            <Field htmlFor="def-defaultMaximumCapacity" label="5. Sức chứa mặc định" error={errors.defaultMaximumCapacity}>
              <input
                id="def-defaultMaximumCapacity"
                name="defaultMaximumCapacity"
                type="number"
                min={1}
                max={2147483647}
                step={1}
                value={values.defaultMaximumCapacity}
                aria-invalid={Boolean(errors.defaultMaximumCapacity)}
                onChange={(e) => change('defaultMaximumCapacity', e.target.value)}
              />
            </Field>
            <Field htmlFor="def-defaultMinimumParticipants" label="Số khách tối thiểu mặc định" error={errors.defaultMinimumParticipants}>
              <input
                id="def-defaultMinimumParticipants"
                name="defaultMinimumParticipants"
                type="number"
                min={1}
                max={2147483647}
                step={1}
                value={values.defaultMinimumParticipants}
                aria-invalid={Boolean(errors.defaultMinimumParticipants)}
                onChange={(e) => change('defaultMinimumParticipants', e.target.value)}
              />
            </Field>
            <Field htmlFor="def-defaultRequiredStaffCount" label="6. Số nhân viên phục vụ mặc định *" error={errors.defaultRequiredStaffCount}>
              <input
                id="def-defaultRequiredStaffCount"
                name="defaultRequiredStaffCount"
                type="number"
                min={1}
                max={2147483647}
                step={1}
                required
                value={values.defaultRequiredStaffCount}
                aria-invalid={Boolean(errors.defaultRequiredStaffCount)}
                onChange={(e) => change('defaultRequiredStaffCount', e.target.value)}
              />
            </Field>
            <Field htmlFor="def-defaultPrice" label={`7. Giá tham chiếu (${currencyLabel})`} error={errors.defaultPrice}>
              <input
                id="def-defaultPrice"
                name="defaultPrice"
                type="text"
                inputMode="decimal"
                value={values.defaultPrice}
                aria-invalid={Boolean(errors.defaultPrice)}
                onChange={(e) => change('defaultPrice', e.target.value)}
              />
            </Field>
            {showCurrencySelect && (
              <Field htmlFor="def-currencyCode" label="Đơn vị tiền tệ" error={errors.currencyCode}>
                <select id="def-currencyCode" name="currencyCode" value={values.currencyCode} onChange={(e) => change('currencyCode', e.target.value)}>
                  <option value="VND">VND · Đồng Việt Nam</option>
                  <option value="USD">USD · Đô la Mỹ (dữ liệu cũ)</option>
                </select>
              </Field>
            )}
            <div className={styles.fullRow}>
              <Field htmlFor="def-description" label="Mô tả" error={errors.description}>
                <textarea
                  id="def-description"
                  name="description"
                  rows={3}
                  maxLength={2000}
                  value={values.description}
                  aria-invalid={Boolean(errors.description)}
                  onChange={(e) => change('description', e.target.value)}
                />
              </Field>
            </div>
            <div className={styles.fullRow}>
              <Field htmlFor="def-notes" label="Ghi chú vận hành" error={errors.notes}>
                <textarea
                  id="def-notes"
                  name="notes"
                  rows={2}
                  value={values.notes}
                  aria-invalid={Boolean(errors.notes)}
                  onChange={(e) => change('notes', e.target.value)}
                />
              </Field>
            </div>
            <div className={styles.actions}>
              <Link className={styles.link} to={backTo}>Quay lại</Link>
              {permitted && (
                <Button
                  type="submit"
                  busy={busy}
                  disabled={busy || destinations.loading || suppliers.loading || Boolean(destinations.error || suppliers.error)}
                >
                  {busy ? 'Đang lưu…' : initial ? 'Lưu thay đổi' : 'Lưu tour danh mục'}
                </Button>
              )}
            </div>
          </fieldset>
        </form>
      </EditorLayout>
    </>
  )
}
