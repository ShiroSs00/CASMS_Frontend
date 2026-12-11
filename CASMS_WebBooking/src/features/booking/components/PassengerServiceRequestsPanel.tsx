import { ServiceRescheduleDialog } from './ServiceRescheduleDialog'
import { useCallback, useEffect, useRef, useState } from 'react'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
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

// Persist only a non-reversible payload fingerprint, never passenger free-text notes.
async function requestFingerprint(signature: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(signature))
  return 'sha256:' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function PassengerServiceRequestsPanel({ booking }: { booking: BookingDetail }) {
  const access = useSessionAccess()
  const activePassengers = booking.passengers.filter(p => p.participationStatus === 'Active')
  const [selectedPassengerId, setSelectedPassengerId] = useState<string>(() => activePassengers[0]?.bookingPassengerId ?? '')
  const effectivePassengerId = activePassengers.some(p => p.bookingPassengerId === selectedPassengerId)
    ? selectedPassengerId
    : (activePassengers[0]?.bookingPassengerId ?? '')

  return <PassengerServiceRequestsContent
    key={JSON.stringify([access.userId, booking.bookingId, booking.cruiseId, effectivePassengerId, access.status, access.roles, access.permissions])}
    booking={booking} activePassengers={activePassengers} effectivePassengerId={effectivePassengerId}
    onSelectPassenger={setSelectedPassengerId}
  />
}

