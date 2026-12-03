import { PermissionLink as Link } from '@/shared/ui'
import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router'

import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, ListFilters, ListFooter, PageHeader, Tabs } from '@/shared/ui'
import { servicePackageApi } from '../api/service-package-api'
import { CatalogFrame, CatalogState } from '../components/CatalogUI'
import { formatUnitCode, catalogTime, catalogConfig, formatCatalogType, catalogStatusLabel, requestStatusLabels, type CatalogKind } from '../model/catalog'

import styles from '../components/Catalog.module.css'
import { catalogPermission, productTypes } from '../model/catalog-editor'
import { OnboardTaskWorkspace } from '../components/OnboardTaskWorkspace'

function CatalogList({ kind }: { kind: CatalogKind }) {
  const access = useSessionAccess()
  const navigate = useNavigate()
  const isAsm = access.roles.includes('ACTIVITY_SERVICE_MANAGER')
  const showServiceProductTabs = isAsm && (kind === 'services' || kind === 'products')
  const config = catalogConfig[kind], query = useReadQuery(kind, useCallback(signal => servicePackageApi.list(kind, signal), [kind]))
  const [search, setSearch] = useState(''), [status, setStatus] = useState('')
  const items = query.data?.filter(item => (!status || item.status === status) && `${item.name} ${item.code}`.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi'))) ?? []
  const defaultStatuses = kind === 'packages' ? ['ACTIVE', 'INACTIVE', 'DRAFT'] : ['ACTIVE', 'INACTIVE']
  const statuses = [...new Set([...defaultStatuses, ...(query.data?.map(item => item.status) ?? [])])]
  const filtered = Boolean(search || status)
  return <CatalogFrame>
    <PageHeader
      title={showServiceProductTabs ? 'Dịch vụ và mặt hàng' : kind === 'packages' ? 'Gói dịch vụ bổ sung' : config.label}
      actions={access.canDo(catalogPermission(kind, 'create')) && <ButtonLink to={`${config.route}/new`}>Tạo {config.label.toLocaleLowerCase('vi')}</ButtonLink>}
    />
    {showServiceProductTabs && (
      <Tabs
        id="asm-service-product-catalog"
        label="Danh mục dịch vụ và mặt hàng"
        value={kind}
        onChange={next => navigate(next === 'services' ? '/asm/catalog/services' : '/asm/catalog/products')}
        items={[
          { key: 'services', label: 'Dịch vụ' },
          { key: 'products', label: 'Mặt hàng' },
        ]}
      />
    )}
    <section className={styles.listWorkspace}>
        <ListFilters label="Bộ lọc danh mục" actions={filtered ? <Button tone="secondary" onClick={() => { setSearch(''); setStatus('') }}>Xóa lọc</Button> : undefined}>
          <Field htmlFor="catalog-search" label="Tìm kiếm"><input id="catalog-search" type="search" placeholder="Tên hoặc mã…" value={search} onChange={event => setSearch(event.target.value)} /></Field>
          <Field htmlFor="catalog-status" label="Trạng thái"><select id="catalog-status" value={status} onChange={event => setStatus(event.target.value)}><option value="">Tất cả</option>{statuses.map(value => <option key={value} value={value}>{catalogStatusLabel(kind, value)}</option>)}</select></Field>
        </ListFilters>
        <CatalogState {...query} />
        {query.data && !items.length && <Empty title={query.data.length ? 'Không có kết quả phù hợp' : `Chưa có ${config.label.toLocaleLowerCase('vi')}`} />}
        {query.data && items.length > 0 && (kind === 'services' ? <DataTable label="Danh mục dịch vụ" numericColumns={[2]} headers={['Dịch vụ / mã','Nhóm','Giá tham chiếu','Đơn vị','Yêu cầu đặt trước','Trạng thái','Thao tác']}>
          {items.map(item=><tr key={item.id}>
            <th scope="row"><Link className={styles.recordName} to={`${config.route}/${item.id}`}>{item.name}</Link><span className={styles.recordCode}>{item.code}</span></th>
            <td>{item.categoryName?formatCatalogType(item.categoryName):formatCatalogType(item.type)}</td>
            <td data-numeric>{item.price==null?'Chưa cấu hình':`${item.price.toLocaleString('vi-VN')} ${item.currency??''}`}</td>
            <td>{formatUnitCode(item.unitCode)||'Chưa cấu hình'}</td>
            <td>{item.requiresSchedule===true?'Bắt buộc':item.requiresSchedule===false?'Không bắt buộc':'Chưa cấu hình'}</td>
            <td><Badge label={catalogStatusLabel(kind,item.status)} tone={item.status==='ACTIVE'?'success':'neutral'}/></td>
            <td><ButtonLink tone="text" size="compact" autoWidth to={`${config.route}/${item.id}`}>Chi tiết</ButtonLink></td>
          </tr>)}
        </DataTable> : <DataTable label={`Danh sách ${config.label.toLocaleLowerCase('vi')}`} numericColumns={[2]} headers={['Tên / mã', 'Loại', 'Giá', 'Trạng thái', 'Thao tác']}>{items.map(item => <tr key={item.id}><th scope="row"><Link className={styles.recordName} to={`${config.route}/${item.id}`}>{item.name}</Link><span className={styles.recordCode}>{item.code}</span></th><td>{kind === 'products' ? (productTypes[item.type] ?? formatCatalogType(item.type)) : formatCatalogType(item.type)}</td><td data-numeric>{item.price == null ? 'Chưa cấu hình' : `${item.price.toLocaleString('vi-VN')} ${item.currency ?? ''}`}</td><td><Badge label={catalogStatusLabel(kind, item.status)} tone={['ACTIVE', 'COMPLETED', 'AVAILABLE'].includes(item.status) ? 'success' : ['REJECTED', 'CANCELLED'].includes(item.status) ? 'error' : item.status === 'IN_PROGRESS' ? 'info' : 'neutral'} /></td><td><ButtonLink tone="text" size="compact" autoWidth to={`${config.route}/${item.id}`}>Chi tiết</ButtonLink></td></tr>)}</DataTable>)}
        {query.data && items.length > 0 && <ListFooter summary={`${items.length} kết quả`} />}
    </section>
</CatalogFrame>
}
export function ServiceListPage() { return <CatalogList kind="services" /> }
export function ProductListPage() { return <CatalogList kind="products" /> }
export function PackageListPage() { return <CatalogList kind="packages" /> }
function requestSearchText(value: string) {
  return value.trim().toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd')
}

export function ServiceRequestListPage() {
  const access = useSessionAccess()
  return access.roles.includes('ONBOARD_STAFF') ? <OnboardTaskWorkspace /> : <ManagedServiceRequestList />
}
function ManagedServiceRequestList() {
  const access = useSessionAccess()
  const query = useReadQuery('service-requests:' + access.userId, servicePackageApi.requests), [search, setSearch] = useState(''), [status, setStatus] = useState('')
  const canReadServices = access.canDo('SERVICE_READ')
  const services = useReadQuery('request-service-catalog:' + access.userId + ':' + canReadServices,
    useCallback(signal => canReadServices ? servicePackageApi.list('services', signal) : Promise.resolve([]), [canReadServices]))
  const serviceById = new Map(services.data?.map(item => [item.id, item]))
  const term = requestSearchText(search)
  const items = query.data?.filter(item => {
    if (status && item.status !== status) return false
    if (!term) return true
    const service = serviceById.get(item.serviceId)
    return [item.note, item.serviceName, item.passengerName, item.bookingReference, item.cruiseName,
      service?.code, service?.name].some(value => value && requestSearchText(value).includes(term))
  }) ?? []
  const filtered = Boolean(search || status)
  return <CatalogFrame><PageHeader title="Yêu cầu dịch vụ" actions={access.canDo('SERVICE_REQUEST_CREATE') && <ButtonLink to="/onboard-staff/service-requests/new">Tạo yêu cầu dịch vụ</ButtonLink>} />
    <section className={styles.listWorkspace}>
        <ListFilters label="Bộ lọc yêu cầu dịch vụ" actions={filtered ? <Button tone="secondary" onClick={() => { setSearch(''); setStatus('') }}>Xóa lọc</Button> : undefined}>
          <Field htmlFor="request-search" label="Tìm yêu cầu"><input id="request-search" type="search" placeholder="Tên dịch vụ, mã yêu cầu hoặc ghi chú…" value={search} onChange={event => setSearch(event.target.value)} /></Field>
          <Field htmlFor="request-status" label="Trạng thái"><select id="request-status" value={status} onChange={event => setStatus(event.target.value)}><option value="">Tất cả</option>{['REQUESTED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'CANCELLED'].map(value => <option key={value} value={value}>{requestStatusLabels[value]}</option>)}</select></Field>
        </ListFilters>
        <CatalogState {...query} />
        {query.data && !items.length && <Empty title={query.data.length ? 'Không có kết quả phù hợp' : 'Chưa có yêu cầu dịch vụ'} />}
        {query.data && items.length > 0 && <DataTable label="Yêu cầu dịch vụ" numericColumns={[2]} headers={['Dịch vụ', 'Khách / Đặt chỗ', 'Số lượng', 'Người xử lý', 'Trạng thái', 'Yêu cầu lúc', 'Thao tác']}>
          {items.map(item => <tr key={item.id}><td>{item.serviceName ?? serviceById.get(item.serviceId)?.name ?? 'Chưa tải được tên dịch vụ'}{canReadServices && <> · <Link to={'/asm/catalog/services/' + item.serviceId}>Xem</Link></>}</td><td>{item.passengerName || 'Chưa có tên hành khách'}{item.bookingReference && <small>{item.bookingReference}</small>}{item.cruiseName && <small>{item.cruiseName}</small>}</td><td data-numeric>{item.quantity}</td><td>{item.assignedUserId ? (item.assignedUserId === access.userId ? 'Bạn' : 'Đã phân công nhân viên') : 'Chưa phân công'}</td><td><Badge label={requestStatusLabels[item.status] ?? 'Trạng thái chưa được hỗ trợ'} tone={['ACTIVE', 'COMPLETED', 'AVAILABLE'].includes(item.status) ? 'success' : ['REJECTED', 'CANCELLED'].includes(item.status) ? 'error' : item.status === 'IN_PROGRESS' ? 'info' : 'neutral'} /></td><td>{catalogTime(item.requestTime)}</td><td><Link to={'/onboard-staff/service-requests/' + item.id}>Chi tiết</Link></td></tr>)}
        </DataTable>}
        {query.data && items.length > 0 && <ListFooter summary={`${items.length} kết quả`} />}
    </section>
  </CatalogFrame>
}
