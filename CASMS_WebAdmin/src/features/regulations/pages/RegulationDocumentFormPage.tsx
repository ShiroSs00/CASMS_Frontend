import { useCallback, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Button, Field, Loading, Notice, PageHeader, Panel, useUnsavedFormGuard } from '@/shared/ui'
import { regulationDocumentApi } from '../api/regulation-document-api'
import { documentRoot, documentScope, documentUrl, sameDocumentInput, unsafeDocumentText, type DocumentInput, type RegulationDocument } from '../model/regulation-document'
import styles from '../components/RegulationDocument.module.css'

export function RegulationDocumentFormPage() {
  const { documentId } = useParams()
  const access = useSessionAccess()
  const query = useReadQuery('ops-document-edit:' + (documentId ?? 'new'), useCallback(
    signal => documentId ? regulationDocumentApi.get(documentId, signal) : Promise.resolve(null), [documentId]))
  const allowed = access.has(documentId ? 'REGULATION_UPDATE' : 'REGULATION_CREATE')
  return <div className={styles.workspace}>
    <PageHeader title={documentId ? 'Chỉnh sửa bản nháp' : 'Tạo văn bản quy định'} breadcrumbItems={[{ label: 'Văn bản quy định', to: documentRoot }]}/>
    {documentId && query.loading && <Loading label="Đang đọc bản nháp…"/>}
    {query.error && <Notice title="Chưa đọc được bản nháp" tone="error">{query.error.message}<Button tone="secondary" onClick={query.retry}>Tải lại</Button></Notice>}
    {query.data && query.data.status !== 'DRAFT' && <Notice title="Phiên bản này chỉ đọc" tone="warning">Tạo phiên bản mới để cập nhật nội dung.</Notice>}
    {(!documentId || query.data) && <DocumentForm key={`${access.userId}:${documentId ?? 'new'}`}
      record={query.data ?? undefined} canEdit={allowed && (!documentId || !query.stale && query.data?.status === 'DRAFT')} onReload={query.retry}/>}
  </div>
}

