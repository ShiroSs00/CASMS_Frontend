import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router'
import {
  Badge,
  Button,
  DataTable,
  Empty,
  EntityIdentity,
  Field,
  ListFilters,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  CAPABILITIES_BY_KIND,
  CAPABILITY_LABELS,
  createSupplier,
  createSupplierContract,
  formatCatalogStatusLabel,
  formatContractStatusLabel,
  getSupplier,
  isContractDurationValid,
  listContractRates,
  listCrewTeams,
  listOfferings,
  listSupplierContracts,
  listSuppliers,
  parseExactVnd,
  proposeCrewTeam,
  SUPPLIER_KIND_LABELS,
  TEAM_TYPE_LABELS,
  transitionContractRate,
  transitionCrewTeam,
  transitionSupplierContract,
  transitionSupplierStatus,
  updateSupplierCapabilities,
  type CatalogOffering,
  type CatalogPage,
  type CommercialRate,
  type CrewTeamPackage,
  type CrewTeamType,
  type SupplierCapability,
  type SupplierContract,
  type SupplierKind,
  type SupplierProfile,
} from './catalog-api'
import styles from './CatalogWorkspace.module.css'

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat('vi-VN').format(amount)} ₫`
}

function statusTone(status: string): 'success' | 'warning' | 'error' | 'neutral' {
  if (status === 'ACTIVE' || status === 'APPROVED' || status === 'PUBLISHED') return 'success'
  if (status === 'PROPOSED' || status === 'DRAFT') return 'warning'
  if (status === 'REJECTED' || status === 'TERMINATED') return 'error'
  return 'neutral'
}

export function SuppliersWorkspacePage({ mode }: { mode: 'asm' | 'finance' }) {
  const isAsm = mode === 'asm'
  const isFinance = mode === 'finance'
  const basePath = isAsm ? '/asm/suppliers' : '/finance/contracts'
  const { supplierId: routeSupplierId } = useParams<{ supplierId?: string }>()
  const navigate = useNavigate()

  const [draftQuery, setDraftQuery] = useState('')
  const [appliedQuery, setAppliedQuery] = useState('')
  const [useFrom, setUseFrom] = useState('')
  const [useTo, setUseTo] = useState('')
  const [reloadTick, setReloadTick] = useState(0)

  const listKey = `${appliedQuery}|${reloadTick}`
  const [suppliersPage, setSuppliersPage] = useState<CatalogPage<SupplierProfile> | null>(null)
  const [settledKey, setSettledKey] = useState('')
  const [listError, setListError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null)

  const [selectedSupplier, setSelectedSupplier] = useState<SupplierProfile | null>(null)
  const [supplierDetail, setSupplierDetail] = useState<SupplierProfile | null>(null)
  const [activeTab, setActiveTab] = useState<'overview' | 'contracts' | 'offerings' | 'teams'>(
    isFinance ? 'contracts' : 'overview',
  )

  const [contracts, setContracts] = useState<readonly SupplierContract[]>([])
  const [selectedContract, setSelectedContract] = useState<SupplierContract | null>(null)
  const [rates, setRates] = useState<readonly CommercialRate[]>([])
  const [offerings, setOfferings] = useState<readonly CatalogOffering[]>([])
  const [teams, setTeams] = useState<readonly CrewTeamPackage[]>([])
  const [detailError, setDetailError] = useState<string | null>(null)

  // Modals
  const [modal, setModal] = useState<'create-supplier' | 'capabilities' | 'create-contract' | 'propose-team' | 'deactivate-supplier' | null>(null)
  const [mutating, setMutating] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)

  // Supplier form
  const [supCode, setSupCode] = useState('')
  const [supName, setSupName] = useState('')
  const [supKind, setSupKind] = useState<SupplierKind>('SERVICE_ACTIVITY')
  const [supContactName, setSupContactName] = useState('')
  const [supContactEmail, setSupContactEmail] = useState('')
  const [supContactPhone, setSupContactPhone] = useState('')
  const [selectedCaps, setSelectedCaps] = useState<SupplierCapability[]>([])

  // Contract form
  const [conCode, setConCode] = useState('')
  const [conValidFrom, setConValidFrom] = useState('')
  const [conValidTo, setConValidTo] = useState('')
  const [conDocRef, setConDocRef] = useState('')
  const [conTerms, setConTerms] = useState('')

  // Team form
  const [teamContractId, setTeamContractId] = useState('')
  const [teamCode, setTeamCode] = useState('')
  const [teamName, setTeamName] = useState('')
  const [teamType, setTeamType] = useState<CrewTeamType>('SHIP_CREW')
  const [teamHeadcount, setTeamHeadcount] = useState('10')
  const [teamRateVnd, setTeamRateVnd] = useState('15000000')
  const [teamContact, setTeamContact] = useState('')

  const loading = settledKey !== listKey

  useEffect(() => {
    const controller = new AbortController()
    listSuppliers({ q: appliedQuery, page: 0, size: 50, signal: controller.signal })
      .then(res => {
        if (!controller.signal.aborted) {
          setSuppliersPage(res)
          setListError(null)
          setSettledKey(listKey)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setListError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách đối tác.')
        setSettledKey(listKey)
      })
    return () => controller.abort()
  }, [appliedQuery, listKey])

  useEffect(() => {
    if (!routeSupplierId) return
    const controller = new AbortController()
    const supId = routeSupplierId
    const dateRange = useFrom && useTo ? { useFrom, useTo } : {}

    const resolveHeader = isAsm
      ? getSupplier({ supplierId: supId, signal: controller.signal })
      : listSuppliers({ page: 0, size: 50, signal: controller.signal }).then(
          res => res.items.find(s => s.id === supId) ?? null,
        )

    Promise.all([
      resolveHeader,
      listSupplierContracts({ supplierId: supId, ...dateRange, signal: controller.signal }),
      listOfferings({ scope: supId, signal: controller.signal }).catch(() => ({ items: [], total: 0, page: 0, size: 50 })),
      isAsm ? listCrewTeams({ supplierId: supId, ...dateRange, signal: controller.signal }) : Promise.resolve({ items: [], total: 0, page: 0, size: 50 }),
    ])
      .then(([detail, cPage, oPage, tPage]) => {
        if (!controller.signal.aborted) {
          if (detail) {
            setSelectedSupplier(detail)
            setSupplierDetail(detail)
          }
          setContracts(cPage.items)
          setSelectedContract(prev => (prev && cPage.items.some(c => c.id === prev.id) ? cPage.items.find(c => c.id === prev.id) ?? null : cPage.items[0] ?? null))
          setOfferings(oPage.items)
          setTeams(tPage.items)
          setDetailError(null)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setDetailError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải hồ sơ đối tác.')
      })
    return () => controller.abort()
  }, [routeSupplierId, isAsm, useFrom, useTo, reloadTick])

  useEffect(() => {
    if (!selectedSupplier || !selectedContract) return
    const controller = new AbortController()
    const dateRange = useFrom && useTo ? { useFrom, useTo } : {}
    listContractRates({
      supplierId: selectedSupplier.id,
      contractId: selectedContract.id,
      ...dateRange,
      signal: controller.signal,
    })
      .then(res => {
        if (!controller.signal.aborted) setRates(res.items)
      })
      .catch(() => {
        if (!controller.signal.aborted) setRates([])
      })
    return () => controller.abort()
  }, [selectedSupplier, selectedContract, useFrom, useTo, reloadTick])

  function closeModal() {
    if (!mutating) {
      setModal(null)
      setModalError(null)
    }
  }

  async function handleCreateSupplier(e: FormEvent) {
    e.preventDefault()
    if (mutating) return
    if (!supCode.trim() || !supName.trim()) {
      setModalError('Vui lòng nhập đầy đủ mã và tên đối tác.')
      return
    }
    setMutating(true)
    setModalError(null)
    try {
      const created = await createSupplier({
        code: supCode,
        name: supName,
        kind: supKind,
        contactName: supContactName,
        contactEmail: supContactEmail,
        contactPhone: supContactPhone,
      })
      setSelectedSupplier(created)
      setActiveTab('overview')
      setFeedback({ title: 'Đã tạo hồ sơ đối tác', message: `Đối tác ${created.name} (${created.code}) đã được tạo ở trạng thái Bản nháp.` })
      setModal(null)
      navigate(`${basePath}/${created.id}`)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo hồ sơ đối tác.')
    } finally {
      setMutating(false)
    }
  }

  async function handleSaveCapabilities(e: FormEvent) {
    e.preventDefault()
    if (mutating || !supplierDetail) return
    setMutating(true)
    setModalError(null)
    try {
      const updated = await updateSupplierCapabilities({
        supplierId: supplierDetail.id,
        capabilities: selectedCaps,
        revision: supplierDetail.revision,
      })
      setSupplierDetail(updated)
      setFeedback({ title: 'Đã cập nhật năng lực cung ứng', message: `Năng lực của đối tác ${updated.name} đã được lưu.` })
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật năng lực cung ứng.')
    } finally {
      setMutating(false)
    }
  }

  async function handleSupplierTransition(action: 'activate' | 'deactivate') {
    if (mutating || !supplierDetail) return
    setMutating(true)
    setModalError(null)
    try {
      const updated = await transitionSupplierStatus({
        supplierId: supplierDetail.id,
        action,
        revision: supplierDetail.revision,
      })
      setSupplierDetail(updated)
      setFeedback({
        title: action === 'activate' ? 'Đã kích hoạt đối tác' : 'Đã ngừng hoạt động đối tác',
        message: `Trạng thái đối tác ${updated.name} đã được cập nhật.`,
      })
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      const msg = err instanceof CleanCoreApiError ? err.message : 'Không thể chuyển trạng thái đối tác.'
      if (action === 'deactivate') setModalError(msg)
      else setDetailError(msg)
    } finally {
      setMutating(false)
    }
  }

  async function handleCreateContract(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedSupplier) return
    if (!conCode.trim() || !conValidFrom || !conValidTo) {
      setModalError('Vui lòng nhập mã hợp đồng và khoảng thời gian hiệu lực.')
      return
    }
    if (!isContractDurationValid(conValidFrom, conValidTo)) {
      setModalError('Hợp đồng dài hạn phải có ngày kết thúc lớn hơn ngày bắt đầu tối thiểu 3 tháng theo lịch.')
      return
    }
    setMutating(true)
    setModalError(null)
    try {
      const created = await createSupplierContract({
        supplierId: selectedSupplier.id,
        code: conCode,
        validFrom: conValidFrom,
        validTo: conValidTo,
        documentRef: conDocRef,
        terms: conTerms,
      })
      setSelectedContract(created)
      setFeedback({ title: 'Đã tạo hợp đồng nháp', message: `Hợp đồng ${created.code} đã được tạo.` })
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo hợp đồng.')
    } finally {
      setMutating(false)
    }
  }

  async function handleContractAction(contract: SupplierContract, action: 'submit' | 'approve' | 'terminate') {
    if (mutating || !selectedSupplier) return
    setMutating(true)
    setDetailError(null)
    try {
      const updated = await transitionSupplierContract({
        supplierId: selectedSupplier.id,
        contractId: contract.id,
        action,
        revision: contract.revision,
      })
      setFeedback({
        title: action === 'submit' ? 'Đã gửi duyệt hợp đồng' : action === 'approve' ? 'Đã phê duyệt hợp đồng' : 'Đã chấm dứt hợp đồng',
        message: `Hợp đồng ${updated.code}: ${formatContractStatusLabel(updated)}.`,
      })
      setReloadTick(t => t + 1)
    } catch (err) {
      setDetailError(err instanceof CleanCoreApiError ? err.message : 'Không thể thực hiện thao tác trên hợp đồng.')
    } finally {
      setMutating(false)
    }
  }

  async function handleRateDecision(rate: CommercialRate, action: 'approve' | 'reject' | 'retire') {
    if (mutating || !selectedSupplier || !selectedContract) return
    setMutating(true)
    setDetailError(null)
    try {
      await transitionContractRate({
        supplierId: selectedSupplier.id,
        contractId: selectedContract.id,
        rateId: rate.id,
        action,
        revision: rate.revision,
      })
      setFeedback({
        title: 'Đã cập nhật đơn giá thỏa thuận',
        message: action === 'approve' ? 'Đơn giá đã được phê duyệt.' : action === 'reject' ? 'Đơn giá đã bị từ chối.' : 'Đơn giá đã chuyển sang ngừng áp dụng.',
      })
      setReloadTick(t => t + 1)
    } catch (err) {
      setDetailError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật trạng thái đơn giá.')
    } finally {
      setMutating(false)
    }
  }

  async function handleProposeTeam(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedSupplier) return
    const headcount = Number(teamHeadcount)
    const rate = parseExactVnd(teamRateVnd)
    if (!teamContractId || !teamCode.trim() || !teamName.trim() || !Number.isInteger(headcount) || headcount < 1 || rate === null) {
      setModalError('Vui lòng nhập đầy đủ hợp đồng, mã, tên đội, số lượng thành viên và đơn giá theo ngày hợp lệ.')
      return
    }
    setMutating(true)
    setModalError(null)
    try {
      const created = await proposeCrewTeam({
        supplierId: selectedSupplier.id,
        contractId: teamContractId,
        code: teamCode,
        name: teamName,
        teamType,
        headcount,
        contactName: teamContact,
        pricePerDayVnd: rate,
      })
      setFeedback({ title: 'Đã đề xuất gói đội thuê ngoài', message: `Đội ${created.name} (${created.code}) đã được tạo ở trạng thái Chờ duyệt.` })
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể đề xuất gói đội thuê ngoài.')
    } finally {
      setMutating(false)
    }
  }

  async function handleTeamDecision(team: CrewTeamPackage, action: 'approve' | 'retire') {
    if (mutating || !selectedSupplier) return
    setMutating(true)
    setDetailError(null)
    try {
      await transitionCrewTeam({
        supplierId: selectedSupplier.id,
        teamId: team.id,
        action,
        revision: team.revision,
      })
      setFeedback({
        title: action === 'approve' ? 'Đã phê duyệt đội thuê ngoài' : 'Đã ngừng áp dụng đội thuê ngoài',
        message: `Đội ${team.name} đã được cập nhật.`,
      })
      setReloadTick(t => t + 1)
    } catch (err) {
      setDetailError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật trạng thái đội thuê ngoài.')
    } finally {
      setMutating(false)
    }
  }

  const isDetailView = Boolean(routeSupplierId)
  const activeDetail = isDetailView && supplierDetail?.id === routeSupplierId ? supplierDetail : null

  return (
    <div className={styles.stack}>
      {!isDetailView && (
        <>
          <PageHeader
            title={isAsm ? 'Đối tác cung ứng' : 'Hợp đồng và đơn giá'}
            description={
              isAsm
                ? 'Quản lý hồ sơ đối tác, năng lực cung ứng, hợp đồng nháp gửi duyệt và phê duyệt gói đội thuê ngoài.'
                : 'Kiểm soát và phê duyệt hợp đồng đối tác cũng như đơn giá thỏa thuận thương mại theo thẩm quyền tài chính.'
            }
            actions={
              isAsm ? (
                <Button
                  type="button"
                  tone="primary"
                  autoWidth
                  onClick={() => {
                    setSupCode('')
                    setSupName('')
                    setSupKind('SERVICE_ACTIVITY')
                    setSupContactName('')
                    setSupContactEmail('')
                    setSupContactPhone('')
                    setModalError(null)
                    setModal('create-supplier')
                  }}
                >
                  Tạo hồ sơ đối tác
                </Button>
              ) : undefined
            }
          />

          {feedback && (
            <Notice tone="success" title={feedback.title}>
              {feedback.message}
            </Notice>
          )}

          <Panel title="Danh sách đối tác">
            <ListFilters
              label="Tìm đối tác"
              onSubmit={e => {
                e.preventDefault()
                setAppliedQuery(draftQuery)
              }}
              actions={
                <Button type="submit" tone="secondary" autoWidth>
                  Tìm kiếm
                </Button>
              }
            >
              <Field htmlFor="sup-search" label="Tìm theo tên hoặc mã đối tác">
                <input
                  id="sup-search"
                  type="search"
                  placeholder="Nhập tên hoặc mã đối tác…"
                  value={draftQuery}
                  onChange={e => setDraftQuery(e.target.value)}
                />
              </Field>
              <Field htmlFor="sup-use-from" label="Kiểm tra hiệu lực từ ngày">
                <input id="sup-use-from" type="date" value={useFrom} onChange={e => setUseFrom(e.target.value)} />
              </Field>
              <Field htmlFor="sup-use-to" label="Đến ngày">
                <input id="sup-use-to" type="date" value={useTo} onChange={e => setUseTo(e.target.value)} />
              </Field>
            </ListFilters>

            {listError && <Notice tone="error" title="Không thể tải danh sách đối tác">{listError}</Notice>}
            {loading && !suppliersPage && <Loading label="Đang tải danh sách đối tác…" />}
            {!loading && !listError && suppliersPage && suppliersPage.items.length === 0 && (
              <Empty title="Chưa có đối tác cung ứng nào" />
            )}

            {suppliersPage && suppliersPage.items.length > 0 && (
              <DataTable label="Danh sách đối tác" headers={['Đối tác', 'Nhóm cung ứng', 'Trạng thái', '']}>
                {suppliersPage.items.map(sup => (
                  <tr key={sup.id}>
                    <td>
                      <EntityIdentity name={sup.name} code={sup.code} />
                    </td>
                    <td>{SUPPLIER_KIND_LABELS[sup.kind]}</td>
                    <td className={styles.nowrap}>
                      <Badge label={formatCatalogStatusLabel(sup.status)} tone={statusTone(sup.status)} />
                    </td>
                    <td>
                      <div className={styles.actionRow}>
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          onClick={() => {
                            setSelectedSupplier(sup)
                            setSelectedContract(null)
                            navigate(`${basePath}/${sup.id}`)
                          }}
                        >
                          Mở hồ sơ
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </DataTable>
            )}
          </Panel>
        </>
      )}

      {isDetailView && !activeDetail && !detailError && (
        <Panel><Loading label="Đang tải hồ sơ đối tác…" /></Panel>
      )}

      {isDetailView && activeDetail && (
        <>
          <PageHeader
            variant="detail"
            title={`${activeDetail.name} (${activeDetail.code})`}
            description={`${SUPPLIER_KIND_LABELS[activeDetail.kind]} · ${formatCatalogStatusLabel(activeDetail.status)}`}
            breadcrumbItems={[{ label: isAsm ? 'Đối tác cung ứng' : 'Hợp đồng và đơn giá', to: basePath }]}
            meta={<Badge label={formatCatalogStatusLabel(activeDetail.status)} tone={statusTone(activeDetail.status)} />}
            actions={
              <div className={styles.actionRow}>
                <Button type="button" tone="text" size="compact" autoWidth onClick={() => navigate(basePath)}>
                  Quay lại danh sách
                </Button>
                {isAsm && (
                  <>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setSelectedCaps([...activeDetail.capabilities])
                        setModalError(null)
                        setModal('capabilities')
                      }}
                    >
                      Năng lực cung ứng
                    </Button>
                    {activeDetail.status !== 'ACTIVE' ? (
                      <Button type="button" tone="primary" size="compact" autoWidth disabled={mutating} onClick={() => handleSupplierTransition('activate')}>
                        Kích hoạt đối tác
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        tone="danger"
                        size="compact"
                        autoWidth
                        onClick={() => {
                          setModalError(null)
                          setModal('deactivate-supplier')
                        }}
                      >
                        Ngừng hoạt động
                      </Button>
                    )}
                  </>
                )}
              </div>
            }
          />

          {feedback && (
            <Notice tone="success" title={feedback.title}>
              {feedback.message}
            </Notice>
          )}

          <Panel>
          <div className={styles.stack}>
            {detailError && <Notice tone="error" title="Thao tác chưa hoàn tất">{detailError}</Notice>}

            <div className={styles.tabBar} role="tablist">
              {isAsm && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'overview'}
                  className={`${styles.tabButton} ${activeTab === 'overview' ? styles.tabButtonActive : ''}`.trim()}
                  onClick={() => setActiveTab('overview')}
                >
                  Tổng quan
                </button>
              )}
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'contracts'}
                className={`${styles.tabButton} ${activeTab === 'contracts' ? styles.tabButtonActive : ''}`.trim()}
                onClick={() => setActiveTab('contracts')}
              >
                Hợp đồng ({contracts.length})
              </button>
              {isAsm && (
                <>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'offerings'}
                    className={`${styles.tabButton} ${activeTab === 'offerings' ? styles.tabButtonActive : ''}`.trim()}
                    onClick={() => setActiveTab('offerings')}
                  >
                    Dịch vụ & hoạt động ({offerings.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'teams'}
                    className={`${styles.tabButton} ${activeTab === 'teams' ? styles.tabButtonActive : ''}`.trim()}
                    onClick={() => setActiveTab('teams')}
                  >
                    Đội thuê ngoài ({teams.length})
                  </button>
                </>
              )}
            </div>

            {activeTab === 'overview' && isAsm && supplierDetail && (
              <div className={styles.stack}>
                <div className={styles.formGrid}>
                  <div><strong>Người liên hệ:</strong> {supplierDetail.contactName ?? 'Chưa cập nhật'}</div>
                  <div><strong>Email:</strong> {supplierDetail.contactEmail ?? 'Chưa cập nhật'}</div>
                  <div><strong>Điện thoại:</strong> {supplierDetail.contactPhone ?? 'Chưa cập nhật'}</div>
                </div>
                <div>
                  <strong>Năng lực đã khai báo: </strong>
                  {supplierDetail.capabilities.length === 0
                    ? 'Chưa khai báo (cần tối thiểu 1 năng lực trước khi kích hoạt).'
                    : supplierDetail.capabilities.map(c => CAPABILITY_LABELS[c] ?? c).join(', ')}
                </div>
              </div>
            )}

            {activeTab === 'contracts' && (
              <div className={styles.stack}>
                {isAsm && (
                  <div className={styles.actionRow}>
                    <Button
                      type="button"
                      tone="primary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setConCode('')
                        setConValidFrom('')
                        setConValidTo('')
                        setConDocRef('')
                        setConTerms('')
                        setModalError(null)
                        setModal('create-contract')
                      }}
                    >
                      Tạo hợp đồng nháp
                    </Button>
                  </div>
                )}

                {contracts.length === 0 ? (
                  <Empty title="Đối tác này chưa có hợp đồng nào" />
                ) : (
                  <DataTable label="Danh sách hợp đồng" headers={['Mã hợp đồng', 'Hiệu lực', 'Trạng thái', 'Điều kiện lập kế hoạch', '']}>
                    {contracts.map(c => (
                      <tr key={c.id}>
                        <td className={styles.nowrap}><strong>{c.code}</strong></td>
                        <td className={styles.nowrap}>{c.validFrom} → {c.validTo}</td>
                        <td className={styles.nowrap}>
                          <Badge label={formatContractStatusLabel(c)} tone={statusTone(c.status)} />
                        </td>
                        <td>
                          {c.planningBlockerReason
                            ? c.planningBlockerReason
                            : c.planningEligible === true
                              ? 'Đủ điều kiện trong khoảng ngày chọn'
                              : c.eligible === true
                                ? 'Đang đủ điều kiện hôm nay'
                                : '—'}
                        </td>
                        <td>
                          <div className={styles.actionRow}>
                            <Button
                              type="button"
                              tone={selectedContract?.id === c.id ? 'primary' : 'secondary'}
                              size="compact"
                              autoWidth
                              onClick={() => setSelectedContract(c)}
                            >
                              Đơn giá
                            </Button>
                            {isAsm && c.status === 'DRAFT' && !c.submittedAt && (
                              <Button type="button" tone="secondary" size="compact" autoWidth disabled={mutating} onClick={() => handleContractAction(c, 'submit')}>
                                Gửi duyệt
                              </Button>
                            )}
                            {isFinance && c.status === 'DRAFT' && Boolean(c.submittedAt) && (
                              <Button type="button" tone="primary" size="compact" autoWidth disabled={mutating} onClick={() => handleContractAction(c, 'approve')}>
                                Phê duyệt
                              </Button>
                            )}
                            {isFinance && c.status === 'ACTIVE' && (
                              <Button type="button" tone="danger" size="compact" autoWidth disabled={mutating} onClick={() => handleContractAction(c, 'terminate')}>
                                Chấm dứt
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </DataTable>
                )}

                {selectedContract && (
                  <Panel title={`Đơn giá thỏa thuận — Hợp đồng ${selectedContract.code}`}>
                    {isFinance && selectedContract.status !== 'ACTIVE' && (
                      <div style={{ marginBottom: 12 }}>
                        <Notice tone="warning" title="Điều kiện phê duyệt đơn giá">
                          Hợp đồng hiện ở trạng thái {formatCatalogStatusLabel(selectedContract.status).toLowerCase()}. Vui lòng phê duyệt hợp đồng trước khi phê duyệt các đơn giá đề xuất.
                        </Notice>
                      </div>
                    )}
                    {rates.length === 0 ? (
                      <Empty title="Chưa có đề xuất đơn giá nào cho hợp đồng này" />
                    ) : (
                      <DataTable
                        label="Đơn giá thỏa thuận"
                        headers={['Dịch vụ / Hoạt động', 'Đơn giá thỏa thuận', 'Tỷ lệ hoa hồng', 'Hiệu lực', 'Trạng thái', '']}
                        numericColumns={[1, 2]}
                      >
                        {rates.map(r => {
                          const off = offerings.find(o => o.id === r.offeringId)
                          return (
                            <tr key={r.id}>
                              <td className={styles.nowrap}>
                                {off ? <EntityIdentity name={off.name} code={off.code} /> : 'Dịch vụ thuộc hợp đồng'}
                              </td>
                              <td className={styles.numericCell}><strong>{formatVnd(r.priceVnd)}</strong></td>
                              <td className={styles.numericCell}>{(r.commissionRate * 100).toFixed(2)}%</td>
                              <td className={styles.nowrap}>{r.effectiveFrom} → {r.effectiveTo}</td>
                              <td className={styles.nowrap}>
                                <Badge label={formatCatalogStatusLabel(r.status)} tone={statusTone(r.status)} />
                              </td>
                              <td>
                                {isFinance && (
                                  <div className={styles.actionRow}>
                                    {r.status === 'PROPOSED' && (
                                      <>
                                        <Button
                                          type="button"
                                          tone="primary"
                                          size="compact"
                                          autoWidth
                                          disabled={mutating || selectedContract.status !== 'ACTIVE'}
                                          onClick={() => handleRateDecision(r, 'approve')}
                                        >
                                          Phê duyệt
                                        </Button>
                                        <Button type="button" tone="danger" size="compact" autoWidth disabled={mutating} onClick={() => handleRateDecision(r, 'reject')}>
                                          Từ chối
                                        </Button>
                                      </>
                                    )}
                                    {r.status === 'APPROVED' && (
                                      <Button type="button" tone="secondary" size="compact" autoWidth disabled={mutating} onClick={() => handleRateDecision(r, 'retire')}>
                                        Ngừng áp dụng
                                      </Button>
                                    )}
                                  </div>
                                )}
                              </td>
                            </tr>
                          )
                        })}
                      </DataTable>
                    )}
                  </Panel>
                )}
              </div>
            )}

            {activeTab === 'offerings' && isAsm && (
              offerings.length === 0 ? (
                <Empty title="Đối tác chưa đăng ký dịch vụ hoặc hoạt động nào" />
              ) : (
                <DataTable label="Dịch vụ và hoạt động của đối tác" headers={['Dịch vụ / Hoạt động', 'Loại', 'Vị trí', 'Sức chứa', 'Trạng thái']} numericColumns={[3]}>
                  {offerings.map(o => (
                    <tr key={o.id}>
                      <td className={styles.nowrap}><EntityIdentity name={o.name} code={o.code} /></td>
                      <td className={styles.nowrap}>{o.kind === 'SERVICE' ? 'Dịch vụ' : 'Hoạt động'}</td>
                      <td className={styles.nowrap}>{o.locationType === 'ONBOARD' ? 'Trên tàu' : 'Trên bờ'}</td>
                      <td className={styles.numericCell}>{o.capacity ?? '—'}</td>
                      <td className={styles.nowrap}><Badge label={formatCatalogStatusLabel(o.status)} tone={statusTone(o.status)} /></td>
                    </tr>
                  ))}
                </DataTable>
              )
            )}

            {activeTab === 'teams' && isAsm && (
              <div className={styles.stack}>
                <div className={styles.actionRow}>
                  <Button
                    type="button"
                    tone="primary"
                    size="compact"
                    autoWidth
                    disabled={contracts.length === 0}
                    onClick={() => {
                      setTeamContractId(contracts.find(c => c.status === 'ACTIVE')?.id ?? contracts[0]?.id ?? '')
                      setTeamCode('')
                      setTeamName('')
                      setTeamType('SHIP_CREW')
                      setTeamHeadcount('10')
                      setTeamRateVnd('15000000')
                      setTeamContact('')
                      setModalError(null)
                      setModal('propose-team')
                    }}
                  >
                    Đề xuất gói đội mới
                  </Button>
                </div>
                {teams.length === 0 ? (
                  <Empty title="Chưa có gói đội thuê ngoài nào" />
                ) : (
                  <DataTable
                    label="Đội thuê ngoài"
                    headers={['Gói đội', 'Phân loại', 'Số người tham chiếu', 'Đơn giá / ngày', 'Phiên bản', 'Trạng thái', '']}
                    numericColumns={[2, 3, 4]}
                  >
                    {teams.map(t => (
                      <tr key={t.id}>
                        <td className={styles.nowrap}><EntityIdentity name={t.name} code={t.code} /></td>
                        <td className={styles.nowrap}>{TEAM_TYPE_LABELS[t.teamType]}</td>
                        <td className={styles.numericCell}>{t.headcount}</td>
                        <td className={styles.numericCell}>{t.pricePerDayVnd === null ? 'Không có thông tin giá' : formatVnd(t.pricePerDayVnd)}</td>
                        <td className={styles.numericCell}>v{t.version}</td>
                        <td className={styles.nowrap}><Badge label={formatCatalogStatusLabel(t.status)} tone={statusTone(t.status)} /></td>
                        <td>
                          <div className={styles.actionRow}>
                            {t.status === 'PROPOSED' && (
                              <Button type="button" tone="primary" size="compact" autoWidth disabled={mutating} onClick={() => handleTeamDecision(t, 'approve')}>
                                Phê duyệt
                              </Button>
                            )}
                            {t.status === 'APPROVED' && (
                              <Button type="button" tone="secondary" size="compact" autoWidth disabled={mutating} onClick={() => handleTeamDecision(t, 'retire')}>
                                Ngừng áp dụng
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </DataTable>
                )}
              </div>
            )}
          </div>
        </Panel>
        </>
      )}

      {/* Create Supplier Modal */}
      {modal === 'create-supplier' && (
        <Modal
          title="Tạo hồ sơ đối tác cung ứng"
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-create-supplier-form" tone="primary" autoWidth busy={mutating}>Tạo hồ sơ</Button>
            </div>
          }
        >
          <form id="cc-create-supplier-form" className={styles.formStack} onSubmit={handleCreateSupplier} noValidate>
            {modalError && <Notice tone="error" title="Không thể tạo đối tác">{modalError}</Notice>}
            <div className={styles.formGrid}>
              <Field htmlFor="sup-code" label="Mã đối tác *">
                <input id="sup-code" type="text" value={supCode} onChange={e => setSupCode(e.target.value)} disabled={mutating} />
              </Field>
              <Field htmlFor="sup-kind" label="Nhóm cung ứng *">
                <select id="sup-kind" value={supKind} onChange={e => setSupKind(e.target.value as SupplierKind)} disabled={mutating}>
                  <option value="SERVICE_ACTIVITY">{SUPPLIER_KIND_LABELS.SERVICE_ACTIVITY}</option>
                  <option value="CREW">{SUPPLIER_KIND_LABELS.CREW}</option>
                </select>
              </Field>
            </div>
            <Field htmlFor="sup-name" label="Tên đối tác *">
              <input id="sup-name" type="text" value={supName} onChange={e => setSupName(e.target.value)} disabled={mutating} />
            </Field>
            <Field htmlFor="sup-contact-name" label="Người liên hệ">
              <input id="sup-contact-name" type="text" value={supContactName} onChange={e => setSupContactName(e.target.value)} disabled={mutating} />
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="sup-contact-email" label="Email liên hệ">
                <input id="sup-contact-email" type="email" value={supContactEmail} onChange={e => setSupContactEmail(e.target.value)} disabled={mutating} />
              </Field>
              <Field htmlFor="sup-contact-phone" label="Số điện thoại">
                <input id="sup-contact-phone" type="tel" value={supContactPhone} onChange={e => setSupContactPhone(e.target.value)} disabled={mutating} />
              </Field>
            </div>
          </form>
        </Modal>
      )}

      {/* Capabilities Modal */}
      {modal === 'capabilities' && supplierDetail && (
        <Modal
          title={`Năng lực cung ứng — ${supplierDetail.name}`}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-caps-form" tone="primary" autoWidth busy={mutating}>Lưu năng lực</Button>
            </div>
          }
        >
          <form id="cc-caps-form" className={styles.formStack} onSubmit={handleSaveCapabilities} noValidate>
            {modalError && <Notice tone="error" title="Không thể lưu năng lực">{modalError}</Notice>}
            <div className={styles.checkGrid}>
              {CAPABILITIES_BY_KIND[supplierDetail.kind].map(cap => {
                const checked = selectedCaps.includes(cap)
                return (
                  <label key={cap} className={styles.checkCard}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedCaps(prev =>
                          prev.includes(cap) ? prev.filter(c => c !== cap) : [...prev, cap],
                        )
                      }
                      disabled={mutating}
                    />
                    <span>{CAPABILITY_LABELS[cap]}</span>
                  </label>
                )
              })}
            </div>
          </form>
        </Modal>
      )}

      {/* Deactivate Supplier Warning Modal */}
      {modal === 'deactivate-supplier' && supplierDetail && (
        <Modal
          title={`Ngừng hoạt động đối tác: ${supplierDetail.name}`}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="button" tone="danger" autoWidth busy={mutating} onClick={() => handleSupplierTransition('deactivate')}>
                Xác nhận ngừng hoạt động
              </Button>
            </div>
          }
        >
          <div className={styles.formStack}>
            {modalError && <Notice tone="error" title="Không thể ngừng hoạt động">{modalError}</Notice>}
            <Notice tone="warning" title="Tác động quan trọng">
              Khi ngừng hoạt động đối tác này, các tài khoản đăng nhập liên kết sẽ bị vô hiệu hóa và phiên hoạt động sẽ bị thu hồi. Khi kích hoạt lại đối tác sau này, tài khoản không tự động bật lại.
            </Notice>
          </div>
        </Modal>
      )}

      {/* Create Contract Modal */}
      {modal === 'create-contract' && selectedSupplier && (
        <Modal
          title={`Tạo hợp đồng nháp — ${selectedSupplier.name}`}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-create-contract-form" tone="primary" autoWidth busy={mutating}>Tạo hợp đồng</Button>
            </div>
          }
        >
          <form id="cc-create-contract-form" className={styles.formStack} onSubmit={handleCreateContract} noValidate>
            {modalError && <Notice tone="error" title="Không thể tạo hợp đồng">{modalError}</Notice>}
            <Field htmlFor="con-code" label="Mã hợp đồng *">
              <input id="con-code" type="text" value={conCode} onChange={e => setConCode(e.target.value)} disabled={mutating} />
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="con-from" label="Hiệu lực từ ngày *">
                <input id="con-from" type="date" value={conValidFrom} onChange={e => setConValidFrom(e.target.value)} disabled={mutating} />
              </Field>
              <Field htmlFor="con-to" label="Hiệu lực đến ngày *" hint="Phải lớn hơn ngày bắt đầu trên 3 tháng.">
                <input id="con-to" type="date" value={conValidTo} onChange={e => setConValidTo(e.target.value)} disabled={mutating} />
              </Field>
            </div>
            <Field htmlFor="con-doc" label="Số hiệu văn bản / tham chiếu">
              <input id="con-doc" type="text" value={conDocRef} onChange={e => setConDocRef(e.target.value)} disabled={mutating} />
            </Field>
            <Field htmlFor="con-terms" label="Tóm tắt điều khoản">
              <textarea id="con-terms" rows={3} value={conTerms} onChange={e => setConTerms(e.target.value)} disabled={mutating} />
            </Field>
          </form>
        </Modal>
      )}

      {/* Propose Team Modal */}
      {modal === 'propose-team' && (
        <Modal
          title="Đề xuất gói đội thuê ngoài"
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-propose-team-form" tone="primary" autoWidth busy={mutating}>Gửi đề xuất đội</Button>
            </div>
          }
        >
          <form id="cc-propose-team-form" className={styles.formStack} onSubmit={handleProposeTeam} noValidate>
            {modalError && <Notice tone="error" title="Không thể tạo gói đội">{modalError}</Notice>}
            <Field htmlFor="team-contract" label="Hợp đồng áp dụng *">
              <select id="team-contract" value={teamContractId} onChange={e => setTeamContractId(e.target.value)} disabled={mutating}>
                {contracts.map(c => <option key={c.id} value={c.id}>{c.code} ({c.validFrom} → {c.validTo})</option>)}
              </select>
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="team-code" label="Mã gói đội *">
                <input id="team-code" type="text" value={teamCode} onChange={e => setTeamCode(e.target.value)} disabled={mutating} />
              </Field>
              <Field htmlFor="team-type" label="Loại đội *">
                <select id="team-type" value={teamType} onChange={e => setTeamType(e.target.value as CrewTeamType)} disabled={mutating}>
                  <option value="SHIP_CREW">{TEAM_TYPE_LABELS.SHIP_CREW}</option>
                  <option value="HOUSEKEEPING_CREW">{TEAM_TYPE_LABELS.HOUSEKEEPING_CREW}</option>
                </select>
              </Field>
            </div>
            <Field htmlFor="team-name" label="Tên gói đội *">
              <input id="team-name" type="text" value={teamName} onChange={e => setTeamName(e.target.value)} disabled={mutating} />
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="team-headcount" label="Số người tham chiếu *">
                <input id="team-headcount" type="number" min={1} value={teamHeadcount} onChange={e => setTeamHeadcount(e.target.value)} disabled={mutating} />
              </Field>
              <Field htmlFor="team-rate" label="Đơn giá / ngày (VNĐ) *">
                <input id="team-rate" type="text" value={teamRateVnd} onChange={e => setTeamRateVnd(e.target.value)} disabled={mutating} />
              </Field>
            </div>
            <Field htmlFor="team-contact" label="Đại diện đội">
              <input id="team-contact" type="text" value={teamContact} onChange={e => setTeamContact(e.target.value)} disabled={mutating} />
            </Field>
          </form>
        </Modal>
      )}
    </div>
  )
}
