export const validCruiseContextId = (value:string|null|undefined):value is string => typeof value==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)

/** A remediation return is valid only for the exact entity opened from its issue. */
export function readinessContextReturn(params:URLSearchParams,targetType:string,targetId:string|undefined) {
  if(!targetId||params.get('targetType')!==targetType||params.get('targetId')!==targetId)return null
  return cruiseContextReturn(params.get('returnTo'),params.get('cruiseId'))
}

/** Return only to the same Cruise. Route guards still enforce session permissions. */
export function cruiseContextReturn(value:string|null,id:string|null):string|null {
  if(!validCruiseContextId(id))return null
  const fallback='/admin/cruises/'+encodeURIComponent(id)+'?section=program'
  if(!value||/[\\\r\n]/.test(value))return fallback
  try {
    const url=new URL(value,'https://ocvviet.local')
    if(url.origin!=='https://ocvviet.local')return fallback
    if(url.pathname==='/admin/program-operations'){
      if(url.searchParams.get('cruiseId')!==id)return fallback
      const query=new URLSearchParams({cruiseId:id})
      const tab=url.searchParams.get('tab')
      if(tab&&['schedule','activities','excursions'].includes(tab))query.set('tab',tab)
      for(const key of ['itemQ','day','itemStatus']){
        const val=url.searchParams.get(key)
        if(val)query.set(key,val)
      }
      return '/admin/program-operations?'+query.toString()
    }
    if(url.pathname!=='/admin/cruises/'+id)return fallback
    const section=url.searchParams.get('section')
    const work=url.searchParams.get('work')
    const asmTab=url.searchParams.get('asmTab')
    const offerId=url.searchParams.get('offerId')
    const query=new URLSearchParams()
    if(work==='program')query.set('work','program')
    if(asmTab&&['program','locations','packages'].includes(asmTab))query.set('asmTab',asmTab)
    if(validCruiseContextId(offerId))query.set('offerId',offerId)
    if(section&&['overview','schedule','resources','program','sales','checks','fare-packages','staff','preparation','guidance','handoff','changes'].includes(section))query.set('section',section)
    if(url.searchParams.get('step')==='review')query.set('step','review')
    return '/admin/cruises/'+encodeURIComponent(id)+(query.size?'?'+query.toString():'')
  }catch{return fallback}
}


/** UI context only; Backend permissions and resource ownership remain authoritative. */
export function operationalContext(params:URLSearchParams){
 const cruiseId=params.get('cruiseId'),stopId=params.get('cruiseStopId')
 return {cruiseId:validCruiseContextId(cruiseId)?cruiseId:null,stopId:validCruiseContextId(stopId)?stopId:null,returnTo:cruiseContextReturn(params.get('returnTo'),cruiseId)}
}
