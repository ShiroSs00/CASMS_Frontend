import { useCallback, useRef, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { usePageActivation } from '@/shared/lib/usePageActivation'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel, TechnicalDetails } from '@/shared/ui'
import { modelStatus, viewerErrorText } from './model'
import styles from './PublicDisclosure.module.css'

type Visibility = 'UNREVIEWED' | 'PUBLIC' | 'INTERNAL'
type Release = 'UNREVIEWED' | 'APPROVED' | 'REVOKED'
type Area = { id: string; nodeName: string; originalName?: string; deck?: string; visibility: Visibility; publicLabel?: string; inCurrentManifest: boolean }
type Disclosure = { shipId: string; modelId: string; modelStatus: string; publicReleaseStatus: Release; revision: number; assetVersion?: string; assetRevision?: string; approvedDigest?: string; approvedBy?: string; approvedAt?: string; revokedAt?: string; publicSafeExteriorAvailable: boolean; snapshotMatches: boolean; approvalBlockers: string[]; areas: Area[] }
const visibilityLabels: Record<Visibility, string> = { UNREVIEWED: 'Chưa rà soát', PUBLIC: 'Cho khách xem', INTERNAL: 'Nội bộ' }
const releaseLabels: Record<Release, string> = { UNREVIEWED: 'Chưa rà soát', APPROVED: 'Đã duyệt công khai', REVOKED: 'Đã thu hồi' }
const blockers: Record<string, string> = {
  MODEL_NOT_READY: 'Mô hình chưa ở trạng thái Sẵn sàng.', SHIP_NOT_OPERATIONAL: 'Tàu chưa đủ trạng thái hoạt động để hiển thị cho khách.',
  ASSET_IDENTITY_REQUIRED: 'Chưa xác định được phiên bản tệp mô hình.', PUBLIC_SAFE_ASSET_REQUIRED: 'Chưa có tệp 3D dành cho khách hợp lệ. Chuẩn bị và tải gói mô hình dành cho khách trước khi duyệt.',
  PUBLIC_AREA_INVALID: 'Kiểm tra tên công khai và khu vực thuộc manifest hiện tại.',
}
function decode(value: Disclosure, shipId: string, modelId: string) {
  if (!value || value.shipId !== shipId || value.modelId !== modelId || !Number.isSafeInteger(value.revision) || value.revision < 0
    || !Object.hasOwn(releaseLabels, value.publicReleaseStatus) || !Array.isArray(value.approvalBlockers) || !value.approvalBlockers.every(code => typeof code === 'string')
    || typeof value.publicSafeExteriorAvailable !== 'boolean' || typeof value.snapshotMatches !== 'boolean'
    || !Array.isArray(value.areas) || value.areas.some(area => !area?.id || !area.nodeName || !Object.hasOwn(visibilityLabels, area.visibility))) throw new Error('Chưa đối chiếu được cấu hình công khai của mô hình.')
  return value
}

