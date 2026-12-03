import { EditorLayout } from '@/shared/ui'
import { PermissionLink as Link } from '@/shared/ui'
import { TechnicalDetails, RecordFacts } from '@/shared/ui'
import { useCallback, useState, type FormEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Button, ButtonLink, CollectionSummary, DataTable, Empty, Field, ListFilters, Loading, Notice, PageHeader, Panel, Tabs } from '@/shared/ui'
import { tourGroupApi } from '../api/tour-group-api'
import { listExcursionOptions } from '../api/group-context-api'
import { GroupCapacity } from '../components/GroupCapacity'
import { GroupControls } from '../components/GroupControls'
import { GroupForm } from '../components/GroupForm'
import { GroupPassengers, type PassengerReceipt } from '../components/GroupPassengers'
import { GroupBadge, TourError, TourLayout } from '../components/TourUI'
import styles from '../components/TourGroups.module.css'
import { useTourMutation, useTourResource } from '../hooks/useTourResource'
import { canPrepareGroup, displayTime, groupStatuses, groupStatusLabels, isUuid, type GroupRequest, type TourGroup } from '../model/tour-group'

const root = '/asm/catalog/tour-groups'
export function TourGroupListPage() {
  const access = useSessionAccess()
  const onboard = access.roles.includes('ONBOARD_STAFF') && !access.roles.some(role=>!['ONBOARD_STAFF','PASSENGER'].includes(role))
  const canLookup = access.has('EXCURSION_READ') && !onboard
  const excursions = useReadQuery<{shoreExcursionId:string;excursionName:string}[]>(`group-filter-excursions:${access.userId}:${canLookup}:${onboard}`, useCallback(async signal=>canLookup?listExcursionOptions(signal):onboard?[...new Map((await tourGroupApi.list({},signal)).map(group=>[group.shoreExcursionId,{shoreExcursionId:group.shoreExcursionId,excursionName:group.excursionName}])).values()]:[],[canLookup,onboard]))
  const [search, setSearch] = useSearchParams()
  const keyword = search.get('q')?.trim() || ''
  const excursionId = search.get('excursionId')?.trim() || undefined, guideId = search.get('guideId')?.trim() || undefined, rawStatus = search.get('status') || undefined
  const load = useCallback((signal: AbortSignal) => {
    const status = groupStatuses.find((item) => item === rawStatus)
    if ((rawStatus && !status) || (excursionId && !isUuid(excursionId)) || (guideId && !isUuid(guideId))) throw new ApiError('Bộ lọc chưa hợp lệ. Vui lòng chọn lại giá trị trong danh sách.', 0)
    return tourGroupApi.list({ excursionId, guideId, status }, signal)
  }, [excursionId, guideId, rawStatus])
  const query = useTourResource(load)
  const excursionOptions = excursions.data
  const normalizedKeyword = keyword.toLocaleLowerCase('vi')
  const visibleGroups = (query.data ?? []).filter(group =>
    !normalizedKeyword || [group.groupCode, group.excursionName, group.guideName ?? '']
      .some(value => value.toLocaleLowerCase('vi').includes(normalizedKeyword)),
  )
  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget), next = new URLSearchParams()
    for (const key of ['q', 'excursionId', 'guideId', 'status']) { const value = String(form.get(key) ?? '').trim(); if (value) next.set(key, value) }
    setSearch(next)
  }
  return <TourLayout>
    <PageHeader title={onboard?"Nhóm khách được giao":"Nhóm khách"} actions={access.canDo("TOUR_GROUP_CREATE") && <ButtonLink to={`${root}/new${excursionId ? `?excursionId=${encodeURIComponent(excursionId)}` : ''}`}>Tạo nhóm tour</ButtonLink>} />
    <CollectionSummary count={query.loading || query.error ? null : visibleGroups.length} filtered={Boolean(keyword || excursionId || guideId || rawStatus)} label="Nhóm tour" scope="Kết quả trả về theo bộ lọc" />
    <section className={styles.listWorkspace} aria-label="Tra cứu nhóm tour"><ListFilters key={search.toString()} label="Bộ lọc nhóm tour" onSubmit={filter} actions={<><Button type="submit" tone="secondary">Lọc nhóm</Button>{(keyword||excursionId||guideId||rawStatus)&&<Button tone="secondary" onClick={()=>setSearch({})}>Xóa bộ lọc</Button>}<Button tone="text" onClick={query.reload}>Tải lại</Button></>}>
      <Field htmlFor="group-search" label="Mã nhóm, tour hoặc hướng dẫn viên"><input id="group-search" name="q" type="search" defaultValue={keyword}/></Field>
      <Field htmlFor="group-excursion" label="Tour trên bờ"><select id="group-excursion" key={`${excursionId}:${excursionOptions?.length}`} name="excursionId" defaultValue={excursionId} disabled={excursions.loading||Boolean(excursions.error)}><option value="">Tất cả tour</option>{excursionOptions?.map(item=><option key={item.shoreExcursionId} value={item.shoreExcursionId}>{item.excursionName}</option>)}</select></Field>
      <Field htmlFor="group-status" label="Trạng thái nhóm"><select id="group-status" name="status" defaultValue={rawStatus??''}><option value="">Tất cả</option>{groupStatuses.map(value=><option key={value} value={value}>{groupStatusLabels[value]}</option>)}</select></Field>
      {guideId&&<input type="hidden" name="guideId" value={guideId}/>}
    </ListFilters>{guideId&&<p className={styles.text}>Đang lọc theo hướng dẫn viên từ liên kết.</p>}</section>
    {excursions.error && !query.error && <Notice title="Không tải được danh mục chuyến tham quan" tone="warning">{excursions.error.message}<Button onClick={excursions.retry}>Thử lại</Button></Notice>}
    {query.loading ? <Loading label="Đang tải nhóm tour…" /> : query.error != null ? <TourError title={onboard?"Không tải được nhóm khách được giao":"Không tải được nhóm khách"} error={query.error} onRetry={query.reload} /> : query.data && <section className={styles.listWorkspace} aria-label="Nhóm tour">
      {!visibleGroups.length ? <Empty title={keyword||excursionId||guideId||rawStatus?'Không có nhóm tour phù hợp bộ lọc':'Chưa có nhóm tour'}/> : <DataTable label="Danh sách nhóm tour" numericColumns={[3, 4]} headers={['Mã nhóm', 'Chuyến tham quan', 'Hướng dẫn viên', 'Đã phân công / tối đa', 'Chỗ còn lại', 'Trạng thái']}>
        {[...visibleGroups].sort((a, b) => (Date.parse(b.plannedDepartureTime ?? '') || 0) - (Date.parse(a.plannedDepartureTime ?? '') || 0) || b.groupCode.localeCompare(a.groupCode, 'vi', { numeric: true })).map((group) => <tr key={group.tourGroupId}><td><Link className={styles.link} to={`${root}/${group.tourGroupId}`}>{group.groupCode}</Link></td><td>{group.excursionName}</td><td className={styles.text}>{group.guideId ? (group.guideName || 'Đã phân công · chưa có tên') : 'Chưa phân công'}</td><td data-numeric>{group.assignedPassengers} / {group.maximumCapacity}</td><td data-numeric>{group.availableCapacity}</td><td><GroupBadge status={group.status} /></td></tr>)}
      </DataTable>}
    </section>}
  </TourLayout>
}
type GroupDetailTab = 'overview' | 'passengers' | 'participation'

