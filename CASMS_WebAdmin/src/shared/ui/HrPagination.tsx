import { useId } from 'react'
import styles from './HrPagination.module.css'

function buildPageNumbers(current: number, total: number): (number | 'ellipsis')[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1)
  }
  const pages: (number | 'ellipsis')[] = [1]
  const start = Math.max(2, current - 1)
  const end = Math.min(total - 1, current + 1)
  if (start > 2) pages.push('ellipsis')
  for (let p = start; p <= end; p++) pages.push(p)
  if (end < total - 1) pages.push('ellipsis')
  pages.push(total)
  return pages
}

export function HrPagination({
  page,
  pageSize,
  totalItems,
  pageSizeOptions,
  itemLabel = 'mục',
  ariaLabel = 'Phân trang danh sách',
  onPageChange,
  onPageSizeChange,
}: {
  page: number
  pageSize: number
  totalItems: number
  pageSizeOptions?: readonly number[]
  itemLabel?: string
  ariaLabel?: string
  onPageChange: (nextPage: number) => void
  onPageSizeChange?: (nextSize: number) => void
}) {
  const selectId = useId()
  if (totalItems === 0) return null

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const startIdx = (safePage - 1) * pageSize + 1
  const endIdx = Math.min(safePage * pageSize, totalItems)
  const pages = buildPageNumbers(safePage, totalPages)
  const showFirstLast = totalPages > 7

  if (totalPages === 1 && (!pageSizeOptions || pageSizeOptions.length <= 1)) {
    return (
      <div className={styles.bar}>
        <span>
          Hiển thị {startIdx}–{endIdx} / {totalItems} {itemLabel}
        </span>
      </div>
    )
  }

  return (
    <nav className={styles.bar} aria-label={ariaLabel}>
      <div className={styles.left}>
        <span>
          Hiển thị {startIdx}–{endIdx} / {totalItems} {itemLabel}
        </span>
        {pageSizeOptions && pageSizeOptions.length > 1 && onPageSizeChange && (
          <label className={styles.sizeControl} htmlFor={selectId}>
            <span>Mỗi trang</span>
            <select
              id={selectId}
              value={pageSize}
              onChange={event => onPageSizeChange(Number(event.target.value))}
            >
              {pageSizeOptions.map(opt => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {totalPages > 1 && (
        <div className={styles.controls}>
          {showFirstLast && (
            <button
              type="button"
              className={styles.pageBtn}
              disabled={safePage <= 1}
              aria-label="Trang đầu"
              onClick={() => onPageChange(1)}
            >
              «
            </button>
          )}
          <button
            type="button"
            className={styles.pageBtn}
            disabled={safePage <= 1}
            aria-label="Trang trước"
            onClick={() => onPageChange(safePage - 1)}
          >
            Trước
          </button>

          {pages.map((entry, idx) =>
            entry === 'ellipsis' ? (
              <span key={`e-${idx}`} className={styles.ellipsis} aria-hidden="true">
                …
              </span>
            ) : (
              <button
                key={entry}
                type="button"
                className={`${styles.pageBtn} ${entry === safePage ? styles.pageBtnActive : ''}`}
                aria-current={entry === safePage ? 'page' : undefined}
                aria-label={`Trang ${entry}`}
                onClick={() => onPageChange(entry)}
              >
                {entry}
              </button>
            ),
          )}

          <button
            type="button"
            className={styles.pageBtn}
            disabled={safePage >= totalPages}
            aria-label="Trang sau"
            onClick={() => onPageChange(safePage + 1)}
          >
            Sau
          </button>
          {showFirstLast && (
            <button
              type="button"
              className={styles.pageBtn}
              disabled={safePage >= totalPages}
              aria-label="Trang cuối"
              onClick={() => onPageChange(totalPages)}
            >
              »
            </button>
          )}
        </div>
      )}
    </nav>
  )
}
