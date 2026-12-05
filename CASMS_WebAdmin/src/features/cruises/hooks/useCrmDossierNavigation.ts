import { useSearchParams } from 'react-router'
export const dossierGroups=[['summary','Tóm tắt'],['terms','Gói, giá phòng và phí'],['economics','Phương án kinh tế'],['coordination','Tiến độ và nguồn cung'],['windows','Nhận đặt chỗ và hướng dẫn'],['schedule','Lịch trình'],['program','Chương trình'],['regulations','Quy định'],['history','Lịch sử xét duyệt']] as const
export type DossierGroup=typeof dossierGroups[number][0]
export function useCrmDossierNavigation(){
 const [params,setParams]=useSearchParams()
 const value=params.get('dossier')
 const current:DossierGroup=dossierGroups.some(([key])=>key===value)?value as DossierGroup:'summary'
 return {current,select:(key:DossierGroup)=>{const next=new URLSearchParams(params);next.set('dossier',key);setParams(next,{preventScrollReset:true})}}
}