function DocumentForm({ record, canEdit, onReload }: { record?: RegulationDocument; canEdit: boolean; onReload: () => void }) {
  const navigate = useNavigate(), lock = useRef(false)
  const [base, setBase] = useState(record?.revision)
  const [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<DocumentInput | null>(null), [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const guard = useUnsavedFormGuard(dirty, busy)
  const stale = base !== record?.revision
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (lock.current || stale || pending || !canEdit) return
    const form = new FormData(event.currentTarget)
    const get = (key: string) => String(form.get(key) ?? '')
    const input: DocumentInput = { documentCode: get('documentCode').trim(), titleVi: get('titleVi').trim(), titleEn: get('titleEn').trim() || null,
      scope: get('scope') as DocumentInput['scope'], contentVi: get('contentVi'), contentEn: get('contentEn') || null,
      contentFormat: 'MARKDOWN', effectiveFrom: get('effectiveFrom'), effectiveTo: get('effectiveTo') || null }
    const errors: Record<string, string> = {}
    for (const key of ['titleVi', 'titleEn', 'contentVi', 'contentEn'] as const) {
      if (input[key] && unsafeDocumentText(input[key])) errors[key] = 'Văn bản không hỗ trợ HTML nhúng hoặc liên kết Markdown.'
    }
    if (!input.titleVi) errors.titleVi = 'Nhập tiêu đề tiếng Việt.'
    if (!input.contentVi.trim()) errors.contentVi = 'Nhập nội dung tiếng Việt.'
    if (input.effectiveTo && input.effectiveTo <= input.effectiveFrom) errors.effectiveTo = 'Ngày hết hiệu lực phải sau ngày bắt đầu.'
    setFieldErrors(errors)
    if (Object.keys(errors).length) return
    lock.current = true; setBusy(true); setError('')
    try {
      const saved = await regulationDocumentApi.save(input, record)
      guard.allowLeave(); navigate(documentUrl(saved.id))
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) setPending(input)
      if (cause instanceof ApiError && cause.status === 409) onReload()
      setError(cause instanceof Error ? cause.message : 'Chưa lưu được văn bản.')
    } finally { lock.current = false; setBusy(false) }
  }
  async function reconcile() {
    if (!pending || lock.current) return
    lock.current = true; setBusy(true)
    try {
      if (record) {
        const current = await regulationDocumentApi.get(record.id)
        if (current.revision > (base ?? -1) && sameDocumentInput(current, pending)) {
          guard.allowLeave(); navigate(documentUrl(record.id)); return
        }
        if (current.revision === base) { setPending(null); setError('Bản nháp vẫn ở phiên bản trước. Đối chiếu nội dung trước khi gửi lại.'); return }
      }
      setError('Chưa xác minh được lần lưu. Kiểm tra nhóm phiên bản trong danh sách trước khi tạo hoặc cập nhật lại.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Chưa đọc được dữ liệu hiện hành.') }
    finally { lock.current = false; setBusy(false) }
  }

  return <Panel>
    {guard.prompt}
    {error && <Notice title="Chưa hoàn tất lưu văn bản" tone="warning">{error}</Notice>}
    {pending && <Button tone="secondary" disabled={busy} onClick={() => void reconcile()}>Đối chiếu bản ghi</Button>}
    {stale && <Notice title="Phiên bản bản nháp đã thay đổi" tone="warning"><p>Đối chiếu với nội dung hiện hành trước khi dùng phiên bản mới.</p>
      <Button tone="secondary" disabled={!canEdit || !!pending} onClick={() => setBase(record?.revision)}>Dùng phiên bản hiện hành</Button></Notice>}
    <form onSubmit={event => void save(event)} onChange={() => setDirty(true)}>
      <fieldset disabled={busy || !canEdit} className={styles.form}>
        <Field htmlFor="reg-doc-code" label="Mã văn bản"><input id="reg-doc-code" name="documentCode" required pattern={String.raw`[A-Z0-9][A-Z0-9_.\-]{0,59}`} maxLength={60} readOnly={!!record} defaultValue={record?.documentCode}/></Field>
        <Field htmlFor="reg-doc-title" label="Tiêu đề tiếng Việt" error={fieldErrors.titleVi}><input id="reg-doc-title" name="titleVi" required maxLength={250} defaultValue={record?.titleVi}/></Field>
        <Field htmlFor="reg-doc-title-en" label="Tiêu đề tiếng Anh" error={fieldErrors.titleEn}><input id="reg-doc-title-en" name="titleEn" maxLength={250} defaultValue={record?.titleEn ?? ''}/></Field>
        <Field htmlFor="reg-doc-scope" label="Phạm vi"><select id="reg-doc-scope" name="scope" defaultValue={record?.scope ?? ''} required><option value="">Chọn phạm vi</option>
          {Object.entries(documentScope).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
        <Field htmlFor="reg-doc-from" label="Hiệu lực từ"><input id="reg-doc-from" name="effectiveFrom" type="date" required defaultValue={record?.effectiveFrom}/></Field>
        <Field htmlFor="reg-doc-to" label="Hết hiệu lực từ" error={fieldErrors.effectiveTo}><input id="reg-doc-to" name="effectiveTo" type="date" defaultValue={record?.effectiveTo ?? ''}/></Field>
        <Field htmlFor="reg-doc-body" label="Nội dung tiếng Việt" error={fieldErrors.contentVi} hint="Markdown văn bản, tối đa 100.000 ký tự.">
          <textarea id="reg-doc-body" name="contentVi" rows={10} maxLength={100000} required defaultValue={record?.contentVi}/></Field>
        <Field htmlFor="reg-doc-body-en" label="Nội dung tiếng Anh" error={fieldErrors.contentEn}>
          <textarea id="reg-doc-body-en" name="contentEn" rows={6} maxLength={100000} defaultValue={record?.contentEn ?? ''}/></Field>
        <div className={styles.actions}><Button type="submit" busy={busy} disabled={stale || !!pending}>Lưu bản nháp</Button></div>
      </fieldset>
    </form>
  </Panel>
}
