import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Badge, Button, DataTable, Empty, Icon, Loading, Notice } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  getSupplierOwnAnalytics,
  type SupplierAnalyticsDashboard,
} from './dashboard-api'
import {
  reportStartYmd,
  cruiseStatusTone,
  formatCompactVnd,
  formatCruiseStatusLabel,
  formatPercent,
  formatSupplierDateBasisLabel,
  formatSupplierKindLabel,
  formatVnd,
  formatYmdDisplay,
  todayVnYmd,
} from './dashboard-format'
import { prioritizeSupplierCruises } from './dashboard-logic'
import {
  CommandLeadCard,
  DashboardFreshnessBar,
  DashboardTabs,
  FactList,
  KpiTileStrip,
  ProgressRow,
  type KpiTileEntry,
  DashboardFilterFields,
} from './DashboardPrimitives'
import { DonutChart, GroupedHorizontalBarChart } from './DashboardCharts'
import styles from './Dashboard.module.css'

type SupplierTab = 'SCHEDULE' | 'CATALOG' | 'SETTLEMENT'
type SupplierDateBasis = 'PLANNED_DEPARTURE' | 'USAGE_OCCURRED'

type SupplierSnap = {
  reqKey: string
  data: SupplierAnalyticsDashboard | null
  error: string | null
  staleNotice: string | null
}

