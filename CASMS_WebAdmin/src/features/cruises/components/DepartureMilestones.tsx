import styles from './Cruises.module.css'

/** Creation steps describe the form only. Work areas never stand in for domain states. */
export function DepartureMilestones({ creating = false, creationStep = 1, receivingBookings = false,
  activeStep, onStepChange, operationsStep, onOperationsStepChange,
  canAccessStep2 = true, canAccessStep3 = true, canReviewPreparation = true, sourceConfigured = true,
}: {
  creating?: boolean; creationStep?: 1 | 2 | 3; receivingBookings?: boolean
  activeStep?: 2 | 3; onStepChange?: (step: 2 | 3) => void
  operationsStep?: 1 | 2 | 3; onOperationsStepChange?: (step: 1 | 2 | 3) => void
  canAccessStep2?: boolean; canAccessStep3?: boolean; canReviewPreparation?: boolean; sourceConfigured?: boolean
}) {
  if (creating) return <ol className={styles.departureMilestones} aria-label="Tạo chuyến khởi hành">
    {([[1, 'Chọn lịch trình'], [2, 'Ngày khởi hành'], [3, 'Kiểm tra và tạo hồ sơ']] as const).map(([step, label]) =>
      <li key={step} aria-current={creationStep === step ? 'step' : undefined}><span aria-hidden="true">{step}</span>{label}</li>)}
  </ol>

  if (operationsStep && onOperationsStepChange) return <nav className={styles.workNavigation} aria-label="Xét duyệt và thương mại">
    {([
      [1, 'Hồ sơ xét duyệt', false],
      [2, 'Điều kiện mở bán', !canAccessStep2],
      [3, 'Phạm vi mở bán', !canAccessStep3],
    ] as const).map(([key, label, disabled]) => <button key={key} type="button" disabled={disabled}
      aria-current={operationsStep === key ? 'location' : undefined} onClick={() => onOperationsStepChange(key)}>{label}</button>)}
  </nav>

  if (activeStep && onStepChange) return <nav className={styles.workNavigation} aria-label="Chuẩn bị hồ sơ chuyến">
    <button type="button" aria-current={activeStep === 2 ? 'location' : undefined} onClick={() => onStepChange(2)}>Chuẩn bị kế hoạch</button>
    <button type="button" disabled={!canReviewPreparation} aria-current={activeStep === 3 ? 'location' : undefined} onClick={() => onStepChange(3)}>Hồ sơ gửi xét duyệt</button>
  </nav>

  return <div className={styles.workContext}>
    <span>{sourceConfigured ? 'Kế thừa lịch trình nguồn' : 'Lịch trình nhập trực tiếp'}</span>
    {receivingBookings && <span>Đang nhận đặt chỗ</span>}
  </div>
}
