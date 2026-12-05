import { useRef, useState, type FormEvent } from 'react'
import { Badge, Button, Field, Notice, Panel } from '@/shared/ui'
import controls from '@/shared/ui/Controls.module.css'
import { supplierV3Api } from '../api/supplier-v3-api'
import {
  ASSIGNABLE_EXTERNAL_CAPABILITIES,
  CAPABILITY_LABELS,
  ENGAGEMENT_LABELS,
  formatCapability,
  formatEngagement,
  formatSupplierV3Error,
  isAssignableExternalCapability,
  type AssignableExternalCapability,
  type SupplierClassificationDto,
  type SupplierEngagement,
} from '../model/supplier-v3'
import styles from './SupplierOperations.module.css'

const CAPABILITY_DESCRIPTIONS: Readonly<Record<AssignableExternalCapability, string>> = {
  ONBOARD_SERVICE: 'Cung cấp dịch vụ vận hành trên tàu (spa, ẩm thực, tiện ích...).',
  ONBOARD_ACTIVITY: 'Tổ chức hoạt động giải trí, chương trình trên tàu.',
  SHORE_TOUR: 'Tổ chức tour tham quan trên bờ tại các điểm dừng cảng.',
  CREW_SUPPLY: 'Cung ứng thuyền trưởng và thuyền viên vận hành ngoài hệ thống.',
  HOUSEKEEPING_CREW: 'Cung ứng nhân sự buồng phòng và phục vụ vệ sinh.',
  INSURANCE: 'Cung cấp bảo hiểm du lịch hoặc bảo hiểm hành khách cho chuyến.',
}

