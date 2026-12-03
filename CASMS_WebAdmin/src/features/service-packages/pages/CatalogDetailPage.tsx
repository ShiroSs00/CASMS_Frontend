import { serviceHoursLabel } from '../model/service-hours'
import { PermissionLink as Link } from '@/shared/ui'
import { ServiceOperationsPanel } from '../components/ServiceOperationsPanel'
import { Fragment, useCallback, useContext, useState } from 'react'
import { useParams } from 'react-router'
import { apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { RecordFacts, Badge, Button, ButtonLink, DataTable, Empty, Notice, PageHeader, Panel, Tabs } from '@/shared/ui'
import { AdminRoleContext, canRoleOpenAdminPath, staffRoleHome } from '@/shared/ui/admin-shell'
import { servicePackageApi } from '../api/service-package-api'
import { CatalogFrame, CatalogState } from '../components/CatalogUI'
import { CatalogActions } from '../components/CatalogActions'
import { PackageBenefitsEditor } from '../components/PackageBenefitsEditor'
import { ServiceRequestActions } from '../components/ServiceRequestActions'
import { benefitLabels, catalogTime, catalogConfig, formatCatalogType, formatUnitCode, servicePurchaseFlags, serviceUsagePolicyLabels, catalogStatusLabel, requestStatusLabels, type CatalogKind, type CatalogItem } from '../model/catalog'
import styles from '../components/Catalog.module.css'
function ServiceAvailability({ id, unitCode }: { id: string; unitCode?: string | null }) {
  const query = useReadQuery('service-availability:' + id, useCallback(signal => servicePackageApi.availability(id, signal), [id]))
  const unitLabel = formatUnitCode(unitCode)
  return <Panel title="Khả năng đáp ứng"><CatalogState {...query} />{query.data && <p>{query.data.available ? (unitLabel ? `Có thể phục vụ ít nhất 1 ${unitLabel}.` : 'Dịch vụ còn khả dụng.') : 'Dịch vụ hiện chưa khả dụng.'}</p>}</Panel>
}
function PackageBenefits({ id, showComponents = true }: { id: string; showComponents?: boolean }) {
  const access = useSessionAccess(), canServices = access.canDo('SERVICE_READ')
  const names = useReadQuery(`package-service-names:${id}:${canServices}`, useCallback(signal => canServices ? servicePackageApi.benefitOptions('services', signal) : Promise.resolve([]), [canServices]))
  const categories = useReadQuery(`package-categories:${id}:${canServices}`, useCallback(signal => canServices ? apiRequest<{ id: string; name: string }[]>('/servicepackage/service-categories', { signal }) : Promise.resolve([]), [canServices]))
  const query = useReadQuery('package-benefits:' + id, useCallback(signal => servicePackageApi.benefits(id, signal), [id]))
  if (!showComponents && query.data && !query.data.entitlements?.length) return null
  return <Panel title={showComponents ? 'Thành phần & quyền lợi' : 'Ưu đãi theo nhóm dịch vụ'}><CatalogState {...query} />{query.data && <>
    {showComponents && <>
    {!query.data.services.length && !query.data.activities.length && !query.data.excursions.length && <Empty title="Gói chưa có dịch vụ, hoạt động hoặc tham quan liên kết" />}
    <ul className={styles.benefits}>
      {query.data.services.map(item => <li key={'service-' + item.serviceId}>{canServices ? <Link to={'/asm/catalog/services/' + item.serviceId}>{names.data?.find(s => s.id === item.serviceId)?.name ?? 'Dịch vụ liên kết'}</Link> : 'Dịch vụ trong gói'} · {benefitLabels[item.benefitType] ?? 'Quyền lợi chưa có nhãn'}</li>)}
      {query.data.activities.map(item => <li key={'activity-' + item.activityId}><Link to={'/asm/catalog/activities/' + item.activityId}>Xem hoạt động liên kết</Link> · {benefitLabels[item.benefitType] ?? 'Quyền lợi chưa có nhãn'}</li>)}
      {query.data.excursions.map(item => <li key={'excursion-' + item.excursionId}><Link to={'/asm/catalog/excursions/' + item.excursionId}>Xem tham quan bờ liên kết</Link> · {benefitLabels[item.benefitType] ?? 'Quyền lợi chưa có nhãn'}</li>)}
    </ul></>}{query.data.entitlements && query.data.entitlements.length > 0 && <DataTable label="Ưu đãi theo nhóm dịch vụ" headers={['Nhóm dịch vụ', 'Quyền lợi', 'Định mức', 'Giảm giá']}>
      {query.data.entitlements.map(item => {
        const rawCategoryName = categories.data?.find(c => c.id === item.categoryId)?.name
        return <tr key={item.id}><td>{rawCategoryName ? formatCatalogType(rawCategoryName) : 'Nhóm dịch vụ trong gói'}</td><td>{benefitLabels[item.benefitType] ?? 'Quyền lợi chưa có nhãn'}</td><td>{item.quantityLimit == null ? 'Chưa có định mức' : `${item.quantityLimit}${item.unitCode ? ` ${formatUnitCode(item.unitCode)}` : ''}`}</td><td>{item.discountPercent == null ? '—' : `${item.discountPercent}%`}</td></tr>
      })}
    </DataTable>}
  </>}</Panel>
}
const serviceCategoryLabelsVi: Record<string, string> = {
  'beverage': 'Đồ uống',
  'cabin services': 'Dịch vụ cabin',
  'dining': 'Ẩm thực',
  'entertainment and activities': 'Giải trí & Hoạt động',
  'entertainment': 'Giải trí',
  'food & beverage': 'Ẩm thực & Đồ uống',
  'internet': 'Internet & Kết nối',
  'internet and connectivity': 'Internet & Kết nối',
  'connectivity': 'Internet & Kết nối',
  'kids & family': 'Trẻ em & Gia đình',
  'childcare & family': 'Trẻ em & Gia đình',
  'childcare and family': 'Trẻ em & Gia đình',
  'laundry': 'Giặt là',
  'medical': 'Y tế',
  'medical assistance': 'Hỗ trợ y tế',
  'photography': 'Nhiếp ảnh',
  'retail': 'Mua sắm',
  'shopping and retail': 'Mua sắm & Bán lẻ',
  'shore excursion': 'Tham quan bờ',
  'shore excursions': 'Tour tham quan bờ',
  'spa & wellness': 'Spa & Chăm sóc sức khỏe',
  'spa and wellness': 'Spa & Chăm sóc sức khỏe',
  'transportation': 'Đưa đón',
  'wellness': 'Chăm sóc sức khỏe',
}
const localizeCategoryName = (name?: string | null) => name ? (serviceCategoryLabelsVi[name.trim().toLowerCase()] ?? formatCatalogType(name)) : 'Chưa chọn nhóm'

function ServicePreparationFacts({item}:{item:CatalogItem}) {
  return <>
    <Panel title="1. Thông tin chung"><RecordFacts entries={[
      ['Mã dịch vụ',item.code],['Loại',formatCatalogType(item.type)],['Nhóm dịch vụ',localizeCategoryName(item.categoryName)],
      ['Đơn vị tính',formatUnitCode(item.unitCode)||'Chưa cấu hình'],
      ...(item.description?[['Mô tả',item.description] as const]:[]),
    ]}/></Panel>
    <Panel title="2. Giá và nguồn lực"><RecordFacts entries={[
      ['Giá danh mục',item.price==null?'Chưa cấu hình':`${item.price.toLocaleString('vi-VN')} ${item.currency??''}`],
      ['Sức chứa mặc định',item.capacity??'Chưa cấu hình'],['Số nhân viên cần thiết',item.defaultRequiredStaff==null?'Chưa cấu hình':`${item.defaultRequiredStaff} nhân viên`],
    ]}/></Panel>
    <Panel title="3. Chính sách đặt trước"><RecordFacts entries={[
      ['Đặt lịch trước',item.requiresSchedule===true?'Bắt buộc':item.requiresSchedule===false?'Không bắt buộc':'Chưa cấu hình'],
      ['Thời lượng mỗi lượt',item.durationMinutes==null?'Chưa cấu hình':`${item.durationMinutes} phút`],
      ['Thời gian báo trước',item.advanceNoticeMinutes==null?'Theo cấu hình máy chủ':`${item.advanceNoticeMinutes} phút`],
      ['Giờ hoạt động',serviceHoursLabel(item.operatingWindows,item.operatingPeriods)],
    ]}/></Panel>
    <Panel title="4. Kênh bán và định mức"><RecordFacts entries={[
      ...(Object.keys(servicePurchaseFlags) as (keyof typeof servicePurchaseFlags)[]).map(key=>[servicePurchaseFlags[key],item[key]==null?'Theo mặc định':item[key]?'Có':'Không'] as const),
      ['Định mức trước chuyến',item.preCruiseUsagePolicy?serviceUsagePolicyLabels[item.preCruiseUsagePolicy]:'Chưa cấu hình'],
      ['Số lượng tối đa',item.preCruiseUsageLimit??'—'],['Múi giờ tính định mức',item.usageTimeZone||'Giờ Việt Nam (mặc định)'],
    ]}/></Panel>
  </>
}

export function CatalogDetail({ kind, recordId, embedded = false, onDeleted }: { kind: CatalogKind; recordId?: string; embedded?: boolean; onDeleted?: () => void }) {
  const params = useParams(), id = recordId ?? params.id ?? '', config = catalogConfig[kind]
  const Frame = embedded ? Fragment : CatalogFrame
  const [benefitsVersion, setBenefitsVersion] = useState(0)
  const [packageTab, setPackageTab] = useState<'overview' | 'benefits'>('overview')
  const roles=useContext(AdminRoleContext)
  const access=useSessionAccess()
  const back=canRoleOpenAdminPath(roles,config.route,'',access)?config.route:staffRoleHome(roles,access)??'/'
  const query = useReadQuery(access.userId + ':' + kind + ':' + id, useCallback(signal => servicePackageApi.get(kind, id, signal), [kind, id]))
  const item = query.data
  const canEditPackageBenefits = kind === 'packages' && access.can({mode:'ANY',permissions:['TOUR_PACKAGE_MANAGE','PACKAGE_COMPONENT_MANAGE']})
  return <Frame>{!embedded && <Link className={styles.backLink} to={back}>← {back === config.route ? config.label : 'Quay lại'}</Link>}{!embedded ? <PageHeader title={item?.name ?? config.label} actions={item && <div className={styles.detailToolbar}><Badge label={catalogStatusLabel(kind, item.status)} tone={item.status === 'ACTIVE' ? 'success' : 'neutral'} /><CatalogActions kind={kind} item={item} onChanged={query.retry} onDeleted={onDeleted} /></div>} /> : item && <div className={styles.detailToolbar}><Badge label={catalogStatusLabel(kind, item.status)} tone={item.status === 'ACTIVE' ? 'success' : 'neutral'} /><CatalogActions kind={kind} item={item} onChanged={query.retry} onDeleted={onDeleted} /></div>}<CatalogState {...query} />
    {item && kind === 'packages' && (
      <>
        <Tabs
          id={`package-detail-${item.id}`}
          label="Chi tiết gói dịch vụ bổ sung"
          value={packageTab}
          onChange={setPackageTab}
          items={[
            { key: 'overview', label: 'Tổng quan' },
            { key: 'benefits', label: 'Thành phần và quyền lợi' },
          ]}
        />
        {packageTab === 'overview' && (
          <Panel title="Thông tin gói dịch vụ bổ sung">
            <RecordFacts entries={[
              ['Mã gói', item.code],
              ['Loại gói', formatCatalogType(item.type)],
              ['Giá', item.price == null ? 'Chưa cấu hình' : `${item.price.toLocaleString('vi-VN')} ${item.currency ?? ''}`],
              ['Hiệu lực', `${item.startDate ?? '—'} → ${item.endDate ?? '—'}`],
              ...(item.description ? [['Mô tả', item.description] as const] : []),
            ]} />
          </Panel>
        )}
        {packageTab === 'benefits' && (
          <>
            {canEditPackageBenefits && (
              <PackageBenefitsEditor
                key={item.id}
                packageId={item.id}
                status={item.status}
                onChanged={() => setBenefitsVersion(version => version + 1)}
              />
            )}
            <PackageBenefits
              key={`${item.id}:${benefitsVersion}`}
              id={item.id}
              showComponents={!canEditPackageBenefits}
            />
          </>
        )}
      </>
    )}
    {item && kind !== 'packages' && <>{kind==='services'?<ServicePreparationFacts item={item}/>:<Panel title="Thông tin mặt hàng"><RecordFacts entries={[
      ['Mã',item.code],['Loại',formatCatalogType(item.type)],
      ['Giá',item.price==null?'Chưa cấu hình':`${item.price.toLocaleString('vi-VN')} ${item.currency??''}`],
      ...(item.description?[['Mô tả',item.description] as const]:[]),
    ]}/></Panel>}
      {kind === 'services' && <><ServiceOperationsPanel key={'operations:' + item.id} serviceId={item.id} /><ServiceAvailability id={item.id} unitCode={item.unitCode} /></>}
    </>}
  </Frame>
}
export function ServiceDetailPage() { return <CatalogDetail kind="services" /> }
export function ProductDetailPage() { return <CatalogDetail kind="products" /> }
export function PackageDetailPage() { return <CatalogDetail kind="packages" /> }
export function ServiceRequestDetailPage() {
  const { id = '' } = useParams()
  const access = useSessionAccess()
  const query = useReadQuery('service-request:' + access.userId + ':' + id, useCallback(signal => servicePackageApi.request(id, signal), [id]))
  const request = query.data
  if (access.roles.includes('ONBOARD_STAFF')) return <CatalogFrame>
    <PageHeader title={request?.serviceName || 'Yêu cầu dịch vụ được giao'} description={request ? [request.cruiseName, request.shipName].filter(Boolean).join(' · ') : undefined} actions={<ButtonLink tone="secondary" to="/onboard-staff/service-requests">Về công việc phục vụ</ButtonLink>} />
    <CatalogState {...query} />
    {query.error && <Button tone="secondary" onClick={query.retry}>Tải lại yêu cầu</Button>}
    {request && <>
      <Panel title="Nội dung cần phục vụ"><RecordFacts entries={[
        ['Khách cần phục vụ', request.passengerName || 'Chưa ghi nhận tên khách'],
        ['Địa điểm', request.location || 'Chưa ghi địa điểm phục vụ'],
        ['Số lượng yêu cầu', `${request.quantity} ${formatUnitCode(request.unitCode) || ''}`],
        ['Giờ phục vụ', request.scheduledStart ? catalogTime(request.scheduledStart) : 'Chưa đặt khung giờ'],
        ['Kết thúc dự kiến', request.scheduledEnd ? catalogTime(request.scheduledEnd) : 'Chưa đặt khung giờ'],
        ['Trạng thái', requestStatusLabels[request.status] ?? 'Trạng thái chưa được hỗ trợ'],
        ['Mã đặt chỗ', request.bookingReference || 'Chưa liên kết đặt chỗ'],
        ['Lưu ý của khách', request.note || 'Không có lưu ý'],
      ]} /></Panel>
      <ServiceRequestActions key={request.id} request={request} onChanged={query.retry} />
      {(request.completedAt || request.noShowAt) && <Panel title="Kết quả đã ghi nhận"><RecordFacts entries={[
        ...(request.completedAt ? [['Hoàn thành lúc', catalogTime(request.completedAt)] as [string, string]] : []),
        ...(request.noShowAt ? [['Ghi nhận khách không đến lúc', catalogTime(request.noShowAt)] as [string, string]] : []),
        ['Số lượng đã ghi nhận', request.fulfilledQuantity == null ? 'Chưa có dữ liệu số lượng' : `${request.fulfilledQuantity} ${formatUnitCode(request.fulfillmentUnitCode) || formatUnitCode(request.unitCode) || ''}`],
      ]} /></Panel>}
    </>}
  </CatalogFrame>
  return <CatalogFrame><Link className={styles.backLink} to="/onboard-staff/service-requests">← Yêu cầu dịch vụ</Link><PageHeader title="Chi tiết yêu cầu dịch vụ"  /><CatalogState {...query} />
    {request && <><ServiceRequestActions key={request.id} request={request} onChanged={query.retry} /><Panel title="Thông tin yêu cầu"><RecordFacts entries={[
      ['Trạng thái', requestStatusLabels[request.status] ?? 'Trạng thái chưa được hỗ trợ'], ['Số lượng', request.quantity],
      ['Giá tham chiếu danh mục', request.unitPriceSnapshot != null && request.currencySnapshot ? `${Number(request.unitPriceSnapshot).toLocaleString('vi-VN')} ${request.currencySnapshot}` : 'Chưa ghi nhận'],
      ['Kênh sử dụng', request.usageMode === 'PRE_CRUISE' ? 'Trước chuyến' : request.usageMode === 'ONBOARD' ? 'Trên tàu' : 'Yêu cầu cũ'],
      ['Quyền lợi trong gói', request.fareBenefitSnapshotId ? 'Đã liên kết quyền lợi gói du thuyền' : 'Chưa ghi nhận quyền lợi gói du thuyền'],
      ['Đã phục vụ', request.fulfilledQuantity == null ? 'Chưa ghi nhận' : `${request.fulfilledQuantity}${request.fulfillmentUnitCode ? ` ${formatUnitCode(request.fulfillmentUnitCode)}` : ''}`],
      ['Định mức tại thời điểm yêu cầu', request.usagePolicySnapshot ? `${serviceUsagePolicyLabels[request.usagePolicySnapshot]}${request.usageLimitSnapshot == null ? '' : ` · ${request.usageLimitSnapshot}`}${request.usageTimeZoneSnapshot ? ` · ${request.usageTimeZoneSnapshot}` : ''}` : 'Chưa ghi nhận'],
      ['Đặt theo lịch', request.scheduleId ? 'Đã chọn khung giờ khi đặt' : 'Không có khung giờ liên kết'],
      ['Yêu cầu lúc', catalogTime(request.requestTime)], ['Hoàn thành lúc', catalogTime(request.completedAt)],
      ['Phân công', request.assignedUserId ? 'Đã phân công nhân viên' : 'Chưa phân công'], ['Ghi chú', request.note || 'Không có ghi chú'],
    ]} /><ButtonLink tone="secondary" to={'/asm/catalog/services/' + request.serviceId}>Xem dịch vụ được yêu cầu</ButtonLink>{!request.bookingPassengerId && <Notice title="Chưa liên kết hành khách của đặt chỗ">Yêu cầu hiện chưa có liên kết hành khách thuộc đặt chỗ.</Notice>}</Panel></>}
  </CatalogFrame>
}
