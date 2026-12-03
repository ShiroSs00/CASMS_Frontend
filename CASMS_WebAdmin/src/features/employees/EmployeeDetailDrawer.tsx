import { Badge, Button, Modal } from '@/shared/ui'
import {
  accountStatus,
  formatGender,
  resolveAccountStatusBadge,
  roleLabels,
  type EmployeeView,
  type UserLookup,
} from './employee-model'
import styles from './Employees.module.css'

export function EmployeeDetailDrawer({
  employee,
  linkedAccount,
  canUpdate,
  canChangeStatus,
  isSelf,
  retryingActivation,
  onClose,
  onEdit,
  onRetryActivation,
  onInactivate,
}: {
  employee: EmployeeView
  linkedAccount?: UserLookup
  canUpdate: boolean
  canChangeStatus: boolean
  isSelf: boolean
  retryingActivation: boolean
  onClose: () => void
  onEdit: (emp: EmployeeView) => void
  onRetryActivation: (emp: EmployeeView) => void
  onInactivate: (emp: EmployeeView) => void
}) {
  const profileBadge = accountStatus(employee.status)
  const accountBadge = resolveAccountStatusBadge(employee.status, linkedAccount?.status)
  const roleText = employee.roles.map(code => roleLabels[code] ?? code).join(', ') || 'Chưa phân vai trò'
  const activationText =
    employee.status === 'PENDING_ACTIVATION'
      ? 'Đang chờ kích hoạt qua email'
      : employee.status === 'ACTIVE'
        ? 'Đã kích hoạt'
        : employee.status === 'INACTIVE'
          ? 'Đã ngừng hoạt động'
          : 'Chưa xác định'

  const canRetry = canUpdate && employee.status === 'PENDING_ACTIVATION'
  const canInactivate = canChangeStatus && employee.status !== 'INACTIVE' && !isSelf

  return (
    <Modal
      variant="drawer"
      large
      title={employee.fullName}
      description={`Mã nhân viên: ${employee.employeeCode}`}
      onClose={onClose}
      footer={
        <>
          <Button tone="secondary" data-overlay-dismiss onClick={onClose}>
            Đóng
          </Button>
          {canUpdate && (
            <Button
              onClick={() => {
                onClose()
                onEdit(employee)
              }}
            >
              Sửa thông tin
            </Button>
          )}
        </>
      }
    >
      <div className={styles.drawerSections}>
        <section className={styles.drawerGroup} aria-labelledby="emp-detail-personal">
          <h3 id="emp-detail-personal" className={styles.drawerGroupTitle}>Thông tin cá nhân</h3>
          <dl className={styles.detailGrid}>
            <div>
              <dt>Họ và tên</dt>
              <dd>{employee.fullName}</dd>
            </div>
            <div>
              <dt>Giới tính</dt>
              <dd>{formatGender(employee.gender)}</dd>
            </div>
            <div>
              <dt>Ngày sinh</dt>
              <dd>{employee.dateOfBirth || 'Chưa cập nhật'}</dd>
            </div>
            <div>
              <dt>Số điện thoại</dt>
              <dd>{employee.phone || 'Chưa cập nhật'}</dd>
            </div>
            <div className={styles.detailSpanFull}>
              <dt>Địa chỉ</dt>
              <dd>{employee.address || 'Chưa cập nhật'}</dd>
            </div>
          </dl>
        </section>

        <section className={styles.drawerGroup} aria-labelledby="emp-detail-work">
          <h3 id="emp-detail-work" className={styles.drawerGroupTitle}>Thông tin công việc</h3>
          <dl className={styles.detailGrid}>
            <div>
              <dt>Mã nhân viên</dt>
              <dd>{employee.employeeCode}</dd>
            </div>
            <div>
              <dt>Vai trò</dt>
              <dd>{roleText}</dd>
            </div>
            <div>
              <dt>Bộ phận</dt>
              <dd>{employee.department || 'Chưa cập nhật'}</dd>
            </div>
            <div>
              <dt>Chức vụ</dt>
              <dd>{employee.position || 'Chưa cập nhật'}</dd>
            </div>
            <div>
              <dt>Trạng thái hồ sơ</dt>
              <dd><Badge label={profileBadge.label} tone={profileBadge.tone} /></dd>
            </div>
          </dl>
        </section>

        <section className={styles.drawerGroup} aria-labelledby="emp-detail-account">
          <h3 id="emp-detail-account" className={styles.drawerGroupTitle}>Tài khoản</h3>
          <dl className={styles.detailGrid}>
            <div className={styles.detailSpanFull}>
              <dt>Email đăng nhập</dt>
              <dd>{employee.email}</dd>
            </div>
            <div>
              <dt>Trạng thái tài khoản</dt>
              <dd><Badge label={accountBadge.label} tone={accountBadge.tone} /></dd>
            </div>
            <div>
              <dt>Tình trạng kích hoạt</dt>
              <dd>{activationText}</dd>
            </div>
          </dl>

          {(canRetry || canInactivate) && (
            <div className={styles.drawerAccountActions}>
              {canRetry && (
                <Button
                  tone="secondary"
                  size="compact"
                  autoWidth
                  busy={retryingActivation}
                  disabled={retryingActivation}
                  onClick={() => onRetryActivation(employee)}
                >
                  Gửi lại email kích hoạt
                </Button>
              )}
              {canInactivate && (
                <Button
                  tone="danger"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    onClose()
                    onInactivate(employee)
                  }}
                >
                  Vô hiệu hóa
                </Button>
              )}
            </div>
          )}
        </section>
      </div>
    </Modal>
  )
}
