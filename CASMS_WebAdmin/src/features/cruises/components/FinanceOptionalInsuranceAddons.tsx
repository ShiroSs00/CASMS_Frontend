import { useMemo, useRef, useState, type FormEvent } from 'react'
import { ApiError } from '@/shared/api'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, DataTable, Empty, Field, Modal, Notice, Panel } from '@/shared/ui'
import {
  createOptionalInsuranceAddon,
  getInsurance,
  type OptionalInsuranceAddon,
} from '../api/insurance-api'
import { validateCoveragePeriod, validateMoneyDecimal } from '../model/insurance-contract'
import type { InsuranceSupplierOption } from '../model/finance-insurance-workflow'
import styles from './FinanceInsurance.module.css'

const fmtVnd = (v: string | number | null | undefined) => {
  if (v === null || v === undefined || v === '') return '—'
  const n = Number(v)
  return Number.isFinite(n) ? `${n.toLocaleString('vi-VN')} ₫` : String(v)
}

const formatError = (cause: unknown, fallback: string) =>
  cause instanceof ApiError
    ? (cause.code ? businessErrorMessage(cause.code, cause.message || fallback) : cause.message || fallback)
    : cause instanceof Error
      ? cause.message || fallback
      : fallback

const addonStatusLabels: Record<string, { label: string; tone: 'success' | 'info' | 'neutral' }> = {
  ACTIVE: { label: 'Đang hiệu lực', tone: 'success' },
  CONFIRMED: { label: 'Đã xác nhận', tone: 'success' },
  DRAFT: { label: 'Bản nháp', tone: 'neutral' },
}

