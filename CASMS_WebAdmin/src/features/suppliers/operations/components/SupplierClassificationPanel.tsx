import { useRef, useState, type FormEvent } from 'react'
import { Badge, Button, DataTable, Field, Notice, Panel } from '@/shared/ui'
import controls from '@/shared/ui/Controls.module.css'
import { supplierV3Api } from '../api/supplier-v3-api'
import {
  CAPABILITY_LABELS,
  supplierCapabilityBlockers, capabilityBlockerAction, CAPABILITY_BLOCKER_ENTITY_LABELS, CAPABILITY_BLOCKER_CATEGORY_LABELS, type SupplierCapabilityBlocker,
  supplierGroupLockDetails, supplierGroupLockReasonLabel,
  ENGAGEMENT_LABELS,
  formatCapability,
  formatEngagement,
  formatSupplierV3Error,
  isAssignableExternalCapability,
  type AssignableExternalCapability,
  type SupplierClassificationDto,
  type SupplierEngagement,
  type SupplierReadinessDto,
} from '../model/supplier-v3'
import {
  capabilitiesForExclusiveRole,
  deriveSupplierRole,
  resolveSupplierGroup,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  type ExclusiveSupplierRole,
} from '../model/supplier-role-policy'
import styles from './SupplierOperations.module.css'

const CAPABILITY_DESCRIPTIONS: Readonly<Record<AssignableExternalCapability, string>> = {
  ONBOARD_SERVICE: 'Cung cấp dịch vụ vận hành trên tàu (spa, ẩm thực, tiện ích...).',
  ONBOARD_ACTIVITY: 'Tổ chức hoạt động giải trí, chương trình trên tàu.',
  SHORE_TOUR: 'Tổ chức tour tham quan trên bờ tại các điểm dừng cảng.',
  CREW_SUPPLY: 'Cung ứng thuyền trưởng và thuyền viên vận hành ngoài hệ thống.',
  HOUSEKEEPING_CREW: 'Cung ứng nhân sự buồng phòng và phục vụ vệ sinh.',
  INSURANCE: 'Cung cấp bảo hiểm du lịch hoặc bảo hiểm hành khách cho chuyến.',
}

const EXCLUSIVE_ROLES: readonly ExclusiveSupplierRole[] = ['SERVICE_ACTIVITY', 'STAFFING', 'INSURANCE']

function engagementHint(role: ExclusiveSupplierRole, capabilities: readonly AssignableExternalCapability[]): string {
  if (role === 'INSURANCE') {
    return 'Xác định hình thức hợp tác giữa OceVie và đơn vị bảo hiểm (dài hạn hoặc ngắn hạn).'
  }
  if (role === 'STAFFING') {
    return 'Xác định hình thức hợp tác cung ứng nhân sự theo hợp đồng dài hạn hoặc ngắn hạn.'
  }
  if (capabilities.includes('ONBOARD_SERVICE')) {
    return 'Hợp tác dài hạn cho phép cấu hình station dịch vụ cố định trên tàu.'
  }
  return 'Xác định hình thức hợp tác cung ứng hoạt động hoặc tour trên bờ.'
}

