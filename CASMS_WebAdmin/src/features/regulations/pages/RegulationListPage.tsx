import { apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { downloadCsv } from '@/shared/lib/download-csv'
import { CollectionSummary, DataTable, Field } from '@/shared/ui'
import { DateTime24Field } from '@/shared/components/DateTime24Field'
import { formatRegulationValue } from '@/shared/i18n/regulation-labels'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { regulationsApi } from '../api/regulations-api'
import type {
  RegulationListItem,
  RegulationListQuery,
} from '../model/regulation'
import {
  formatDateTime,
  regulationInput,
  regulationInstant,
  scopeLabels,
  typeLabels,
} from '../model/regulation'
import {
  AdminFrame,
  Button,
  LoadingPanel,
  Notice,
  PageHeader,
  Panel,
  RegulationWorkspaceTabs,
  StatusBadge,
} from '../components/RegulationUI'
import styles from '../components/Regulations.module.css'

const emptyQuery: RegulationListQuery = {
  search: '',
  type: 'ALL',
  scope: 'ALL',
  status: 'ALL',
  effectiveAt: regulationInput(Date.now()),
  effectiveOnly: false,
}

type ComplianceScope = keyof typeof scopeLabels
type ComplianceRow = { scope: ComplianceScope; active: number; upcoming: number; expired: number }

export function RegulationListPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const access = useSessionAccess()
  const showCompliance = access.status === 'ready' && access.roles.includes('OPERATIONS_MANAGER') && access.has('REGULATION_READ')
  const isReportView = showCompliance && searchParams.get('view') === 'reports'

  const [scope, setScope] = useState<ComplianceScope | ''>('')
  const [effectiveAt, setEffectiveAt] = useState(() => regulationInput(Date.now()))
  const [complianceFilter, setComplianceFilter] = useState<{ at: string; scope?: ComplianceScope }>(
    () => ({ at: regulationInstant(effectiveAt) }),
  )
  const [exporting, setExporting] = useState(false)
  const [complianceError, setComplianceError] = useState('')

  // Only fetch compliance summary when on the Reports workspace (avoid unrelated workspace API calls).
  const compliance = useReadQuery(
    `regulation-compliance:${access.userId}:${isReportView}:${complianceFilter.at}:${complianceFilter.scope}`,
    useCallback(
      signal => isReportView
        ? apiRequest<ComplianceRow[]>('/operational-regulations/compliance-summary', { signal, query: complianceFilter })
        : Promise.resolve(null),
      [isReportView, complianceFilter],
    ),
  )

  function applyComplianceFilters(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault()
    setComplianceError('')
    try {
      setComplianceFilter({ at: regulationInstant(effectiveAt), scope: scope || undefined })
    } catch {
      setComplianceError('Chọn thời điểm kiểm tra hợp lệ (dd/MM/yyyy và giờ 24h HH:mm).')
    }
  }

  async function exportCompliance() {
    if (exporting || !access.has('REPORT_GENERATE')) return
    setExporting(true)
    setComplianceError('')
    try {
      const csv = await apiRequest<string>('/operational-regulations/compliance-summary/export', {
        method: 'POST',
        body: complianceFilter,
      })
      downloadCsv(csv, 'bao-cao-quy-dinh-van-hanh.csv')
    } catch {
      setComplianceError('Chưa xuất được báo cáo quy định.')
    } finally {
      setExporting(false)
    }
  }

  const [query, setQuery] = useState(() => ({ ...emptyQuery, effectiveAt: regulationInput(Date.now()) }))
  const [appliedQuery, setAppliedQuery] = useState(query)
  const [items, setItems] = useState<RegulationListItem[]>([])
  const [loading, setLoading] = useState(!isReportView)
  const [error, setError] = useState('')

  useEffect(() => {
    if (isReportView) return
    let active = true
    const controller = new AbortController()
    void regulationsApi
      .list(appliedQuery, controller.signal)
      .then((data) => {
        if (active) setItems(data)
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Không tải được danh sách quy định.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [appliedQuery, isReportView])

  const applyFilters = (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault()
    setLoading(true)
    setError('')
    const next = { ...query, effectiveAt: query.effectiveAt || regulationInput(Date.now()) }
    setQuery(next)
    setAppliedQuery(next)
  }

  const resetFilters = () => {
    setLoading(true)
    setError('')
    const next = { ...emptyQuery, effectiveAt: regulationInput(Date.now()) }
    setQuery(next)
    setAppliedQuery(next)
  }

  const totals = (compliance.data ?? []).reduce(
    (acc, row) => ({
      active: acc.active + row.active,
      upcoming: acc.upcoming + row.upcoming,
      expired: acc.expired + row.expired,
    }),
    { active: 0, upcoming: 0, expired: 0 },
  )

  return (
    <AdminFrame>
      <PageHeader
        title={isReportView ? 'Báo cáo trạng thái quy định' : 'Quy tắc vận hành'}
        description={
          isReportView
            ? 'Tổng hợp số lượng quy tắc vận hành theo phạm vi và thời điểm kiểm tra.'
            : 'Điều kiện vận hành có cấu trúc dùng trong kiểm tra tàu và chuyến khởi hành.'
        }
        actions={
          isReportView ? (
            compliance.data && !compliance.error && access.has('REPORT_GENERATE') ? (
              <Button tone="secondary" size="compact" autoWidth disabled={exporting} onClick={() => void exportCompliance()}>
                {exporting ? 'Đang xuất CSV…' : 'Xuất CSV quy định'}
              </Button>
            ) : undefined
          ) : (
            access.canDo('REGULATION_CREATE') && (
              <Button disabled={!access.canDo('REGULATION_CREATE')} onClick={() => { if (access.canDo('REGULATION_CREATE')) navigate('/operations/regulations/new') }}>
                Tạo quy tắc
              </Button>
            )
          )
        }
      />

      {showCompliance && (
        <RegulationWorkspaceTabs active={isReportView ? 'reports' : 'rules'} />
      )}

      {isReportView && (
        <div className={styles.listWorkspace}>
          <form className={styles.reportToolbar} aria-label="Bộ lọc báo cáo quy định" onSubmit={applyComplianceFilters}>
            <div className={styles.reportScopeField}>
              <Field htmlFor="compliance-scope" label="Phạm vi báo cáo">
                <select id="compliance-scope" value={scope} onChange={event => setScope(event.target.value as ComplianceScope | '')}>
                  <option value="">Tất cả phạm vi</option>
                  {Object.entries(scopeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </Field>
            </div>
            <div className={styles.reportDateField}>
              <DateTime24Field
                id="compliance-at"
                label="Thời điểm kiểm tra (giờ Việt Nam) *"
                hint=""
                required
                value={effectiveAt}
                onChange={setEffectiveAt}
              />
            </div>
            <div className={styles.reportActionGroup}>
              <Button type="submit" tone="primary" size="compact" autoWidth>Xem báo cáo</Button>
            </div>
          </form>

          <p className={styles.resultsMeta}>
            Dữ liệu đang hiển thị tại mốc <strong>{formatDateTime(complianceFilter.at)}</strong>
            {' · '}
            {complianceFilter.scope ? `Phạm vi: ${scopeLabels[complianceFilter.scope]}` : 'Tất cả phạm vi'}.
            {' '}Bản nháp có ngày hiệu lực dự kiến không tự động kích hoạt khi đến mốc thời gian.
          </p>

          {complianceError && <Notice title="Bộ lọc chưa hợp lệ" tone="error" role="alert"><p>{complianceError}</p></Notice>}
          {compliance.loading && <LoadingPanel label="Đang tải báo cáo…" />}
          {compliance.error && (
            <Notice title="Chưa tải được báo cáo" tone="error" role="alert">
              <p>Không thể tải số liệu báo cáo quy định.</p>
              <Button size="compact" autoWidth onClick={compliance.retry}>Tải lại</Button>
            </Notice>
          )}

          {compliance.data && !compliance.error && (
            <>
              <div className={styles.reportMetrics} aria-label="Tổng hợp theo kết quả báo cáo">
                <div className={styles.metricCard}>
                  <span className={styles.metricLabel}>Đang hiệu lực</span>
                  <strong className={styles.metricValue}>{totals.active}</strong>
                </div>
                <div className={styles.metricCard}>
                  <span className={styles.metricLabel}>Bản nháp có ngày hiệu lực dự kiến</span>
                  <strong className={styles.metricValue}>{totals.upcoming}</strong>
                </div>
                <div className={styles.metricCard}>
                  <span className={styles.metricLabel}>Hết hiệu lực</span>
                  <strong className={styles.metricValue}>{totals.expired}</strong>
                </div>
              </div>

              <Panel title="Chi tiết theo phạm vi áp dụng">
                <DataTable
                  label="Báo cáo trạng thái quy định"
                  numericColumns={[1, 2, 3]}
                  headers={['Phạm vi', 'Đang hiệu lực', 'Bản nháp có ngày hiệu lực dự kiến', 'Hết hiệu lực']}
                >
                  {compliance.data.map(row => (
                    <tr key={row.scope}>
                      <td>{scopeLabels[row.scope]}</td>
                      <td data-numeric>{row.active}</td>
                      <td data-numeric>{row.upcoming}</td>
                      <td data-numeric>{row.expired}</td>
                    </tr>
                  ))}
                </DataTable>
              </Panel>
            </>
          )}
        </div>
      )}

      {!isReportView && (
        <>
          <CollectionSummary
            count={loading || error ? null : items.length}
            filtered={Boolean(appliedQuery.search || appliedQuery.type !== 'ALL' || appliedQuery.scope !== 'ALL' || appliedQuery.status !== 'ALL' || appliedQuery.effectiveOnly)}
            label="Quy tắc trong kết quả"
            scope={`Mốc tra cứu: ${formatDateTime(appliedQuery.effectiveAt)}`}
          />

          <section className={styles.listWorkspace} aria-label="Tra cứu quy tắc vận hành">
            <form className={styles.filterToolbar} aria-label="Bộ lọc quy định" onSubmit={applyFilters}>
              <div className={styles.filterRowPrimary}>
                <Field htmlFor="reg-search" label="Tìm theo tên hoặc mã">
                  <input
                    id="reg-search"
                    type="search"
                    onChange={(event) => setQuery((current) => ({ ...current, search: event.target.value }))}
                    placeholder="Nhập mã hoặc tên quy tắc"
                    value={query.search}
                  />
                </Field>
                <Field htmlFor="reg-type" label="Loại quy tắc">
                  <select
                    id="reg-type"
                    onChange={(event) => setQuery((current) => ({ ...current, type: event.target.value as RegulationListQuery['type'] }))}
                    value={query.type}
                  >
                    <option value="ALL">Tất cả</option>
                    <option value="SPEED">Tốc độ</option>
                    <option value="CAPACITY">Sức chứa</option>
                    <option value="SAFETY">An toàn</option>
                    <option value="WEATHER">Thời tiết</option>
                    <option value="ENVIRONMENT">Môi trường</option>
                    <option value="HEALTH">Sức khỏe</option>
                  </select>
                </Field>
                <Field htmlFor="reg-scope" label="Phạm vi">
                  <select
                    id="reg-scope"
                    onChange={(event) => setQuery((current) => ({ ...current, scope: event.target.value as RegulationListQuery['scope'] }))}
                    value={query.scope}
                  >
                    <option value="ALL">Tất cả</option>
                    <option value="GLOBAL">Toàn hệ thống</option>
                    <option value="SHIP">Theo tàu</option>
                    <option value="CRUISE">Theo chuyến khởi hành</option>
                  </select>
                </Field>
                <Field htmlFor="reg-status" label="Vòng đời">
                  <select
                    id="reg-status"
                    onChange={(event) => setQuery((current) => ({ ...current, status: event.target.value as RegulationListQuery['status'] }))}
                    value={query.status}
                  >
                    <option value="ALL">Tất cả</option>
                    <option value="DRAFT">Bản nháp</option>
                    <option value="ACTIVE">Đã kích hoạt</option>
                    <option value="INACTIVE">Đã ngừng kích hoạt</option>
                    <option value="EXPIRED">Hết hạn</option>
                  </select>
                </Field>
                <Field htmlFor="reg-current-only" label="Hiệu lực">
                  <select
                    id="reg-current-only"
                    value={query.effectiveOnly ? 'current' : 'all'}
                    onChange={event => setQuery(current => ({ ...current, effectiveOnly: event.target.value === 'current' }))}
                  >
                    <option value="all">Tất cả quy tắc</option>
                    <option value="current">Đang hiệu lực tại mốc chọn</option>
                  </select>
                </Field>
              </div>

              <div className={styles.filterRowSecondary}>
                <div className={styles.filterLookup}>
                  <DateTime24Field
                    id="reg-effective-at"
                    label="Thời điểm tra cứu (giờ Việt Nam)"
                    hint=""
                    value={query.effectiveAt}
                    onChange={val => setQuery(current => ({ ...current, effectiveAt: val }))}
                  />
                </div>
                <div className={styles.filterActions}>
                  <Button type="submit" tone="secondary" size="compact" autoWidth>Áp dụng bộ lọc</Button>
                  <Button type="button" onClick={resetFilters} tone="text" size="compact" autoWidth>Đặt lại</Button>
                </div>
              </div>
            </form>
          </section>

          <section className={styles.listWorkspace} aria-label="Danh sách quy tắc vận hành">
            {loading ? <LoadingPanel /> : null}
            {!loading && error ? (
              <Notice title="Không tải được dữ liệu" tone="error" role="alert">
                <p>{error}</p>
                <Button
                  onClick={() => {
                    setLoading(true)
                    setError('')
                    setAppliedQuery({ ...appliedQuery })
                  }}
                  tone="secondary"
                >
                  Thử lại
                </Button>
              </Notice>
            ) : null}
            {!loading && !error && items.length === 0 ? (
              <div className={styles.emptyState}>
                <strong>Không có kết quả phù hợp</strong>
                <p>Thử mã/tên khác hoặc đặt lại bộ lọc.</p>
                <Button onClick={resetFilters} tone="secondary">Đặt lại bộ lọc</Button>
              </div>
            ) : null}
            {!loading && !error && items.length > 0 ? (
              <DataTable
                label="Danh sách quy tắc vận hành"
                headers={['Quy tắc vận hành', 'Loại', 'Giá trị áp dụng', 'Phạm vi', 'Thời gian hiệu lực', 'Vòng đời', 'Hiệu lực tại mốc chọn']}
              >
                {items.map((item) => (
                  <tr key={item.id}>
                    <th scope="row">
                      <Link className={styles.ruleLink} to={`/operations/regulations/${item.id}`}>
                        {item.name}
                      </Link>
                      <span className={styles.ruleCode}>{item.code}</span>
                    </th>
                    <td>{typeLabels[item.type]}</td>
                    <td>{formatRegulationValue(item.value, item.unit)}</td>
                    <td>{scopeLabels[item.scope]}</td>
                    <td>
                      <span className={styles.periodCell}>{formatDateTime(item.effectiveFrom)}</span>
                      <span className={styles.periodSub}>
                        {item.effectiveTo ? `Đến ${formatDateTime(item.effectiveTo)}` : 'Không giới hạn ngày kết thúc'}
                      </span>
                    </td>
                    <td><StatusBadge status={item.status} /></td>
                    <td><StatusBadge status={item.effectiveStatus} /></td>
                  </tr>
                ))}
              </DataTable>
            ) : null}
          </section>
        </>
      )}
    </AdminFrame>
  )
}
