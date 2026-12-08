import { EditorLayout, useUnsavedFormGuard } from '@/shared/ui'
import { FormErrorSummary, FormSection } from '@/shared/ui'
import { DateTime24Field } from '@/shared/components/DateTime24Field'
import { useSessionAccess } from '@/shared/auth'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router'

import {
  formatDateTime,
  regulationInput,
  regulationInstant,
  scopeLabels,
  transitionRegulationDraftType,
  typeLabels,
  unitLabels,
  unitOptionsForRegulationType,
} from '../model/regulation'
import { formatRegulationValue } from '@/shared/i18n/regulation-labels'
import { ApiError } from '@/shared/api'

import { regulationsApi } from '../api/regulations-api'
import type {
  MockRegulation,
  RegulationDraft,
  RegulationScope,
  RegulationType,
  RegulationUnit,
  RegulationUpdate,
} from '../model/regulation'
import {
  AdminFrame,
  Button,
  Field,
  LoadingPanel,
  Notice,
  PageHeader,
  Panel,
} from '../components/RegulationUI'
import styles from '../components/Regulations.module.css'

type FormErrors = Partial<Record<keyof RegulationDraft, string>>

const initialDraft: RegulationDraft = {
  code: '',
  name: '',
  description: '',
  type: 'SPEED',
  scope: 'GLOBAL',
  value: '',
  unit: 'KNOT',
  effectiveFrom: '',
  effectiveTo: null,
}

function validRegulationTime(value:string){try{regulationInstant(value);return true}catch{return false}}

function validate(draft: RegulationDraft) {
  const errors: FormErrors = {}

  const name = draft.name.trim()
  if (!name) errors.name = 'Vui lòng nhập tên quy định.'
  else if (name.length < 3 || name.length > 150) errors.name = 'Tên quy định phải từ 3 đến 150 ký tự.'

  const val = draft.value.trim()
  if (!val) errors.value = 'Vui lòng nhập giá trị quy định.'
  else if (val.length > 100) errors.value = 'Giá trị quy định không được vượt quá 100 ký tự.'
  else if (draft.unit === 'PERCENT') {
    const num = Number(val)
    if (isNaN(num) || num < 0 || num > 100) errors.value = 'Tỷ lệ phần trăm phải từ 0 đến 100.'
  } else if (draft.type === 'SPEED') {
    const num = Number(val)
    if (draft.unit === 'KNOT') {
      if (isNaN(num) || num <= 0 || num > 100) errors.value = 'Tốc độ phải lớn hơn 0 và không vượt quá 100 hải lý/giờ.'
    } else if (isNaN(num) || num <= 0) {
      errors.value = 'Giá trị tốc độ phải là số dương hợp lệ.'
    }
  } else if (draft.type === 'CAPACITY') {
    const num = Number(val)
    if (!Number.isSafeInteger(num) || num <= 0 || num > 100000) errors.value = 'Sức chứa phải là số nguyên dương hợp lệ (1 – 100.000).'
  }

  if (!draft.effectiveFrom) errors.effectiveFrom = 'Vui lòng chọn thời điểm bắt đầu hiệu lực.'
  else if (!validRegulationTime(draft.effectiveFrom)) errors.effectiveFrom = 'Thời điểm bắt đầu không hợp lệ.'

  if (draft.effectiveTo) {
    if (!validRegulationTime(draft.effectiveTo)) errors.effectiveTo = 'Thời điểm kết thúc không hợp lệ.'
    else if (validRegulationTime(draft.effectiveFrom)&&Date.parse(regulationInstant(draft.effectiveTo)) <= Date.parse(regulationInstant(draft.effectiveFrom))) {
      errors.effectiveTo = 'Thời điểm kết thúc phải sau thời điểm bắt đầu.'
    }
  }
  return errors
}

function toDraft(regulation: MockRegulation): RegulationDraft {

  return {
    code: regulation.code,
    name: regulation.name,
    description: regulation.description,
    type: regulation.type,
    scope: regulation.scope,
    value: regulation.value,
    unit: regulation.unit,
    effectiveFrom: regulationInput(regulation.effectiveFrom),
    effectiveTo: regulation.effectiveTo ? regulationInput(regulation.effectiveTo) : null,
  }
}

