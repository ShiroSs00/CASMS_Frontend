import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Badge, Button, DataTable, Empty, Icon, Loading, Notice } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  CLEAN_CORE_HUMAN_ROLES,
  CLEAN_CORE_ROLE_LABELS,
  type CleanCoreHumanRole,
} from '@/shared/api/clean-core-roles'
import type { DashboardAdminUsersPagePort, DashboardPorts } from './dashboard-ports'
import {
  getAdminDashboard,
  type AdminDashboardView,
} from './dashboard-api'
import { extractAdminAttentionCounts } from './dashboard-logic'
import { formatPercent } from './dashboard-format'
import {
  DashboardFreshnessBar,
  DashboardTabs,
  KpiTileStrip,
  type KpiTileEntry,
} from './DashboardPrimitives'
import { DonutChart, HorizontalBarChart } from './DashboardCharts'
import styles from './Dashboard.module.css'

type AttentionStatusTab = 'PENDING' | 'DISABLED'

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

  const [statusTab, setStatusTab] = useState<AttentionStatusTab>('PENDING')
  const [roleFilter, setRoleFilter] = useState<'' | CleanCoreHumanRole>('')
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
    return [
      {
        id: 'active',
        icon: 'users',
        label: 'Tài khoản đang hoạt động',
        value: `${counts.activeCount} / ${data.totalAccounts}`,
        caption: 'Tổng số tài khoản trên toàn hệ thống',
        tone: 'info',
      },
      {
        id: 'pending',
        icon: 'clock',
        label: 'Chờ kích hoạt',
        value: String(counts.pendingCount),
        caption: 'Hỗ trợ kích hoạt hoặc cấp lại mã tại Quản lý tài khoản',
        tone: counts.pendingCount > 0 ? 'warning' : 'success',
        onClick: () => setStatusTab('PENDING'),
      },
      {
        id: 'disabled',
        icon: 'shieldCheck',
        label: 'Đã vô hiệu hóa',
        value: String(counts.disabledCount),
        caption: 'Tài khoản đang tạm khóa đăng nhập',
        tone: 'neutral',
        onClick: () => setStatusTab('DISABLED'),
      },
      {
        id: 'assignments',
        icon: 'ship',
        label: 'Phân công còn hiệu lực',
        value: `${data.activeCruiseAssignments} chuyến · ${data.activeShipAssignments} tàu`,
        caption: 'Đơn vị phân công tách biệt với số lượng tài khoản',
        tone: 'neutral',
      },
    ]
  }, [counts, data])

  return (
    <div className={styles.dashboardRoot}>
      <div className={styles.pageTop}>
        <div className={styles.pageTitleBlock}>
          <h1 className={styles.pageTitle}>Tài khoản và phân công</h1>
          <p className={styles.pageSubtitle}>
            Theo dõi trạng thái tài khoản, cơ cấu theo vai trò và phạm vi phân công trên toàn hệ thống
          </p>
        </div>

        <div className={styles.headerControls}>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/admin/models')}>
            Mô hình tàu
          </Button>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/admin/cabin-types')}>
            Hạng phòng
          </Button>
          <Button type="button" tone="primary" autoWidth onClick={() => navigate('/admin/users')}>
            <span>Quản lý tài khoản</span>
            <Icon name="chevronRight" size={16} />
          </Button>
        </div>
      </div>

      <DashboardFreshnessBar
        meta={data?.meta ?? null}
        staleNotice={staleNotice}
        loading={loading}
        onReload={() => {
          setReloadTick(t => t + 1)
          setUsersReloadTick(t => t + 1)
        }}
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
          <KpiTileStrip entries={kpiEntries} layout="row4" ariaLabel="Chỉ số tài khoản và phân công" />

          <div className={styles.pairGrid}>
            <section className={styles.card} aria-label="Biểu đồ trạng thái tài khoản">
              <div className={styles.cardBody}>
                <DonutChart
                  title="Phân bổ theo trạng thái tài khoản"
                  subtitle="Chọn Chờ kích hoạt hoặc Đã vô hiệu hóa để lọc bảng tài khoản bên dưới"
                  unit="Đơn vị: tài khoản"
                  centerValue={String(data.totalAccounts)}
                  centerLabel="tài khoản"
                  ariaLabel="Biểu đồ tròn phân bổ tài khoản theo trạng thái"
                  activeId={statusTab}
                  summaryInsight={
                    data.totalAccounts > 0
                      ? `${formatPercent((counts.activeCount / data.totalAccounts) * 100)} đang hoạt động (${counts.activeCount} tài khoản) · ${counts.pendingCount} chờ kích hoạt · ${counts.disabledCount} đã vô hiệu hóa.`
                      : 'Chưa có tài khoản nào trong hệ thống.'
                  }
                  slices={[
                    {
                      id: 'ACTIVE',
                      label: 'Đang hoạt động',
                      value: counts.activeCount,
                      formattedValue: `${counts.activeCount} tài khoản`,
                      tone: 'teal',
                    },
                    {
                      id: 'PENDING',
                      label: 'Chờ kích hoạt',
                      value: counts.pendingCount,
                      formattedValue: `${counts.pendingCount} tài khoản`,
                      tone: 'warn',
                      detail: 'Bấm để xem danh sách chờ kích hoạt',
                    },
                    {
                      id: 'DISABLED',
                      label: 'Đã vô hiệu hóa',
                      value: counts.disabledCount,
                      formattedValue: `${counts.disabledCount} tài khoản`,
                      tone: 'muted',
                      detail: 'Bấm để xem danh sách đã vô hiệu hóa',
                    },
                  ]}
                  onSelectSlice={slice => {
                    if (slice.id === 'PENDING' || slice.id === 'DISABLED') {
                      setStatusTab(slice.id)
                    }
                  }}
                />
                <Notice tone="info" title="Lưu ý về phạm vi phân công">
                  Hiện có <strong>{data.activeCruiseAssignments}</strong> phân công trên chuyến và <strong>{data.activeShipAssignments}</strong> phân công quản lý tàu. Một tài khoản có thể giữ nhiều phân công; không suy ra quyền hoặc phân công cá nhân từ hai con số tổng này.
                </Notice>
              </div>
            </section>

            <section className={styles.card} aria-label="Biểu đồ phân bổ tài khoản theo vai trò">
              <div className={styles.cardBody}>
                {(() => {
                  const passengerCnt = data.accountsByRole.PASSENGER ?? 0
                  const staffAndPartnerCnt = Math.max(0, data.totalAccounts - passengerCnt)
                  return (
                    <HorizontalBarChart
                      title="Phân bổ tài khoản theo vai trò"
                      subtitle="Chọn một vai trò để lọc nhanh bảng tài khoản cần chú ý bên dưới (bấm lại để bỏ lọc)"
                      unit="Đơn vị: tài khoản"
                      ariaLabel="Biểu đồ thanh ngang phân bổ tài khoản theo vai trò"
                      activeId={roleFilter || null}
                      summaryInsight={
                        data.totalAccounts > 0
                          ? `Gồm ${passengerCnt} tài khoản hành khách (${formatPercent((passengerCnt / data.totalAccounts) * 100)}) và ${staffAndPartnerCnt} tài khoản nội bộ & đối tác (${formatPercent((staffAndPartnerCnt / data.totalAccounts) * 100)}).`
                          : undefined
                      }
                      items={[...CLEAN_CORE_HUMAN_ROLES]
                        .map(role => ({
                          role,
                          count: data.accountsByRole[role] ?? 0,
                        }))
                        .sort((a, b) => b.count - a.count)
                        .map(({ role, count }) => {
                          const pct = data.totalAccounts > 0 ? (count / data.totalAccounts) * 100 : null
                          return {
                            id: role,
                            label: CLEAN_CORE_ROLE_LABELS[role],
                            badgeText: role === 'PASSENGER' ? 'Khách hàng' : role === 'SUPPLIER' ? 'Đối tác' : 'Nội bộ',
                            value: count,
                            maxValue: Math.max(data.totalAccounts, 1),
                            formattedValue: pct !== null ? `${count} (${formatPercent(pct)})` : String(count),
                            tone: role === 'PASSENGER' ? 'navy' : role === 'ADMIN' ? 'gold' : 'teal',
                            detail: roleFilter === role ? 'Đang lọc theo vai trò này' : 'Bấm để lọc bảng bên dưới',
                          }
                        })}
                      onSelectItem={item => {
                        const nextRole = item.id as CleanCoreHumanRole
                        setRoleFilter(prev => (prev === nextRole ? '' : nextRole))
                      }}
                    />
                  )
                })()}
              </div>
            </section>
          </div>

          <section className={styles.card} aria-label="Nhóm tài khoản cần chú ý">
            <div className={styles.cardHeader}>
              <div className={styles.cardTitleGroup}>
                <h2 className={styles.cardTitle}>Tài khoản cần chú ý (chỉ đọc)</h2>
                <p className={styles.cardSubtitle}>Mọi thao tác cấp lại mã, đổi vai trò hoặc khóa tài khoản thực hiện tại Quản lý tài khoản</p>
              </div>
              <DashboardTabs<AttentionStatusTab>
                ariaLabel="Nhóm trạng thái tài khoản cần chú ý"
                activeId={statusTab}
                onChange={setStatusTab}
                items={[
                  { id: 'PENDING', label: 'Chờ kích hoạt', count: counts.pendingCount },
                  { id: 'DISABLED', label: 'Đã vô hiệu hóa', count: counts.disabledCount },
                ]}
              />
            </div>

            <div className={styles.filterInlineBar}>
              <div className={styles.filterField} style={{ maxWidth: 320 }}>
                <label htmlFor="admin-ov-role" className={styles.filterLabel}>Lọc theo vai trò</label>
                <select
                  id="admin-ov-role"
                  className={styles.filterControlCompact}
                  value={roleFilter}
                  onChange={e => setRoleFilter(e.target.value as '' | CleanCoreHumanRole)}
                >
                  <option value="">Tất cả vai trò</option>
                  {CLEAN_CORE_HUMAN_ROLES.map(role => (
                    <option key={role} value={role}>{CLEAN_CORE_ROLE_LABELS[role]}</option>
                  ))}
                </select>
              </div>
              {roleFilter && (
                <button
                  type="button"
                  className={styles.filterChip}
                  aria-label={`Bỏ lọc vai trò ${CLEAN_CORE_ROLE_LABELS[roleFilter]}`}
                  onClick={() => setRoleFilter('')}
                >
                  <span>Vai trò: {CLEAN_CORE_ROLE_LABELS[roleFilter]}</span>
                  <span aria-hidden="true">×</span>
                </button>
              )}
            </div>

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
                  Thử chọn vai trò khác hoặc chuyển sang màn Quản lý tài khoản để xem toàn bộ.
                </Empty>
              </div>
            ) : usersPage && (
              <>
                <DataTable
                  label="Danh sách tài khoản cần chú ý (chỉ đọc)"
                  numericColumns={[2, 3]}
                  compact
                  stickyLastColumn
                  headers={['Tên đăng nhập', 'Vai trò', 'Phân công chuyến', 'Phân công tàu', 'Trạng thái', '']}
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
        </>
      )}
    </div>
  )
}
