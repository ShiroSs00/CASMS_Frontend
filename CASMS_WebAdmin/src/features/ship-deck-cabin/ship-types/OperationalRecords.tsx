import { useCallback, useId, useRef, useState } from 'react'
import { useFleetQuery } from '../hooks/useFleetQuery'
import { Button, DataTable, Empty, Field, FormErrorSummary, Loading, Modal, Notice } from '@/shared/ui'
import { shipError, shipTypesApi, unknownOutcome, type MaintenanceDraft } from './api'
import { profileGroups, type ProfileField } from './profile'
import { formatDate } from '../model/types'
import styles from './ShipWork.module.css'

function MaintenanceEditor({ id, onClose, onSave }: { id: string; onClose: () => void; onSave: () => void }) {
  const formId = useId()
  const recordId = useRef(crypto.randomUUID())
  const [draft, setDraft] = useState<MaintenanceDraft>({ work: '', performedOn: '', result: '', notes: '', documentReferences: [] })
  const [references, setReferences] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [failure, setFailure] = useState('')
  const [pending, setPending] = useState<MaintenanceDraft | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const form = useRef<HTMLFormElement>(null)
  async function save() {
    if (lock.current) return
    const payload = pending ?? { ...draft, work: draft.work.trim(), result: draft.result.trim(), notes: draft.notes.trim(),
      documentReferences: references.split(/\r?\n/).map(v => v.trim()).filter(Boolean) }
    const validation: Record<string, string> = {}
    if (!payload.work || payload.work.length > 200) validation.work = 'Nhập công việc, tối đa 200 ký tự.'
    if (!payload.result || payload.result.length > 2000) validation.result = 'Nhập kết quả, tối đa 2.000 ký tự.'
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
    if (!payload.performedOn || payload.performedOn > today) validation.performedOn = 'Chọn ngày thực hiện không ở tương lai.'
    if (payload.notes.length > 4000) validation.notes = 'Ghi chú tối đa 4.000 ký tự.'
    const refs = payload.documentReferences
    if (refs.length > 100 || refs.some(v => v.length > 255) || new Set(refs.map(v => v.toLowerCase())).size !== refs.length)
      validation.references = 'Tối đa 100 tham chiếu không trùng, mỗi mục tối đa 255 ký tự.'
    setErrors(validation)
    if (Object.keys(validation).length) { requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()); return }
    lock.current = true
    setBusy(true)
    setFailure('')
    try { await shipTypesApi.recordMaintenance(id, recordId.current, payload); onSave() }
    catch (error) {
      setPending(unknownOutcome(error) ? payload : null)
      setFailure(shipError(error))
    } finally { lock.current = false; setBusy(false) }
  }
  const change = (key: keyof MaintenanceDraft, value: string) => setDraft(current => ({ ...current, [key]: value }))
  return <Modal wide title="Ghi nhận bảo trì" onClose={onClose} busy={busy || Boolean(pending)}
    footer={<><Button tone="secondary" data-overlay-dismiss disabled={busy || Boolean(pending)} onClick={onClose}>Hủy</Button>
      <Button type="submit" form={formId} busy={busy}>{pending ? 'Gửi lại bản ghi' : 'Lưu bản ghi'}</Button></>}>
    <form id={formId} ref={form} className={styles.profileEditor} noValidate onSubmit={event => { event.preventDefault(); void save() }}>
      {failure && <Notice title={pending ? 'Chưa xác định kết quả lưu' : 'Chưa lưu được bản ghi'} tone="error">{failure}
        {pending && <p>Gửi lại để xác minh cùng bản ghi; hệ thống giữ nguyên mã và nội dung.</p>}</Notice>}
      <FormErrorSummary errors={errors} />
      <Field htmlFor={formId + '-work'} label="Công việc *" error={errors.work}><input required maxLength={200} disabled={busy || Boolean(pending)} value={draft.work} onChange={e => change('work', e.target.value)} /></Field>
      <div className={styles.shortField}><Field htmlFor={formId + '-date'} label="Ngày thực hiện *" error={errors.performedOn}><input type="date" required disabled={busy || Boolean(pending)} value={draft.performedOn} onChange={e => change('performedOn', e.target.value)} /></Field></div>
      <Field htmlFor={formId + '-result'} label="Kết quả *" error={errors.result}><textarea rows={3} required maxLength={2000} disabled={busy || Boolean(pending)} value={draft.result} onChange={e => change('result', e.target.value)} /></Field>
      <Field htmlFor={formId + '-notes'} label="Ghi chú" error={errors.notes}><textarea rows={3} maxLength={4000} disabled={busy || Boolean(pending)} value={draft.notes} onChange={e => change('notes', e.target.value)} /></Field>
      <Field htmlFor={formId + '-refs'} label="Tài liệu tham chiếu" hint="Không bắt buộc. Mỗi tham chiếu trên một dòng." error={errors.references}><textarea rows={2} disabled={busy || Boolean(pending)} value={references} onChange={e => setReferences(e.target.value)} /></Field>
      <p>Ghi nhận kết quả bảo trì không tự đưa tàu về Sẵn sàng hoạt động.</p>
    </form>
  </Modal>
}