export function SupplierClassificationPanel({
  supplierId,
  classification,
  readiness,
  readinessLoading = false,
  readinessError = null,
  canUpdate,
  onSaved,
}: {
  supplierId: string
  classification: SupplierClassificationDto
  readiness?: SupplierReadinessDto | null
  readinessLoading?: boolean
  readinessError?: string | null
  canUpdate: boolean
  onSaved: () => Promise<void> | void
}) {
  const derivedRole = resolveSupplierGroup(classification, readiness)
  const lockedFromServer = readiness ? readiness.groupLocked : classification.groupLocked
  const lockStateUnknown = readinessLoading || (lockedFromServer === undefined && Boolean(readinessError))
  const isGroupLocked = lockedFromServer === true
  const authoritativeLockReasons = readiness?.groupLockReasons?.length
    ? readiness.groupLockReasons
    : (classification.groupLockReasons ?? [])

  const initialRole: ExclusiveSupplierRole =
    derivedRole === 'STAFFING' || derivedRole === 'INSURANCE' ? derivedRole : 'SERVICE_ACTIVITY'

  const [selectedRole, setSelectedRole] = useState<ExclusiveSupplierRole>(initialRole)
  const [engagementType, setEngagementType] = useState<SupplierEngagement | ''>(
    classification.engagementType ?? '',
  )
  const [selectedCapabilities, setSelectedCapabilities] = useState<AssignableExternalCapability[]>(
    () => classification.capabilities.filter(isAssignableExternalCapability),
  )
  const [roleSwitchNotice, setRoleSwitchNotice] = useState<string | null>(null)
  const [rejectionLockReasons, setRejectionLockReasons] = useState<string[]>([])

  const signature = `${classification.engagementType ?? ''}:${classification.capabilities.join(',')}:${derivedRole}:${String(isGroupLocked)}`
  const [syncedSignature, setSyncedSignature] = useState(signature)
  if (syncedSignature !== signature) {
    setSyncedSignature(signature)
    const nextDerived = resolveSupplierGroup(classification, readiness)
    setSelectedRole(nextDerived === 'STAFFING' || nextDerived === 'INSURANCE' ? nextDerived : 'SERVICE_ACTIVITY')
    setEngagementType(classification.engagementType ?? '')
    setSelectedCapabilities(classification.capabilities.filter(isAssignableExternalCapability))
    setRoleSwitchNotice(null)
    setRejectionLockReasons([])
  }

  const [busy, setBusy] = useState(false)
  const [blockers,setBlockers]=useState<SupplierCapabilityBlocker[]>([])
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<{ engagementType?: string; capabilities?: string }>({})
  const [success, setSuccess] = useState<string | null>(null)
  const inFlight = useRef(false)

  const effectiveLockReasons = rejectionLockReasons.length > 0 ? rejectionLockReasons : authoritativeLockReasons
  const lockedExclusiveRole: ExclusiveSupplierRole | null =
    isGroupLocked && (derivedRole === 'SERVICE_ACTIVITY' || derivedRole === 'STAFFING' || derivedRole === 'INSURANCE')
      ? derivedRole
      : null
  const roleCapabilities = capabilitiesForExclusiveRole(selectedRole)
  const initialCaps = classification.capabilities.filter(isAssignableExternalCapability)
  const isDirty =
    engagementType !== (classification.engagementType ?? '') ||
    selectedCapabilities.length !== initialCaps.length ||
    selectedCapabilities.some((cap) => !initialCaps.includes(cap))

  const handleSelectRole = (nextRole: ExclusiveSupplierRole, explicit = false) => {
    if (lockStateUnknown) return
    if (lockedExclusiveRole && nextRole !== lockedExclusiveRole) return
    if (nextRole === selectedRole && !explicit) return
    const nextAllowed = capabilitiesForExclusiveRole(nextRole)
    const kept = selectedCapabilities.filter((cap) => nextAllowed.includes(cap))
    if (kept.length !== selectedCapabilities.length) {
      setRoleSwitchNotice(
        `Đã chuyển sang nhóm “${ROLE_LABELS[nextRole]}” và gỡ các năng lực không thuộc nhóm vai trò mới. Kiểm tra lại trước khi lưu.`,
      )
    } else {
      setRoleSwitchNotice(null)
    }
    setSelectedRole(nextRole)
    setSelectedCapabilities(kept.length > 0 ? kept : nextRole === 'INSURANCE' ? ['INSURANCE'] : [])
    setFieldErrors((prev) => ({ ...prev, capabilities: undefined }))
    setSuccess(null)
  }

  const toggleCapability = (capability: AssignableExternalCapability) => {
    setSuccess(null)
    setRoleSwitchNotice(null)
    setFieldErrors((prev) => ({ ...prev, capabilities: undefined }))
    setSelectedCapabilities((prev) =>
      prev.includes(capability) ? prev.filter((item) => item !== capability) : [...prev, capability],
    )
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!canUpdate || inFlight.current || lockStateUnknown || (lockedExclusiveRole && selectedRole !== lockedExclusiveRole)) return

    const validCaps = selectedCapabilities.filter((cap) => roleCapabilities.includes(cap))
    const nextErrors: { engagementType?: string; capabilities?: string } = {}
    if (!engagementType) {
      nextErrors.engagementType = 'Chọn hình thức hợp tác (dài hạn hoặc ngắn hạn).'
    }
    if (validCaps.length !== selectedCapabilities.length) {
      nextErrors.capabilities = 'Hồ sơ có năng lực ngoài nhóm đang chọn. Xác nhận rõ nhóm vai trò trước khi gỡ năng lực; đổi hình thức hợp tác không tự gỡ năng lực.'
    }
    if (validCaps.length === 0) {
      nextErrors.capabilities = `Chọn ít nhất một năng lực thuộc nhóm ${ROLE_LABELS[selectedRole]}.`
    }
    if (nextErrors.engagementType || nextErrors.capabilities) {
      setFieldErrors(nextErrors)
      return
    }

    setFieldErrors({})
    setError(null)
    setBlockers([])
    setSuccess(null)
    setBusy(true)
    inFlight.current = true
    try {
      await supplierV3Api.updateClassification(supplierId, {
        engagementType: engagementType as SupplierEngagement,
        capabilities: validCaps,
      })
      await onSaved()
      setRoleSwitchNotice(null)
      setSuccess('Đã lưu phân loại vai trò và năng lực, đồng bộ lại dữ liệu mới nhất từ hệ thống.')
    } catch (err: unknown) {
      setBlockers(supplierCapabilityBlockers(err))
      const lockDetails = supplierGroupLockDetails(err)
      if (lockDetails) {
        setRejectionLockReasons(lockDetails.groupLockReasons)
        void Promise.resolve(onSaved()).catch(() => undefined)
      }
      setError(formatSupplierV3Error(err, 'Không thể lưu phân loại nhà cung cấp. Vui lòng thử lại.'))
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }

  const resetForm = () => {
    const nextDerived = deriveSupplierRole(classification.capabilities)
    setSelectedRole(nextDerived === 'STAFFING' || nextDerived === 'INSURANCE' ? nextDerived : 'SERVICE_ACTIVITY')
    setEngagementType(classification.engagementType ?? '')
    setSelectedCapabilities(classification.capabilities.filter(isAssignableExternalCapability))
    setRoleSwitchNotice(null)
    setFieldErrors({})
    setError(null)
    setBlockers([])
    setSuccess(null)
  }

  return (
    <div className={styles.tabPanel}>
      <Panel
        title="Phân loại vai trò và năng lực cung ứng"
        subtitle="Mỗi đối tác bên ngoài thuộc một nhóm vai trò cung ứng duy nhất (Dịch vụ & hoạt động, Nhân sự, hoặc Bảo hiểm) để tránh xung đột phạm vi hợp đồng."
      >
        <div className={styles.metaStrip} style={{ marginBottom: 'var(--space-4)' }}>
          <span className={styles.subtext}>Hiện tại:</span>
          <Badge
            label={ROLE_LABELS[derivedRole]}
            tone={derivedRole === 'MIXED_LEGACY' || derivedRole === 'UNCLASSIFIED' ? 'warning' : 'info'}
          />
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

        {lockStateUnknown && canUpdate && (
          <div style={{ marginBottom: 'var(--space-3)' }}>
            <Notice tone="warning" title="Chưa xác minh trạng thái khóa nhóm từ máy chủ">
              Hệ thống đang tạm khóa chuyển đổi nhóm nhà cung cấp cho đến khi xác minh được điều kiện sẵn sàng từ máy chủ.
            </Notice>
          </div>
        )}

        {derivedRole === 'MIXED_LEGACY' && (
          <div style={{ marginBottom: 'var(--space-3)' }}>
            <Notice tone="warning" title="Hồ sơ dữ liệu cũ có nhiều nhóm vai trò">
              Nhà cung ứng này đang mang các năng lực thuộc hơn một nhóm vai trò từ dữ liệu trước đây. Dữ liệu lịch sử
              vẫn được bảo toàn để tra cứu; khi cập nhật mới, hãy chọn một nhóm vai trò duy nhất phù hợp.
              <div className={styles.actionRow}><Button tone="secondary" onClick={()=>handleSelectRole(selectedRole,true)} disabled={!canUpdate||busy}>Xác nhận nhóm {ROLE_LABELS[selectedRole]}</Button></div>
            </Notice>
          </div>
        )}

        {!canUpdate && (
          <div style={{ marginBottom: 'var(--space-3)' }}>
            <Notice tone="warning" title="Chế độ chỉ đọc">
              Tài khoản của bạn chưa có quyền cập nhật phân loại nhà cung cấp (SUPPLIER_UPDATE).
            </Notice>
          </div>
        )}

        {roleSwitchNotice && (
          <div style={{ marginBottom: 'var(--space-3)' }}>
            <Notice tone="info" title="Đã điều chỉnh theo vai trò mới">
              {roleSwitchNotice}
            </Notice>
          </div>
        )}

        {error && (
          <div style={{ marginBottom: 'var(--space-3)' }}>
            <Notice tone="error" title="Không thể cập nhật phân loại">
              {error}
              {blockers.length>0&&<div className={styles.tableScroll}><DataTable label="Dữ liệu cản trở gỡ năng lực" headers={['Năng lực','Đối tượng','Mã','Tình trạng liên kết','Cách xử lý']}>
                {blockers.map((blocker,index)=><tr key={`${blocker.entityType}:${blocker.entityId}:${index}`}><td>{formatCapability(blocker.capability as AssignableExternalCapability)}</td><td>{CAPABILITY_BLOCKER_ENTITY_LABELS[blocker.entityType]??'Dữ liệu liên kết'}</td><td>{blocker.code}<details><summary>Thông tin kỹ thuật</summary>{blocker.entityId}</details></td><td>{CAPABILITY_BLOCKER_CATEGORY_LABELS[blocker.category]??'Cần rà soát'}<div>{{DRAFT:'Bản nháp',ACTIVE:'Đang hiệu lực',ESTIMATE:'Ước tính',PENDING:'Chờ kích hoạt',CONFIRMED:'Đã xác nhận'}[blocker.status]??'Chưa xác định trạng thái'}</div></td><td>{capabilityBlockerAction(blocker)}</td></tr>)}
              </DataTable></div>}
            </Notice>
          </div>
        )}

        {success && (
          <div style={{ marginBottom: 'var(--space-3)' }}>
            <Notice tone="success" title="Đã cập nhật phân loại">
              {success}
            </Notice>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 'var(--space-4)' }}>
          {lockedExclusiveRole ? (
            <div className={styles.lockedGroupCard} role="region" aria-label="Nhóm nhà cung cấp đã được cố định">
              <div className={styles.lockedGroupHeader}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)', color: 'var(--fg)' }}>
                    1. Vai trò nhà cung ứng: {ROLE_LABELS[lockedExclusiveRole]}
                  </div>
                  <div className={styles.subtext}>{ROLE_DESCRIPTIONS[lockedExclusiveRole]}</div>
                </div>
                <Badge label="Nhóm nhà cung cấp đã được cố định" tone="info" />
              </div>
              <p className={styles.subtext} style={{ margin: 0 }}>
                Nhà cung cấp này đã phát sinh dữ liệu nghiệp vụ hoặc lịch sử sử dụng nên không thể chuyển sang nhóm khác. Bạn vẫn có thể cập nhật hồ sơ, hình thức hợp tác và các năng lực được phép trong nhóm hiện tại.
              </p>
              {effectiveLockReasons.length > 0 && (
                <ul className={styles.lockedGroupReasons}>
                  {effectiveLockReasons.map((reason) => (
                    <li key={reason}>{supplierGroupLockReasonLabel(reason)}</li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <fieldset
              style={{ border: 0, margin: 0, padding: 0, display: 'grid', gap: 'var(--space-2)' }}
              disabled={!canUpdate || busy || lockStateUnknown}
            >
              <legend style={{ fontWeight: 600, fontSize: 'var(--text-sm)', color: 'var(--fg)' }}>
                1. Chọn vai trò nhà cung ứng (độc quyền) *
              </legend>
              <div className={styles.choiceGrid}>
                {EXCLUSIVE_ROLES.map((role) => {
                  const selected = selectedRole === role
                  return (
                    <label
                      key={role}
                      className={`${styles.choiceOption} ${selected ? styles.choiceOptionSelected : ''}`.trim()}
                      aria-disabled={lockStateUnknown || !canUpdate || busy}
                    >
                      <input
                        type="radio"
                        name="supplier-exclusive-role"
                        value={role}
                        checked={selected}
                        onChange={() => handleSelectRole(role)}
                        disabled={!canUpdate || busy || lockStateUnknown}
                      />
                      <span className={styles.choiceLabel}>
                        <span className={styles.choiceTitle}>{ROLE_LABELS[role]}</span>
                        <span className={styles.choiceDesc}>{ROLE_DESCRIPTIONS[role]}</span>
                      </span>
                    </label>
                  )
                })}
              </div>
            </fieldset>
          )}

          <Field
            htmlFor="ops-supplier-engagement"
            label="2. Hình thức hợp tác *"
            error={fieldErrors.engagementType}
            hint={engagementHint(selectedRole, selectedCapabilities)}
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
              3. Năng lực thuộc nhóm “{ROLE_LABELS[selectedRole]}” *
            </legend>
            {fieldErrors.capabilities && <span className={styles.dangerText}>{fieldErrors.capabilities}</span>}
            <div className={styles.choiceGrid}>
              {roleCapabilities.map((cap) => {
                const checked = selectedCapabilities.includes(cap)
                const isSoleFixedCapability = roleCapabilities.length === 1 && checked
                return (
                  <label
                    key={cap}
                    className={`${styles.choiceOption} ${checked ? styles.choiceOptionSelected : ''}`.trim()}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCapability(cap)}
                      disabled={!canUpdate || busy || isSoleFixedCapability}
                    />
                    <span className={styles.choiceLabel}>
                      <span className={styles.choiceTitle}>{CAPABILITY_LABELS[cap]}</span>
                      <span className={styles.choiceDesc}>
                        {isSoleFixedCapability
                          ? `${CAPABILITY_DESCRIPTIONS[cap]} (Năng lực duy nhất của nhóm này).`
                          : CAPABILITY_DESCRIPTIONS[cap]}
                      </span>
                    </span>
                  </label>
                )
              })}
            </div>
          </fieldset>

          {canUpdate && (
            <div className={styles.actionRow}>
              <Button type="submit" busy={busy} disabled={!isDirty}>
                Lưu phân loại năng lực
              </Button>
              <Button tone="secondary" onClick={resetForm} disabled={busy || !isDirty}>
                Khôi phục hiện tại
              </Button>
            </div>
          )}
        </form>
      </Panel>
    </div>
  )
}
