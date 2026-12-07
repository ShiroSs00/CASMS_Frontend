import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { useSessionAccess } from '@/shared/auth'
import { routes } from '@/shared/routing'
import { AdminShell } from '@/shared/ui/admin-shell'
import { Badge, Button, ButtonLink, Loading, Notice, PageHeader, Panel } from '@/shared/ui'
import { supplierApi } from '../../api/supplier-api'
import type { SupplierListItem } from '../../model/supplier-list'
import { supplierV3Api } from '../api/supplier-v3-api'
import {
  evaluateSupplierReadiness,
  formatCapability,
  formatEngagement,
  formatIsoDate,
  formatSupplierV3Error,
  SUPPLIER_OPS_TABS,
  SUPPLIER_STATUS_LABELS,
  SUPPLIER_VERIFICATION_LABELS,
  supplierStatusTone,
  verificationStatusTone,
  type SupplierClassificationDto,
  type SupplierContractDto,
  type SupplierOpsTab,
  type SupplierWorkforceMemberDto,
} from '../model/supplier-v3'
import { SupplierClassificationPanel } from '../components/SupplierClassificationPanel'
import { SupplierContractsPanel } from '../components/SupplierContractsPanel'
import { SupplierOfferingsPanel } from '../components/SupplierOfferingsPanel'
import { SupplierStationsPanel } from '../components/SupplierStationsPanel'
import { SupplierWorkforcePanel } from '../components/SupplierWorkforcePanel'
import { SupplierWorkforceTeamsPanel } from '../components/SupplierWorkforceTeamsPanel'
import { SupplierMenusPanel } from '../components/SupplierMenusPanel'
import styles from '../components/SupplierOperations.module.css'

function isValidTab(value: string | null): value is SupplierOpsTab {
  return Boolean(value && SUPPLIER_OPS_TABS.some((tab) => tab.id === value))
}