export function OperationalRecords({ id, archived }: { id: string; archived: boolean }) {
  const [editing, setEditing] = useState(false)
  const [before, setBefore] = useState<string>()
  const [revision, setRevision] = useState<number>()
  const maintenance = useFleetQuery('ship-maintenance:' + id + ':' + before,
    useCallback(signal => shipTypesApi.maintenance(id, before, signal), [id, before]))
  const history = useFleetQuery('ship-profile-history:' + id + ':' + revision,
    useCallback(signal => shipTypesApi.history(id, revision, signal), [id, revision]))
  return <section className={styles.operationalRecords} aria-labelledby="operational-records-title">
    <div className={styles.profileHeader}><h2 id="operational-records-title">Bảo trì và đăng kiểm</h2>
      {!archived && <Button tone="secondary" onClick={() => setEditing(true)}>Ghi nhận bảo trì</Button>}</div>
    <h3>Lịch sử bảo trì</h3>
    {maintenance.loading && <Loading label="Đang tải bản ghi bảo trì…" />}
    {maintenance.error && <Notice title="Chưa tải được lịch sử bảo trì" tone="error">{shipError(maintenance.error)} <Button tone="text" onClick={maintenance.retry}>Thử lại</Button></Notice>}
    {maintenance.data && (maintenance.data.length ? <DataTable label="Lịch sử bảo trì" headers={['Ngày thực hiện', 'Công việc', 'Kết quả', 'Tài liệu']}>
      {maintenance.data.map(record => <tr key={record.recordId}><td>{formatDate(record.data.performedOn)}</td><th scope="row">{record.data.work}</th>
        <td>{record.data.result}{record.data.notes && <small>{record.data.notes}</small>}</td><td>{record.data.documentReferences.join('; ') || 'Không có'}</td></tr>)}
    </DataTable> : <Empty title="Chưa có bản ghi bảo trì" />)}
    {(before || maintenance.data?.length === 20) && <div className={styles.actions}>
      {before && <Button tone="text" onClick={() => setBefore(undefined)}>Mới nhất</Button>}
      {maintenance.data?.length === 20 && <Button tone="secondary" onClick={() => setBefore(maintenance.data?.at(-1)?.recordedAt)}>Bản ghi cũ hơn</Button>}
    </div>}
    <h3>Lịch sử cập nhật hồ sơ</h3>
    {history.loading && <Loading label="Đang tải lịch sử đăng kiểm…" />}
    {history.error && <Notice title="Chưa tải được lịch sử hồ sơ" tone="error">{shipError(history.error)} <Button tone="text" onClick={history.retry}>Thử lại</Button></Notice>}
    {history.data && (history.data.length ? <DataTable label="Lịch sử cập nhật hồ sơ" headers={['Thời điểm', 'Nội dung thay đổi']}>
      {history.data.map(record => <tr key={record.revision}><td>{formatDate(record.changedAt)}</td><td><dl className={styles.historyChanges}>
        {profileGroups.flatMap<ProfileField>(group => [...group.fields]).filter(({ key }) => JSON.stringify(record.previousProfile?.[key]) !== JSON.stringify(record.profile?.[key])).map(({ key, label }) => {
          const display = (value: unknown) => Array.isArray(value) ? value.join('; ') || 'Không có' : String(value ?? 'Chưa cung cấp')
          return <div key={key}><dt>{label}</dt><dd>{display(record.previousProfile?.[key])} → {display(record.profile?.[key])}</dd></div>
        })}</dl></td></tr>)}
    </DataTable> : <Empty title="Chưa có lần cập nhật hồ sơ" />)}
    {(revision || history.data?.length === 20) && <div className={styles.actions}>
      {revision && <Button tone="text" onClick={() => setRevision(undefined)}>Mới nhất</Button>}
      {history.data?.length === 20 && <Button tone="secondary" onClick={() => setRevision(history.data?.at(-1)?.revision)}>Lần cập nhật cũ hơn</Button>}
    </div>}
    {editing && <MaintenanceEditor id={id} onClose={() => setEditing(false)} onSave={() => { setEditing(false); setBefore(undefined); maintenance.retry() }} />}
  </section>
}