function PassengerServiceRequestsContent({ booking, activePassengers, effectivePassengerId, onSelectPassenger }: {
  booking: BookingDetail
  activePassengers: BookingDetail['passengers']
  effectivePassengerId: string
  onSelectPassenger: (id: string) => void
}) {
  const access = useSessionAccess()
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(timer) }, [])
  const canUseServices = booking.bookingStatus === 'Confirmed' && Boolean(effectivePassengerId)
  const [reloadNonce, setReloadNonce] = useState(0)

  const catalogueQuery = useReadQuery(
    `passenger-catalogue:${access.userId ?? ''}:${effectivePassengerId}:${reloadNonce}:${canUseServices}`,
    useCallback(
      signal => (canUseServices ? customerExtrasApi.passengerCatalogue(effectivePassengerId, signal, booking.cruiseId) : Promise.resolve(null)),
      [canUseServices, effectivePassengerId, booking.cruiseId],
    ),
  )

  const requestsQuery = useReadQuery(
    `passenger-service-requests:${access.userId ?? ''}:${booking.bookingId}:${reloadNonce}:${canUseServices}`,
    useCallback(
      signal => (canUseServices ? customerExtrasApi.requests(signal) : Promise.resolve(null)),
      [canUseServices],
    ),
  )

  const recoveryKey = `service-request-pending:${access.userId}:${booking.bookingId}:${effectivePassengerId}:${booking.cruiseId}`
  const [restoredIntent] = useState<{ signature: string; key: string } | null>(() => {
    try {
      let raw = sessionStorage.getItem(recoveryKey)
      const legacyKey = `service-request-pending:${access.userId}:${booking.bookingId}:${effectivePassengerId}`
      const legacyRaw = sessionStorage.getItem(legacyKey)
      if (!raw && legacyRaw) {
        const previous = JSON.parse(legacyRaw)
        raw = JSON.stringify({ key: typeof previous?.key === 'string' ? previous.key : '', signature: 'unverifiable' })
        sessionStorage.setItem(recoveryKey, raw)
        sessionStorage.removeItem(legacyKey)
      }
      if (!raw) return null
      const value = JSON.parse(raw)
      if (value && typeof value.key === 'string' && value.key.length <= 100
        && typeof value.signature === 'string' && /^sha256:[a-f0-9]{64}$/.test(value.signature)) {
        return { key: value.key, signature: value.signature }
      }
      // Preserve an old/corrupt operation reference without retaining legacy plaintext notes.
      const legacy = { key: typeof value?.key === 'string' && value.key.length <= 100 ? value.key : '', signature: 'unverifiable' }
      sessionStorage.setItem(recoveryKey, JSON.stringify(legacy))
      return legacy
    } catch { return { key: '', signature: 'unverifiable' } }
  })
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
  const [submitUnknown, setSubmitUnknown] = useState(Boolean(restoredIntent))
  const [staleRecoveryNotice, setStaleRecoveryNotice] = useState('')
  const [readbackWarning, setReadbackWarning] = useState('')
  const [pendingChange, setPendingChange] = useState<{ kind: 'edit' | 'cancel'; id: string; quantity?: number; note?: string } | null>(null)
  const submitLock = useRef(false)
  const idempotencyRef = useRef<{ signature: string; key: string } | null>(restoredIntent)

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

  async function readbackAfterMutation() {
    try {
      await Promise.all([
        customerExtrasApi.requests(),
        customerExtrasApi.passengerCatalogue(effectivePassengerId, undefined, booking.cruiseId),
      ])
      setReadbackWarning('')
    } catch {
      setReadbackWarning('Thao tác đã được ghi nhận, nhưng chưa tải lại được yêu cầu và quyền sử dụng. Hãy làm mới danh mục; không gửi lại thao tác vừa thực hiện.')
    }
    refreshAll()
  }

  async function handleCreateSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (submitLock.current || submitting || submitUnknown || pendingChange || catalogueQuery.loading || catalogueQuery.error) return
    setAttempted(true)
    setSubmitError('')
    setSubmitSuccess('')
    setStaleRecoveryNotice('')

    const errors = validateServiceRequestDraft(selectedEntry, draft)
    if (errors.serviceId || errors.serviceScheduleId || errors.quantity || errors.note || !selectedEntry) {
      return
    }

    const scheduleId = draft.serviceScheduleId || undefined
    submitLock.current = true
    setSubmitting(true)
    let submitted = false
    try {
      const signature = await requestFingerprint(JSON.stringify([
        access.userId, booking.bookingId, booking.cruiseId,
        buildCreatePayloadSignature({ bookingPassengerId: effectivePassengerId, serviceId: selectedEntry.serviceId, serviceScheduleId: scheduleId, quantity: draft.quantity, note: draft.note }),
      ]))
      if (!mounted.current) return
      const idem = resolveIdempotencyKey(idempotencyRef.current, signature)
      idempotencyRef.current = idem
      try { sessionStorage.setItem(recoveryKey, JSON.stringify(idem)) }
      catch { setSubmitError('Chưa lưu được tham chiếu yêu cầu. Chưa gửi yêu cầu dịch vụ; hãy kiểm tra bộ nhớ trình duyệt.'); return }
      submitted = true
      await customerExtrasApi.createRequest({
        serviceId: selectedEntry.serviceId,
        bookingPassengerId: effectivePassengerId,
        serviceScheduleId: scheduleId,
        quantity: draft.quantity,
        note: draft.note,
        idempotencyKey: idem.key,
      })
      try { sessionStorage.removeItem(recoveryKey) } catch { /* Keep the operation reference for later readback. */ }
      idempotencyRef.current = null
      setSubmitUnknown(false)
      setDraft({ serviceId: '', serviceScheduleId: '', quantity: 1, note: '' })
      setAttempted(false)
      setSubmitSuccess(`Đã gửi yêu cầu dịch vụ "${selectedEntry.serviceName}" thành công.`)
      await readbackAfterMutation()
    } catch (cause) {
      if (!mounted.current) return
      const uncertain = submitted && (mutationOutcomeUnknown(cause) || cause instanceof ApiError && cause.status === 429)
      if (!uncertain) { try { sessionStorage.removeItem(recoveryKey) } catch { /* Retain intent for readback if storage is unavailable. */ } }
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
          const refreshed = await customerExtrasApi.passengerCatalogue(effectivePassengerId, undefined, booking.cruiseId)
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
        setSubmitError(submitted ? serviceRequestErrorCopy(cause) : 'Chưa xác minh được tham chiếu yêu cầu. Chưa gửi yêu cầu dịch vụ; hãy kiểm tra trình duyệt và thử lại.')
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
      const signature = await requestFingerprint(JSON.stringify([
        access.userId, booking.bookingId, booking.cruiseId,
        buildCreatePayloadSignature({ bookingPassengerId: existing.bookingPassengerId ?? '', serviceId: existing.serviceId, serviceScheduleId: existing.scheduleId ?? undefined, quantity: existing.quantity, note: existing.note ?? '' }),
      ]))
      if (!mounted.current) return
      if (signature !== idempotencyRef.current?.signature || existing.bookingPassengerId !== effectivePassengerId) throw new Error('Yêu cầu đọc lại không khớp hành khách hoặc dữ liệu đã gửi. Vui lòng liên hệ bộ phận hỗ trợ.')
      try { sessionStorage.removeItem(recoveryKey) } catch { /* Keep the operation reference for later readback. */ }
      idempotencyRef.current = null
      setSubmitUnknown(false)
      setDraft({ serviceId: '', serviceScheduleId: '', quantity: 1, note: '' })
      setAttempted(false)
      setSubmitSuccess(`Yêu cầu "${existing.serviceName ?? 'dịch vụ'}" đã được ghi nhận trước đó.`)
      await readbackAfterMutation()
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) {
        setSubmitUnknown(true)
        setSubmitError('Chưa tìm thấy yêu cầu vừa gửi. Kết quả vẫn cần đối chiếu; hãy kiểm tra lại sau hoặc liên hệ bộ phận hỗ trợ, không tạo yêu cầu khác.')
      } else {
        setSubmitError(serviceRequestErrorCopy(cause))
      }
    } finally {
      submitLock.current = false
      setSubmitting(false)
    }
  }

  async function reconcilePendingChange() {
    if (!pendingChange || editLock.current || cancelLock.current) return
    editLock.current = true
    try {
      const saved = await customerExtrasApi.request(pendingChange.id)
      const matched = saved.bookingPassengerId === effectivePassengerId && (pendingChange.kind === 'cancel'
        ? saved.status === 'CANCELLED'
        : saved.quantity === pendingChange.quantity && (saved.note ?? '') === pendingChange.note)
      if (!matched) { setReadbackWarning('Trạng thái đọc lại chưa xác nhận được thao tác vừa gửi. Hãy kiểm tra lại sau hoặc liên hệ bộ phận hỗ trợ; không gửi lại thao tác.'); return }
      // Matching current values do not identify which request committed.
      setReadbackWarning('Dữ liệu hiện tại khớp nội dung cần cập nhật, nhưng chưa xác định được kết quả của thao tác đã gửi. Không gửi lại thao tác; liên hệ bộ phận hỗ trợ để đối chiếu.')
    } catch {
      setReadbackWarning('Chưa tải lại được yêu cầu vừa cập nhật. Hãy kiểm tra lại kết quả; không gửi lại thao tác.')
    } finally { editLock.current = false }
  }

  async function handleCancelConfirm() {
    if (pendingChange || !cancelling || !canCancelServiceRequest(cancelling) || cancelLock.current || cancelBusy) return
    cancelLock.current = true
    setCancelBusy(true)
    setCancelError('')
    try {
      await customerExtrasApi.cancelRequest(cancelling.id)
      setCancelling(null)
      setEditSuccess('Đã hủy yêu cầu dịch vụ. Chỗ và quyền lợi liên quan đã được giải phóng theo chính sách.')
      await readbackAfterMutation()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) {
        setPendingChange({ kind: 'cancel', id: cancelling.id })
        setCancelError('Chưa xác định được kết quả hủy. Kiểm tra lại kết quả trước khi tiếp tục.')
      } else setCancelError(serviceRequestErrorCopy(cause))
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
    if (pendingChange || !editing || !canEditServiceRequest(editing) || editLock.current || editBusy) return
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
      await readbackAfterMutation()
    } catch (cause) {
      if (isServiceNotRegisteredForCruiseError(cause)) {
        catalogueQuery.retry()
      }
      if (mutationOutcomeUnknown(cause)) {
        setPendingChange({ kind: 'edit', id: editing.id, quantity: editQuantity, note: editNote.trim() })
        setEditError('Chưa xác định được kết quả cập nhật. Kiểm tra lại kết quả trước khi tiếp tục.')
      } else setEditError(serviceRequestErrorCopy(cause))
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
              disabled={submitting || submitUnknown || Boolean(pendingChange) || editBusy || cancelBusy || Boolean(editing || cancelling || rescheduling)}
              onChange={e => {
                onSelectPassenger(e.target.value)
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

        {submitUnknown && <Notice tone="warning" title="Chưa xác nhận được kết quả gửi">
          <p>{submitError || 'Có yêu cầu dịch vụ chưa xác định kết quả. Kiểm tra kết quả trước khi tiếp tục.'}</p>
          <Button tone="secondary" size="compact" autoWidth disabled={submitting} onClick={() => void reconcilePendingCreate()}>Kiểm tra kết quả vừa gửi</Button>
        </Notice>}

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
                  disabled={submitting || submitUnknown}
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
                    disabled={submitting || submitUnknown}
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
                    disabled={submitting || submitUnknown}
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
                    disabled={submitting || submitUnknown}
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
              {submitError && !submitUnknown && (
                <Notice tone="error" title={submitUnknown ? 'Chưa xác nhận được kết quả gửi' : 'Chưa thể gửi yêu cầu dịch vụ'}>
                  <p style={{ margin: 0 }}>{submitError || 'Có yêu cầu dịch vụ chưa xác định kết quả. Kiểm tra kết quả trước khi tiếp tục.'}</p>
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
                  disabled={submitting || submitUnknown || !selectedEntry || selectedEntry.remainingCapacity === 0}
                >
                  {submitting ? 'Đang gửi yêu cầu…' : 'Gửi yêu cầu dịch vụ'}
                </Button>
              </div>
            </form>
          )
        )}

        {readbackWarning && <Notice tone="warning" title="Cần tải lại dữ liệu dịch vụ">{readbackWarning}</Notice>}

        {pendingChange && <Notice tone="warning" title="Cần đối chiếu yêu cầu vừa cập nhật"><Button tone="secondary" onClick={() => void reconcilePendingChange()}>Kiểm tra kết quả cập nhật</Button></Notice>}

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
                const statusInfo = SERVICE_REQUEST_STATUS_LABELS[req.status] ?? { label: 'Chưa xác định trạng thái', tone: 'neutral' as const }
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
                <Button tone="danger" busy={cancelBusy} disabled={cancelBusy || Boolean(pendingChange)} onClick={() => void handleCancelConfirm()}>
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
              {cancelError && <Notice tone="error" title="Chưa thể hủy yêu cầu">{cancelError}{pendingChange && <Button tone="secondary" onClick={() => void reconcilePendingChange()}>Kiểm tra kết quả cập nhật</Button>}</Notice>}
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
                <Button type="submit" form="passenger-service-edit-form" disabled={editBusy || Boolean(pendingChange)}>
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
                  {pendingChange && <Button tone="secondary" onClick={() => void reconcilePendingChange()}>Kiểm tra kết quả cập nhật</Button>}
                </Notice>
              )}
            </form>
          </Modal>
        )}
      </div>
    </Panel>
  )
}
