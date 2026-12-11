import { PermissionLink as Link } from '@/shared/ui'
import { useCallback, useMemo, useState, type FormEvent } from 'react'

import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Button, ButtonLink, Empty, Field, FormErrorSummary, Loading, Notice, useUnsavedFormGuard } from '@/shared/ui'
import { listExcursionOptions } from '../api/group-context-api'
import { tourGroupApi } from '../api/tour-group-api'
import { canUseGroupExcursion, displayTime, emptyGroupForm, excursionGroupDefaults, formToGroupRequest, groupToForm, inheritedGroupFields, validateGroupForm, type GroupFormValues, type GroupRequest, type TourGroup } from '../model/tour-group'
import styles from './TourGroups.module.css'

const guideRoleLabels: Record<string, string> = {
  ONBOARD_STAFF: 'Nhân viên trên tàu (Ưu tiên)',
  TOUR_COORDINATOR: 'Điều phối viên tour',
  PORT_COORDINATOR: 'Điều phối viên cảng',
  ACTIVITY_SERVICE_MANAGER: 'Quản lý hoạt động và dịch vụ',
  ACTIVITY_STAFF: 'Nhân viên hoạt động',
  COORDINATOR: 'Điều phối viên',
}

type InheritedField = typeof inheritedGroupFields[number]
const fields: { key: InheritedField; label: string; type?: string; maxLength?: number }[] = [
  { key: 'maximumCapacity', label: 'Sức chứa tối đa', type: 'number' },
  { key: 'meetingPoint', label: 'Điểm tập trung', maxLength: 250 },
  { key: 'plannedDepartureTime', label: 'Giờ khởi hành dự kiến', type: 'datetime-local' },
  { key: 'plannedReturnTime', label: 'Giờ trở về dự kiến', type: 'datetime-local' },
  { key: 'assemblyTime', label: 'Giờ tập trung', type: 'datetime-local' },
]
export function GroupForm({
  initial,
  initialExcursionId = '',
  cancelTo,
  busy,
  onSave,
}: {
  initial?: TourGroup
  initialExcursionId?: string
  cancelTo?: string
  busy: boolean
  onSave: (request: GroupRequest, allowLeave: () => void) => Promise<void>
}) {
  const access = useSessionAccess()
  const fixedExcursionId = initial?.shoreExcursionId || initialExcursionId
  const excursions = useReadQuery(`group-excursion-options:${access.userId}:${fixedExcursionId}`, useCallback(signal => listExcursionOptions(signal, fixedExcursionId || undefined), [fixedExcursionId]))
  const initialGroupId = initial?.tourGroupId ?? null
  const canLoadGuides = Boolean(initialGroupId && (access.canDo('TOUR_GROUP_GUIDE_ASSIGN')))
  const guideOptionsQuery = useReadQuery(
    `group-form-guide-options:${access.userId ?? 'anon'}:${initialGroupId ?? 'new'}:${canLoadGuides}`,
    useCallback(
      (signal) => (canLoadGuides && initialGroupId ? tourGroupApi.coordinatorOptions(initialGroupId, signal) : Promise.resolve([])),
      [canLoadGuides, initialGroupId],
    ),
  )
  const sortedGuideOptions = useMemo(() => {
    const list = [...(guideOptionsQuery.data ?? [])]
    return list.sort((a, b) => {
      const aOnboard = a.roleInCruise.toUpperCase() === 'ONBOARD_STAFF' ? 0 : 1
      const bOnboard = b.roleInCruise.toUpperCase() === 'ONBOARD_STAFF' ? 0 : 1
      if (aOnboard !== bOnboard) return aOnboard - bOnboard
      return a.name.localeCompare(b.name, 'vi')
    })
  }, [guideOptionsQuery.data])
  const [excursionId, setExcursionId] = useState(initial?.shoreExcursionId ?? initialExcursionId)
  const [contextError, setContextError] = useState('')
  const [draft, setDraft] = useState<Partial<GroupFormValues>>(() => {
    if (!initial) return {}
    const saved: Partial<GroupFormValues> = groupToForm(initial)
    for (const key of inheritedGroupFields) if (!saved[key]) delete saved[key]
    return saved
  })
  const [baselineDraft] = useState(() => structuredClone(draft))
  const [baselineExcursion] = useState(excursionId)
  const dirty = excursionId !== baselineExcursion || JSON.stringify(draft) !== JSON.stringify(baselineDraft)
  const guard = useUnsavedFormGuard(dirty, busy)
  const [errors, setErrors] = useState<Partial<Record<keyof GroupFormValues, string>>>({})
  const selected = excursions.data?.find(item => item.shoreExcursionId === excursionId)
  const inherited = excursionGroupDefaults(selected)
  const values: GroupFormValues = { ...emptyGroupForm, ...inherited, ...draft, shoreExcursionId: excursionId }
  const missingFields = fields.filter(field => !inherited[field.key])
  const adjustableFields = fields.filter(field => Boolean(inherited[field.key]))
  const customCount = adjustableFields.filter(field => values[field.key] !== inherited[field.key]).length
  function resetInherited(includeMissing = false) {
    setDraft(previous => {
      const next = { ...previous }
      for (const key of inheritedGroupFields) if (includeMissing || inherited[key]) delete next[key]
      return next
    })
    setErrors({}); setContextError('')
  }
  function change(key: keyof GroupFormValues, value: string) {
    setDraft(previous => ({ ...previous, [key]: value }))
    setErrors(previous => { const next = { ...previous }; delete next[key]; return next })
    setContextError('')
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !access.canDo(initial ? 'TOUR_GROUP_UPDATE' : 'TOUR_GROUP_CREATE')) return
    if (excursions.loading || excursions.error) { setContextError('Chưa tải được chuyến tham quan. Vui lòng tải lại danh sách trước khi lưu.'); return }
    setContextError('')
    const next = validateGroupForm(values, selected, initial?.assignedPassengers ?? 0)
    if (!selected) next.shoreExcursionId = 'Chọn chuyến tham quan từ danh sách đã tải.'
    setErrors(next)
    const first = Object.keys(next)[0]
    if (first) {
      const input = event.currentTarget.querySelector<HTMLElement>(`[name="${first}"]`)
      input?.closest('details')?.setAttribute('open', '')
      input?.focus()
      return
    }
    void onSave(formToGroupRequest(values), guard.allowLeave)
  }
  function renderField({ key, label, type = 'text', maxLength }: typeof fields[number]) {
    return <Field key={key} htmlFor={`group-${key}`} label={`${label} *`} error={errors[key]} hint={key === 'maximumCapacity' && selected?.maximumCapacity != null ? `Tối đa ${selected.maximumCapacity} khách, theo sức chứa chuyến tham quan.` : undefined}>
      <input id={`group-${key}`} name={key} type={type} required maxLength={maxLength} value={values[key]}
        min={type === 'number' ? Math.max(1, initial?.assignedPassengers ?? 0) : key === 'plannedDepartureTime' && inherited.plannedDepartureTime ? inherited.plannedDepartureTime : undefined}
        max={type === 'number' ? selected?.maximumCapacity ?? 2147483647 : key === 'plannedReturnTime' && inherited.plannedReturnTime ? inherited.plannedReturnTime : undefined}
        step={type === 'number' ? 1 : type === 'datetime-local' ? 60 : undefined}
        aria-invalid={!!errors[key]} onChange={event => change(key, event.target.value)} />
    </Field>
  }
  if (!initial && !excursions.loading && !excursions.error && excursions.data?.length === 0) {
    return (
      <Empty title="Chưa có chuyến tham quan bờ">
        <p>Cần tạo ít nhất một chuyến tham quan bờ trước khi lập nhóm tour.</p>
        <div className={styles.actions}>
          {access.canDo('EXCURSION_CREATE') && (
            <ButtonLink to="/asm/catalog/excursions/new">+ Tạo tour bờ</ButtonLink>
          )}
          <ButtonLink tone="secondary" to="/asm/catalog/tour-groups">Quay lại</ButtonLink>
        </div>
      </Empty>
    )
  }
  return <>{guard.prompt}
    {excursions.loading && <Loading label="Đang tải chuyến tham quan…" />}
    {excursions.error && <Notice title="Không tải được chuyến tham quan" tone="error">{excursions.error.message}<Button tone="secondary" onClick={excursions.retry}>Thử lại</Button></Notice>}
    {contextError && <Notice title="Kiểm tra chuyến tham quan" tone="error">{contextError}</Notice>}
    <form className={styles.form} onSubmit={submit} noValidate><fieldset disabled={busy}>
      <div className={styles.fullRow}><FormErrorSummary errors={errors} /></div>
      <div className={styles.fullRow}><Field
        htmlFor="group-shoreExcursionId"
        label="Tour trên bờ *"
        error={errors.shoreExcursionId}
        hint={!initial && initialExcursionId && selected ? 'Đã kế thừa tour trên bờ đang mở.' : undefined}
      >
        {fixedExcursionId ? <input id="group-shoreExcursionId" name="shoreExcursionId" readOnly value={selected?.excursionName ?? 'Đang xác minh tour…'} /> : <select
          id="group-shoreExcursionId"
          name="shoreExcursionId"
          required
          value={excursionId}
          disabled={Boolean(initial) || Boolean(initialExcursionId && selected) || excursions.loading || Boolean(excursions.error)}
          onChange={event => { setExcursionId(event.target.value); resetInherited(true) }}
        >
          <option value="">Chọn tour trên bờ</option>
          {excursions.data?.map(item => <option key={item.shoreExcursionId} value={item.shoreExcursionId} disabled={!canUseGroupExcursion(item)}>{item.excursionName}{item.excursionCode ? ` · ${item.excursionCode}` : ''}{item.startTime ? ` · ${displayTime(item.startTime)}` : ''}{!canUseGroupExcursion(item) ? ' · Không khả dụng' : ''}</option>)}
        </select>}
      </Field></div>
      {selected && <>
        <section className={styles.excursionContext} aria-label="Thông tin kế thừa từ tour trên bờ">
          <strong>Thông tin từ tour trên bờ</strong>
          <dl className={styles.contextFacts}>
            <div><dt>Tour trên bờ</dt><dd>{selected.excursionName}</dd></div>
            <div><dt>Sức chứa tối đa</dt><dd>{selected.maximumCapacity == null ? 'Chưa có — bổ sung bên dưới' : `${selected.maximumCapacity} khách`}</dd></div>
            <div><dt>Điểm tập trung</dt><dd>{selected.meetingPoint || 'Chưa có — bổ sung bên dưới'}</dd></div>
            <div><dt>Tập trung / khởi hành</dt><dd>{selected.startTime ? displayTime(selected.startTime) : 'Chưa có — bổ sung bên dưới'}</dd></div>
            <div><dt>Trở về dự kiến</dt><dd>{selected.plannedReturnTime ? displayTime(selected.plannedReturnTime) : 'Chưa có — bổ sung bên dưới'}</dd></div>
          </dl>
          <p className={styles.hint}>{initial || customCount > 0 ? 'Nhóm đang có điều chỉnh riêng.' : 'Nhóm mặc định dùng thông tin của tour.'} <Link className={styles.link} to={`/asm/catalog/excursions/${selected.shoreExcursionId}`}>Xem tour trên bờ</Link></p>
        </section>
        {missingFields.length > 0 && <section className={styles.formSection} aria-labelledby="group-missing-title">
          <h3 id="group-missing-title">Bổ sung thông tin còn thiếu</h3>
          <div className={styles.fieldGrid}>{missingFields.map(renderField)}</div>
        </section>}
        {adjustableFields.length > 0 && <details className={styles.customization} open={initial ? true : undefined}>
          <summary>Điều chỉnh riêng cho nhóm{customCount > 0 && <span className={styles.customCount}>Đã điều chỉnh {customCount} mục</span>}</summary>
          <div className={styles.customizationBody}>
            <div className={styles.fieldGrid}>{adjustableFields.map(renderField)}</div>
            <div className={styles.resetActions}><Button tone="secondary" size="compact" autoWidth onClick={() => resetInherited()}>Khôi phục theo tour</Button></div>
          </div>
        </details>}
        {initial && canLoadGuides && (
          <div className={styles.fullRow}>
            <Field
              htmlFor="group-internalCoordinatorUserId"
              label="Điều phối viên nội bộ"
              error={errors.internalCoordinatorUserId}
              hint={guideOptionsQuery.error ? 'Chưa tải được danh sách nhân sự đang hoạt động của chuyến.' : 'Chọn nhân viên đủ điều kiện đang được phân công trên chuyến. Hướng dẫn viên do nhà cung cấp tour bố trí.'}
            >
              <select
                id="group-internalCoordinatorUserId"
                name="internalCoordinatorUserId"
                disabled={guideOptionsQuery.loading}
                value={values.internalCoordinatorUserId}
                onChange={event => change('internalCoordinatorUserId', event.target.value)}
              >
                <option value="">Chưa phân công điều phối viên</option>
                {values.internalCoordinatorUserId && !sortedGuideOptions.some(item => item.id === values.internalCoordinatorUserId) && (
                  <option value={values.internalCoordinatorUserId}>{initial.internalCoordinatorName || 'Điều phối viên hiện tại'}</option>
                )}
                {sortedGuideOptions.map(item => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {guideRoleLabels[item.roleInCruise.toUpperCase()] ?? item.roleInCruise}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
        {!initial && (
          <p className={styles.hint}>Điều phối viên nội bộ có thể được phân công ngay sau khi tạo nhóm từ danh sách nhân sự đang hoạt động của chuyến.</p>
        )}
        <div className={styles.fullRow}><Field htmlFor="group-supplier-guide" label="Hướng dẫn viên nhà cung cấp" error={errors.supplierGuideReference} hint="Thông tin tham chiếu do nhà cung cấp tour cung cấp; không phải phân công nhân viên nội bộ."><input id="group-supplier-guide" name="supplierGuideReference" maxLength={250} value={values.supplierGuideReference} onChange={event => change('supplierGuideReference', event.target.value)} /></Field></div>
        <div className={styles.fullRow}><Field htmlFor="group-notes" label="Ghi chú riêng cho nhóm" error={errors.notes}><textarea id="group-notes" name="notes" maxLength={500} value={values.notes} aria-invalid={!!errors.notes} onChange={event => change('notes', event.target.value)} /></Field></div>
      </>}
      <div className={styles.actions}><ButtonLink tone="secondary" to={cancelTo || (initial ? `/asm/catalog/tour-groups/${initial.tourGroupId}` : initialExcursionId ? `/asm/catalog/tour-groups?excursionId=${encodeURIComponent(initialExcursionId)}` : '/asm/catalog/tour-groups')}>Hủy</ButtonLink>{access.canDo(initial ? 'TOUR_GROUP_UPDATE' : 'TOUR_GROUP_CREATE') && <Button type="submit" disabled={busy || excursions.loading || Boolean(excursions.error) || !selected}>{busy ? 'Đang lưu…' : initial ? 'Lưu thay đổi' : 'Tạo nhóm'}</Button>}</div>
    </fieldset></form>
  </>
}
