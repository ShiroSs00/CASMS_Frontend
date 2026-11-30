import {useId,useState,type ReactNode} from 'react'
import {itineraryDayRole,itineraryDayRoleLabels,templateDepartureSummary,type TemplateDepartureWindow} from './roles'
import styles from './Preview.module.css'

type PreviewDay = { dayNumber: number; title?: string | null; calendarDate?: string | null }

export function ItineraryDayBrowser({ days, children }: { days: readonly PreviewDay[]; children: (dayNumber: number) => ReactNode }) {
  const [selected, setSelected] = useState<number>()
  const id = useId()
  const ordered = days.toSorted((a, b) => a.dayNumber - b.dayNumber)
  const current = ordered.find(day => day.dayNumber === selected) ?? ordered[0]
  if (!current) return <p>Chưa có ngày trong lịch trình.</p>

  return (
    <div className={styles.layout}>
      <nav className={styles.days} aria-label="Ngày trong lịch trình">
        {ordered.map(day => (
          <button key={day.dayNumber} type="button" aria-current={current.dayNumber === day.dayNumber ? 'true' : undefined} aria-controls={id} onClick={() => setSelected(day.dayNumber)}>
            <strong>Ngày {day.dayNumber}</strong>
            {day.calendarDate && <span>{day.calendarDate.split('-').reverse().join('/')}</span>}
          </button>
        ))}
      </nav>
      <section id={id} className={styles.content} aria-label={`Lịch trình ngày ${current.dayNumber}`}>
        {children(current.dayNumber)}
      </section>
    </div>
  )
}
type Stop={disembarkationDayNumber?:number|null;disembarkationStartTime?:string|null;disembarkationMinutes?:number|null;destinationId?:string|null;destinationName?:string|null;visits?:readonly {clientKey:string;destinationId:string;destinationName?:string|null;sequence:number}[];clientKey:string;portName?:string;stopOrder:number;arrivalDayNumber:number;departureDayNumber:number;plannedArrivalTime:string|null;plannedDepartureTime:string|null;timeZoneId?:string;allAboardDayNumber?:number|null;allAboardTime?:string|null;isEmbarkation?:boolean;isDisembarkation?:boolean;arrivalMethod?:string;callType?:string}
type Entry={destinationName?:string|null;destinationId?:string|null;stopClientKey?:string|null;clientKey:string;title:string;kind:string;startDayNumber:number;endDayNumber:number;plannedStartTime:string;plannedEndTime:string;timeZoneId:string;locationText:string|null;meetingPoint:string|null;notes?:string|null;displayLocation?:string|null;categoryName?:string|null;referenceShipName?:string|null}
type Day=PreviewDay&{dayType:string|null;description?:string|null;departurePortName?:string|null;plannedDepartureTime?:string|null}
const clock=(value:string|null|undefined)=>value?(value.endsWith(':00')?value.slice(0,5):value):'Chưa có giờ'
const stamp=(day:number,time:string|null|undefined,currentDay:number)=>day===currentDay?clock(time):`Ngày ${day} · ${clock(time)}`
const kinds:Record<string,string>={ONBOARD_ACTIVITY:'Hoạt động trên tàu',SHORE_EXCURSION:'Tour tham quan trên bờ',SERVING_WINDOW:'Khung phục vụ'}
export function TemplateSchedule({days,stops,entries,departureWindow}:{days:readonly Day[];stops:readonly Stop[];entries:readonly Entry[];departureWindow?:TemplateDepartureWindow}){
 return <ItineraryDayBrowser days={days}>{number=>{
  const day=days.find(item=>item.dayNumber===number)!
  const calls=stops.filter(stop=>stop.arrivalDayNumber<=number&&stop.departureDayNumber>=number).toSorted((a,b)=>a.stopOrder-b.stopOrder)
  const program=entries.filter(entry=>entry.startDayNumber<=number&&entry.endDayNumber>=number)
  const zones=[...new Set(program.map(entry=>entry.timeZoneId))]
  return <>
   <header className={styles.dayHeading}>
    <h3>{day.title && day.title.trim() !== `Ngày ${number}` ? day.title : itineraryDayRoleLabels[itineraryDayRole(number, days.length)]}</h3>
    <p>{day.dayType === 'SEA_DAY' ? 'Trên biển' : day.dayType === 'PORT_DAY' ? 'Ghé cảng' : 'Chưa chọn loại ngày'}</p>
   </header>
   {day.description&&<p>{day.description}</p>}
   {number===1&&(day.departurePortName||day.plannedDepartureTime||(departureWindow?.earliestDeparture&&departureWindow?.latestDeparture))&&<p><strong>Khởi hành{day.departurePortName?`: ${day.departurePortName}`:''}</strong> · {templateDepartureSummary(day,departureWindow)}</p>}
   {(number===days.length||(days.length===1&&number===1))&&stops.find(s=>s.isDisembarkation)&&<p><strong>Cảng kết thúc: {stops.find(s=>s.isDisembarkation)?.portName||'Chưa có tên cảng'}</strong> · {clock(stops.find(s=>s.isDisembarkation)?.plannedDepartureTime||stops.find(s=>s.isDisembarkation)?.plannedArrivalTime)}</p>}
   <h4>Tuyến trong ngày</h4>
   {!calls.length&&<p>{day.dayType==='SEA_DAY'?'Không ghé cảng trong ngày này.':'Chưa có lần ghé cảng.'}</p>}
   {calls.map(stop=><article className={styles.item} key={stop.clientKey}><h4>{stop.stopOrder}. {stop.portName||'Chưa có tên cảng'}</h4><p>Đến: {stamp(stop.arrivalDayNumber,stop.plannedArrivalTime,number)}</p><p>{stop.isDisembarkation?'Giờ kết thúc chuyến dự kiến':'Rời cảng'}: {stamp(stop.departureDayNumber,stop.plannedDepartureTime,number)}</p><p>Giờ cảng · {stop.timeZoneId === 'Asia/Ho_Chi_Minh' ? 'Giờ Việt Nam (UTC+7)' : (stop.timeZoneId || 'Chưa xác định múi giờ')}</p>{stop.arrivalMethod&&<p>{stop.arrivalMethod==='BERTH'?'Cập bến':stop.arrivalMethod==='TENDER'?'Trung chuyển bằng tàu nhỏ':'Chưa xác định cách ghé cảng'}</p>}{stop.callType&&stop.callType!=='NORMAL'&&<p>{stop.callType==='OVERNIGHT'?'Ghé qua đêm':stop.callType==='LATE_NIGHT'?'Ghé cảng ban đêm':'Chưa xác định loại lần ghé'}</p>}{(stop.isEmbarkation||stop.isDisembarkation)&&<p>{[stop.isEmbarkation?'Cảng khởi hành':null,stop.isDisembarkation?'Cảng kết thúc':null].filter(Boolean).join(' · ')}</p>}{stop.isDisembarkation&&<><p>Bắt đầu trả khách: {stop.disembarkationDayNumber&&stop.disembarkationStartTime?stamp(stop.disembarkationDayNumber,stop.disembarkationStartTime,number):'Chưa cấu hình'}</p><p>Thời lượng trả khách: {stop.disembarkationMinutes!=null?`${stop.disembarkationMinutes} phút`:'Chưa cấu hình'}</p></>}{stop.allAboardTime&&<p>Hạn trở lại tàu: {stamp(stop.allAboardDayNumber??stop.departureDayNumber,stop.allAboardTime,number)}</p>}{stop.destinationId&&<p>Điểm đến lịch sử: {stop.destinationName??'Đã liên kết điểm đến · chưa có tên'}</p>}{Boolean(stop.visits?.length)&&<section aria-label="Điểm tham quan trong lần ghé"><h5>Điểm tham quan trong lần ghé</h5><ol>{stop.visits?.toSorted((a,b)=>a.sequence-b.sequence).map(visit=><li key={visit.clientKey}>{visit.destinationName??'Điểm đến đã liên kết · chưa có tên'}</li>)}</ol></section>}</article>)}
   {program.length>0&&<h4>Chương trình trong ngày</h4>}

   {zones.map(zone=><section key={zone} className={styles.program}><h5>{zone==='Asia/Ho_Chi_Minh'?'Giờ Việt Nam':`Giờ địa phương · ${zone||'Chưa xác định múi giờ'}`}</h5>{program.filter(entry=>entry.timeZoneId===zone).toSorted((a,b)=>a.startDayNumber-b.startDayNumber||a.plannedStartTime.localeCompare(b.plannedStartTime)).map(entry=><article className={styles.item} key={entry.clientKey}><span>{kinds[entry.kind]||'Chương trình'}</span><h4>{entry.title}</h4><p>{stamp(entry.startDayNumber,entry.plannedStartTime,number)} → {stamp(entry.endDayNumber,entry.plannedEndTime,number)}</p>{(entry.locationText||entry.displayLocation)&&<p>Địa điểm: {entry.locationText||entry.displayLocation}</p>}{entry.categoryName&&<p>{entry.categoryName}</p>}{entry.referenceShipName&&<p>Tàu tham chiếu: {entry.referenceShipName}</p>}{entry.destinationId&&<p>Điểm tham quan: {entry.destinationName??stops.find(stop=>stop.clientKey===entry.stopClientKey)?.visits?.find(visit=>visit.destinationId===entry.destinationId)?.destinationName??'Đã liên kết điểm đến · chưa có tên'}</p>}{entry.meetingPoint&&<p>Điểm tập trung: {entry.meetingPoint}</p>}{entry.notes&&<p>{entry.notes}</p>}</article>)}</section>)}
  </>
 }}</ItineraryDayBrowser>
}


