import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Button, Empty, Loading, Notice, PageHeader } from '@/shared/ui'
import { CruiseFrame } from '../components/CruiseUI'
import { ServiceLocationRequests } from '../components/ServiceLocationRequests'
import styles from '../staffing/Staffing.module.css'

type InboxItem = { cruiseId: string; name: string; code: string; pending: number }
const loadInbox = (signal: AbortSignal) => apiRequest<InboxItem[]>('/cruise/service-locations/inbox', { signal })

export function ServiceLocationInboxPage() {
  const access = useSessionAccess()
  const query = useReadQuery(`service-location-inbox:${access.userId}`, loadInbox)
  const [selected, setSelected] = useState<InboxItem | null>(null)
  const [params, setParams] = useSearchParams()
  const requestedId = params.get('cruiseId')
  const pending = query.data ?? []
  const savedSelection = selected?.cruiseId === requestedId ? selected : null
  const current = requestedId ? pending.find(item => item.cruiseId === requestedId) ?? savedSelection : pending[0]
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
          <div className={current ? styles.locationWorkspace : styles.stack}>
          <section className={styles.locationQueue} aria-label="Chuyến có đề nghị bố trí">
            {!query.loading && !query.error && <p className={styles.resultCount}>{pending.length} chuyến · {totalPending} đề nghị chờ</p>}
            {query.loading && <Loading label="Đang tải các chuyến chờ phản hồi…" />}
            {query.error && (
              <Notice tone="error" title="Chưa tải được danh sách chuyến">
                <Button tone="secondary" size="compact" autoWidth onClick={query.retry}>Thử lại</Button>
              </Notice>
            )}
            {query.data && requestedId && !current && (
              <Empty title="Chuyến này hiện không có đề nghị nào chờ phản hồi">
                <Button tone="secondary" size="compact" autoWidth onClick={() => openTour(null)}>
                  Xem tất cả chuyến đang chờ
                </Button>
              </Empty>
            )}
            {query.data && !requestedId && !pending.length && (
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
