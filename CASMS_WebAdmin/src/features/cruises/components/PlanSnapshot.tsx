import { formatOperatingBudget } from '../api/preparation-api'
import { regulationStatusLabels, regulationTypeLabels, formatRegulationValue, type SharedRegulationType, type SharedRegulationStatus } from '@/shared/i18n/regulation-labels'
import {DataTable,RecordFacts,SafeMarkdown} from '@/shared/ui'
import type {ReactNode} from 'react'
import styles from './PlanSnapshot.module.css'
import { saleScopeLabels, submittedSaleScope } from '../model/crm-commercial-scope'
import { formatDecimal, formatMoney } from '../model/crm-v3-economics'
import {cabinTypeLabel,domainStatus} from '@/shared/i18n/business-copy'
import {journeyTime,SHIP_TIME_ZONE} from '@/shared/lib/journey-time'
const object=(v:unknown):Record<string,unknown>=>v!=null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{}
const rows=(v:unknown):Record<string,unknown>[]=>Array.isArray(v)?v.map(object):[]
const decimal=(v:unknown)=>typeof v==='number'||typeof v==='string'?v:null
const value=(v:unknown)=>typeof v==='string'||typeof v==='number'?String(v):'Chưa thiết lập'
const numeric=(v:unknown)=>typeof v==='number'?Number.isFinite(v)?v:null:typeof v==='string'&&v.trim()&&Number.isFinite(Number(v))?Number(v):null
function money(amount:unknown,currency:unknown){
 const number=numeric(amount)
 if(number==null)return 'Chưa thiết lập'
 if(typeof currency!=='string'||!/^([A-Z]{3})$/.test(currency))return `${number} · Chưa xác định tiền tệ`
 try{return new Intl.NumberFormat('vi-VN',{style:'currency',currency,maximumFractionDigits:4}).format(number)}catch{return `${number} ${currency}`}
}
function clock(instant:unknown,zone:unknown=SHIP_TIME_ZONE){
 if(typeof instant!=='string'||!Number.isFinite(Date.parse(instant)))return 'Chưa thiết lập'
 try{return `${journeyTime(instant,typeof zone==='string'?zone:'UTC')} · ${typeof zone==='string'?zone===SHIP_TIME_ZONE?'Giờ tàu (Việt Nam)':'Giờ cảng':'UTC — chưa xác định múi giờ cảng'}`}
 catch{return `${journeyTime(instant,'UTC')} · UTC — chưa xác định múi giờ cảng`}
}
const percentage=(v:unknown)=>{const number=numeric(v);return number==null?'Chưa thiết lập':new Intl.NumberFormat('vi-VN',{style:'percent',maximumFractionDigits:4}).format(number)}
export function PlanSnapshot({snapshot,includePricing=true,audience='ops',section='all',showProgramPrices=true}:{snapshot:unknown;includePricing?:boolean;showProgramPrices?:boolean;audience?:'crm'|'ops';section?:'all'|'summary'|'schedule'|'program'|'regulations'|'cabin-rates'}){
 const s=object(snapshot),c=object(s.cruise),ports=rows(s.ports)
 const saleScope = submittedSaleScope(snapshot) ?? (rows(s.packageEvidence).length > 0 ? 'WHOLE_CRUISE' : null)
 const portFor=(id:unknown)=>ports.find(port=>port.port_id===id)
 const proposals=audience==='ops'?new Map(rows(s.roomPriceProposals).map(row=>[row.cabin_type,row])):null
 return <div className={styles.snapshot} data-audience={audience}>
  {(section==='all'||section==='summary')&&<section className={styles.overview} aria-label="Thông tin chuyến khởi hành đã gửi">
  <RecordFacts entries={[
   ['Ngân sách vận hành',typeof c.operating_budget_vnd==='string'&&/^[1-9][0-9]{0,17}$/.test(c.operating_budget_vnd)?formatOperatingBudget(c.operating_budget_vnd):'Chưa có ngân sách chính xác trong bản đã gửi'],
   ...(saleScope ? [['Phương án đã trình', saleScopeLabels[saleScope]] as const] : []),
   ['Mã chuyến khởi hành',value(c.cruise_code)],['Tên chuyến khởi hành',value(c.cruise_name)],
   ['Khởi hành',clock(c.departure_datetime)],['Kết thúc',clock(c.return_datetime)],
   ['Phạm vi',domainStatus('source.scope',String(c.planned_scope))],['Cấu trúc lịch',domainStatus('cruise.itinerary',String(c.itinerary_mode))],
  ]}/>
  </section>}
  {Array.isArray(s.roomRatesV3)&&<SnapshotGroup visible={section==='all'||section==='cabin-rates'} title="Giá phòng trong hồ sơ đã gửi" count={rows(s.roomRatesV3).length} unit="loại phòng">
    <DataTable label="Giá phòng trong bản gửi duyệt" headers={['Loại phòng','Số đêm','Tham chiếu / đêm','Phiên bản đề xuất',...(proposals?['Giá đề xuất / chuyến']:[]),'Giá phòng / chuyến','Căn cứ giá','Lý do','Tình trạng']} numericColumns={proposals?[1,2,3,4,5]:[1,2,3,4]}>
      {rows(s.roomRatesV3).map((row,index)=><tr key={String(row.cabin_type??index)}>
        <th scope="row">{typeof row.cabin_type==='string'?cabinTypeLabel(row.cabin_type):'Chưa xác định'}</th>
        <td>{formatDecimal(decimal(row.nights))}</td><td>{formatMoney(decimal(row.nightly_reference_vnd))}</td>
        <td>{row.proposal_revision==null?'—':formatDecimal(decimal(row.proposal_revision))}</td>
        {proposals&&<td>{proposals.has(row.cabin_type)?formatMoney(decimal(proposals.get(row.cabin_type)?.proposed_vnd)):'—'}</td>}
        <td>{formatMoney(decimal(row.room_amount_vnd))}</td>
        <td>{row.rate_source==='REFERENCE'?'Giá tham chiếu':row.rate_source==='PROPOSAL'?'Giá đề xuất':'Chưa xác định'}</td>
        <td className={styles.snapshotText}>{typeof row.reason==='string'&&row.reason?row.reason:'—'}</td>
        <td>{row.stale===true?'Cần rà soát':row.stale===false?'Theo căn cứ lúc nộp':'Chưa xác định'}</td>
      </tr>)}
    </DataTable>
  </SnapshotGroup>}
  {section==='cabin-rates'&&!Array.isArray(s.roomRatesV3)&&<p>Bản đã gửi chưa có dữ liệu giá phòng V3.</p>}
  {(section==='all'||section==='regulations')&&(s.privateRegulation!=null||Array.isArray(s.regulationDocumentVersions))&&<section className={styles.overview} aria-label="Văn bản quy định trong hồ sơ đã gửi">
    <h3>Văn bản quy định trong hồ sơ đã gửi</h3>
    {s.privateRegulation!=null&&<RecordFacts entries={[
      ['Phiên bản quy định riêng',value(object(s.privateRegulation).private_regulation_revision)],
      ['Nội dung riêng',<SafeMarkdown content={typeof object(s.privateRegulation).private_regulation_content==='string'?String(object(s.privateRegulation).private_regulation_content):null} emptyLabel="Chưa có nội dung"/>],
    ]}/>}
    {Array.isArray(s.regulationDocumentVersions)&&<p>Đã ghi nhận {s.regulationDocumentVersions.length} phiên bản văn bản chung. Bản đã gửi lưu tham chiếu theo đúng mã phiên bản.</p>}
  </section>}
  {Array.isArray(s.regulations)&&<SnapshotGroup visible={section==='all'||section==='regulations'} title="Quy tắc vận hành có cấu trúc trong hồ sơ" count={rows(s.regulations).length} unit="quy tắc">
    <DataTable label="Quy tắc vận hành có cấu trúc đã gửi" headers={['Quy tắc','Loại','Giá trị','Phạm vi','Trạng thái']}>
      {rows(s.regulations).map((rule,index)=><tr key={String(rule.regulation_id??index)}><th scope="row">{value(rule.name)}</th><td>{regulationTypeLabels[rule.regulation_type as SharedRegulationType]??'Chưa xác định loại'}</td><td>{formatRegulationValue(typeof rule.value==='string'?rule.value:null,typeof rule.unit==='string'?rule.unit:null)}</td><td>{rule.owning_cruise_id?'Riêng chuyến này':rule.scope==='GLOBAL'?'Toàn hệ thống':rule.scope==='SHIP'?'Theo tàu':'Được gán cho chuyến'}</td><td>{regulationStatusLabels[rule.status as SharedRegulationStatus]??'Chưa xác định trạng thái'}</td></tr>)}
    </DataTable>
  </SnapshotGroup>}
  <SnapshotGroup visible={section==='all'||section==='schedule'} title="Lần ghé cảng" count={rows(s.stops).length} unit="lần ghé">
  {rows(s.stops).length?<DataTable label="Lần ghé cảng trong bản đã gửi" headers={['Thứ tự','Cảng','Dự kiến đến','Dự kiến rời','Hạn trở lại tàu']}>
    {[...rows(s.stops)].sort((a,b)=>(numeric(a.stop_order)??999)-(numeric(b.stop_order)??999)).map((stop,index)=>{const port=portFor(stop.port_id);return <tr key={String(stop.cruise_stop_id??index)}>
      <td>{value(stop.stop_order)}</td><th scope="row">{value(port?.port_name)}</th>
      <td>{clock(stop.planned_arrival,port?.time_zone_id??null)}</td><td>{clock(stop.planned_departure,port?.time_zone_id??null)}</td><td>{clock(stop.all_aboard_time,port?.time_zone_id??null)}</td>
    </tr>})}
  </DataTable>:<p>Không có lần ghé cảng trong bản đã gửi.</p>}
  </SnapshotGroup>
  <SnapshotGroup visible={section==='all'||section==='program'} title="Hoạt động trên tàu" count={rows(s.activities).length} unit="hoạt động">
  {rows(s.activities).length?<DataTable label="Hoạt động trong bản đã gửi" headers={['Hoạt động','Bắt đầu','Kết thúc','Sức chứa',...(showProgramPrices?['Giá']:[])]}>
    {rows(s.activities).map((a,index)=><tr key={String(a.onboard_activity_id??index)}><th scope="row">{value(a.activity_name)}</th><td>{clock(a.start_time)}</td><td>{clock(a.end_time)}</td><td>{value(a.capacity)}</td>{showProgramPrices&&<td>{money(a.price,a.currency_code)}</td>}</tr>)}
  </DataTable>:<p>Không có hoạt động trên tàu trong bản đã gửi.</p>}
  </SnapshotGroup>
  <SnapshotGroup visible={section==='all'||section==='program'} title="Tour trên bờ" count={rows(s.excursions).length} unit="tour">
  {rows(s.excursions).length?<DataTable label="Tour trên bờ trong bản đã gửi" headers={['Tour trên bờ','Cảng','Bắt đầu','Dự kiến trở lại tàu','Sức chứa',...(showProgramPrices?['Giá']:[])]}>
    {rows(s.excursions).map((e,index)=>{const stop=rows(s.stops).find(row=>row.cruise_stop_id===e.cruise_stop_id),port=portFor(stop?.port_id);return <tr key={String(e.shore_excursion_id??index)}>
      <th scope="row">{value(e.excursion_name)}</th><td>{value(port?.port_name)}</td><td>{clock(e.start_time,port?.time_zone_id??null)}</td><td>{clock(e.planned_return_time,port?.time_zone_id??null)}</td><td>{value(e.maximum_capacity)}</td>{showProgramPrices&&<td>{money(e.price,e.currency_code)}</td>}
    </tr>})}
  </DataTable>:<p>Không có tour trên bờ trong bản đã gửi.</p>}
  </SnapshotGroup>
  <SnapshotGroup visible={section==='all'||section==='program'} title="Lịch phục vụ" count={rows(s.servingWindows).length} unit="khung giờ">
  {rows(s.servingWindows).length?<DataTable label="Lịch phục vụ trong bản đã gửi" headers={['Dịch vụ','Bắt đầu','Kết thúc','Địa điểm','Sức chứa']}>
    {rows(s.servingWindows).map((w,index)=><tr key={String(w.service_schedule_id??index)}><th scope="row">{value(rows(s.services).find(service=>service.service_id===w.service_id)?.service_name)}</th><td>{clock(w.starts_at)}</td><td>{clock(w.ends_at)}</td><td>{value(w.location)}</td><td>{value(w.capacity)}</td></tr>)}
  </DataTable>:<p>Không có lịch phục vụ trong bản đã gửi.</p>}
  </SnapshotGroup>
  {!Array.isArray(s.packageEvidence)&&<SnapshotGroup visible={section==='all'||section==='summary'} title="Gói dịch vụ áp dụng" count={rows(s.packages).length} unit="gói">
  {rows(s.packages).length?rows(s.packages).map((row,index)=>{const p=object(row.package);return <RecordFacts key={String(p.tour_package_id??index)} entries={[["Tên gói",value(p.package_name)],["Giá",money(p.price,p.currency_code)]]}/> }):<p>Chưa gắn gói dịch vụ trong kế hoạch đã gửi.</p>}
  </SnapshotGroup>}
  {includePricing&&<SnapshotGroup visible={section==='all'||section==='summary'} title="Chính sách giá đã gửi" count={rows(s.policy).length} unit="chính sách">
  {rows(s.policy).map((p,index)=><RecordFacts key={String(p.pricing_policy_id??index)} entries={[
   ['Phiên bản',value(p.policy_version)],['Tiền tệ',value(p.currency)],
   ['Phòng trong',money(p.interior_base_fare,p.currency)],['Phòng hướng biển',money(p.ocean_view_base_fare,p.currency)],['Phòng ban công',money(p.balcony_base_fare,p.currency)],['Phòng Suite',money(p.suite_base_fare,p.currency)],
   ['Phí cảng mỗi hành khách',money(p.port_fee_per_passenger,p.currency)],['Thuế suất',percentage(p.tax_rate)],['Tỷ lệ đặt cọc',percentage(p.deposit_percentage)],
   ['Hạn thanh toán cuối trước khởi hành',numeric(p.final_payment_due_days)==null?'Chưa thiết lập':`${p.final_payment_due_days} ngày`],
   ['Hạn thanh toán đủ trước khởi hành',numeric(p.full_payment_cutoff_days)==null?'Chưa thiết lập':`${p.full_payment_cutoff_days} ngày`],['Điều khoản hủy',value(p.cancellation_policy)],
  ]}/>)}
  </SnapshotGroup>}
 </div>
}

function SnapshotGroup({title,count,unit,children,visible=true}:{title:string;count:number;unit:string;children:ReactNode;visible?:boolean}){
 if(!visible)return null
 if(count===0)return <div className={styles.emptyGroup}><span>{title}</span><span>Không có trong bản đã gửi</span></div>
 return <section className={styles.group} aria-label={title}>
  <header className={styles.groupHeading}><h4>{title}</h4><span>{count} {unit}</span></header>
  <div className={styles.groupBody}>{children}</div>
 </section>
}
