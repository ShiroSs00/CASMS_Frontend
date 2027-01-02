import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Badge, Button, DataTable, Empty, Icon, Loading, Notice } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  CLEAN_CORE_HUMAN_ROLES,
  CLEAN_CORE_ROLE_LABELS,
  type CleanCoreHumanRole,
} from '@/shared/api/clean-core-roles'
import type {
  DashboardAdminCatalogHealthPort,
  DashboardAdminUsersPagePort,
  DashboardPorts,
} from './dashboard-ports'
import {
  getAdminDashboard,
  type AdminDashboardView,
} from './dashboard-api'
import { extractAdminAttentionCounts } from './dashboard-logic'
import { formatPercent } from './dashboard-format'
import {
  DashboardHeader,
  DashboardTabs,
  KpiTileStrip,
  PriorityAlertStrip,
  ViewToggle,
  type KpiTileEntry,
} from './DashboardPrimitives'
import { HorizontalBarChart } from './DashboardCharts'
import styles from './Dashboard.module.css'

type AttentionStatusTab = 'PENDING' | 'DISABLED'
type RoleChartScope = 'STAFF_PARTNER' | 'ALL'

type AdminDashSnap = {
  reqKey: string
  data: AdminDashboardView | null
  error: string | null
  staleNotice: string | null
}

type AdminUsersSnap = {
  reqKey: string
  data: DashboardAdminUsersPagePort | null
  error: string | null
}

