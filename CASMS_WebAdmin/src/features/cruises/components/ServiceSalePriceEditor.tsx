import { useRef, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '@/shared/api'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Button, Field, Modal, Notice } from '@/shared/ui'
import { asmSupplyApi, type ServiceSalePriceView } from '../api/asm-v3-api'
import type { SupplyOccurrence } from '../model/service-supply'
import styles from './ServiceSupply.module.css'

/** V3 occurrence sale price; independent of supplier cost and the shared service catalog. */
export function ServiceSalePriceEditor({ cruiseId, occurrence, revision, canEdit, onClose, onRefresh, onSaved }: {
  cruiseId: string; occurrence: SupplyOccurrence; revision: number; canEdit: boolean
  onClose: () => void; onRefresh: () => void; onSaved: () => void
}) {
  const [amount, setAmount] = useState(''), [reason, setReason] = useState(''), [error, setError] = useState('')
  const [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false), [forbidden, setForbidden] = useState(false)
  const [saved, setSaved] = useState<ServiceSalePriceView | null>(null)
  const lock = useRef(false)
  async function readback(value: ServiceSalePriceView) {
    const context = await apiRequest<{ windows: { expectedRevision: number } }>(`/cruise-work/${encodeURIComponent(cruiseId)}/program-context`)
    if (!context?.windows || !Number.isSafeInteger(context.windows.expectedRevision) || context.windows.expectedRevision < value.cruiseRevision) {
      throw new ApiError('Chưa xác minh được phiên bản hồ sơ sau khi cập nhật giá.', 502)
    }
    // The PUT response verifies the exact amount, currency, reason and occurrence. GET verifies the resulting cruise revision.
    onSaved()
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (lock.current || !canEdit || forbidden || uncertain) return
    lock.current = true; setBusy(true); setError('')
    let result: ServiceSalePriceView | null = null
    try {
      result = await asmSupplyApi.saveServiceSalePrice(cruiseId, occurrence.id, revision, amount, reason)
      setSaved(result)
      await readback(result)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa cập nhật được giá bán lịch dịch vụ.')
      if (result || mutationOutcomeUnknown(cause)) setUncertain(true)
      if (cause instanceof ApiError && [401, 403].includes(cause.status)) setForbidden(true)
      if (cause instanceof ApiError && cause.status === 409) { setForbidden(true); onRefresh() }
    } finally { lock.current = false; setBusy(false) }
  }
  async function verifySaved() {
    if (!saved || lock.current) return
    lock.current = true; setBusy(true)
    try { await readback(saved) } catch (cause) { setError(cause instanceof Error ? cause.message : 'Chưa đọc lại được hồ sơ.') }
    finally { lock.current = false; setBusy(false) }
  }
  return <Modal variant="drawer" title="Giá bán lịch dịch vụ V3" description={occurrence.name} busy={busy}
    dirty={Boolean(amount || reason || uncertain)} onClose={onClose}>
    <form onSubmit={submit} noValidate className={styles.form}>
      <p>Giá áp dụng cho lịch dịch vụ này trong hồ sơ chuyến. Giá vốn nhà cung ứng được giữ riêng.</p>
      <fieldset disabled={busy || !canEdit || forbidden || uncertain} className={styles.form}>
        <Field htmlFor="service-sale-amount" label="Giá bán lịch dịch vụ (VND) *" hint="Số nguyên từ 0 trở lên, tối đa 15 chữ số."><input id="service-sale-amount" inputMode="numeric" value={amount} onChange={event => setAmount(event.target.value)} required/></Field>
        <Field htmlFor="service-sale-reason" label="Lý do điều chỉnh giá *"><textarea id="service-sale-reason" maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} required/></Field>
      </fieldset>
      {(!canEdit || forbidden) && <Notice title="Giá bán đang ở chế độ chỉ đọc" tone="warning">Đối chiếu phân công ASM và phiên bản hồ sơ trước khi chỉnh sửa tiếp. Bản nhập được giữ lại.</Notice>}
      {error && <Notice title="Chưa hoàn tất cập nhật giá bán" tone="error">{error}</Notice>}
      {uncertain && <Notice title="Chưa xác minh được kết quả" tone="warning">Chưa gửi lại yêu cầu. {saved ? 'Giá đã được máy chủ trả về; cần đọc lại phiên bản hồ sơ.' : 'Chưa có phản hồi đủ thông tin để đối chiếu giá đã gửi. Cần xác minh với hồ sơ trước khi thao tác tiếp.'}</Notice>}
      {uncertain && saved && <Button type="button" tone="secondary" disabled={busy} onClick={() => void verifySaved()}>Đọc lại phiên bản hồ sơ</Button>}
      {canEdit && !forbidden && <Button type="submit" disabled={busy || uncertain} busy={busy}>Lưu giá bán lịch dịch vụ</Button>}
      <Button type="button" tone="secondary" disabled={busy} data-overlay-dismiss onClick={onClose}>Đóng</Button>
    </form>
  </Modal>
}
