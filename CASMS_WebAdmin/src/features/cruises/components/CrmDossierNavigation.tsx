import { useState, type ReactNode } from 'react'
import { dossierGroups,type DossierGroup } from '../hooks/useCrmDossierNavigation'
import { Button } from '@/shared/ui'
import styles from './CrmCruiseWorkspace.module.css'
export function CrmDossierNavigation({current,onChange}:{current:DossierGroup;onChange:(key:DossierGroup)=>void}){
 return <nav className={styles.dossierNavigation} aria-label="Các phần hồ sơ xét duyệt">{dossierGroups.map(([key,label])=><Button key={key} tone="text" aria-current={current===key?'page':undefined} aria-controls={`crm-dossier-${key}`} onClick={()=>onChange(key)}>{label}</Button>)}</nav>
}
export function CrmDossierSection({name,current,enabled,children}:{name:DossierGroup;current:DossierGroup;enabled:boolean;children:ReactNode}){
 const active=!enabled||name===current
 const [visited,setVisited]=useState(active)
 if(active&&!visited)setVisited(true)
 if(!visited)return null
 if(!enabled)return <>{children}</>
 return <section id={`crm-dossier-${name}`} hidden={!active} className={enabled?styles.dossierSection:undefined}>{children}</section>
}
