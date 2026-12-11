import { coordinatorId, coordinatorName, supplierCoverageLabel } from '../model/tour-group'
import { EditorLayout } from '@/shared/ui'
import { PermissionLink as Link } from '@/shared/ui'
import { TechnicalDetails, RecordFacts } from '@/shared/ui'
import { useCallback, useState, type FormEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { ApiError } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Button, ButtonLink, CollectionSummary, DataTable, Empty, Field, ListFilters, Loading, Notice, PageHeader, Panel, Tabs } from '@/shared/ui'
import { tourGroupApi } from '../api/tour-group-api'
import { routes } from '@/shared/routing'
import { programResourceReturn } from '@/shared/lib/cruise-context'
import { GroupCapacity } from '../components/GroupCapacity'
import { GroupControls } from '../components/GroupControls'
import { GroupForm } from '../components/GroupForm'
import { GroupPassengers, type PassengerReceipt } from '../components/GroupPassengers'
import { GroupBadge, TourError, TourLayout } from '../components/TourUI'
import styles from '../components/TourGroups.module.css'
import { useTourMutation, useTourResource } from '../hooks/useTourResource'
import { canPrepareGroup, displayTime, groupStatuses, groupStatusLabels, isUuid, type GroupRequest, type TourGroup } from '../model/tour-group'

function useGroupNavigation() {
  const { cruiseId = '', excursionId = '' } = useParams()
  const [search] = useSearchParams()
  const query = Object.fromEntries(search.entries())
  const root = routes.asm.programs.groups(cruiseId, excursionId)
  return {
    cruiseId, excursionId, root,
    detail: (id: string) => routes.asm.programs.groupDetail(cruiseId, excursionId, id, query),
    edit: (id: string) => routes.asm.programs.groupEdit(cruiseId, excursionId, id, query),
    create: routes.asm.programs.groupNew(cruiseId, excursionId, query),
    excursion: routes.asm.programs.excursion(cruiseId, excursionId, { ...query, tab: 'groups' }),
  }
}
export function TourGroupListPage() {
  const access = useSessionAccess()
  const nav = useGroupNavigation()
  const [search, setSearch] = useSearchParams()
  const keyword = search.get('q')?.trim() || ''
  const rawStatus = search.get('status') || undefined
  const load = useCallback((signal: AbortSignal) => {
    const status = groupStatuses.find(item => item === rawStatus)
    if (!isUuid(nav.excursionId) || rawStatus && !status) throw new ApiError('Bộ lọc chưa hợp lệ.', 0)
    return tourGroupApi.list({ excursionId: nav.excursionId, status }, signal)
  }, [nav.excursionId, rawStatus])
  const query = useTourResource(load)
  const visibleGroups = (query.data ?? []).filter(group => !keyword || [group.groupCode, coordinatorName(group) ?? ''].some(value => value.toLocaleLowerCase('vi').includes(keyword.toLocaleLowerCase('vi'))))
  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget), next = new URLSearchParams(search)
    for (const key of ['q', 'status']) { const value = String(form.get(key) ?? '').trim(); if (value) next.set(key, value); else next.delete(key) }
    setSearch(next)
  }
  return <TourLayout>
    <PageHeader title="Nhóm khách" breadcrumbItems={[{ label: 'Quản lý chương trình', to: routes.asm.programs.detail(nav.cruiseId) }, { label: 'Tour trên bờ', to: nav.excursion }]} actions={access.canDo('TOUR_GROUP_CREATE') && <ButtonLink to={nav.create}>Tạo nhóm khách</ButtonLink>} />
    <CollectionSummary count={query.loading || query.error ? null : visibleGroups.length} filtered={Boolean(keyword || rawStatus)} label="Nhóm khách" />
    <ListFilters key={search.toString()} label="Bộ lọc nhóm khách" onSubmit={filter} actions={<><Button type="submit" tone="secondary">Lọc</Button><Button tone="text" onClick={query.reload}>Tải lại</Button></>}>
      <Field htmlFor="group-search" label="Mã nhóm hoặc điều phối viên"><input id="group-search" name="q" type="search" defaultValue={keyword}/></Field>
      <Field htmlFor="group-status" label="Trạng thái"><select id="group-status" name="status" defaultValue={rawStatus ?? ''}><option value="">Tất cả</option>{groupStatuses.map(value => <option key={value} value={value}>{groupStatusLabels[value]}</option>)}</select></Field>
    </ListFilters>
    {query.loading ? <Loading label="Đang tải nhóm khách…" /> : query.error ? <TourError error={query.error} onRetry={query.reload} /> : !visibleGroups.length ? <Empty title="Chưa có nhóm khách phù hợp"/> : <DataTable label="Nhóm khách trong tour" numericColumns={[2]} headers={['Mã nhóm', 'Điều phối viên nội bộ', 'Đã phân bổ / Sức chứa', 'Trạng thái']}>
      {visibleGroups.map(group => <tr key={group.tourGroupId}><td><Link to={nav.detail(group.tourGroupId)}>{group.groupCode}</Link></td><td>{coordinatorName(group) || 'Chưa phân công'}</td><td data-numeric>{group.assignedPassengers} / {group.maximumCapacity}</td><td><GroupBadge status={group.status}/></td></tr>)}
    </DataTable>}
  </TourLayout>
}

