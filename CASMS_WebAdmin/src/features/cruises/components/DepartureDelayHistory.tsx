import { useCallback } from 'react'
import { useReadQuery } from '@/shared/api'
import { Badge, DataTable, Panel, RecordFacts } from '@/shared/ui'
import { journeyTime } from '@/shared/lib/journey-time'
import { departureApi } from '../api/departure-api'
import { ReadState } from './DepartureData'
import styles from './ManagerWorkspace.module.css'

const delayCategoryLabels: Record<string, string> = {
  WEATHER: 'Thời tiết',
  TECHNICAL: 'Kỹ thuật',
  PORT_CONGESTION: 'Tắc nghẽn cảng',
  OPERATIONAL: 'Vận hành',
  SAFETY: 'An toàn',
  OTHER: 'Khác',
}

export function DepartureDelayHistory({
  id,
  userId,
  refreshKey,
}: {
  id: string
  userId: string
  refreshKey: number
}) {
  const query = useReadQuery(
    `departure-delay-history:${userId}:${id}:${refreshKey}`,
    useCallback(signal => departureApi.delayHistory(id, signal), [id]),
  )
  const data = query.data
  return (
    <Panel title="Lịch sử dời giờ khởi hành">
      <ReadState {...query} />
      {data && (
        <>
          <div className={styles.disembarkationHeader}>
            <div>
              <strong>
                {data.events.length === 0
                  ? 'Chưa phát sinh lần dời giờ khởi hành'
                  : `Đã ghi nhận ${data.events.length} lần điều chỉnh giờ khởi hành`}
              </strong>
              {data.events.length > 0 && (
                <span className={styles.sectionMeta}>
                  Tổng thời gian dời tích lũy: {data.totalDelayMinutes} phút
                </span>
              )}
            </div>
            <Badge
              label={data.events.length === 0 ? 'Không ghi nhận điều chỉnh lịch' : `Dời +${data.totalDelayMinutes} phút`}
              tone={data.events.length === 0 ? 'neutral' : 'warning'}
            />
          </div>

          <RecordFacts
            entries={[
              ['Giờ ban đầu', data.originalDeparture ? journeyTime(data.originalDeparture) : 'Chưa xác định'],
              ['Giờ dự kiến hiện tại', data.expectedDeparture ? journeyTime(data.expectedDeparture) : 'Chưa xác định'],
              ['Giờ thực tế xuất bến', data.actualDeparture ? journeyTime(data.actualDeparture) : 'Chưa ghi nhận'],
              ['Tổng thời gian dời', `${data.totalDelayMinutes} phút`],
            ]}
          />

          {data.events.length > 0 && (
            <DataTable
              label="Các lần dời giờ đã xác nhận"
              headers={['Thời điểm ghi nhận', 'Số phút', 'Nhóm lý do', 'Lý do']}
            >
              {data.events.map(event => (
                <tr key={event.eventId}>
                  <td>{journeyTime(event.createdAt)}</td>
                  <td>{event.delayMinutes}</td>
                  <td>{delayCategoryLabels[event.category] ?? event.category}</td>
                  <td>{event.reason}</td>
                </tr>
              ))}
            </DataTable>
          )}
        </>
      )}
    </Panel>
  )
}