export function SupplierOverviewView({ actorId }: { actorId: string }) {
  const navigate = useNavigate()
  const [todayYmd] = useState(() => todayVnYmd())
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [dateBasis, setDateBasis] = useState<SupplierDateBasis>('PLANNED_DEPARTURE')
  const [reloadTick, setReloadTick] = useState(0)
  const [snap, setSnap] = useState<SupplierSnap | null>(null)
  const [activeTab, setActiveTab] = useState<SupplierTab>('SCHEDULE')
  const reqSeqRef = useRef(0)

  const rangeError = from && to && from > to ? 'Ngày bắt đầu không thể lớn hơn ngày kết thúc.' : null
  const reqKey = `${actorId}|${from}|${to}|${dateBasis}|${reloadTick}`
  const loading = !rangeError && snap?.reqKey !== reqKey
  const data = !rangeError && snap?.reqKey === reqKey ? snap.data : null
  const error = snap?.reqKey === reqKey ? snap.error : null
  const staleNotice = snap?.reqKey === reqKey ? snap.staleNotice : null

  useEffect(() => {
    if (rangeError) return
    const controller = new AbortController()
    const seq = ++reqSeqRef.current

    getSupplierOwnAnalytics({
      from: from || undefined,
      to: to || undefined,
      dateBasis,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted || seq !== reqSeqRef.current) return
        setSnap({ reqKey, data: res, error: null, staleNotice: null })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== reqSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        const msg = err instanceof CleanCoreApiError ? err.message : 'Không thể tải dữ liệu tổng quan đối tác.'
        setSnap({ reqKey, data: null, error: msg, staleNotice: null })
      })

    return () => controller.abort()
  }, [dateBasis, from, rangeError, reqKey, to])

  const prioritized = useMemo(
    () => (data ? prioritizeSupplierCruises(data) : { servingSchedule: [], settlementItems: [] }),
    [data],
  )

  const kpiEntries: readonly KpiTileEntry[] = useMemo(() => {
    if (!data) return []
    return [
      {
        id: 'serving',
        icon: 'ship',
        label: 'Chuyến sắp & đang phục vụ',
        value: `${data.inProgressCruises} / ${data.upcomingCruises}`,
        caption: `${data.inProgressCruises} đang vận hành · ${data.upcomingCruises} sắp tới · ${data.completedCruises} hoàn thành`,
        tone: data.inProgressCruises > 0 ? 'info' : 'neutral',
      },
      {
        id: 'passengers',
        icon: 'users',
        label: 'Khách đã dùng / có quyền',
        value: `${data.distinctServedPassengers} / ${data.distinctEligiblePassengers}`,
        caption: `Tỷ lệ sử dụng: ${formatPercent(data.utilizationPercent)} · ${data.validUsageEvents} lượt`,
        tone: 'info',
      },
      {
        id: 'expiring',
        icon: 'receiptText',
        label: 'Hợp đồng đang hiệu lực',
        value: String(data.activeContracts),
        caption: data.expiringContracts > 0 ? `${data.expiringContracts} hợp đồng sắp hết hạn` : 'Không có hợp đồng sắp hết hạn',
        tone: data.expiringContracts > 0 ? 'warning' : 'success',
        onClick: () => navigate('/supplier/contracts'),
      },
      {
        id: 'outstanding',
        icon: 'wallet',
        label: 'Công nợ còn phải nhận',
        value: formatCompactVnd(data.outstandingPayableVnd),
        caption: `Phát sinh ${formatCompactVnd(data.totalPayableVnd)} · Đã trả ${formatCompactVnd(data.settledPaidVnd)}`,
        tone: data.outstandingPayableVnd > 0 ? 'warning' : 'success',
        onClick: () => setActiveTab('SETTLEMENT'),
      },
    ]
  }, [data, navigate])

  return (
    <div className={styles.dashboardRoot}>
      <div className={styles.pageTop}>
        <div className={styles.pageTitleBlock}>
          <h1 className={styles.pageTitle}>{data ? data.supplierName : 'Dịch vụ và công nợ của tôi'}</h1>
          <p className={styles.pageSubtitle}>
            {data
              ? `${formatSupplierKindLabel(data.supplierKind)} · ${formatSupplierDateBasisLabel(data.meta.dateBasis ?? dateBasis)}`
              : 'Theo dõi lịch phục vụ, danh mục và đối soát thanh toán'}
          </p>
        </div>

        <div className={styles.headerControls}>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/supplier/contracts')}>
            Hợp đồng & đơn giá
          </Button>
          <Button
            type="button"
            tone="primary"
            autoWidth
            onClick={() => navigate(data?.supplierKind === 'CREW' ? '/supplier/teams' : '/supplier/offerings')}
          >
            <span>{data?.supplierKind === 'CREW' ? 'Đội nhân sự vận hành' : 'Dịch vụ và hoạt động'}</span>
            <Icon name="chevronRight" size={16} />
          </Button>
        </div>
      </div>

      <section className={styles.filterBar} aria-label="Lọc kỳ thống kê đối tác">
        <div className={styles.filterToolbarHeader}>
          <div className={styles.presetRow} role="group" aria-label="Chọn nhanh khoảng thời gian đối tác">
            <span className={styles.presetLabel}>Kỳ thống kê:</span>
            {([
              { id: 'all', label: 'Toàn bộ', f: '', t: '' },
              { id: '30d', label: '30 ngày', f: reportStartYmd(todayYmd, 30), t: todayYmd },
              { id: 'month', label: 'Tháng này', f: `${todayYmd.slice(0, 7)}-01`, t: todayYmd },
              { id: '90d', label: '90 ngày', f: reportStartYmd(todayYmd, 90), t: todayYmd },
            ] as const).map(p => {
              const active = from === p.f && to === p.t
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`${styles.presetBtn} ${active ? styles.presetBtnActive : ''}`.trim()}
                  aria-pressed={active}
                  onClick={() => { setFrom(p.f); setTo(p.t) }}
                >
                  {p.label}
                </button>
              )
            })}
          </div>
          <span className={styles.chartUnit}>
            {from || to
              ? `Kỳ VN: ${from ? formatYmdDisplay(from) : 'Từ đầu'} – ${to ? formatYmdDisplay(to) : 'Hiện tại'}`
              : 'Toàn bộ thời gian'}
          </span>
        </div>

        <DashboardFilterFields label="Chọn khoảng ngày và mốc thống kê" grid={styles.filterGrid3}>
          <div className={styles.filterField}>
            <label htmlFor="sup-from" className={styles.filterLabel}>Từ ngày (VN)</label>
            <input id="sup-from" type="date" className={styles.filterControl} value={from} onChange={e => setFrom(e.target.value)} />
          </div>
          <div className={styles.filterField}>
            <label htmlFor="sup-to" className={styles.filterLabel}>Đến ngày (VN)</label>
            <input id="sup-to" type="date" className={styles.filterControl} value={to} onChange={e => setTo(e.target.value)} />
          </div>
          <div className={styles.filterField}>
            <label htmlFor="sup-basis" className={styles.filterLabel}>Mốc ngày thống kê</label>
            <select
              id="sup-basis"
              className={styles.filterControl}
              value={dateBasis}
              onChange={e => setDateBasis(e.target.value as SupplierDateBasis)}
            >
              <option value="PLANNED_DEPARTURE">Ngày khởi hành chuyến</option>
              <option value="USAGE_OCCURRED">Ngày phát sinh sử dụng</option>
            </select>
          </div>
        </DashboardFilterFields>

        {(from || to || dateBasis !== 'PLANNED_DEPARTURE') && (
          <div className={styles.filterActiveRow}>
            <div className={styles.filterChipList}>
              {(from || to) && (
                <button type="button" className={styles.filterChip} onClick={() => { setFrom(''); setTo('') }}>
                  <span>Khoảng ngày: {from ? formatYmdDisplay(from) : 'Từ đầu'} – {to ? formatYmdDisplay(to) : 'Hiện tại'}</span>
                  <span aria-hidden="true">×</span>
                </button>
              )}
              {dateBasis !== 'PLANNED_DEPARTURE' && (
                <button type="button" className={styles.filterChip} onClick={() => setDateBasis('PLANNED_DEPARTURE')}>
                  <span>{formatSupplierDateBasisLabel(dateBasis)}</span>
                  <span aria-hidden="true">×</span>
                </button>
              )}
            </div>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => { setFrom(''); setTo(''); setDateBasis('PLANNED_DEPARTURE') }}>
              Đặt lại bộ lọc
            </Button>
          </div>
        )}
      </section>

      {rangeError && <Notice tone="error" title="Khoảng ngày chưa hợp lệ">{rangeError}</Notice>}

      <DashboardFreshnessBar
        meta={data?.meta ?? null}
        staleNotice={staleNotice}
        loading={loading}
        onReload={() => setReloadTick(t => t + 1)}
      />

      {error && !data && (
        <Notice tone="error" title="Chưa thể tải tổng quan đối tác">
          <p style={{ margin: '0 0 10px' }}>{error}</p>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
            Thử lại
          </Button>
        </Notice>
      )}

      {loading && !data ? (
        <Loading label="Đang tải dữ liệu phục vụ và công nợ của đơn vị…" />
      ) : data && (
        <>
          <KpiTileStrip entries={kpiEntries} layout="row4" ariaLabel="Chỉ số phục vụ và công nợ đối tác" />

          <DashboardTabs<SupplierTab>
            ariaLabel="Nhóm nội dung đối tác cung ứng"
            activeId={activeTab}
            onChange={setActiveTab}
            items={[
              { id: 'SCHEDULE', label: 'Lịch phục vụ', count: prioritized.servingSchedule.length },
              { id: 'CATALOG', label: 'Danh mục & hợp đồng' },
              { id: 'SETTLEMENT', label: 'Đối soát công nợ', count: prioritized.settlementItems.length },
            ]}
          />

          {activeTab === 'SCHEDULE' && (
            <>
              {prioritized.servingSchedule.length > 0 && (
                <section className={styles.card} aria-label="Biểu đồ mức sử dụng dịch vụ theo chuyến">
                  <div className={styles.cardBody}>
                    <GroupedHorizontalBarChart
                      title="Mức sử dụng dịch vụ và điểm danh theo chuyến"
                      subtitle="So sánh trên từng chuyến: bao nhiêu khách có quyền và bao nhiêu khách thực tế đã dùng / điểm danh"
                      unit="Đơn vị: hành khách"
                      ariaLabel="Biểu đồ cột nhóm mức sử dụng dịch vụ theo chuyến của đối tác"
                      formatScaleTick={v => `${v} khách`}
                      summaryInsight={`Tổng toàn kỳ: ${data.distinctServedPassengers}/${data.distinctEligiblePassengers} khách đã dùng dịch vụ (${formatPercent(data.utilizationPercent)}) · ${data.distinctAttendedPassengers} khách điểm danh hoạt động.`}
                      series={[
                        { id: 'eligible', label: 'Khách có quyền', tone: 'navy' },
                        { id: 'served', label: 'Khách đã dùng', tone: 'teal' },
                        { id: 'attended', label: 'Khách điểm danh', tone: 'gold' },
                      ]}
                      groups={prioritized.servingSchedule.map(row => ({
                        id: row.cruiseId,
                        label: row.cruiseCode,
                        sublabel: formatCruiseStatusLabel(row.cruiseStatus),
                        ratioLabel: row.eligiblePassengers > 0
                          ? (row.servedPassengers > 0
                              ? `Đã dùng ${formatPercent((row.servedPassengers / row.eligiblePassengers) * 100)}`
                              : 'Chưa phát sinh dùng')
                          : undefined,
                        values: [
                          { seriesId: 'eligible', value: row.eligiblePassengers, formattedValue: `${row.eligiblePassengers} khách` },
                          { seriesId: 'served', value: row.servedPassengers, formattedValue: `${row.servedPassengers} khách` },
                          { seriesId: 'attended', value: row.attendedPassengers, formattedValue: `${row.attendedPassengers} khách` },
                        ],
                        detail: `Sản lượng món / sản phẩm: ${row.productQuantity}`,
                      }))}
                    />
                  </div>
                </section>
              )}

              <section className={styles.card} aria-label="Phục vụ theo chuyến">
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h2 className={styles.cardTitle}>Phân bổ phục vụ theo chuyến</h2>
                  <p className={styles.cardSubtitle}>
                    Hiển thị các chuyến có phát sinh quyền lợi hoặc phục vụ của đơn vị (ưu tiên chuyến đang chạy và sắp tới)
                  </p>
                </div>
              </div>

              {prioritized.servingSchedule.length === 0 ? (
                <div className={styles.cardBody}>
                  <Empty title="Chưa có chuyến nào ghi nhận nhu cầu phục vụ">
                    Kiểm tra dịch vụ, thực đơn và hợp đồng đang hiệu lực để sẵn sàng tham gia các chuyến mới.
                  </Empty>
                </div>
              ) : (
                <DataTable
                  label="Bảng phục vụ theo chuyến của đối tác"
                  numericColumns={[2, 4, 5]}
                  headers={['Chuyến', 'Trạng thái chuyến', 'Khách có quyền', 'Khách đã dùng', 'Khách điểm danh', 'Số lượng món / sản phẩm']}
                >
                  {prioritized.servingSchedule.map(row => (
                    <tr key={row.cruiseId}>
                      <td><strong>{row.cruiseCode}</strong></td>
                      <td>
                        <Badge label={formatCruiseStatusLabel(row.cruiseStatus)} tone={cruiseStatusTone(row.cruiseStatus)} />
                      </td>
                      <td className={styles.numericCell}>{row.eligiblePassengers} khách</td>
                      <td>
                        <div style={{ minWidth: 120 }}>
                          <ProgressRow
                            label="Đã dùng"
                            valueText={`${row.servedPassengers} / ${row.eligiblePassengers}`}
                            current={row.servedPassengers}
                            total={Math.max(row.eligiblePassengers, 1)}
                          />
                        </div>
                      </td>
                      <td className={styles.numericCell}>{row.attendedPassengers} khách</td>
                      <td className={styles.numericCell}>{row.productQuantity}</td>
                    </tr>
                  ))}
                </DataTable>
              )}
            </section>
            </>
          )}

          {activeTab === 'CATALOG' && (
            <div className={styles.pairGrid}>
              <section className={styles.card} aria-label="Tài nguyên cung ứng hiện hành">
                <div className={styles.cardHeader}>
                  <div className={styles.cardTitleGroup}>
                    <h2 className={styles.cardTitle}>Danh mục & hợp đồng của đơn vị</h2>
                    <p className={styles.cardSubtitle}>Chuyển nhanh sang từng mục quản lý</p>
                  </div>
                </div>
                <div className={styles.cardBody}>
                  <FactList
                    items={[
                      { term: 'Dịch vụ / hoạt động đang mở', value: `${data.activeOfferings} mục` },
                      { term: 'Sản phẩm / món đang mở', value: `${data.activeProducts} mục` },
                      { term: 'Thực đơn đang áp dụng', value: `${data.activeMenus} thực đơn` },
                      { term: 'Hợp đồng đang hiệu lực', value: `${data.activeContracts} hợp đồng` },
                      { term: 'Hợp đồng sắp hết hạn', value: `${data.expiringContracts} hợp đồng` },
                    ]}
                  />
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/supplier/offerings')}>Dịch vụ</Button>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/supplier/products')}>Sản phẩm</Button>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/supplier/menus')}>Thực đơn</Button>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/supplier/contracts')}>Hợp đồng</Button>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/supplier/teams')}>Đội nhân sự</Button>
                  </div>
                </div>
              </section>

              <section className={styles.card} aria-label="Sản lượng sản phẩm đã phục vụ">
                <div className={styles.cardHeader}>
                  <div className={styles.cardTitleGroup}>
                    <h2 className={styles.cardTitle}>Sản lượng theo sản phẩm / món</h2>
                    <p className={styles.cardSubtitle}>Tổng số lượng đã ghi nhận hợp lệ: {data.totalProductQuantity}</p>
                  </div>
                </div>
                {data.productBreakdown.length === 0 ? (
                  <div className={styles.cardBody}>
                    <Empty title="Chưa có số liệu sử dụng sản phẩm">
                      Sản lượng theo từng sản phẩm sẽ cập nhật khi phát sinh lượt phục vụ trên chuyến.
                    </Empty>
                  </div>
                ) : (
                  <DataTable
                    label="Bảng sản lượng sản phẩm"
                    numericColumns={[2]}
                    headers={['Mã', 'Tên sản phẩm / món', 'Tổng số lượng']}
                  >
                    {data.productBreakdown.map(p => (
                      <tr key={p.productId}>
                        <td>{p.productCode}</td>
                        <td>{p.productName}</td>
                        <td className={styles.numericCell}><strong>{p.totalQuantity}{p.unit ? ` ${p.unit}` : ''}</strong></td>
                      </tr>
                    ))}
                  </DataTable>
                )}
              </section>
            </div>
          )}

          {activeTab === 'SETTLEMENT' && (
            <>
              <CommandLeadCard
                eyebrow="Đối soát công nợ của đơn vị"
                title={`Còn phải nhận: ${formatVnd(data.outstandingPayableVnd)}`}
                description={`Tổng phát sinh được hưởng: ${formatVnd(data.totalPayableVnd)} (dịch vụ thương mại ${formatVnd(data.commercialPayableVnd)}, thuê đội ${formatVnd(data.crewRentalPayableVnd)}) · Đã thanh toán: ${formatVnd(data.settledPaidVnd)}.`}
                tone={data.outstandingPayableVnd > 0 ? 'warning' : 'info'}
                primaryLabel="Xem hợp đồng và đơn giá"
                onPrimary={() => navigate('/supplier/contracts')}
              />

              <div className={styles.pairGrid}>
                <section className={styles.card} aria-label="Biểu đồ tỷ trọng công nợ đã trả và còn phải nhận">
                  <div className={styles.cardBody}>
                    <DonutChart
                      title="Tình trạng thanh toán công nợ"
                      subtitle="So sánh phần đã nhận tiền và phần còn phải thu trên tổng phát sinh được hưởng"
                      unit="Đơn vị: VNĐ"
                      centerValue={formatCompactVnd(data.totalPayableVnd)}
                      centerLabel="tổng được hưởng"
                      ariaLabel="Biểu đồ tròn tình trạng thanh toán công nợ đối tác"
                      summaryInsight={
                        data.totalPayableVnd > 0
                          ? `Đã thanh toán ${formatPercent((data.settledPaidVnd / data.totalPayableVnd) * 100)} (${formatCompactVnd(data.settledPaidVnd)}) · Còn phải nhận ${formatPercent((data.outstandingPayableVnd / data.totalPayableVnd) * 100)} (${formatCompactVnd(data.outstandingPayableVnd)}).`
                          : 'Chưa có phát sinh công nợ trong kỳ thống kê.'
                      }
                      slices={[
                        {
                          id: 'settled-paid',
                          label: 'Đã thanh toán',
                          value: data.settledPaidVnd,
                          formattedValue: formatVnd(data.settledPaidVnd),
                          tone: 'success',
                        },
                        {
                          id: 'outstanding',
                          label: 'Còn phải nhận',
                          value: data.outstandingPayableVnd,
                          formattedValue: formatVnd(data.outstandingPayableVnd),
                          tone: 'warn',
                        },
                      ]}
                      footerNote={`Cơ cấu nguồn phát sinh: Dịch vụ thương mại ${formatVnd(data.commercialPayableVnd)} · Thuê đội nhân sự ${formatVnd(data.crewRentalPayableVnd)}.`}
                    />
                  </div>
                </section>

                <section className={styles.card} aria-label="Biểu đồ giá trị dịch vụ và phần được hưởng theo chuyến">
                  <div className={styles.cardBody}>
                    <GroupedHorizontalBarChart
                      title="Giá trị dịch vụ và phần đơn vị được hưởng theo chuyến"
                      subtitle="Thanh trên là tổng giá trị dịch vụ; thanh dưới là số tiền thực nhận sau khi trừ hoa hồng công ty"
                      unit="Đơn vị: VNĐ"
                      ariaLabel="Biểu đồ so sánh giá trị dịch vụ và phần được hưởng theo chuyến"
                      formatScaleTick={v => formatCompactVnd(v)}
                      summaryInsight={
                        prioritized.settlementItems.length === 0 && data.crewRentalPayableVnd > 0
                          ? `Phát sinh chủ yếu từ hợp đồng thuê đội nhân sự (${formatCompactVnd(data.crewRentalPayableVnd)}) — bảng theo chuyến chỉ liệt kê dịch vụ thương mại.`
                          : `Tổng ${prioritized.settlementItems.length} chuyến có phát sinh dịch vụ thương mại · Tổng đơn vị được hưởng: ${formatCompactVnd(data.totalPayableVnd)}.`
                      }
                      series={[
                        { id: 'gross', label: 'Giá trị dịch vụ', tone: 'navy' },
                        { id: 'payable', label: 'Đơn vị được hưởng', tone: 'teal' },
                      ]}
                      groups={prioritized.settlementItems.map(row => ({
                        id: row.cruiseId,
                        label: row.cruiseCode,
                        sublabel: formatCruiseStatusLabel(row.cruiseStatus),
                        ratioLabel: row.grossVnd > 0
                          ? `Hưởng ${formatPercent((row.payableVnd / row.grossVnd) * 100)}`
                          : undefined,
                        values: [
                          { seriesId: 'gross', value: row.grossVnd, formattedValue: formatCompactVnd(row.grossVnd) },
                          { seriesId: 'payable', value: row.payableVnd, formattedValue: formatCompactVnd(row.payableVnd) },
                        ],
                        detail: `Hoa hồng công ty: ${formatVnd(row.commissionVnd)}`,
                      }))}
                    />
                  </div>
                </section>
              </div>

              <section className={styles.card} aria-label="Đối soát phát sinh theo chuyến">
                <div className={styles.cardHeader}>
                  <div className={styles.cardTitleGroup}>
                    <h2 className={styles.cardTitle}>Phát sinh theo từng chuyến</h2>
                    <p className={styles.cardSubtitle}>Tách rõ giá trị dịch vụ, hoa hồng và phần đơn vị được hưởng</p>
                  </div>
                </div>
                {prioritized.settlementItems.length === 0 ? (
                  <div className={styles.cardBody}>
                    <Empty
                      title={
                        data.crewRentalPayableVnd > 0
                          ? 'Chưa có phát sinh dịch vụ thương mại theo chuyến'
                          : 'Chưa có phát sinh công nợ theo chuyến'
                      }
                    >
                      {data.crewRentalPayableVnd > 0
                        ? `Đơn vị đang có ${formatVnd(data.crewRentalPayableVnd)} công nợ thuê đội nhân sự (xem tổng hợp ở thẻ phía trên và mục Hợp đồng & đội nhân sự).`
                        : 'Số liệu sẽ hiển thị khi có đơn đặt chỗ xác nhận sử dụng dịch vụ của đơn vị.'}
                    </Empty>
                  </div>
                ) : (
                  <DataTable
                    label="Bảng đối soát phát sinh theo chuyến"
                    numericColumns={[2, 3, 4]}
                    headers={['Chuyến', 'Trạng thái', 'Giá trị dịch vụ', 'Hoa hồng', 'Đơn vị được hưởng']}
                  >
                    {prioritized.settlementItems.map(row => (
                      <tr key={row.cruiseId}>
                        <td><strong>{row.cruiseCode}</strong></td>
                        <td>
                          <Badge label={formatCruiseStatusLabel(row.cruiseStatus)} tone={cruiseStatusTone(row.cruiseStatus)} />
                        </td>
                        <td className={styles.numericCell}>{formatVnd(row.grossVnd)}</td>
                        <td className={styles.numericCell}>{formatVnd(row.commissionVnd)}</td>
                        <td className={styles.numericCell}><strong>{formatVnd(row.payableVnd)}</strong></td>
                      </tr>
                    ))}
                  </DataTable>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  )
}
