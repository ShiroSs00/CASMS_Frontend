import { useCallback, useState, type FormEvent } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel } from '@/shared/ui'
import {
  createOptionalInsuranceAddon,
  listOptionalInsuranceAddons,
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

export function FinanceOptionalInsuranceAddons({
  cruiseId,
  suppliers,
  disabled,
}: {
  cruiseId: string
  suppliers: InsuranceSupplierOption[]
  disabled: boolean
}) {
  const [epoch, setEpoch] = useState(0)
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
  const [feedback, setFeedback] = useState('')

  const addonsQuery = useReadQuery(
    `finance-optional-insurance:${cruiseId}:${epoch}`,
    useCallback(signal => listOptionalInsuranceAddons(cruiseId, signal), [cruiseId]),
  )

  function openModal() {
    setFormError('')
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
    if (!supplierId) {
      setFormError('Vui lòng chọn nhà cung cấp bảo hiểm.')
      return
    }
    if (!planCode.trim()) {
      setFormError('Vui lòng nhập mã gói bảo hiểm tùy chọn.')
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

    setSaving(true)
    setFormError('')
    try {
      const created = await createOptionalInsuranceAddon(cruiseId, {
        supplierId,
        planCode,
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
      setEpoch(e => e + 1)
    } catch (cause) {
      setFormError(formatError(cause, 'Không tạo được gói bảo hiểm tùy chọn.'))
    } finally {
      setSaving(false)
    }
  }

  const addons = addonsQuery.data ?? []

  return (
    <Panel
      title="Gói bảo hiểm tùy chọn bổ sung (Add-on)"
      subtitle="Các gói bảo hiểm tùy chọn để hành khách mua thêm ngoài bảo hiểm cơ sở. Máy chủ hiện hỗ trợ tạo mới và xem danh sách (chưa hỗ trợ sửa/xóa trực tiếp)."
    >
      <div className={styles.page}>
        <div className={styles.headerTop}>
          <span className={styles.subtitle}>Tổng số gói tùy chọn đã đăng ký: {addons.length}</span>
          <Button size="compact" autoWidth disabled={disabled || suppliers.length === 0} onClick={openModal}>
            Thêm gói bảo hiểm tùy chọn
          </Button>
        </div>

        {feedback && <Notice title="Đã thêm gói bảo hiểm tùy chọn" tone="success">{feedback}</Notice>}
        {addonsQuery.loading && <Loading label="Đang tải danh sách gói bảo hiểm tùy chọn…" />}
        {addonsQuery.error && (
          <Notice title="Không tải được gói bảo hiểm tùy chọn" tone="error">
            {formatError(addonsQuery.error, 'Không tải được danh sách gói bảo hiểm tùy chọn.')}{' '}
            <Button size="compact" tone="secondary" onClick={() => addonsQuery.retry()}>Thử lại</Button>
          </Notice>
        )}

        {!addonsQuery.loading && !addonsQuery.error && (
          addons.length === 0 ? (
            <Empty title="Chưa có gói bảo hiểm tùy chọn">
              <p>Thêm gói bảo hiểm tùy chọn nếu chuyến cần cung cấp phương án bảo vệ nâng cao cho khách.</p>
            </Empty>
          ) : (
            <DataTable
              label="Danh sách gói bảo hiểm tùy chọn"
              headers={['Mã gói', 'Phí / khách / ngày', 'Số tiền bảo hiểm', 'Chứng từ', 'Trạng thái']}
              numericColumns={[1, 2]}
            >
              {addons.map(addon => (
                <tr key={addon.selectionId}>
                  <td><strong>{addon.planCode}</strong></td>
                  <td data-numeric="true">{fmtVnd(addon.premiumPerPersonDayVnd)}</td>
                  <td data-numeric="true">{fmtVnd(addon.sumInsuredVnd)}</td>
                  <td>{addon.policyReference}</td>
                  <td><Badge label={addon.status} tone="info" /></td>
                </tr>
              ))}
            </DataTable>
          )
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
              <Button type="submit" form="optional-addon-form" busy={saving}>
                {saving ? 'Đang tạo…' : 'Tạo gói tùy chọn'}
              </Button>
            </>
          }
        >
          <form id="optional-addon-form" onSubmit={e => void handleSubmit(e)} className={styles.page}>
            {formError && <Notice title="Kiểm tra thông tin gói bảo hiểm" tone="error">{formError}</Notice>}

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
