import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, apiRequest } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { DateTime24Field } from '@/shared/components/DateTime24Field'
import { formatIsoDateInZone, journeyTime, SHIP_TIME_ZONE } from '@/shared/lib/journey-time'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, Field, Loading, Modal, Notice } from '@/shared/ui'
import { cruisePackageApi, type ProgramCheck, type ProgramItem } from './api'
import {
  applySourceDefaultsToDrafts,
  buildProgramDrafts,
  buildProgramUpdatePayload,
  mapProgramUpdateErrors,
  programItemKey,
  type ProgramDraftEntry,
  type ProgramItemFieldErrors,
  type SourceDefaults,
} from './package-program-state'
import styles from './Workspace.module.css'

type ProgramOptionsResponse = {
  decks?: { id: string; name: string }[]
  cabins?: { id: string; name: string; deckId?: string | null }[]
  activityAreas?: { id: string; name: string; deckId?: string | null; status?: string }[]
  suppliers?: { id: string; name: string }[]
}

type Props = {
  cruiseId: string
  departure?: string | null
  arrival?: string | null
  open: boolean
  onClose: () => void
  onUpdated: (latest: ProgramCheck) => void
}

export function PackageProgramWorkspace(props: Props) {
  const access = useSessionAccess()
  if (!props.open) return null
  return <PackageProgramWorkspaceInner key={`${props.cruiseId}:${access.userId ?? 'anon'}`} {...props} />
}

