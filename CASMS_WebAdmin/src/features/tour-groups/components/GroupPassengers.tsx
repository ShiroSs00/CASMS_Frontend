import { PermissionLink as Link } from '@/shared/ui'
import { TechnicalDetails } from '@/shared/ui'
import { useCallback, useState } from 'react'

import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Panel } from '@/shared/ui'
import { checkPassengerAssignment, groupPassengerApi, performPassengerAction } from '../api/group-passenger-api'
import { tourGroupApi } from '../api/tour-group-api'
import { useTourMutation, useTourResource } from '../hooks/useTourResource'
import { assignmentLabels, canAssignPassenger, passengerActionLabels, passengerActions, type GroupPassenger, type PassengerAction } from '../model/group-passenger'
import { displayTime, isUuid, type TourGroup } from '../model/tour-group'
import { TourError } from './TourUI'
import styles from './TourGroups.module.css'

type Selection = { action: PassengerAction; assignment: GroupPassenger } | { action: 'assign' }
export type PassengerReceipt = { message: string; targetId?: string; targetCode?: string }
const permission = (action: PassengerAction | 'assign') => action === 'assign' ? 'TOUR_GROUP_PASSENGER_ASSIGN' : action === 'move' ? 'TOUR_GROUP_PASSENGER_MOVE' : action === 'remove' ? 'TOUR_GROUP_PASSENGER_REMOVE' : 'TOUR_GROUP_PASSENGER_ATTENDANCE'

type PassengerViewMode = 'all' | 'allocation' | 'participation'

