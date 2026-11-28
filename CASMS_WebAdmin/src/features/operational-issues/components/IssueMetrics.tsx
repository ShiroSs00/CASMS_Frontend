import type { IssueStatusTotals } from '../api/operational-issues-api'
import styles from './OperationalIssues.module.css'

export function IssueMetrics({ totals }: { totals: IssueStatusTotals | null }) {
  const items = [
    ['Chờ xử lý', totals?.OPEN], ['Đang xử lý', totals?.IN_PROGRESS],
    ['Đã xác minh xử lý', totals?.RESOLVED], ['Nghiêm trọng', totals?.critical],
  ] as const
  return <dl className={styles.issueSummary} aria-label="Tóm tắt sự cố">
    {items.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value===undefined?'Chưa tải được':value.toLocaleString('vi-VN')}</dd></div>)}
  </dl>
}
