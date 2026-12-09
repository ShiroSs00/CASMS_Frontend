import { useId, useRef, useState } from 'react'
import { ApiError } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { routes } from '@/shared/routing'
import { Badge, Button, ButtonLink, Field, Modal, Notice, Panel, RecordFacts } from '@/shared/ui'
import { cruiseApi } from '../api/cruise-api'
import type { CruiseRecord, PassengerScaleImpact } from '../model/cruise-record'
import { acquireCrmMutationLock } from '../model/crm-v3-workflow'
import { parseExpectedPassengerInput, passengerScaleErrorMessage } from '../model/passenger-scale'
import { formatWorkforceBlocker } from '../model/supplier-workforce'
import styles from './CrmCruiseWorkspace.module.css'

const UNLOCKED_PLAN_STATUSES = new Set(['DRAFT', 'WITHDRAWN', 'REVISION_REQUESTED'])
const PREPARATION_SECTION_LABELS: Record<string, string> = {
  SAFETY_CREW: 'An toàn & Thuyền viên (SAFETY_CREW)',
  HOTEL_CABIN: 'Buồng phòng & Lưu trú (HOTEL_CABIN)',
  TECHNICAL_NAUTICAL: 'Kỹ thuật & Hàng hải (TECHNICAL_NAUTICAL)',
  ENTERTAINMENT_SHORE: 'Hoạt động & Tour bờ (ENTERTAINMENT_SHORE)',
}
const REVIEW_AREA_LABELS: Record<string, string> = {
  WORKFORCE_REQUIREMENTS: 'Định biên nhân lực',
  WORKFORCE_TEAMS: 'Đội nhân lực thuê ngoài',
  ECONOMICS_FORECAST: 'Dự báo kinh tế & giá vốn',
  PREPARATION_SECTIONS: 'Hồ sơ chuẩn bị cần rà soát lại',
}

type PendingPassengerScaleIntent = {
  userId: string
  cruiseId: string
  previousCount: number | null
  proposedCount: number
  expectedRevision: number
  createdAt: string
}

const pendingKey = (userId: string, cruiseId: string) => `casms:pax-scale-pending:${userId}:${cruiseId}`

