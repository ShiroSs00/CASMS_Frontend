import {ShipAreaCount} from './ShipAreaCount'
import {useCallback} from 'react'
import {useSessionAccess} from '@/shared/auth'
import {Button,Loading,Notice,Panel} from '@/shared/ui'
import {shipProfileFacts} from '@/shared/lib/ship-profile'
import {shipDeckCabinApi} from '../api/ship-deck-cabin-api'
import {useFleetQuery} from '../hooks/useFleetQuery'
import {formatDate,type Ship} from '../model/types'
import styles from './ShipOverview.module.css'
import { domainStatus } from '@/shared/i18n/business-copy'

export function ShipOverview({ship}:{ship:Ship}) {
  const access=useSessionAccess()
  const loadCapacity=useCallback((signal:AbortSignal)=>shipDeckCabinApi.getShipCapacity(ship.id,signal),[ship.id])
  const loadCruise=useCallback((signal:AbortSignal)=>shipDeckCabinApi.getCurrentCruise(ship.id,signal),[ship.id])
  const canCapacity=access.canDo('SHIP_CAPACITY_SUMMARY')
  const capacity=useFleetQuery(`overview-capacity:${ship.id}`,loadCapacity,canCapacity)
  const cruise=useFleetQuery(`overview-cruise:${ship.id}`,loadCruise,access.canDo('SHIP_CURRENT_CRUISE'))
  const metrics = capacity.loading || capacity.error ? null : capacity.data
  const profileFacts=shipProfileFacts(ship,undefined,!ship.shipTypeId)
  const facts=[['Số boong thiết kế',ship.totalDecks],['Chiều dài',ship.lengthMeters!=null?`${ship.lengthMeters.toLocaleString('vi-VN')} m`:'Chưa cập nhật'],['Chiều rộng',ship.beamMeters!=null?`${ship.beamMeters.toLocaleString('vi-VN')} m`:'Chưa cập nhật'],['Ngày đưa vào hoạt động',formatDate(ship.commissionDate)],...profileFacts,['Cập nhật hồ sơ',formatDate(ship.updatedAt)]]
  return <div className={styles.overview}>
    <dl className={styles.summary} aria-label="Sức chứa và phòng trên tàu">
      <div><dt>Sức chứa hành khách</dt><dd>{ship.capacity.toLocaleString('vi-VN')} <span>khách</span></dd></div>
      {canCapacity ? <>
        <div><dt>Boong đã cấu hình</dt><dd>{metrics?.actualDeckCount??'—'}</dd></div>
        <div><dt>Tổng số phòng</dt><dd>{metrics?.actualCabinCount??'—'}</dd></div>
        <div><dt>Phòng sẵn sàng</dt><dd>{metrics?.availableCabinCount??'—'}</dd></div>
        <ShipAreaCount count={metrics?.actualServiceAreaCount}/>
      </> : <div><dt>Số boong thiết kế</dt><dd>{ship.totalDecks ?? '—'}</dd></div>}
    </dl>
    {capacity.loading&&<span className={styles.loading} role="status">Đang tải số liệu…</span>}
    {capacity.error&&<Notice title="Không tải được số liệu tàu" tone="error">{capacity.error} <Button tone="text" onClick={capacity.retry}>Tải lại số liệu</Button></Notice>}
    <div className={styles.panels}>
      <Panel title="Thông số tàu"><dl className={styles.facts}>{facts.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></Panel>
      {access.canDo('SHIP_CURRENT_CRUISE')&&<Panel title="Chuyến đang khai thác">
        {cruise.loading&&!cruise.data&&<Loading label="Đang tải chuyến khởi hành…"/>}
        {cruise.error&&<div className={styles.cruiseError} role="alert"><strong>Không tải được chuyến khởi hành</strong><p>{cruise.error}</p><Button tone="text" onClick={cruise.retry}>Tải lại chuyến</Button></div>}
        {cruise.data&&<div className={styles.cruise}><h3>{cruise.data.name}</h3><p className={styles.cruiseCode}>{cruise.data.code} · {domainStatus('cruise',cruise.data.status)}</p><dl className={styles.facts}><div><dt>Khởi hành</dt><dd>{formatDate(cruise.data.departure)}</dd></div><div><dt>Kết thúc</dt><dd>{formatDate(cruise.data.returnAt)}</dd></div></dl></div>}
        {!cruise.loading&&!cruise.error&&!cruise.data&&<div className={styles.noCruise}><strong>Hiện tàu chưa có chuyến đang khai thác</strong></div>}
      </Panel>}
    </div>
  </div>
}