export function TourGroupDetailPage() {
  const { groupId = '' } = useParams()
  return <GroupDetail key={groupId} id={groupId} />
}
function GroupDetail({ id }: { id: string }) {
  const access = useSessionAccess()
  const [search] = useSearchParams()
  const rawReturnTo = search.get('returnTo')?.trim() ?? ''
  const safeReturnTo =
    rawReturnTo.startsWith('/asm/catalog/excursions/')
    || rawReturnTo.startsWith('/asm/programs/')
    || rawReturnTo.startsWith('/onboard-staff/excursions/')
    || rawReturnTo.startsWith('/admin/shore-excursions/')
      ? rawReturnTo
      : ''
  const load = useCallback((signal: AbortSignal) => tourGroupApi.get(id, signal), [id])
  const query = useTourResource(load), group = query.data
  const [receipt, setReceipt] = useState<PassengerReceipt | null>(null)
  const [activeTab, setActiveTab] = useState<GroupDetailTab>('overview')
  const isAsmOnly = access.roles.includes('ACTIVITY_SERVICE_MANAGER')
    && !access.roles.includes('ONBOARD_STAFF')
    && !access.roles.includes('POS_STAFF')
  const backUrl = safeReturnTo || (group ? `/asm/catalog/excursions/${encodeURIComponent(group.shoreExcursionId)}?tab=groups` : root)
  return <TourLayout><Link className={styles.link} to={backUrl}>{group || safeReturnTo ? '← Nhóm khách của tour' : '← Nhóm tour'}</Link>
    {receipt && <Notice title="Đã cập nhật phân công"><p>{receipt.message}</p>{receipt.targetId && <Link className={styles.link} to={`${root}/${receipt.targetId}`}>Xem nhóm đích {receipt.targetCode}</Link>}</Notice>}
    {query.loading ? <Loading label="Đang tải chi tiết nhóm…" /> : query.error != null ? <TourError error={query.error} onRetry={query.reload} /> : group && <>
      <PageHeader title={`Nhóm ${group.groupCode}`} description={group.excursionName} actions={<div className={styles.detailToolbar}>
        <GroupBadge status={group.status} />
        <GroupControls group={group} onRefresh={query.reload} hidePassengerActions>
          <ButtonLink tone="secondary" to={`/asm/catalog/excursions/${group.shoreExcursionId}`}>Tour trên bờ</ButtonLink>
          {canPrepareGroup(group.status) && access.canDo('TOUR_GROUP_UPDATE') && <ButtonLink tone="secondary" to={`${root}/${id}/edit`}>Chỉnh sửa</ButtonLink>}
          <Button tone="secondary" onClick={query.reload}>Tải lại</Button>
        </GroupControls>
      </div>} />
      <Tabs
        id="tour-group-detail-tabs"
        label="Chi tiết nhóm khách"
        value={activeTab}
        onChange={setActiveTab}
        items={[
          { key: 'overview', label: 'Tổng quan' },
          { key: 'passengers', label: `Phân bổ hành khách (${group.assignedPassengers}/${group.maximumCapacity})` },
          { key: 'participation', label: 'Điểm danh & tiến độ tham gia' },
        ]}
      />
      {activeTab === 'overview' && (
        <div className={styles.detailOverview}><GroupFacts group={group} /><GroupCapacity group={group} /></div>
      )}
      {activeTab === 'passengers' && (
        <GroupPassengers mode="allocation" group={group} onChanged={(result) => { setReceipt(result); query.reload() }} />
      )}
      {activeTab === 'participation' && (
        <GroupPassengers mode="participation" readOnlyAttendance={isAsmOnly} group={group} onChanged={(result) => { setReceipt(result); query.reload() }} />
      )}
    </>}
  </TourLayout>
}
function GroupFacts({ group }: { group: TourGroup }) {
  const facts: [string, string][] = [
    ['Tour trên bờ', group.excursionName], ['Hướng dẫn viên', group.guideId ? (group.guideName || 'Đã phân công') : 'Chưa phân công'], ['Phương tiện', group.vehicleId ? 'Đã phân công' : 'Chưa đặt'],
    ['Điểm tập trung', group.meetingPoint ?? 'Chưa đặt'], ['Giờ tập trung', displayTime(group.assemblyTime)], ['Khởi hành dự kiến', displayTime(group.plannedDepartureTime)],
    ['Trở về dự kiến', displayTime(group.plannedReturnTime)], ['Khởi hành thực tế', displayTime(group.actualDepartureTime)], ['Trở về thực tế', displayTime(group.actualReturnTime)],
    ...(group.notes ? [['Ghi chú', group.notes] as [string, string]] : []),
  ]
  return <Panel><RecordFacts entries={facts} /><TechnicalDetails entries={[["Nhóm khách", group.tourGroupId], ["Tour trên bờ", group.shoreExcursionId], ["Hướng dẫn viên", group.guideId], ["Phương tiện", group.vehicleId]]} /></Panel>
}
export function TourGroupFormPage() {
  const { groupId } = useParams()
  const [search] = useSearchParams()
  const excursionId = search.get('excursionId')?.trim() ?? ''
  const rawReturnTo = search.get('returnTo')?.trim() ?? ''
  const safeReturnTo =
    rawReturnTo.startsWith('/asm/catalog/excursions/')
    || rawReturnTo.startsWith('/asm/programs/')
    || rawReturnTo.startsWith('/onboard-staff/excursions/')
    || rawReturnTo.startsWith('/admin/shore-excursions/')
      ? rawReturnTo
      : ''
  const back = groupId ? `${root}/${groupId}` : safeReturnTo || (isUuid(excursionId) ? `/asm/catalog/excursions/${encodeURIComponent(excursionId)}?tab=groups` : root)
  return <TourLayout><Link className={styles.link} to={back}>← {groupId ? 'Chi tiết nhóm' : 'Nhóm tour'}</Link><PageHeader title={groupId ? 'Chỉnh sửa nhóm tour' : 'Tạo nhóm tour'}  />{groupId ? <EditGroup key={groupId} id={groupId} cancelTo={back} /> : <SaveGroup key={excursionId} initialExcursionId={excursionId} cancelTo={back} />}</TourLayout>
}
function EditGroup({ id, cancelTo }: { id: string; cancelTo?: string }) {
  const load = useCallback((signal: AbortSignal) => tourGroupApi.get(id, signal), [id])
  const query = useTourResource(load)
  if (query.loading) return <Loading label="Đang tải biểu mẫu…" />
  if (query.error != null) return <TourError error={query.error} onRetry={query.reload} />
  if (!query.data) return null
  if (!canPrepareGroup(query.data.status)) return <Notice title="Không thể chỉnh sửa">Nhóm đang ở trạng thái {groupStatusLabels[query.data.status]}. Chỉ có thể chỉnh sửa nhóm đang lên kế hoạch. <Link to={`${root}/${id}`}>Xem chi tiết</Link></Notice>
  return <SaveGroup initial={query.data} cancelTo={cancelTo} />
}
function SaveGroup({ initial, initialExcursionId, cancelTo }: { initial?: TourGroup; initialExcursionId?: string; cancelTo?: string }) {
  const access = useSessionAccess()
  const navigate = useNavigate(), mutation = useTourMutation()
  async function save(request: GroupRequest, allowLeave: () => void) {
    if (!access.canDo(initial ? 'TOUR_GROUP_UPDATE' : 'TOUR_GROUP_CREATE')) return
    const result = await mutation.run((signal) => initial ? tourGroupApi.update(initial.tourGroupId, request, signal) : tourGroupApi.create(request, signal))
    if (result.ok) { allowLeave(); navigate(`${root}/${result.value.tourGroupId}`) }
  }
  return <EditorLayout ><Panel title="Thông tin nhóm tour">{mutation.error != null && <TourError error={mutation.error} />}<GroupForm initial={initial} initialExcursionId={initialExcursionId} cancelTo={cancelTo} busy={mutation.busy} onSave={save} /></Panel></EditorLayout>
}
