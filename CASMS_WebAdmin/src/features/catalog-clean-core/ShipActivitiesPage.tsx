import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  Badge,
  Button,
  DataTable,
  Empty,
  EntityIdentity,
  Field,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  createOffering,
  formatCatalogStatusLabel,
  getShipIncludedActivityDetail,
  listOfferings,
  transitionOffering,
  type CatalogOffering,
} from './catalog-api'
import styles from './CatalogWorkspace.module.css'

export function ShipActivitiesPage() {
  const [reloadTick, setReloadTick] = useState(0)
  const [settledTick, setSettledTick] = useState(-1)
  const [items, setItems] = useState<readonly CatalogOffering[]>([])
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [openCreate, setOpenCreate] = useState(false)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [cap, setCap] = useState('30')
  const [dur, setDur] = useState('60')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [detailItem, setDetailItem] = useState<CatalogOffering | null>(null)
  const [detailError, setDetailError] = useState<string | null>(null)
  const detailSeqRef = useRef(0)
  const detailAbortRef = useRef<AbortController | null>(null)
  const lastDetailTriggerRef = useRef<HTMLButtonElement | null>(null)

  async function openDetail(id: string, trigger?: HTMLButtonElement | null) {
    if (trigger) lastDetailTriggerRef.current = trigger
    detailAbortRef.current?.abort()
    const controller = new AbortController()
    detailAbortRef.current = controller
    const seq = ++detailSeqRef.current
    setDetailError(null)
    try {
      const full = await getShipIncludedActivityDetail({ activityId: id, signal: controller.signal })
      if (controller.signal.aborted || seq !== detailSeqRef.current) return
      setDetailItem(full)
    } catch (err) {
      if (controller.signal.aborted || seq !== detailSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      setDetailError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải chi tiết hoạt động.')
    }
  }

  function closeDetail() {
    setDetailItem(null)
    const trigger = lastDetailTriggerRef.current
    if (trigger) window.requestAnimationFrame(() => trigger.focus())
  }

  useEffect(() => {
    return () => {
      detailAbortRef.current?.abort()
    }
  }, [])

  const loading = settledTick !== reloadTick

  useEffect(() => {
    const controller = new AbortController()
    listOfferings({ scope: 'ship-included', signal: controller.signal })
      .then(res => {
        if (!controller.signal.aborted) {
          setItems(res.items)
          setError(null)
          setSettledTick(reloadTick)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách hoạt động trên tàu.')
        setSettledTick(reloadTick)
      })
    return () => controller.abort()
  }, [reloadTick])

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    if (saving || !code.trim() || !name.trim()) {
      setFormError('Vui lòng nhập đầy đủ mã và tên hoạt động.')
      return
    }
    setSaving(true)
    setFormError(null)
    try {
      const created = await createOffering({
        shipIncluded: true,
        code,
        name,
        kind: 'ACTIVITY',
        locationType: 'ONBOARD',
        capacity: cap ? Number(cap) : null,
        durationMinutes: dur ? Number(dur) : null,
        requiresReservation: false,
      })
      setFeedback(`Đã tạo hoạt động trên tàu ${created.name}.`)
      setOpenCreate(false)
      setCode('')
      setName('')
      setReloadTick(t => t + 1)
    } catch (err) {
      setFormError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo hoạt động trên tàu.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={styles.stack}>
      <PageHeader
        title="Hoạt động có sẵn trên tàu"
        description="Quản lý các hoạt động miễn phí đi kèm trên tàu (không tính giá thương mại riêng) để bố trí vào khu vực hoạt động."
        actions={
          <Button type="button" tone="primary" autoWidth onClick={() => { setFormError(null); setOpenCreate(true) }}>
            Tạo hoạt động trên tàu
          </Button>
        }
      />

      {feedback && <Notice tone="success" title="Đã cập nhật">{feedback}</Notice>}
      {error && <Notice tone="error" title="Không thể tải dữ liệu">{error}</Notice>}

      <Panel title="Danh sách hoạt động có sẵn trên tàu">
        {loading && items.length === 0 ? (
          <Loading label="Đang tải danh sách hoạt động…" />
        ) : items.length === 0 ? (
          <Empty title="Chưa có hoạt động có sẵn trên tàu nào" />
        ) : (
          <DataTable label="Hoạt động có sẵn trên tàu" headers={['Hoạt động', 'Sức chứa', 'Thời lượng', 'Trạng thái', '']} numericColumns={[1]}>
            {items.map(item => (
              <tr key={item.id}>
                <td className={styles.nowrap}><EntityIdentity name={item.name} code={item.code} /></td>
                <td className={styles.numericCell}>{item.capacity ?? '—'}</td>
                <td className={styles.nowrap}>{item.durationMinutes ? `${item.durationMinutes} phút` : '—'}</td>
                <td className={styles.nowrap}>
                  <Badge label={formatCatalogStatusLabel(item.status)} tone={item.status === 'ACTIVE' ? 'success' : 'neutral'} />
                </td>
                <td>
                  <div className={styles.actionRow}>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={e => void openDetail(item.id, e.currentTarget)}
                    >
                      Chi tiết
                    </Button>
                    {item.status === 'DRAFT' && (
                      <Button
                        type="button"
                        tone="secondary"
                        size="compact"
                        autoWidth
                        onClick={async () => {
                          try {
                            await transitionOffering({ shipIncluded: true, offeringId: item.id, action: 'activate', revision: item.revision })
                            setFeedback(`Đã kích hoạt ${item.name}.`)
                            setReloadTick(t => t + 1)
                          } catch (err) {
                            setError(err instanceof CleanCoreApiError ? err.message : 'Không thể kích hoạt.')
                          }
                        }}
                      >
                        Kích hoạt
                      </Button>
                    )}
                    {item.status === 'ACTIVE' && (
                      <Button
                        type="button"
                        tone="text"
                        size="compact"
                        autoWidth
                        onClick={async () => {
                          try {
                            await transitionOffering({ shipIncluded: true, offeringId: item.id, action: 'retire', revision: item.revision })
                            setFeedback(`Đã ngừng áp dụng ${item.name}.`)
                            setReloadTick(t => t + 1)
                          } catch (err) {
                            setError(err instanceof CleanCoreApiError ? err.message : 'Không thể ngừng áp dụng.')
                          }
                        }}
                      >
                        Ngừng áp dụng
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </DataTable>
        )}
      </Panel>

      {openCreate && (
        <Modal
          title="Tạo hoạt động có sẵn trên tàu"
          onClose={() => { if (!saving) setOpenCreate(false) }}
          busy={saving}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={saving} onClick={() => setOpenCreate(false)}>Hủy</Button>
              <Button type="submit" form="cc-ship-act-form" tone="primary" autoWidth busy={saving}>Lưu hoạt động</Button>
            </div>
          }
        >
          <form id="cc-ship-act-form" className={styles.formStack} onSubmit={handleCreate} noValidate>
            {formError && <Notice tone="error" title="Không thể tạo">{formError}</Notice>}
            <Field htmlFor="sa-code" label="Mã hoạt động *"><input id="sa-code" type="text" value={code} onChange={e => setCode(e.target.value)} disabled={saving} /></Field>
            <Field htmlFor="sa-name" label="Tên hoạt động *"><input id="sa-name" type="text" value={name} onChange={e => setName(e.target.value)} disabled={saving} /></Field>
            <div className={styles.formGrid}>
              <Field htmlFor="sa-cap" label="Sức chứa (khách)"><input id="sa-cap" type="number" min={1} value={cap} onChange={e => setCap(e.target.value)} disabled={saving} /></Field>
              <Field htmlFor="sa-dur" label="Thời lượng (phút)"><input id="sa-dur" type="number" min={1} value={dur} onChange={e => setDur(e.target.value)} disabled={saving} /></Field>
            </div>
          </form>
        </Modal>
      )}

      {detailError && <Notice tone="error" title="Không thể xem chi tiết">{detailError}</Notice>}

      {detailItem && (
        <Modal
          title={`Chi tiết hoạt động trên tàu — ${detailItem.name}`}
          onClose={closeDetail}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="primary" autoWidth onClick={closeDetail}>Đóng</Button>
            </div>
          }
        >
          <div className={styles.stack}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12 }}>
              <strong>{detailItem.code}</strong>
              <Badge label={formatCatalogStatusLabel(detailItem.status)} tone={detailItem.status === 'ACTIVE' ? 'success' : 'neutral'} />
            </div>
            <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: 12, textAlign: 'left', margin: 0 }}>
              <dt>Sức chứa</dt><dd style={{ margin: 0 }}>{detailItem.capacity !== null ? detailItem.capacity + ' khách' : 'Chưa giới hạn'}</dd>
              <dt>Thời lượng</dt><dd style={{ margin: 0 }}>{detailItem.durationMinutes !== null ? detailItem.durationMinutes + ' phút' : '—'}</dd>
              <dt>Đặt trước</dt><dd style={{ margin: 0 }}>{detailItem.requiresReservation ? 'Bắt buộc' : 'Không bắt buộc'}</dd>
            </dl>
            <p className={styles.metaText} style={{ margin: 0 }}>
              Phạm vi: Hoạt động chung miễn phí đi kèm trên tàu — không tính giá thương mại riêng, không cộng vào giá gói nghỉ dưỡng và không yêu cầu hợp đồng/đơn giá nhà cung cấp.
            </p>
          </div>
        </Modal>
      )}
    </div>
  )
}
