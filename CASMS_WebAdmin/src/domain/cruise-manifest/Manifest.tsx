import { useCallback, useEffect, useId, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, DataTable, Empty, Field, Loading, Notice } from '@/shared/ui'
import styles from './DepartureManifestWorkspace.module.css'
export { DepartureManifestWorkspace } from './DepartureManifestWorkspace'

export type ManifestPassenger = { bookingPassengerId: string; fullName: string; bookingCode: string; bookingStatus: string; cabinNumber: string | null; deckName: string | null; checkinStatus: string | null }
import { checkinLabels } from './labels'
const bookingLabels: Record<string, string> = { Draft: 'Chờ xác nhận', Confirmed: 'Đã xác nhận', Cancelled: 'Đã hủy' }
function decodeManifest(value: unknown, cruiseId: string): { cruiseName: string; cruiseCode: string; passengers: ManifestPassenger[] } {
  if (!value || typeof value !== 'object') throw new Error('Chưa đọc được danh sách hành khách.')
  const row = value as Record<string, unknown>
  if (row.cruiseId !== cruiseId || typeof row.cruiseName !== 'string' || typeof row.cruiseCode !== 'string' || !Array.isArray(row.passengerList)) throw new Error('Danh sách hành khách không thuộc chuyến đã chọn.')
  const rows = row.passengerList.map((item: unknown) => {
    if (!item || typeof item !== 'object') throw new Error('Hồ sơ hành khách chưa hợp lệ.')
    const p = item as Record<string, unknown>
    if (['bookingPassengerId', 'fullName', 'bookingCode', 'bookingStatus'].some(k => typeof p[k] !== 'string' || !(p[k] as string).trim()) || ['cabinNumber', 'deckName', 'checkinStatus'].some(k => p[k] != null && typeof p[k] !== 'string')) throw new Error('Hồ sơ hành khách chưa đầy đủ.')
    // Project only the fields needed by this view; never carry document numbers.
    return { bookingPassengerId: p.bookingPassengerId as string, fullName: p.fullName as string, bookingCode: p.bookingCode as string, bookingStatus: p.bookingStatus as string, cabinNumber: p.cabinNumber as string | null ?? null, deckName: p.deckName as string | null ?? null, checkinStatus: p.checkinStatus as string | null ?? null }
  })
  if (new Set(rows.map(p => p.bookingPassengerId)).size !== rows.length) throw new Error('Danh sách hành khách có bản ghi trùng. Tải lại để đối chiếu.')
  return { cruiseName: row.cruiseName, cruiseCode: row.cruiseCode, passengers: rows }
}
export function CruisePassengerManifest({
  cruiseId,
  onSelectPassenger,
  onPassengersLoaded,
  refreshKey = 0,
}: {
  cruiseId: string
  onSelectPassenger?: (person: ManifestPassenger) => void
  onPassengersLoaded?: (passengers: ManifestPassenger[], cruiseId: string) => void
  refreshKey?: number
}) {
  const access = useSessionAccess()
  const allowed = access.status === 'ready' && access.canDo('CRUISE_MANIFEST_READ')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const searchId = useId()
  const statusId = useId()
  const titleId = useId()
  const query = useReadQuery(
    `manifest:${access.userId}:${cruiseId}:${allowed}:${refreshKey}`,
    useCallback(async signal => allowed ? decodeManifest(await apiRequest(`/cruise/${encodeURIComponent(cruiseId)}/manifest`, { signal }), cruiseId) : null, [cruiseId, allowed]),
  )
  useEffect(() => {
    if (query.data && !query.loading && !query.error) {
      onPassengersLoaded?.(query.data.passengers, cruiseId)
    }
  }, [query.data, query.loading, query.error, cruiseId, onPassengersLoaded])
  const passengers = query.data?.passengers ?? []
  const visible = passengers.filter(p => (!status || (status === 'not-started' ? !p.checkinStatus : p.checkinStatus === status)) && `${p.fullName} ${p.bookingCode} ${p.cabinNumber ?? ''}`.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')))
  const statuses = [...new Set([...passengers.flatMap(p => p.checkinStatus ? [p.checkinStatus] : []), ...(status && status !== 'not-started' ? [status] : [])])]
  if (!allowed) return <Notice title="Chưa có quyền xem danh sách hành khách">{access.status === 'loading' ? 'Đang kiểm tra quyền…' : 'Cần quyền xem manifest chuyến khởi hành. Quyền Check-in không thay thế quyền đọc danh sách này.'}</Notice>
  return <section className={styles.manifest} aria-labelledby={titleId}>
    <div className={styles.heading}><div><h2 id={titleId}>{query.data?.cruiseName ?? 'Danh sách hành khách của chuyến'}</h2>{query.data && <p>{query.data.cruiseCode} · {passengers.length} hành khách</p>}</div><Button tone="secondary" autoWidth disabled={query.loading} onClick={query.retry}>Tải lại danh sách</Button></div>
    {query.loading && <Loading label="Đang tải hành khách…" />}
    {query.error && <Notice title={query.error instanceof ApiError && query.error.status === 403 ? 'Chưa được phép xem hành khách chuyến này' : 'Chưa tải được hành khách'} tone="error">{query.error instanceof ApiError && query.error.status === 403 ? 'Kiểm tra quyền đọc danh sách và phân công chuyến còn hiệu lực với người quản lý.' : query.error.message}<Button onClick={query.retry}>Thử lại</Button></Notice>}
    {!query.loading && !query.error && query.data && <>
      {passengers.length > 0 && <div className={styles.filters}><Field htmlFor={searchId} label="Tìm hành khách"><input id={searchId} type="search" placeholder="Tên, mã đặt chỗ hoặc cabin" value={search} onChange={event => setSearch(event.target.value)} /></Field><Field htmlFor={statusId} label="Thủ tục lên tàu"><select id={statusId} value={status} onChange={event => setStatus(event.target.value)}><option value="">Tất cả trạng thái</option>{(status === 'not-started' || passengers.some(p => !p.checkinStatus)) && <option value="not-started">Chưa bắt đầu</option>}{statuses.map(value => <option key={value} value={value}>{checkinLabels[value] ?? 'Trạng thái chưa được hỗ trợ'}</option>)}</select></Field>{Boolean(search || status) && <Button tone="secondary" autoWidth onClick={() => { setSearch(''); setStatus('') }}>Xóa lọc</Button>}</div>}
      {visible.length ? <DataTable label="Hành khách của chuyến khởi hành" headers={['Hành khách', 'Đặt chỗ', 'Trạng thái đặt chỗ', 'Cabin', 'Boong', 'Thủ tục lên tàu', ...(onSelectPassenger ? ['Thao tác'] : [])]}>
        {visible.map(p => <tr key={p.bookingPassengerId}><th scope="row">{p.fullName}</th><td className={styles.bookingCode}>{p.bookingCode}</td><td><Badge label={bookingLabels[p.bookingStatus] ?? 'Trạng thái chưa được hỗ trợ'} tone={p.bookingStatus === 'Confirmed' ? 'success' : p.bookingStatus === 'Draft' ? 'warning' : 'neutral'} /></td><td>{!p.cabinNumber || p.cabinNumber === 'UNASSIGNED' ? 'Chưa phân Cabin' : p.cabinNumber === 'ASSIGNED' ? 'Đã phân Cabin · chưa có số' : p.cabinNumber}</td><td>{!p.deckName || ['N/A', 'MAIN'].includes(p.deckName) ? 'Chưa có thông tin boong' : p.deckName}</td><td><Badge label={p.checkinStatus ? checkinLabels[p.checkinStatus] ?? 'Trạng thái chưa được hỗ trợ' : 'Chưa bắt đầu'} tone={p.checkinStatus === 'BoardingReady' || p.checkinStatus === 'Completed' ? 'success' : p.checkinStatus === 'InProgress' ? 'info' : p.checkinStatus === 'NeedsReview' ? 'warning' : 'neutral'} /></td>{onSelectPassenger && <td><Button tone="text" size="compact" autoWidth onClick={() => onSelectPassenger(p)}>Xem thủ tục</Button></td>}</tr>)}
      </DataTable> : <Empty title={passengers.length ? 'Không có hành khách khớp bộ lọc' : 'Chưa có hành khách trong chuyến'} />}
    </>}
    <p className={styles.hint}>Check-in, sẵn sàng lên tàu và xác nhận lên tàu được theo dõi theo từng bước trong hồ sơ thủ tục hành khách.</p>
  </section>
}