export function FinanceOptionalInsuranceAddons({
  cruiseId,
  addons,
  suppliers,
  disabled,
  onReload,
}: {
  cruiseId: string
  addons: readonly OptionalInsuranceAddon[]
  suppliers: InsuranceSupplierOption[]
  disabled: boolean
  onReload: () => void
}) {
  const [modalOpen, setModalOpen] = useState(false)
  const [supplierId, setSupplierId] = useState('')
  const [planCode, setPlanCode] = useState('')
  const [premiumPerPersonDayVnd, setPremiumPerPersonDayVnd] = useState('')
  const [sumInsuredVnd, setSumInsuredVnd] = useState('')
  const [validFrom, setValidFrom] = useState('')
  const [validTo, setValidTo] = useState('')
  const [policyReference, setPolicyReference] = useState('')
  const [coverageTerms, setCoverageTerms] = useState('')
  const [exclusions, setExclusions] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [uncertainNotice, setUncertainNotice] = useState('')
  const [feedback, setFeedback] = useState('')
  const lock = useRef(false)

  const supplierNameById = useMemo(
    () => new Map(suppliers.map(s => [s.supplierId, s.name])),
    [suppliers],
  )

  function openModal() {
    setFormError('')
    setUncertainNotice('')
    setSupplierId(suppliers[0]?.supplierId ?? '')
    setPlanCode('')
    setPremiumPerPersonDayVnd('')
    setSumInsuredVnd('')
    setValidFrom('')
    setValidTo('')
    setPolicyReference('')
    setCoverageTerms('')
    setExclusions('')
    setModalOpen(true)
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (lock.current || saving) return
    const normalizedCode = planCode.trim()
    if (!supplierId) {
      setFormError('Vui lòng chọn nhà cung cấp bảo hiểm.')
      return
    }
    if (!normalizedCode) {
      setFormError('Vui lòng nhập mã gói bảo hiểm tùy chọn.')
      return
    }
    if (addons.some(a => a.planCode.toUpperCase() === normalizedCode.toUpperCase())) {
      setFormError(`Mã gói ${normalizedCode} đã tồn tại trên chuyến này.`)
      return
    }
    const premErr = validateMoneyDecimal(premiumPerPersonDayVnd, {
      allowZero: false,
      label: 'phí bảo hiểm mỗi khách/ngày',
    })
    if (premErr) {
      setFormError(premErr)
      return
    }
    const sumErr = validateMoneyDecimal(sumInsuredVnd, {
      allowZero: false,
      label: 'số tiền bảo hiểm',
    })
    if (sumErr) {
      setFormError(sumErr)
      return
    }
    const periodErrs = validateCoveragePeriod(validFrom, validTo)
    if (periodErrs.validFrom || periodErrs.validTo) {
      setFormError(periodErrs.validFrom ?? periodErrs.validTo ?? 'Thời hạn hiệu lực không hợp lệ.')
      return
    }
    if (!policyReference.trim() || !coverageTerms.trim()) {
      setFormError('Vui lòng nhập số hợp đồng và quyền lợi bảo hiểm.')
      return
    }

    lock.current = true
    setSaving(true)
    setFormError('')
    setUncertainNotice('')
    try {
      const created = await createOptionalInsuranceAddon(cruiseId, {
        supplierId,
        planCode: normalizedCode,
        premiumPerPersonDayVnd,
        sumInsuredVnd,
        validFrom,
        validTo,
        policyReference,
        coverageTerms,
        exclusions,
      })
      setModalOpen(false)
      setFeedback(`Đã tạo gói bảo hiểm tùy chọn ${created.planCode}.`)
      onReload()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) {
        try {
          const latest = await getInsurance(cruiseId)
          const matched = (latest.optionalAddons ?? []).find(
            a => a.planCode.toUpperCase() === normalizedCode.toUpperCase(),
          )
          if (matched) {
            setModalOpen(false)
            setFeedback(`Đã đối chiếu từ máy chủ: gói bảo hiểm tùy chọn ${matched.planCode} đã được ghi nhận.`)
            onReload()
            return
          }
        } catch {
          // Preserve form values and ask Finance officer to reconcile.
        }
        setUncertainNotice(
          'Kết nối bị gián đoạn trước khi nhận phản hồi. Tải lại dữ liệu bảo hiểm để đối chiếu trước khi gửi lại nhằm tránh tạo trùng.',
        )
        return
      }
      setFormError(formatError(cause, 'Không tạo được gói bảo hiểm tùy chọn.'))
    } finally {
      lock.current = false
      setSaving(false)
    }
  }

  async function reconcileUncertain() {
    if (lock.current || saving) return
    lock.current = true
    setSaving(true)
    setFormError('')
    try {
      const latest = await getInsurance(cruiseId)
      const matched = (latest.optionalAddons ?? []).find(
        a => a.planCode.toUpperCase() === planCode.trim().toUpperCase(),
      )
      if (matched) {
        setModalOpen(false)
        setUncertainNotice('')
        setFeedback(`Đã đối chiếu từ máy chủ: gói bảo hiểm tùy chọn ${matched.planCode} đã được ghi nhận.`)
        onReload()
      } else {
        setUncertainNotice('')
        setFormError('Đối chiếu hoàn tất: máy chủ chưa ghi nhận gói này. Bạn có thể kiểm tra và tạo lại.')
      }
    } catch (cause) {
      setFormError(formatError(cause, 'Chưa thể đối chiếu lại từ máy chủ.'))
    } finally {
      lock.current = false
      setSaving(false)
    }
  }

  return (
    <Panel
      title="Gói bảo hiểm tùy chọn bổ sung"
      subtitle="Các gói bảo hiểm tùy chọn để hành khách mua thêm ngoài bảo hiểm cơ sở."
    >
      <div className={styles.page}>
        <div className={styles.headerTop}>
          <span className={styles.subtitle}>Tổng số gói tùy chọn đã đăng ký: {addons.length}</span>
          <Button size="compact" autoWidth disabled={disabled || suppliers.length === 0} onClick={openModal}>
            Thêm gói bảo hiểm tùy chọn
          </Button>
        </div>

        {feedback && <Notice title="Đã thêm gói bảo hiểm tùy chọn" tone="success">{feedback}</Notice>}

        {addons.length === 0 ? (
          <Empty title="Chưa có gói bảo hiểm tùy chọn">
            <p>Thêm gói bảo hiểm tùy chọn nếu chuyến cần cung cấp phương án bảo vệ nâng cao cho hành khách.</p>
          </Empty>
        ) : (
          <DataTable
            label="Danh sách gói bảo hiểm tùy chọn"
            headers={['Mã gói', 'Nhà cung cấp', 'Phí / khách / ngày', 'Số tiền bảo hiểm', 'Chứng từ', 'Trạng thái']}
            numericColumns={[2, 3]}
          >
            {addons.map(addon => {
              const statusMeta = addonStatusLabels[addon.status] ?? { label: addon.status, tone: 'info' as const }
              return (
                <tr key={addon.selectionId}>
                  <td><strong>{addon.planCode}</strong></td>
                  <td>{supplierNameById.get(addon.supplierId) ?? 'Nhà bảo hiểm đã chọn'}</td>
                  <td data-numeric="true">{fmtVnd(addon.premiumPerPersonDayVnd)}</td>
                  <td data-numeric="true">{fmtVnd(addon.sumInsuredVnd)}</td>
                  <td>{addon.policyReference}</td>
                  <td><Badge label={statusMeta.label} tone={statusMeta.tone} /></td>
                </tr>
              )
            })}
          </DataTable>
        )}
      </div>

      {modalOpen && (
        <Modal
          title="Thêm gói bảo hiểm tùy chọn"
          wide
          busy={saving}
          onClose={() => !saving && setModalOpen(false)}
          footer={
            <>
              <Button tone="secondary" onClick={() => setModalOpen(false)} disabled={saving}>
                Hủy
              </Button>
              {uncertainNotice ? (
                <Button onClick={() => void reconcileUncertain()} busy={saving}>
                  Đối chiếu từ máy chủ
                </Button>
              ) : (
                <Button type="submit" form="optional-addon-form" busy={saving} disabled={saving}>
                  {saving ? 'Đang tạo…' : 'Tạo gói tùy chọn'}
                </Button>
              )}
            </>
          }
        >
          <form id="optional-addon-form" onSubmit={e => void handleSubmit(e)} className={styles.page}>
            {formError && <Notice title="Kiểm tra thông tin gói bảo hiểm" tone="error">{formError}</Notice>}
            {uncertainNotice && <Notice title="Cần đối chiếu trạng thái tạo gói" tone="warning">{uncertainNotice}</Notice>}

            <Field htmlFor="addon-supplier" label="Nhà cung cấp bảo hiểm *">
              <select
                id="addon-supplier"
                required
                value={supplierId}
                onChange={e => setSupplierId(e.target.value)}
              >
                <option value="">Chọn nhà cung cấp…</option>
                {suppliers.map(s => (
                  <option key={s.supplierId} value={s.supplierId}>{s.name}</option>
                ))}
              </select>
            </Field>

            <Field htmlFor="addon-plan-code" label="Mã gói tùy chọn *">
              <input
                id="addon-plan-code"
                required
                maxLength={100}
                placeholder="VD: ADDON-MEDICAL-PLUS"
                value={planCode}
                onChange={e => setPlanCode(e.target.value)}
              />
            </Field>

            <Field htmlFor="addon-premium" label="Phí mỗi khách/ngày (VND) *">
              <input
                id="addon-premium"
                required
                inputMode="decimal"
                placeholder="VD: 50000"
                value={premiumPerPersonDayVnd}
                onChange={e => setPremiumPerPersonDayVnd(e.target.value)}
              />
            </Field>

            <Field htmlFor="addon-sum" label="Số tiền bảo hiểm (VND) *">
              <input
                id="addon-sum"
                required
                inputMode="decimal"
                placeholder="VD: 500000000"
                value={sumInsuredVnd}
                onChange={e => setSumInsuredVnd(e.target.value)}
              />
            </Field>

            <Field htmlFor="addon-valid-from" label="Hiệu lực từ (ISO-8601 có múi giờ) *" hint="VD: 2026-12-20T00:00:00+07:00">
              <input
                id="addon-valid-from"
                required
                placeholder="2026-12-20T00:00:00+07:00"
                value={validFrom}
                onChange={e => setValidFrom(e.target.value)}
              />
            </Field>

            <Field htmlFor="addon-valid-to" label="Hiệu lực đến (ISO-8601 có múi giờ) *" hint="VD: 2026-12-25T23:59:59+07:00">
              <input
                id="addon-valid-to"
                required
                placeholder="2026-12-25T23:59:59+07:00"
                value={validTo}
                onChange={e => setValidTo(e.target.value)}
              />
            </Field>

            <Field htmlFor="addon-policy-ref" label="Số hợp đồng / chứng từ *">
              <input
                id="addon-policy-ref"
                required
                maxLength={2000}
                value={policyReference}
                onChange={e => setPolicyReference(e.target.value)}
              />
            </Field>

            <Field htmlFor="addon-terms" label="Quyền lợi và điều khoản bảo hiểm *">
              <textarea
                id="addon-terms"
                rows={3}
                required
                maxLength={20000}
                value={coverageTerms}
                onChange={e => setCoverageTerms(e.target.value)}
              />
            </Field>

            <Field htmlFor="addon-exclusions" label="Điều khoản loại trừ">
              <textarea
                id="addon-exclusions"
                rows={2}
                maxLength={20000}
                value={exclusions}
                onChange={e => setExclusions(e.target.value)}
              />
            </Field>
          </form>
        </Modal>
      )}
    </Panel>
  )
}
