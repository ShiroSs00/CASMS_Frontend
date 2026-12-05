import { useState } from 'react'
import { Navigate, useLocation, useSearchParams } from 'react-router'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { workspaceFromPathname } from '@/shared/routing'
import { Button, Empty, Loading, Notice, PageHeader } from '@/shared/ui'
import { CruiseFrame } from '../components/CruiseUI'
import { ServiceLocationRequests } from '../components/ServiceLocationRequests'
import styles from '../staffing/Staffing.module.css'

type InboxItem = { cruiseId: string; name: string; code: string; pending: number }
const loadInbox = (signal: AbortSignal) => apiRequest<InboxItem[]>('/cruise/service-locations/inbox', { signal })

export function ServiceLocationInboxPage() {
  const { pathname } = useLocation()
  const [params, setParams] = useSearchParams()
  const requestedId = params.get('cruiseId')
  if (workspaceFromPathname(pathname) === 'ship-management') {
    const next = new URLSearchParams()
    next.set('section', 'service-locations')
    if (requestedId) next.set('cruiseId', requestedId)
    const requestId = params.get('requestId')
    if (requestId) next.set('requestId', requestId)
    const serviceId = params.get('serviceId')
    if (serviceId) next.set('serviceId', serviceId)
    return <Navigate to={`/ship-management/staffing-reviews?${next.toString()}`} replace />
  }
  return <LegacyServiceLocationInbox requestedId={requestedId} params={params} setParams={setParams} />
}

function LegacyServiceLocationInbox({
  requestedId,
  params,
  setParams,
}: {
  requestedId: string | null
  params: URLSearchParams
  setParams: ReturnType<typeof useSearchParams>[1]
}) {
  const access = useSessionAccess()
  const query = useReadQuery(`service-location-inbox:${access.userId}`, loadInbox)
  const [selected, setSelected] = useState<InboxItem | null>(null)
  const pending = query.data ?? []
  const denied = query.error instanceof ApiError && [401, 403].includes(query.error.status)
  const savedSelection = selected?.cruiseId === requestedId ? selected : null
  const current = denied ? undefined : requestedId ? pending.find(item => item.cruiseId === requestedId) ?? savedSelection : pending[0]
  const options = savedSelection && !pending.some(item => item.cruiseId === savedSelection.cruiseId)
    ? [...pending, savedSelection] : pending
  const totalPending = pending.reduce((sum, item) => sum + (item.pending ?? 0), 0)

  function openTour(cruiseId: string | null) {
    const next = new URLSearchParams(params)
    if (cruiseId) next.set('cruiseId', cruiseId)
    else next.delete('cruiseId')
    setParams(next)
  }

  return (
    <CruiseFrame>
      <div className={styles.workspace}>
        <div className={styles.stack}>
          <PageHeader
            title="Bố trí dịch vụ"
            actions={
              <Button tone="secondary" size="compact" autoWidth onClick={query.retry}>
                Cập nhật
              </Button>
            }
          />
          <Notice tone="info" title="Xác nhận tích hợp trong Phương án tàu">
            Khi chuyến đang ở bước rà soát của Quản lý tàu trong Nhân sự &amp; Phương án tàu, việc chọn khu vực vật lý và máy POS cho dịch vụ sẽ tự động xác nhận đề nghị boong của Quản lý dịch vụ. Màn hình này chỉ dùng để tra cứu hoặc trả bổ sung sớm khi cần.
          </Notice>
          <div className={current ? styles.locationWorkspace : styles.stack}>
          <section className={styles.locationQueue} aria-label="Chuyến có đề nghị bố trí">
            {!query.stale && <p className={styles.resultCount}>{pending.length} chuyến · {totalPending} đề nghị chờ</p>}
            {query.refreshing && <Loading label="Đang cập nhật hàng đợi…" />}
            {query.loading && <Loading label="Đang tải các chuyến chờ phản hồi…" />}
            {query.error && (
              <Notice tone={denied ? 'warning' : 'error'} title={denied ? 'Chưa có quyền xem hàng đợi bố trí dịch vụ' : 'Chưa tải được danh sách chuyến'}>
                <p>{denied ? 'Quyền truy cập hiện tại không cho phép xem hàng đợi này.' : 'Chưa xác minh được hàng đợi hiện tại. Hãy tải lại trước khi xử lý đề nghị.'}</p>
                <Button tone="secondary" size="compact" autoWidth onClick={query.retry}>Thử lại</Button>
              </Notice>
            )}
            {!query.stale && query.data && requestedId && !current && (
              <Empty title="Chuyến này hiện không có đề nghị nào chờ phản hồi">
                <Button tone="secondary" size="compact" autoWidth onClick={() => openTour(null)}>
                  Xem tất cả chuyến đang chờ
                </Button>
              </Empty>
            )}
            {!query.stale && query.data && !requestedId && !pending.length && (
              <Empty title="Chưa có đề nghị bố trí dịch vụ nào đang chờ duyệt">
                <p>Khi Quản lý dịch vụ gửi đề nghị bố trí mới cho tàu bạn phụ trách, danh sách sẽ hiển thị tại đây.</p>
              </Empty>
            )}
            {current && <nav className={styles.locationChoices} aria-label="Chọn chuyến cần xem">
              {options.map(item => <button key={item.cruiseId} type="button" aria-current={item.cruiseId === current.cruiseId ? 'location' : undefined} onClick={() => openTour(item.cruiseId)}>
                <strong>{item.name}</strong><span>{item.code}</span><span>{pending.includes(item) ? `${item.pending} đề nghị chờ` : 'Đã phản hồi'}</span>
              </button>)}
            </nav>}
          </section>
          <div className={styles.locationContent}>
          {current && (
            <ServiceLocationRequests
              key={current.cruiseId}
              cruiseId={current.cruiseId}
              unavailable={query.stale}
              onChanged={() => {
                if (!requestedId) openTour(current.cruiseId)
                setSelected(current)
                query.retry()
              }}
            />
          )}
          </div>
          </div>
        </div>
      </div>
    </CruiseFrame>
  )
}