export function RegulationFormPage() {
  const access = useSessionAccess()
  const { regulationId } = useParams()
  const isEdit = Boolean(regulationId)
  const navigate = useNavigate()
  const [draft, setDraft] = useState<RegulationDraft>(initialDraft)
  const [source, setSource] = useState<MockRegulation | null>(null)
  const [errors, setErrors] = useState<FormErrors>({})
  const [loading, setLoading] = useState(isEdit)
  const [notFound, setNotFound] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const submitLock = useRef(false)
  const guard=useUnsavedFormGuard(!loading&&JSON.stringify(draft)!==JSON.stringify(source?toDraft(source):initialDraft),submitting)

  useEffect(() => {
    if (!regulationId) return
    let active = true
    void regulationsApi.get(regulationId).then((result) => {
      if (!active) return
      if (!result) {
        setNotFound(true)
      } else {
        setSource(result.regulation)
        setDraft(toDraft(result.regulation))
      }
      setLoading(false)
    }).catch((error: unknown) => {
      if (!active) return
      setSubmitError(error instanceof Error ? error.message : 'Không tải được quy định.')
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [regulationId])

  const setValue = <K extends keyof RegulationDraft>(
    key: K,
    value: RegulationDraft[K],
  ) => {
    setDraft((current) => ({ ...current, [key]: value }))
    setErrors((current) => ({ ...current, [key]: undefined }))
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitLock.current || (isEdit && !source)) return
    if (!access.canDo(isEdit ? 'REGULATION_UPDATE' : 'REGULATION_CREATE')) { setSubmitError('Tài khoản chưa có quyền lưu quy định.'); return }
    const nextErrors = validate(draft)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) {
      document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      return
    }
    submitLock.current = true
    setSubmitting(true)
    setSubmitError('')
    try {
      let saved: MockRegulation
      if (source) {
        const update: RegulationUpdate = { ...draft }
        saved = await regulationsApi.update(source.id, update)
      } else {
        saved = await regulationsApi.create(draft)
      }
      guard.allowLeave(); navigate(`/operations/regulations/${saved.id}`)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'DUPLICATE_CODE') {
        setErrors((current) => ({ ...current, code: 'Mã quy định đã tồn tại.' }))
        setSubmitError('Mã quy định đã tồn tại. Vui lòng kiểm tra lại.')
      } else if (error instanceof ApiError && error.code === 'ACTIVE_REGULATION_IMMUTABLE') {
        setSubmitError('Quy định đang có hiệu lực không thể sửa trực tiếp. Hãy tạo phiên bản mới từ trang chi tiết.')
      } else {
        setSubmitError(
          error instanceof ApiError && error.code === 'STALE_DATA'
            ? 'Dữ liệu đã thay đổi. Hãy tải lại bản mới và đối chiếu trước khi lưu.'
            : `${error instanceof ApiError ? error.message : 'Không thể lưu quy định.'} Dữ liệu bạn nhập vẫn được giữ nguyên.`,
        )
      }
    } finally {
      submitLock.current = false
      setSubmitting(false)
    }
  }

  if (loading) {
    return <AdminFrame><LoadingPanel label="Đang tải biểu mẫu…" /></AdminFrame>
  }

  if (notFound) {
    return (
      <AdminFrame>
        <PageHeader title="Không tìm thấy quy định"  />
        <Notice title="Dữ liệu không tồn tại" tone="error">
          <Button onClick={() => navigate('/operations/regulations')} tone="secondary">Về danh sách</Button>
        </Notice>
      </AdminFrame>
    )
  }

  if (isEdit && source?.status === 'ACTIVE') {
    return (
      <AdminFrame>
        <PageHeader
          title="Quy định đang có hiệu lực (chỉ đọc)"
          description={`${source.code} · ${source.name}`}
        />
        <Notice title="Không thể chỉnh sửa trực tiếp quy định đang có hiệu lực" tone="warning">
          <p>Theo quy chuẩn quản lý phiên bản bất biến, hãy tạo phiên bản nháp mới để chỉnh sửa và kích hoạt thay thế.</p>
          <div className={styles.formActions}>
            <Button tone="secondary" onClick={() => navigate(`/operations/regulations/${source.id}`)}>Quay lại chi tiết</Button>
            {access.canDo('REGULATION_CREATE') && (
              <Button
                busy={submitting}
                disabled={submitting}
                onClick={() => {
                  if (submitLock.current) return
                  submitLock.current = true
                  setSubmitting(true)
                  setSubmitError('')
                  void regulationsApi.createVersion(source.id)
                    .then((next) => navigate(`/operations/regulations/${next.id}/edit`))
                    .catch((err: unknown) => setSubmitError(err instanceof Error ? err.message : 'Không tạo được phiên bản mới.'))
                    .finally(() => { submitLock.current = false; setSubmitting(false) })
                }}
              >
                Tạo phiên bản mới
              </Button>
            )}
          </div>
        </Notice>
        {submitError ? <Notice title="Không thể tạo phiên bản mới" tone="error" role="alert">{submitError}</Notice> : null}
      </AdminFrame>
    )
  }

  return (
    <AdminFrame>
      <PageHeader
        title={isEdit ? 'Chỉnh sửa quy định' : 'Tạo quy định'}
        description={
          isEdit
            ? `${source?.code ?? 'Chưa tải được quy định'} · Chỉ các trường được phép mới có thể cập nhật.`
            : 'Quy định mới được lưu ở trạng thái nháp.'
        }
      />
      {submitError ? <Notice title="Không lưu được dữ liệu" tone="error" role="alert">{submitError}</Notice> : null}

      <div className={styles.ruleEditorLayout}>
        <EditorLayout>
          <form noValidate onSubmit={(event) => void submit(event)}>
            <Panel>
              <FormErrorSummary errors={errors} />
              <div className={styles.formGrid}>
                <FormSection title="1. Thông tin chung">
                  <div data-span="full">
                    <Field error={errors.name} htmlFor="name" label="Tên quy tắc *">
                      <input
                        aria-invalid={Boolean(errors.name)}
                        data-form-error={Boolean(errors.name)}
                        id="name"
                        maxLength={150}
                        placeholder="VD: Giới hạn tốc độ khi vào vùng neo đậu"
                        onChange={(event) => setValue('name', event.target.value)}
                        value={draft.name}
                      />
                    </Field>
                  </div>
                  <div data-span="full">
                    <Field htmlFor="description" label="Mô tả chi tiết">
                      <textarea
                        id="description"
                        rows={3}
                        placeholder="Mô tả điều kiện áp dụng và lưu ý vận hành (tùy chọn)"
                        onChange={(event) => setValue('description', event.target.value)}
                        value={draft.description}
                      />
                    </Field>
                  </div>
                </FormSection>

                <FormSection title="2. Điều kiện kiểm tra">
                  <Field htmlFor="type" label="Loại quy tắc *">
                    <select
                      id="type"
                      onChange={(event) => {
                        const nextType = event.target.value as RegulationType
                        setDraft((current) => transitionRegulationDraftType(current, nextType))
                        setErrors((current) => ({ ...current, type: undefined, unit: undefined, value: undefined }))
                      }}
                      value={draft.type}
                    >
                      <option value="SPEED">Tốc độ</option>
                      <option value="CAPACITY">Sức chứa</option>
                      <option value="SAFETY">An toàn</option>
                      <option value="WEATHER">Thời tiết</option>
                      <option value="ENVIRONMENT">Môi trường</option>
                      <option value="HEALTH">Sức khỏe</option>
                    </select>
                  </Field>
                  <Field
                    htmlFor="unit"
                    label="Đơn vị đo"
                    hint="Danh sách đơn vị tự động điều chỉnh theo loại quy tắc."
                  >
                    <select
                      id="unit"
                      onChange={(event) =>
                        setValue('unit', (event.target.value || null) as RegulationUnit | null)
                      }
                      value={draft.unit ?? ''}
                    >
                      {draft.type !== 'SPEED' && draft.type !== 'CAPACITY' && (
                        <option value="">Không áp dụng</option>
                      )}
                      {unitOptionsForRegulationType(draft.type, source?.unit).map((unitCode) => (
                        <option key={unitCode} value={unitCode}>
                          {unitLabels[unitCode]}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <div data-span="full">
                    <Field error={errors.value} htmlFor="value" label="Giá trị áp dụng *">
                      <input
                        aria-invalid={Boolean(errors.value)}
                        data-form-error={Boolean(errors.value)}
                        id="value"
                        placeholder={draft.type === 'SPEED' ? 'VD: 12' : draft.type === 'CAPACITY' ? 'VD: 250' : 'Nhập ngưỡng hoặc điều kiện kiểm tra'}
                        onChange={event => setValue('value', event.target.value)}
                        maxLength={100}
                        value={draft.value}
                      />
                    </Field>
                  </div>
                </FormSection>

                <FormSection title="3. Phạm vi áp dụng">
                  <div data-span="full">
                    <Field
                      htmlFor="scope"
                      label="Phạm vi *"
                      hint={
                        draft.scope === 'GLOBAL'
                          ? 'Áp dụng chung cho toàn hệ thống sau khi được kích hoạt.'
                          : draft.scope === 'SHIP'
                            ? 'Sau khi lưu nháp, bạn có thể gán cụ thể từng tàu tại trang chi tiết quy tắc.'
                            : 'Sau khi lưu nháp, bạn có thể gán cụ thể từng chuyến khởi hành tại trang chi tiết quy tắc.'
                      }
                    >
                      <select
                        id="scope"
                        onChange={(event) => setValue('scope', event.target.value as RegulationScope)}
                        value={draft.scope}
                      >
                        <option value="GLOBAL">Toàn hệ thống</option>
                        <option value="SHIP">Theo tàu</option>
                        <option value="CRUISE">Theo chuyến khởi hành</option>
                      </select>
                    </Field>
                  </div>
                </FormSection>

                <FormSection title="4. Thời gian hiệu lực">
                  <DateTime24Field
                    error={errors.effectiveFrom}
                    id="effective-from"
                    label="Bắt đầu hiệu lực *"
                    required
                    onChange={(val) => setValue('effectiveFrom', val)}
                    value={draft.effectiveFrom}
                  />
                  <DateTime24Field
                    error={errors.effectiveTo}
                    id="effective-to"
                    label="Kết thúc hiệu lực (tùy chọn)"
                    onChange={(val) => setValue('effectiveTo', val || null)}
                    value={draft.effectiveTo ?? ''}
                  />
                </FormSection>
              </div>
              <div className={styles.formActions}>
                <Button
                  disabled={submitting}
                  onClick={() => navigate(source ? `/operations/regulations/${source.id}` : '/operations/regulations')}
                  tone="secondary"
                >
                  Hủy
                </Button>
                {access.canDo(isEdit ? 'REGULATION_UPDATE' : 'REGULATION_CREATE') && (
                  <Button
                    disabled={submitting || !access.canDo(isEdit ? 'REGULATION_UPDATE' : 'REGULATION_CREATE') || (isEdit && !source)}
                    type="submit"
                  >
                    {submitting ? 'Đang lưu…' : isEdit ? 'Lưu thay đổi' : 'Tạo quy tắc'}
                  </Button>
                )}
              </div>
            </Panel>
          </form>
        </EditorLayout>

        <aside className={styles.ruleSummarySticky} aria-label="Tóm tắt cấu hình quy tắc">
          <Panel title="Tóm tắt cấu hình">
            <dl className={styles.regulationFacts}>
              <dt>Tên quy tắc</dt>
              <dd>{draft.name.trim() || 'Chưa nhập tên'}</dd>
              <dt>Loại &amp; giá trị</dt>
              <dd>
                {typeLabels[draft.type]}
                {' · '}
                {draft.value.trim() ? formatRegulationValue(draft.value.trim(), draft.unit) : 'Chưa nhập giá trị'}
              </dd>
              <dt>Phạm vi áp dụng</dt>
              <dd>{scopeLabels[draft.scope]}</dd>
              <dt>Thời gian hiệu lực (giờ Việt Nam)</dt>
              <dd>
                {draft.effectiveFrom && validRegulationTime(draft.effectiveFrom)
                  ? `Từ ${formatDateTime(regulationInstant(draft.effectiveFrom))}`
                  : 'Chưa chọn thời điểm bắt đầu'}
                <br />
                {draft.effectiveTo && validRegulationTime(draft.effectiveTo)
                  ? `Đến ${formatDateTime(regulationInstant(draft.effectiveTo))}`
                  : 'Không giới hạn thời điểm kết thúc'}
              </dd>
              <dt>Trạng thái lưu</dt>
              <dd>
                {isEdit
                  ? 'Cập nhật bản nháp hiện tại. Cần kích hoạt tại trang chi tiết để áp dụng.'
                  : 'Lưu mới ở trạng thái Bản nháp (không tự động kích hoạt).'}
              </dd>
            </dl>
          </Panel>
        </aside>
      </div>
      {guard.prompt}
    </AdminFrame>
  )
}
