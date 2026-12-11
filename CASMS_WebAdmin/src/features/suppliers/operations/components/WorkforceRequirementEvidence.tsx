import { groupWorkforceRolesByDepartment } from '@/shared/lib/workforce-roles'
import { formatIsoDate } from '../model/supplier-v3'
import { positionCodeLabel } from '../model/role-counts'
import styles from './SupplierOperations.module.css'

const fieldLabels: Record<string, string> = {
  certificateType: 'Loại chứng chỉ',
  credentialType: 'Loại chứng chỉ',
  quantity: 'Số lượng',
  count: 'Số lượng',
  scope: 'Phạm vi',
  validThrough: 'Hiệu lực đến',
  validUntil: 'Hiệu lực đến',
  required: 'Bắt buộc',
}

function EvidenceValue({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <span>Chưa có dữ liệu</span>
  if (Array.isArray(value)) return <ul>{value.map((item, i) => <li key={i}><EvidenceValue value={item} /></li>)}</ul>
  if (typeof value === 'object') {
    return (
      <dl className={styles.requirementFacts}>
        {Object.entries(value).map(([key, item]) => (
          <div key={key} className={typeof item === 'object' && item !== null ? styles.requirementComplex : undefined}>
            <dt>{fieldLabels[key] ?? positionCodeLabel(key)}</dt>
            <dd><EvidenceValue value={item} /></dd>
          </div>
        ))}
      </dl>
    )
  }
  return (
    <span>
      {typeof value === 'boolean'
        ? (value ? 'Có' : 'Không')
        : typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
          ? formatIsoDate(value)
          : String(value)}
    </span>
  )
}

export function WorkforceRequirementEvidence({
  roles,
  credentials,
}: {
  roles: Record<string, number>
  credentials: Record<string, unknown>
}) {
  const breakdown = groupWorkforceRolesByDepartment(roles)
  return (
    <div className={styles.requirementEvidence}>
      <section aria-label="Cơ cấu chức danh">
        <div className={styles.requirementRoleSummary}>
          <h4>Cơ cấu chức danh tối thiểu theo bộ phận</h4>
          {breakdown.totalHeadcount > 0 && (
            <strong>Tổng nhân lực: {breakdown.totalHeadcount} người</strong>
          )}
        </div>
        {breakdown.groups.length > 0 ? (
          <div className={styles.requirementDeptGrid}>
            {breakdown.groups.map(group => (
              <div key={group.id} className={styles.requirementDeptCard}>
                <div className={styles.requirementDeptHead}>
                  <strong>{group.label}</strong>
                  <span>{group.subtotal} người</span>
                </div>
                <dl className={styles.requirementFacts}>
                  {group.items.map(item => (
                    <div key={item.code}>
                      <dt>{item.label}</dt>
                      <dd>{item.count} người</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        ) : (
          <p>Chưa khai báo chức danh.</p>
        )}
      </section>
      <section aria-label="Yêu cầu chứng chỉ">
        <h4>Yêu cầu chứng chỉ</h4>
        {Object.keys(credentials).length > 0 ? (
          <EvidenceValue value={credentials} />
        ) : (
          <p>Máy chủ chưa trả yêu cầu chứng chỉ cho định biên này.</p>
        )}
      </section>
    </div>
  )
}