export function AdminOverviewView({ actorId, ports }: { actorId: string; ports: DashboardPorts }) {
  const navigate = useNavigate()
  const [reloadTick, setReloadTick] = useState(0)
  const [dashSnap, setDashSnap] = useState<AdminDashSnap | null>(null)
  const [catalogSnap, setCatalogSnap] = useState<{
    key: string
    data: DashboardAdminCatalogHealthPort | null
    error: string | null
  }>({ key: '', data: null, error: null })
  const catalogReqKey = `${actorId}|${reloadTick}`
  const catalogHealth = catalogSnap.key === catalogReqKey ? catalogSnap.data : null
  const catalogHealthError = catalogSnap.key === catalogReqKey ? catalogSnap.error : null

  const [statusTab, setStatusTab] = useState<AttentionStatusTab>('PENDING')
  const [roleFilter, setRoleFilter] = useState<'' | CleanCoreHumanRole>('')
  const [roleChartScope, setRoleChartScope] = useState<RoleChartScope>('STAFF_PARTNER')
  const [usersReloadTick, setUsersReloadTick] = useState(0)
  const [usersSnap, setUsersSnap] = useState<AdminUsersSnap | null>(null)

  const dashSeqRef = useRef(0)
  const usersSeqRef = useRef(0)

  const reqKey = `${actorId}|${reloadTick}`
  const loading = dashSnap?.reqKey !== reqKey
  const data = dashSnap?.data ?? null
  const error = dashSnap?.reqKey === reqKey ? dashSnap.error : null
  const staleNotice = dashSnap?.reqKey === reqKey ? dashSnap.staleNotice : null

  useEffect(() => {
    const controller = new AbortController()
    const seq = ++dashSeqRef.current

    getAdminDashboard({ signal: controller.signal })
      .then(res => {
        if (controller.signal.aborted || seq !== dashSeqRef.current) return
        setDashSnap({ reqKey, data: res, error: null, staleNotice: null })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== dashSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        const msg = err instanceof CleanCoreApiError ? err.message : 'Không thể tải tổng quan tài khoản hệ thống.'
        setDashSnap({ reqKey, data: null, error: msg, staleNotice: null })
        setUsersSnap(null)
      })

    return () => controller.abort()
  }, [reqKey])

  useEffect(() => {
    const loadCatalogHealth = ports.loadAdminCatalogHealth
    if (!loadCatalogHealth) return
    const controller = new AbortController()
    loadCatalogHealth(controller.signal)
      .then(summary => {
        if (!controller.signal.aborted) {
          setCatalogSnap({ key: catalogReqKey, data: summary, error: null })
        }
      })
      .catch(err => {
        if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort') || (err instanceof DOMException && err.name === 'AbortError')) return
        const msg = err instanceof Error && err.message ? err.message : 'Không thể tải dữ liệu nền tàu & hạng phòng.'
        setCatalogSnap({ key: catalogReqKey, data: null, error: msg })
      })
    return () => controller.abort()
  }, [actorId, ports, reloadTick, catalogReqKey])

  const usersReqKey = `${actorId}|${statusTab}|${roleFilter}|${usersReloadTick}`
  const usersLoading = usersSnap?.reqKey !== usersReqKey
  const usersPage = data && usersSnap?.reqKey === usersReqKey ? usersSnap.data : null
  const usersError = usersSnap?.reqKey === usersReqKey ? usersSnap.error : null

  useEffect(() => {
    const controller = new AbortController()
    const seq = ++usersSeqRef.current

    ports.loadAdminUsers({
      status: statusTab,
      role: roleFilter || undefined,
      page: 0,
      size: 8,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted || seq !== usersSeqRef.current) return
        setUsersSnap({ reqKey: usersReqKey, data: res, error: null })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== usersSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setUsersSnap({
          reqKey: usersReqKey,
          data: null,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách tài khoản theo bộ lọc.',
        })
      })

    return () => controller.abort()
  }, [ports, roleFilter, statusTab, usersReqKey])

  const counts = useMemo(
    () => (data ? extractAdminAttentionCounts(data) : null),
    [data],
  )

  const kpiEntries: readonly KpiTileEntry[] = useMemo(() => {
    if (!data || !counts) return []
    const activePct = data.totalAccounts > 0 ? formatPercent((counts.activeCount / data.totalAccounts) * 100) : null
    const hasCatalog = catalogHealth && (catalogHealth.totalModels !== null || catalogHealth.totalCabinTypes !== null)
    const missingAssets = catalogHealth?.missingAssetModels ?? null
    const unknownModels = catalogHealth?.unknownMetadataModels ?? 0
    const catalogPartialOrErr = Boolean(catalogHealthError) || Boolean(catalogHealth?.isPartial)
    return [
      {
        id: 'active',
        icon: 'users',
        label: 'Tài khoản hoạt động',
        value: `${counts.activeCount} / ${data.totalAccounts}`,
        caption: activePct ? `${activePct} tổng tài khoản hệ thống` : 'Tổng tài khoản trên hệ thống',
        tone: 'info',
      },
      {
        id: 'pending',
        icon: 'clock',
        label: 'Chờ kích hoạt',
        value: String(counts.pendingCount),
        caption: counts.disabledCount > 0
          ? `${counts.disabledCount} tài khoản đã vô hiệu hóa`
          : counts.pendingCount > 0
            ? 'Bấm để kiểm tra tài khoản chờ'
            : 'Không có tài khoản chờ',
        tone: counts.pendingCount > 0 ? 'warning' : 'success',
        onClick: () => setStatusTab('PENDING'),
      },
      {
        id: 'assignments',
        icon: 'ship',
        label: 'Phân công hiệu lực',
        value: `${data.activeCruiseAssignments} chuyến · ${data.activeShipAssignments} tàu`,
        caption: 'Đơn vị phân công tách biệt số tài khoản',
        hint: 'Một tài khoản có thể giữ nhiều phân công chuyến hoặc tàu; không suy ra số tài khoản hoặc quyền cá nhân từ tổng này.',
        tone: 'neutral',
      },
      hasCatalog
        ? {
            id: 'catalog-health',
            icon: 'layers',
            label: 'Dữ liệu nền tàu',
            value: `${catalogHealth.totalModels ?? '—'} mẫu · ${catalogHealth.activeCabinTypes ?? '—'} hạng`,
            caption: missingAssets !== null && missingAssets > 0
              ? `${missingAssets} mẫu tàu chưa có tệp mô hình 3D`
              : catalogPartialOrErr
                ? unknownModels > 0
                  ? `${unknownModels} mẫu chưa rõ metadata phiên bản/tệp 3D`
                  : 'Dữ liệu thư viện tàu chưa tải đủ'
                : `${catalogHealth.approvedModels ?? '—'} mẫu chuẩn · ${catalogHealth.totalCabinTypes ?? '—'} hạng phòng`,
            tone: (missingAssets !== null && missingAssets > 0) || catalogPartialOrErr ? 'warning' : 'success',
            onClick: () => navigate('/admin/models'),
          }
        : catalogHealthError
          ? {
              id: 'catalog-health',
              icon: 'layers',
              label: 'Dữ liệu nền tàu',
              value: 'Chưa rõ',
              caption: 'Không tải được dữ liệu nền tàu & hạng phòng',
              tone: 'warning',
              onClick: () => navigate('/admin/models'),
            }
          : {
              id: 'disabled',
              icon: 'shieldCheck',
              label: 'Đã vô hiệu hóa',
              value: String(counts.disabledCount),
              caption: 'Bấm để lọc tài khoản đang khóa',
              tone: 'neutral',
              onClick: () => setStatusTab('DISABLED'),
            },
    ]
  }, [catalogHealth, catalogHealthError, counts, data, navigate])

  const missingAssetsCount = catalogHealth?.missingAssetModels ?? 0

  return (
    <div className={styles.dashboardRoot}>
      <DashboardHeader
        title="Tài khoản và dữ liệu nền"
        subtitle="Giám sát tài khoản chờ kích hoạt, cơ cấu vai trò, phân công hiệu lực và thư viện tàu 3D"
        meta={data?.meta ?? null}
        staleNotice={staleNotice}
        loading={loading}
        onReload={() => {
          setReloadTick(t => t + 1)
          setUsersReloadTick(t => t + 1)
        }}
        primaryAction={
          <Button type="button" tone="primary" autoWidth onClick={() => navigate('/admin/users')}>
            <span>Quản lý tài khoản</span>
            <Icon name="chevronRight" size={16} />
          </Button>
        }
      />

      {error && !data && (
        <Notice tone="error" title="Chưa thể tải tổng quan quản trị">
          <p style={{ margin: '0 0 10px' }}>{error}</p>
          <Button
            type="button"
            tone="secondary"
            size="compact"
            autoWidth
            onClick={() => {
              setReloadTick(t => t + 1)
              setUsersReloadTick(t => t + 1)
            }}
          >
            Thử lại
          </Button>
        </Notice>
      )}

      {loading && !data ? (
        <Loading label="Đang tải thống kê tài khoản và phân công…" />
      ) : data && counts && (
        <>
          {counts.pendingCount > 0 ? (
            <PriorityAlertStrip
              tone="warning"
              title={`Có ${counts.pendingCount} tài khoản đang chờ kích hoạt`}
              description="Kiểm tra danh sách tài khoản chờ kích hoạt bên dưới hoặc cấp lại mã kích hoạt trong Quản lý tài khoản."
              primaryLabel="Xử lý tài khoản chờ"
              onPrimary={() => navigate('/admin/users?status=PENDING')}
            />
          ) : missingAssetsCount > 0 ? (
            <PriorityAlertStrip
              tone="warning"
              title={`Có ${missingAssetsCount} mô hình tàu chưa có tệp mô hình 3D`}
              description="Hoàn thiện tệp mô hình tàu giúp đội vận hành và hành khách sử dụng bản đồ boong tàu chính xác."
              primaryLabel="Mở mô hình tàu"
              onPrimary={() => navigate('/admin/models')}
            />
          ) : null}

          <KpiTileStrip entries={kpiEntries} layout="row4" ariaLabel="Chỉ số tài khoản và dữ liệu nền hệ thống" />

          {/* Above-the-Fold 62/38 Workdesk Split: Actionable Attention Accounts (Left) + Role Mix & Catalog Health (Right) */}
          <div className={styles.adminWorkSplitGrid}>
            <section className={styles.card} aria-label="Nhóm tài khoản cần chú ý">
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h2 className={styles.cardTitle}>Tài khoản cần chú ý (chỉ đọc)</h2>
                  <p className={styles.cardSubtitle}>Cấp lại mã, đổi vai trò hoặc khóa tài khoản tại Quản lý tài khoản</p>
                </div>
                <div className={styles.compactFilterGroup}>
                  <label htmlFor="admin-ov-role" className={styles.srOnly}>Lọc theo vai trò</label>
                  <select
                    id="admin-ov-role"
                    className={styles.compactSelect}
                    value={roleFilter}
                    onChange={e => setRoleFilter(e.target.value as '' | CleanCoreHumanRole)}
                  >
                    <option value="">Tất cả vai trò</option>
                    {CLEAN_CORE_HUMAN_ROLES.map(role => (
                      <option key={role} value={role}>{CLEAN_CORE_ROLE_LABELS[role]}</option>
                    ))}
                  </select>
                  {roleFilter && (
                    <button
                      type="button"
                      className={styles.filterChip}
                      aria-label={`Bỏ lọc vai trò ${CLEAN_CORE_ROLE_LABELS[roleFilter]}`}
                      onClick={() => setRoleFilter('')}
                    >
                      <span>{CLEAN_CORE_ROLE_LABELS[roleFilter]}</span>
                      <span aria-hidden="true">×</span>
                    </button>
                  )}
                </div>
              </div>

              <DashboardTabs<AttentionStatusTab>
                flush
                ariaLabel="Nhóm trạng thái tài khoản cần chú ý"
                activeId={statusTab}
                onChange={setStatusTab}
                items={[
                  { id: 'PENDING', label: 'Chờ kích hoạt', count: counts.pendingCount },
                  { id: 'DISABLED', label: 'Đã vô hiệu hóa', count: counts.disabledCount },
                ]}
              />

              {usersLoading ? (
                <div className={styles.cardBody}>
                  <Loading label="Đang tải danh sách tài khoản theo bộ lọc…" />
                </div>
              ) : usersError ? (
                <div className={styles.cardBody}>
                  <Notice tone="error" title="Chưa thể tải danh sách tài khoản">
                    <p style={{ margin: '0 0 8px' }}>{usersError}</p>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setUsersReloadTick(t => t + 1)}>
                      Thử lại
                    </Button>
                  </Notice>
                </div>
              ) : usersPage && usersPage.items.length === 0 ? (
                <div className={styles.cardBody}>
                  <Empty title="Không có tài khoản nào trong nhóm đang lọc">
                    Thử chọn vai trò khác hoặc mở Quản lý tài khoản để xem toàn bộ.
                  </Empty>
                </div>
              ) : usersPage && (
                <>
                  <DataTable
                    label="Danh sách tài khoản cần chú ý (chỉ đọc)"
                    numericColumns={[2, 3]}
                    compact
                    stickyLastColumn
                    headers={['Tên đăng nhập', 'Vai trò', 'Chuyến', 'Tàu', 'Trạng thái', '']}
                  >
                    {usersPage.items.map(u => (
                      <tr key={u.id}>
                        <td><strong>{u.username}</strong></td>
                        <td>{CLEAN_CORE_ROLE_LABELS[u.role]}</td>
                        <td className={styles.numericCell}>{u.activeCruiseAssignmentCount}</td>
                        <td className={styles.numericCell}>{u.activeShipAssignmentCount}</td>
                        <td>
                          {(() => {
                            const st = u.status ?? statusTab
                            return (
                              <Badge
                                label={st === 'ACTIVE' ? 'Đang hoạt động' : st === 'PENDING' ? 'Chờ kích hoạt' : 'Đã vô hiệu hóa'}
                                tone={st === 'ACTIVE' ? 'success' : st === 'PENDING' ? 'warning' : 'neutral'}
                              />
                            )
                          })()}
                        </td>
                        <td>
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            onClick={() =>
                              navigate(
                                `/admin/users?status=${encodeURIComponent(u.status ?? statusTab)}&q=${encodeURIComponent(u.username)}`,
                              )
                            }
                          >
                            Quản lý
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </DataTable>
                  <div className={styles.summaryFooter}>
                    <span>Hiển thị {usersPage.items.length} / {usersPage.total} tài khoản phù hợp</span>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() =>
                        navigate(
                          `/admin/users?status=${encodeURIComponent(statusTab)}${roleFilter ? `&role=${encodeURIComponent(roleFilter)}` : ''}`,
                        )
                      }
                    >
                      Mở danh sách đầy đủ
                    </Button>
                  </div>
                </>
              )}
            </section>

            {/* Right Supporting Rail (38%): Role Breakdown (clickable cross-filter) + Catalog Health */}
            <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
              <section className={styles.card} aria-label="Biểu đồ phân bổ tài khoản theo vai trò">
                {(() => {
                  const passengerCnt = data.accountsByRole.PASSENGER ?? 0
                  const staffAndPartnerCnt = Math.max(0, data.totalAccounts - passengerCnt)
                  const visibleRoles = roleChartScope === 'STAFF_PARTNER'
                    ? CLEAN_CORE_HUMAN_ROLES.filter(r => r !== 'PASSENGER')
                    : [...CLEAN_CORE_HUMAN_ROLES]
                  const denom = roleChartScope === 'STAFF_PARTNER' ? staffAndPartnerCnt : data.totalAccounts

                  return (
                    <>
                      <div className={styles.cardHeader}>
                        <div className={styles.cardTitleGroup}>
                          <h2 className={styles.cardTitle}>Cơ cấu theo vai trò</h2>
                          <p className={styles.cardSubtitle}>
                            Nội bộ &amp; đối tác: <strong>{staffAndPartnerCnt}</strong> · Hành khách: <strong>{passengerCnt}</strong>
                          </p>
                        </div>
                        <ViewToggle<RoleChartScope>
                          ariaLabel="Phạm vi biểu đồ vai trò"
                          activeId={roleChartScope}
                          onChange={setRoleChartScope}
                          items={[
                            { id: 'STAFF_PARTNER', label: 'Nội bộ & ĐT' },
                            { id: 'ALL', label: 'Tất cả' },
                          ]}
                        />
                      </div>
                      <div className={styles.cardBody}>
                        <HorizontalBarChart
                          hideHeader
                          hideInsight
                          title="Phân bổ tài khoản theo vai trò"
                          unit="Đơn vị: tài khoản"
                          ariaLabel="Biểu đồ thanh ngang phân bổ tài khoản theo vai trò"
                          activeId={roleFilter || null}
                          items={visibleRoles
                            .map(role => ({
                              role,
                              count: data.accountsByRole[role] ?? 0,
                            }))
                            .sort((a, b) => b.count - a.count)
                            .map(({ role, count }) => {
                              const pct = denom > 0 ? (count / denom) * 100 : null
                              return {
                                id: role,
                                label: CLEAN_CORE_ROLE_LABELS[role],
                                badgeText: role === 'PASSENGER' ? 'Khách hàng' : role === 'SUPPLIER' ? 'Đối tác' : 'Nội bộ',
                                value: count,
                                maxValue: Math.max(denom, 1),
                                formattedValue: pct !== null ? `${count} (${formatPercent(pct)})` : String(count),
                                tone: role === 'PASSENGER' ? 'navy' : role === 'ADMIN' ? 'gold' : 'teal',
                                detail: roleFilter === role ? 'Đang lọc bảng bên trái theo vai trò này' : 'Bấm để lọc bảng bên trái',
                              }
                            })}
                          onSelectItem={item => {
                            const nextRole = item.id as CleanCoreHumanRole
                            setRoleFilter(prev => (prev === nextRole ? '' : nextRole))
                          }}
                        />
                      </div>
                    </>
                  )
                })()}
              </section>

              {catalogHealth && (catalogHealth.totalModels !== null || catalogHealth.totalCabinTypes !== null) && (
                <section className={styles.card} aria-label="Sức khỏe dữ liệu nền hệ thống">
                  <div className={styles.cardHeader}>
                    <div className={styles.cardTitleGroup}>
                      <h2 className={styles.cardTitle}>Thư viện tàu &amp; hạng phòng</h2>
                      <p className={styles.cardSubtitle}>Dữ liệu nền dùng chung cho toàn đội tàu</p>
                    </div>
                  </div>
                  <div className={styles.cardBody}>
                    <div className={styles.catalogHealthGrid}>
                      <button
                        type="button"
                        className={styles.catalogHealthBox}
                        onClick={() => navigate('/admin/models')}
                      >
                        <span className={styles.catalogHealthLabel}>Mô hình tàu 3D</span>
                        <strong className={styles.catalogHealthVal}>{catalogHealth.totalModels ?? '—'} mẫu</strong>
                        <span className={styles.catalogHealthSub}>
                          {catalogHealth.missingAssetModels !== null && catalogHealth.missingAssetModels > 0
                            ? `${catalogHealth.missingAssetModels} mẫu thiếu tệp 3D`
                            : catalogHealth.modelsStatus !== 'ready'
                              ? (catalogHealth.unknownMetadataModels && catalogHealth.unknownMetadataModels > 0
                                ? `${catalogHealth.unknownMetadataModels} mẫu chưa rõ metadata 3D`
                                : 'Chưa tải đủ danh sách mẫu tàu')
                              : `${catalogHealth.approvedModels ?? '—'} mẫu chuẩn sẵn sàng`}
                        </span>
                      </button>

                      <button
                        type="button"
                        className={styles.catalogHealthBox}
                        onClick={() => navigate('/admin/cabin-types')}
                      >
                        <span className={styles.catalogHealthLabel}>Danh mục hạng phòng</span>
                        <strong className={styles.catalogHealthVal}>
                          {catalogHealth.activeCabinTypes ?? '—'} / {catalogHealth.totalCabinTypes ?? '—'}
                        </strong>
                        <span className={styles.catalogHealthSub}>Hạng phòng đang áp dụng</span>
                      </button>
                    </div>
                  </div>
                </section>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
