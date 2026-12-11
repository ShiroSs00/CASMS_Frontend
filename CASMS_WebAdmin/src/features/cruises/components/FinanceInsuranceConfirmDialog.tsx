import { Button, Modal, Notice } from '@/shared/ui'
import { INSURANCE_RISK_LABELS, type BaselineInsuranceIntent } from '../model/insurance-contract'
import {
  formatInsuranceDateTime24h,
  formatVndDecimalDisplay,
} from '../model/finance-insurance-workflow'
import styles from './FinanceInsurance.module.css'

export function FinanceInsuranceConfirmDialog({
  intent,
  cruiseLabel,
  cruisePeriodLabel,
  staleReason,
  busy,
  onCancel,
  onConfirm,
}: {
  intent: BaselineInsuranceIntent | null
  cruiseLabel: string
  cruisePeriodLabel?: string
  staleReason: string | null
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  if (!intent) return null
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
          <Button autoWidth busy={busy} disabled={busy || Boolean(staleReason)} onClick={onConfirm}>
            {busy ? 'Đang xác nhận…' : 'Xác nhận bảo hiểm'}
          </Button>
        </>
      }
    >
      {staleReason && (
        <Notice title="Dữ liệu nền đã thay đổi" tone="warning">
          {staleReason}
        </Notice>
      )}
      <dl className={styles.summaryList}>
        <div className={styles.summaryRow}>
          <dt>Chuyến khởi hành</dt>
          <dd>{cruiseLabel}</dd>
        </div>
        {cruisePeriodLabel && (
          <div className={styles.summaryRow}>
            <dt>Thời gian chuyến</dt>
            <dd>{cruisePeriodLabel}</dd>
          </div>
        )}
        <div className={styles.summaryRow}>
          <dt>Nhà bảo hiểm</dt>
          <dd>{intent.supplierName}</dd>
        </div>
        <div className={styles.summaryRow}>
          <dt>Gói bảo hiểm</dt>
          <dd>
            {intent.planName} · {intent.planCode}
          </dd>
        </div>
        <div className={styles.summaryRow}>
          <dt>Mức độ rủi ro</dt>
          <dd>{INSURANCE_RISK_LABELS[intent.riskLevel]}</dd>
        </div>
        <div className={styles.summaryRow}>
          <dt>Phí bảo hiểm mỗi khách/ngày</dt>
          <dd>{formatVndDecimalDisplay(intent.premiumPerPersonDayVnd)}</dd>
        </div>
        <div className={styles.summaryRow}>
          <dt>Mức bảo hiểm</dt>
          <dd>{formatVndDecimalDisplay(intent.sumInsuredVnd)}</dd>
        </div>
        <div className={styles.summaryRow}>
          <dt>Thời hạn bảo hiểm</dt>
          <dd>
            {formatInsuranceDateTime24h(intent.validFrom)} – {formatInsuranceDateTime24h(intent.validTo)}
          </dd>
        </div>
        <div className={styles.summaryRow}>
          <dt>Số chứng từ</dt>
          <dd>{intent.policyReference || '—'}</dd>
        </div>
      </dl>
      <details>
        <summary>Quyền lợi và điều khoản loại trừ</summary>
        <p>{intent.coverageTerms}</p>
        <p>{intent.exclusions}</p>
      </details>
      <Notice title="Bàn giao bước tiếp theo" tone="info">
        Khi xác nhận hợp lệ ở bước chờ Tài chính, máy chủ sẽ lưu phương án bảo hiểm cơ sở và tự động chuyển hồ sơ sang
        Quản lý tàu để rà soát phương án vận hành.
      </Notice>
    </Modal>
  )
}
