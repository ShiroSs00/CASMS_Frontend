import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { useSessionAccess } from '@/shared/auth'
import { routes } from '@/shared/routing'
import { AdminShell } from '@/shared/ui/admin-shell'
import { supportsSupplierMenus } from '../model/supplier-role-policy'
import { ActionOverflowMenu, Badge, Button, ButtonLink, Loading, Notice, PageHeader, Panel } from '@/shared/ui'
import { mapSupplier, supplierApi, type SupplierDto } from '../../api/supplier-api'
import { formatSupplierTypeLabel, type SupplierListItem } from '../../model/supplier-list'
import { supplierV3Api } from '../api/supplier-v3-api'
import {
  supplierBlockerLabel,
  formatCapability,
  formatEngagement,
  formatIsoDate,
  formatSupplierV3Error,
  SUPPLIER_STATUS_LABELS,
  SUPPLIER_VERIFICATION_LABELS,
  supplierStatusTone,
  verificationStatusTone,
  type SupplierReadinessDto,
  type SupplierClassificationDto,
  type SupplierContractDto,
  type SupplierWorkforceMemberDto,
} from '../model/supplier-v3'
import {
  resolveEffectiveDetailTab,
  resolveSupplierGroup,
  resolveSupplierVisibleTabs,
  ROLE_LABELS,
  shouldFetchWorkforce,
  type SupplierDetailTabId,
} from '../model/supplier-role-policy'
import { SupplierClassificationPanel } from '../components/SupplierClassificationPanel'
import { SupplierContractsPanel } from '../components/SupplierContractsPanel'
import { SupplierCatalogPanel } from '../components/SupplierCatalogPanel'
import { SupplierOfferingsPanel } from '../components/SupplierOfferingsPanel'
import { SupplierStationsPanel } from '../components/SupplierStationsPanel'
import { SupplierWorkforcePanel } from '../components/SupplierWorkforcePanel'
import { SupplierWorkforceTeamsPanel } from '../components/SupplierWorkforceTeamsPanel'
import { SupplierInsurancePlansPanel } from '../components/SupplierInsurancePlansPanel'
import { SupplierIdentityEditModal } from '../components/SupplierIdentityEditModal'
import styles from '../components/SupplierOperations.module.css'

