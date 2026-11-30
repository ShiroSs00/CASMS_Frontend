import {useEffect,useRef,useState,type FormEvent} from 'react'
import {ApiError} from '@/shared/api'
import {businessErrorMessage} from '@/shared/api/business-errors'
import {businessCopy} from '@/shared/i18n/business-copy'
import {Button,Field,Notice,Modal} from '@/shared/ui'
import styles from './ManagerWorkspace.module.css'
import {excursionCapacityConflict,updateExcursionCommercial,type ExcursionCommercial} from '../api/scoped-excursion'
export function CruiseExcursionCommercialEditor({cruiseId,entry,revision,onSaved,onClose}:{cruiseId:string;entry:ExcursionCommercial;revision:number;onSaved:()=>void;onClose:()=>void}){
 const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[error,setError]=useState(''),[allocated,setAllocated]=useState<number|null>(null),lock=useRef(false),capacity=useRef<HTMLInputElement>(null)
 const [fieldErrors,setFieldErrors]=useState<Record<string,string>>({})
 useEffect(()=>{if(!busy&&allocated!==null)capacity.current?.focus()},[busy,allocated])
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(lock.current||uncertain)return
  const f=new FormData(event.currentTarget)
  const priceText=String(f.get('price')??'').trim(),currencyCode=String(f.get('currency')??'').trim()
  const body={maximumCapacity:Number(f.get('capacity')),price:Number(priceText),currencyCode}
  const invalid:Record<string,string>={}
  if(!Number.isSafeInteger(body.maximumCapacity)||body.maximumCapacity<1||body.maximumCapacity>2147483647)invalid.capacity='Nhập số chỗ là số nguyên từ 1 đến 2.147.483.647.'
  if(!priceText||!Number.isFinite(body.price)||body.price<0)invalid.price='Nhập giá dịch vụ riêng từ 0 trở lên.'
  if(!['VND','USD'].includes(currencyCode))invalid.currency='Chọn tiền tệ cho giá dịch vụ riêng.'
  setFieldErrors(invalid)
  if(Object.keys(invalid).length){requestAnimationFrame(()=>document.querySelector<HTMLElement>('#excursion-commercial-form [aria-invalid="true"]')?.focus());return}
  lock.current=true;setBusy(true);setError('');setAllocated(null)
  try{await updateExcursionCommercial(cruiseId,entry.id,revision,body);onSaved()}
  catch(reason){setError(businessErrorMessage(reason instanceof ApiError?reason.code:undefined,''));setAllocated(excursionCapacityConflict(reason));if(!(reason instanceof ApiError)||reason.status===0||reason.status>=500)setUncertain(true)}finally{lock.current=false;setBusy(false)}
 }
 return <Modal wide busy={busy} title="Số chỗ và giá tour bờ" onClose={onClose} footer={<><Button tone="secondary" disabled={busy} data-overlay-dismiss onClick={onClose}>Hủy</Button><Button type="submit" form="excursion-commercial-form" disabled={busy||uncertain}>{busy?'Đang lưu…':'Lưu số chỗ và giá'}</Button></>}><form id="excursion-commercial-form" className={styles.modalForm} noValidate onSubmit={save} aria-label="Số chỗ và giá tour bờ">
  <h3>{entry.name}</h3><p>{businessCopy('program.excursion.preserveStructure')}</p>
  <fieldset disabled={busy||uncertain}>
   <Field htmlFor="excursion-commercial-capacity" label={businessCopy('program.field.capacity')} error={fieldErrors.capacity??(allocated===null?undefined:businessCopy('program.excursion.capacityAllocated')+': '+allocated)}><input ref={capacity} id="excursion-commercial-capacity" name="capacity" type="number" min={1} step={1} defaultValue={entry.capacity??''} aria-invalid={Boolean(fieldErrors.capacity)||allocated!==null} required/></Field>
   <Field htmlFor="excursion-commercial-price" label="Giá dịch vụ riêng *" error={fieldErrors.price}><input id="excursion-commercial-price" name="price" type="number" min={0} step="any" defaultValue={entry.price??''} aria-invalid={Boolean(fieldErrors.price)} required/></Field>
   <Field htmlFor="excursion-commercial-currency" label="Tiền tệ *" error={fieldErrors.currency}><select id="excursion-commercial-currency" name="currency" defaultValue={entry.currency??''} aria-invalid={Boolean(fieldErrors.currency)} required><option value="">Chọn tiền tệ</option><option value="VND">VND — Đồng Việt Nam</option><option value="USD">USD — Đô la Mỹ</option></select></Field>

  </fieldset>

  {error&&<Notice title={businessCopy('program.excursion.saveFailed')} tone="error">{error}</Notice>}
  {uncertain&&<Notice title={businessCopy('program.excursion.unconfirmed')}>{businessCopy('program.excursion.reloadBeforeRetry')}</Notice>}
 </form></Modal>
}