export function GroupPassengers({
  group,
  onChanged,
  mode = 'all',
  readOnlyAttendance = false,
}: {
  group: TourGroup
  onChanged: (receipt: PassengerReceipt) => void
  mode?: PassengerViewMode
  readOnlyAttendance?: boolean
}) {
  const access = useSessionAccess()
  const load = useCallback((signal: AbortSignal) => groupPassengerApi.list(group.tourGroupId, signal), [group.tourGroupId])
  const query = useTourResource(load), mutation = useTourMutation()
  const [selection, setSelection] = useState<Selection | null>(null), [idValue, setIdValue] = useState('')
  const action = selection?.action
  const loadOptions = useCallback(async (signal: AbortSignal) => action === 'assign' ? (await groupPassengerApi.eligible(group.tourGroupId, signal)).map(row => ({ id: row.passengerId, label: row.fullName })) : action === 'move' ? (await tourGroupApi.list({ excursionId: group.shoreExcursionId }, signal)).filter(target => target.tourGroupId !== group.tourGroupId && ['PLANNED', 'ASSEMBLING'].includes(target.status) && target.availableCapacity > 0).map(target => ({ id: target.tourGroupId, label: `${target.groupCode} · ${target.availableCapacity} chỗ trống` })) : [], [action, group.tourGroupId, group.shoreExcursionId])
  const options = useReadQuery(`passenger-options:${group.tourGroupId}:${action}`, loadOptions)
  const needsId = selection?.action === 'move' || selection?.action === 'assign'
  function open(next: Selection) { if (!access.canDo(permission(next.action))) return; mutation.clearError(); setIdValue(''); setSelection(next) }
  async function execute() {
    if (!selection || !access.canDo(permission(selection.action)) || (needsId && !options.data?.some(row => row.id === idValue))) return
    const result = await mutation.run(async (signal) => {
      if (selection.action === 'assign') {
        const current = await tourGroupApi.get(group.tourGroupId, signal)
        await checkPassengerAssignment(current, idValue.trim(), signal)
        return groupPassengerApi.assign(current.tourGroupId, idValue.trim(), signal)
      }
      return performPassengerAction(group.tourGroupId, selection.assignment.tourGroupPassengerId, selection.action, idValue.trim(), signal)
    })
    if (!result.ok) return
    onChanged({
      message: selection.action === 'assign' ? 'Đã thêm hành khách vào nhóm.' : selection.action === 'move' ? 'Đã chuyển hành khách sang nhóm đích; phân công cũ được lưu với trạng thái đã hủy.' : selection.action === 'remove' ? 'Đã gỡ phân công hành khách.' : selection.action === 'departure' ? 'Đã ghi nhận điểm danh khởi hành.' : 'Đã ghi nhận hành khách trở về.',
      ...(selection.action === 'move' ? { targetId: result.value.tourGroupId, targetCode: result.value.groupCode } : {}),
    })
  }
  const participationSummary = query.data
    ? {
        unattended: query.data.filter(row => row.assignmentStatus === 'ASSIGNED').length,
        departed: query.data.filter(row => row.assignmentStatus === 'CHECKED_IN').length,
        returned: query.data.filter(row => row.assignmentStatus === 'COMPLETED').length,
        unreturned: query.data.filter(row => row.assignmentStatus === 'ASSIGNED' || row.assignmentStatus === 'CHECKED_IN').length,
      }
    : null
  const panelTitle =
    mode === 'allocation'
      ? 'Phân bổ hành khách'
      : mode === 'participation'
        ? (readOnlyAttendance ? 'Tiến độ tham gia (Giám sát)' : 'Điểm danh & tiến độ tham gia')
        : 'Hành khách trong nhóm'
  return <Panel title={panelTitle}>
    <p>Nhóm {group.groupCode}. Sức chứa: {group.assignedPassengers} / {group.maximumCapacity}; còn {group.availableCapacity} chỗ.</p>
    {mode !== 'participation' && (
      <p>Thêm và chuyển nhóm cần đăng ký đã xác nhận, chuyến tham quan đang mở và nhóm đích còn chỗ. Hệ thống kiểm tra lại trước khi lưu.</p>
    )}
    {mode === 'participation' && participationSummary && (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBlock: '8px 12px' }}>
        <Badge label={`Chưa điểm danh: ${participationSummary.unattended}`} tone="warning" />
        <Badge label={`Đã điểm danh khởi hành: ${participationSummary.departed}`} tone="info" />
        <Badge label={`Đã xác nhận trở về: ${participationSummary.returned}`} tone="success" />
        <Badge label={`Chưa xác nhận trở về: ${participationSummary.unreturned}`} tone="neutral" />
      </div>
    )}
    <div className={styles.actions}>
      {mode !== 'participation' && canAssignPassenger(group.status) && (access.canDo('TOUR_GROUP_PASSENGER_ASSIGN') ? <Button disabled={mutation.busy || !access.canDo('TOUR_GROUP_PASSENGER_ASSIGN') || group.availableCapacity === 0} onClick={() => open({ action: 'assign' })}>Thêm hành khách</Button> : null)}
      <Button tone="secondary" disabled={mutation.busy || query.loading} onClick={query.reload}>Tải lại hành khách</Button>
    </div>
    {query.loading ? <Loading label="Đang tải phân công hành khách…" /> : query.error != null ? <TourError error={query.error} onRetry={query.reload} /> : query.data && <PassengerRoster group={group} rows={query.data} busy={mutation.busy} mode={mode} readOnlyAttendance={readOnlyAttendance} onAction={(action, assignment) => open({ action, assignment })} />}
    {selection && access.canDo(permission(selection.action)) && <Modal title={selection.action === 'assign' ? 'Thêm hành khách' : passengerActionLabels[selection.action]} busy={mutation.busy} onClose={() => setSelection(null)} footer={<div className={styles.actions}><Button tone="secondary" disabled={mutation.busy} onClick={() => setSelection(null)} data-overlay-dismiss>Quay lại</Button>{access.canDo(permission(selection.action)) && <Button tone={selection.action === 'remove' ? 'danger' : 'primary'} disabled={mutation.busy || !access.canDo(permission(selection.action)) || (needsId && (options.loading || Boolean(options.error) || !isUuid(idValue.trim())))} onClick={() => void execute()}>{mutation.busy ? 'Đang kiểm tra và xử lý…' : 'Xác nhận'}</Button>}</div>}>
      <p className={styles.text}>Nhóm hiện tại: {group.groupCode}</p>
      {'assignment' in selection && <TechnicalDetails entries={[["Hành khách", selection.assignment.passengerId], ["Phân công", selection.assignment.tourGroupPassengerId]]} />}
      {needsId && <><Field htmlFor="group-passenger-id" label={selection.action === 'move' ? 'Nhóm đích cùng chuyến tham quan *' : 'Hành khách đủ điều kiện *'}><select id="group-passenger-id" disabled={mutation.busy || options.loading || Boolean(options.error)} value={idValue} onChange={event => setIdValue(event.target.value)}><option value="">{selection.action === 'move' ? 'Chọn nhóm đích' : 'Chọn hành khách'}</option>{options.data?.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}</select></Field>{options.loading && <Loading label="Đang tải lựa chọn…" />}{options.error && <TourError error={options.error} onRetry={options.retry} />}{!options.loading && options.data?.length === 0 && <Empty title={selection.action === 'move' ? 'Không có nhóm đích phù hợp' : 'Không có hành khách đủ điều kiện'} />}</>}
      {selection.action === 'move' && <p>Nhóm đích phải khác nhóm hiện tại, thuộc cùng chuyến tham quan, đang lên kế hoạch hoặc tập trung và còn chỗ. Phân công cũ được hủy; hệ thống tạo phân công mới ở nhóm đích.</p>}
      {selection.action === 'remove' && <p>Xác nhận hủy mềm phân công này. Lịch sử phân công được giữ lại.</p>}
      {selection.action === 'departure' && <p>Ghi nhận hành khách đã có mặt khi nhóm đang tập trung. Thao tác này không khởi hành cả nhóm.</p>}
      {selection.action === 'return' && <p>Xác nhận hành khách đã trở về sau khi nhóm khởi hành.</p>}
      {mutation.error != null && <TourError error={mutation.error} />}

    </Modal>}
  </Panel>
}