export function SupplierOperationsDetailPage() {
  const { supplierId = '' } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const access = useSessionAccess()

  const requestedTab = searchParams.get('tab')
  const canUpdate = access.can({ mode: 'ALL', permissions: ['SUPPLIER_UPDATE'], roles: ['OPERATIONS_MANAGER'] })
  const canReadInsurancePlans = access.can({ mode: 'ALL', permissions: ['SUPPLIER_READ'], roles: ['OPERATIONS_MANAGER'] })

  const [reloadTick, setReloadTick] = useState(0)
  const workspaceKey = `${supplierId}|${reloadTick}`
  const [workspaceState, setWorkspaceState] = useState<{
    key: string
    rawIdentity: SupplierDto | null
    identity: SupplierListItem | null
    classification: SupplierClassificationDto | null
    contracts: SupplierContractDto[]
    workforce: SupplierWorkforceMemberDto[]
    pageError: string | null
    contractsError: string | null
    workforceError: string | null
  }>({
    key: '',
    rawIdentity: null,
    identity: null,
    classification: null,
    contracts: [],
    workforce: [],
    pageError: null,
    contractsError: null,
    workforceError: null,
  })
  const [identityModalOpen, setIdentityModalOpen] = useState(false)

  const [selectedContractId, setSelectedContractId] = useState(()=>new URLSearchParams(window.location.search).get('contractId')??'')
  const [stationSelection, setStationSelection] = useState<{ contractId?: string; offeringId?: string }>({})
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])

  const setActiveTab = useCallback(
    (tab: SupplierDetailTabId) => {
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
          rawIdentity: null,
          identity: null,
          classification: null,
          contracts: [],
          workforce: [],
          pageError: 'Thiếu mã định danh nhà cung ứng.',
          contractsError: null,
          workforceError: null,
        })
        return
      }

      const [identityRes, classificationsRes, contractsRes] = await Promise.allSettled([
        supplierApi.getRaw(supplierId),
        supplierV3Api.listClassifications(undefined, controller.signal),
        supplierV3Api.listContracts(supplierId, controller.signal),
      ])

      if (controller.signal.aborted) return

      const rawIdentity = identityRes.status === 'fulfilled' ? identityRes.value : null
      const identity = rawIdentity ? mapSupplier(rawIdentity) : null
      if (classificationsRes.status !== 'fulfilled') {
        setWorkspaceState({
          key: workspaceKey,
          rawIdentity,
          identity,
          classification: null,
          contracts: [],
          workforce: [],
          pageError: formatSupplierV3Error(
            classificationsRes.reason,
            'Không thể tải thông tin phân loại nhà cung ứng.',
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
          rawIdentity,
          identity,
          classification: null,
          contracts: [],
          workforce: [],
          pageError:
            'Nhà cung ứng này không tồn tại trong danh mục đối tác bên ngoài (có thể là nguồn nội bộ hoặc đã bị xóa).',
          contractsError: null,
          workforceError: null,
        })
        return
      }

      // Capability-based request gating: never fetch workforce data for non-staffing suppliers.
      let workforce: SupplierWorkforceMemberDto[] = []
      let workforceError: string | null = null
      if (shouldFetchWorkforce(matched)) {
        try {
          workforce = await supplierV3Api.listWorkforce(supplierId, undefined, controller.signal)
        } catch (err) {
          if (controller.signal.aborted) return
          workforceError = formatSupplierV3Error(err, 'Không thể tải danh mục nhân sự.')
        }
      }

      if (controller.signal.aborted) return

      setWorkspaceState({
        key: workspaceKey,
        rawIdentity,
        identity,
        classification: matched,
        contracts: contractsRes.status === 'fulfilled' ? contractsRes.value : [],
        workforce,
        pageError: null,
        contractsError:
          contractsRes.status === 'rejected'
            ? formatSupplierV3Error(contractsRes.reason, 'Không thể tải danh sách hợp đồng.')
            : null,
        workforceError,
      })
    }
    void run()
    return () => controller.abort()
  }, [supplierId, workspaceKey])

  const loading = workspaceState.key.split('|')[0] !== supplierId
  const rawIdentity = workspaceState.rawIdentity
  const identity = workspaceState.identity
  const classification = workspaceState.classification
  const contracts = workspaceState.contracts
  const workforce = workspaceState.workforce
  const pageError = loading ? null : workspaceState.pageError
  const contractsError = loading ? null : workspaceState.contractsError
  const workforceError = loading ? null : workspaceState.workforceError

  const [readinessState, setReadinessState] = useState<{ key: string; data: SupplierReadinessDto | null; error: string | null }>({ key: '', data: null, error: null })
  useEffect(() => {
    const controller = new AbortController()
    void supplierV3Api.readiness(supplierId, controller.signal).then(data => {
      if (!controller.signal.aborted) setReadinessState({ key: workspaceKey, data, error: null })
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setReadinessState({ key: workspaceKey, data: null, error: formatSupplierV3Error(error, 'Không tải được điều kiện sẵn sàng.') })
    })
    return () => controller.abort()
  }, [supplierId, workspaceKey])
  const readinessLoading = readinessState.key !== workspaceKey
  const readiness = readinessLoading ? null : readinessState.data

  const derivedRole = useMemo(
    () => (classification ? resolveSupplierGroup(classification, readiness) : 'UNCLASSIFIED'),
    [classification, readiness],
  )
  const isStaffingCapable = useMemo(() => shouldFetchWorkforce(classification), [classification])
  const isInsuranceGroup = derivedRole === 'INSURANCE'

  const visibleTabs = useMemo(
    () =>
      classification
        ? resolveSupplierVisibleTabs({
            classification,
            contracts,
            workforceCount: workforce.length,
            readiness,
            canReadInsurancePlans,
          })
        : [],
    [classification, contracts, workforce.length, readiness, canReadInsurancePlans],
  )

  const activeTab: SupplierDetailTabId = useMemo(
    () => resolveEffectiveDetailTab(requestedTab, visibleTabs),
    [requestedTab, visibleTabs],
  )

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const total = visibleTabs.length
    if (total === 0) return
    let nextIndex: number | null = null
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % total
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + total) % total
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = total - 1
    if (nextIndex === null) return
    event.preventDefault()
    const target = visibleTabs[nextIndex]
    if (target) {
      setActiveTab(target.id)
      tabRefs.current[nextIndex]?.focus()
    }
  }

  const handleOpenOfferingsForContract = (contractId: string) => {
    setSelectedContractId(contractId)
    const hasCatalog = visibleTabs.some((t) => t.id === 'catalog')
    setActiveTab(hasCatalog ? 'catalog' : 'offerings')
  }

  const handleOpenStationsForOffering = (contractId: string, offeringId: string) => {
    setStationSelection({ contractId, offeringId })
    if (visibleTabs.some((t) => t.id === 'stations')) {
      setActiveTab('stations')
    }
  }

  const title = classification?.supplierName ?? identity?.supplierName ?? 'Chi tiết nhà cung ứng'

  return (
    <AdminShell>
      <div className={styles.page}>
        <PageHeader
          variant="detail"
          title={title}
          description={classification ? ROLE_LABELS[derivedRole] : 'Quản lý thông tin đối tác, hợp đồng và danh mục cung ứng.'}
          meta={classification ? (
            <>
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
            </>
          ) : undefined}
          actions={
            <div className={styles.actionRow}>
              {canUpdate && rawIdentity && (
                <Button tone="secondary" size="compact" autoWidth onClick={() => setIdentityModalOpen(true)}>
                  Chỉnh sửa định danh
                </Button>
              )}
              <ActionOverflowMenu
                label="Thao tác khác cho nhà cung ứng"
                disabled={loading}
                items={[
                  { id: 'refresh', label: 'Làm mới dữ liệu', onSelect: reloadWorkspace },
                ]}
              />
            </div>
          }
        />

        {loading ? (
          <Loading label="Đang tải hồ sơ vận hành nhà cung ứng…" />
        ) : pageError || !classification ? (
          <Notice tone="error" title="Không thể mở hồ sơ nhà cung ứng">
            <p>{pageError ?? 'Không tìm thấy nhà cung ứng bên ngoài.'}</p>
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

            {readinessLoading && <Loading label="Đang kiểm tra điều kiện sẵn sàng…" />}
            {!readinessLoading && readinessState.error && <Notice tone="error" title="Chưa xác định điều kiện sẵn sàng"><p>{readinessState.error}</p><Button tone="secondary" onClick={reloadWorkspace}>Thử lại</Button></Notice>}
            {readiness && !readiness.operationalReady && (
              <Notice tone="warning" title="Chưa đủ điều kiện chọn làm nguồn cung ứng">
                <p className={styles.readinessLine}>{readiness.blockers[0]?supplierBlockerLabel(readiness.blockers[0]):'Kiểm tra điều kiện sử dụng theo kết quả máy chủ.'} <Button size="compact" tone="text" onClick={()=>setActiveTab(readiness.blockers.some(b=>b.includes('INSURANCE'))&&visibleTabs.some(t=>t.id==='insurance-plans')?'insurance-plans':readiness.blockers.some(b=>b.includes('MENU'))&&supportsSupplierMenus(classification)?'catalog':readiness.blockers.some(b=>b.includes('WORKFORCE'))&&visibleTabs.some(t=>t.id==='workforce')?'workforce':readiness.blockers.some(b=>b.includes('CLASSIF'))||!visibleTabs.some(t=>t.id==='contracts')?'classification':'contracts')}>Mở phần cần hoàn thiện</Button><Button size="compact" tone="text" onClick={reloadWorkspace}>Kiểm tra lại</Button></p>
                {readiness.blockers.length>1&&<details><summary>{readiness.blockers.length-1} điều kiện khác cần hoàn thiện</summary><ul>{readiness.blockers.slice(1).map(b=><li key={b}>{supplierBlockerLabel(b)}</li>)}</ul></details>}
                {classification.capabilities.length===1&&classification.capabilities.includes('SHORE_TOUR')&&readiness.blockers.some(b=>b.includes('MENU'))&&<p>Máy chủ đang yêu cầu thực đơn cho nhà cung ứng chỉ có tour trên bờ. Cần đối chiếu phân loại và dữ liệu hợp đồng với vận hành; cảnh báo được giữ nguyên theo kết quả máy chủ.</p>}
              </Notice>
            )}

            <div className={styles.tabList} role="tablist" aria-label="Phân hệ quản lý nhà cung ứng">
              {visibleTabs.map((tab, index) => {
                const selected = activeTab === tab.id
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
                    <Panel
                      title="Thông tin định danh và liên hệ"
                      actions={
                        canUpdate && rawIdentity ? (
                          <Button tone="secondary" size="compact" autoWidth onClick={() => setIdentityModalOpen(true)}>
                            Chỉnh sửa
                          </Button>
                        ) : undefined
                      }
                    >
                      <dl className={styles.defList}>
                        <div className={styles.defItem}>
                          <dt>Tên nhà cung ứng</dt>
                          <dd>{identity?.supplierName ?? classification.supplierName}</dd>
                        </div>
                        <div className={styles.defItem}>
                          <dt>Vai trò cung ứng</dt>
                          <dd>{ROLE_LABELS[derivedRole]}</dd>
                        </div>
                        <div className={styles.defItem}>
                          <dt>Loại hình đối tác</dt>
                          <dd>{formatSupplierTypeLabel(rawIdentity?.supplierType) ?? 'Chưa khai báo'}</dd>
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
                      {readiness && <>
                        <ul className={styles.checklist}>
                          <li><span>Điều kiện lập kế hoạch</span><Badge label={readiness.planningReady ? 'Đủ điều kiện lập kế hoạch' : 'Chưa đủ điều kiện'} tone={readiness.planningReady ? 'success' : 'warning'} /></li>
                          <li><span>Điều kiện vận hành</span><Badge label={readiness.operationalReady ? 'Đủ điều kiện vận hành' : 'Chưa đủ điều kiện vận hành'} tone={readiness.operationalReady ? 'success' : 'warning'} /></li>
                          {!isInsuranceGroup && derivedRole !== 'UNCLASSIFIED' && (
                            <li><span>Hợp đồng hiệu lực</span><strong>{readiness.activeContractCount}</strong></li>
                          )}
                          {isStaffingCapable && <>
                            <li><span>Phạm vi nhân lực hiệu lực</span><strong>{readiness.activeOfferingCount}</strong></li>
                            <li><span>Nhân sự đang sử dụng</span><strong>{readiness.activeRosterCount}</strong></li>
                            <li><span>Đội đang sử dụng</span><strong>{readiness.activeTeamCount}</strong></li>
                          </>}
                          {classification.capabilities.some(c => ['ONBOARD_SERVICE', 'ONBOARD_ACTIVITY', 'SHORE_TOUR'].includes(c)) && <>
                            <li><span>Mục cung ứng hiệu lực / có thể sử dụng</span><strong>{readiness.activeOfferingCount} / {readiness.usableOfferingCount}</strong></li>
                            <li><span>Mục thiếu thực đơn hợp lệ</span><strong>{readiness.missingMenuOfferingCount}</strong></li>
                          </>}
                          {classification.capabilities.includes('INSURANCE') && <li><span>Gói bảo hiểm tham chiếu</span><strong>{readiness.insurancePlanCount}</strong></li>}
                        </ul>
                      </>}
                      <div className={styles.actionRow} style={{ marginTop: 'var(--space-4)' }}>
                        {isInsuranceGroup && visibleTabs.some((t) => t.id === 'insurance-plans') ? (
                          <Button size="compact" autoWidth onClick={() => setActiveTab('insurance-plans')}>
                            Mở danh mục gói bảo hiểm
                          </Button>
                        ) : (
                          <Button
                            size="compact"
                            autoWidth
                            onClick={() =>
                              setActiveTab(
                                readiness?.classified && visibleTabs.some((t) => t.id === 'contracts')
                                  ? 'contracts'
                                  : 'classification',
                              )
                            }
                          >
                            {readiness?.classified && visibleTabs.some((t) => t.id === 'contracts')
                              ? 'Mở quản lý hợp đồng'
                              : 'Phân loại năng lực ngay'}
                          </Button>
                        )}
                        {visibleTabs.some((t) => t.id === 'catalog') && (
                          <Button tone="secondary" size="compact" autoWidth onClick={() => setActiveTab('catalog')}>
                            Mở danh mục cung ứng
                          </Button>
                        )}
                        {isStaffingCapable && (
                          <Button tone="secondary" size="compact" autoWidth onClick={() => setActiveTab('workforce')}>
                            Xem danh mục nhân sự
                          </Button>
                        )}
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
                  readiness={readiness}
                  readinessLoading={readinessLoading}
                  readinessError={readinessState.error}
                  canUpdate={canUpdate}
                  onSaved={reloadWorkspace}
                />
              )}

              {activeTab === 'insurance-plans' && canReadInsurancePlans && (
                <SupplierInsurancePlansPanel
                  key={supplierId}
                  supplierId={supplierId}
                  canUpdate={Boolean(
                    canUpdate &&
                      readiness &&
                      !readinessLoading &&
                      !readinessState.error &&
                      readiness.applicableActions.includes('INSURANCE_PLANS'),
                  )}
                  onChanged={reloadWorkspace}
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
                  key={supplierId}
                    supplierId={supplierId}
                    classification={classification}
                    contracts={contracts}
                    canUpdate={canUpdate}
                    onReload={reloadWorkspace}
                    onOpenOfferings={handleOpenOfferingsForContract}
                  />
                )
              )}

              {activeTab === 'catalog' && (
                <SupplierCatalogPanel
                  key={supplierId}
                  supplierId={supplierId}
                  classification={classification}
                  contracts={contracts}
                  selectedContractId={selectedContractId}
                  onSelectContract={setSelectedContractId}
                  canUpdate={canUpdate}
                  onOpenStations={handleOpenStationsForOffering}
                  onChanged={reloadWorkspace}
                  initialView={requestedTab === 'menus' ? 'menus' : 'offerings'}
                />
              )}

              {activeTab === 'offerings' && (
                <SupplierOfferingsPanel
                  key={supplierId}
                  supplierId={supplierId}
                  classification={classification}
                  contracts={contracts}
                  selectedContractId={selectedContractId}
                  onSelectContract={setSelectedContractId}
                  canUpdate={canUpdate}
                  onOpenStations={handleOpenStationsForOffering}
                  onChanged={reloadWorkspace}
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
                  onChanged={reloadWorkspace}
                  canUpdate={canUpdate}
                />
              )}

              {activeTab === 'workforce' && isStaffingCapable && (
                <SupplierWorkforcePanel
                  key={supplierId}
                  supplierId={supplierId}
                  classification={classification}
                  canUpdate={canUpdate}
                  onChanged={reloadWorkspace}
                />
              )}

              {activeTab === 'workforce-teams' && isStaffingCapable && (
                <SupplierWorkforceTeamsPanel
                  key={supplierId}
                  supplierId={supplierId}
                  workforceMembers={workforce}
                  capabilities={classification.capabilities}
                  onChanged={reloadWorkspace}
                  canUpdate={canUpdate}
                />
              )}
            </div>
            {identityModalOpen && rawIdentity && (
              <SupplierIdentityEditModal
                key={`${rawIdentity.supplierId}:${rawIdentity.updatedAt}`}
                rawSupplier={rawIdentity}
                onClose={() => setIdentityModalOpen(false)}
                onSaved={reloadWorkspace}
              />
            )}
          </>
        )}
      </div>
    </AdminShell>
  )
}
