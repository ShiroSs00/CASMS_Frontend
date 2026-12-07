import { useRef, useState } from 'react'
import { useSessionAccess } from '@/shared/auth'
import { Button, Field, Modal, Notice, useFormChanges } from '@/shared/ui'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { staffingApi, staffingError, type StaffingAction, type StaffingRequest } from './staffing-api'
import { staffingHrBeforeShip } from './v2-workflow'
import { resetImpactCopy } from './ship-review'

/** CRM uses the permitted summary read; department editors keep their detailed read path. */
export function CoordinatorStaffingActions({ request, disabled, onChanged }: { request: StaffingRequest; disabled: boolean; onChanged: () => void }) {
  const access = useSessionAccess()
  const [target, setTarget] = useState<'CRM_RETURN_HR' | 'CRM_RETURN_SHIP' | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [uncertain, setUncertain] = useState(false)
  const lock = useRef(false)
  const isV3 = request.workflowVersion === 'V3'
  const first = staffingHrBeforeShip(request)
  const choices: ('CRM_RETURN_HR' | 'CRM_RETURN_SHIP')[] = isV3
    ? (['SHIP_REVIEWED', 'PLANNER_CONFIRMED'].includes(request.status) ? ['CRM_RETURN_SHIP'] : [])
    : first
      ? (['SHIP_REVIEWED', 'PLANNER_CONFIRMED'].includes(request.status) ? ['CRM_RETURN_HR', 'CRM_RETURN_SHIP'] : [])
      : request.shipPlanStale || request.status === 'OPS_APPROVED'
        ? ['CRM_RETURN_SHIP']
        : ['HR_SUBMITTED', 'SHIP_CONFIRMED'].includes(request.status)
          ? ['CRM_RETURN_HR']
          : request.status === 'SHIP_REVIEWED'
            ? ['CRM_RETURN_SHIP']
            : []
  const allowed = !disabled && access.canDo('CRUISE_PREPARATION_SUBMIT')
  useFormChanges(Boolean(reason.trim()) || uncertain, busy)

  async function reconcile() {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try {
      const actual = await staffingApi.detail(request.id, new AbortController().signal)
      if (actual.cruiseId !== request.cruiseId) throw new Error('Yêu cầu không khớp chuyến.')
      setUncertain(false)
      setError('Đã tải trạng thái hiện hành. Đối chiếu tiến độ trước khi thao tác tiếp.')
      onChanged()
    } catch (cause) {
      setError(staffingError(cause))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function send() {
    if (!allowed || !target || !choices.includes(target) || lock.current || uncertain || !reason.trim()) return
    lock.current = true
    setBusy(true)
    setError('')
    const action: StaffingAction = target
    const comment = reason.trim()
    const expected = target === 'CRM_RETURN_HR' ? 'SENT_TO_HR' : 'PENDING_SHIP_REVIEW'
    try {
      const saved = await staffingApi.transition(request, action, comment)
      if (saved.cruiseId !== request.cruiseId || saved.id !== request.id || saved.status !== expected || saved.revision !== request.revision + 1) {
        throw new Error('Chưa đối chiếu được kết quả trả bổ sung.')
      }
      setTarget(null)
      setReason('')
      onChanged()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) {
        try {
          const actual = await staffingApi.detail(request.id, new AbortController().signal)
          if (actual.cruiseId === request.cruiseId && actual.status === expected && actual.revision === request.revision + 1 && (actual.returnReason ?? '').trim() === comment) {
            setTarget(null)
            setReason('')
            onChanged()
            return
          }
        } catch { /* Summary read failure remains unresolved, including 403. */ }
      }
      setUncertain(true)
      setError(staffingError(cause))
      onChanged()
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return <>
    {choices.map(action => (
      <Button
        key={action}
        tone="secondary"
        size="compact"
        disabled={!allowed || busy || uncertain}
        onClick={() => { setTarget(action); setError('') }}
      >
        {action === 'CRM_RETURN_HR' ? 'Trả Quản lý nhân sự bổ sung' : 'Trả Quản lý tàu bổ sung'}
      </Button>
    ))}
    {uncertain && (
      <Notice title="Cần đối chiếu trước khi gửi lại" tone="warning">
        <p>{error}</p>
        <Button tone="secondary" busy={busy} onClick={() => void reconcile()}>Đối chiếu yêu cầu hiện hành</Button>
      </Notice>
    )}
    {target && (
      <Modal
        title={target === 'CRM_RETURN_HR' ? 'Trả phương án nhân sự để bổ sung' : 'Trả phương án tàu để bổ sung'}
        dirty={Boolean(reason.trim())}
        busy={busy}
        onClose={() => { if (!busy) setTarget(null) }}
        footer={<>
          <Button tone="secondary" disabled={busy} onClick={() => setTarget(null)}>Hủy</Button>
          <Button disabled={!allowed || uncertain || !choices.includes(target) || !reason.trim()} busy={busy} onClick={() => void send()}>
            {busy ? 'Đang gửi yêu cầu…' : 'Xác nhận trả bổ sung'}
          </Button>
        </>}
      >
        {!allowed && (
          <Notice title="Chưa thể gửi yêu cầu trả bổ sung" tone="warning">
            Cần xác minh quyền phụ trách chuyến và trạng thái dữ liệu mới nhất trước khi xác nhận.
          </Notice>
        )}
        {uncertain && (
          <Notice title="Cần đối chiếu kết quả trước đó" tone="warning">
            Hệ thống đang tạm khóa gửi lại để tránh trùng thao tác. Đối chiếu trạng thái hiện hành trước khi tiếp tục.
          </Notice>
        )}
        <p>
          <strong>Bộ phận tiếp nhận:</strong>{' '}
          {target === 'CRM_RETURN_HR' ? 'Quản lý nhân sự' : 'Quản lý tàu'}
        </p>
        <p>
          {isV3
            ? 'Quản lý tàu sẽ rà soát và xác nhận lại phương án tàu trước khi hồ sơ tiếp tục được trình duyệt.'
            : first
              ? (target === 'CRM_RETURN_HR'
                ? 'Nhân sự cần rà soát lại; phương án tàu cần được xác nhận lại sau đó.'
                : 'Quản lý tàu cần rà soát và xác nhận lại phương án trước khi trình hồ sơ.')
              : resetImpactCopy(request, target) || 'Bộ phận phụ trách cần rà soát và gửi lại phương án theo quy trình hiện hành.'}
        </p>
        <Field htmlFor="crm-staffing-return-reason" label="Nội dung cần bổ sung *">
          <textarea
            id="crm-staffing-return-reason"
            rows={4}
            required
            maxLength={2000}
            value={reason}
            disabled={busy}
            onChange={event => setReason(event.target.value)}
          />
        </Field>
        {error && !uncertain && <Notice title="Chưa trả được phương án" tone="error">{error}</Notice>}
      </Modal>
    )}
  </>
}