function loadPending(userId: string | null | undefined, cruiseId: string): PendingPassengerScaleIntent | null {
  if (!userId || !cruiseId) return null
  try {
    const raw = localStorage.getItem(pendingKey(userId, cruiseId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PendingPassengerScaleIntent>
    if (
      parsed
      && parsed.userId === userId
      && parsed.cruiseId === cruiseId
      && Number.isSafeInteger(parsed.proposedCount)
      && (parsed.proposedCount as number) > 0
      && Number.isSafeInteger(parsed.expectedRevision)
      && (parsed.expectedRevision as number) >= 0
    ) {
      return parsed as PendingPassengerScaleIntent
    }
    return null
  } catch {
    return null
  }
}

function savePending(userId: string | null | undefined, cruiseId: string, intent: PendingPassengerScaleIntent | null): boolean {
  if (!userId || !cruiseId) return false
  const key = pendingKey(userId, cruiseId)
  try {
    if (intent) {
      const serialized = JSON.stringify(intent)
      localStorage.setItem(key, serialized)
      return localStorage.getItem(key) === serialized
    }
    localStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}

export function CrmPassengerScalePanel({
  cruise,
  shipCapacity,
  bookingHasData,
  planStatus,
  editable,
  onChanged,
}: {
  cruise: CruiseRecord
  shipCapacity: number | null
  bookingHasData: boolean | null
  planStatus?: string | null
  editable: boolean
  onChanged: () => void
}) {
  const access = useSessionAccess()
  const inputId = useId()
  const lockRef = useRef(false)
  const [open, setOpen] = useState(false)
  const [openedRevision, setOpenedRevision] = useState<number | null>(null)
  const [draftValue, setDraftValue] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [submitError, setSubmitError] = useState('')
  const [busy, setBusy] = useState(false)
  const [reconciling, setReconciling] = useState(false)
  const [impact, setImpact] = useState<PassengerScaleImpact | null>(cruise.passengerScaleImpact ?? null)
  const [noOpNotice, setNoOpNotice] = useState('')
  const [pendingIntent, setPendingIntent] = useState<PendingPassengerScaleIntent | null>(() =>
    loadPending(access.userId, cruise.cruiseId),
  )

  const hasDraftPermission = access.canDo('CRUISE_UPDATE_DRAFT')
  const planUnlocked = !planStatus || UNLOCKED_PLAN_STATUSES.has(planStatus)
  const validRevision = typeof cruise.revision === 'number' && Number.isSafeInteger(cruise.revision) && cruise.revision >= 0
  const canAdjust = Boolean(
    editable
    && hasDraftPermission
    && cruise.status === 'DRAFT'
    && planUnlocked
    && bookingHasData !== true
    && validRevision
    && !pendingIntent,
  )
  const revisionDrifted = Boolean(open && openedRevision != null && cruise.revision !== openedRevision)

  function openDialog() {
    if (!canAdjust) return
    setOpenedRevision(cruise.revision ?? null)
    setDraftValue(cruise.expectedPassengerCount != null ? String(cruise.expectedPassengerCount) : '')
    setFieldError('')
    setSubmitError('')
    setNoOpNotice('')
    setOpen(true)
  }

  async function reconcilePending() {
    if (!pendingIntent || reconciling || lockRef.current) return
    const release = acquireCrmMutationLock(access.userId, cruise.cruiseId)
    if (!release) {
      setSubmitError('Đang có thao tác khác xử lý trên chuyến này. Vui lòng chờ hoàn tất rồi đối chiếu lại.')
      return
    }
    setReconciling(true)
    setSubmitError('')
    try {
      const latest = await cruiseApi.readRecord(cruise.cruiseId)
      if (
        latest.cruiseId === pendingIntent.cruiseId
        && latest.revision != null
        && latest.revision > pendingIntent.expectedRevision
        && latest.expectedPassengerCount === pendingIntent.proposedCount
      ) {
        savePending(access.userId, cruise.cruiseId, null)
        setPendingIntent(null)
        setOpen(false)
        setNoOpNotice(`Đã đối chiếu từ máy chủ: quy mô khách hiện hành là ${latest.expectedPassengerCount} khách (phiên bản #${latest.revision}). Đang tải lại định biên, nhân lực và kinh tế.`)
        onChanged()
      } else if (latest.cruiseId === pendingIntent.cruiseId && latest.revision === pendingIntent.expectedRevision) {
        setSubmitError('Máy chủ hiện vẫn ở phiên bản cũ nhưng chưa chứng minh yêu cầu trước đã kết thúc. Hệ thống tiếp tục giữ khóa để tránh gửi trùng — bấm "Đối chiếu từ máy chủ" lại sau vài giây.')
      } else {
        savePending(access.userId, cruise.cruiseId, null)
        setPendingIntent(null)
        setSubmitError(`Dữ liệu chuyến trên máy chủ đã thay đổi (hiện hành: ${latest.expectedPassengerCount ?? 'chưa xác định'} khách, bản #${latest.revision ?? '—'}). Vui lòng kiểm tra trước khi thực hiện lại.`)
        onChanged()
      }
    } catch (cause) {
      setSubmitError(passengerScaleErrorMessage(cause))
    } finally {
      release()
      setReconciling(false)
    }
  }

  async function submitAdjustment() {
    if (!canAdjust || lockRef.current || revisionDrifted || cruise.revision == null) return
    const parsed = parseExpectedPassengerInput(draftValue)
    if (!parsed.ok) {
      setFieldError(parsed.message)
      return
    }
    if (shipCapacity != null && parsed.value > shipCapacity) {
      setFieldError(`Số khách dự kiến (${parsed.value}) vượt quá sức chứa tối đa của tàu hiện tại (${shipCapacity} khách).`)
      return
    }
    const userId = access.userId
    if (!userId) {
      setSubmitError('Không xác định được phiên đăng nhập hiện tại.')
      return
    }
    const release = acquireCrmMutationLock(userId, cruise.cruiseId)
    if (!release) {
      setSubmitError('Đang có thao tác khác xử lý trên chuyến này. Vui lòng chờ hoàn tất trước khi lưu.')
      return
    }
    const intent: PendingPassengerScaleIntent = {
      userId,
      cruiseId: cruise.cruiseId,
      previousCount: cruise.expectedPassengerCount ?? null,
      proposedCount: parsed.value,
      expectedRevision: cruise.revision,
      createdAt: new Date().toISOString(),
    }
    if (!savePending(userId, cruise.cruiseId, intent)) {
      release()
      setSubmitError('Không thể lưu trạng thái khôi phục trước khi gửi yêu cầu. Vui lòng kiểm tra bộ nhớ trình duyệt.')
      return
    }
    lockRef.current = true
    setBusy(true)
    setFieldError('')
    setSubmitError('')
    setNoOpNotice('')
    try {
      const updated = await cruiseApi.updateExpectedPassengerCount(cruise.cruiseId, parsed.value, cruise.revision)
      savePending(userId, cruise.cruiseId, null)
      setPendingIntent(null)
      setOpen(false)
      setOpenedRevision(null)
      const returnedImpact = updated.passengerScaleImpact ?? null
      setImpact(returnedImpact)
      if (returnedImpact && !returnedImpact.changed) {
        setNoOpNotice(`Số khách dự kiến giữ nguyên (${parsed.value} khách) — không có thay đổi nào cần tính lại.`)
      } else {
        onChanged()
      }
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) {
        setPendingIntent(intent)
        setSubmitError('Kết nối gián đoạn khi cập nhật số khách dự kiến. Hệ thống đã khóa gửi lại — hãy bấm "Đối chiếu từ máy chủ".')
      } else {
        savePending(userId, cruise.cruiseId, null)
        setSubmitError(passengerScaleErrorMessage(cause))
        if (cause instanceof ApiError && cause.code === 'STALE_REVISION') {
          onChanged()
        }
      }
    } finally {
      release()
      lockRef.current = false
      setBusy(false)
    }
  }

  return (
    <Panel
      title="Quy mô khách dự kiến & nhu cầu chuyến"
      subtitle="Điều chỉnh trực tiếp quy mô khách dự kiến trên bản nháp khi nhu cầu thực tế thay đổi; không tự động hạ số khách để đạt điều kiện nhân lực."
      actions={
        <div className={styles.actions}>
          {hasDraftPermission && (
            <Button
              size="compact"
              autoWidth
              disabled={!canAdjust || busy}
              onClick={openDialog}
            >
              Điều chỉnh số khách dự kiến
            </Button>
          )}
          {editable && hasDraftPermission && (
            <ButtonLink
              tone="secondary"
              size="compact"
              autoWidth
              to={routes.cruiseManagement.cruises.edit(cruise.cruiseId, {
                returnTo: routes.cruiseManagement.cruises.detail(cruise.cruiseId, { section: 'staff' }),
              })}
            >
              Chỉnh sửa thông tin chuyến
            </ButtonLink>
          )}
        </div>
      }
    >
      <RecordFacts
        entries={[
          ['Số khách dự kiến hiện tại', cruise.expectedPassengerCount != null ? `${cruise.expectedPassengerCount} khách` : 'Chưa thiết lập'],
          ['Sức chứa tàu hiện hành', shipCapacity != null ? `${shipCapacity} khách` : 'Chưa xác minh sức chứa tàu'],
          [
            'Tình trạng đặt chỗ',
            bookingHasData === true
              ? 'Đã có đặt chỗ (chặn điều chỉnh trực tiếp)'
              : bookingHasData === false
                ? 'Chưa ghi nhận đặt chỗ'
                : 'Chưa xác minh dữ liệu đặt chỗ (máy chủ kiểm tra khi lưu)',
          ],
        ]}
      />

      {!planUnlocked && (
        <Notice title="Hồ sơ đang khóa chỉnh sửa quy mô khách" tone="info">
          Hồ sơ chuyến ở trạng thái không cho phép chỉnh sửa bản nháp trực tiếp. Thu hồi hoặc chờ yêu cầu chỉnh sửa từ Quản lý vận hành trước khi thay đổi.
        </Notice>
      )}

      {bookingHasData === true && (
        <Notice title="Chuyến đã phát sinh đặt chỗ" tone="warning">
          Không thể điều chỉnh trực tiếp số khách dự kiến trên bản nháp khi chuyến đã có đặt chỗ.
        </Notice>
      )}

      {pendingIntent && (
        <Notice title="Đang chờ đối chiếu cập nhật số khách dự kiến" tone="warning" role="alert">
          <p>
            Chưa xác minh được kết quả cập nhật sang <strong>{pendingIntent.proposedCount} khách</strong> (từ bản #{pendingIntent.expectedRevision}).
            Hệ thống khóa gửi lại để tránh trùng lặp.
          </p>
          {submitError && <p>{submitError}</p>}
          <Button tone="secondary" size="compact" autoWidth busy={reconciling} onClick={() => void reconcilePending()}>
            Đối chiếu từ máy chủ
          </Button>
        </Notice>
      )}

      {noOpNotice && (
        <Notice title="Kết quả cập nhật quy mô khách" tone="info" role="status">
          {noOpNotice}
        </Notice>
      )}

      {impact && impact.changed && (
        <Notice
          title={`Đã cập nhật quy mô khách: ${impact.previousExpectedPassengerCount ?? '—'} → ${impact.currentExpectedPassengerCount ?? '—'} khách`}
          tone={impact.selectedTeamsStillEligible && impact.workforceRequirementStatus === 'MATCHED' ? 'success' : 'warning'}
        >
          <div className={styles.stack}>
            <div className={styles.actions}>
              <Badge
                label={impact.workforceRequirementStatus === 'MATCHED'
                  ? `Định biên khớp: ${impact.workforceRequirementCode ?? 'Hợp lệ'}${impact.workforceRequirementMaxPassengers != null ? ` (tối đa ${impact.workforceRequirementMaxPassengers} khách)` : ''}`
                  : 'Chưa có định biên phù hợp (MISSING)'}
                tone={impact.workforceRequirementStatus === 'MATCHED' ? 'success' : 'warning'}
              />
              <Badge
                label={impact.selectedWorkforceTeamCount === 0
                  ? 'Chưa chọn đội nhân lực'
                  : impact.selectedTeamsStillEligible
                    ? `${impact.selectedWorkforceTeamCount} đội đã chọn vẫn phù hợp`
                    : `${impact.selectedWorkforceTeamCount} đội đã chọn cần rà soát lại`}
                tone={impact.selectedTeamsStillEligible ? 'info' : 'warning'}
              />
            </div>

            {impact.selectedWorkforceTeamCount > 0 && !impact.selectedTeamsStillEligible && (
              <p>
                Các đội nhân lực đã chọn vẫn được bảo toàn (không tự hủy) nhưng không còn đáp ứng quy mô khách mới.
                Vui lòng rà soát lại tại mục <strong>Đội nhân lực</strong> bên dưới.
              </p>
            )}

            {impact.workforceBlockers.length > 0 && (
              <ul>
                {impact.workforceBlockers.map(code => (
                  <li key={code}>{formatWorkforceBlocker(code)}</li>
                ))}
              </ul>
            )}

            {impact.invalidatedPreparationSections.length > 0 && (
              <p>
                <strong>Mục hồ sơ chuẩn bị cần xác nhận lại (chọn lọc):</strong>{' '}
                {impact.invalidatedPreparationSections.map(code => PREPARATION_SECTION_LABELS[code] ?? code).join(', ')}.
              </p>
            )}

            {impact.reviewRequiredAreas.length > 0 && (
              <p>
                <strong>Khu vực dữ liệu đã tải lại để rà soát:</strong>{' '}
                {impact.reviewRequiredAreas.map(code => REVIEW_AREA_LABELS[code] ?? code).join(', ')}.
              </p>
            )}

            <p>
              Bảo hiểm cơ sở của Tài chính không bị tự động hủy khi thay đổi số khách dự kiến; hệ thống vẫn giữ nguyên bằng chứng bảo hiểm hợp lệ hiện hành từ máy chủ.
            </p>
          </div>
        </Notice>
      )}

      {open && (
        <Modal
          title="Điều chỉnh số khách dự kiến"
          busy={busy}
          dirty={draftValue.trim() !== String(cruise.expectedPassengerCount ?? '')}
          onClose={() => { if (!busy) setOpen(false) }}
          footer={
            <>
              <Button tone="secondary" disabled={busy} onClick={() => setOpen(false)}>Hủy</Button>
              <Button busy={busy} disabled={busy || revisionDrifted} onClick={() => void submitAdjustment()}>
                {busy ? 'Đang lưu…' : 'Xác nhận điều chỉnh'}
              </Button>
            </>
          }
        >
          <p>
            Quy mô hiện tại: <strong>{cruise.expectedPassengerCount != null ? `${cruise.expectedPassengerCount} khách` : 'Chưa thiết lập'}</strong>
            {shipCapacity != null ? ` · Sức chứa tàu: ${shipCapacity} khách` : ''}.
          </p>
          <Field
            htmlFor={inputId}
            label="Số khách dự kiến mới *"
            hint="Nhập số nguyên dương lớn hơn 0. Không vượt quá sức chứa tàu và số khách đã đặt chỗ."
            error={fieldError || undefined}
          >
            <input
              id={inputId}
              type="text"
              inputMode="numeric"
              value={draftValue}
              disabled={busy}
              onChange={event => {
                setDraftValue(event.target.value)
                setFieldError('')
              }}
            />
          </Field>
          <Notice title="Lưu ý trước khi xác nhận" tone="info">
            <ul>
              <li>Định biên nhân lực và dự báo kinh tế sẽ được tính lại theo quy mô khách mới.</li>
              <li>Các đội nhân lực đã chọn vẫn được giữ nguyên (không tự động hủy) và có thể cần rà soát lại tính phù hợp.</li>
              <li>Một số mục chuẩn bị liên quan (như An toàn & Thuyền viên, Buồng phòng) có thể chuyển sang cần rà soát lại nếu đã nộp trước đó.</li>
            </ul>
          </Notice>
          {revisionDrifted && (
            <Notice title="Phiên bản chuyến đã thay đổi" tone="warning">
              Phiên bản chuyến vừa cập nhật trên máy chủ. Vui lòng đóng hộp thoại và mở lại để đối chiếu phiên bản mới nhất trước khi lưu.
            </Notice>
          )}
          {submitError && (
            <Notice title="Chưa lưu được số khách dự kiến" tone="error" role="alert">
              {submitError}
            </Notice>
          )}
        </Modal>
      )}
    </Panel>
  )
}
