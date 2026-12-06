import { ButtonLink, Notice, PageHeader } from '@/shared/ui'
import { routes } from '@/shared/routing'
import styles from '../components/FinanceInsurance.module.css'

export function FinanceInsuranceInboxPage() {
  return (
    <div className={styles.page}>
      <PageHeader
        breadcrumbItems={[{ label: 'Tài chính', to: routes.finance.transactions() }]}
        title="Bảo hiểm chuyến đi"
        description="Xác nhận phương án bảo hiểm trước khi chuyến được bàn giao cho quản lý tàu."
      />

      <Notice title="Danh sách chuyến chờ Tài chính chưa khả dụng từ máy chủ" tone="warning">
        <p>
          Hệ thống Backend hiện chưa cung cấp nguồn danh sách chuyến khởi hành được phân công cho vai trò Tài chính
          (FE03-BE-01). Trang này không hiển thị dữ liệu giả lập hay bảng trống gây hiểu nhầm.
        </p>
        <p>
          Khi Backend bổ sung nguồn danh sách nhiệm vụ bảo hiểm hợp quyền hoặc khi bạn mở trực tiếp liên kết từ thông
          báo bàn giao, hồ sơ bảo hiểm của chuyến sẽ hiển thị tại đây.
        </p>
        <div className={styles.footerActions}>
          <ButtonLink tone="secondary" autoWidth to={routes.finance.transactions()}>
            Về giao dịch tài chính
          </ButtonLink>
        </div>
      </Notice>
    </div>
  )
}
