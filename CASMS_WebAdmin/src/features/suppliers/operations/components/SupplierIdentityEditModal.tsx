import { useRef, useState, type FormEvent } from 'react'
import { ApiError } from '@/shared/api/client'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Button, Field, Modal, Notice } from '@/shared/ui'
import controls from '@/shared/ui/Controls.module.css'
import {
  buildSupplierIdentityPutPayload,
  hasConcurrentSupplierChange,
  isSupplierNameChangeCritical,
  supplierApi,
  supplierMatchesPutPayload,
  type SupplierDto,
  type SupplierRequest,
} from '../../api/supplier-api'
import { formatSupplierV3Error } from '../model/supplier-v3'
import styles from './SupplierOperations.module.css'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function SupplierIdentityEditModal({
  rawSupplier,
  onClose,
  onSaved,
}: {
  rawSupplier: SupplierDto
  onClose: () => void
  onSaved: () => Promise<void> | void
}) {
  const [baseline, setBaseline] = useState<SupplierDto>(rawSupplier)
  const [supplierName, setSupplierName] = useState(rawSupplier.supplierName)
  const [contactName, setContactName] = useState(rawSupplier.contactName ?? '')
  const [contactPhone, setContactPhone] = useState(rawSupplier.contactPhone ?? '')
  const [contactEmail, setContactEmail] = useState(rawSupplier.contactEmail ?? '')
  const [ackNameDowngrade, setAckNameDowngrade] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [concurrentLatest, setConcurrentLatest] = useState<SupplierDto | null>(null)
  const [pendingPayload, setPendingPayload] = useState<SupplierRequest | null>(null)
  const [discardConfirm, setDiscardConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)

  const dirty =
    supplierName !== baseline.supplierName
    || contactName !== (baseline.contactName ?? '')
    || contactPhone !== (baseline.contactPhone ?? '')
    || contactEmail !== (baseline.contactEmail ?? '')

  const nameDowngradeRequired = isSupplierNameChangeCritical(baseline, supplierName)

  const requestClose = () => {
    if (busy) return
    if (dirty && !discardConfirm) {
      setDiscardConfirm(true)
      return
    }
    onClose()
  }

  const reloadFromServer = (latest: SupplierDto) => {
    setBaseline(latest)
    setSupplierName(latest.supplierName)
    setContactName(latest.contactName ?? '')
    setContactPhone(latest.contactPhone ?? '')
    setContactEmail(latest.contactEmail ?? '')
    setAckNameDowngrade(false)
    setConcurrentLatest(null)
    setError(null)
    setFieldErrors({})
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (lock.current || pendingPayload) return

    const errs: Record<string, string> = {}
    const trimmedName = supplierName.trim()
    const trimmedContact = contactName.trim()
    const trimmedPhone = contactPhone.trim()
    const trimmedEmail = contactEmail.trim()

    if (!trimmedName) errs.supplierName = 'Nhập tên nhà cung ứng.'
    else if (trimmedName.length > 250) errs.supplierName = 'Tên nhà cung ứng không vượt quá 250 ký tự.'
    if (!trimmedContact) errs.contactName = 'Nhập tên người liên hệ chính.'
    else if (trimmedContact.length > 200) errs.contactName = 'Tên người liên hệ không vượt quá 200 ký tự.'
    if (trimmedPhone.length > 50) errs.contactPhone = 'Số điện thoại không vượt quá 50 ký tự.'
    if (trimmedEmail && !EMAIL_PATTERN.test(trimmedEmail)) errs.contactEmail = 'Địa chỉ email không hợp lệ.'
    if (nameDowngradeRequired && !ackNameDowngrade) {
      errs.ack = 'Vui lòng xác nhận hiểu rõ ảnh hưởng xác minh và trạng thái hoạt động trước khi đổi tên.'
    }

    setFieldErrors(errs)
    if (Object.keys(errs).length > 0) return

    lock.current = true
    setBusy(true)
    setError(null)
    setConcurrentLatest(null)

    const payload = buildSupplierIdentityPutPayload(baseline, {
      supplierName: trimmedName,
      contactName: trimmedContact,
      contactPhone: trimmedPhone,
      contactEmail: trimmedEmail,
    })

    try {
      // Pre-save baseline check to prevent silently overwriting concurrent updates.
      const latest = await supplierApi.getRaw(baseline.supplierId)
      if (hasConcurrentSupplierChange(baseline, latest)) {
        setConcurrentLatest(latest)
        setError('Hồ sơ nhà cung ứng vừa được cập nhật ở nơi khác. Hãy tải lại dữ liệu mới nhất trước khi lưu.')
        return
      }

      await supplierApi.update(baseline.supplierId, payload)
      await onSaved()
      onClose()
    } catch (cause) {
      if (mutationOutcomeUnknown(cause)) {
        setPendingPayload(payload)
      }
      if (cause instanceof ApiError && cause.status === 409) {
        setError('Tên nhà cung ứng đã tồn tại trong hệ thống.')
      } else {
        setError(formatSupplierV3Error(cause, 'Không thể cập nhật thông tin định danh nhà cung ứng.'))
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const reconcilePending = async () => {
    if (!pendingPayload || lock.current) return
    lock.current = true
    setBusy(true)
    try {
      const latest = await supplierApi.getRaw(baseline.supplierId)
      if (latest.updatedAt !== baseline.updatedAt && supplierMatchesPutPayload(latest, pendingPayload)) {
        setPendingPayload(null)
        await onSaved()
        onClose()
        return
      }
      setError('Dữ liệu trên máy chủ vẫn chưa phản ánh lần lưu trước. Tiếp tục giữ khóa để tránh ghi đè trùng lặp.')
    } catch (cause) {
      setError(formatSupplierV3Error(cause, 'Chưa đọc được dữ liệu hiện hành từ máy chủ.'))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <Modal
      busy={busy}
      title="Chỉnh sửa thông tin định danh và liên hệ"
      description={baseline.supplierName}
      onClose={requestClose}
      footer={
        <div className={styles.actionRowEnd}>
          <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={requestClose}>
            Hủy
          </Button>
          <Button
            type="submit"
            form="supplier-identity-edit-form"
            size="compact"
            autoWidth
            busy={busy}
            disabled={busy || Boolean(pendingPayload) || Boolean(concurrentLatest)}
          >
            Lưu thay đổi
          </Button>
        </div>
      }
    >
      <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
        {discardConfirm && (
          <Notice tone="warning" title="Có thay đổi chưa được lưu">
            <p>Bạn có chắc muốn đóng và hủy các thay đổi đang nhập?</p>
            <div className={styles.actionRow} style={{ marginTop: 'var(--space-2)' }}>
              <Button tone="secondary" size="compact" autoWidth onClick={() => setDiscardConfirm(false)}>
                Tiếp tục chỉnh sửa
              </Button>
              <Button tone="danger" size="compact" autoWidth onClick={onClose}>
                Hủy thay đổi
              </Button>
            </div>
          </Notice>
        )}

        {error && (
          <Notice tone="error" title="Chưa thể lưu thông tin" role="alert">
            <p>{error}</p>
            {concurrentLatest && (
              <Button tone="secondary" size="compact" autoWidth onClick={() => reloadFromServer(concurrentLatest)}>
                Tải lại dữ liệu mới nhất
              </Button>
            )}
          </Notice>
        )}

        {pendingPayload && (
          <Notice tone="warning" title="Cần đối chiếu kết quả lưu trước khi gửi lại">
            <p>Không tự động gửi lại yêu cầu cập nhật. Hãy đọc lại dữ liệu mới nhất từ máy chủ.</p>
            <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={() => void reconcilePending()}>
              Đọc lại từ máy chủ
            </Button>
          </Notice>
        )}

        <form id="supplier-identity-edit-form" noValidate onSubmit={(e) => void handleSubmit(e)} style={{ display: 'grid', gap: 'var(--space-3)' }}>
          <Field htmlFor="sup-edit-name" label="Tên nhà cung ứng *" error={fieldErrors.supplierName}>
            <input
              id="sup-edit-name"
              className={controls.input}
              maxLength={250}
              disabled={busy || Boolean(pendingPayload)}
              value={supplierName}
              onChange={(e) => {
                setSupplierName(e.target.value)
                setAckNameDowngrade(false)
                setFieldErrors((prev) => ({ ...prev, supplierName: '', ack: '' }))
              }}
              required
            />
          </Field>

          {nameDowngradeRequired && (
            <Notice tone="warning" title="Cảnh báo ảnh hưởng xác minh hồ sơ">
              <p>
                Nhà cung ứng hiện đã xác minh. Việc thay đổi tên pháp lý sẽ tự động chuyển trạng thái xác minh về{' '}
                <strong>Chờ xác minh</strong> và tạm ngưng trạng thái hoạt động (nếu đang hoạt động) theo quy tắc máy chủ.
              </p>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', marginTop: 'var(--space-2)' }}>
                <input
                  id="sup-edit-name-ack"
                  type="checkbox"
                  checked={ackNameDowngrade}
                  onChange={(e) => {
                    setAckNameDowngrade(e.target.checked)
                    setFieldErrors((prev) => ({ ...prev, ack: '' }))
                  }}
                />
                <span>Tôi hiểu và đồng ý chuyển hồ sơ về trạng thái cần xác minh lại</span>
              </label>
              {fieldErrors.ack && <div className={styles.dangerText}>{fieldErrors.ack}</div>}
            </Notice>
          )}

          <Field htmlFor="sup-edit-contact-name" label="Người liên hệ chính *" error={fieldErrors.contactName}>
            <input
              id="sup-edit-contact-name"
              className={controls.input}
              maxLength={200}
              disabled={busy || Boolean(pendingPayload)}
              value={contactName}
              onChange={(e) => {
                setContactName(e.target.value)
                setFieldErrors((prev) => ({ ...prev, contactName: '' }))
              }}
              required
            />
          </Field>

          <Field htmlFor="sup-edit-contact-phone" label="Số điện thoại" error={fieldErrors.contactPhone}>
            <input
              id="sup-edit-contact-phone"
              className={controls.input}
              maxLength={50}
              disabled={busy || Boolean(pendingPayload)}
              value={contactPhone}
              onChange={(e) => {
                setContactPhone(e.target.value)
                setFieldErrors((prev) => ({ ...prev, contactPhone: '' }))
              }}
            />
          </Field>

          <Field htmlFor="sup-edit-contact-email" label="Email liên hệ" error={fieldErrors.contactEmail}>
            <input
              id="sup-edit-contact-email"
              type="email"
              className={controls.input}
              maxLength={255}
              disabled={busy || Boolean(pendingPayload)}
              value={contactEmail}
              onChange={(e) => {
                setContactEmail(e.target.value)
                setFieldErrors((prev) => ({ ...prev, contactEmail: '' }))
              }}
            />
          </Field>
        </form>
      </div>
    </Modal>
  )
}
