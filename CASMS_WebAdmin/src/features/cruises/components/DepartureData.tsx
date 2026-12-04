import { itineraryDayRole, itineraryDayRoleLabels } from '@/domain/itinerary-day'
import { DepartureCommand } from './DepartureCommand'

import {CruiseSale} from './CruiseSale'
import { departureManagementApi } from '../api/departure-management-api'
import { useCallback, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { journeyTime, validTimeZone, zonedInput, SHIP_TIME_ZONE } from '@/shared/lib/journey-time'
import { Button, ButtonLink, DataTable, Empty, Field, Loading, Notice, Panel, RecordFacts } from '@/shared/ui'
import { DateTime24Field } from '@/shared/components/DateTime24Field'
import { departureApi } from '../api/departure-api'
import { cruiseApi } from '../api/cruise-api'
import { type ChangeInput, type DepartureSchedule } from '../model/departure-contract'
import type { CruiseRecord } from '../model/cruise-record'
import { scheduleInstant } from '../model/cruise-validation'
import { decodeActivities, type ScopedActivity } from '../api/scoped-activity'
import { decodeCommercialExcursions, type ExcursionCommercial } from '../api/scoped-excursion'
import scheduleStyles from './DepartureSchedulePreview.module.css'
import { allowedDepartureSections, type DepartureSection } from '../model/preparation'

const shown = (value: string | number | null | undefined) => value ?? 'Chưa xác định'
const yesNo = (value: boolean | null) => value === true ? 'Có' : value === false ? 'Không' : 'Chưa xác định'
function time(value: string | null, zone: string | null) { return value && zone && validTimeZone(zone) ? journeyTime(value, zone) : value ? value + ' · Chưa xác định giờ địa phương' : 'Chưa xác định' }
const dayLabels: Record<string, string> = { EMBARKATION_DAY: 'Ngày đón khách', DISEMBARKATION_DAY: 'Ngày trả khách', PORT_DAY: 'Ngày ghé cảng', SEA_DAY: 'Ngày trên biển' }
const kindLabels: Record<string, string> = { ONBOARD_ACTIVITY: 'Hoạt động trên tàu', SHORE_EXCURSION: 'Tour tham quan trên bờ', SERVICE_WINDOW: 'Khung phục vụ', SERVING_WINDOW: 'Khung phục vụ' }
const taskLabels: Record<string, string> = { PENDING: 'Chờ xử lý', IN_PROGRESS: 'Đang xử lý', RESOLVED: 'Đã xử lý', BLOCKING: 'Chặn', WARNING: 'Cảnh báo' }
export function ReadState({ loading, error, retry }: { loading: boolean; error: Error | null; retry: () => void }) {
  if (loading) return <Loading label="Đang tải thông tin…" />
  if (error) return <Notice title={error instanceof ApiError && error.status === 403 ? 'Chưa có quyền xem' : 'Chưa tải được thông tin'} tone="error"><p>{error.message}</p><Button tone="secondary" onClick={retry}>Thử lại</Button></Notice>
  return null
}

function formatZoneLabel(zone: string | null) {
  if (!zone) return 'Chưa xác định múi giờ'
  if (zone === SHIP_TIME_ZONE) return 'Giờ Việt Nam (UTC+7)'
  return validTimeZone(zone) ? `Giờ địa phương (${zone})` : `Chưa xác định múi giờ (${zone})`
}

export function ScheduleContents({
  schedule,
  preview = false,
  cruiseId,
  entryTitles = {},
  allowActions = true,
  selectedDay,
  hideSummaryFacts = false,
  routeOnly = false,
}: {
  schedule: DepartureSchedule
  preview?: boolean
  cruiseId?: string
  entryTitles?: Record<string, string>
  allowActions?: boolean
  selectedDay?: number
  routeOnly?: boolean
  hideSummaryFacts?: boolean
}) {
  const access = useSessionAccess()
  const tripTimes = [
    [preview ? 'Bắt đầu dự kiến' : 'Khởi hành', time(schedule.departureDatetime, SHIP_TIME_ZONE)],
    [preview ? 'Kết thúc dự kiến' : 'Kết thúc', time(schedule.returnDatetime, SHIP_TIME_ZONE)],
  ] as const

  return (
    <div className={scheduleStyles.scheduleDays}>
      {schedule.days.some(day => day.shipTimeZoneId !== SHIP_TIME_ZONE) && (
        <Notice title="Cần đối chiếu cơ sở ngày của lịch" tone="warning">
          Múi giờ trong lịch trả về chưa khớp giờ tàu Việt Nam. Các thời điểm được giữ nguyên; cần xác nhận lịch từ hệ thống trước khi sử dụng.
        </Notice>
      )}
      {selectedDay === undefined && !hideSummaryFacts && <RecordFacts entries={tripTimes} />}
      {!schedule.days.length && <Empty title="Chưa có ngày trong lịch trình" />}
      {schedule.days
        .filter(day => selectedDay === undefined || day.dayNumber === selectedDay)
        .map(day => {
          const role = itineraryDayRoleLabels[itineraryDayRole(day.dayNumber, schedule.days.length)]
          const label = `Ngày ${day.dayNumber}`
          const customTitle = day.title?.trim()
          const title = customTitle && customTitle !== label ? customTitle : role
          const type = day.dayType ? dayLabels[day.dayType] ?? day.dayType : 'Chưa xác định loại ngày'
          const calendarDateText = day.calendarDate?.split('-').reverse().join('/') ?? 'Chưa có ngày'

          const body = (
            <div className={selectedDay === undefined ? scheduleStyles.dayBody : scheduleStyles.selectedDayBody}>
              {day.description?.trim() && day.description.trim() !== title && (
                <p className={scheduleStyles.dayDescription}>{day.description}</p>
              )}

              {day.stops.map((stop, index) => (
                <div className={scheduleStyles.portCallCard} key={stop.sourceStopId ?? `${day.dayNumber}:${stop.stopOrder ?? index}`}>
                  <div className={scheduleStyles.portCallHead}>
                    <div>
                      <h3>
                        Chặng {stop.stopOrder ?? index + 1} · {stop.portName ?? 'Chưa có tên cảng'}
                      </h3>
                      <p className={scheduleStyles.portContext}>
                        {formatZoneLabel(stop.portTimeZoneId)} ·{' '}
                        {stop.arrivalMethod === 'BERTH'
                          ? 'Cập cầu cảng'
                          : stop.arrivalMethod === 'ANCHOR_TENDER'
                            ? 'Neo đậu, trung chuyển vào bờ'
                            : 'Chưa xác định hình thức cập cảng'}
                        {stop.arrivalMethod === 'ANCHOR_TENDER' && stop.tenderTransferMinutes != null
                          ? ` · Trung chuyển ${stop.tenderTransferMinutes} phút`
                          : ''}
                      </p>
                    </div>
                    {allowActions && !preview && cruiseId && stop.cruiseStopId && access.canDo('EXCURSION_CREATE') && (
                      <ButtonLink
                        tone="secondary"
                        size="compact"
                        to={'/asm/catalog/excursions/new?' + new URLSearchParams({
                          cruiseId,
                          cruiseStopId: stop.cruiseStopId,
                          returnTo: '/cruise-management/cruises/' + cruiseId + '?section=schedule',
                        })}
                      >
                        Tạo tour cho lần ghé này
                      </ButtonLink>
                    )}
                  </div>

                  <dl className={scheduleStyles.stopTimes}>
                    {[
                      ['Dự kiến đến', time(stop.plannedArrival, stop.portTimeZoneId)],
                      ['Hạn trở lại tàu', time(stop.allAboardTime, stop.portTimeZoneId)],
                      ['Dự kiến rời', time(stop.plannedDeparture, stop.portTimeZoneId)],
                    ].map(([name, value]) => (
                      <div key={name}>
                        <dt>{name}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                  </dl>

                  {stop.visits?.length ? (
                    <section className={scheduleStyles.portVisits}>
                      <h4>Điểm tham quan dự kiến</h4>
                      <ol>
                        {stop.visits.map((visit, i) => (
                          <li key={visit.visitId ?? visit.clientKey ?? i}>
                            {visit.destinationName ?? 'Chưa có tên điểm đến đã lưu'}
                          </li>
                        ))}
                      </ol>
                    </section>
                  ) : null}
                </div>
              ))}

              {!routeOnly && day.entries.length > 0 && (
                <div className={scheduleStyles.dayEntriesBlock}>
                  <h3>{preview ? 'Chương trình từ lịch trình nguồn' : 'Hoạt động & điểm dừng trong ngày'}</h3>
                  <ul className={scheduleStyles.scheduleEntries}>
                    {day.entries.map((entry, index) => {
                      const zone = entry.timeZoneId
                        ?? (entry.kind === 'SHORE_EXCURSION'
                          ? day.stops.find(stop => stop.stopOrder === entry.stopOrder)?.portTimeZoneId ?? null
                          : SHIP_TIME_ZONE)
                      const resolvedTitle = entry.title
                        || entryTitles[entry.sourceEntryId ?? '']
                        || entryTitles[entry.targetId ?? entry.clientKey ?? '']
                        || `${entry.kind ? kindLabels[entry.kind] ?? entry.kind : 'Chương trình'} ${index + 1}`
                      const kindText = entry.kind ? kindLabels[entry.kind] ?? entry.kind : ''
                      return (
                        <li key={entry.sourceEntryId ?? entry.clientKey ?? `${day.dayNumber}:${index}`}>
                          <div className={scheduleStyles.entryTimeSlot}>
                            <strong>{time(entry.plannedStartTime, zone)}</strong>
                            <span>→ {time(entry.plannedEndTime, zone)}</span>
                            <span className={scheduleStyles.entryZoneTag}>
                              {entry.kind === 'SHORE_EXCURSION' ? formatZoneLabel(zone) : 'Giờ tàu (UTC+7)'}
                              {entry.stopOrder != null ? ` · Chặng ${entry.stopOrder}` : ''}
                            </span>
                          </div>
                          <div className={scheduleStyles.entryDetails}>
                            <div className={scheduleStyles.entryTitleRow}>
                              <strong>{resolvedTitle}</strong>
                              {kindText && <span className={scheduleStyles.entryKind}>{kindText}</span>}
                            </div>
                            {entry.locationText && <p>Địa điểm: {entry.locationText}</p>}
                            {entry.meetingPoint && <p>Điểm tập trung: {entry.meetingPoint}</p>}
                            {entry.notes && <p>{entry.notes}</p>}
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}

              {!routeOnly && !day.entries.length && (
                <p className={scheduleStyles.dayEmptyNote}>
                  {day.dayType === 'SEA_DAY' && !day.stops.length
                    ? 'Ngày trên biển · Chưa có chương trình trong lịch.'
                    : !day.stops.length
                      ? 'Chưa có lịch ghé cảng hoặc chương trình cho ngày này.'
                      : 'Chưa có hoạt động chi tiết trong lịch ngày này.'}
                </p>
              )}
            </div>
          )

          if (selectedDay !== undefined) {
            return (
              <div className={scheduleStyles.selectedDay} key={day.dayNumber}>
                <header>
                  <h3>{title}</h3>
                  <p>{type}</p>
                </header>
                {body}
              </div>
            )
          }

          return (
            <section className={scheduleStyles.scheduleDay} key={day.dayNumber} aria-label={label}>
              <header className={scheduleStyles.dayHeader}>
                <span className={scheduleStyles.dayNumber}>{label}</span>
                <div className={scheduleStyles.dayHeading}>
                  <h3>{title}</h3>
                  <p>{calendarDateText} · {type}</p>
                </div>
              </header>
              {body}
            </section>
          )
        })}
      {selectedDay !== undefined && (
        <details className={scheduleStyles.tripTimes}>
          <summary>Mốc giờ toàn chuyến</summary>
          <RecordFacts entries={tripTimes} />
        </details>
      )}
    </div>
  )
}

export function DepartureScheduleRead({
  cruise,
  readOnly = false,
  embedded = false,
  toolbarAction,
  presentation = 'full',
}: {
  presentation?: 'full' | 'crm'
  cruise: CruiseRecord
  readOnly?: boolean
  embedded?: boolean
  toolbarAction?: import('react').ReactNode
}) {
  const access = useSessionAccess()
  const query = useReadQuery(
    `departure-schedule:${cruise.cruiseId}:${cruise.revision ?? cruise.updatedAt}`,
    useCallback(signal => departureApi.schedule(cruise.cruiseId, signal), [cruise.cruiseId]),
  )
  const canReadPrograms = presentation !== 'crm' && access.roles.includes('CRUISE_MANAGER') && access.has('CRUISE_UPDATE_DRAFT')
  const programNames = useReadQuery(
    `schedule-program-names:${access.userId}:${cruise.cruiseId}:${cruise.revision}:${canReadPrograms}`,
    useCallback(async signal => {
      if (!canReadPrograms) return null
      const root = `/cruise-plans/${encodeURIComponent(cruise.cruiseId)}`
      const [activities, excursions] = await Promise.all([
        apiRequest<ScopedActivity[]>(root + '/activities', { signal }),
        apiRequest<ExcursionCommercial[]>(root + '/excursions', { signal }),
      ])
      return Object.fromEntries(
        [...decodeActivities(activities, cruise.cruiseId), ...decodeCommercialExcursions(excursions)].map(entry => [entry.id, entry.name]),
      )
    }, [canReadPrograms, cruise.cruiseId]),
  )
  const entryTitles = programNames.data ?? {}
  const mismatch = query.data && (
    query.data.sourceVersionId !== (cruise.sourceVersionId ?? null)
    || !query.data.departureDatetime
    || Date.parse(query.data.departureDatetime) !== Date.parse(cruise.departureDatetime)
    || !query.data.returnDatetime
    || Date.parse(query.data.returnDatetime) !== Date.parse(cruise.returnDatetime)
  )
  const totalStops = query.data ? query.data.days.reduce((sum, day) => sum + day.stops.length, 0) : 0

  return (
    <Panel title={embedded ? undefined : 'Lịch theo ngày thực tế'}>
      {query.data && !mismatch && (
        <div className={scheduleStyles.scheduleSummaryBar}>
          <p className={scheduleStyles.scheduleSummaryMeta}>
            <strong>{query.data.days.length} ngày</strong> · {totalStops} lần ghé cảng
          </p>
          <div className={scheduleStyles.scheduleSummaryActions}>
            {toolbarAction}
            <Button tone="secondary" size="compact" autoWidth onClick={query.retry}>
              Tải lại lịch
            </Button>
          </div>
        </div>
      )}
      <ReadState {...query} />
      {mismatch ? (
        <Notice title="Lịch chưa khớp nguồn" tone="error">
          Phiên bản nguồn hoặc mốc thời gian trong lịch chưa khớp hồ sơ chuyến khởi hành. Tải lại để đối chiếu.
        </Notice>
      ) : query.data && (
        <>
          {programNames.error && (
            <Notice title="Chưa tải được tên chương trình">
              Giờ và lần ghé vẫn hiển thị theo lịch thực tế.
              <Button tone="text" onClick={programNames.retry}>Thử tải lại tên</Button>
            </Notice>
          )}
          <ScheduleContents
            routeOnly={presentation === 'crm'}
            schedule={query.data}
            cruiseId={cruise.cruiseId}
            entryTitles={entryTitles}
            allowActions={!readOnly}
            hideSummaryFacts={embedded}
          />
        </>
      )}
      {(!query.data || mismatch) && (
        <div className={scheduleStyles.scheduleFooterBar}>
          {toolbarAction}
          <Button tone="secondary" size="compact" autoWidth onClick={query.retry}>
            Tải lại lịch
          </Button>
        </div>
      )}
    </Panel>
  )
}

export function DepartureInventory({ cruise }: { cruise: CruiseRecord }) {
  const access = useSessionAccess()
  const allowed = access.has('CRUISE_READ') || access.has('BOOKING_READ')
  const query = useReadQuery(`departure-inventory:${cruise.cruiseId}:${cruise.revision ?? cruise.updatedAt}:${allowed}`, useCallback(signal => allowed ? departureApi.inventory(cruise.cruiseId, signal) : Promise.resolve(null), [allowed, cruise.cruiseId]))
  if (!allowed) return null
  const data = query.data
  return <Panel title="Cabin và sức chứa"><ReadState {...query} />{data && <>
    <div className={scheduleStyles.inventoryFacts}><RecordFacts entries={[["Sức chứa vật lý của tàu", shown(data.physicalCapacity)], ['Hành khách đã đặt', shown(data.bookedPassengersCount)], ['Hành khách đang giữ chỗ', shown(data.heldPassengersCount)], ['Phần sức chứa còn lại', shown(data.remainingCapacity)], ['Tổng cabin', shown(data.totalCabins)], ['Cabin đang hoạt động', shown(data.operationalCabins)], ['Cabin bảo trì hoặc ngừng sử dụng', shown(data.blockedCabins)]]} /></div>
    <p>Thông tin sức chứa chưa loại đầy đủ cabin bị khóa hoặc bảo trì. Các con số này không xác nhận số cabin hoặc suất được phép bán.</p>
    {data.cabinTypeInventory == null ? <p>Chưa có dữ liệu theo hạng cabin.</p> : !data.cabinTypeInventory.length ? <Empty title="Chưa có dữ liệu hạng cabin" /> : <DataTable label="Tồn theo hạng cabin" headers={['Hạng cabin', 'Tổng cabin', 'Cabin hoạt động', 'Bảo trì / ngừng sử dụng', 'Tổng suất hệ thống', 'Suất đã phân', 'Suất còn theo hệ thống']}>
      {data.cabinTypeInventory.map((item, index) => <tr key={item.cabinType ?? index}><td>{item.cabinType?({INTERIOR:'Phòng trong',OCEAN_VIEW:'Phòng hướng biển',BALCONY:'Phòng ban công',SUITE:'Suite'} as Record<string,string>)[item.cabinType]??item.cabinType:'Chưa xác định'}</td><td>{shown(item.totalCabins)}</td><td>{shown(item.operationalCabins)}</td><td>{shown(item.blockedCabins)}</td><td>{shown(item.totalSlots)}</td><td>{shown(item.occupiedSlots)}</td><td>{shown(item.remainingSlots)}</td></tr>)}
    </DataTable>}
  </>}<Button tone="secondary" onClick={query.retry}>Tải lại tồn</Button></Panel>
}

export function DepartureSaleReadiness({cruise,onSection,onReview,onReady,onChanged}:{cruise:CruiseRecord;onSection?:(section:DepartureSection)=>void;onReview?:()=>void;onReady?:()=>void;onChanged?:()=>void}) {return <CruiseSale cruise={cruise} onSection={onSection} onReview={onReview} onReady={onReady} onChanged={onChanged}/>}

export function DepartureImpact({ cruise,onChanged,view='all' }: { cruise: CruiseRecord;onChanged?:()=>void;view?:'all'|'preview'|'tasks' }) {
  const access = useSessionAccess(), canShips = access.has('SHIP_READ')
  const canPorts=access.has('PORT_READ')
  const ports=useReadQuery('impact-ports:'+canPorts+':'+cruise.sourceTripId,useCallback(signal=>canPorts?cruiseApi.listPorts(signal,cruise.sourceTripId??undefined):Promise.resolve(null),[canPorts,cruise.sourceTripId]))
  const [departurePortId,setDeparturePortId]=useState(''),[returnPortId,setReturnPortId]=useState('')
  const ships = useReadQuery('impact-ships:' + canShips, useCallback(signal => canShips ? cruiseApi.listShips(signal) : Promise.resolve(null), [canShips]))
  const [shipId, setShipId] = useState('')
  const [status, setStatus] = useState(''), [departure, setDeparture] = useState(''), [returnTime, setReturnTime] = useState(''), [reason, setReason] = useState('')
  const [requested, setRequested] = useState<{ key: string; input: ChangeInput } | null>(null)
  const [inputError, setInputError] = useState('')
  const inputKey = JSON.stringify([departure, returnTime, shipId, departurePortId,returnPortId,reason, cruise.revision, cruise.cruiseId])
  const tasks = useReadQuery(`departure-tasks:${cruise.cruiseId}:${status}:${cruise.revision ?? cruise.updatedAt}`, useCallback(signal => departureApi.tasks(cruise.cruiseId, status, signal), [cruise.cruiseId, status]))
  const current = requested?.key === inputKey ? requested : null
  const preview = useReadQuery('departure-change:' + cruise.cruiseId + ':' + (current?.key ?? 'none'), useCallback(signal => current ? departureApi.impact(cruise.cruiseId, current.input, signal) : Promise.resolve(null), [current, cruise.cruiseId]))
  function requestPreview() {
    try {
      if (!departure && !returnTime && !shipId&&!departurePortId&&!returnPortId) throw new Error('Chọn ít nhất một thay đổi dự kiến về ngày giờ, tàu hoặc cảng.')
      if (shipId && (!canShips || !ships.data?.some(ship => ship.shipId === shipId))) throw new Error('Tải lại danh sách và chọn tàu trước khi xem tác động.')
      if([departurePortId,returnPortId].some(id=>id&&(!canPorts||!ports.data?.some(port=>port.portId===id))))throw new Error('Tải lại danh sách và chọn cảng trong phạm vi lịch trình trước khi xem tác động.')
      const input: ChangeInput = { ...(departure ? { newDepartureDatetime: scheduleInstant(departure).toISOString() } : {}), ...(returnTime ? { newReturnDatetime: scheduleInstant(returnTime).toISOString() } : {}), ...(shipId ? { newShipId: shipId } : {}),...(departurePortId?{newDeparturePortId:departurePortId}:{}),...(returnPortId?{newReturnPortId:returnPortId}:{}), ...(cruise.revision != null ? { expectedRevision: cruise.revision } : {}), ...(reason.trim() ? { reason: reason.trim() } : {}) }
      setInputError(''); setRequested({ key: inputKey, input })
    } catch (error) { setInputError(error instanceof Error ? error.message : 'Kiểm tra lại thời gian.') }
  }
  return <>
    {view!=='tasks'&&<Panel title="Xem trước tác động thay đổi">
      <div style={{display:'flex',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:'8px',marginBottom:'12px'}}>
        <p style={{margin:0,fontSize:'13px',color:'var(--ui-muted)'}}>Lịch hiện tại: <strong>{time(cruise.departureDatetime, SHIP_TIME_ZONE)} → {time(cruise.returnDatetime, SHIP_TIME_ZONE)}</strong> (giờ Việt Nam)</p>
        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => {
          if (cruise.departureDatetime) setDeparture(zonedInput(cruise.departureDatetime, SHIP_TIME_ZONE).slice(0, 16))
          if (cruise.returnDatetime) setReturnTime(zonedInput(cruise.returnDatetime, SHIP_TIME_ZONE).slice(0, 16))
          setInputError('')
        }}>Điền theo lịch hiện tại để chỉnh</Button>
      </div>
      <DateTime24Field id="impact-departure" label="Bắt đầu mới dự kiến · giờ Việt Nam" value={departure} onChange={setDeparture} />
      <DateTime24Field id="impact-return" label="Kết thúc mới dự kiến · giờ Việt Nam" minDate={departure ? departure.slice(0, 10) : undefined} value={returnTime} onChange={setReturnTime} />
      {canPorts&&<><ReadState {...ports}/>{[['impact-departure-port','Cảng khởi hành mới dự kiến',departurePortId,setDeparturePortId],['impact-return-port','Cảng kết thúc mới dự kiến',returnPortId,setReturnPortId]].map(([id,label,value,setter])=><Field key={String(id)} htmlFor={String(id)} label={String(label)}><select id={String(id)} value={String(value)} disabled={ports.loading||Boolean(ports.error)} onChange={event=>(setter as (value:string)=>void)(event.target.value)}><option value="">Không đề xuất đổi cảng</option>{ports.data?.map(port=><option key={port.portId} value={port.portId}>{port.portCode} · {port.portName}</option>)}</select></Field>)}</>}
      {canShips && <><ReadState {...ships} /><Field htmlFor="impact-ship" label="Tàu mới dự kiến"><select id="impact-ship" value={shipId} disabled={ships.loading || Boolean(ships.error)} onChange={e => setShipId(e.target.value)}><option value="">Không đề xuất đổi tàu</option>{ships.data?.map(ship => <option key={ship.shipId} value={ship.shipId}>{ship.shipName}</option>)}</select></Field></>}
      <Field htmlFor="impact-reason" label="Lý do dự kiến"><input id="impact-reason" value={reason} onChange={e => setReason(e.target.value)} /></Field>
      <Button tone="secondary" disabled={Boolean(current && preview.loading)} onClick={requestPreview}>Xem tác động</Button>
      {requested&&<Button tone="text" onClick={()=>{setRequested(null);setInputError('')}}>Bỏ kết quả xem trước</Button>}
      {inputError && <Notice title="Chưa xem trước được" tone="error">{inputError}</Notice>}
      {current && <><ReadState {...preview} />{preview.data && <><RecordFacts entries={[["Đặt chỗ bị ảnh hưởng", shown(preview.data.affectedBookingsCount)], ['Hành khách đã đặt',shown(preview.data.bookedPassengersCount)], ['Hoạt động bị ảnh hưởng', shown(preview.data.affectedActivitiesCount)], ['Tour bờ bị ảnh hưởng', shown(preview.data.affectedExcursionsCount)]]} />{[...(preview.data.blockers ?? []), ...(preview.data.warnings ?? [])].map((item, index) => <p key={index}>{item}</p>)}<p>{preview.data.generatedTasks?.length ?? 'Chưa xác định'} công việc được đề xuất; chưa lưu vào hệ thống.</p><DepartureCommand key={current.key} label="Tạo công việc từ đánh giá này" disabledReason="Cần nhập lý do và có đánh giá khớp phiên bản dữ liệu hiện tại trước khi tạo công việc." permissions={['CRUISE_UPDATE_DRAFT','CRUISE_STATUS_CHANGE','OPERATIONAL_ISSUE_CREATE']} disabled={preview.loading||Boolean(preview.error)||cruise.revision==null||preview.data.currentRevision==null||preview.data.currentRevision!==cruise.revision||!reason.trim()} run={()=>departureManagementApi.generateTasks(cruise.cruiseId,current.input)} onChanged={()=>{tasks.retry();onChanged?.()}} explanation="Lưu các công việc đề xuất; không tự đổi ngày hoặc tàu."/></>}</>}
    </Panel>}
    {view!=='preview'&&<Panel title="Công việc xử lý tác động"><p>Hoàn tất công việc không xác nhận khách đã được thông báo. Chưa có xác nhận gửi/nhận thông báo từ hệ thống.</p>
      <Field htmlFor="impact-task-status" label="Lọc trạng thái"><select id="impact-task-status" value={status} onChange={e => setStatus(e.target.value)}><option value="">Tất cả</option><option value="PENDING">Chờ xử lý</option><option value="RESOLVED">Đã xử lý</option></select></Field>
      <ReadState {...tasks} />{tasks.data && (!tasks.data.length ? <Empty title="Chưa có công việc trong bộ lọc này" /> : <ul>{tasks.data.map(task => <li key={task.taskId}><strong>{task.title ?? 'Chưa có tiêu đề'}</strong><p>{task.description}</p><p>{task.status ? taskLabels[task.status] ?? 'Trạng thái chưa được hỗ trợ' : 'Chưa xác định trạng thái'} · Phụ trách: {shown(task.assignedToUsername)}</p>{task.evidence && <p>{task.evidence}</p>}{task.resolutionNotes && <p>Kết quả xử lý: {task.resolutionNotes}</p>}<p>{time(task.updatedAt, 'Asia/Ho_Chi_Minh')}</p>{task.taskId&&task.status==='PENDING'&&task.revision!=null&&<DepartureCommand key={task.taskId+':'+task.updatedAt} label="Ghi nhận đã xử lý" permissions={['CRUISE_UPDATE_DRAFT','CRUISE_STATUS_CHANGE','OPERATIONAL_ISSUE_RESOLVE']} reasonRequired run={notes=>departureManagementApi.resolveTask(cruise.cruiseId,task.taskId!,notes,task.revision??undefined)} onChanged={()=>{tasks.retry();onChanged?.()}} explanation="Chỉ ghi nhận sau khi đã hoàn tất phần việc thực tế. Thao tác này không tự sửa chương trình hoặc phân công."/>}</li>)}</ul>)}
    </Panel>}
  </>
}

export function DepartureAudit({cruise}:{cruise:CruiseRecord}) {
  const access=useSessionAccess(),allowed=access.has('CRUISE_READ')||access.has('OPERATIONAL_ISSUE_READ')
  const key=JSON.stringify([cruise.cruiseId,cruise.revision,access.userId,access.status,access.permissions])
  const audit=useReadQuery('departure-audit:'+key,useCallback(signal=>allowed?departureApi.auditEvents(cruise.cruiseId,signal):Promise.resolve(null),[allowed,cruise.cruiseId]))
  const notifications=useReadQuery('departure-notifications:'+key,useCallback(signal=>allowed?departureApi.notificationAggregate(cruise.cruiseId,signal):Promise.resolve(null),[allowed,cruise.cruiseId]))
  if(!allowed)return null
  return <Panel title="Lịch sử và thông báo tác động" >
    <ReadState {...audit}/>{audit.data&&(!audit.data.length?<Empty title="Chưa có sự kiện được trả về"/>:<ul>{audit.data.map(event=><li key={event.eventId}><strong>{event.eventType??'Chưa xác định loại sự kiện'}</strong><p>{time(event.timestamp,SHIP_TIME_ZONE)} · Người thực hiện: {event.actorUsername??'Chưa xác định'} · Vai trò cần đối chiếu</p>{event.reason&&<p>{event.reason}</p>}</li>)}</ul>)}
    <Button tone="secondary" onClick={audit.retry}>Tải lại lịch sử</Button>
    <ReadState {...notifications}/>{notifications.data&&<><RecordFacts entries={[["Thông báo hệ thống ghi đã gửi",shown(notifications.data.notificationsSentCount)],['Đã đưa vào hộp thư trong ứng dụng',shown(notifications.data.inAppDeliveredCount)],['Đang chờ',shown(notifications.data.notificationsPendingCount)],['Lỗi',shown(notifications.data.notificationsFailedCount)],['Hệ thống ghi đã xác nhận',shown(notifications.data.notificationsAcknowledgedCount)]]}/><p>Số đã gửi là ghi nhận thông báo trong hệ thống, chưa xác nhận email được chuyển hoặc khách đã nhận. Trạng thái xác nhận đang cần đối chiếu.</p></>}
    <Button tone="secondary" onClick={notifications.retry}>Tải lại thông báo</Button>
  </Panel>
}

export function DepartureHandoff({ cruise, onGuests }: { cruise: CruiseRecord; onGuests?: () => void }) {
  const access = useSessionAccess()
  const query = useReadQuery(`departure-handoff:${cruise.cruiseId}:${cruise.revision ?? cruise.updatedAt}`, useCallback(signal => departureApi.handoff(cruise.cruiseId, signal), [cruise.cruiseId]))
  const data = query.data
  return <Panel title="Thông tin bàn giao vận hành" ><ReadState {...query} />{data && <>
    <RecordFacts entries={[["Mã chuyến khởi hành", shown(data.cruiseCode)], ['Nguồn', `${shown(data.sourceTripCode)} · Phiên bản ${shown(data.sourceVersionNumber)}`], ['Tàu', shown(data.shipName)], ['Tổng đặt chỗ', shown(data.totalBookingsCount)], ['Đặt chỗ đã xác nhận', shown(data.confirmedBookingsCount)], ['Đặt chỗ nháp', shown(data.draftBookingsCount)], ['Đặt chỗ đã hủy', shown(data.cancelledBookingsCount)], ['Tổng hành khách', shown(data.totalPassengersCount)], ['Hành khách đã check-in', shown(data.checkedInPassengersCount)], ['Hành khách đã lên tàu', shown(data.boardedPassengersCount)], ['Đã phân công nhân viên trên tàu', yesNo(data.onboardStaffAssigned)], ['Danh sách khách đã khóa', yesNo(data.manifestLocked)]]} />
    <p>Kiểm tra điều kiện rời cảng: {yesNo(data.departureClearanceReady)}.</p>
    {onGuests && access.canDo('CRUISE_MANIFEST_READ') && allowedDepartureSections(access).some(([key]) => key === 'sales') && <Button tone="secondary" onClick={onGuests}>Xem danh sách hành khách của chuyến khởi hành</Button>}
  </>}</Panel>
}