export function PassengerRoster({
  group,
  rows,
  busy,
  onAction,
  mode = 'all',
  readOnlyAttendance = false,
}: {
  group: TourGroup
  rows: GroupPassenger[]
  busy: boolean
  onAction: (action: PassengerAction, assignment: GroupPassenger) => void
  mode?: PassengerViewMode
  readOnlyAttendance?: boolean
}) {
  const access = useSessionAccess()
  if (!rows.length) return <Empty title="Chưa có phân công hành khách trong nhóm" />
  const hideActionColumn = mode === 'participation' && readOnlyAttendance
  return <DataTable
    label="Hành khách trong nhóm tour"
    headers={hideActionColumn
      ? ['Phân công hành khách', 'Trạng thái', 'Thời gian']
      : ['Phân công hành khách', 'Trạng thái', 'Thời gian', 'Thao tác']}
  >
    {rows.map((assignment, index) => {
      const actions = passengerActions(assignment.assignmentStatus, group.status).filter(action => {
        if (!access.canDo(permission(action))) return false
        if (mode === 'allocation') return action === 'move' || action === 'remove'
        if (mode === 'participation') {
          if (readOnlyAttendance) return false
          return action === 'departure' || action === 'return'
        }
        if (readOnlyAttendance && (action === 'departure' || action === 'return')) return false
        return true
      })
      return <tr key={assignment.tourGroupPassengerId}>
        <td className={styles.text}><strong>{assignment.passengerName??`Hành khách ${index+1}`}</strong><p>{assignment.passengerName?'':'Phản hồi chưa kèm tên hành khách.'}</p><TechnicalDetails entries={[["Hành khách", assignment.passengerId], ["Phân công", assignment.tourGroupPassengerId]]} />{assignment.tourGroupId === group.tourGroupId ? <span>Nhóm {assignment.groupCode}</span> : <Link className={styles.link} to={`/asm/catalog/tour-groups/${assignment.tourGroupId}`}>Nhóm {assignment.groupCode}</Link>}</td>
        <td><Badge label={assignmentLabels[assignment.assignmentStatus]} tone={assignment.assignmentStatus === 'CANCELLED' ? 'error' : assignment.assignmentStatus === 'COMPLETED' ? 'success' : 'neutral'} /></td>
        <td>Phân công: {displayTime(assignment.assignedAt)}<br />Khởi hành: {displayTime(assignment.checkedInAt)}<br />Trở về: {displayTime(assignment.returnedAt)}</td>
        {!hideActionColumn && <td><div className={styles.actions}>{actions.map((action) => (access.canDo(permission(action)) ? <Button key={action} tone={action === 'remove' ? 'danger' : 'secondary'} disabled={busy || !access.canDo(permission(action))} onClick={() => onAction(action, assignment)}>{passengerActionLabels[action]}</Button> : null))}</div>{!actions.length && 'Không có thao tác phù hợp.'}</td>}
      </tr>
    })}
  </DataTable>
}