export function SupplierClassificationPanel({
  supplierId,
  classification,
  canUpdate,
  onSaved,
}: {
  supplierId: string
  classification: SupplierClassificationDto
  canUpdate: boolean
  onSaved: () => Promise<void> | void
}) {
  const [engagementType, setEngagementType] = useState<SupplierEngagement | ''>(
    classification.engagementType ?? '',
  )
  const [selectedCapabilities, setSelectedCapabilities] = useState<AssignableExternalCapability[]>(
    () => classification.capabilities.filter(isAssignableExternalCapability),
  )
  const signature = `${classification.engagementType ?? ''}:${classification.capabilities.join(',')}`
  const [syncedSignature, setSyncedSignature] = useState(signature)
  if (syncedSignature !== signature) {
    setSyncedSignature(signature)
    setEngagementType(classification.engagementType ?? '')
    setSelectedCapabilities(classification.capabilities.filter(isAssignableExternalCapability))
  }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<{ engagementType?: string; capabilities?: string }>({})
  const [success, setSuccess] = useState<string | null>(null)
  const inFlight = useRef(false)

  const toggleCapability = (capability: AssignableExternalCapability) => {
    setSuccess(null)
    setFieldErrors((prev) => ({ ...prev, capabilities: undefined }))
    setSelectedCapabilities((prev) =>
      prev.includes(capability) ? prev.filter((item) => item !== capability) : [...prev, capability],
    )
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!canUpdate || inFlight.current) return

    const nextErrors: { engagementType?: string; capabilities?: string } = {}
    if (!engagementType) {
      nextErrors.engagementType = 'Chọn hình thức hợp tác (dài hạn hoặc ngắn hạn).'
    }
    if (selectedCapabilities.length === 0) {
      nextErrors.capabilities = 'Chọn ít nhất một năng lực cung ứng bên ngoài.'
    }
    if (nextErrors.engagementType || nextErrors.capabilities) {
      setFieldErrors(nextErrors)
      return
    }

    setFieldErrors({})
    setError(null)
    setSuccess(null)
    setBusy(true)
    inFlight.current = true
    try {
      await supplierV3Api.updateClassification(supplierId, {
        engagementType: engagementType as SupplierEngagement,
        capabilities: selectedCapabilities,
      })
      await onSaved()
      setSuccess('Đã lưu phân loại năng lực và đồng bộ lại dữ liệu mới nhất từ hệ thống.')
    } catch (err: unknown) {
      setError(formatSupplierV3Error(err, 'Không thể lưu phân loại nhà cung cấp. Vui lòng thử lại.'))
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }

  const resetForm = () => {
    setEngagementType(classification.engagementType ?? '')
    setSelectedCapabilities(classification.capabilities.filter(isAssignableExternalCapability))
    setFieldErrors({})
    setError(null)
    setSuccess(null)
  }

  return (
    <div className={styles.tabPanel}>
      <Panel
        title="Phân loại năng lực cung ứng"
        subtitle="Xác định hình thức hợp tác và tập năng lực bên ngoài mà đối tác được phép ký hợp đồng và cung ứng."
      >
        <div className={styles.metaStrip} style={{ marginBottom: 'var(--space-4)' }}>
          <span className={styles.subtext}>Hiện tại:</span>
          <Badge
            label={formatEngagement(classification.engagementType)}
            tone={classification.engagementType ? 'info' : 'warning'}
          />
          {classification.capabilities.length === 0 ? (
            <Badge label="Chưa gắn năng lực" tone="warning" />
          ) : (
            classification.capabilities.map((cap) => (
              <Badge key={cap} label={formatCapability(cap)} tone="neutral" />
            ))
          )}
        </div>

        <Notice tone="info" title="Lưu ý về tập năng lực đầy đủ">
          Mỗi lần lưu sẽ thay thế toàn bộ danh sách năng lực hiện hành của nhà cung cấp. Phân loại xong chưa đồng nghĩa
          đối tác đủ điều kiện chọn vào chuyến — vẫn cần trạng thái đang hoạt động, đã xác minh và hợp đồng hiệu lực.
        </Notice>

        {!canUpdate && (
          <div style={{ marginTop: 'var(--space-3)' }}>
            <Notice tone="warning" title="Chế độ chỉ đọc">
              Tài khoản của bạn chưa có quyền cập nhật phân loại nhà cung cấp (SUPPLIER_UPDATE).
            </Notice>
          </div>
        )}

        {error && (
          <div style={{ marginTop: 'var(--space-3)' }}>
            <Notice tone="error" title="Không thể cập nhật phân loại">
              {error}
            </Notice>
          </div>
        )}

        {success && (
          <div style={{ marginTop: 'var(--space-3)' }}>
            <Notice tone="success" title="Đã cập nhật phân loại">
              {success}
            </Notice>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ marginTop: 'var(--space-4)', display: 'grid', gap: 'var(--space-4)' }}>
          <Field
            htmlFor="ops-supplier-engagement"
            label="Hình thức hợp tác *"
            error={fieldErrors.engagementType}
            hint="Hợp tác dài hạn cho phép cấu hình station cố định trên tàu cho dịch vụ."
          >
            <select
              id="ops-supplier-engagement"
              className={controls.select}
              value={engagementType}
              disabled={!canUpdate || busy}
              onChange={(event) => {
                setSuccess(null)
                setFieldErrors((prev) => ({ ...prev, engagementType: undefined }))
                setEngagementType(event.target.value as SupplierEngagement | '')
              }}
            >
              <option value="">— Chọn hình thức hợp tác —</option>
              <option value="LONG_TERM">{ENGAGEMENT_LABELS.LONG_TERM}</option>
              <option value="SHORT_TERM">{ENGAGEMENT_LABELS.SHORT_TERM}</option>
            </select>
          </Field>

          <fieldset
            style={{ border: 0, margin: 0, padding: 0, display: 'grid', gap: 'var(--space-2)' }}
            disabled={!canUpdate || busy}
          >
            <legend style={{ fontWeight: 600, fontSize: 'var(--text-sm)', color: 'var(--fg)' }}>
              Tập năng lực cung ứng bên ngoài *
            </legend>
            {fieldErrors.capabilities && <span className={styles.dangerText}>{fieldErrors.capabilities}</span>}
            <div className={styles.choiceGrid}>
              {ASSIGNABLE_EXTERNAL_CAPABILITIES.map((cap) => {
                const checked = selectedCapabilities.includes(cap)
                return (
                  <label
                    key={cap}
                    className={`${styles.choiceOption} ${checked ? styles.choiceOptionSelected : ''}`.trim()}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCapability(cap)}
                      disabled={!canUpdate || busy}
                    />
                    <span className={styles.choiceLabel}>
                      <span className={styles.choiceTitle}>{CAPABILITY_LABELS[cap]}</span>
                      <span className={styles.choiceDesc}>{CAPABILITY_DESCRIPTIONS[cap]}</span>
                    </span>
                  </label>
                )
              })}
            </div>
          </fieldset>

          {canUpdate && (
            <div className={styles.actionRow}>
              <Button type="submit" busy={busy}>
                Lưu phân loại năng lực
              </Button>
              <Button tone="secondary" onClick={resetForm} disabled={busy}>
                Khôi phục hiện tại
              </Button>
            </div>
          )}
        </form>
      </Panel>
    </div>
  )
}
