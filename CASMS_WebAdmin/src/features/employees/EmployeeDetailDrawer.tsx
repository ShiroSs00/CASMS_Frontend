import { Badge, Button, Modal } from '@/shared/ui'
import {
  accountStatus,
  employeeInitials,
  formatGender,
  formatIsoDateToVn,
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
          ? 'Đã vô hiệu hóa'
          : 'Chưa xác định'

  const canRetry = canUpdate && employee.status === 'PENDING_ACTIVATION'
  const canInactivate = canChangeStatus && employee.status !== 'INACTIVE' && !isSelf

  return (
    <Modal
      variant="drawer"
      title="Hồ sơ nhân viên"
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
        {/* Identity Header */}
        <div className={styles.drawerIdentity}>
          <span className={styles.avatarLg} aria-hidden="true">
            {employeeInitials(employee.fullName)}
          </span>
          <div className={styles.drawerIdentityCopy}>
            <strong className={styles.drawerIdentityName}>{employee.fullName}</strong>
            <span className={styles.drawerIdentityMeta}>
              {employee.employeeCode} · {roleText}
            </span>
            <div className={styles.drawerIdentityBadges}>
              <Badge label={profileBadge.label} tone={profileBadge.tone} />
            </div>
          </div>
        </div>

        {/* Thông tin cá nhân */}
        <section className={styles.drawerGroup} aria-labelledby="emp-detail-personal">
          <h3 id="emp-detail-personal" className={styles.drawerGroupTitle}>Thông tin cá nhân</h3>
          <dl className={styles.detailGrid}>
            <div>
              <dt>Ngày sinh</dt>
              <dd>{formatIsoDateToVn(employee.dateOfBirth)}</dd>
            </div>
            <div>
              <dt>Giới tính</dt>
              <dd>{formatGender(employee.gender)}</dd>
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

        {/* Thông tin công việc */}
        <section className={styles.drawerGroup} aria-labelledby="emp-detail-work">
          <h3 id="emp-detail-work" className={styles.drawerGroupTitle}>Thông tin công việc</h3>
          <dl className={styles.detailGrid}>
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

        {/* Tài khoản đăng nhập */}
        <section className={styles.drawerGroup} aria-labelledby="emp-detail-account">
          <h3 id="emp-detail-account" className={styles.drawerGroupTitle}>Tài khoản đăng nhập</h3>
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

          {canRetry && (
            <div className={styles.drawerAccountActions}>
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
            </div>
          )}
        </section>

        {/* Separate destructive zone */}
        {canInactivate && (
          <section className={styles.drawerDangerZone} aria-labelledby="emp-detail-danger">
            <div>
              <h3 id="emp-detail-danger" className={styles.drawerDangerTitle}>Vô hiệu hóa hồ sơ</h3>
              <p className={styles.drawerDangerText}>
                Ngừng quyền đăng nhập của nhân viên và đánh giá lại các phân công chưa khởi hành.
              </p>
            </div>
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
          </section>
        )}
      </div>
    </Modal>
  )
}