/** One disclosure workspace in the existing model UI; no operational classification changes. */
export function PublicDisclosurePanel({ shipId, modelId }: { shipId: string; modelId: string }) {
  const access = useSessionAccess()
  const visible = access.roles.includes('ADMIN') && access.has('SHIP_MODEL_READ')
  const root = `/ships/${encodeURIComponent(shipId)}/models/${encodeURIComponent(modelId)}`
  const read = useReadQuery(`public-disclosure:${shipId}:${modelId}:${visible}`, useCallback(async signal => visible
    ? decode(await apiRequest<Disclosure>(root + '/public-disclosure', { signal }), shipId, modelId) : null, [visible, root, shipId, modelId]))
  usePageActivation(read.retry, visible)
  const [search, setSearch] = useState(''), [page, setPage] = useState(0)
  const [editor, setEditor] = useState<{ area: Area; revision: number } | null>(null)
  const [visibility, setVisibility] = useState<Visibility>('UNREVIEWED'), [label, setLabel] = useState('')
  const [review, setReview] = useState<{ action: 'approve' | 'revoke'; revision: number } | null>(null)
  const [reason, setReason] = useState(''), [error, setError] = useState(''), [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false), lock = useRef(false)
  if (!visible) return null
  const data = read.data
  const disabled = busy || uncertain || read.stale || !data
  const canUpdate = access.has('SHIP_MODEL_PUBLIC_VISIBILITY_UPDATE')
  const canReview = access.has('SHIP_MODEL_PUBLIC_REVIEW')
  const term = search.trim().toLocaleLowerCase('vi')
  const filtered = (data?.areas ?? []).filter(area => !term || [area.originalName, area.publicLabel, area.deck].some(value => value?.toLocaleLowerCase('vi').includes(term)))
  const pages = Math.max(1, Math.ceil(filtered.length / 10)), activePage = Math.min(page, pages - 1)
  const rows = filtered.slice(activePage * 10, activePage * 10 + 10)
  function reload() { setEditor(null); setReview(null); setUncertain(false); read.retry() }
  async function mutate(path: string, method: 'PUT' | 'POST', revision: number, body: unknown) {
    if (lock.current || disabled || !data || revision !== data.revision) return
    lock.current = true; setBusy(true); setError(''); setSuccess('')
    try {
      const saved = decode(await apiRequest<Disclosure>(root + path, { method, ifMatch: revision, body }), shipId, modelId)
      if (saved.revision < revision) throw new Error('Phản hồi chưa xác nhận phiên bản vừa lưu. Tải lại để đối chiếu.')
      setEditor(null); setReview(null); read.retry(); setSuccess('Đã cập nhật cấu hình công khai. Các dữ liệu vận hành được giữ nguyên.')
    } catch (cause) {
      setError(cause instanceof Error ? viewerErrorText(cause.message) : 'Chưa cập nhật được cấu hình công khai.')
      if (cause instanceof ApiError && cause.status === 409) { setEditor(null); setReview(null); read.retry() }
      if (!(cause instanceof ApiError) || cause.status === 0 || cause.status >= 500) setUncertain(true)
    } finally { lock.current = false; setBusy(false) }
  }
  const changed = Boolean(data && (editor && editor.revision !== data.revision || review && review.revision !== data.revision))
  return <Panel title="Công khai mô hình 3D" subtitle="Rà soát nội dung dành cho khách, sau đó phê duyệt riêng bản công khai.">
    <div className={styles.stack}>
      <p>Trạng thái Sẵn sàng phục vụ vận hành nội bộ. Khách chỉ xem được nội dung đã duyệt và tệp 3D dành cho khách.</p>
      {read.loading && <Loading label="Đang tải cấu hình công khai…" />}
      {read.error && <Notice title="Chưa đọc được cấu hình công khai" tone="error">{viewerErrorText(read.error.message)} <Button tone="text" onClick={reload}>Tải lại</Button></Notice>}
      {data && <>
        <dl className={styles.summary}>
          <div><dt>Vòng đời mô hình</dt><dd>{modelStatus[data.modelStatus] ?? data.modelStatus}</dd></div>
          <div><dt>Bản công khai</dt><dd><Badge label={releaseLabels[data.publicReleaseStatus]} tone={data.publicReleaseStatus === 'APPROVED' ? 'success' : 'neutral'} /></dd></div>
          <div><dt>Phiên bản rà soát</dt><dd>{data.revision}</dd></div>
        </dl>
        {data.publicReleaseStatus === 'APPROVED' && !data.snapshotMatches && <Notice title="Bản duyệt cần được đối chiếu lại" tone="warning">Nội dung đã thay đổi so với bản được duyệt. Khách chưa thể truy cập mô hình này.</Notice>}
        {data.approvalBlockers.length > 0 && <Notice title="Chưa thể phê duyệt công khai" tone="warning"><ul>{data.approvalBlockers.map(code => <li key={code}>{blockers[code] ?? 'Cần đối chiếu lại điều kiện phê duyệt.'}</li>)}</ul></Notice>}
        <div className={styles.actions}>
          <Button tone="secondary" autoWidth disabled={busy || read.loading} onClick={reload}>Tải lại cấu hình công khai</Button>
          {canReview && <Button autoWidth disabled={disabled || data.approvalBlockers.length > 0 || data.snapshotMatches} onClick={() => { setReview({ action: 'approve', revision: data.revision }); setReason(''); setError('') }}>Duyệt công khai</Button>}
          {canReview && data.publicReleaseStatus === 'APPROVED' && <Button tone="danger" autoWidth disabled={disabled} onClick={() => { setReview({ action: 'revoke', revision: data.revision }); setReason(''); setError('') }}>Thu hồi bản công khai</Button>}
        </div>
        <TechnicalDetails label="Phiên bản tệp và bằng chứng phê duyệt" entries={[
          ['Phiên bản tệp', data.assetVersion ?? 'Chưa có'], ['Revision manifest', data.assetRevision ?? 'Chưa có'],
          ['Digest đã duyệt', data.approvedDigest ?? 'Chưa có'], ['Người duyệt', data.approvedBy ?? 'Chưa có'],
          ['Thời điểm duyệt', data.approvedAt ?? 'Chưa có'], ['Thời điểm thu hồi', data.revokedAt ?? 'Chưa có'],
        ]} />
        <Field htmlFor={`public-area-search-${modelId}`} label="Tìm khu vực để rà soát"><input id={`public-area-search-${modelId}`} type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(0) }} /></Field>
        {rows.length > 0 ? <DataTable label="Rà soát khu vực công khai" headers={['Tên gốc · chỉ dành cho Admin','Boong','Phạm vi hiển thị','Tên dành cho khách','Thao tác']}>
          {rows.map(area => <tr key={area.id}><th scope="row" className={styles.name}>{area.originalName ?? area.nodeName}{!area.inCurrentManifest && <small>Không thuộc manifest hiện tại</small>}</th><td>{area.deck ?? 'Chưa liên kết'}</td><td>{visibilityLabels[area.visibility]}</td><td className={styles.name}>{area.publicLabel ?? '—'}</td><td>{canUpdate && <Button tone="secondary" size="compact" autoWidth disabled={disabled} aria-label={`Rà soát khu vực: ${area.originalName ?? area.nodeName}`} onClick={() => { setEditor({ area, revision: data.revision }); setVisibility(area.visibility); setLabel(area.publicLabel ?? ''); setError('') }}>Rà soát</Button>}</td></tr>)}
        </DataTable> : <Empty title={search ? 'Không tìm thấy khu vực phù hợp' : 'Mô hình chưa có khu vực để rà soát'} />}
        <nav className={styles.actions} aria-label="Phân trang khu vực công khai"><Button tone="secondary" size="compact" autoWidth disabled={activePage === 0} onClick={() => setPage(activePage - 1)}>Trước</Button><span role="status">Trang {activePage + 1}/{pages} · {filtered.length} khu vực</span><Button tone="secondary" size="compact" autoWidth disabled={activePage + 1 >= pages} onClick={() => setPage(activePage + 1)}>Sau</Button></nav>
      </>}
      {success && <Notice title="Đã lưu" tone="success">{success}</Notice>}
      {error && <Notice title="Chưa xác nhận được thay đổi" tone="error">{error}{uncertain && <Button tone="secondary" onClick={reload}>Tải lại để đối chiếu</Button>}</Notice>}
    </div>
    {editor && <Modal title="Rà soát khu vực dành cho khách" busy={busy} onClose={() => setEditor(null)} footer={<><Button tone="secondary" disabled={busy} onClick={() => setEditor(null)}>Hủy</Button><Button disabled={disabled || changed || visibility === 'PUBLIC' && (!label.trim() || !editor.area.inCurrentManifest)} onClick={() => void mutate(`/areas/${encodeURIComponent(editor.area.id)}/public-disclosure`, 'PUT', editor.revision, { visibility, publicLabel: visibility === 'PUBLIC' ? label.trim() : null })}>Lưu phạm vi hiển thị</Button></>}>
      <div className={styles.stack}><p className={styles.name}>{editor.area.originalName ?? editor.area.nodeName} · {editor.area.deck ?? 'Chưa liên kết boong'}</p>
        <Field htmlFor="public-area-visibility" label="Phạm vi hiển thị"><select id="public-area-visibility" value={visibility} disabled={disabled || changed} onChange={event => { setVisibility(event.target.value as Visibility); setLabel('') }}>{Object.entries(visibilityLabels).map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select></Field>
        {visibility === 'PUBLIC' && <Field htmlFor="public-area-label" label="Tên dành cho khách *" hint="Dùng tên đã được duyệt cho khách. Tên kỹ thuật gốc vẫn được giữ trong hệ thống nội bộ."><input id="public-area-label" value={label} maxLength={200} disabled={disabled || changed} onChange={event => setLabel(event.target.value)} /></Field>}
        <p>Lưu thay đổi sẽ hủy phê duyệt công khai trước đó. Cần duyệt lại bản công khai sau khi rà soát.</p>
        {changed && <Notice title="Dữ liệu đã thay đổi" tone="warning">Đóng biểu mẫu, tải lại và mở khu vực lần nữa để đối chiếu.</Notice>}
        {error && <Notice title="Chưa lưu được" tone="error">{error}</Notice>}
      </div>
    </Modal>}
    {review && <Modal title={review.action === 'approve' ? 'Duyệt bản công khai' : 'Thu hồi bản công khai'} busy={busy} onClose={() => setReview(null)} footer={<><Button tone="secondary" disabled={busy} onClick={() => setReview(null)}>Quay lại</Button><Button tone={review.action === 'revoke' ? 'danger' : 'primary'} disabled={disabled || changed || review.action === 'approve' && Boolean(data?.approvalBlockers.length)} onClick={() => void mutate('/public-release/' + review.action, 'POST', review.revision, { reason: reason.trim() || null })}>{review.action === 'approve' ? 'Xác nhận duyệt công khai' : 'Xác nhận thu hồi'}</Button></>}>
      <div className={styles.stack}><p>{review.action === 'approve' ? 'Xác nhận tệp 3D dành cho khách đã được kiểm tra, không chứa hình khối hoặc thông tin nội bộ chưa được phép công khai. Phê duyệt gắn với đúng phiên bản tệp và cấu hình đang rà soát.' : 'Khách sẽ không thể tải manifest hoặc tệp 3D của bản này. Danh sách phòng và tồn chỗ đặt phòng vẫn giữ nguyên.'}</p>
        <Field htmlFor="public-release-reason" label="Ghi chú rà soát (tùy chọn)"><textarea id="public-release-reason" rows={3} maxLength={1000} value={reason} disabled={disabled || changed} onChange={event => setReason(event.target.value)} /></Field>
        {changed && <Notice title="Phiên bản đã thay đổi" tone="warning">Đóng hộp thoại và đối chiếu phiên bản mới trước khi quyết định.</Notice>}
        {error && <Notice title="Chưa thực hiện được" tone="error">{error}</Notice>}
      </div>
    </Modal>}
  </Panel>
}
