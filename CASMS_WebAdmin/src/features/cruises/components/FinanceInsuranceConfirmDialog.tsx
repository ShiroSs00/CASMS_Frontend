import { Button, Modal, Notice } from '@/shared/ui'
import { INSURANCE_RISK_LABELS } from '../model/insurance-contract'
import {
  formatInsuranceDateTime24h,
  formatVndDecimalDisplay,
  type FinanceInsuranceDraft,
  type InsuranceSupplierOption,
} from '../model/finance-insurance-workflow'
import styles from './FinanceInsurance.module.css'

export function FinanceInsuranceConfirmDialog({
  open,
  cruiseLabel,
  supplier,
  draft,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean
  cruiseLabel: string
  supplier: InsuranceSupplierOption | null
  draft: FinanceInsuranceDraft
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  if (!open) return null
  return (
    <Modal
      title="Xác nhận bảo hiểm chuyến đi"
      busy={busy}
      onClose={onCancel}
      footer={
        <>
          <Button tone="secondary" autoWidth disabled={busy} onClick={onCancel}>
            Quay lại kiểm tra
          </Button>
          <Button autoWidth busy={busy} disabled={busy} onClick={onConfirm}>
            {busy ? 'Đang xác nhận…' : 'Xác nhận bảo hiểm'}
          </Button>
        </>
      }
    >
      <dl className={styles.summaryList}>
        <div className={styles.summaryRow}>
          <dt>Chuyến khởi hành</dt>
          <dd>{cruiseLabel}</dd>
        </div>
        <div className={styles.summaryRow}>
          <dt>Nhà bảo hiểm</dt>
          <dd>{supplier?.name ?? 'Chưa chọn'}</dd>
        </div>
        <div className={styles.summaryRow}>
          <dt>Mức độ rủi ro</dt>
          <dd>{draft.riskLevel ? INSURANCE_RISK_LABELS[draft.riskLevel] : '—'}</dd>
        </div>
        <div className={styles.summaryRow}>
          <dt>Phí bảo hiểm mỗi khách/ngày</dt>
          <dd>{formatVndDecimalDisplay(draft.premiumPerPersonDayVnd)}</dd>
        </div>
        <div className={styles.summaryRow}>
          <dt>Mức bảo hiểm</dt>
          <dd>{formatVndDecimalDisplay(draft.sumInsuredVnd)}</dd>
        </div>
        <div className={styles.summaryRow}>
          <dt>Thời hạn bảo hiểm</dt>
          <dd>
            {formatInsuranceDateTime24h(draft.validFromLocal)} → {formatInsuranceDateTime24h(draft.validToLocal)}
          </dd>
        </div>
        <div className={styles.summaryRow}>
          <dt>Số chứng từ</dt>
          <dd>{draft.policyReference.trim() || '—'}</dd>
        </div>
      </dl>
      <Notice title="Bàn giao bước tiếp theo" tone="info">
        Sau khi xác nhận thành công, hệ thống sẽ chuyển hồ sơ sang Quản lý tàu để tiếp tục kiểm tra phương án vận hành.
      </Notice>
    </Modal>
  )
}
