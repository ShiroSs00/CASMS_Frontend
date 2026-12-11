import { useCallback, useRef, useState } from 'react'
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router'
import { ApiError, useReadQuery } from '@/shared/api'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, DataTable, Empty, Field, Loading, Notice, PageHeader, Panel } from '@/shared/ui'
import { AdminShell } from '@/shared/ui/admin-shell'
import { CruiseStaffAssignments } from '../components/CruiseStaffAssignments'
import { staffingApi, candidateStatusCopy } from './staffing-api'
import { routes, workspaceFromPathname } from '@/shared/routing'
import { ShipOperationsWorkspace } from './ShipOperationsWorkspace'

export function StaffingInboxPage() {
  const [params, setParams] = useSearchParams()
  const path = useParams()
  const cruiseId = params.get('cruiseId') ?? path.cruiseId ?? ''
  const inbox = useReadQuery('internal-work-inbox', useCallback(signal => staffingApi.internalWorkInbox(signal), []))
  return <AdminShell>
    <PageHeader title="Phân công nhân sự nội bộ" />
    <Panel title="Chuyến cần bố trí nhân sự">
      {inbox.loading ? <Loading label="Đang tải chuyến cần phân công…" /> : inbox.error ? <Notice tone="error" title="Chưa tải được danh sách"><p>{inbox.error.message}</p><Button onClick={inbox.retry}>Thử lại</Button></Notice> : <Field label="Chuyến khởi hành" htmlFor="internal-cruise">
        <select id="internal-cruise" value={cruiseId} onChange={e => setParams({ cruiseId: e.target.value })}>
          <option value="">Chọn chuyến khởi hành</option>
          {cruiseId && !inbox.data?.some(c => c.cruiseId === cruiseId) && <option value={cruiseId}>Chuyến đang xem</option>}
          {inbox.data?.map(c => <option key={c.cruiseId} value={c.cruiseId}>{c.cruiseCode} · {c.cruiseName}</option>)}
        </select>
      </Field>}
      {!inbox.loading && !inbox.error && inbox.data?.length === 0 && <Empty title="Không có chuyến đang chờ phân công nội bộ" />}
    </Panel>
    {cruiseId && <InternalAssignmentWorkspace key={cruiseId} cruiseId={cruiseId} />}
  </AdminShell>
}

const day = (value: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(value))
const time = (value: string) => new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))

