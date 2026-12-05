import { useCallback, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { journeyTime } from '@/shared/lib/journey-time'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, ButtonLink, Loading, Modal, Notice, PageHeader, Panel, RecordFacts } from '@/shared/ui'
import { regulationDocumentApi } from '../api/regulation-document-api'
import { documentDate, documentRoot, documentScope, documentStatus, documentUrl } from '../model/regulation-document'
import styles from '../components/RegulationDocument.module.css'

const actions = { publish: 'Phát hành', retire: 'Ngừng áp dụng', versions: 'Tạo phiên bản mới', delete: 'Xóa bản nháp' }
type Action = keyof typeof actions

export function RegulationDocumentDetailPage() {
  const { documentId = '' } = useParams()
  const access = useSessionAccess()
  return <Detail key={`${access.userId}:${documentId}`} id={documentId}/>
}

function Detail({ id }: { id: string }) {
  const access = useSessionAccess(), navigate = useNavigate(), lock = useRef(false)
  const [action, setAction] = useState<{ type: Action; revision: number } | null>(null)
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [pending, setPending] = useState<{ type: Action; revision: number } | null>(null)
  const query = useReadQuery('ops-regulation-document:' + id, useCallback(signal => regulationDocumentApi.get(id, signal), [id]))
  const doc = query.data
  const allowed = (type: Action) => access.has({
    publish: 'REGULATION_ACTIVATE', retire: 'REGULATION_DEACTIVATE', versions: 'REGULATION_CREATE', delete: 'REGULATION_DELETE',
  }[type]) && (type === 'versions' || (type === 'retire' ? doc?.status === 'PUBLISHED' : doc?.status === 'DRAFT'))
  async function apply() {
    if (!doc || !action || !allowed(action.type) || query.stale || action.revision !== doc.revision || lock.current || pending) return
    lock.current = true; setBusy(true); setError('')
    try {
      const result = await regulationDocumentApi.change(doc, action.type)
      setAction(null)
      if (!result) navigate(documentRoot)
      else if (result.id !== doc.id) navigate(documentUrl(result.id) + (access.has('REGULATION_UPDATE') ? '/edit' : ''))
      else query.retry()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) { setPending(action); setAction(null) }
      if (cause instanceof ApiError && cause.status === 409) query.retry()
      setError(cause instanceof Error ? cause.message : 'Chưa xác minh được kết quả.')
    } finally { lock.current = false; setBusy(false) }
  }
  async function reconcile() {
    if (!pending || lock.current) return
    lock.current = true; setBusy(true)
    try {
      const current = await regulationDocumentApi.get(id)
      if (pending.type === 'versions') {
        setError('Chưa thể đối chiếu phiên bản mới từ mã bản gốc. Kiểm tra nhóm phiên bản trong danh sách.')
      } else if (pending.type !== 'delete' && current.revision >= pending.revision &&
          (current.revision === pending.revision || current.status === (pending.type === 'publish' ? 'PUBLISHED' : 'RETIRED'))) {
        setPending(null); setError('')
      }
      query.retry()
    } catch (cause) {
      if (pending.type === 'delete' && cause instanceof ApiError && cause.status === 404) navigate(documentRoot)
      else setError(cause instanceof Error ? cause.message : 'Chưa đọc được trạng thái hiện hành.')
    } finally { lock.current = false; setBusy(false) }
  }
  return <div className={styles.workspace}>
    <PageHeader title={doc?.titleVi ?? 'Chi tiết văn bản quy định'} breadcrumbItems={[{ label: 'Văn bản quy định', to: documentRoot }]}/>
    {query.loading && <Loading label="Đang đọc phiên bản văn bản…"/>}
    {query.error && <Notice title="Chưa đọc được văn bản" tone="error">{query.error.message}<Button tone="secondary" onClick={query.retry}>Tải lại</Button></Notice>}
    {error && !action && <Notice title="Chưa hoàn tất thao tác" tone="warning">{error}</Notice>}
    {pending && <Notice title="Cần đối chiếu kết quả trước khi gửi lại" tone="warning">
      <Button tone="secondary" disabled={busy} onClick={() => void reconcile()}>Đọc lại từ máy chủ</Button>
    </Notice>}
    {doc && <Panel>
      <RecordFacts entries={[[ 'Mã văn bản', doc.documentCode ], ['Phiên bản', String(doc.version)], ['Phạm vi', documentScope[doc.scope]],
        ['Hiệu lực từ', documentDate(doc.effectiveFrom)], ['Hết hiệu lực từ', documentDate(doc.effectiveTo)], ['Phát hành lúc', doc.publishedAt ? journeyTime(doc.publishedAt) : 'Chưa phát hành'], ['Trạng thái', <Badge label={documentStatus[doc.status]}/>]]}/>
      <div className={styles.actions}>
        {doc.status === 'DRAFT' && access.has('REGULATION_UPDATE') && !query.stale && !pending && <ButtonLink to={documentUrl(id) + '/edit'}>Chỉnh sửa bản nháp</ButtonLink>}
        {(Object.keys(actions) as Action[]).filter(allowed).map(type =>
          <Button key={type} tone={type === 'delete' ? 'danger' : 'secondary'} disabled={query.stale || busy || !!pending}
            onClick={() => { setError(''); setAction({ type, revision: doc.revision }) }}>{actions[type]}</Button>)}
      </div>
      <h2>Nội dung tiếng Việt</h2><div className={styles.text}>{doc.contentVi}</div>
      {doc.contentEn && <><h2>{doc.titleEn ?? 'Nội dung tiếng Anh'}</h2><div className={styles.text}>{doc.contentEn}</div></>}
    </Panel>}
    {action && <Modal title={actions[action.type]} busy={busy} onClose={() => setAction(null)}
      footer={<><Button tone="secondary" disabled={busy} data-overlay-dismiss onClick={() => setAction(null)}>Quay lại</Button>
        <Button tone={action.type === 'delete' ? 'danger' : 'primary'} busy={busy} disabled={query.stale || !allowed(action.type) || action.revision !== doc?.revision}
          onClick={() => void apply()}>{actions[action.type]}</Button></>}>
      <p>{doc?.titleVi} · phiên bản {doc?.version}</p>
      {action.type === 'versions' && <p>Tạo bản nháp mới cùng mã văn bản. Kiểm tra ngày hiệu lực trước khi phát hành.</p>}
      {action.type === 'retire' && <p>Ngừng áp dụng phiên bản này và giữ lịch sử.</p>}
      {action.type === 'delete' && <p>Xóa bản nháp này khỏi danh mục.</p>}
      {action.type === 'publish' && <p>Máy chủ sẽ đối chiếu thời hạn và các phiên bản trùng hiệu lực.</p>}
      {error && <Notice title="Chưa thực hiện được" tone="error">{error}</Notice>}
    </Modal>}
  </div>
}
