import { Button, Field, Loading, Notice } from '@/shared/ui'
import { ApiError } from '@/shared/api'
import { formatVndDecimalDisplay } from '../model/finance-insurance-workflow'
import type { InsurancePlanOption } from '../model/insurance-plan-options'
import styles from './FinanceInsurance.module.css'
type Query = { canRead: boolean; loading: boolean; refreshing: boolean; stale: boolean; error: Error | null; verified: boolean; options: InsurancePlanOption[]; retry: () => void }
export function InsurancePlanSelector({ id, query, value, selected, disabled, onSelect }: { id: string; query: Query; value: string; selected: InsurancePlanOption | null; disabled: boolean; onSelect: (plan: InsurancePlanOption | null) => void }) {
  const state = !query.canRead ? 'Chọn nhà bảo hiểm và mức rủi ro để xem gói phù hợp. Gói bổ sung cần bảo hiểm cơ sở hiện hành.' : query.error ? query.error instanceof ApiError && query.error.status === 403 ? 'Bạn chưa có quyền đọc các gói bảo hiểm cho chuyến này.' : query.error.message : query.verified && !query.options.length ? 'Nhà bảo hiểm này chưa có gói phù hợp với phạm vi, mức rủi ro và thời gian của chuyến.' : query.stale ? 'Đang đối chiếu danh mục mới nhất. Lựa chọn cũ chưa thể dùng để lưu.' : ''
  return <div className={styles.page}>
    {(query.loading || query.refreshing) && query.canRead && <Loading label="Đang tải gói bảo hiểm phù hợp…" />}
    {state && <Notice title="Danh mục gói bảo hiểm" tone={query.error ? 'warning' : 'info'}><p>{state}</p></Notice>}
    <Field htmlFor={id} label="Gói bảo hiểm phù hợp *">
      <select id={id} value={value} disabled={disabled || !query.verified} onChange={e => onSelect(query.options.find(p => p.planCode === e.target.value) ?? null)}>
        <option value="">Chọn gói bảo hiểm</option>
        {query.options.map(p => <option key={p.planCode} value={p.planCode}>{p.nameVi} · {p.planCode} · {formatVndDecimalDisplay(p.premiumPerPersonDayVnd)}/khách/ngày</option>)}
      </select>
    </Field>
    {query.canRead && <Button tone="text" size="compact" autoWidth disabled={disabled || query.loading || query.refreshing} onClick={query.retry}>Tải lại gói bảo hiểm</Button>}
    {selected && <dl className={styles.persistedCard}>
      <div className={styles.twoCol}>
        <div className={styles.persistedMetric}><dt>Phí mỗi khách/ngày</dt><dd>{formatVndDecimalDisplay(selected.premiumPerPersonDayVnd)}</dd></div>
        <div className={styles.persistedMetric}><dt>Mức bảo hiểm</dt><dd>{formatVndDecimalDisplay(selected.targetSumInsuredVnd)}</dd></div>
        <div className={styles.persistedMetric}><dt>Phạm vi</dt><dd>{selected.scope === 'DOMESTIC' ? 'Nội địa' : 'Quốc tế'}</dd></div>
        <div className={styles.persistedMetric}><dt>Hiệu lực danh mục</dt><dd>{selected.effectiveFrom.split('-').reverse().join('/')} – {selected.effectiveTo ? selected.effectiveTo.split('-').reverse().join('/') : 'Không giới hạn ngày kết thúc'}</dd></div>
      </div>
      <div className={styles.persistedMetric}><dt>Quyền lợi bảo hiểm</dt><dd>{selected.coverageNote}</dd></div>
      <div className={styles.persistedMetric}><dt>Điều khoản loại trừ</dt><dd>{selected.exclusions}</dd></div>
    </dl>}
  </div>
}
