import { Badge, DataTable, Empty } from '@/shared/ui'
import { formatOperatingBudget } from '../api/preparation-api'
import { displayEmployeeName } from './employee-identity'
import {
  staffingCabinStatusLabels,
  staffingShipStatusLabels,
  type ReviewDetails,
} from './staffing-api'
import styles from './HrStaffingDetail.module.css'

export function HrShipReference({ details }: { details: ReviewDetails }) {
  const { request, ship, areas, plannedServices, staff } = details
  const shipManager = staff.find(member => member.role === 'SHIP_MANAGER')
  const activeAreaIds = new Set(request.activeAreaIds ?? [])
  const activeAreas = areas.filter(area => activeAreaIds.has(area.areaId))
  const totalCabins = ship?.cabins.length ?? 0
  const availableCabins = ship?.cabins.filter(cabin => cabin.status === 'AVAILABLE').length ?? 0

  const areaNameById = new Map(areas.map(area => [area.areaId, area.name]))
  const terminalNameById = new Map(details.terminalOptions.map(term => [term.terminalId, term.name]))

  return (
    <div className={styles.tabPanel}>
      <section className={styles.sectionBlock} aria-labelledby="hr-ref-ship-heading">
        <div className={styles.sectionHeader}>
          <h3 id="hr-ref-ship-heading" className={styles.sectionTitle}>Thông tin tàu và phương án tham chiếu</h3>
          <span className={styles.sectionMeta}>Chỉ đọc · Do Quản lý tàu cấu hình</span>
        </div>

        <dl className={styles.refGrid}>
          <div>
            <dt>Tàu phục vụ</dt>
            <dd>{ship ? ship.name : 'Chưa gán tàu'}</dd>
          </div>
          <div>
            <dt>Trạng thái tàu</dt>
            <dd>
              {ship ? (
                <Badge
                  label={staffingShipStatusLabels[ship.status] ?? ship.status}
                  tone={ship.status === 'READY' || ship.status === 'IN_SERVICE' ? 'success' : 'warning'}
                />
              ) : (
                'Chưa xác định'
              )}
            </dd>
          </div>
          <div>
            <dt>Quản lý tàu phụ trách</dt>
            <dd>{shipManager ? displayEmployeeName(shipManager) : 'Chưa phân công'}</dd>
          </div>
          <div>
            <dt>Mô hình tàu</dt>
            <dd>{ship ? (ship.modelId ? 'Đang áp dụng mô hình sẵn sàng' : 'Chưa có mô hình sẵn sàng') : 'Chưa xác định'}</dd>
          </div>
          <div>
            <dt>Tình trạng cabin</dt>
            <dd>{ship ? `${availableCabins}/${totalCabins} cabin sẵn sàng` : 'Chưa xác định'}</dd>
          </div>
          {request.operatingBudgetVnd && (
            <div>
              <dt>Ngân sách vận hành dự kiến</dt>
              <dd>{formatOperatingBudget(request.operatingBudgetVnd)}</dd>
            </div>
          )}
        </dl>

        {ship && ship.cabins.length > 0 && (
          <details className={styles.cabinDetails}>
            <summary>Xem danh sách cabin ({availableCabins}/{totalCabins} sẵn sàng)</summary>
            <ul className={styles.cabinGrid}>
              {ship.cabins.map(cabin => (
                <li key={cabin.cabinId} className={styles.cabinItem}>
                  <strong>Cabin {cabin.number}</strong>
                  <Badge
                    label={staffingCabinStatusLabels[cabin.status] ?? cabin.status}
                    tone={cabin.status === 'AVAILABLE' ? 'success' : 'warning'}
                  />
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className={styles.sectionBlock} aria-labelledby="hr-ref-areas-heading">
        <div className={styles.sectionHeader}>
          <h3 id="hr-ref-areas-heading" className={styles.sectionTitle}>Khu vực phục vụ và máy POS</h3>
          <span className={styles.sectionMeta}>{activeAreas.length}/{areas.length} khu vực mở</span>
        </div>

        {activeAreas.length === 0 ? (
          <Empty title="Chưa có khu vực phục vụ mở" />
        ) : (
          <DataTable
            label="Danh sách khu vực phục vụ và máy POS"
            headers={['Khu vực phục vụ', 'Máy POS đang gắn']}
          >
            {activeAreas.map(area => (
              <tr key={area.areaId}>
                <th scope="row">{area.name}</th>
                <td>
                  {area.terminals.length > 0
                    ? area.terminals.map(t => t.name).join(', ')
                    : <span className={styles.cellSecondary}>Chưa gắn máy POS</span>}
                </td>
              </tr>
            ))}
          </DataTable>
        )}
      </section>

      <section className={styles.sectionBlock} aria-labelledby="hr-ref-services-heading">
        <div className={styles.sectionHeader}>
          <h3 id="hr-ref-services-heading" className={styles.sectionTitle}>Vị trí bố trí dịch vụ</h3>
          <span className={styles.sectionMeta}>{plannedServices.length} dịch vụ trong chương trình</span>
        </div>

        {plannedServices.length === 0 ? (
          <Empty title="Không có dịch vụ trên tàu trong chương trình" />
        ) : (
          <DataTable
            label="Vị trí bố trí dịch vụ trên tàu"
            headers={['Dịch vụ', 'Vị trí phục vụ & POS', 'Định biên']}
          >
            {plannedServices.map(service => {
              const placementLabels = service.placements.map(pair => {
                const areaLabel = areaNameById.get(pair.areaId) ?? 'Khu vực'
                if (pair.terminalId === null) return `${areaLabel} · Không sử dụng máy POS`
                const termLabel = terminalNameById.get(pair.terminalId)
                return termLabel ? `${areaLabel} · ${termLabel}` : areaLabel
              })
              return (
                <tr key={service.serviceId}>
                  <th scope="row">{service.name}</th>
                  <td>
                    {placementLabels.length > 0
                      ? placementLabels.join('; ')
                      : <span className={styles.cellSecondary}>Chưa bố trí vị trí</span>}
                  </td>
                  <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {typeof service.requiredStaffCount === 'number'
                      ? `${service.requiredStaffCount} người`
                      : <span className={styles.cellSecondary}>Chưa xác định</span>}
                  </td>
                </tr>
              )
            })}
          </DataTable>
        )}
      </section>
    </div>
  )
}
