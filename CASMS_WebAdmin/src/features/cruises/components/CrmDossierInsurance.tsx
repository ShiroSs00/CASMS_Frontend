import { useCallback } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { journeyTime } from '@/shared/lib/journey-time'
import { Badge, Button, DataTable, Empty, Loading, Notice, RecordFacts } from '@/shared/ui'
import { crmDossierApi } from '../api/crm-dossier-api'
import { formatMoney } from '../model/crm-v3-economics'
import styles from './CrmV3.module.css'

const riskLabels: Record<string, string> = {
  LOW: 'Thấp',
  MEDIUM: 'Trung bình',
  HIGH: 'Cao',
}

const statusLabels: Record<string, string> = {
  CONFIRMED: 'Đã xác nhận',
  SUPERSEDED: 'Đã thay thế',
  CANCELLED: 'Đã hủy',
  RETIRED: 'Đã ngừng áp dụng',
  ACTIVE: 'Đang áp dụng',
}

const ACTIVE_ADDON_STATUSES = new Set(['ACTIVE', 'CONFIRMED'])

export function CrmDossierInsurance({
  cruiseId,
  refreshKey,
  includeOptional = true,
}: {
  cruiseId: string
  refreshKey: string
  includeOptional?: boolean
}) {
  const key = `crm-dossier-insurance:${cruiseId}`
  const query = useReadQuery(
    `${key}:${refreshKey}`,
    useCallback(signal => crmDossierApi.insurance(cruiseId, signal), [cruiseId]),
    key,
  )

  if (query.loading && !query.data) return <Loading label="Đang tải bằng chứng bảo hiểm…" />
  if (query.error && !query.data) {
    const isForbidden = query.error instanceof ApiError && query.error.status === 403
    return (
      <Notice title={isForbidden ? 'Không có quyền xem bảo hiểm chuyến' : 'Chưa tải được dữ liệu bảo hiểm'} tone={isForbidden ? 'warning' : 'error'}>
        <p>{query.error.message}</p>
        {!isForbidden && <Button tone="secondary" size="compact" autoWidth onClick={query.retry}>Thử lại</Button>}
      </Notice>
    )
  }

  const data = query.data
  if (!data) return <Empty title="Chưa có dữ liệu bảo hiểm" />

  const activeAddons = data.optionalAddons.filter(addon => ACTIVE_ADDON_STATUSES.has(addon.status))
  const historicalAddons = data.optionalAddons.filter(addon => !ACTIVE_ADDON_STATUSES.has(addon.status))

  return (
    <div className={styles.section}>
      <div className={styles.econHead}>
        <div className={styles.econTitleGroup}>
          <Badge
            label={data.selectionId ? (data.current && data.detailComplete ? 'Bảo hiểm cơ bản hợp lệ theo chương trình' : 'Cần Finance xác nhận lại theo chương trình mới') : 'Chưa có bảo hiểm cơ bản'}
            tone={data.selectionId ? (data.current && data.detailComplete ? 'success' : 'warning') : 'neutral'}
          />
        </div>
        <Button tone="text" size="compact" autoWidth busy={query.refreshing} onClick={query.retry}>
          Tải lại bảo hiểm
        </Button>
      </div>

      {query.stale && <Notice title="Dữ liệu bảo hiểm chưa được xác minh mới nhất" tone="warning">Đang hiển thị dữ liệu lần đọc trước. Tải lại trước khi dùng để rà soát hồ sơ.</Notice>}
      <p className={styles.muted}>
        Bảo hiểm chuyến do Bộ phận Tài chính xác nhận. Màn hình này chỉ hiển thị bằng chứng phục vụ rà soát hồ sơ; gói bảo hiểm bổ sung là tùy chọn và tách biệt với bảo hiểm cơ bản.
      </p>

      {data.selectionId && !data.detailComplete && <Notice title="Chưa xác minh đủ chi tiết bảo hiểm" tone="warning">Phương án đã lưu còn thiếu bằng chứng. Tải lại hoặc đề nghị Finance đối chiếu trước khi kết luận hồ sơ đầy đủ.</Notice>}
      {data.selectionId ? (
        <>
          <RecordFacts entries={[
            ['Gói bảo hiểm', data.planCode ?? 'Phương án bảo hiểm đã xác nhận trước khi áp dụng danh mục gói hiện hành.'],
            ['Nhà cung cấp bảo hiểm', data.supplierName ?? 'Chưa xác minh nhà cung cấp'],
            ['Mức độ rủi ro', data.riskLevel ? (riskLabels[data.riskLevel] ?? 'Chưa xác định') : 'Chưa đánh giá'],
            ['Trạng thái', data.status ? (statusLabels[data.status] ?? 'Chưa xác định') : 'Chưa xác định'],
            ['Phí bảo hiểm / người / ngày', formatMoney(data.premiumPerPersonDayVnd, 'VND')],
            ['Mức trách nhiệm bảo hiểm', formatMoney(data.sumInsuredVnd, 'VND')],
            ['Hiệu lực từ', data.validFrom ? journeyTime(data.validFrom) : 'Chưa có dữ liệu'],
            ['Hiệu lực đến', data.validTo ? journeyTime(data.validTo) : 'Chưa có dữ liệu'],
            ['Số hợp đồng / tham chiếu', data.policyReference ?? 'Chưa nhập'],
          ]} />
          {data.assessmentNote && (
            <p className={styles.text}><strong>Đánh giá rủi ro của Tài chính:</strong> {data.assessmentNote}</p>
          )}
          {data.coverageTerms && (
            <details>
              <summary>Điều khoản bảo hiểm cơ bản</summary>
              <p className={styles.text}>{data.coverageTerms}</p>
            </details>
          )}
          {data.exclusions && (
            <details>
              <summary>Điểm loại trừ bảo hiểm</summary>
              <p className={styles.text}>{data.exclusions}</p>
            </details>
          )}
        </>
      ) : (
        <Empty title="Bộ phận Tài chính chưa xác nhận bảo hiểm cơ bản cho chuyến này" />
      )}

      {includeOptional && <div className={styles.econBlock}>
        <h4>Gói bảo hiểm bổ sung đang áp dụng ({activeAddons.length})</h4>
        {activeAddons.length > 0 ? (
          <DataTable
            label="Gói bảo hiểm bổ sung đang áp dụng"
            headers={['Mã gói', 'Phí / người / ngày', 'Mức bảo hiểm', 'Hiệu lực', 'Tham chiếu', 'Trạng thái']}
            numericColumns={[1, 2]}
          >
            {activeAddons.map(addon => (
              <tr key={addon.selectionId}>
                <th scope="row">{addon.planCode}</th>
                <td className={styles.number}>{formatMoney(addon.premiumPerPersonDayVnd, 'VND')}</td>
                <td className={styles.number}>{formatMoney(addon.sumInsuredVnd, 'VND')}</td>
                <td>{journeyTime(addon.validFrom)} – {journeyTime(addon.validTo)}</td>
                <td>{addon.policyReference}</td>
                <td>{statusLabels[addon.status] ?? 'Chưa xác định'}</td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <p className={styles.muted}>Không có gói bảo hiểm bổ sung tùy chọn đang áp dụng (không chặn nộp hồ sơ).</p>
        )}
        {historicalAddons.length > 0 && (
          <details>
            <summary>Phiên bản bảo hiểm bổ sung lịch sử / đã ngừng áp dụng ({historicalAddons.length})</summary>
            <DataTable
              label="Phiên bản bảo hiểm bổ sung lịch sử"
              headers={['Mã gói', 'Phí / người / ngày', 'Mức bảo hiểm', 'Hiệu lực', 'Tham chiếu', 'Trạng thái']}
              numericColumns={[1, 2]}
            >
              {historicalAddons.map(addon => (
                <tr key={addon.selectionId}>
                  <th scope="row">{addon.planCode}</th>
                  <td className={styles.number}>{formatMoney(addon.premiumPerPersonDayVnd, 'VND')}</td>
                  <td className={styles.number}>{formatMoney(addon.sumInsuredVnd, 'VND')}</td>
                  <td>{journeyTime(addon.validFrom)} – {journeyTime(addon.validTo)}</td>
                  <td>{addon.policyReference}</td>
                  <td>{statusLabels[addon.status] ?? 'Chưa xác định'}</td>
                </tr>
              ))}
            </DataTable>
          </details>
        )}
      </div>}
    </div>
  )
}