type GroupDetailTab = 'overview' | 'passengers' | 'participation'

export function TourGroupDetailPage() {
  const { groupId = '' } = useParams()
  return <GroupDetail key={groupId} id={groupId} />
}
function GroupDetail({ id }: { id: string }) {
  const access = useSessionAccess()
  const nav = useGroupNavigation()
  const [search] = useSearchParams()
  const rawReturnTo = search.get('returnTo')?.trim() ?? ''
  const safeReturnTo = programResourceReturn(rawReturnTo, nav.cruiseId, nav.excursionId)
  const load = useCallback((signal: AbortSignal) => tourGroupApi.get(id, signal), [id])
  const query = useTourResource(load), group = query.data
  const [receipt, setReceipt] = useState<PassengerReceipt | null>(null)
  const [activeTab, setActiveTab] = useState<GroupDetailTab>('overview')
  const backUrl = safeReturnTo || nav.excursion
  return <TourLayout><Link className={styles.link} to={backUrl}>{group || safeReturnTo ? '← Nhóm khách của tour' : '← Nhóm tour'}</Link>
    {receipt && <Notice title="Đã cập nhật phân công"><p>{receipt.message}</p>{receipt.targetId && <Link className={styles.link} to={nav.detail(receipt.targetId)}>Xem nhóm đích {receipt.targetCode}</Link>}</Notice>}
    {query.loading ? <Loading label="Đang tải chi tiết nhóm…" /> : query.error != null ? <TourError error={query.error} onRetry={query.reload} /> : group && <>
      <PageHeader title={`Nhóm ${group.groupCode}`} description={group.excursionName} breadcrumbItems={[{ label: 'Quản lý chương trình', to: routes.asm.programs.detail(nav.cruiseId) }, { label: 'Nhóm khách của tour', to: nav.excursion }]} actions={<div className={styles.detailToolbar}>
        <GroupBadge status={group.status} />
        <GroupControls group={group} onRefresh={query.reload} hidePassengerActions>
          <ButtonLink tone="secondary" to={nav.excursion}>Tour trên bờ</ButtonLink>
          {canPrepareGroup(group.status) && access.canDo('TOUR_GROUP_UPDATE') && <ButtonLink tone="secondary" to={nav.edit(id)}>Chỉnh sửa</ButtonLink>}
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
          { key: 'participation', label: 'Tiến độ tham gia' },
        ]}
      />
      {activeTab === 'overview' && (
        <div className={styles.detailOverview}><GroupFacts group={group} /><GroupCapacity group={group} /></div>
      )}
      {activeTab === 'passengers' && (
        <GroupPassengers mode="allocation" group={group} onChanged={(result) => { setReceipt(result); query.reload() }} />
      )}
      {activeTab === 'participation' && (
        <GroupPassengers mode="participation" readOnlyAttendance group={group} onChanged={(result) => { setReceipt(result); query.reload() }} />
      )}
    </>}
  </TourLayout>
}
function GroupFacts({ group }: { group: TourGroup }) {
  const facts: [string, string][] = [
    ...(group.guideId ? [['Hướng dẫn viên lưu trữ', group.guideName || 'Có bản ghi lịch sử'] as [string, string]] : []),
    ['Tour trên bờ', group.excursionName], ['Hướng dẫn viên nhà cung cấp', group.guideName || group.supplierGuideReference || 'Chưa có thông tin'], ['Nguồn cung tour', supplierCoverageLabel(group)], ['Điều phối viên nội bộ', coordinatorId(group) ? (coordinatorName(group) || 'Đã phân công') : 'Chưa phân công'], ['Phương tiện', group.vehicleId ? 'Đã phân công' : 'Chưa đặt'],
    ['Điểm tập trung', group.meetingPoint ?? 'Chưa đặt'], ['Giờ tập trung', displayTime(group.assemblyTime)], ['Khởi hành dự kiến', displayTime(group.plannedDepartureTime)],
    ['Trở về dự kiến', displayTime(group.plannedReturnTime)], ['Khởi hành thực tế', displayTime(group.actualDepartureTime)], ['Trở về thực tế', displayTime(group.actualReturnTime)],
    ...(group.notes ? [['Ghi chú', group.notes] as [string, string]] : []),
  ]
  return <Panel><RecordFacts entries={facts} /><TechnicalDetails entries={[["Nhóm khách", group.tourGroupId], ["Tour trên bờ", group.shoreExcursionId], ["Điều phối viên nội bộ", coordinatorId(group)], ["Phương tiện", group.vehicleId]]} /></Panel>
}
export function TourGroupFormPage() {
  const nav = useGroupNavigation()
  const { groupId } = useParams()
  const [search] = useSearchParams()
  const excursionId = nav.excursionId
  const rawReturnTo = search.get('returnTo')?.trim() ?? ''
  const safeReturnTo = programResourceReturn(rawReturnTo, nav.cruiseId, nav.excursionId)
  const back = groupId ? nav.detail(groupId) : safeReturnTo || nav.excursion
  return <TourLayout><Link className={styles.link} to={back}>← {groupId ? 'Chi tiết nhóm' : 'Nhóm tour'}</Link><PageHeader title={groupId ? 'Chỉnh sửa nhóm tour' : 'Tạo nhóm tour'}  />{groupId ? <EditGroup key={groupId} id={groupId} cancelTo={back} /> : <SaveGroup key={excursionId} initialExcursionId={excursionId} cancelTo={back} />}</TourLayout>
}
function EditGroup({ id, cancelTo }: { id: string; cancelTo?: string }) {
  const nav = useGroupNavigation()
  const load = useCallback((signal: AbortSignal) => tourGroupApi.get(id, signal), [id])
  const query = useTourResource(load)
  if (query.loading) return <Loading label="Đang tải biểu mẫu…" />
  if (query.error != null) return <TourError error={query.error} onRetry={query.reload} />
  if (!query.data) return null
  if (!canPrepareGroup(query.data.status)) return <Notice title="Không thể chỉnh sửa">Nhóm đang ở trạng thái {groupStatusLabels[query.data.status]}. Chỉ có thể chỉnh sửa nhóm đang lên kế hoạch. <Link to={nav.detail(id)}>Xem chi tiết</Link></Notice>
  return <SaveGroup initial={query.data} cancelTo={cancelTo} />
}
function SaveGroup({ initial, initialExcursionId, cancelTo }: { initial?: TourGroup; initialExcursionId?: string; cancelTo?: string }) {
  const access = useSessionAccess()
  const nav = useGroupNavigation()
  const navigate = useNavigate(), mutation = useTourMutation()
  async function save(request: GroupRequest, allowLeave: () => void) {
    if (!access.canDo(initial ? 'TOUR_GROUP_UPDATE' : 'TOUR_GROUP_CREATE') || request.shoreExcursionId !== nav.excursionId) return
    const result = await mutation.run(async signal => {
      const saved = initial ? await tourGroupApi.update(initial.tourGroupId, request, signal) : await tourGroupApi.create(request, signal)
      if (saved.shoreExcursionId !== nav.excursionId || initial && saved.tourGroupId !== initial.tourGroupId) throw new ApiError('Phản hồi chưa xác nhận đúng nhóm của tour. Đối chiếu trước khi gửi tiếp.', 502)
      return saved
    })
    if (result.ok) { allowLeave(); navigate(nav.detail(result.value.tourGroupId)) }
  }
  return <EditorLayout ><Panel title="Thông tin nhóm tour">{mutation.error != null && <TourError error={mutation.error} />}<GroupForm initial={initial} initialExcursionId={nav.excursionId || initialExcursionId} cancelTo={cancelTo} busy={mutation.busy} onSave={save} /></Panel></EditorLayout>
}
