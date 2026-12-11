import { useId, useRef, useState, type FormEvent } from 'react'
import { ApiError } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Button, Field, Modal, Notice } from '@/shared/ui'
import { acquireCrmMutationLock, crmV3StatusLabel } from '../model/crm-v3-workflow'
import {
  canCrmReturnShip,
  LOCKED_CRUISE_PLAN_STATUSES,
  PERMITTED_CRM_RETURN_SHIP_STATUSES,
  validateCrmReturnShipResult,
  type CrmReturnShipIntent,
} from '../model/crm-return-ship'
import { staffingApi, staffingError, type StaffingRequest } from '../staffing/staffing-api'
import styles from './CrmCruiseWorkspace.module.css'

function returnShipErrorText(cause: unknown): string {
  if (cause instanceof ApiError) {
    if (cause.status === 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
    if (cause.status === 403 || cause.code === 'STAFFING_PLANNER_SCOPE_FORBIDDEN') {
      return 'Bạn không còn quyền hoặc không thuộc phạm vi Quản lý lịch trình phụ trách chuyến này.'
    }
    if (cause.status === 409) {
      return staffingError(cause)
    }
    if (cause.status === 422) {
      return staffingError(cause)
    }
  }
  return staffingError(cause)
}

export function CrmReturnShipAction({
  cruiseId,
  request,
  verified,
  canDispatch,
  planStatus,
  onReload,
}: {
  cruiseId: string
  request: StaffingRequest | null
  verified: boolean
  canDispatch: boolean
  planStatus?: string | null
  onReload: () => void
}) {
  const access = useSessionAccess()
  const fieldId = useId()
  const lockRef = useRef(false)
  const [open, setOpen] = useState(false)
  const [openedRevision, setOpenedRevision] = useState<number | null>(null)
  const [reason, setReason] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [submitError, setSubmitError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [pendingIntent, setPendingIntent] = useState<CrmReturnShipIntent | null>(null)
  const [busy, setBusy] = useState(false)
  const [reconciling, setReconciling] = useState(false)

  const eligible = canCrmReturnShip({ request, cruiseId, verified, canDispatch, planStatus })
  const planLocked = Boolean(
    request
    && request.workflowVersion === 'V3'
    && PERMITTED_CRM_RETURN_SHIP_STATUSES.has(request.status)
    && planStatus
    && LOCKED_CRUISE_PLAN_STATUSES.has(planStatus),
  )
  const revisionDrifted = Boolean(
    open && openedRevision != null && request && request.revision !== openedRevision,
  )

  function openDialog() {
    if (!eligible || !request || pendingIntent) return
    setOpenedRevision(request.revision)
    setReason('')
    setFieldError('')
    setSubmitError('')
    setOpen(true)
  }

  async function reconcilePending(intent: CrmReturnShipIntent) {
    if (reconciling || lockRef.current) return
    const release = acquireCrmMutationLock(access.userId, cruiseId)
    if (!release) {
      setSubmitError('Đang có thao tác khác xử lý trên hồ sơ chuyến này. Vui lòng chờ hoàn tất rồi đối chiếu lại.')
      return
    }
    setReconciling(true)
    setSubmitError('')
    try {
      const latest = await staffingApi.preparation(cruiseId)
      const latestReq = latest.request
      if (latestReq && validateCrmReturnShipResult(latestReq, intent).ok) {
        setPendingIntent(null)
        setOpen(false)
        setSuccessMessage(
          `Đã xác minh yêu cầu điều chỉnh đã được gửi tới Quản lý tàu. Trạng thái hiện tại: ${crmV3StatusLabel(latestReq.status)}.`,
        )
        onReload()
        return
      }
      if (latestReq && latestReq.id === intent.requestId && latestReq.revision === intent.expectedRevision) {
        setSubmitError('Máy chủ hiện vẫn giữ phiên bản cũ nhưng chưa chứng minh yêu cầu trước đã kết thúc hoàn toàn. Hệ thống tiếp tục giữ khóa để tránh gửi trùng — hãy đối chiếu lại sau vài giây.')
        onReload()
        return
      }
      setSubmitError('Trạng thái yêu cầu trên máy chủ đã chuyển sang bước khác — thao tác trả hồ sơ trước đó chưa được xác nhận áp dụng. Đang tải lại dữ liệu để đối chiếu.')
      setPendingIntent(null)
      onReload()
    } catch (cause) {
      setSubmitError(returnShipErrorText(cause))
      // Keep pendingIntent active when canonical readback fails; never allow blind POST retry.
    } finally {
      release()
      setReconciling(false)
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!eligible || !request || lockRef.current || pendingIntent || revisionDrifted) return
    const trimmed = reason.trim()
    if (!trimmed) {
      setFieldError('Vui lòng nhập nội dung cần Quản lý tàu điều chỉnh.')
      return
    }
    const release = acquireCrmMutationLock(access.userId, cruiseId)
    if (!release) {
      setSubmitError('Đang có thao tác khác xử lý trên hồ sơ chuyến này. Vui lòng chờ hoàn tất trước khi gửi.')
      return
    }
    const intent: CrmReturnShipIntent = {
      requestId: request.id,
      cruiseId,
      expectedRevision: request.revision,
      comment: trimmed,
    }
    lockRef.current = true
    setBusy(true)
    setFieldError('')
    setSubmitError('')
    setSuccessMessage('')
    try {
      const saved = await staffingApi.transition(request, 'CRM_RETURN_SHIP', trimmed)
      const check = validateCrmReturnShipResult(saved, intent)
      if (!check.ok) {
        setPendingIntent(intent)
        setSubmitError(`${check.reason} Hệ thống đã khóa gửi lại; hãy đối chiếu trạng thái từ máy chủ.`)
        return
      }
      // Canonical readback before confirming success
      try {
        const latest = await staffingApi.preparation(cruiseId)
        if (!latest.request || !validateCrmReturnShipResult(latest.request, intent).ok) {
          setPendingIntent(intent)
          setSubmitError('Chưa xác minh được trạng thái mới từ bản đọc lại máy chủ. Hãy đối chiếu lại trước khi thao tác tiếp.')
          return
        }
      } catch {
        setPendingIntent(intent)
        setSubmitError('Đã nhận phản hồi nhưng chưa hoàn tất đối chiếu đọc lại. Hệ thống khóa gửi lại để tránh trùng lặp.')
        return
      }
      setOpen(false)
      setReason('')
      setOpenedRevision(null)
      setSuccessMessage(
        `Đã gửi yêu cầu điều chỉnh phương án tàu tới Quản lý tàu. Trạng thái hiện tại: ${crmV3StatusLabel(saved.status)}.`,
      )
      onReload()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) {
        setPendingIntent(intent)
        setSubmitError('Kết nối gián đoạn khi gửi yêu cầu điều chỉnh. Đã khóa gửi lại; hãy đối chiếu kết quả từ máy chủ.')
      } else {
        setSubmitError(returnShipErrorText(cause))
        if (cause instanceof ApiError && cause.status === 409) {
          onReload()
        }
      }
    } finally {
      release()
      lockRef.current = false
      setBusy(false)
    }
  }

  return (
    <div className={styles.coordinationFooter}>
      {successMessage && (
        <Notice title="Đã yêu cầu Quản lý tàu điều chỉnh" tone="success">
          <p>{successMessage}</p>
        </Notice>
      )}

      {pendingIntent && (
        <Notice title="Đang chờ đối chiếu yêu cầu điều chỉnh phương án tàu" tone="warning">
          <p>{submitError || 'Chưa xác minh được kết quả gửi yêu cầu điều chỉnh. Hệ thống khóa gửi lại để tránh trùng lặp.'}</p>
          <Button
            tone="secondary"
            size="compact"
            autoWidth
            busy={reconciling}
            onClick={() => void reconcilePending(pendingIntent)}
          >
            Đối chiếu kết quả từ máy chủ
          </Button>
        </Notice>
      )}

      {planLocked && (
        <Notice title="Hồ sơ chuyến đang khóa chỉnh sửa" tone="info">
          <p>Hồ sơ chuyến hiện đang ở trạng thái đã trình hoặc đã duyệt nên không thể trả phương án tàu từ màn hình này.</p>
        </Notice>
      )}

      {eligible && (
        <div>
          <Button
            tone="secondary"
            size="compact"
            autoWidth
            disabled={busy || Boolean(pendingIntent)}
            onClick={openDialog}
          >
            Yêu cầu Quản lý tàu điều chỉnh
          </Button>
        </div>
      )}

      {open && request && (
        <Modal
          title="Yêu cầu điều chỉnh phương án tàu"
          busy={busy}
          dirty={Boolean(reason.trim()) && !pendingIntent}
          onClose={() => { if (!busy) setOpen(false) }}
          footer={
            <>
              <Button tone="secondary" disabled={busy} data-overlay-dismiss onClick={() => setOpen(false)}>
                Quay lại
              </Button>
              {pendingIntent ? (
                <Button
                  tone="secondary"
                  busy={reconciling}
                  disabled={reconciling}
                  onClick={() => void reconcilePending(pendingIntent)}
                >
                  Đối chiếu kết quả từ máy chủ
                </Button>
              ) : (
                <Button
                  type="submit"
                  form={`${fieldId}-form`}
                  busy={busy}
                  disabled={busy || !reason.trim() || revisionDrifted || !eligible}
                >
                  Gửi yêu cầu điều chỉnh
                </Button>
              )}
            </>
          }
        >
          <form id={`${fieldId}-form`} noValidate onSubmit={handleSubmit}>
            <p><strong>Bộ phận tiếp nhận:</strong> Quản lý tàu</p>
            <p>Phương án vận hành tàu cần được rà soát lại trước khi hoàn thiện hồ sơ trình duyệt.</p>
            <Notice title="Tác động khi gửi yêu cầu điều chỉnh" tone="info">
              <ul>
                <li>Yêu cầu chuẩn bị được trả về bước rà soát của Quản lý tàu để kiểm tra và cập nhật phương án.</li>
                <li>Xác nhận phương án tàu trước đó được gỡ để Quản lý tàu xác nhận lại sau khi chỉnh sửa.</li>
                <li>Dữ liệu bố trí khu vực, vị trí dịch vụ và thiết bị POS hiện có được giữ lại; trạng thái hồ sơ trình duyệt không tự động thay đổi.</li>
              </ul>
            </Notice>

            {revisionDrifted && (
              <Notice title="Phiên bản yêu cầu đã thay đổi" tone="warning">
                <p>Yêu cầu nhân sự đã cập nhật phiên bản mới trong lúc hộp thoại đang mở. Hãy đóng hộp thoại, kiểm tra lại dữ liệu mới nhất rồi thực hiện lại nếu vẫn cần điều chỉnh.</p>
              </Notice>
            )}

            {submitError && (
              <Notice
                title={pendingIntent ? 'Chưa xác nhận được kết quả lưu' : 'Chưa gửi được yêu cầu điều chỉnh'}
                tone={pendingIntent ? 'warning' : 'error'}
              >
                <p>{submitError}</p>
              </Notice>
            )}

            <Field htmlFor={fieldId} label="Nội dung cần điều chỉnh *" error={fieldError}>
              <textarea
                id={fieldId}
                rows={4}
                maxLength={1000}
                disabled={busy || Boolean(pendingIntent) || revisionDrifted}
                placeholder="Nêu rõ khu vực, vị trí dịch vụ, thiết bị POS hoặc nội dung cần rà soát..."
                value={reason}
                onChange={e => {
                  setReason(e.target.value)
                  if (fieldError) setFieldError('')
                }}
              />
            </Field>
          </form>
        </Modal>
      )}
    </div>
  )
}