function InternalAssignmentWorkspace({ cruiseId }: { cruiseId: string }) {
  const access = useSessionAccess()
  const [tick, setTick] = useState(0)
  const [filter, setFilter] = useState('ALL')
  const [date, setDate] = useState('')
  const [kind, setKind] = useState('ALL')
  const [windowId, setWindowId] = useState('')
  const [userId, setUserId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [unknown, setUnknown] = useState(false)
  const lock = useRef(false)
  const query = useReadQuery(`internal-work:${cruiseId}:${tick}`, useCallback(signal => staffingApi.workPlan(cruiseId, signal), [cruiseId]))
  const selected = query.data?.windows.find(w => w.windowId === windowId)
  const canAssign = access.roles.includes('HR_MANAGER') && access.canDo('CRUISE_STAFF_ASSIGN') && query.data?.allowedActions.includes('ASSIGN_INTERNAL_STAFF') === true
  const candidates = useReadQuery(`internal-candidates:${cruiseId}:${windowId}:${tick}:${canAssign}`, useCallback(signal => selected && canAssign ? staffingApi.candidates(cruiseId, selected.kind, selected.resourceId, signal, selected.windowId) : Promise.resolve([]), [cruiseId, selected, canAssign]))
  const refresh = () => { setTick(t => t + 1) }
  async function assign() {
    if (!selected || !canAssign || lock.current || unknown || !candidates.data?.some(c => c.userId === userId && c.status === 'AVAILABLE')) return
    lock.current = true; setBusy(true); setError('')
    try {
      if (selected.kind === 'SERVICE') {
        if (selected.operationalWindow) await staffingApi.assignOperationalWindow(cruiseId, userId, selected.windowId)
        else await staffingApi.assignService(cruiseId, userId, selected.resourceId)
      } else await staffingApi.assignShift(cruiseId, userId, selected.kind, selected.resourceId)
      const fresh = await staffingApi.workPlan(cruiseId)
      if (!fresh.windows.find(w => w.windowId === windowId)?.userIds.includes(userId)) throw new ApiError('Chưa đối chiếu được phân công vừa lưu. Tải lại dữ liệu trước khi tiếp tục.', 502)
      setUserId(''); refresh()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) setUnknown(true)
      setError(businessErrorMessage(cause instanceof ApiError ? cause.code : undefined, cause instanceof Error ? cause.message : ''))
    } finally { lock.current = false; setBusy(false) }
  }
  async function reconcile() {
    try {
      const fresh = await staffingApi.workPlan(cruiseId)
      if (fresh.windows.find(w => w.windowId === windowId)?.userIds.includes(userId)) { setUnknown(false); setError(''); setUserId('') }
      refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Chưa đối chiếu được phân công.') }
  }
  if (query.loading && !query.data) return <Loading label="Đang tải nhu cầu theo khung vận hành…" />
  if (query.error || !query.data) return <Notice tone="error" title="Chưa tải được nhu cầu nhân lực"><p>{query.error?.message}</p><Button onClick={query.retry}>Thử lại</Button></Notice>
  const rows = query.data.windows.filter(w => (kind === 'ALL' || w.kind === kind) && (!date || day(w.startsAt) === date) && (filter === 'ALL' || filter === 'EMPTY' && w.userIds.length === 0 || filter === 'PARTIAL' && w.userIds.length > 0 && w.userIds.length < (w.requiredStaffCount ?? 0) || filter === 'FULL' && w.userIds.length >= (w.requiredStaffCount ?? 0)))
  return <>
    <Panel title="Nhu cầu theo khung vận hành">
      <p>Nhân lực nhà cung cấp được đối soát trong hồ sơ chuyến. Danh sách này chỉ gồm nhiệm vụ nội bộ.</p>
      {!canAssign && <Notice title="Hồ sơ chỉ đọc">Chỉ phân công sau khi rà soát tàu và trước khi trình hồ sơ chuyến.</Notice>}
      {error && <Notice tone="error" title="Chưa xác nhận được phân công">{error}</Notice>}
      {unknown && <Notice tone="warning" title="Chưa xác định kết quả lưu"><p>Đối chiếu dữ liệu đã lưu trước khi phân công tiếp.</p><Button onClick={() => void reconcile()}>Đối chiếu phân công</Button></Notice>}
      <Field label="Tình trạng phân công" htmlFor="internal-filter"><select id="internal-filter" value={filter} onChange={e => setFilter(e.target.value)}><option value="ALL">Tất cả</option><option value="EMPTY">Chưa phân công</option><option value="PARTIAL">Phân công chưa đủ</option><option value="FULL">Đã bố trí đủ</option></select></Field>
      <Field label="Ngày thực hiện" htmlFor="internal-day"><input id="internal-day" type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
      <Field label="Loại nhiệm vụ" htmlFor="internal-kind"><select id="internal-kind" value={kind} onChange={e => setKind(e.target.value)}><option value="ALL">Tất cả</option><option value="SERVICE">Dịch vụ nội bộ</option><option value="ONBOARD">Hoạt động nội bộ</option></select></Field>
      {rows.length ? <DataTable label="Khung vận hành cần nhân sự" headers={['Thời gian', 'Nhiệm vụ', 'Cần / Đã phân công / Còn thiếu', 'Nhân sự', 'Thao tác']}>
        {rows.map(w => <tr key={w.windowId}><td>{time(w.startsAt)} – {time(w.endsAt)}</td><th scope="row">{w.name}</th><td>{w.requiredStaffCount} / {w.userIds.length} / {Math.max(0, (w.requiredStaffCount ?? 0) - w.userIds.length)}</td><td>{w.staff?.map(s => s.fullName || 'Nhân viên chưa có tên hiển thị').join(', ') || 'Chưa phân công'}</td><td>{canAssign ? <Button tone="secondary" size="compact" disabled={busy || unknown} onClick={() => { setWindowId(w.windowId); setUserId('') }}>Chọn nhân sự</Button> : <Badge tone="neutral" label="Chỉ đọc" />}</td></tr>)}
      </DataTable> : <Empty title="Không có nhiệm vụ phù hợp bộ lọc" />}
      {selected && canAssign && <section aria-label="Phân công nhiệm vụ đã chọn"><h3>{selected.name}</h3>
        {candidates.loading ? <Loading label="Đang kiểm tra nhân viên và lịch làm việc…" /> : candidates.error ? <Notice tone="error" title="Chưa tải được nhân viên"><p>{candidates.error.message}</p><Button onClick={candidates.retry}>Thử lại</Button></Notice> : <>
          <Field label="Nhân viên đủ điều kiện" htmlFor="internal-person"><select id="internal-person" value={userId} disabled={busy || unknown} onChange={e => setUserId(e.target.value)}><option value="">Chọn nhân viên đã được bổ sung vào chuyến</option>{candidates.data?.map(c => <option key={c.userId} value={c.userId} disabled={c.status !== 'AVAILABLE'}>{c.fullName || c.username} · {candidateStatusCopy[c.status] ?? 'Chưa xác định điều kiện'}</option>)}</select></Field>
          <Button busy={busy} disabled={!userId || unknown || query.refreshing || candidates.refreshing} onClick={() => void assign()}>Lưu phân công</Button>
        </>}
      </section>}
    </Panel>
    {canAssign && <CruiseStaffAssignments cruiseId={cruiseId} refreshKey={tick} onChanged={refresh} />}
  </>
}

export function StaffingReviewInboxPage() {
  const workspace = workspaceFromPathname(useLocation().pathname)
  if (workspace === 'ship-management') {
    return <ShipOperationsWorkspace />
  }
  return <Navigate to={routes.operations.reviews.list()} replace />
}
