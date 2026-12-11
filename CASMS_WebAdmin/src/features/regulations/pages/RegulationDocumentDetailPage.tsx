import { AdminShell } from '@/shared/ui/admin-shell'
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { journeyTime } from '@/shared/lib/journey-time'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, ButtonLink, DataTable, Loading, Modal, Notice, PageHeader, Panel, RecordFacts, SafeMarkdown } from '@/shared/ui'
import { regulationDocumentApi } from '../api/regulation-document-api'
import {
  documentDate,
  documentRoot,
  documentScope,
  documentStatus,
  documentStatusTones,
  documentUrl,
  effectiveApplicability,
  reconcileDocumentAction,
  regulationDocumentErrorMessage,
} from '../model/regulation-document'
import styles from '../components/RegulationDocument.module.css'

const actions = {
  publish: 'Phát hành',
  versions: 'Tạo phiên bản mới',
  retire: 'Ngừng áp dụng',
  delete: 'Xóa bản nháp',
} as const
type Action = keyof typeof actions

const HISTORY_PAGE_SIZE = 20

function useCompactSurface(ref: RefObject<HTMLDivElement | null>, breakpoint = 780) {
  const [compact, setCompact] = useState(() => (typeof window !== 'undefined' ? window.innerWidth < 900 : false))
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

function RegulationDocumentDetailPageContent() {
  const { documentId = '' } = useParams()
  const access = useSessionAccess()
  return <Detail key={`${access.userId}:${documentId}`} id={documentId} />
}

function Detail({ id }: { id: string }) {
  const access = useSessionAccess()
  const navigate = useNavigate()
  const lock = useRef(false)
  const historyRef = useRef<HTMLDivElement>(null)
  const historySectionRef = useRef<HTMLElement>(null)
  const historyCompact = useCompactSurface(historyRef, 780)

  const [action, setAction] = useState<{ type: Action; revision: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [overlapConflict, setOverlapConflict] = useState(false)
  const [pending, setPending] = useState<{ type: Action; revision: number } | null>(null)
  const [readingLang, setReadingLang] = useState<'vi' | 'en'>('vi')
  const [historyPage, setHistoryPage] = useState(0)

  const query = useReadQuery(
    `ops-regulation-document:${access.userId}:${id}`,
    useCallback(signal => regulationDocumentApi.get(id, signal), [id]),
  )
  const doc = query.data
  const familyCode = doc?.documentCode ?? ''

  const siblingQuery = useReadQuery(
    `ops-regulation-siblings:${access.userId}:${familyCode}:${historyPage}`,
    useCallback(
      signal => (familyCode
        ? regulationDocumentApi.list({ documentCode: familyCode, page: historyPage, size: HISTORY_PAGE_SIZE }, signal)
        : Promise.resolve(null)),
      [familyCode, historyPage],
    ),
  )

  const siblings = (siblingQuery.data ?? []).filter(item => item.documentCode === familyCode)

  const allowed = (type: Action) => access.has({
    publish: 'REGULATION_ACTIVATE',
    retire: 'REGULATION_DEACTIVATE',
    versions: 'REGULATION_CREATE',
    delete: 'REGULATION_DELETE',
  }[type]) && (type === 'versions' || (type === 'retire' ? doc?.status === 'PUBLISHED' : doc?.status === 'DRAFT'))

  async function apply() {
    if (!doc || !action || !allowed(action.type) || query.stale || action.revision !== doc.revision || lock.current || pending) return
    lock.current = true
    setBusy(true)
    setError('')
    setOverlapConflict(false)
    try {
      const result = await regulationDocumentApi.change(doc, action.type)
      setAction(null)
      if (!result) {
        navigate(documentRoot)
      } else if (result.id !== doc.id) {
        navigate(documentUrl(result.id) + (access.has('REGULATION_UPDATE') ? '/edit' : ''))
      } else {
        query.retry()
        siblingQuery.retry()
      }
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) {
        setPending(action)
        setAction(null)
        if (action.type === 'versions') siblingQuery.retry()
      }
      if (cause instanceof ApiError && cause.status === 409) {
        if (cause.code === 'REGULATION_DOCUMENT_PERIOD_OVERLAP') {
          setOverlapConflict(true)
          siblingQuery.retry()
        }
        query.retry()
      }
      setError(regulationDocumentErrorMessage(cause, 'Chưa xác minh được kết quả.'))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function reconcile() {
    if (!pending || lock.current) return
    lock.current = true
    setBusy(true)
    try {
      const current = await regulationDocumentApi.get(id)
      const outcome = reconcileDocumentAction(pending, current, false)
      if (outcome.verdict === 'APPLIED') {
        setPending(null)
        setError('')
        siblingQuery.retry()
      } else {
        setError(outcome.message)
        if (pending.type === 'versions') siblingQuery.retry()
      }
      query.retry()
    } catch (cause) {
      if (pending.type === 'delete' && cause instanceof ApiError && cause.status === 404) {
        const outcome = reconcileDocumentAction(pending, null, true)
        if (outcome.verdict === 'APPLIED') {
          navigate(documentRoot)
          return
        }
      }
      setError(regulationDocumentErrorMessage(cause, 'Chưa đọc được trạng thái hiện hành.'))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  function jumpToHistory() {
    setAction(null)
    historySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const applicability = doc ? effectiveApplicability(doc) : null

  return (
    <div className={styles.workspace}>
      <PageHeader
        title={doc?.titleVi ?? 'Chi tiết văn bản chính sách'}
        description={doc ? `${doc.documentCode} · Phiên bản ${doc.version}` : undefined}
        breadcrumbItems={[{ label: 'Quản lý quy định', to: documentRoot }]}
        actions={doc && doc.status === 'DRAFT' && access.has('REGULATION_UPDATE') && !query.stale && !pending ? (
          <ButtonLink to={documentUrl(id) + '/edit'}>Chỉnh sửa bản nháp</ButtonLink>
        ) : undefined}
      />

      {query.loading && <Loading label="Đang đọc phiên bản văn bản…" />}
      {query.error && (
        <Notice title="Chưa đọc được văn bản" tone="error">
          <p>{query.error.message}</p>
          <Button tone="secondary" size="compact" autoWidth onClick={query.retry}>Tải lại</Button>
        </Notice>
      )}
      {error && !action && (
        <Notice title="Chưa hoàn tất thao tác" tone="warning" role="alert">
          <p>{error}</p>
          {overlapConflict && (
            <Button tone="secondary" size="compact" autoWidth onClick={jumpToHistory}>
              Xem lịch sử phiên bản
            </Button>
          )}
        </Notice>
      )}
      {pending && (
        <Notice title="Cần đối chiếu kết quả trước khi gửi lại" tone="warning">
          <p>Không tự động gửi lại yêu cầu để tránh tạo trùng phiên bản.</p>
          <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={() => void reconcile()}>
            Đọc lại từ máy chủ
          </Button>
        </Notice>
      )}

      {doc && applicability && (
        <Panel>
          <div className={styles.detailHeaderBar}>
            <div className={styles.badgeGroup}>
              <Badge label={`Phiên bản ${doc.version}`} tone="neutral" />
              <Badge label={documentStatus[doc.status]} tone={documentStatusTones[doc.status]} />
              <Badge label={applicability.label} tone={applicability.tone} />
            </div>
            <div className={styles.actions}>
              {(Object.keys(actions) as Action[]).filter(allowed).map(type => (
                <Button
                  key={type}
                  tone={type === 'delete' ? 'danger' : 'secondary'}
                  size="compact"
                  autoWidth
                  disabled={query.stale || busy || !!pending}
                  onClick={() => {
                    setError('')
                    setOverlapConflict(false)
                    setAction({ type, revision: doc.revision })
                  }}
                >
                  {actions[type]}
                </Button>
              ))}
            </div>
          </div>

          <RecordFacts
            entries={[
              ['Mã văn bản', doc.documentCode],
              ['Phạm vi áp dụng', documentScope[doc.scope]],
              [
                'Thời hạn hiệu lực',
                `${documentDate(doc.effectiveFrom)} – ${documentDate(doc.effectiveTo)}${doc.effectiveTo ? ' (không bao gồm ngày kết thúc)' : ''}`,
              ],
              ['Phát hành lúc', doc.publishedAt ? journeyTime(doc.publishedAt) : 'Chưa phát hành'],
              ['Phiên bản dữ liệu (revision)', String(doc.revision)],
            ]}
          />

          <section aria-label="Nội dung văn bản">
            <div className={styles.editorHeader}>
              <h2>{readingLang === 'en' && doc.titleEn ? doc.titleEn : 'Nội dung văn bản'}</h2>
              {doc.contentEn && (
                <div className={styles.actions} role="group" aria-label="Chọn ngôn ngữ đọc">
                  <Button
                    type="button"
                    size="compact"
                    autoWidth
                    tone={readingLang === 'vi' ? 'primary' : 'secondary'}
                    aria-pressed={readingLang === 'vi'}
                    onClick={() => setReadingLang('vi')}
                  >
                    Tiếng Việt
                  </Button>
                  <Button
                    type="button"
                    size="compact"
                    autoWidth
                    tone={readingLang === 'en' ? 'primary' : 'secondary'}
                    aria-pressed={readingLang === 'en'}
                    onClick={() => setReadingLang('en')}
                  >
                    Tiếng Anh
                  </Button>
                </div>
              )}
            </div>

            <div className={styles.readingCanvas}>
              <SafeMarkdown content={readingLang === 'en' && doc.contentEn ? doc.contentEn : doc.contentVi} />
            </div>
          </section>
        </Panel>
      )}

      {doc && (
        <section ref={historySectionRef} id="version-history" aria-label="Lịch sử phiên bản">
          <Panel
            title="Lịch sử phiên bản"
            subtitle={`Các phiên bản thuộc mã văn bản ${doc.documentCode}, sắp xếp từ mới nhất.`}
          >
            {(siblingQuery.loading || siblingQuery.refreshing) && <Loading label="Đang tải lịch sử phiên bản…" />}
            {siblingQuery.error && (
              <Notice title="Chưa tải được lịch sử phiên bản" tone="warning">
                <p>Lỗi tải lịch sử không ảnh hưởng đến nội dung văn bản bạn đang đọc.</p>
                <Button tone="secondary" size="compact" autoWidth onClick={siblingQuery.retry}>
                  Tải lại lịch sử
                </Button>
              </Notice>
            )}

            <div ref={historyRef} className={styles.catalogSurface}>
              {!siblingQuery.error && siblings.length > 0 && (
                historyCompact ? (
                  <div className={styles.docCards} role="list" aria-label="Các phiên bản cùng mã văn bản">
                    {siblings.map(item => {
                      const itemApp = effectiveApplicability(item)
                      const isCurrent = item.id === doc.id
                      return (
                        <article
                          key={item.id}
                          role="listitem"
                          data-sibling-id={item.id}
                          className={`${styles.docCard} ${isCurrent ? styles.docCardCurrent : ''}`.trim()}
                        >
                          <div className={styles.cardHeader}>
                            <div className={styles.cardIdentity}>
                              <strong>v{item.version} · {item.titleVi}</strong>
                              <span className={styles.mutedHint}>
                                {documentDate(item.effectiveFrom)} – {documentDate(item.effectiveTo)}
                              </span>
                            </div>
                            <div className={styles.badgeGroup}>
                              {isCurrent && <Badge label="Đang xem" tone="info" />}
                              <Badge label={documentStatus[item.status]} tone={documentStatusTones[item.status]} />
                              <Badge label={itemApp.label} tone={itemApp.tone} />
                            </div>
                          </div>
                          {!isCurrent && (
                            <div>
                              <ButtonLink tone="secondary" size="compact" autoWidth to={documentUrl(item.id)}>
                                Xem phiên bản v{item.version}
                              </ButtonLink>
                            </div>
                          )}
                        </article>
                      )
                    })}
                  </div>
                ) : (
                  <div className={styles.tableWrap}>
                    <DataTable
                      label="Lịch sử phiên bản cùng mã văn bản"
                      headers={['Phiên bản', 'Tiêu đề', 'Vòng đời', 'Hiệu lực áp dụng', 'Thời hạn', 'Phát hành lúc', 'Thao tác']}
                    >
                      {siblings.map(item => {
                        const itemApp = effectiveApplicability(item)
                        const isCurrent = item.id === doc.id
                        return (
                          <tr key={item.id} data-sibling-id={item.id} className={isCurrent ? styles.currentRow : undefined}>
                            <th scope="row" className={styles.versionBadge}>
                              v{item.version} {isCurrent && <Badge label="Đang xem" tone="info" />}
                            </th>
                            <td>{item.titleVi}</td>
                            <td>
                              <div className={styles.badgeGroup}>
                                <Badge label={documentStatus[item.status]} tone={documentStatusTones[item.status]} />
                              </div>
                            </td>
                            <td>
                              <div className={styles.badgeGroup}>
                                <Badge label={itemApp.label} tone={itemApp.tone} />
                              </div>
                            </td>
                            <td className={styles.periodText}>
                              {documentDate(item.effectiveFrom)} – {documentDate(item.effectiveTo)}
                            </td>
                            <td>{item.publishedAt ? journeyTime(item.publishedAt) : 'Chưa phát hành'}</td>
                            <td>
                              {isCurrent ? (
                                <span className={styles.mutedHint}>Phiên bản hiện tại</span>
                              ) : (
                                <Link className={styles.docTitleLink} to={documentUrl(item.id)}>
                                  Xem phiên bản
                                </Link>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </DataTable>
                  </div>
                )
              )}
            </div>

            {!siblingQuery.error && (historyPage > 0 || siblings.length >= HISTORY_PAGE_SIZE) && (
              <div className={styles.pagination}>
                <span role="status" className={styles.mutedHint}>Trang {historyPage + 1}</span>
                <div className={styles.actions}>
                  <Button
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={historyPage === 0 || siblingQuery.loading}
                    onClick={() => setHistoryPage(page => Math.max(0, page - 1))}
                  >
                    Trang trước
                  </Button>
                  <Button
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={siblingQuery.stale || siblings.length < HISTORY_PAGE_SIZE}
                    onClick={() => setHistoryPage(page => page + 1)}
                  >
                    Trang sau
                  </Button>
                </div>
              </div>
            )}
          </Panel>
        </section>
      )}

      {action && doc && (
        <Modal
          title={actions[action.type]}
          busy={busy}
          onClose={() => setAction(null)}
          footer={(
            <>
              <Button tone="secondary" disabled={busy} data-overlay-dismiss onClick={() => setAction(null)}>
                Quay lại
              </Button>
              <Button
                tone={action.type === 'delete' ? 'danger' : 'primary'}
                busy={busy}
                disabled={query.stale || !allowed(action.type) || action.revision !== doc.revision}
                onClick={() => void apply()}
              >
                {actions[action.type]}
              </Button>
            </>
          )}
        >
          <RecordFacts
            entries={[
              ['Văn bản', `${doc.titleVi} (${doc.documentCode} · v${doc.version})`],
              ['Phạm vi áp dụng', documentScope[doc.scope]],
              ['Thời hạn hiệu lực', `${documentDate(doc.effectiveFrom)} – ${documentDate(doc.effectiveTo)}`],
            ]}
          />
          {action.type === 'versions' && (
            <p>Thao tác này tạo một <strong>bản nháp mới</strong> cùng mã văn bản. Phiên bản gốc không bị ngừng áp dụng và bản mới sẽ không tự động phát hành.</p>
          )}
          {action.type === 'publish' && (
            <p>Sau khi phát hành, nội dung phiên bản này sẽ trở thành chỉ đọc. Máy chủ sẽ kiểm tra điều kiện thời hạn và xung đột với các phiên bản đã phát hành cùng mã.</p>
          )}
          {action.type === 'retire' && (
            <p>Phiên bản này sẽ ngừng áp dụng cho các lần gán quy định về sau, nhưng toàn bộ lịch sử và hồ sơ chuyến đã trình trước đó vẫn được bảo toàn nguyên vẹn.</p>
          )}
          {action.type === 'delete' && (
            <p>Xóa vĩnh viễn bản nháp này khỏi danh mục văn bản.</p>
          )}
          {error && (
            <Notice title="Chưa thực hiện được" tone="error" role="alert">
              <p>{error}</p>
              {overlapConflict && (
                <Button tone="secondary" size="compact" autoWidth onClick={jumpToHistory}>
                  Mở lịch sử phiên bản
                </Button>
              )}
            </Notice>
          )}
        </Modal>
      )}
    </div>
  )
}

export function RegulationDocumentDetailPage() { return <AdminShell><RegulationDocumentDetailPageContent /></AdminShell> }
