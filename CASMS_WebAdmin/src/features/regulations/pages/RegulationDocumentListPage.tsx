import { useCallback, useState, type FormEvent } from 'react'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, Loading, Notice, PageHeader, Panel } from '@/shared/ui'
import { regulationDocumentApi } from '../api/regulation-document-api'
import { documentDate, documentRoot, documentScope, documentStatus, documentUrl, type DocumentStatus } from '../model/regulation-document'
import styles from '../components/RegulationDocument.module.css'

const size = 20
export function RegulationDocumentListPage() {
  const access = useSessionAccess()
  const [page, setPage] = useState(0)
  const [filters, setFilters] = useState<{ documentCode?: string; status?: DocumentStatus }>({})
  const query = useReadQuery(JSON.stringify(['ops-regulation-documents', filters, page]), useCallback(
    signal => regulationDocumentApi.list({ ...filters, page, size }, signal), [filters, page]))
  const rows = query.data ?? []
  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setFilters({ documentCode: String(form.get('documentCode') ?? '').trim().toUpperCase() || undefined,
      status: (String(form.get('status') ?? '') || undefined) as DocumentStatus | undefined })
    setPage(0)
  }
  return <div className={styles.workspace}>
    <PageHeader title="Văn bản quy định" description="Quản lý văn bản dùng chung theo phiên bản và ngày hiệu lực."
      actions={access.has('REGULATION_CREATE') && <ButtonLink to={documentRoot + '/new'}>Tạo văn bản</ButtonLink>}/>
    <ButtonLink tone="secondary" autoWidth to="/operations/regulations">Quy định cấu trúc lịch sử</ButtonLink>
    <Panel>
      <form className={styles.actions} onSubmit={filter}>
        <Field htmlFor="document-code-filter" label="Mã văn bản"><input id="document-code-filter" name="documentCode" maxLength={60}/></Field>
        <Field htmlFor="document-status-filter" label="Trạng thái"><select id="document-status-filter" name="status"><option value="">Tất cả</option>
          {Object.entries(documentStatus).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
        <Button type="submit" autoWidth>Lọc</Button>
      </form>
      {query.loading && <Loading label="Đang tải danh sách văn bản…"/>}
      {query.error && <Notice title="Chưa tải được danh sách" tone="error">{query.error.message}<Button tone="secondary" onClick={query.retry}>Tải lại</Button></Notice>}
      {!query.stale && !rows.length && <Empty title="Trang này không có văn bản phù hợp"/>}
      {!!rows.length && <DataTable label="Văn bản theo mã và phiên bản" headers={['Mã và tên văn bản','Phiên bản','Phạm vi','Hiệu lực','Trạng thái']}>
        {rows.map((row, index) => <tr key={row.id}>
          <th scope="row">{(index === 0 || rows[index - 1].documentCode !== row.documentCode) && <small>{row.documentCode}</small>}
            <ButtonLink tone="text" autoWidth to={documentUrl(row.id)}>{row.titleVi}</ButtonLink></th>
          <td>{row.version}</td><td>{documentScope[row.scope]}</td><td>{documentDate(row.effectiveFrom)} – {documentDate(row.effectiveTo)}</td>
          <td><Badge label={documentStatus[row.status]}/></td>
        </tr>)}
      </DataTable>}
      <div className={styles.actions}>
        <Button tone="secondary" disabled={!page || query.loading} onClick={() => setPage(page - 1)}>Trang trước</Button>
        <span role="status">Trang {page + 1}</span>
        <Button tone="secondary" disabled={query.stale || rows.length < size} onClick={() => setPage(page + 1)}>Trang sau</Button>
      </div>
    </Panel>
  </div>
}
