import { useCallback, useEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { Link } from 'react-router'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, Loading, Notice, PageHeader, Panel } from '@/shared/ui'
import { regulationDocumentApi } from '../api/regulation-document-api'
import {
  documentDate,
  documentRoot,
  documentScope,
  documentStatus,
  documentStatusTones,
  documentUrl,
  effectiveApplicability,
  type DocumentStatus,
} from '../model/regulation-document'
import styles from '../components/RegulationDocument.module.css'

const PAGE_SIZE = 20

function useCompactContainer(ref: RefObject<HTMLDivElement | null>, breakpoint = 900) {
  const [compact, setCompact] = useState(() => (typeof window !== 'undefined' ? window.innerWidth < 1024 : false))
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const update = (width: number) => {
      if (width > 0) setCompact(width < breakpoint)
    }
    update(node.getBoundingClientRect().width)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) update(entry.contentRect.width)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [ref, breakpoint])
  return compact
}

export function RegulationDocumentListPage() {
  const access = useSessionAccess()
  const [page, setPage] = useState(0)
  const [filters, setFilters] = useState<{ documentCode?: string; status?: DocumentStatus }>({})
  const [filterFormKey, setFilterFormKey] = useState(0)
  const surfaceRef = useRef<HTMLDivElement>(null)
  const isCompact = useCompactContainer(surfaceRef, 960)

  const query = useReadQuery(
    JSON.stringify(['ops-regulation-documents', access.userId, filters, page]),
    useCallback(signal => regulationDocumentApi.list({ ...filters, page, size: PAGE_SIZE }, signal), [filters, page]),
  )
  const rows = query.data ?? []
  const hasFilters = Boolean(filters.documentCode || filters.status)

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setFilters({
      documentCode: String(form.get('documentCode') ?? '').trim().toUpperCase() || undefined,
      status: (String(form.get('status') ?? '') || undefined) as DocumentStatus | undefined,
    })
    setPage(0)
  }

  function resetFilters() {
    setFilters({})
    setPage(0)
    setFilterFormKey(value => value + 1)
  }

  return (
    <div className={styles.workspace}>
      <PageHeader
        title="Quản lý quy định"
        description="Văn bản chính sách dùng chung được quản lý theo phiên bản, ngày hiệu lực và quy trình phát hành."
        actions={access.has('REGULATION_CREATE') && (
          <ButtonLink to={documentRoot + '/new'}>Tạo văn bản</ButtonLink>
        )}
      />

      <nav className={styles.workspaceNav} aria-label="Phân loại quản lý quy định">
        <div className={styles.navTabs}>
          <ButtonLink tone="primary" size="compact" autoWidth to={documentRoot}>
            Văn bản chính sách
          </ButtonLink>
          <ButtonLink tone="secondary" size="compact" autoWidth to="/operations/regulations">
            Quy tắc vận hành
          </ButtonLink>
        </div>
        <p className={styles.navCaption}>
          Văn bản chính sách là tài liệu quy định đọc được theo phiên bản; Quy tắc vận hành là tập điều kiện có cấu trúc đang được hệ thống kiểm tra trong đặt chỗ và làm thủ tục.
        </p>
      </nav>

      <Panel>
        <form key={filterFormKey} className={styles.filterForm} onSubmit={applyFilters}>
          <div className={styles.filterField}>
            <Field htmlFor="document-code-filter" label="Mã văn bản (khớp chính xác)">
              <input
                id="document-code-filter"
                name="documentCode"
                maxLength={60}
                placeholder="VD: REG-SAFETY-01"
                defaultValue={filters.documentCode ?? ''}
              />
            </Field>
          </div>
          <div className={styles.filterField}>
            <Field htmlFor="document-status-filter" label="Vòng đời văn bản">
              <select id="document-status-filter" name="status" defaultValue={filters.status ?? ''}>
                <option value="">Tất cả</option>
                {Object.entries(documentStatus).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </Field>
          </div>
          <div className={styles.actions}>
            <Button type="submit" tone="secondary" size="compact" autoWidth>Áp dụng bộ lọc</Button>
            {hasFilters && (
              <Button type="button" tone="text" size="compact" autoWidth onClick={resetFilters}>
                Đặt lại bộ lọc
              </Button>
            )}
          </div>
        </form>

        {(query.loading || query.refreshing) && <Loading label="Đang tải danh sách văn bản…" />}
        {query.error && (
          <Notice title="Chưa tải được danh sách" tone="error">
            <p>{query.error.message}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={query.retry}>Tải lại</Button>
          </Notice>
        )}
        {!query.stale && !query.loading && !query.error && !rows.length && (
          <Empty title={hasFilters ? 'Không có văn bản khớp với bộ lọc hiện tại' : 'Trang này chưa có văn bản quy định'}>
            {hasFilters && (
              <Button tone="secondary" size="compact" autoWidth onClick={resetFilters}>Đặt lại bộ lọc</Button>
            )}
          </Empty>
        )}

        <div ref={surfaceRef} className={styles.catalogSurface}>
          {rows.length > 0 && (
            isCompact ? (
              <div className={styles.docCards} role="list" aria-label="Danh sách văn bản chính sách">
                {rows.map(row => {
                  const applicability = effectiveApplicability(row)
                  return (
                    <article key={row.id} data-doc-id={row.id} role="listitem" className={styles.docCard}>
                      <div className={styles.cardHeader}>
                        <div className={styles.cardIdentity}>
                          <Link className={styles.docTitleLink} to={documentUrl(row.id)}>
                            {row.titleVi}
                          </Link>
                          <span className={styles.metaCode}>
                            {row.documentCode} · Phiên bản {row.version}
                          </span>
                        </div>
                        <div className={styles.badgeGroup}>
                          <Badge label={documentStatus[row.status]} tone={documentStatusTones[row.status]} />
                          <Badge label={applicability.label} tone={applicability.tone} />
                        </div>
                      </div>

                      <dl className={styles.cardMetaGrid}>
                        <div>
                          <dt>Phạm vi áp dụng</dt>
                          <dd>{documentScope[row.scope]}</dd>
                        </div>
                        <div>
                          <dt>Thời hạn hiệu lực</dt>
                          <dd>
                            <p className={styles.periodText}>{documentDate(row.effectiveFrom)} – {documentDate(row.effectiveTo)}</p>
                            {row.effectiveTo && <p className={styles.mutedHint}>Không áp dụng từ {documentDate(row.effectiveTo)}</p>}
                          </dd>
                        </div>
                      </dl>
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className={styles.tableWrap}>
                <DataTable
                  label="Danh sách văn bản chính sách theo mã và phiên bản"
                  headers={['Văn bản chính sách', 'Phiên bản', 'Phạm vi', 'Thời hạn hiệu lực', 'Vòng đời', 'Hiệu lực áp dụng']}
                >
                  {rows.map(row => {
                    const applicability = effectiveApplicability(row)
                    return (
                      <tr key={row.id} data-doc-id={row.id}>
                        <th scope="row">
                          <Link className={styles.docTitleLink} to={documentUrl(row.id)}>
                            {row.titleVi}
                          </Link>
                          <span className={styles.metaCode}>{row.documentCode}</span>
                        </th>
                        <td className={styles.versionBadge}>v{row.version}</td>
                        <td>{documentScope[row.scope]}</td>
                        <td>
                          <p className={styles.periodText}>{documentDate(row.effectiveFrom)} – {documentDate(row.effectiveTo)}</p>
                          {row.effectiveTo && <p className={styles.mutedHint}>Không áp dụng từ {documentDate(row.effectiveTo)}</p>}
                        </td>
                        <td>
                          <div className={styles.badgeGroup}>
                            <Badge label={documentStatus[row.status]} tone={documentStatusTones[row.status]} />
                          </div>
                        </td>
                        <td>
                          <div className={styles.badgeGroup}>
                            <Badge label={applicability.label} tone={applicability.tone} />
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </DataTable>
              </div>
            )
          )}
        </div>

        <div className={styles.pagination}>
          <span role="status" className={styles.mutedHint}>Trang {page + 1}</span>
          <div className={styles.actions}>
            <Button tone="secondary" size="compact" autoWidth disabled={!page || query.loading} onClick={() => setPage(page - 1)}>
              Trang trước
            </Button>
            <Button tone="secondary" size="compact" autoWidth disabled={query.stale || rows.length < PAGE_SIZE} onClick={() => setPage(page + 1)}>
              Trang sau
            </Button>
          </div>
        </div>
      </Panel>
    </div>
  )
}
