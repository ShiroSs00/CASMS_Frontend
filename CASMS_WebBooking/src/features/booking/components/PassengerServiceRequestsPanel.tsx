import { ServiceRescheduleDialog } from './ServiceRescheduleDialog'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, Empty, Field, Modal, Notice, Panel } from '@/shared/ui'
import {
  customerExtrasApi,
  isIdempotencyConflictError,
  isServiceNotRegisteredForCruiseError,
  type CustomerServiceRequest,
  type PassengerCatalogueEntry,
} from '../api/customer-extras-api'
import type { BookingDetail } from '../api/real-booking-api'
import { bookingMoney } from '../model/booking-presentation'
import { bookingWhen } from '../model/real-booking-view'
import {
  applyStaleCatalogueRecovery,
  buildCreatePayloadSignature,
  canCancelServiceRequest,
  canEditServiceRequest,
  resolveIdempotencyKey,
  SERVICE_REQUEST_STATUS_LABELS,
  serviceRequestErrorCopy,
  validateServiceRequestDraft,
  validateServiceRequestUpdate,
  type ServiceRequestDraft,
} from '../model/passenger-service-requests'
import styles from './LiveBooking.module.css'

export function PassengerServiceRequestsPanel({ booking }: { booking: BookingDetail }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(timer) }, [])
  const access = useSessionAccess()
  const activePassengers = booking.passengers.filter(p => p.participationStatus === 'Active')
  const [selectedPassengerId, setSelectedPassengerId] = useState<string>(() => activePassengers[0]?.bookingPassengerId ?? '')
  const effectivePassengerId = activePassengers.some(p => p.bookingPassengerId === selectedPassengerId)
    ? selectedPassengerId
    : (activePassengers[0]?.bookingPassengerId ?? '')

  const canUseServices = booking.bookingStatus === 'Confirmed' && Boolean(effectivePassengerId)
  const [reloadNonce, setReloadNonce] = useState(0)

  const catalogueQuery = useReadQuery(
    `passenger-catalogue:${access.userId ?? ''}:${effectivePassengerId}:${reloadNonce}:${canUseServices}`,
    useCallback(
      signal => (canUseServices ? customerExtrasApi.passengerCatalogue(effectivePassengerId, signal) : Promise.resolve(null)),
      [canUseServices, effectivePassengerId],
    ),
  )

  const requestsQuery = useReadQuery(
    `passenger-service-requests:${access.userId ?? ''}:${booking.bookingId}:${reloadNonce}:${canUseServices}`,
    useCallback(
      signal => (canUseServices ? customerExtrasApi.requests(signal) : Promise.resolve(null)),
      [canUseServices],
    ),
  )

  const [draft, setDraft] = useState<ServiceRequestDraft>({
    serviceId: '',
    serviceScheduleId: '',
    quantity: 1,
    note: '',
  })
  const [attempted, setAttempted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submitSuccess, setSubmitSuccess] = useState('')
  const [submitUnknown, setSubmitUnknown] = useState(false)
  const [staleRecoveryNotice, setStaleRecoveryNotice] = useState('')
  const submitLock = useRef(false)
  const idempotencyRef = useRef<{ signature: string; key: string } | null>(null)

  const [rescheduling, setRescheduling] = useState<CustomerServiceRequest | null>(null)
  const [cancelling, setCancelling] = useState<CustomerServiceRequest | null>(null)
  const [cancelBusy, setCancelBusy] = useState(false)
  const [cancelError, setCancelError] = useState('')
  const cancelLock = useRef(false)

  // Edit modal state (PUT /servicepackage/requests/{id} — strictly { quantity, note })
  const [editing, setEditing] = useState<CustomerServiceRequest | null>(null)
  const [editQuantity, setEditQuantity] = useState(1)
  const [editNote, setEditNote] = useState('')
  const [editBusy, setEditBusy] = useState(false)
  const [editError, setEditError] = useState('')
  const [editSuccess, setEditSuccess] = useState('')
  const editLock = useRef(false)

  if (booking.bookingStatus !== 'Confirmed' || activePassengers.length === 0) {
    return null
  }

  const services = catalogueQuery.data?.services ?? []
  const selectedEntry: PassengerCatalogueEntry | undefined = services.find(s => s.serviceId === draft.serviceId)
  const draftErrors = validateServiceRequestDraft(selectedEntry, draft)
  const passengerRequests = (requestsQuery.data ?? []).filter(
    req => req.bookingPassengerId === effectivePassengerId,
  )

  const refreshAll = () => {
    setReloadNonce(n => n + 1)
    catalogueQuery.retry()
    requestsQuery.retry()
  }

  async function handleCreateSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (submitLock.current || submitting || catalogueQuery.loading || catalogueQuery.error) return
    setAttempted(true)
    setSubmitError('')
    setSubmitSuccess('')
    setStaleRecoveryNotice('')

    const errors = validateServiceRequestDraft(selectedEntry, draft)
    if (errors.serviceId || errors.serviceScheduleId || errors.quantity || errors.note || !selectedEntry) {
      return
    }

    const scheduleId = draft.serviceScheduleId || undefined
    const signature = buildCreatePayloadSignature({
      bookingPassengerId: effectivePassengerId,
      serviceId: selectedEntry.serviceId,
      serviceScheduleId: scheduleId,
      quantity: draft.quantity,
      note: draft.note,
    })
    const idem = resolveIdempotencyKey(idempotencyRef.current, signature)
    idempotencyRef.current = idem

    submitLock.current = true
    setSubmitting(true)
    try {
      await customerExtrasApi.createRequest({
        serviceId: selectedEntry.serviceId,
        bookingPassengerId: effectivePassengerId,
        serviceScheduleId: scheduleId,
        quantity: draft.quantity,
        note: draft.note,
        idempotencyKey: idem.key,
      })
      idempotencyRef.current = null
      setSubmitUnknown(false)
      setDraft({ serviceId: '', serviceScheduleId: '', quantity: 1, note: '' })
      setAttempted(false)
      setSubmitSuccess(`Đã gửi yêu cầu dịch vụ "${selectedEntry.serviceName}" thành công.`)
      refreshAll()
    } catch (cause) {
      const uncertain = !(cause instanceof ApiError) || cause.status === 0 || cause.status >= 500
      if (uncertain) {
        setSubmitUnknown(true)
        setSubmitError('Kết quả gửi yêu cầu chưa xác định do gián đoạn mạng. Bấm "Kiểm tra kết quả vừa gửi" trước khi tạo yêu cầu khác.')
      } else if (isIdempotencyConflictError(cause)) {
        idempotencyRef.current = null
        setSubmitUnknown(false)
        setSubmitError(serviceRequestErrorCopy(cause))
      } else if (isServiceNotRegisteredForCruiseError(cause)) {
        // Workstream D: Stop submission, reload passenger catalogue ONCE, invalidate stale selection,
        // preserve safe quantity/note, and require explicit passenger confirmation (no auto-resubmit).
        idempotencyRef.current = null
        setSubmitUnknown(false)
        setSubmitError(serviceRequestErrorCopy(cause))
        try {
          const refreshed = await customerExtrasApi.passengerCatalogue(effectivePassengerId)
          const recovered = applyStaleCatalogueRecovery(draft, refreshed)
          setDraft(recovered.nextDraft)
          setAttempted(false)
          setStaleRecoveryNotice(
            recovered.selectionInvalidated
              ? 'Dịch vụ vừa chọn không còn nằm trong danh mục khả dụng của chuyến đi và đã được bỏ chọn. Số lượng và ghi chú của bạn vẫn được giữ nguyên — vui lòng chọn lại dịch vụ hợp lệ.'
              : 'Danh mục dịch vụ đã được tải lại. Vui lòng kiểm tra lại khung giờ và xác nhận trước khi gửi lại.',
          )
        } catch {
          setStaleRecoveryNotice('Không thể tải lại danh mục dịch vụ lúc này. Vui lòng bấm "Làm mới danh mục" trước khi thử lại.')
        }
        catalogueQuery.retry()
      } else {
        setSubmitUnknown(false)
        setSubmitError(serviceRequestErrorCopy(cause))
      }
    } finally {
      submitLock.current = false
      setSubmitting(false)
    }
  }

  async function reconcilePendingCreate() {
    const pendingKey = idempotencyRef.current?.key
    if (!pendingKey || submitLock.current) return
    submitLock.current = true
    setSubmitting(true)
    setSubmitError('')
    try {
      const existing = await customerExtrasApi.requestByOperationKey(pendingKey)
      idempotencyRef.current = null
      setSubmitUnknown(false)
      setDraft({ serviceId: '', serviceScheduleId: '', quantity: 1, note: '' })
      setAttempted(false)
      setSubmitSuccess(`Yêu cầu "${existing.serviceName ?? 'dịch vụ'}" đã được ghi nhận trước đó.`)
      refreshAll()
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) {
        setSubmitUnknown(false)
        setSubmitError('Yêu cầu vừa gửi chưa được ghi nhận trên hệ thống. Bạn có thể bấm gửi lại với cùng lựa chọn.')
      } else {
        setSubmitError(serviceRequestErrorCopy(cause))
      }
    } finally {
      submitLock.current = false
      setSubmitting(false)
    }
  }

  async function handleCancelConfirm() {
    if (!cancelling || !canCancelServiceRequest(cancelling) || cancelLock.current || cancelBusy) return
    cancelLock.current = true
    setCancelBusy(true)
    setCancelError('')
    try {
      await customerExtrasApi.cancelRequest(cancelling.id)
      setCancelling(null)
      setEditSuccess('Đã hủy yêu cầu dịch vụ. Chỗ và quyền lợi liên quan đã được giải phóng theo chính sách.')
      refreshAll()
    } catch (cause) {
      setCancelError(serviceRequestErrorCopy(cause))
    } finally {
      cancelLock.current = false
      setCancelBusy(false)
    }
  }

  function openEditModal(req: CustomerServiceRequest) {
    if (!canEditServiceRequest(req)) return
    setEditing(req)
    setEditQuantity(req.quantity)
    setEditNote(req.note ?? '')
    setEditError('')
    setEditSuccess('')
  }

  async function handleUpdateSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!editing || !canEditServiceRequest(editing) || editLock.current || editBusy) return
    const errors = validateServiceRequestUpdate(editQuantity, editNote)
    if (errors.quantity || errors.note) {
      setEditError(errors.quantity ?? errors.note ?? 'Thông tin cập nhật không hợp lệ.')
      return
    }
    editLock.current = true
    setEditBusy(true)
    setEditError('')
    try {
      await customerExtrasApi.updateRequest(editing.id, editQuantity, editNote)
      setEditing(null)
      setEditSuccess('Đã cập nhật yêu cầu dịch vụ thành công.')
      refreshAll()
    } catch (cause) {
      if (isServiceNotRegisteredForCruiseError(cause)) {
        catalogueQuery.retry()
      }
      setEditError(serviceRequestErrorCopy(cause))
    } finally {
      editLock.current = false
      setEditBusy(false)
    }
  }

  const isCatalogueForbidden = catalogueQuery.error instanceof ApiError && catalogueQuery.error.status === 403

  return (
    <Panel>
      <div className={styles.stack}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '20px', fontFamily: 'var(--font-heading)', color: 'var(--brand-navy, #0b2a4a)' }}>
              Dịch vụ dành riêng cho chuyến đi
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: '14px', color: 'var(--text-secondary, #506777)' }}>
              Danh mục dịch vụ được lọc theo đúng chuyến khởi hành và hành khách đã xác nhận.
            </p>
          </div>
          <Button tone="secondary" size="compact" autoWidth disabled={catalogueQuery.loading || submitting} onClick={refreshAll}>
            Làm mới danh mục
          </Button>
        </div>

        {activePassengers.length > 1 && (
          <Field htmlFor="passenger-catalogue-select" label="Chọn hành khách trong đặt chỗ">
            <select
              id="passenger-catalogue-select"
              value={effectivePassengerId}
              disabled={submitting}
              onChange={e => {
                setSelectedPassengerId(e.target.value)
                setDraft({ serviceId: '', serviceScheduleId: '', quantity: 1, note: '' })
                setAttempted(false)
                setSubmitError('')
                setSubmitSuccess('')
                setStaleRecoveryNotice('')
                idempotencyRef.current = null
              }}
            >
              {activePassengers.map(person => (
                <option key={person.bookingPassengerId} value={person.bookingPassengerId}>
                  {person.fullName}
                </option>
              ))}
            </select>
          </Field>
        )}

        {catalogueQuery.loading && (
          <p role="status">Đang tải danh mục dịch vụ khả dụng cho hành khách…</p>
        )}

        {isCatalogueForbidden && (
          <Notice tone="error" title="Không có quyền truy cập danh mục dịch vụ">
            Danh mục dịch vụ này thuộc hành khách của tài khoản khác. Vui lòng đăng nhập đúng tài khoản sở hữu hành khách.
          </Notice>
        )}

        {catalogueQuery.error && !isCatalogueForbidden && (
          <Notice tone="error" title="Chưa tải được danh mục dịch vụ">
            <p>{serviceRequestErrorCopy(catalogueQuery.error)}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={catalogueQuery.retry}>
              Thử tải lại danh mục
            </Button>
          </Notice>
        )}

        {!catalogueQuery.loading && !catalogueQuery.error && catalogueQuery.data && (
          services.length === 0 ? (
            <Empty title="Chưa có dịch vụ khả dụng cho chuyến đi này">
              <p>Hiện chưa có dịch vụ nào được mở đăng ký cho hành khách trên chuyến khởi hành này.</p>
            </Empty>
          ) : (
            <form onSubmit={handleCreateSubmit} noValidate className={styles.stack}>
              <Field
                htmlFor="passenger-service-select"
                label="Chọn dịch vụ *"
                error={attempted ? draftErrors.serviceId : undefined}
              >
                <select
                  id="passenger-service-select"
                  value={draft.serviceId}
                  disabled={submitting}
                  onChange={e => {
                    setDraft(prev => ({ ...prev, serviceId: e.target.value, serviceScheduleId: '' }))
                    setSubmitError('')
                    setStaleRecoveryNotice('')
                  }}
                >
                  <option value="">-- Chọn dịch vụ hợp lệ --</option>
                  {services.map(item => {
                    const soldOut = item.remainingCapacity === 0
                    return (
                      <option key={item.serviceId} value={item.serviceId} disabled={soldOut}>
                        {item.serviceName} · {bookingMoney(item.unitPrice, item.currency)}
                        {item.remainingCapacity != null ? ` (Còn ${item.remainingCapacity})` : ''}
                        {soldOut ? ' — Hết suất' : ''}
                      </option>
                    )
                  })}
                </select>
              </Field>

              {selectedEntry && (
                <div
                  style={{
                    padding: '14px 16px',
                    border: '1px solid var(--border-default, #d5e0e4)',
                    borderRadius: '10px',
                    background: 'var(--surface-warm, #f3ebdd)',
                    display: 'grid',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <strong>{selectedEntry.serviceName}</strong>
                    <Badge
                      label={selectedEntry.remainingCapacity === 0 ? 'Hết suất' : selectedEntry.requiresSchedule ? 'Cần chọn khung giờ' : 'Phục vụ linh hoạt'}
                      tone={selectedEntry.remainingCapacity === 0 ? 'error' : 'info'}
                    />
                  </div>
                  {selectedEntry.description && <p style={{ margin: 0, fontSize: '14px' }}>{selectedEntry.description}</p>}
                  <p style={{ margin: 0, fontSize: '14px', fontVariantNumeric: 'tabular-nums' }}>
                    Đơn giá: <strong>{bookingMoney(selectedEntry.unitPrice, selectedEntry.currency)}</strong>
                    {selectedEntry.unitCode ? ` / ${selectedEntry.unitCode}` : ''}
                    {selectedEntry.remainingCapacity != null ? ` · Còn ${selectedEntry.remainingCapacity} suất` : ''}
                  </p>
                  {selectedEntry.placements.length > 0 && (
                    <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary, #506777)' }}>
                      Vị trí phục vụ: {selectedEntry.placements.map(p => (p.areaName ? `${p.areaName} (${p.deckName})` : p.deckName)).join(', ')}
                    </p>
                  )}
                </div>
              )}

              {selectedEntry && (selectedEntry.requiresSchedule || selectedEntry.schedules.length > 0) && (
                <Field
                  htmlFor="passenger-service-schedule"
                  label={selectedEntry.requiresSchedule ? 'Khung giờ phục vụ *' : 'Khung giờ phục vụ (tùy chọn)'}
                  error={attempted ? draftErrors.serviceScheduleId : undefined}
                >
                  <select
                    id="passenger-service-schedule"
                    value={draft.serviceScheduleId}
                    disabled={submitting}
                    onChange={e => {
                      setDraft(prev => ({ ...prev, serviceScheduleId: e.target.value }))
                      setSubmitError('')
                    }}
                  >
                    <option value="">
                      {selectedEntry.schedules.length === 0 ? 'Chưa có khung giờ mở' : '-- Chọn khung giờ --'}
                    </option>
                    {selectedEntry.schedules.map(sc => (
                      <option key={sc.scheduleId} value={sc.scheduleId} disabled={sc.remainingCapacity < draft.quantity || Date.parse(sc.startsAt) <= now}>
                        {bookingWhen(sc.startsAt)} – {bookingWhen(sc.endsAt)}
                        {sc.location ? ` · ${sc.location}` : ''}
                        {` · ${Math.round((Date.parse(sc.endsAt)-Date.parse(sc.startsAt))/60000)} phút · Còn ${sc.remainingCapacity} chỗ`}
                      </option>
                    ))}
                  </select>
                </Field>
              )}

              <div className={styles.fields}>
                <Field
                  htmlFor="passenger-service-qty"
                  label="Số lượng *"
                  error={attempted ? draftErrors.quantity : undefined}
                >
                  <input
                    id="passenger-service-qty"
                    type="number"
                    min={1}
                    step={1}
                    value={draft.quantity}
                    disabled={submitting}
                    onChange={e => {
                      const next = Number.parseInt(e.target.value, 10)
                      setDraft(prev => ({ ...prev, quantity: Number.isFinite(next) ? next : 0 }))
                      setSubmitError('')
                    }}
                  />
                </Field>
                <Field
                  htmlFor="passenger-service-note"
                  label="Ghi chú cho bộ phận phục vụ (tối đa 500 ký tự)"
                  error={attempted ? draftErrors.note : undefined}
                >
                  <input
                    id="passenger-service-note"
                    type="text"
                    maxLength={500}
                    placeholder="Ví dụ: dị ứng thực phẩm, yêu cầu giờ phục vụ…"
                    value={draft.note}
                    disabled={submitting}
                    onChange={e => {
                      setDraft(prev => ({ ...prev, note: e.target.value }))
                      setSubmitError('')
                    }}
                  />
                </Field>
              </div>

              {staleRecoveryNotice && (
                <Notice tone="warning" title="Danh mục dịch vụ vừa được cập nhật">
                  {staleRecoveryNotice}
                </Notice>
              )}
              {submitError && (
                <Notice tone="error" title={submitUnknown ? 'Chưa xác nhận được kết quả gửi' : 'Chưa thể gửi yêu cầu dịch vụ'}>
                  <p style={{ margin: 0 }}>{submitError}</p>
                  {submitUnknown && (
                    <Button tone="secondary" size="compact" autoWidth disabled={submitting} onClick={() => void reconcilePendingCreate()}>
                      Kiểm tra kết quả vừa gửi
                    </Button>
                  )}
                </Notice>
              )}
              {submitSuccess && (
                <Notice tone="success" title="Đã gửi yêu cầu dịch vụ">
                  {submitSuccess}
                </Notice>
              )}

              <div className={styles.actions}>
                <Button
                  type="submit"
                  tone="primary"
                  autoWidth
                  disabled={submitting || !selectedEntry || selectedEntry.remainingCapacity === 0}
                >
                  {submitting ? 'Đang gửi yêu cầu…' : 'Gửi yêu cầu dịch vụ'}
                </Button>
              </div>
            </form>
          )
        )}

        {/* Existing Passenger Service Requests */}
        <section aria-label="Yêu cầu dịch vụ đã gửi" className={styles.stack} style={{ marginTop: '12px' }}>
          <h3 style={{ margin: 0, fontSize: '16px', color: 'var(--brand-navy, #0b2a4a)' }}>
            Yêu cầu dịch vụ của hành khách ({passengerRequests.length})
          </h3>
          {editSuccess && (
            <Notice tone="success" title="Đã cập nhật yêu cầu dịch vụ">
              {editSuccess}
            </Notice>
          )}
          {requestsQuery.loading && <p role="status">Đang tải danh sách yêu cầu dịch vụ…</p>}
          {requestsQuery.error && (
            <Notice tone="error" title="Chưa tải được danh sách yêu cầu dịch vụ">
              <p>{serviceRequestErrorCopy(requestsQuery.error)}</p>
              <Button tone="secondary" size="compact" autoWidth onClick={requestsQuery.retry}>
                Tải lại yêu cầu
              </Button>
            </Notice>
          )}
          {!requestsQuery.loading && !requestsQuery.error && passengerRequests.length === 0 && (
            <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-secondary, #506777)' }}>
              Hành khách chưa có yêu cầu dịch vụ nào cho chuyến đi này.
            </p>
          )}
          {passengerRequests.length > 0 && (
            <div style={{ display: 'grid', gap: '10px' }}>
              {passengerRequests.map(req => {
                const statusInfo = SERVICE_REQUEST_STATUS_LABELS[req.status] ?? { label: req.status, tone: 'neutral' as const }
                const serviceName = req.serviceName || services.find(s => s.serviceId === req.serviceId)?.serviceName || `Dịch vụ #${req.serviceId.slice(0, 8)}`
                const unitSnapshot = req.fulfillmentUnitCode || req.unitCode
                const editable = canEditServiceRequest(req)
                const cancellable = canCancelServiceRequest(req)
                return (
                  <article
                    key={req.id}
                    style={{
                      border: '1px solid var(--border-default, #d5e0e4)',
                      borderRadius: '10px',
                      padding: '12px 14px',
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                    }}
                  >
                    <div style={{ display: 'grid', gap: '4px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <strong>{serviceName}</strong>
                        <Badge label={statusInfo.label} tone={statusInfo.tone} />
                      </div>
                      <span style={{ fontSize: '13px', color: 'var(--text-secondary, #506777)', fontVariantNumeric: 'tabular-nums' }}>
                        Số lượng: {req.quantity}{unitSnapshot ? ` ${unitSnapshot}` : ''}
                        {req.fareBenefitSnapshotId
                          ? ' · Sử dụng quyền lợi gói'
                          : req.unitPriceSnapshot != null && req.currencySnapshot
                            ? ` · Đơn giá: ${bookingMoney(req.unitPriceSnapshot, req.currencySnapshot)}`
                            : ''}
                        {` · Gửi lúc: ${bookingWhen(req.requestTime)}`}
                      </span>
                      {req.scheduledStart && (
                        <span style={{ fontSize: '13px', fontVariantNumeric: 'tabular-nums' }}>
                          Giờ sử dụng: {bookingWhen(req.scheduledStart)}{req.scheduledEnd ? ` → ${bookingWhen(req.scheduledEnd)}` : ''}
                          {req.location ? ` · ${req.location}` : ''}
                        </span>
                      )}
                      {req.status === 'NO_SHOW' && (
                        <span style={{ fontSize: '13px', color: 'var(--warn, #995700)' }}>
                          Bạn không đến sử dụng lượt đã đặt nên quyền lợi tương ứng đã được tính sử dụng theo chính sách{req.noShowAt ? ` (ghi nhận lúc ${bookingWhen(req.noShowAt)})` : ''}.
                        </span>
                      )}
                      {req.note && <span style={{ fontSize: '13px' }}>Ghi chú: {req.note}</span>}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                      {editable && req.scheduleId && req.assignedUserId == null && (
                        <Button tone="secondary" size="compact" autoWidth onClick={() => setRescheduling(req)}>
                          Đổi giờ sử dụng
                        </Button>
                      )}
                      {editable && (
                        <Button tone="secondary" size="compact" autoWidth onClick={() => openEditModal(req)}>
                          Chỉnh sửa
                        </Button>
                      )}
                      {cancellable && (
                        <Button tone="danger" size="compact" autoWidth onClick={() => { setCancelling(req); setCancelError('') }}>
                          Hủy yêu cầu
                        </Button>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>

        {rescheduling && <ServiceRescheduleDialog key={`${effectivePassengerId}:${rescheduling.id}`} request={rescheduling} passengerId={effectivePassengerId} onClose={() => setRescheduling(null)} onSaved={() => { setRescheduling(null); setEditSuccess('Đã cập nhật giờ sử dụng dịch vụ.'); refreshAll() }}/>}
        {cancelling && (
          <Modal
            busy={cancelBusy}
            title="Hủy yêu cầu dịch vụ"
            onClose={() => { if (!cancelBusy) setCancelling(null) }}
            footer={
              <>
                <Button tone="secondary" disabled={cancelBusy} onClick={() => setCancelling(null)}>
                  Quay lại
                </Button>
                <Button tone="danger" busy={cancelBusy} disabled={cancelBusy} onClick={() => void handleCancelConfirm()}>
                  Xác nhận hủy yêu cầu
                </Button>
              </>
            }
          >
            <div className={styles.stack}>
              <p style={{ margin: 0 }}>
                Xác nhận hủy yêu cầu <strong>{cancelling.serviceName || services.find(s => s.serviceId === cancelling.serviceId)?.serviceName || 'dịch vụ'}</strong> (số lượng {cancelling.quantity})?
              </p>
              <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-secondary, #506777)' }}>
                Chỗ đã giữ và quyền lợi tương ứng sẽ được hoàn lại theo chính sách áp dụng.
              </p>
              {cancelError && <Notice tone="error" title="Chưa thể hủy yêu cầu">{cancelError}</Notice>}
            </div>
          </Modal>
        )}
        {editing && (
          <Modal
            busy={editBusy}
            title="Chỉnh sửa yêu cầu dịch vụ"
            onClose={() => { if (!editBusy) setEditing(null) }}
            footer={
              <>
                <Button tone="secondary" disabled={editBusy} onClick={() => setEditing(null)}>
                  Hủy
                </Button>
                <Button type="submit" form="passenger-service-edit-form" disabled={editBusy}>
                  {editBusy ? 'Đang lưu…' : 'Lưu thay đổi'}
                </Button>
              </>
            }
          >
            <form id="passenger-service-edit-form" onSubmit={handleUpdateSubmit} noValidate className={styles.stack}>
              <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-secondary, #506777)' }}>
                Chỉ cho phép thay đổi số lượng và ghi chú khi yêu cầu đang ở trạng thái Đã gửi yêu cầu.
              </p>
              <Field htmlFor="edit-service-qty" label="Số lượng *">
                <input
                  id="edit-service-qty"
                  type="number"
                  min={1}
                  step={1}
                  value={editQuantity}
                  disabled={editBusy}
                  onChange={e => {
                    const next = Number.parseInt(e.target.value, 10)
                    setEditQuantity(Number.isFinite(next) ? next : 0)
                    setEditError('')
                  }}
                />
              </Field>
              <Field htmlFor="edit-service-note" label="Ghi chú (tối đa 500 ký tự)">
                <textarea
                  id="edit-service-note"
                  rows={3}
                  maxLength={500}
                  value={editNote}
                  disabled={editBusy}
                  onChange={e => {
                    setEditNote(e.target.value)
                    setEditError('')
                  }}
                />
              </Field>
              {editError && (
                <Notice tone="error" title="Chưa thể cập nhật yêu cầu">
                  {editError}
                </Notice>
              )}
            </form>
          </Modal>
        )}
      </div>
    </Panel>
  )
}
