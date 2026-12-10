import { useCallback, useEffect, useMemo, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { AdminFrame, Badge, Button, ButtonLink, Empty, Field, Loading, Notice, PageHeader, Tabs } from '@/shared/ui'
import { routes } from '@/shared/routing'
import { getFinanceInsuranceInbox, subscribeFinanceInboxRefresh } from '../api/insurance-api'
import {
  classifyFinanceInboxGroup,
  formatAsmHandoffStatusLabel,
  formatCruiseStatusLabel,
  formatInsuranceBlockerLabel,
  formatPlannedScopeLabel,
  formatWorkflowStatusLabel,
  type FinanceInboxGroup,
  type FinanceInsuranceInboxItem,
} from '../model/insurance-contract'
import { formatInsuranceDateTime24h } from '../model/finance-insurance-workflow'
import styles from '../components/FinanceInsurance.module.css'

type InboxFilter = 'all' | FinanceInboxGroup

function resolveInboxBaselineBadge(item: FinanceInsuranceInboxItem): {
  readonly label: string
  readonly tone: 'success' | 'warning' | 'neutral'
} {
  if (item.baselineCurrent && item.baselineSelectionId) {
    return { label: 'Đã xác nhận cơ sở', tone: 'success' }
  }
  if (item.baselineSelectionId && !item.baselineCurrent) {
    return { label: 'Bảo hiểm cơ sở cần rà soát lại', tone: 'warning' }
  }
  if (item.canConfirmBaseline) {
    return { label: 'Chờ xác nhận cơ sở', tone: 'warning' }
  }
  return { label: 'Chưa xác nhận cơ sở', tone: 'neutral' }
}

function resolveInboxNextAction(item: FinanceInsuranceInboxItem): string {
  if (item.readOnly) {
    return 'Chỉ xem hồ sơ bảo hiểm'
  }
  if (item.canConfirmBaseline && !item.baselineCurrent) {
    return item.baselineSelectionId
      ? 'Rà soát thay đổi và xác nhận lại bảo hiểm cơ sở'
      : 'Rà soát và xác nhận bảo hiểm cơ sở'
  }
  if (!item.baselineCurrent && item.activeOptionalAddonCount > 0) {
    return 'Bảo hiểm cơ sở cần rà soát lại · Theo dõi hoặc ngừng bán bảo hiểm bổ sung'
  }
  if (item.canCreateOptionalAddon) {
    return 'Quản lý gói bảo hiểm bổ sung'
  }
  if (item.activeOptionalAddonCount > 0) {
    return 'Theo dõi hoặc ngừng bán gói bảo hiểm bổ sung'
  }
  if (item.canConfirmBaseline) {
    return 'Rà soát phương án bảo hiểm cơ sở'
  }
  return 'Xem chi tiết hồ sơ bảo hiểm'
}

export function FinanceInsuranceInboxPage() {
  const access = useSessionAccess()
  const isFinance = access.status === 'ready' && access.roles.includes('FINANCE_OFFICER')
  const [filter, setFilter] = useState<InboxFilter>('all')
  const [search, setSearch] = useState('')
  const [refreshTick, setRefreshTick] = useState(0)

  useEffect(() => subscribeFinanceInboxRefresh(() => setRefreshTick(v => v + 1)), [])

  const loadInbox = useCallback(
    (signal: AbortSignal) => (isFinance ? getFinanceInsuranceInbox(signal) : Promise.resolve(null)),
    [isFinance],
  )

  const inboxQuery = useReadQuery<FinanceInsuranceInboxItem[] | null>(
    `finance-insurance-inbox:${access.userId ?? ''}:${isFinance}:${refreshTick}`,
    loadInbox,
    `finance-insurance-inbox:${access.userId ?? ''}:${isFinance}`,
  )

  const items = useMemo(() => inboxQuery.data ?? [], [inboxQuery.data])

  const counts = useMemo(() => {
    let pending = 0
    let confirmed = 0
    let readOnly = 0
    for (const item of items) {
      const group = classifyFinanceInboxGroup(item)
      if (group === 'pending_baseline') pending += 1
      else if (group === 'confirmed_optional') confirmed += 1
      else readOnly += 1
    }
    return { all: items.length, pending, confirmed, readOnly }
  }, [items])

  const normalizedSearch = search.trim().toLocaleLowerCase('vi')
  const visibleItems = useMemo(() => {
    const byGroup = filter === 'all' ? items : items.filter(item => classifyFinanceInboxGroup(item) === filter)
    if (!normalizedSearch) return byGroup
    return byGroup.filter(item =>
      `${item.cruiseCode} ${item.cruiseName} ${item.baselinePlanCode ?? ''}`.toLocaleLowerCase('vi').includes(normalizedSearch),
    )
  }, [filter, items, normalizedSearch])

  const errorKind = useMemo<'forbidden' | 'malformed' | 'failed' | null>(() => {
    const err = inboxQuery.error
    if (!err) return null
    if (
      err instanceof ApiError
      && (err.status === 403
        || err.code === 'INSURANCE_FINANCE_SCOPE_FORBIDDEN'
        || err.code === 'INSURANCE_READ_SCOPE_FORBIDDEN')
    ) {
      return 'forbidden'
    }
    if (err instanceof ApiError && err.code === 'INSURANCE_RESPONSE_INVALID') {
      return 'malformed'
    }
    return 'failed'
  }, [inboxQuery.error])

  return (
    <AdminFrame>
      <div className={styles.page}>
      <PageHeader
        breadcrumbItems={[{ label: 'Tài chính', to: routes.finance.transactions() }]}
        title="Bảo hiểm chuyến đi"
        description="Danh sách các chuyến khởi hành được phân công cho Tài chính để xác nhận bảo hiểm cơ sở và quản lý gói bảo hiểm bổ sung."
        actions={
          isFinance ? (
            <Button
              tone="secondary"
              size="compact"
              autoWidth
              disabled={inboxQuery.loading || inboxQuery.refreshing}
              onClick={inboxQuery.retry}
            >
              {inboxQuery.refreshing ? 'Đang làm mới…' : 'Làm mới danh sách'}
            </Button>
          ) : undefined
        }
      />

      {access.status !== 'ready' ? (
        <Loading label="Đang kiểm tra quyền truy cập hộp thư bảo hiểm…" />
      ) : !isFinance ? (
        <Notice title="Không có quyền truy cập hộp thư bảo hiểm" tone="error">
          <p>Hộp thư bảo hiểm chuyến đi chỉ dành cho nhân sự Tài chính được phân công.</p>
        </Notice>
      ) : inboxQuery.loading && !inboxQuery.data ? (
        <Loading label="Đang tải danh sách chuyến được phân công bảo hiểm…" />
      ) : errorKind === 'forbidden' ? (
        <Notice title="Không có quyền truy cập hộp thư bảo hiểm" tone="error">
          <p>Máy chủ từ chối quyền truy cập hộp thư bảo hiểm cho tài khoản hiện tại.</p>
          <div className={styles.footerActions}>
            <ButtonLink tone="secondary" autoWidth to={routes.finance.transactions()}>
              Về giao dịch tài chính
            </ButtonLink>
          </div>
        </Notice>
      ) : errorKind === 'malformed' ? (
        <Notice title="Dữ liệu hộp thư bảo hiểm chưa đúng định dạng" tone="error">
          <p>
            {inboxQuery.error?.message ?? 'Phản hồi hộp thư bảo hiểm từ máy chủ thiếu thông tin định danh hoặc trạng thái hợp lệ.'}
          </p>
          <div className={styles.footerActions}>
            <Button tone="secondary" autoWidth onClick={inboxQuery.retry}>
              Tải lại hộp thư
            </Button>
          </div>
        </Notice>
      ) : errorKind === 'failed' && !inboxQuery.data ? (
        <Notice title="Chưa tải được hộp thư bảo hiểm" tone="error">
          <p>{inboxQuery.error?.message ?? 'Không thể kết nối máy chủ để tải danh sách chuyến bảo hiểm.'}</p>
          <div className={styles.footerActions}>
            <Button tone="secondary" autoWidth onClick={inboxQuery.retry}>
              Thử tải lại
            </Button>
          </div>
        </Notice>
      ) : (
        <>
          {inboxQuery.stale && inboxQuery.data && (
            <Notice title="Dữ liệu hộp thư có thể đã cũ" tone="warning">
              <p>
                {inboxQuery.error
                  ? 'Lần làm mới gần nhất chưa thành công; danh sách bên dưới là bản đọc trước đó.'
                  : 'Đang đồng bộ danh sách chuyến bảo hiểm mới nhất từ máy chủ.'}
              </p>
              {inboxQuery.error && (
                <div className={styles.footerActions}>
                  <Button tone="secondary" size="compact" autoWidth onClick={inboxQuery.retry}>
                    Thử làm mới lại
                  </Button>
                </div>
              )}
            </Notice>
          )}

          {items.length === 0 ? (
            <Empty title="Chưa có chuyến khởi hành nào được phân công">
              <p>
                Hiện chưa có chuyến khởi hành nào được gán cho tài khoản Tài chính của bạn. Khi Điều phối chuyến phân
                công chuyến mới, hồ sơ bảo hiểm sẽ xuất hiện tại đây.
              </p>
            </Empty>
          ) : (
            <>
              <Field htmlFor="finance-insurance-search" label="Tìm chuyến khởi hành">
                <input
                  id="finance-insurance-search"
                  type="search"
                  placeholder="Mã chuyến, tên chuyến hoặc mã gói cơ sở…"
                  value={search}
                  onChange={event => setSearch(event.target.value)}
                />
              </Field>
              <Tabs
                id="finance-insurance-inbox-filter"
                label="Phân nhóm hộp thư bảo hiểm"
                value={filter}
                onChange={setFilter}
                items={[
                  { key: 'all', label: `Tất cả (${counts.all})` },
                  { key: 'pending_baseline', label: `Chờ xác nhận bảo hiểm (${counts.pending})` },
                  { key: 'confirmed_optional', label: `Đã xác nhận / Quản lý bảo hiểm bổ sung (${counts.confirmed})` },
                  { key: 'read_only', label: `Hồ sơ chỉ đọc (${counts.readOnly})` },
                ]}
              />

              {visibleItems.length === 0 ? (
                <Empty title="Không có chuyến phù hợp trong nhóm này">
                  <p>Chọn nhóm khác để xem các chuyến bảo hiểm còn lại được phân công.</p>
                </Empty>
              ) : (
                <div className={styles.inboxList} aria-label="Danh sách chuyến bảo hiểm được phân công">
                  {visibleItems.map(item => {
                    const baselineBadge = resolveInboxBaselineBadge(item)
                    const nextAction = resolveInboxNextAction(item)
                    const periodLabel =
                      item.departureAt && item.returnAt
                        ? `${formatInsuranceDateTime24h(item.departureAt)} – ${formatInsuranceDateTime24h(item.returnAt)}`
                        : 'Chưa xác định thời gian chuyến'
                    const blockerLabels = item.blockers.map(formatInsuranceBlockerLabel)

                    return (
                      <article
                        key={item.cruiseId}
                        className={styles.inboxCard}
                        aria-label={`Chuyến ${item.cruiseCode} ${item.cruiseName}`}
                      >
                        <div className={styles.inboxCardHeader}>
                          <div className={styles.titleGroup}>
                            <div className={styles.inboxTitleRow}>
                              <h3 className={styles.sectionHeading}>{item.cruiseName}</h3>
                              <span className={styles.codePill}>{item.cruiseCode}</span>
                            </div>
                            <p className={styles.subtitle}>
                              {formatPlannedScopeLabel(item.plannedScope)} · {formatCruiseStatusLabel(item.cruiseStatus)} ·{' '}
                              {formatWorkflowStatusLabel(item.workflowStatus)}
                              {item.workflowVersion ? ` (${item.workflowVersion})` : ''}
                            </p>
                          </div>
                          <div className={styles.badgeGroup}>
                            <Badge label={baselineBadge.label} tone={baselineBadge.tone} />
                            {item.readOnly && <Badge label="Chỉ đọc" tone="neutral" />}
                          </div>
                        </div>

                        <dl className={styles.inboxMetrics}>
                          <div className={styles.persistedMetric}>
                            <dt>Thời gian chuyến</dt>
                            <dd>{periodLabel}</dd>
                          </div>
                          <div className={styles.persistedMetric}>
                            <dt>Hành động tiếp theo</dt>
                            <dd>{nextAction}</dd>
                          </div>
                          <div className={styles.persistedMetric}>
                            <dt>Bảo hiểm bổ sung</dt>
                            <dd>{item.activeOptionalAddonCount} gói đang áp dụng</dd>
                          </div>
                          <div className={styles.persistedMetric}>
                            <dt>Bàn giao Quản lý dịch vụ</dt>
                            <dd>{formatAsmHandoffStatusLabel(item.asmHandoffStatus)}</dd>
                          </div>
                        </dl>

                        {blockerLabels.length > 0 && (
                          <ul className={styles.blockerList} aria-label="Điều kiện đang chặn thao tác">
                            {blockerLabels.map((text, idx) => (
                              <li key={`${item.cruiseId}-blocker-${idx}`}>{text}</li>
                            ))}
                          </ul>
                        )}

                        <div className={styles.inboxCardFooter}>
                          <span className={styles.subtitle}>
                            {item.baselinePlanCode
                              ? `Gói cơ sở: ${item.baselinePlanCode}${item.baselineCurrent ? ' (khớp chương trình)' : ' (cần rà soát lại)'}`
                              : 'Chưa có gói bảo hiểm cơ sở được chọn'}
                          </span>
                          <ButtonLink
                            size="compact"
                            tone={item.canConfirmBaseline && !item.baselineCurrent ? 'primary' : 'secondary'}
                            autoWidth
                            to={routes.finance.insurance.detail(item.cruiseId)}
                          >
                            Xem hồ sơ bảo hiểm
                          </ButtonLink>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </>
      )}
      </div>
    </AdminFrame>
  )
}
