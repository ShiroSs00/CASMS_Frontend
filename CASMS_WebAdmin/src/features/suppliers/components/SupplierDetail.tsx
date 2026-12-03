import { useState } from 'react'
import { Badge, Button, ButtonLink, Field, Modal, Notice, PageHeader, Panel, RecordFacts } from '@/shared/ui'
import { useSessionAccess } from '@/shared/auth'
import { supplierDateTime, supplierStatusLabels, supplierTypeLabels, supplierVerificationLabels, type SupplierListItem, type SupplierVerification } from '../model/supplier-list'
import type { SupplierVerificationRequest } from '../api/supplier-api'
import styles from './SupplierDetailPresentation.module.css'

type Props = {
  supplier: SupplierListItem
  embedded?: boolean
  actionInProgress?: string | null
  actionFeedback?: { type: 'success' | 'error'; message: string } | null
  onDismissFeedback?: () => void
  onToggleStatus?: () => void
  onVerify?: (request: SupplierVerificationRequest) => Promise<void>
  onDelete?: () => Promise<void> | void
}
function formatVerifier(value?: string | null) {
  if (!value || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) return null
  return value
}
export function SupplierDetail({ supplier, embedded = false, actionInProgress = null, actionFeedback = null, onDismissFeedback, onToggleStatus, onVerify, onDelete }: Props) {
  const access = useSessionAccess()
  const [showVerifyModal, setShowVerifyModal] = useState(false), [showDeleteModal, setShowDeleteModal] = useState(false)
  const [selectedVerification, setSelectedVerification] = useState<SupplierVerification>('VERIFIED'), [verificationNotes, setVerificationNotes] = useState('')
  const [verifyNoteError, setVerifyNoteError] = useState('')
  const canActivate = supplier.verificationStatus === 'VERIFIED', verifying = actionInProgress === 'verify'
  const deleting = actionInProgress === 'delete'
  const isStatusBusy = actionInProgress === 'activate' || actionInProgress === 'deactivate'
  const anyModalOpen = showVerifyModal || showDeleteModal
  async function handleConfirmVerify() {
    if (!onVerify || !access.canDo('SUPPLIER_VERIFY')) return
    if (selectedVerification === 'REJECTED' && !verificationNotes.trim()) {
      setVerifyNoteError('Vui lòng nhập lý do từ chối xác minh.')
      return
    }
    setVerifyNoteError('')
    try { await onVerify({ verificationStatus: selectedVerification, verificationNotes: verificationNotes.trim() || null }) } catch { return }
    setShowVerifyModal(false); setVerificationNotes(''); setVerifyNoteError('')
  }
  async function handleConfirmDelete() {
    if (!onDelete || !access.canDo('SUPPLIER_DELETE')) return
    try {
      await onDelete()
      setShowDeleteModal(false)
    } catch {
      /* Keep modal open so inline error displays clearly. */
    }
  }
  const actions = <div className={styles.actions}>
    {access.canDo('SUPPLIER_UPDATE') && <ButtonLink to={`/admin/suppliers/${supplier.id}/edit`}>Chỉnh sửa</ButtonLink>}
    {access.canDo('SUPPLIER_VERIFY') && supplier.verificationStatus !== 'VERIFIED' && <Button tone="secondary" disabled={actionInProgress !== null} onClick={() => { onDismissFeedback?.(); setVerifyNoteError(''); setShowVerifyModal(true) }}>Xác minh nhà cung cấp</Button>}
    {access.canDo('SUPPLIER_STATUS_CHANGE') && <Button tone="secondary" busy={isStatusBusy} disabled={supplier.status === 'INACTIVE' && !canActivate} title={supplier.status === 'INACTIVE' && !canActivate ? 'Cần xác minh nhà cung cấp trước khi kích hoạt.' : undefined} onClick={onToggleStatus}>{supplier.status === 'ACTIVE' ? 'Tạm dừng' : 'Kích hoạt'}</Button>}
    {access.canDo('SUPPLIER_DELETE') && <Button tone="danger" disabled={actionInProgress !== null} onClick={() => { onDismissFeedback?.(); setShowDeleteModal(true) }}>Xóa</Button>}
    <ButtonLink tone="secondary" to={`/admin/shore-excursions?supplierId=${supplier.id}`}>Các chuyến tham quan</ButtonLink>
  </div>
  return <div className={styles.stack}>
    {!embedded ? <PageHeader title={supplier.supplierName} actions={actions} /> : actions}
    {actionFeedback && !anyModalOpen && <Notice title={actionFeedback.type === 'error' ? 'Chưa thực hiện được' : 'Đã cập nhật'} tone={actionFeedback.type === 'error' ? 'error' : 'success'}>{actionFeedback.message}{onDismissFeedback && <Button tone="text" onClick={onDismissFeedback}>Đóng thông báo</Button>}</Notice>}
    <div className={styles.statuses}><Badge label={supplierStatusLabels[supplier.status]} tone={supplier.status === 'ACTIVE' ? 'success' : 'neutral'} /><Badge label={supplierVerificationLabels[supplier.verificationStatus]} tone={supplier.verificationStatus === 'VERIFIED' ? 'success' : supplier.verificationStatus === 'REJECTED' ? 'error' : 'warning'} /></div>
    {access.canDo('SUPPLIER_STATUS_CHANGE') && supplier.status === 'INACTIVE' && !canActivate && (
      <Notice title="Chưa thể kích hoạt nhà cung cấp" tone="info">
        Cần hoàn tất xác minh nhà cung cấp trước khi kích hoạt sử dụng cho các tour tham quan.
      </Notice>
    )}
    <Panel title="Thông tin doanh nghiệp"><RecordFacts entries={[
      ['Tên doanh nghiệp', supplier.supplierName],
      ['Phân loại', (supplier.supplierType && supplierTypeLabels[supplier.supplierType]) || supplier.supplierType || 'Chưa phân loại'],
      ['Trạng thái hoạt động', supplierStatusLabels[supplier.status]],
      ['Trạng thái xác minh', supplierVerificationLabels[supplier.verificationStatus]],
      ['Ghi chú', supplier.notes || 'Chưa có ghi chú'],
      ['Cập nhật', supplierDateTime(supplier.updatedAt)],
      ['Tạo lúc', supplierDateTime(supplier.createdAt)],
    ]} /></Panel>
    <Panel title="Thông tin liên hệ"><RecordFacts entries={[
      ['Người liên hệ', supplier.contactName || 'Chưa có người liên hệ'],
      ['Email', supplier.contactEmail || 'Chưa có email'],
      ['Số điện thoại', supplier.contactPhone || 'Chưa có số điện thoại'],
    ]} /></Panel>
    {(() => {
      const verifierName = formatVerifier(supplier.verifiedBy)
      const verificationEntries = [
        ...(supplier.verifiedAt ? [['Xác minh lúc', supplierDateTime(supplier.verifiedAt)] as const] : []),
        ...(verifierName ? [['Người xác minh', verifierName] as const] : []),
        ...(supplier.verificationNotes ? [['Ghi chú xác minh', supplier.verificationNotes] as const] : []),
      ]
      return verificationEntries.length > 0 ? (
        <Panel title="Thông tin xác minh"><RecordFacts entries={verificationEntries} /></Panel>
      ) : null
    })()}
    {showVerifyModal && access.canDo('SUPPLIER_VERIFY') && <Modal title="Xác minh nhà cung cấp" busy={verifying} onClose={() => { setShowVerifyModal(false); setVerificationNotes(''); setVerifyNoteError('') }} footer={<>
      <Button tone="secondary" data-overlay-dismiss disabled={verifying} onClick={() => { setShowVerifyModal(false); setVerificationNotes(''); setVerifyNoteError('') }}>Hủy</Button><Button busy={verifying} onClick={() => void handleConfirmVerify()}>Xác nhận</Button>
    </>}><div className={styles.stack}>
      <p>{supplier.supplierName}</p>
      <fieldset className={styles.verificationChoices} disabled={verifying}><legend>Kết quả *</legend>{(['VERIFIED', 'REJECTED'] as const).map(value => <label key={value}><input type="radio" name="verificationStatus" value={value} checked={selectedVerification === value} onChange={() => { setSelectedVerification(value); if (value === 'VERIFIED') setVerifyNoteError('') }} />{supplierVerificationLabels[value]}</label>)}</fieldset>
      <Field htmlFor="verificationNotesInput" label={selectedVerification === 'REJECTED' ? 'Ghi chú xác minh *' : 'Ghi chú xác minh'} error={verifyNoteError || undefined}><textarea id="verificationNotesInput" maxLength={1000} disabled={verifying} required={selectedVerification === 'REJECTED'} value={verificationNotes} onChange={event => { setVerificationNotes(event.target.value); if (verifyNoteError) setVerifyNoteError('') }} /></Field>
      {actionFeedback?.type === 'error' && <Notice title="Chưa xác minh được" tone="error">{actionFeedback.message}</Notice>}
    </div></Modal>}
    {showDeleteModal && access.canDo('SUPPLIER_DELETE') && <Modal title="Xác nhận xóa nhà cung cấp" busy={deleting} protectChanges={false} onClose={() => setShowDeleteModal(false)} footer={<>
      <Button tone="secondary" data-overlay-dismiss disabled={deleting} onClick={() => setShowDeleteModal(false)}>Hủy</Button><Button tone="danger" busy={deleting} onClick={() => void handleConfirmDelete()}>Xác nhận xóa</Button>
    </>}><div className={styles.stack}><p>Bạn có chắc chắn muốn xóa nhà cung cấp <strong>{supplier.supplierName}</strong>?</p><p>Chỉ xóa được nhà cung cấp chưa được liên kết với tour tham quan hoặc hợp đồng.</p>{actionFeedback?.type === 'error' && <Notice title="Chưa xóa được nhà cung cấp" tone="error">{actionFeedback.message}</Notice>}</div></Modal>}
  </div>
}
