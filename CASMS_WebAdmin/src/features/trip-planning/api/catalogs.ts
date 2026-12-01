import { apiRequest } from '@/shared/api'
import { PlanningFault } from './gateway'
import { countryLabel, type Source, type SourceKind, type SourceQuery } from '../model/plan'

const root='/trip-planning/catalogs'
export async function readPortSelectionFacts(id:string,signal?:AbortSignal){
  const value=await apiRequest<{portId:string;portName:string;countryCode:string|null;locationType:string|null;status:string;coordinateSource?:{locationName?:string|null}|null}>(`/ports/${encodeURIComponent(id)}`,{signal})
  if(value?.portId!==id||typeof value.portName!=='string'||value.countryCode!=null&&typeof value.countryCode!=='string'||value.locationType!=null&&!['PORT','PIER','ANCHORAGE'].includes(value.locationType)||typeof value.status!=='string'||value.coordinateSource?.locationName!=null&&typeof value.coordinateSource.locationName!=='string')throw new PlanningFault('Thông tin cảng đang chọn chưa hợp lệ. Tải lại để đối chiếu.',502)
  return value
}
type Row=Record<string,unknown>
function rows(value:unknown):Row[]{
  if(!Array.isArray(value)||value.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw new PlanningFault('Chưa đọc được danh mục. Vui lòng tải lại.',502)
  return value as Row[]
}
const text=(row:Row,key:string)=>typeof row[key]==='string'?row[key] as string:undefined
const number=(row:Row,key:string)=>typeof row[key]==='number'?row[key] as number:undefined
function identity(row:Row,idKey:string,nameKey:string){
  const id=text(row,idKey),name=text(row,nameKey)
  if(!id?.trim()||!name?.trim())throw new PlanningFault('Danh mục có mục thiếu mã hoặc tên.',502)
  return {id,name,label:name}
}
export async function planningSources(kind:SourceKind,signal:AbortSignal,query:SourceQuery={}):Promise<Source[]>{
  if(kind==='regions'||kind==='countries'||kind==='durations'){
    const catalog=await apiRequest<Record<string,unknown>>(root,{signal})
    const values=rows(catalog?.[kind==='regions'?'domesticRegions':kind==='countries'?'countries':'durationGroups'])
    return values.map(row=>{
      const source=identity(row,'code','name')
      if(kind!=='durations')return source
      const minDays=number(row,'minDays'),maxDays=number(row,'maxDays'),defaultDays=number(row,'defaultDays')
      if(!Number.isSafeInteger(minDays)||!Number.isSafeInteger(maxDays)||!Number.isSafeInteger(defaultDays)||minDays!<1||maxDays!<minDays!||defaultDays!<minDays!||defaultDays!>maxDays!)throw new PlanningFault('Danh mục thời lượng chưa hợp lệ.',502)
      return {...source,label:`${source.name} · ${minDays}–${maxDays} ngày`,minDays,maxDays,defaultDays}
    })
  }
  if(kind==='activityCategories')return rows(await apiRequest(`${root}/catalogs/activity-categories`,{signal})).map(row=>({...identity(row,'code','name'),description:text(row,'description')}))
  // These endpoints return arrays. Do not fabricate page totals or paging parameters.
  const values=rows(await apiRequest(`${root}/sources/${kind}`,{signal,query:{keyword:query.keyword?.trim()||undefined,...(kind==='activities'?{category:query.category||undefined}:kind==='excursions'?{portId:query.portId||undefined,destinationId:query.destinationId||undefined}:kind==='ports'?{destinationId:query.destinationId||undefined,tripId:query.tripId||undefined,countryCode:query.countryCode||undefined,countryCodes:query.countryCodes?.length?query.countryCodes.join(','):undefined}:{})}}))
  return values.map(row=>{
    const source=identity(row,kind==='ports'?'portId':kind==='activities'?'sourceActivityId':kind==='excursions'?'sourceExcursionId':'serviceId',kind==='ports'?'portName':kind==='activities'?'activityName':kind==='excursions'?'excursionName':'serviceName')
    const code=text(row,kind==='ports'?'portCode':kind==='activities'?'activityCode':kind==='excursions'?'excursionCode':'serviceCode')
    const context=[code,kind==='ports'?countryLabel(text(row,'countryCode')):undefined,kind==='ports'?text(row,'localityName')??text(row,'destinationName'):undefined,kind==='excursions'?text(row,'destinationName'):undefined,kind==='excursions'?text(row,'portName'):undefined,kind==='excursions'?text(row,'supplierName'):undefined].filter(Boolean)
    const servedDestinationIds=Array.isArray(row.servedDestinationIds)?row.servedDestinationIds.filter((item):item is string=>typeof item==='string'&&item.trim().length>0):undefined
    return {...source,code,label:context.length?`${source.name} · ${context.join(' · ')}`:source.name,
      timeZoneId:text(row,'timeZoneId'),portId:text(row,'portId'),countryCode:text(row,'countryCode'),domesticRegion:text(row,'domesticRegion'),
      destinationId:text(row,'destinationId'),destinationName:text(row,'destinationName'),servedDestinationIds,supplierName:text(row,'supplierName'),
      description:text(row,'description'),location:text(row,'location'),meetingPoint:text(row,'meetingPoint'),
      estimatedDurationMinutes:number(row,'estimatedDurationMinutes')??null,
      price:number(row,'price')??null,
      currencyCode:text(row,'currencyCode')??null,
      category:text(row,'category'),categoryName:text(row,'categoryName'),categoryIcon:text(row,'categoryIcon'),
      deckId:text(row,'deckId'),deckNumber:number(row,'deckNumber'),deckName:text(row,'deckName'),
      cabinId:text(row,'cabinId'),cabinNumber:text(row,'cabinNumber'),roomName:text(row,'roomName'),
      displayLocation:text(row,'displayLocation'),locationType:text(row,'locationType')}
  })
}
