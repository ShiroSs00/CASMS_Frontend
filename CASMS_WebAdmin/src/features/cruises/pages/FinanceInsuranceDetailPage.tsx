import { useParams } from 'react-router'
import { useSessionAccess } from '@/shared/auth'
import { AdminFrame, ButtonLink, Notice, PageHeader } from '@/shared/ui'
import { routes } from '@/shared/routing'
import { isValidUuid } from '../model/insurance-contract'
import { FinanceInsuranceWorkspace } from '../components/FinanceInsuranceWorkspace'
import styles from '../components/FinanceInsurance.module.css'

export function FinanceInsuranceDetailPage() {
  const { cruiseId = '' } = useParams()
  const access = useSessionAccess()
  const isFinance = access.status === 'ready' && access.roles.includes('FINANCE_OFFICER')

  return (
    <AdminFrame>
      <div className={styles.page}>
      <PageHeader
        breadcrumbItems={[
          { label: 'Tài chính', to: routes.finance.transactions() },
          { label: 'Bảo hiểm chuyến đi', to: routes.finance.insurance.list() },
        ]}
        title="Xác nhận bảo hiểm chuyến đi"
        description="Rà soát nhà cung cấp, mức bảo hiểm, thời hạn hiệu lực và xác nhận để bàn giao sang Quản lý tàu."
      />

      {access.status === 'ready' && !isFinance ? (
        <Notice title="Không có quyền truy cập" tone="error">
          <p>Chức năng xác nhận bảo hiểm chuyến đi chỉ dành cho nhân sự Tài chính được phân công.</p>
        </Notice>
      ) : !isValidUuid(cruiseId) ? (
        <Notice title="Mã chuyến khởi hành không hợp lệ" tone="error">
          <p>Đường dẫn không chứa mã chuyến khởi hành hợp lệ. Vui lòng quay lại và mở đúng liên kết chuyến được phân công.</p>
          <ButtonLink tone="secondary" autoWidth to={routes.finance.insurance.list()}>
            Quay lại Bảo hiểm chuyến đi
          </ButtonLink>
        </Notice>
      ) : (
        <FinanceInsuranceWorkspace key={`${access.userId ?? ''}:${cruiseId}`} cruiseId={cruiseId} />
      )}
      </div>
    </AdminFrame>
  )
}