export function SupplierOperationsDetailPage() {
  const { supplierId = '' } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const access = useSessionAccess()

  const activeTab: SupplierOpsTab = isValidTab(searchParams.get('tab'))
    ? (searchParams.get('tab') as SupplierOpsTab)
    : 'overview'

  const canUpdate = access.can({ mode: 'ALL', permissions: ['SUPPLIER_UPDATE'], roles: ['OPERATIONS_MANAGER'] })

  const [reloadTick, setReloadTick] = useState(0)
  const workspaceKey = `${supplierId}|${reloadTick}`
  const [workspaceState, setWorkspaceState] = useState<{
    key: string
    identity: SupplierListItem | null
    classification: SupplierClassificationDto | null
    contracts: SupplierContractDto[]
    workforce: SupplierWorkforceMemberDto[]
    pageError: string | null
    contractsError: string | null
    workforceError: string | null
  }>({
    key: '',
    identity: null,
    classification: null,
    contracts: [],
    workforce: [],
    pageError: null,
    contractsError: null,
    workforceError: null,
  })

  const [selectedContractId, setSelectedContractId] = useState('')
  const [stationSelection, setStationSelection] = useState<{ contractId?: string; offeringId?: string }>({})
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])

  const setActiveTab = useCallback(
    (tab: SupplierOpsTab) => {
      const next = new URLSearchParams(searchParams)
      next.set('tab', tab)
      setSearchParams(next, { replace: true })
    },
    [searchParams, setSearchParams],
  )

  const reloadWorkspace = useCallback(() => {
    setReloadTick((tick) => tick + 1)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const run = async () => {
      if (!supplierId) {
        setWorkspaceState({
          key: workspaceKey,
          identity: null,
          classification: null,
          contracts: [],
          workforce: [],
          pageError: 'Thiếu mã định danh nhà cung cấp.',
          contractsError: null,
          workforceError: null,
        })
        return
      }

      const [identityRes, classificationsRes, contractsRes, workforceRes] = await Promise.allSettled([
        supplierApi.get(supplierId),
        supplierV3Api.listClassifications(undefined, controller.signal),
        supplierV3Api.listContracts(supplierId, controller.signal),
        supplierV3Api.listWorkforce(supplierId, undefined, controller.signal),
      ])

      if (controller.signal.aborted) return

      const identity = identityRes.status === 'fulfilled' ? identityRes.value : null
      if (classificationsRes.status !== 'fulfilled') {
        setWorkspaceState({
          key: workspaceKey,
          identity,
          classification: null,
          contracts: [],
          workforce: [],
          pageError: formatSupplierV3Error(
            classificationsRes.reason,
            'Không thể tải thông tin phân loại nhà cung cấp.',
          ),
          contractsError: null,
          workforceError: null,
        })
        return
      }

      const matched = classificationsRes.value.find((item) => item.supplierId === supplierId) ?? null
      if (!matched) {
        setWorkspaceState({
          key: workspaceKey,
          identity,
          classification: null,
          contracts: [],
          workforce: [],
          pageError:
            'Nhà cung cấp này không tồn tại trong danh mục đối tác bên ngoài (có thể là nguồn nội bộ hoặc đã bị xóa).',
          contractsError: null,
          workforceError: null,
        })
        return
      }

      setWorkspaceState({
        key: workspaceKey,
        identity,
        classification: matched,
        contracts: contractsRes.status === 'fulfilled' ? contractsRes.value : [],
        workforce: workforceRes.status === 'fulfilled' ? workforceRes.value : [],
        pageError: null,
        contractsError:
          contractsRes.status === 'rejected'
            ? formatSupplierV3Error(contractsRes.reason, 'Không thể tải danh sách hợp đồng.')
            : null,
        workforceError:
          workforceRes.status === 'rejected'
            ? formatSupplierV3Error(workforceRes.reason, 'Không thể tải danh mục nhân sự.')
            : null,
      })
    }
    void run()
    return () => controller.abort()
  }, [supplierId, workspaceKey])

  // Only block the workspace on first load or when switching supplier; background refresh keeps panels mounted.
  const loading = workspaceState.key.split('|')[0] !== supplierId
  const identity = workspaceState.identity
  const classification = workspaceState.classification
  const contracts = workspaceState.contracts
  const workforce = workspaceState.workforce
  const pageError = loading ? null : workspaceState.pageError
  const contractsError = loading ? null : workspaceState.contractsError
  const workforceError = loading ? null : workspaceState.workforceError

  const readiness = useMemo(
    () => (classification ? evaluateSupplierReadiness(classification, contracts) : null),
    [classification, contracts],
  )

  const activeContractsCount = useMemo(
    () => contracts.filter((c) => c.status === 'ACTIVE').length,
    [contracts],
  )
  const draftContractsCount = useMemo(
    () => contracts.filter((c) => c.status === 'DRAFT').length,
    [contracts],
  )
  const activeWorkforceCount = useMemo(
    () => workforce.filter((m) => m.status === 'ACTIVE').length,
    [workforce],
  )

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const total = SUPPLIER_OPS_TABS.length
    let nextIndex: number | null = null
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % total
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + total) % total
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = total - 1
    if (nextIndex === null) return
    event.preventDefault()
    const target = SUPPLIER_OPS_TABS[nextIndex]
    if (target) {
      setActiveTab(target.id)
      tabRefs.current[nextIndex]?.focus()
    }
  }

  const handleOpenOfferingsForContract = (contractId: string) => {
    setSelectedContractId(contractId)
    setActiveTab('offerings')
  }

  const handleOpenStationsForOffering = (contractId: string, offeringId: string) => {
    setStationSelection({ contractId, offeringId })
    setActiveTab('stations')
  }

  const title = classification?.supplierName ?? identity?.supplierName ?? 'Chi tiết nhà cung cấp'

  return (
    <AdminShell>
      <div className={styles.page}>
        <PageHeader
          title={title}
          description="Không gian Quản lý vận hành cho phân loại năng lực, hợp đồng cung ứng, offering, station dịch vụ và nhân sự bên ngoài."
          breadcrumbItems={[
            { label: 'Quản lý vận hành', to: routes.operations.root() },
            { label: 'Nhà cung cấp', to: routes.operations.suppliers.list() },
            { label: title, to: routes.operations.suppliers.detail(supplierId) },
          ]}
          actions={
            <div className={styles.actionRow}>
              <ButtonLink to={routes.operations.suppliers.list()} tone="secondary">
                Về danh sách
              </ButtonLink>
              <Button tone="secondary" onClick={reloadWorkspace} disabled={loading}>
                Làm mới dữ liệu
              </Button>
            </div>
          }
        />

        {loading ? (
          <Loading label="Đang tải hồ sơ vận hành nhà cung cấp…" />
        ) : pageError || !classification ? (
          <Notice tone="error" title="Không thể mở hồ sơ nhà cung cấp">
            <p>{pageError ?? 'Không tìm thấy nhà cung cấp bên ngoài.'}</p>
            <div className={styles.actionRow} style={{ marginTop: 'var(--space-2)' }}>
              <Button tone="secondary" size="compact" onClick={reloadWorkspace}>
                Thử lại
              </Button>
              <ButtonLink to={routes.operations.suppliers.list()} tone="secondary" size="compact">
                Quay lại danh sách
              </ButtonLink>
            </div>
          </Notice>
        ) : (
          <>
            <div className={styles.metaStrip} aria-label="Trạng thái tổng quan đối tác">
              <Badge
                label={SUPPLIER_STATUS_LABELS[classification.status] ?? classification.status}
                tone={supplierStatusTone(classification.status)}
              />
              <Badge
                label={
                  SUPPLIER_VERIFICATION_LABELS[classification.verificationStatus] ??
                  classification.verificationStatus
                }
                tone={verificationStatusTone(classification.verificationStatus)}
              />
              <Badge
                label={formatEngagement(classification.engagementType)}
                tone={classification.engagementType ? 'info' : 'warning'}
              />
              {classification.capabilities.map((cap) => (
                <Badge key={cap} label={formatCapability(cap)} tone="neutral" />
              ))}
            </div>

            {readiness && (
              <Notice
                tone={readiness.readyForSupplySelection ? 'success' : 'warning'}
                title={
                  readiness.readyForSupplySelection
                    ? 'Đủ điều kiện vận hành nguồn cung ứng'
                    : 'Chưa thể sử dụng làm nguồn cung ứng'
                }
              >
                {readiness.blockers.length > 0 ? (
                  <ul style={{ margin: '0 0 var(--space-2) 18px', padding: 0 }}>
                    {readiness.blockers.map((blocker) => (
                      <li key={blocker}>{blocker}</li>
                    ))}
                  </ul>
                ) : null}
                <div>
                  <strong>Hành động tiếp theo:</strong> {readiness.nextStep}
                </div>
              </Notice>
            )}

            <div className={styles.tabList} role="tablist" aria-label="Phân hệ quản lý nhà cung cấp">
              {SUPPLIER_OPS_TABS.map((tab, index) => {
                const selected = activeTab === tab.id
                const count =
                  tab.id === 'contracts'
                    ? contracts.length
                    : tab.id === 'workforce'
                      ? workforce.length
                      : undefined
                return (
                  <button
                    key={tab.id}
                    ref={(el) => {
                      tabRefs.current[index] = el
                    }}
                    id={`ops-supplier-tab-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    aria-controls={`ops-supplier-panel-${tab.id}`}
                    tabIndex={selected ? 0 : -1}
                    className={styles.tabButton}
                    onClick={() => setActiveTab(tab.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, index)}
                  >
                    {tab.label}
                    {count !== undefined && <span className={styles.tabCount}>({count})</span>}
                  </button>
                )
              })}
            </div>

            <div
              id={`ops-supplier-panel-${activeTab}`}
              role="tabpanel"
              aria-labelledby={`ops-supplier-tab-${activeTab}`}
            >
              {activeTab === 'overview' && (
                <div className={styles.tabPanel}>
                  <div className={styles.twoCol}>
                    <Panel title="Thông tin định danh và liên hệ">
                      <dl className={styles.defList}>
                        <div className={styles.defItem}>
                          <dt>Tên nhà cung cấp</dt>
                          <dd>{identity?.supplierName ?? classification.supplierName}</dd>
                        </div>
                        <div className={styles.defItem}>
                          <dt>Loại đối tác</dt>
                          <dd>{identity?.supplierType || 'Đối tác bên ngoài'}</dd>
                        </div>
                        <div className={styles.defItem}>
                          <dt>Người liên hệ</dt>
                          <dd>{identity?.contactName || '—'}</dd>
                        </div>
                        <div className={styles.defItem}>
                          <dt>Số điện thoại</dt>
                          <dd>{identity?.contactPhone || '—'}</dd>
                        </div>
                        <div className={styles.defItem}>
                          <dt>Email liên hệ</dt>
                          <dd>{identity?.contactEmail || '—'}</dd>
                        </div>
                        <div className={styles.defItem}>
                          <dt>Ngày xác minh</dt>
                          <dd>{formatIsoDate(identity?.verifiedAt)}</dd>
                        </div>
                        {identity?.verificationNotes && (
                          <div className={`${styles.defItem} ${styles.fullSpan}`}>
                            <dt>Ghi chú xác minh</dt>
                            <dd>{identity.verificationNotes}</dd>
                          </div>
                        )}
                      </dl>
                    </Panel>

                    <Panel title="Điều kiện sẵn sàng vận hành">
                      <ul className={styles.checklist}>
                        <li>
                          <span>Phân loại hình thức hợp tác & năng lực</span>
                          <Badge
                            label={readiness?.classified ? 'Đạt' : 'Chưa phân loại'}
                            tone={readiness?.classified ? 'success' : 'warning'}
                          />
                        </li>
                        <li>
                          <span>Xác minh hồ sơ đối tác</span>
                          <Badge
                            label={
                              SUPPLIER_VERIFICATION_LABELS[classification.verificationStatus] ??
                              classification.verificationStatus
                            }
                            tone={verificationStatusTone(classification.verificationStatus)}
                          />
                        </li>
                        <li>
                          <span>Trạng thái hoạt động</span>
                          <Badge
                            label={SUPPLIER_STATUS_LABELS[classification.status] ?? classification.status}
                            tone={supplierStatusTone(classification.status)}
                          />
                        </li>
                        <li>
                          <span>Hợp đồng đang hiệu lực / Bản nháp</span>
                          <span className={styles.numeric}>
                            <strong>{activeContractsCount}</strong> hiệu lực · <strong>{draftContractsCount}</strong>{' '}
                            nháp
                          </span>
                        </li>
                        <li>
                          <span>Nhân sự ngoài đang sử dụng</span>
                          <span className={styles.numeric}>
                            <strong>{activeWorkforceCount}</strong> / {workforce.length} nhân sự
                          </span>
                        </li>
                      </ul>

                      <div className={styles.actionRow} style={{ marginTop: 'var(--space-4)' }}>
                        <Button onClick={() => setActiveTab(readiness?.classified ? 'contracts' : 'classification')}>
                          {readiness?.classified ? 'Mở quản lý hợp đồng' : 'Phân loại năng lực ngay'}
                        </Button>
                        <Button tone="secondary" onClick={() => setActiveTab('workforce')}>
                          Xem danh mục nhân sự
                        </Button>
                      </div>
                    </Panel>
                  </div>

                  {(contractsError || workforceError) && (
                    <Notice tone="warning" title="Một số nguồn dữ liệu phụ chưa tải được">
                      {contractsError && <div>Hợp đồng: {contractsError}</div>}
                      {workforceError && <div>Nhân sự: {workforceError}</div>}
                    </Notice>
                  )}
                </div>
              )}

              {activeTab === 'classification' && (
                <SupplierClassificationPanel
                  key={supplierId}
                  supplierId={supplierId}
                  classification={classification}
                  canUpdate={canUpdate}
                  onSaved={reloadWorkspace}
                />
              )}

              {activeTab === 'contracts' && (
                contractsError ? (
                  <Notice tone="error" title="Không tải được hợp đồng">
                    <p>{contractsError}</p>
                    <Button tone="secondary" size="compact" onClick={reloadWorkspace}>
                      Thử lại
                    </Button>
                  </Notice>
                ) : (
                  <SupplierContractsPanel
                    supplierId={supplierId}
                    classification={classification}
                    contracts={contracts}
                    canUpdate={canUpdate}
                    onReload={reloadWorkspace}
                    onOpenOfferings={handleOpenOfferingsForContract}
                  />
                )
              )}

              {activeTab === 'offerings' && (
                <SupplierOfferingsPanel
                  supplierId={supplierId}
                  classification={classification}
                  contracts={contracts}
                  selectedContractId={selectedContractId}
                  onSelectContract={setSelectedContractId}
                  canUpdate={canUpdate}
                  onOpenStations={handleOpenStationsForOffering}
                />
              )}

              {activeTab === 'stations' && (
                <SupplierStationsPanel
                  key={`${stationSelection.contractId ?? ''}:${stationSelection.offeringId ?? ''}`}
                  supplierId={supplierId}
                  classification={classification}
                  contracts={contracts}
                  initialContractId={stationSelection.contractId}
                  initialOfferingId={stationSelection.offeringId}
                  canUpdate={canUpdate}
                />
              )}

              {activeTab === 'workforce' && (
                <SupplierWorkforcePanel
                  supplierId={supplierId}
                  classification={classification}
                  canUpdate={canUpdate}
                  onChanged={reloadWorkspace}
                />
              )}

              {activeTab === 'workforce-teams' && (
                <SupplierWorkforceTeamsPanel
                  supplierId={supplierId}
                  workforceMembers={workforce}
                  canUpdate={canUpdate}
                />
              )}

              {activeTab === 'menus' && (
                <SupplierMenusPanel
                  supplierId={supplierId}
                  canUpdate={canUpdate}
                />
              )}
            </div>
          </>
        )}
      </div>
    </AdminShell>
  )
}
