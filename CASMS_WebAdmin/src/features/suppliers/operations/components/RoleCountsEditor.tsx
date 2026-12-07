import { Button } from '@/shared/ui'
import { WORKFORCE_POSITION_OPTIONS, type RoleCountEntry } from '../model/role-counts'
import styles from './SupplierOperations.module.css'

export function RoleCountsEditor({
  label,
  entries,
  onChange,
}: {
  label: string
  entries: RoleCountEntry[]
  onChange: (next: RoleCountEntry[]) => void
}) {
  return (
    <div className={styles.stack}>
      <div className={styles.rowBetween}>
        <strong>{label}</strong>
        <Button
          size="compact"
          tone="secondary"
          autoWidth
          onClick={() => onChange([...entries, { positionCode: 'DECK_HAND', count: '1' }])}
        >
          Thêm chức danh
        </Button>
      </div>
      {entries.map((row, idx) => {
        const known = WORKFORCE_POSITION_OPTIONS.some(opt => opt.code === row.positionCode)
        return (
          <div key={idx} className={styles.actions}>
            <select
              aria-label={`Chức danh ${idx + 1}`}
              value={row.positionCode}
              onChange={e =>
                onChange(entries.map((item, i) => (i === idx ? { ...item, positionCode: e.target.value } : item)))
              }
            >
              {WORKFORCE_POSITION_OPTIONS.map(opt => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
              {!known && row.positionCode && (
                <option value={row.positionCode}>{row.positionCode}</option>
              )}
            </select>
            <input
              type="number"
              min={1}
              aria-label={`Số lượng chức danh ${idx + 1}`}
              value={row.count}
              onChange={e =>
                onChange(entries.map((item, i) => (i === idx ? { ...item, count: e.target.value } : item)))
              }
              style={{ width: '96px' }}
            />
            <Button
              size="compact"
              tone="text"
              autoWidth
              disabled={entries.length <= 1}
              onClick={() => onChange(entries.filter((_, i) => i !== idx))}
            >
              Xóa
            </Button>
          </div>
        )
      })}
    </div>
  )
}
