import { useEffect, useState } from 'react'
import { supplierV3Api } from '../api/supplier-v3-api'
import { supplierMenuApi, type SupplierMenu } from '../api/supplier-menu-api'
import { formatSupplierV3Error, type SupplierClassificationDto, type SupplierContractDto, type SupplierOfferingDto } from '../model/supplier-v3'
import { supportsSupplierMenus } from '../model/supplier-role-policy'
export function useSupplierCatalogContext(supplierId: string, contractId: string, menuId?: string) {
  const key = `${supplierId}:${contractId}:${menuId??''}`
  const [state,setState]=useState<{key:string;data:{classification:SupplierClassificationDto;contract:SupplierContractDto;offerings:SupplierOfferingDto[];menu?:SupplierMenu}|null;error:string}>({key:'',data:null,error:''})
  useEffect(()=>{
    const controller=new AbortController()
    void Promise.all([supplierV3Api.listClassifications(undefined,controller.signal),supplierV3Api.listContracts(supplierId,controller.signal),supplierV3Api.listOfferings(supplierId,contractId,controller.signal),menuId?supplierMenuApi.get(supplierId,menuId,controller.signal):Promise.resolve(undefined)]).then(([classifications,contracts,offerings,menu])=>{
      if(controller.signal.aborted)return
      const classification=classifications.find(c=>c.supplierId===supplierId),contract=contracts.find(c=>c.contractId===contractId)
      if(!classification||!contract||!supportsSupplierMenus(classification))throw new Error('Nhà cung ứng hoặc hợp đồng không phù hợp với danh mục dịch vụ và sản phẩm.')
      const linkedIds=menu?[menu.offeringId,...(menu.programItems??[]).map(p=>p.offeringId)].filter(Boolean):[]
      if(menu && (menu.supplierId!==supplierId || (!linkedIds.length || !linkedIds.every(id=>offerings.some(o=>o.offeringId===id)))))throw new Error('Danh mục không thuộc hợp đồng đã chọn. Vui lòng mở lại từ danh mục nhà cung ứng.')
      setState({key,data:{classification,contract,offerings:offerings.filter(o=>Boolean(o.serviceId||o.activityId)),menu},error:''})
    }).catch((error:unknown)=>{if(!controller.signal.aborted)setState({key,data:null,error:formatSupplierV3Error(error,'Không tải được ngữ cảnh danh mục.')})})
    return()=>controller.abort()
  },[supplierId,contractId,menuId,key])
  return {loading:state.key!==key,data:state.key===key?state.data:null,error:state.key===key?state.error:''}
}