function PackageProgramWorkspaceInner({
  cruiseId,
  departure,
  arrival,
  onClose,
  onUpdated,
}: Props) {
  const [stage, setStage] = useState<'check' | 'supplement'>('check')
  const [checkLoading, setCheckLoading] = useState(true)
  const [checkError, setCheckError] = useState('')
  const [checkData, setCheckData] = useState<ProgramCheck | null>(null)

  const [optionsLoading, setOptionsLoading] = useState(false)
  const [optionsError, setOptionsError] = useState('')
  const [options, setOptions] = useState<ProgramOptionsResponse | null>(null)
  const [drafts, setDrafts] = useState<ProgramDraftEntry[]>([])
  const [fieldErrors, setFieldErrors] = useState<ProgramItemFieldErrors>({})
  const [submitBanner, setSubmitBanner] = useState<{ tone: 'error' | 'warning' | 'info'; title: string; detail: string } | null>(null)
  const [accessLocked, setAccessLocked] = useState(false)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const checkAbortRef = useRef<AbortController | null>(null)

  const loadCheck = useCallback(async (preserveDrafts = false) => {
    checkAbortRef.current?.abort()
    const controller = new AbortController()
    checkAbortRef.current = controller
    setCheckLoading(true)
    setCheckError('')
    try {
      const result = await cruisePackageApi.programCheck(cruiseId, controller.signal)
      if (controller.signal.aborted) return null
      setCheckData(result)
      if (preserveDrafts) {
        setDrafts(prev => buildProgramDrafts(result.items, prev))
      }
      return result
    } catch (cause) {
      if (controller.signal.aborted) return null
      setCheckError(cause instanceof Error ? cause.message : 'Chưa kiểm tra được thành phần gói du thuyền.')
      return null
    } finally {
      if (!controller.signal.aborted) setCheckLoading(false)
    }
  }, [cruiseId])

  useEffect(() => {
    const controller = new AbortController()
    checkAbortRef.current = controller
    cruisePackageApi.programCheck(cruiseId, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return
        setCheckData(result)
        setCheckError('')
        setCheckLoading(false)
      })
      .catch(cause => {
        if (controller.signal.aborted) return
        setCheckError(cause instanceof Error ? cause.message : 'Chưa kiểm tra được thành phần gói du thuyền.')
        setCheckLoading(false)
      })
    return () => {
      controller.abort()
    }
  }, [cruiseId])

  const loadSupplementContext = useCallback(async (items: readonly ProgramItem[]) => {
    setOptionsLoading(true)
    setOptionsError('')
    try {
      const opts = await apiRequest<ProgramOptionsResponse>(`/cruise-plans/${encodeURIComponent(cruiseId)}/program-options`)
      setOptions(opts)

      const defaultsMap = new Map<string, SourceDefaults>()
      await Promise.all(items.map(async item => {
        const key = programItemKey(item.resourceType, item.resourceId)
        try {
          if (item.resourceType === 'SERVICE') {
            const svc = await apiRequest<{ capacity?: number | null; defaultRequiredStaff?: number | null }>(
              `/servicepackage/services/${encodeURIComponent(item.resourceId)}`,
            )
            defaultsMap.set(key, {
              capacity: typeof svc?.capacity === 'number' && svc.capacity > 0 ? svc.capacity : null,
              requiredStaffCount: typeof svc?.defaultRequiredStaff === 'number' && svc.defaultRequiredStaff > 0 ? svc.defaultRequiredStaff : null,
            })
          } else {
            const act = await apiRequest<{
              capacity?: number | null
              requiredStaffCount?: number | null
              location?: string | null
              meetingPoint?: string | null
              startTime?: string | null
              endTime?: string | null
            }>(`/activities/${encodeURIComponent(item.resourceId)}`)
            let suggestedDurationMinutes: number | null = null
            if (act?.startTime && act?.endTime) {
              const diff = (Date.parse(act.endTime) - Date.parse(act.startTime)) / 60_000
              if (Number.isFinite(diff) && diff > 0) suggestedDurationMinutes = Math.round(diff)
            }
            defaultsMap.set(key, {
              capacity: typeof act?.capacity === 'number' && act.capacity > 0 ? act.capacity : null,
              requiredStaffCount: typeof act?.requiredStaffCount === 'number' && act.requiredStaffCount > 0 ? act.requiredStaffCount : null,
              location: act?.location ?? null,
              meetingPoint: act?.meetingPoint ?? null,
              suggestedDurationMinutes,
            })
          }
        } catch {
          // Optional source defaults lookup; never fabricate defaults when unavailable.
        }
      }))
      setDrafts(prev => applySourceDefaultsToDrafts(prev, defaultsMap))
    } catch (cause) {
      setOptionsError(cause instanceof Error ? cause.message : 'Chưa tải được danh mục boong và khu vực của chuyến.')
    } finally {
      setOptionsLoading(false)
    }
  }, [cruiseId])

  function openSupplementDrawer() {
    if (!checkData || !checkData.canUpdate || checkData.items.length === 0) return
    setDrafts(buildProgramDrafts(checkData.items))
    setFieldErrors({})
    setSubmitBanner(null)
    setAccessLocked(false)
    setStage('supplement')
    void loadSupplementContext(checkData.items)
  }

  function patchDraft(key: string, patch: Partial<ProgramDraftEntry>) {
    setDrafts(prev => prev.map(entry => (entry.key === key ? { ...entry, ...patch } : entry)))
    setFieldErrors(prev => {
      if (!prev[key]) return prev
      const next = { ...prev }
      const entryErrors = { ...next[key] }
      for (const field of Object.keys(patch)) {
        delete entryErrors[field]
      }
      delete entryErrors._item
      if (Object.keys(entryErrors).length === 0) delete next[key]
      else next[key] = entryErrors
      return next
    })
  }

  const areaDeckById = useMemo(
    () => new Map((options?.activityAreas ?? []).map(a => [a.id, a.deckId ?? null] as const)),
    [options?.activityAreas],
  )
  const areaNameById = useMemo(
    () => new Map((options?.activityAreas ?? []).map(a => [a.id, a.name] as const)),
    [options?.activityAreas],
  )

  const minDate = departure ? formatIsoDateInZone(departure, SHIP_TIME_ZONE) : undefined
  const maxDate = arrival ? formatIsoDateInZone(arrival, SHIP_TIME_ZONE) : undefined

  async function submitUpdate() {
    if (lock.current || !checkData || !options || optionsLoading || optionsError || accessLocked || drafts.length === 0) return
    setSubmitBanner(null)
    const { payload, errors } = buildProgramUpdatePayload(checkData.cruiseRevision, drafts, {
      departure,
      arrival,
      areaDeckById,
      areaNameById,
    })
    if (!payload || Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      setSubmitBanner({
        tone: 'error',
        title: 'Cần kiểm tra thông tin bổ sung',
        detail: 'Một số thành phần chưa điền đủ hoặc chưa hợp lệ. Kiểm tra lỗi trong từng nhóm bên dưới; toàn bộ dữ liệu đã nhập vẫn được giữ.',
      })
      return
    }

    lock.current = true
    setBusy(true)
    setFieldErrors({})
    try {
      const updated = await cruisePackageApi.programUpdate(cruiseId, payload)
      setCheckData(updated)
      onUpdated(updated)
      onClose()
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 403) {
        setAccessLocked(true)
        setSubmitBanner({
          tone: 'error',
          title: 'Không đủ quyền cập nhật chương trình',
          detail: `${cause.message} Dữ liệu đã nhập được giữ lại; thao tác cập nhật tạm khóa cho đến khi quyền được xác nhận.`,
        })
      } else if (
        cause instanceof ApiError
        && (cause.status === 409 || cause.code === 'STALE_REVISION' || cause.code === 'FARE_PROGRAM_STALE')
      ) {
        await loadCheck(true)
        setSubmitBanner({
          tone: 'warning',
          title: 'Dữ liệu gói hoặc phiên bản chuyến đã thay đổi',
          detail: 'Đã tải lại danh sách thành phần thiếu mới nhất và giữ nguyên dữ liệu bạn đã nhập. Kiểm tra lại các mục trước khi nhấn Cập nhật.',
        })
      } else if (mutationOutcomeUnknown(cause)) {
        await loadCheck(true)
        setSubmitBanner({
          tone: 'warning',
          title: 'Chưa xác nhận được kết quả từ máy chủ',
          detail: 'Đã tải lại danh sách để đối chiếu. Không tự gửi lại; kiểm tra các mục còn thiếu trước khi thực hiện tiếp.',
        })
      } else {
        const mapped = mapProgramUpdateErrors(cause, drafts)
        setFieldErrors(mapped)
        setSubmitBanner({
          tone: 'error',
          title: 'Chưa cập nhật được chương trình (chưa lưu thành phần nào)',
          detail: cause instanceof Error ? cause.message : 'Vui lòng kiểm tra lại dữ liệu từng thành phần.',
        })
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const serviceItems = (checkData?.items ?? []).filter(i => i.resourceType === 'SERVICE')
  const activityItems = (checkData?.items ?? []).filter(i => i.resourceType === 'ACTIVITY')

  if (stage === 'check') {
    return (
      <Modal
        wide
        title="Kiểm tra dịch vụ và hoạt động thuộc gói du thuyền"
        onClose={onClose}
        footer={
          <>
            <Button tone="secondary" onClick={onClose}>Đóng</Button>
            {checkData && checkData.items.length > 0 && checkData.canUpdate && (
              <Button onClick={openSupplementDrawer}>Bổ sung ({checkData.items.length})</Button>
            )}
          </>
        }
      >
        {checkLoading && <Loading label="Đang đối chiếu thành phần thuộc các gói du thuyền trên chuyến…" />}
        {checkError && (
          <Notice tone="error" title="Chưa kiểm tra được thành phần gói">
            <p>{checkError}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={() => void loadCheck(false)}>
              Kiểm tra lại
            </Button>
          </Notice>
        )}
        {!checkLoading && !checkError && checkData && (
          checkData.items.length === 0 ? (
            <Notice tone="success" title="Đã đối chiếu hiện diện thành phần gói">
              <p>Tất cả dịch vụ và hoạt động thuộc các gói du thuyền đã được bổ sung vào chuyến.</p>
              <p className={styles.offerMeta}>
                Lưu ý: Kết quả này chỉ xác nhận thành phần đã có mặt trên chuyến (bao gồm đề xuất boong đang chờ Quản lý tàu). Khả dụng ca phục vụ, liên kết quyền lợi và điều kiện mở bán vẫn được kiểm tra riêng.
              </p>
            </Notice>
          ) : (
            <div className={styles.programCheckBody}>
              {!checkData.canUpdate && (
                <Notice tone="info" title="Chỉ xem danh sách thành phần còn thiếu">
                  Chuyến hoặc bàn giao hiện không ở trạng thái cho phép bạn bổ sung trực tiếp.
                </Notice>
              )}

              {serviceItems.length > 0 && (
                <section aria-label="Dịch vụ chưa được bổ sung" className={styles.programGroup}>
                  <h4>Dịch vụ chưa được bổ sung ({serviceItems.length})</h4>
                  <ul className={styles.programMissingList}>
                    {serviceItems.map(item => (
                      <li key={programItemKey(item.resourceType, item.resourceId)} className={styles.programMissingRow}>
                        <div>
                          <strong>{item.resourceName}</strong>{' '}
                          <Badge label={item.requiresSchedule ? 'Cần đặt lịch' : 'Không cần đặt lịch'} tone="neutral" />
                        </div>
                        <div className={styles.programTargets}>
                          <span>Thuộc gói: </span>
                          {item.targets.map(target => (
                            <Badge key={`${target.offerId}:${target.benefitId}`} label={target.offerName} tone="info" />
                          ))}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {activityItems.length > 0 && (
                <section aria-label="Hoạt động chưa được bổ sung" className={styles.programGroup}>
                  <h4>Hoạt động chưa được bổ sung ({activityItems.length})</h4>
                  <ul className={styles.programMissingList}>
                    {activityItems.map(item => (
                      <li key={programItemKey(item.resourceType, item.resourceId)} className={styles.programMissingRow}>
                        <div>
                          <strong>{item.resourceName}</strong>{' '}
                          <Badge label="Trên tàu" tone="info" />
                        </div>
                        <div className={styles.programTargets}>
                          <span>Thuộc gói: </span>
                          {item.targets.map(target => (
                            <Badge key={`${target.offerId}:${target.benefitId}`} label={target.offerName} tone="info" />
                          ))}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )
        )}
      </Modal>
    )
  }

  return (
    <Modal
      variant="drawer"
      large
      title="Bổ sung dịch vụ và hoạt động vào chương trình chuyến"
      busy={busy}
      dirty={drafts.length > 0}
      onClose={() => { if (!busy) onClose() }}
      footer={
        <>
          <Button tone="secondary" disabled={busy} onClick={() => setStage('check')}>Quay lại danh sách</Button>
          <Button tone="secondary" disabled={busy} data-overlay-dismiss onClick={onClose}>Đóng</Button>
          <Button
            busy={busy}
            disabled={busy || optionsLoading || Boolean(optionsError) || !options || accessLocked || drafts.length === 0}
            onClick={() => void submitUpdate()}
          >
            Cập nhật ({drafts.length})
          </Button>
        </>
      }
    >
      <div className={styles.programCheckBody}>
        {departure && arrival && (
          <p className={styles.offerMeta}>
            Khung thời gian chuyến (giờ Việt Nam UTC+7): <strong>{journeyTime(departure)}</strong> – <strong>{journeyTime(arrival)}</strong>
          </p>
        )}
        {optionsLoading && <Loading label="Đang tải boong, khu vực và thông tin mặc định từ danh mục…" />}
        {optionsError && (
          <Notice tone="error" title="Chưa tải được lựa chọn boong và khu vực">
            <p>{optionsError}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={() => checkData && void loadSupplementContext(checkData.items)}>
              Tải lại lựa chọn
            </Button>
          </Notice>
        )}
        {submitBanner && (
          <Notice tone={submitBanner.tone} title={submitBanner.title}>
            <p>{submitBanner.detail}</p>
          </Notice>
        )}

        {drafts.map(draft => {
          const itemErr = fieldErrors[draft.key] ?? {}
          const hasItemError = Object.keys(itemErr).length > 0
          return (
            <details key={draft.key} open className={`${styles.offerSection} ${styles.supplementCard}`}>
              <summary>
                <span>
                  {draft.resourceName}{' '}
                  {draft.resourceType === 'ACTIVITY'
                    ? <Badge label="Trên tàu" tone="info" />
                    : <Badge label={draft.requiresSchedule ? 'Dịch vụ đặt lịch' : 'Dịch vụ không cần lịch'} tone="neutral" />}
                </span>
                {hasItemError && <Badge label="Cần kiểm tra" tone="error" />}
              </summary>
              <div className={styles.offerBody}>
                <div className={styles.programTargets}>
                  <span>Áp dụng cho gói: </span>
                  {draft.targets.map(target => (
                    <Badge key={`${target.offerId}:${target.benefitId}`} label={target.offerName} tone="info" />
                  ))}
                </div>

                {itemErr._item && (
                  <Notice tone="error" title="Lỗi thành phần"><p>{itemErr._item}</p></Notice>
                )}

                {draft.resourceType === 'SERVICE' ? (
                  <div className={styles.form}>
                    <Field
                      htmlFor={`supp-deck-${draft.key}`}
                      label="Boong gợi ý bố trí *"
                      hint="Boong là gợi ý. Quản lý tàu sẽ chọn vị trí phục vụ và máy POS thực tế."
                      error={itemErr.serviceDeckId}
                    >
                      <select
                        id={`supp-deck-${draft.key}`}
                        value={draft.serviceDeckId}
                        disabled={busy || optionsLoading || !options}
                        onChange={e => patchDraft(draft.key, { serviceDeckId: e.target.value })}
                      >
                        <option value="">Chọn boong trên tàu</option>
                        {(options?.decks ?? []).map(deck => (
                          <option key={deck.id} value={deck.id}>{deck.name}</option>
                        ))}
                      </select>
                    </Field>

                    <Field
                      htmlFor={`supp-note-${draft.key}`}
                      label="Nhu cầu bố trí *"
                      hint={`${draft.serviceLocationNote.trim().length}/500 ký tự`}
                      error={itemErr.serviceLocationNote}
                    >
                      <textarea
                        id={`supp-note-${draft.key}`}
                        rows={2}
                        placeholder="Nhập ghi chú đề xuất boong, nhu cầu không gian hoặc lưu ý vận hành…"
                        value={draft.serviceLocationNote}
                        disabled={busy}
                        onChange={e => patchDraft(draft.key, { serviceLocationNote: e.target.value })}
                      />
                    </Field>

                    {draft.requiresSchedule && (
                      <>
                        <div className={styles.fieldGrid2}>
                          <DateTime24Field
                            id={`supp-svc-start-${draft.key}`}
                            label="Bắt đầu phục vụ (giờ tàu) *"
                            required
                            value={draft.startsAt}
                            minDate={minDate}
                            maxDate={maxDate}
                            disabled={busy}
                            onChange={val => patchDraft(draft.key, { startsAt: val })}
                          />
                          <DateTime24Field
                            id={`supp-svc-end-${draft.key}`}
                            label="Kết thúc phục vụ (giờ tàu) *"
                            required
                            value={draft.endsAt}
                            minDate={minDate}
                            maxDate={maxDate}
                            disabled={busy}
                            onChange={val => patchDraft(draft.key, { endsAt: val })}
                          />
                        </div>
                        {(itemErr.startsAt || itemErr.endsAt) && (
                          <p role="alert" className={styles.fieldErrorInline}>{itemErr.startsAt ?? itemErr.endsAt}</p>
                        )}
                        <Field htmlFor={`supp-svc-loc-${draft.key}`} label="Địa điểm phục vụ *" error={itemErr.location}>
                          <input
                            id={`supp-svc-loc-${draft.key}`}
                            maxLength={250}
                            value={draft.serviceLocation}
                            disabled={busy}
                            onChange={e => patchDraft(draft.key, { serviceLocation: e.target.value })}
                          />
                        </Field>
                        <div className={styles.fieldGrid2}>
                          <Field htmlFor={`supp-svc-cap-${draft.key}`} label="Sức chứa khách *" error={itemErr.capacity}>
                            <input
                              id={`supp-svc-cap-${draft.key}`}
                              type="number"
                              min={1}
                              step={1}
                              value={draft.serviceCapacity}
                              disabled={busy}
                              onChange={e => patchDraft(draft.key, { serviceCapacity: e.target.value })}
                            />
                          </Field>
                          <Field htmlFor={`supp-svc-staff-${draft.key}`} label="Số nhân viên yêu cầu" error={itemErr.requiredStaffCount}>
                            <input
                              id={`supp-svc-staff-${draft.key}`}
                              type="number"
                              min={1}
                              step={1}
                              value={draft.serviceStaffCount}
                              disabled={busy}
                              onChange={e => patchDraft(draft.key, { serviceStaffCount: e.target.value })}
                            />
                          </Field>
                        </div>
                        {(options?.suppliers?.length ?? 0) > 0 && (
                          <Field htmlFor={`supp-svc-sup-${draft.key}`} label="Nhà cung cấp (tùy chọn)">
                            <select
                              id={`supp-svc-sup-${draft.key}`}
                              value={draft.supplierId}
                              disabled={busy}
                              onChange={e => patchDraft(draft.key, { supplierId: e.target.value })}
                            >
                              <option value="">Không chọn nhà cung cấp</option>
                              {(options?.suppliers ?? []).map(s => (
                                <option key={s.id} value={s.id}>{s.name}</option>
                              ))}
                            </select>
                          </Field>
                        )}
                      </>
                    )}
                  </div>
                ) : (
                  <div className={styles.form}>
                    <div className={styles.fieldGrid2}>
                      <DateTime24Field
                        id={`supp-act-start-${draft.key}`}
                        label="Bắt đầu hoạt động (giờ tàu) *"
                        required
                        value={draft.startTime}
                        minDate={minDate}
                        maxDate={maxDate}
                        disabled={busy}
                        onChange={val => patchDraft(draft.key, { startTime: val })}
                      />
                      <DateTime24Field
                        id={`supp-act-end-${draft.key}`}
                        label="Kết thúc hoạt động (giờ tàu) *"
                        required
                        value={draft.endTime}
                        minDate={minDate}
                        maxDate={maxDate}
                        disabled={busy}
                        onChange={val => patchDraft(draft.key, { endTime: val })}
                      />
                    </div>
                    {(itemErr.startTime || itemErr.endTime) && (
                      <p role="alert" className={styles.fieldErrorInline}>{itemErr.startTime ?? itemErr.endTime}</p>
                    )}

                    <Field htmlFor={`supp-act-area-${draft.key}`} label="Khu vực hoạt động trên tàu" error={itemErr.areaId}>
                      <select
                        id={`supp-act-area-${draft.key}`}
                        value={draft.areaId}
                        disabled={busy || optionsLoading || !options}
                        onChange={e => {
                          const nextAreaId = e.target.value
                          const nextDeck = areaDeckById.get(nextAreaId) ?? ''
                          const nextLoc = areaNameById.get(nextAreaId) ?? draft.activityLocation
                          patchDraft(draft.key, {
                            areaId: nextAreaId,
                            deckId: nextDeck ?? '',
                            activityLocation: nextLoc,
                          })
                        }}
                      >
                        <option value="">Chọn khu vực hoạt động</option>
                        {(options?.activityAreas ?? []).map(area => (
                          <option key={area.id} value={area.id}>{area.name}</option>
                        ))}
                      </select>
                    </Field>

                    <Field htmlFor={`supp-act-loc-${draft.key}`} label="Địa điểm tổ chức *" error={itemErr.activityLocation}>
                      <input
                        id={`supp-act-loc-${draft.key}`}
                        maxLength={250}
                        value={draft.activityLocation}
                        disabled={busy}
                        onChange={e => patchDraft(draft.key, { activityLocation: e.target.value })}
                      />
                    </Field>

                    <Field htmlFor={`supp-act-meet-${draft.key}`} label="Điểm tập trung (tùy chọn)">
                      <input
                        id={`supp-act-meet-${draft.key}`}
                        maxLength={255}
                        value={draft.meetingPoint}
                        disabled={busy}
                        onChange={e => patchDraft(draft.key, { meetingPoint: e.target.value })}
                      />
                    </Field>

                    <div className={styles.fieldGrid2}>
                      <Field htmlFor={`supp-act-cap-${draft.key}`} label="Sức chứa khách" error={itemErr.activityCapacity}>
                        <input
                          id={`supp-act-cap-${draft.key}`}
                          type="number"
                          min={1}
                          step={1}
                          value={draft.activityCapacity}
                          disabled={busy}
                          onChange={e => patchDraft(draft.key, { activityCapacity: e.target.value })}
                        />
                      </Field>
                      <Field htmlFor={`supp-act-staff-${draft.key}`} label="Số nhân viên yêu cầu" error={itemErr.activityStaffCount}>
                        <input
                          id={`supp-act-staff-${draft.key}`}
                          type="number"
                          min={1}
                          step={1}
                          value={draft.activityStaffCount}
                          disabled={busy}
                          onChange={e => patchDraft(draft.key, { activityStaffCount: e.target.value })}
                        />
                      </Field>
                    </div>
                  </div>
                )}
              </div>
            </details>
          )
        })}
      </div>
    </Modal>
  )
}
