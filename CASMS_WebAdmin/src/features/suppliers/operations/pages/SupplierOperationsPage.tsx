import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { AdminShell } from '@/shared/ui/admin-shell'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, Loading, Notice, PageHeader, Panel } from '@/shared/ui'
import controls from '@/shared/ui/Controls.module.css'
import { routes } from '@/shared/routing'
import { supplierV3Api } from '../api/supplier-v3-api'
import {
  ASSIGNABLE_EXTERNAL_CAPABILITIES,
  CAPABILITY_LABELS,
  ENGAGEMENT_LABELS,
  evaluateSupplierReadiness,
  formatCapability,
  formatEngagement,
  formatSupplierV3Error,
  SUPPLIER_STATUS_LABELS,
  SUPPLIER_VERIFICATION_LABELS,
  supplierStatusTone,
  verificationStatusTone,
  type SupplierCapability,
  type SupplierClassificationDto,
  type SupplierEngagement,
} from '../model/supplier-v3'
import styles from '../components/SupplierOperations.module.css'

export function SupplierOperationsPage() {
  const [keyword, setKeyword] = useState('')
  const [engagementFilter, setEngagementFilter] = useState<SupplierEngagement | ''>('')
  const [capabilityFilter, setCapabilityFilter] = useState<SupplierCapability | ''>('')
  const [reloadKey, setReloadKey] = useState(0)

  const queryKey = `${engagementFilter}|${capabilityFilter}|${reloadKey}`
  const [queryState, setQueryState] = useState<{
    key: string
    items: SupplierClassificationDto[]
    error: string | null
  }>({ key: '', items: [], error: null })

  useEffect(() => {
    const controller = new AbortController()
    void supplierV3Api
      .listClassifications(
        {
          engagementType: engagementFilter || undefined,
          capability: capabilityFilter || undefined,
        },
        controller.signal,
      )
      .then((rows) => {
        if (controller.signal.aborted) return
        setQueryState({ key: queryKey, items: rows, error: null })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setQueryState({
          key: queryKey,
          items: [],
          error: formatSupplierV3Error(err, 'Không thể tải danh sách nhà cung cấp bên ngoài.'),
        })
      })
    return () => controller.abort()
  }, [engagementFilter, capabilityFilter, queryKey])

  const loading = queryState.key !== queryKey
  const items = queryState.items
  const error = loading ? null : queryState.error

  const filteredItems = useMemo(() => {
    const q = keyword.trim().toLocaleLowerCase('vi-VN')
    if (!q) return items
    return items.filter((item) => item.supplierName.toLocaleLowerCase('vi-VN').includes(q))
  }, [items, keyword])

  const metrics = useMemo(() => {
    let readyCount = 0
    let unclassifiedCount = 0
    let unverifiedOrInactiveCount = 0
    for (const item of items) {
      const readiness = evaluateSupplierReadiness(item)
      if (readiness.classified && readiness.verified && readiness.active) readyCount += 1
      if (!readiness.classified) unclassifiedCount += 1
      if (!readiness.verified || !readiness.active) unverifiedOrInactiveCount += 1
    }
    return {
      total: items.length,
      readyCount,
      unclassifiedCount,
      unverifiedOrInactiveCount,
    }
  }, [items])

  const hasActiveFilter = Boolean(keyword.trim() || engagementFilter || capabilityFilter)
  const resetFilters = () => {
    setKeyword('')
    setEngagementFilter('')
    setCapabilityFilter('')
  }

  return (
    <AdminShell>
      <div className={styles.page}>
        <PageHeader
          title="Hệ sinh thái nhà cung cấp"
          description="Phân loại năng lực, quản lý hợp đồng cung ứng, offering, station dịch vụ dài hạn và roster nhân sự bên ngoài."
          breadcrumbItems={[
            { label: 'Quản lý vận hành', to: routes.operations.root() },
            { label: 'Nhà cung cấp', to: routes.operations.suppliers.list() },
          ]}
          actions={
            <Button tone="secondary" onClick={() => setReloadKey((k) => k + 1)} disabled={loading}>
              Tải lại danh sách
            </Button>
          }
        />

        <section className={styles.kpiGrid} aria-label="Tổng quan trạng thái nhà cung cấp bên ngoài">
          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>Đối tác bên ngoài</span>
            <span className={styles.kpiValue}>{loading ? '—' : metrics.total}</span>
            <span className={styles.kpiHint}>Đã loại trừ nguồn tàu nội bộ</span>
          </div>
          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>Đủ điều kiện nền tảng</span>
            <span className={styles.kpiValue}>{loading ? '—' : metrics.readyCount}</span>
            <span className={styles.kpiHint}>Đang hoạt động, đã xác minh và đã phân loại</span>
          </div>
          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>Chưa phân loại năng lực</span>
            <span className={styles.kpiValue}>{loading ? '—' : metrics.unclassifiedCount}</span>
            <span className={styles.kpiHint}>Cần gắn hình thức hợp tác và capability</span>
          </div>
          <div className={styles.kpiCard}>
            <span className={styles.kpiLabel}>Chưa xác minh / Tạm ngưng</span>
            <span className={styles.kpiValue}>{loading ? '—' : metrics.unverifiedOrInactiveCount}</span>
            <span className={styles.kpiHint}>Chưa thể kích hoạt hợp đồng hoặc nhân sự</span>
          </div>
        </section>

        <Panel title="Bộ lọc đối tác cung ứng">
          <div className={styles.toolbar}>
            <Field htmlFor="ops-suppliers-search" label="Tìm theo tên đối tác">
              <input
                id="ops-suppliers-search"
                type="search"
                className={controls.input}
                placeholder="Nhập tên nhà cung cấp…"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
            </Field>

            <Field htmlFor="ops-suppliers-engagement" label="Hình thức hợp tác">
              <select
                id="ops-suppliers-engagement"
                className={controls.select}
                value={engagementFilter}
                onChange={(e) => setEngagementFilter(e.target.value as SupplierEngagement | '')}
              >
                <option value="">Tất cả hình thức</option>
                <option value="LONG_TERM">{ENGAGEMENT_LABELS.LONG_TERM}</option>
                <option value="SHORT_TERM">{ENGAGEMENT_LABELS.SHORT_TERM}</option>
              </select>
            </Field>

            <Field htmlFor="ops-suppliers-capability" label="Năng lực cung ứng">
              <select
                id="ops-suppliers-capability"
                className={controls.select}
                value={capabilityFilter}
                onChange={(e) => setCapabilityFilter(e.target.value as SupplierCapability | '')}
              >
                <option value="">Tất cả năng lực</option>
                {ASSIGNABLE_EXTERNAL_CAPABILITIES.map((cap) => (
                  <option key={cap} value={cap}>
                    {CAPABILITY_LABELS[cap]}
                  </option>
                ))}
              </select>
            </Field>

            <div className={styles.actionRow}>
              {hasActiveFilter && (
                <Button tone="secondary" onClick={resetFilters}>
                  Xóa bộ lọc
                </Button>
              )}
            </div>
          </div>
        </Panel>

        <Panel title="Danh sách nhà cung cấp bên ngoài">
          <div className={styles.summaryRow} style={{ marginBottom: 'var(--space-3)' }}>
            <span>
              Hiển thị <strong>{filteredItems.length}</strong> / <strong>{items.length}</strong> đối tác bên ngoài
            </span>
            <span>Nhà cung cấp nội bộ không tự động hiển thị trong danh sách nguồn cung ứng này.</span>
          </div>

          {loading ? (
            <Loading label="Đang tải danh sách nhà cung cấp bên ngoài…" />
          ) : error ? (
            <Notice tone="error" title="Không tải được danh sách nhà cung cấp">
              <p>{error}</p>
              <Button tone="secondary" size="compact" onClick={() => setReloadKey((k) => k + 1)}>
                Thử lại
              </Button>
            </Notice>
          ) : filteredItems.length === 0 ? (
            <Empty title={hasActiveFilter ? 'Không có nhà cung cấp khớp bộ lọc' : 'Chưa có nhà cung cấp bên ngoài'}>
              <p className={styles.subtext}>
                {hasActiveFilter
                  ? 'Thử điều chỉnh từ khóa, hình thức hợp tác hoặc năng lực cung ứng.'
                  : 'Danh sách sẽ hiển thị khi có nhà cung cấp bên ngoài được tạo trong hệ thống.'}
              </p>
              {hasActiveFilter && (
                <div style={{ marginTop: 'var(--space-3)' }}>
                  <Button tone="secondary" onClick={resetFilters}>
                    Xóa bộ lọc
                  </Button>
                </div>
              )}
            </Empty>
          ) : (
            <DataTable
              label="Danh sách nhà cung cấp bên ngoài trong không gian vận hành"
              headers={[
                'Đối tác cung ứng',
                'Hoạt động',
                'Xác minh',
                'Loại hợp tác',
                'Năng lực cung ứng',
                'Sẵn sàng nguồn cung',
                '',
              ]}
            >
              {filteredItems.map((item) => {
                const readiness = evaluateSupplierReadiness(item)
                const detailUrl = routes.operations.suppliers.detail(item.supplierId)
                return (
                  <tr key={item.supplierId}>
                    <td>
                      <div className={styles.nameCell}>
                        <Link to={detailUrl} className={styles.nameLink}>
                          {item.supplierName}
                        </Link>
                        {!readiness.classified && (
                          <span className={styles.warningText}>Cần phân loại hình thức hợp tác và năng lực</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <Badge
                        label={SUPPLIER_STATUS_LABELS[item.status] ?? item.status}
                        tone={supplierStatusTone(item.status)}
                      />
                    </td>
                    <td>
                      <Badge
                        label={SUPPLIER_VERIFICATION_LABELS[item.verificationStatus] ?? item.verificationStatus}
                        tone={verificationStatusTone(item.verificationStatus)}
                      />
                    </td>
                    <td>
                      <Badge
                        label={formatEngagement(item.engagementType)}
                        tone={item.engagementType ? 'info' : 'warning'}
                      />
                    </td>
                    <td>
                      {item.capabilities.length === 0 ? (
                        <span className={styles.subtext}>Chưa gắn năng lực</span>
                      ) : (
                        <div className={styles.badgeList}>
                          {item.capabilities.map((cap) => (
                            <Badge key={cap} label={formatCapability(cap)} tone="neutral" />
                          ))}
                        </div>
                      )}
                    </td>
                    <td>
                      {readiness.classified && readiness.verified && readiness.active ? (
                        <Badge label="Đủ điều kiện mở hợp đồng" tone="success" />
                      ) : (
                        <div className={styles.nameCell}>
                          <Badge label="Chưa đủ điều kiện" tone="warning" />
                          <span className={styles.subtext}>{readiness.blockers[0]}</span>
                        </div>
                      )}
                    </td>
                    <td>
                      <ButtonLink to={detailUrl} tone="secondary" size="compact">
                        Quản lý
                      </ButtonLink>
                    </td>
                  </tr>
                )
              })}
            </DataTable>
          )}
        </Panel>
      </div>
    </AdminShell>
  )
}
