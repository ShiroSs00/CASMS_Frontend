import { useRef, useState, type FormEvent } from 'react'
import { ApiError } from '@/shared/api'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Button, Field, Modal, Notice } from '@/shared/ui'
import { asmSupplyApi } from '../api/asm-v3-api'
import type { SupplyOccurrence } from '../model/service-supply'
import styles from './ServiceSupply.module.css'

export type ServicePriceWriteStatus = 'acknowledged' | 'unknown'

export function ServiceSalePriceEditor({
  cruiseId, occurrence, revision, blockedReason, writeStatus, onWriteStatus, onClose, onRefresh,
}: {
  cruiseId: string
  occurrence: SupplyOccurrence
  revision: number
  blockedReason: string | null
  writeStatus?: ServicePriceWriteStatus
  onWriteStatus: (status: ServicePriceWriteStatus) => void
  onClose: () => void
  onRefresh: () => void
}) {
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [forbidden, setForbidden] = useState(false)
  const lock = useRef(false)
  const canEdit = blockedReason === null && !writeStatus && !forbidden
  const dirty = Boolean(amount || reason)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (lock.current || !canEdit) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await asmSupplyApi.saveServiceSalePrice(cruiseId, occurrence.id, revision, amount, reason)
      // A successful PUT acknowledges the write, but cannot verify the live schedule.
      onWriteStatus('acknowledged')
      onRefresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa cập nhật được giá bán lịch dịch vụ.')
      if (mutationOutcomeUnknown(cause)) onWriteStatus('unknown')
      if (cause instanceof ApiError && [401, 403, 409].includes(cause.status)) {
        setForbidden(true)
        onRefresh()
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return <Modal variant="drawer" title="Giá bán lịch dịch vụ" description={occurrence.name}
    busy={busy} dirty={dirty && !writeStatus} onClose={onClose} footer={<>
      <Button tone="secondary" disabled={busy} data-overlay-dismiss onClick={onClose}>Đóng</Button>
      {canEdit && <Button type="submit" form="service-sale-price-form" disabled={busy} busy={busy}>Lưu giá bán</Button>}
    </>}>
    <form id="service-sale-price-form" className={styles.form} onSubmit={submit} noValidate>
      {blockedReason && <Notice title="Chưa thể điều chỉnh giá bán" tone="warning">{blockedReason}</Notice>}
      {forbidden && !blockedReason && <Notice title="Giá bán đang ở chế độ chỉ đọc" tone="warning">Đối chiếu phân công và phiên bản hồ sơ.</Notice>}
      {error && <Notice title="Chưa hoàn tất cập nhật giá bán" tone="error">{error}</Notice>}
      {writeStatus && <Notice title={writeStatus === 'acknowledged' ? 'Máy chủ đã xác nhận ghi giá' : 'Chưa rõ kết quả ghi giá'} tone="warning">
        Chưa đọc lại được giá hiện hành của lịch. Cần xác minh giá từ hồ sơ trước khi gửi yêu cầu khác.
      </Notice>}
      {(canEdit || dirty) && <fieldset disabled={busy || !canEdit} className={styles.form}>
        <Field htmlFor="service-sale-amount" label="Giá bán lịch dịch vụ (VND)" hint="Số nguyên từ 0 trở lên, tối đa 15 chữ số.">
          <input id="service-sale-amount" inputMode="numeric" value={amount} onChange={event => setAmount(event.target.value)} required />
        </Field>
        <Field htmlFor="service-sale-reason" label="Lý do điều chỉnh giá">
          <textarea id="service-sale-reason" maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} required />
        </Field>
      </fieldset>}
    </form>
  </Modal>
}
