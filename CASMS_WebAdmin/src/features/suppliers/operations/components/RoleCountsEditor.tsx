import { useSupplierReferenceOptions } from '../model/useSupplierReferenceOptions'
import { WORKFORCE_POSITION_LABELS } from '../model/supplier-v3'
import { Button } from '@/shared/ui'
import { type RoleCountEntry } from '../model/role-counts'
import styles from './SupplierOperations.module.css'

export function RoleCountsEditor({
  label,
  entries,
  onChange,
  positions,
}: {
  label: string
  entries: RoleCountEntry[]
  positions?: readonly string[]
  onChange: (next: RoleCountEntry[]) => void
}) {
  const references = useSupplierReferenceOptions()
  const codes = positions ?? [...new Set([...(references.data?.crewPositions ?? []), ...(references.data?.housekeepingPositions ?? [])])]
  const options = codes.map(code => ({ code, label: WORKFORCE_POSITION_LABELS[code] ?? code }))
  return (
    <div className={styles.stack}>
      <div className={styles.rowBetween}>
        <strong>{label}</strong>
        <Button
          size="compact"
          tone="secondary"
          autoWidth
          disabled={options.length===0}
          onClick={() => onChange([...entries, { positionCode: '', count: '1' }])}
        >
          Thêm chức danh
        </Button>
      </div>
      {references.error && <p role="alert">{references.error}</p>}
      {entries.map((row, idx) => {
        const known = options.some(opt => opt.code === row.positionCode)
        return (
          <div key={idx} className={styles.actions}>
            <select
              aria-label={`Chức danh ${idx + 1}`}
              value={row.positionCode}
              onChange={e =>
                onChange(entries.map((item, i) => (i === idx ? { ...item, positionCode: e.target.value } : item)))
              }
            >
              <option value="">Chọn chức danh</option>
              {options.map(opt => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
              {!known && row.positionCode && (
                <option value={row.positionCode}>{row.positionCode} — giá trị cũ chưa được hỗ trợ</option>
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
