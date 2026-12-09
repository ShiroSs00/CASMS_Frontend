import { useId, useRef, useState } from 'react'
import { ApiError } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { routes } from '@/shared/routing'
import { Badge, Button, ButtonLink, Field, Modal, Notice, Panel, RecordFacts } from '@/shared/ui'
import { cruiseApi } from '../api/cruise-api'
import type { CruiseRecord, PassengerScaleImpact } from '../model/cruise-record'
import { acquireCrmMutationLock } from '../model/crm-v3-workflow'
import {
  clearPassengerScalePending,
  loadPassengerScalePending,
  parseExpectedPassengerInput,
  passengerScaleErrorMessage,
  persistPassengerScalePending,
  reconcilePassengerScaleRevision,
  type PassengerScalePendingLoadResult,
  type PendingPassengerScaleIntent,
} from '../model/passenger-scale'
import { formatEconomicsBlocker, isEconomicsBlockerCode } from '../model/crm-v3-economics'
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
  const [impactState, setImpactState] = useState<{ revision: number; impact: PassengerScaleImpact } | null>(() =>
    cruise.passengerScaleImpact && typeof cruise.revision === 'number'
      ? { revision: cruise.revision, impact: cruise.passengerScaleImpact }
      : null,
  )
  const [statusNotice, setStatusNotice] = useState('')
  const [pendingState, setPendingState] = useState<PassengerScalePendingLoadResult>(() =>
    loadPassengerScalePending(access.userId, cruise.cruiseId),
  )

  const hasDraftPermission = access.canDo('CRUISE_UPDATE_DRAFT')
  const planUnlocked = !planStatus || UNLOCKED_PLAN_STATUSES.has(planStatus)
  const validRevision = typeof cruise.revision === 'number' && Number.isSafeInteger(cruise.revision) && cruise.revision >= 0
  const hasUnresolvedPending = pendingState.status !== 'NONE'
  const canAdjust = Boolean(
    editable
    && hasDraftPermission
    && cruise.status === 'DRAFT'
    && planUnlocked
    && bookingHasData !== true
    && validRevision
    && !hasUnresolvedPending,
  )
  const revisionDrifted = Boolean(open && openedRevision != null && cruise.revision !== openedRevision)
  const currentImpact = impactState && cruise.revision === impactState.revision ? impactState.impact : null

  function openDialog() {
    if (!canAdjust) return
    setOpenedRevision(cruise.revision ?? null)
    setDraftValue(cruise.expectedPassengerCount != null ? String(cruise.expectedPassengerCount) : '')
    setFieldError('')
    setSubmitError('')
    setStatusNotice('')
    setOpen(true)
  }

  async function reconcilePending() {
    if (pendingState.status === 'NONE' || reconciling || lockRef.current) return
    const release = acquireCrmMutationLock(access.userId, cruise.cruiseId)
    if (!release) {
      setSubmitError('Đang có thao tác khác xử lý trên chuyến này. Vui lòng chờ hoàn tất rồi đối chiếu lại.')
      return
    }
    setReconciling(true)
    setSubmitError('')
    try {
      const latest = await cruiseApi.readRecord(cruise.cruiseId)
      if (latest.cruiseId !== cruise.cruiseId || latest.revision == null || !Number.isSafeInteger(latest.revision) || latest.revision < 0) {
        setSubmitError('Dữ liệu chuyến đọc lại không hợp lệ hoặc không khớp định danh chuyến. Hệ thống tiếp tục giữ khóa đối chiếu.')
        return
      }
      if (pendingState.status === 'CORRUPT') {
        const cleared = clearPassengerScalePending(access.userId, cruise.cruiseId)
        if (!cleared.ok) {
          setSubmitError(cleared.reason)
          return
        }
        setPendingState({ status: 'NONE' })
        setStatusNotice(`Đã đối chiếu lại trạng thái hiện hành từ máy chủ: ${latest.expectedPassengerCount ?? 'chưa thiết lập'} khách (phiên bản #${latest.revision}). Kiểm tra kỹ trước khi gửi yêu cầu mới.`)
        onChanged()
        return
      }

      const pendingIntent = pendingState.intent
      const outcome = reconcilePassengerScaleRevision(pendingIntent, latest)
      if (outcome === 'OBSERVED_MATCHING') {
        const cleared = clearPassengerScalePending(access.userId, cruise.cruiseId)
        if (!cleared.ok) {
          setSubmitError(cleared.reason)
          return
        }
        setPendingState({ status: 'NONE' })
        setOpen(false)
        setStatusNotice(
          `Dữ liệu hiện hành trên máy chủ đã ghi nhận ${latest.expectedPassengerCount} khách (phiên bản #${latest.revision}) — không tự khẳng định quy kết tuyệt đối nếu có cập nhật đồng thời khác. Đang tải lại định biên, nhân lực và kinh tế.`,
        )
        onChanged()
      } else if (outcome === 'STALE_LOWER_REVISION') {
        setSubmitError(
          `Phiên bản chuyến đọc lại (#${latest.revision}) thấp hơn phiên bản trước khi gửi (#${pendingIntent.expectedRevision}) — dữ liệu đọc lại không nhất quán/lỗi thời. Hệ thống tiếp tục giữ khóa để tránh gửi trùng.`,
        )
      } else if (outcome === 'STILL_ORIGINAL') {
        setSubmitError('Máy chủ hiện vẫn ở phiên bản cũ nhưng chưa chứng minh yêu cầu trước đã kết thúc. Hệ thống tiếp tục giữ khóa để tránh gửi trùng — bấm "Đối chiếu từ máy chủ" lại sau vài giây.')
      } else if (outcome === 'CONFLICTING') {
        const cleared = clearPassengerScalePending(access.userId, cruise.cruiseId)
        if (!cleared.ok) {
          setSubmitError(cleared.reason)
          return
        }
        setPendingState({ status: 'NONE' })
        setSubmitError(`Dữ liệu chuyến trên máy chủ đã thay đổi khác dự kiến (hiện hành: ${latest.expectedPassengerCount ?? 'chưa xác định'} khách, bản #${latest.revision}). Vui lòng kiểm tra trước khi thực hiện lại.`)
        onChanged()
      } else {
        setSubmitError('Dữ liệu chuyến đọc lại không hợp lệ hoặc không khớp định danh chuyến. Hệ thống tiếp tục giữ khóa đối chiếu.')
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
    const persisted = persistPassengerScalePending(intent)
    if (!persisted.ok) {
      release()
      setSubmitError(persisted.reason)
      return
    }
    lockRef.current = true
    setBusy(true)
    setFieldError('')
    setSubmitError('')
    setStatusNotice('')
    try {
      const updated = await cruiseApi.updateExpectedPassengerCount(
        cruise.cruiseId,
        parsed.value,
        cruise.revision,
        cruise.expectedPassengerCount ?? null,
      )
      const cleared = clearPassengerScalePending(userId, cruise.cruiseId)
      if (!cleared.ok) {
        setPendingState({ status: 'FOUND', intent })
        setSubmitError(cleared.reason)
        return
      }
      setPendingState({ status: 'NONE' })
      setOpen(false)
      setOpenedRevision(null)
      const returnedImpact = updated.passengerScaleImpact ?? null
      if (returnedImpact && updated.revision != null) {
        setImpactState({ revision: updated.revision, impact: returnedImpact })
      } else {
        setImpactState(null)
      }
      if (returnedImpact && !returnedImpact.changed) {
        setStatusNotice(`Số khách dự kiến giữ nguyên (${parsed.value} khách) — không có thay đổi nào cần tính lại.`)
      } else {
        onChanged()
      }
    } catch (cause) {
      if (mutationOutcomeUnknown(cause) || (cause instanceof ApiError && cause.status === 502)) {
        setPendingState({ status: 'FOUND', intent })
        setSubmitError('Chưa xác minh được kết quả cập nhật số khách dự kiến từ máy chủ. Hệ thống đã khóa gửi lại — hãy bấm "Đối chiếu từ máy chủ".')
      } else {
        const cleared = clearPassengerScalePending(userId, cruise.cruiseId)
        if (!cleared.ok) {
          setPendingState({ status: 'FOUND', intent })
        }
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

      {pendingState.status !== 'NONE' && (
        <Notice title="Đang chờ đối chiếu cập nhật số khách dự kiến" tone="warning" role="alert">
          {pendingState.status === 'CORRUPT' ? (
            <p>{pendingState.reason}</p>
          ) : (
            <p>
              Chưa xác minh được kết quả cập nhật sang <strong>{pendingState.intent.proposedCount} khách</strong> (từ bản #{pendingState.intent.expectedRevision}).
              Hệ thống khóa gửi lại để tránh trùng lặp.
            </p>
          )}
          {submitError && <p>{submitError}</p>}
          <Button tone="secondary" size="compact" autoWidth busy={reconciling} onClick={() => void reconcilePending()}>
            Đối chiếu từ máy chủ
          </Button>
        </Notice>
      )}

      {statusNotice && (
        <Notice title="Kết quả cập nhật quy mô khách" tone="info" role="status">
          {statusNotice}
        </Notice>
      )}

      {currentImpact && currentImpact.changed && (() => {
        const wfSet = new Set(currentImpact.workforceBlockers)
        const extraBlockers = currentImpact.blockers.filter(code => !wfSet.has(code))
        const economicsBlockers = extraBlockers.filter(isEconomicsBlockerCode)
        const otherBlockers = extraBlockers.filter(code => !isEconomicsBlockerCode(code))
        const hasAnyBlocker = currentImpact.workforceBlockers.length > 0 || economicsBlockers.length > 0 || otherBlockers.length > 0
        const healthy = currentImpact.selectedTeamsStillEligible && currentImpact.workforceRequirementStatus === 'MATCHED' && !hasAnyBlocker
        return (
          <Notice
            title={`Đã cập nhật quy mô khách: ${currentImpact.previousExpectedPassengerCount ?? '—'} → ${currentImpact.currentExpectedPassengerCount ?? '—'} khách`}
            tone={healthy ? 'success' : 'warning'}
          >
            <div className={styles.stack}>
              <div className={styles.actions}>
                <Badge
                  label={currentImpact.workforceRequirementStatus === 'MATCHED'
                    ? `Định biên khớp: ${currentImpact.workforceRequirementCode ?? 'Hợp lệ'}${currentImpact.workforceRequirementMaxPassengers != null ? ` (tối đa ${currentImpact.workforceRequirementMaxPassengers} khách)` : ''}`
                    : 'Chưa có định biên phù hợp (MISSING)'}
                  tone={currentImpact.workforceRequirementStatus === 'MATCHED' ? 'success' : 'warning'}
                />
                <Badge
                  label={currentImpact.selectedWorkforceTeamCount === 0
                    ? 'Chưa chọn đội nhân lực'
                    : currentImpact.selectedTeamsStillEligible
                      ? `${currentImpact.selectedWorkforceTeamCount} đội đã chọn vẫn phù hợp`
                      : `${currentImpact.selectedWorkforceTeamCount} đội đã chọn cần rà soát lại`}
                  tone={currentImpact.selectedTeamsStillEligible ? 'info' : 'warning'}
                />
                {economicsBlockers.length > 0 && (
                  <Badge label={`${economicsBlockers.length} điều kiện kinh tế cần rà soát`} tone="warning" />
                )}
              </div>

              {currentImpact.selectedWorkforceTeamCount > 0 && !currentImpact.selectedTeamsStillEligible && (
                <p>
                  Các đội nhân lực đã chọn vẫn được bảo toàn (không tự hủy) nhưng không còn đáp ứng quy mô khách mới.
                  Vui lòng rà soát lại tại mục <strong>Đội nhân lực</strong> bên dưới.
                </p>
              )}

              {currentImpact.workforceBlockers.length > 0 && (
                <div>
                  <p><strong>Điều kiện định biên & nhân lực cần xử lý:</strong></p>
                  <ul>
                    {currentImpact.workforceBlockers.map(code => (
                      <li key={code}>{formatWorkforceBlocker(code)}</li>
                    ))}
                  </ul>
                </div>
              )}

              {economicsBlockers.length > 0 && (
                <div>
                  <p><strong>Điều kiện dự báo kinh tế cần rà soát:</strong></p>
                  <ul>
                    {economicsBlockers.map(code => (
                      <li key={code}>{formatEconomicsBlocker(code)}</li>
                    ))}
                  </ul>
                  <div className={styles.actions}>
                    <ButtonLink
                      tone="secondary"
                      size="compact"
                      autoWidth
                      to={routes.cruiseManagement.cruises.detail(cruise.cruiseId, {
                        section: 'overview',
                        focus: 'crm-economics',
                      })}
                    >
                      Mở Phương án kinh tế
                    </ButtonLink>
                  </div>
                </div>
              )}

              {otherBlockers.length > 0 && (
                <div>
                  <p><strong>Điều kiện khác cần rà soát:</strong></p>
                  <ul>
                    {otherBlockers.map(code => (
                      <li key={code}>{formatWorkforceBlocker(code)}</li>
                    ))}
                  </ul>
                </div>
              )}

              {currentImpact.invalidatedPreparationSections.length > 0 && (
                <p>
                  <strong>Mục hồ sơ chuẩn bị cần xác nhận lại (chọn lọc):</strong>{' '}
                  {currentImpact.invalidatedPreparationSections.map(code => PREPARATION_SECTION_LABELS[code] ?? code).join(', ')}.
                </p>
              )}

              {currentImpact.reviewRequiredAreas.length > 0 && (
                <p>
                  <strong>Khu vực dữ liệu đã tải lại để rà soát:</strong>{' '}
                  {currentImpact.reviewRequiredAreas.map(code => REVIEW_AREA_LABELS[code] ?? code).join(', ')}.
                </p>
              )}

              <p>
                Bảo hiểm cơ sở của Tài chính không bị tự động hủy khi thay đổi số khách dự kiến; hệ thống vẫn giữ nguyên bằng chứng bảo hiểm hợp lệ hiện hành từ máy chủ.
              </p>
            </div>
          </Notice>
        )
      })()}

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
