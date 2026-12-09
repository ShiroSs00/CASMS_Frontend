import { formatIsoDate } from '../model/supplier-v3'
import { positionCodeLabel } from '../model/role-counts'
import styles from './SupplierOperations.module.css'
const fieldLabels: Record<string,string> = { certificateType:'Loại chứng chỉ',credentialType:'Loại chứng chỉ',quantity:'Số lượng',count:'Số lượng',scope:'Phạm vi',validThrough:'Hiệu lực đến',validUntil:'Hiệu lực đến',required:'Bắt buộc' }
function EvidenceValue({value}:{value:unknown}) {
  if (value === null || value === undefined) return <span>Chưa có dữ liệu</span>
  if (Array.isArray(value)) return <ul>{value.map((item,i)=><li key={i}><EvidenceValue value={item}/></li>)}</ul>
  if (typeof value === 'object') return <dl className={styles.requirementFacts}>{Object.entries(value).map(([key,item])=><div key={key} className={typeof item === 'object' && item !== null ? styles.requirementComplex : undefined}><dt>{fieldLabels[key]??positionCodeLabel(key)}</dt><dd><EvidenceValue value={item}/></dd></div>)}</dl>
  return <span>{typeof value==='boolean'?(value?'Có':'Không'):typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value)?formatIsoDate(value):String(value)}</span>
}
export function WorkforceRequirementEvidence({roles,credentials}:{roles:Record<string,number>;credentials:Record<string,unknown>}) {
  return <div className={styles.requirementEvidence}>
    <section aria-label="Cơ cấu chức danh"><h4>Cơ cấu chức danh tối thiểu</h4>{Object.keys(roles).length?<dl className={styles.requirementFacts}>{Object.entries(roles).map(([code,count])=><div key={code}><dt>{positionCodeLabel(code)}</dt><dd>{count} người</dd></div>)}</dl>:<p>Chưa khai báo chức danh.</p>}</section>
    <section aria-label="Yêu cầu chứng chỉ"><h4>Yêu cầu chứng chỉ</h4>{Object.keys(credentials).length?<EvidenceValue value={credentials}/>:<p>Máy chủ chưa trả yêu cầu chứng chỉ cho định biên này.</p>}</section>
  </div>
}
