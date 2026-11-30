export const serviceOperationLabels: Record<string, string> = {
  SERVICE_READ: 'Xem dịch vụ', SERVICE_REQUEST_READ: 'Xem yêu cầu phục vụ',
  SERVICE_REQUEST_ASSIGN: 'Phân công yêu cầu phục vụ', SERVICE_REQUEST_EXECUTE: 'Thực hiện yêu cầu phục vụ',
  SERVICE_SALE: 'Ghi nhận sử dụng dịch vụ',
}
export type ServiceOperationPolicy = { resourceId: string; resourceType: 'SERVICE'; configured: boolean; permissions: string[] }
export type ServiceOperationDefinition = { code: string; resourceType: 'SERVICE'; category: string }
export function decodeServiceOperationPolicy(value: ServiceOperationPolicy, id: string) {
  if (!value || value.resourceId !== id || value.resourceType !== 'SERVICE' || typeof value.configured !== 'boolean'
    || !Array.isArray(value.permissions) || new Set(value.permissions).size !== value.permissions.length
    || value.permissions.some(permission => !Object.hasOwn(serviceOperationLabels, permission))) throw new Error('Chưa đối chiếu được quyền thao tác của dịch vụ.')
  return value
}
export function decodeServiceOperationDefinitions(value: ServiceOperationDefinition[]) {
  if (!Array.isArray(value) || new Set(value.map(item => item?.code)).size !== value.length
    || value.some(item => !item || item.resourceType !== 'SERVICE' || !Object.hasOwn(serviceOperationLabels, item.code) || typeof item.category !== 'string')) throw new Error('Chưa đọc được danh mục thao tác dịch vụ.')
  return value
}
export function servicePolicyFingerprint(value: ServiceOperationPolicy) { return JSON.stringify([value.configured, [...value.permissions].sort()]) }
