import { Badge, Button, Loading, Notice } from '@/shared/ui'
import {
  describeWorkforceBlocker,
  resolveBlockerTarget,
  type WorkforceBlockerTarget,
  type WorkforceReadiness,
} from '../model/supplier-workforce'
import styles from './CrmWorkforceWorkspace.module.css'

export function CrmWorkforceReadiness({
  readiness,
  loading,
  refreshing,
  error,
  stale,
  mutationUncertain,
  onReload,
  onClearUncertain,
  onJumpToSection,
}: {
  readiness: WorkforceReadiness
  loading: boolean
  refreshing: boolean
  error: Error | null
  stale: boolean
  mutationUncertain: boolean
  onReload: () => void
  onClearUncertain: () => void
  onJumpToSection?: (target: WorkforceBlockerTarget) => void
}) {
  return (
    <section aria-label="Tổng quan sẵn sàng nhân lực" className={styles.sectionBlock}>
      <div className={styles.sectionHeader}>
        <h3>Tổng quan sẵn sàng nhân lực</h3>
        <div className={styles.btnGroup}>
          <Badge
            label={
              loading ? 'Đang tải…'
                : error ? 'Chưa xác minh'
                  : mutationUncertain ? 'Cần đối chiếu kết quả'
                    : readiness.inconsistent ? 'Dữ liệu chưa nhất quán'
                      : stale || refreshing ? 'Đang cập nhật'
                        : readiness.workforceReady ? 'Đủ điều kiện bàn giao' : 'Cần hoàn thiện'
            }
            tone={
              error || mutationUncertain || readiness.inconsistent ? 'warning'
                : readiness.workforceReady ? 'success' : 'neutral'
            }
          />
          <Button tone="text" size="compact" onClick={onReload}>Tải lại nhân lực</Button>
        </div>
      </div>

      {loading && <Loading label="Đang tải trạng thái nhân lực của chuyến…" />}

      {error && (
        <Notice tone="error" title="Chưa tải được trạng thái nhân lực">
          <p>{error.message || 'Không thể xác minh trạng thái nhân lực từ máy chủ.'}</p>
          <Button tone="secondary" size="compact" onClick={onReload}>Thử lại</Button>
        </Notice>
      )}

      {mutationUncertain && (
        <Notice tone="warning" title="Chưa xác định được kết quả lưu trước đó">
          <p>Hệ thống đã tạm khóa thao tác gửi mới và bàn giao để tránh tạo trùng phân công. Vui lòng đối chiếu lại trạng thái từ máy chủ.</p>
          <Button tone="secondary" size="compact" onClick={onClearUncertain}>Đối chiếu trạng thái từ máy chủ</Button>
        </Notice>
      )}

      {readiness.inconsistent && !loading && !error && (
        <Notice tone="warning" title="Dữ liệu nhân lực chưa nhất quán">
          <p>Dữ liệu nhân lực chưa nhất quán. Vui lòng tải lại để đối chiếu.</p>
          <Button tone="secondary" size="compact" onClick={onReload}>Tải lại để đối chiếu</Button>
        </Notice>
      )}

      {!loading && !error && (
        <>
          <div className={styles.metricsGrid}>
            <div className={styles.metricCard}>
              <span className={styles.metricLabel}>Người phụ trách</span>
              <span className={styles.metricValue}>{readiness.managersAssignedCount} / 3</span>
            </div>
            <div className={styles.metricCard}>
              <span className={styles.metricLabel}>Nhóm thuê ngoài đáp ứng</span>
              <span className={styles.metricValue}>{readiness.externalGroupsSatisfiedCount} / 3 nhóm</span>
            </div>
            <div className={styles.metricCard}>
              <span className={styles.metricLabel}>Tổng nhân lực thuê ngoài</span>
              <span className={styles.metricValue}>{readiness.externalHeadcount} người</span>
            </div>
            <div className={styles.metricCard}>
              <span className={styles.metricLabel}>Nhân viên nội bộ</span>
              <span className={styles.metricValue}>{readiness.companyStaffCount} người</span>
            </div>
          </div>

          {readiness.blockers.length > 0 && (
            <Notice tone="warning" title={`Còn ${readiness.blockers.length} hạng mục cần hoàn thiện trước khi bàn giao`}>
              <ul className={styles.blockerList}>
                {readiness.blockers.map(code => {
                  const target = resolveBlockerTarget(code)
                  return (
                    <li key={code} className={styles.blockerItem}>
                      <span>{describeWorkforceBlocker(code)}</span>
                      {target && onJumpToSection && (
                        <Button
                          type="button"
                          tone="text"
                          size="compact"
                          onClick={() => onJumpToSection(target)}
                        >
                          Đi tới mục này
                        </Button>
                      )}
                    </li>
                  )
                })}
              </ul>
            </Notice>
          )}
        </>
      )}
    </section>
  )
}
