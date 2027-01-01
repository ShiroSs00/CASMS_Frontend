import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import {
  Badge,
  Button,
  CleanCoreDateInput,
  DataTable,
  Empty,
  EntityIdentity,
  Field,
  HrPagination,
  ListFilters,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
  Tabs,
} from '@/shared/ui'
import { CleanCoreApiError, type CleanCoreOperationalBlocker } from '@/shared/api/clean-core-errors'
import { isCleanCoreUuid, isIncompleteOrInvalidDateSentinel } from '@/shared/lib/clean-core-date-input'
import {
  computeCommissionBreakdownVnd,
  formatDurationHmVi,
  formatVnDateOnly,
  todayVnLocalDate,
} from '@/shared/lib/smart-data-entry'
import {
  CAPABILITIES_BY_KIND,
  CAPABILITY_LABELS,
  createSupplier,
  createSupplierContract,
  editSupplier,
  editSupplierContract,
  formatCatalogStatusLabel,
  formatContractStatusLabel,
  getSupplier,
  isContractDurationValid,
  listAllCatalogPages,
  listAllOfferings,
  listAllSupplierContracts,
  listAllSuppliers,
  listContractRates,
  listCrewTeams,
  listOfferings,
  listSupplierContracts,
  listSuppliers,
  parseExactVnd,
  parsePageIndexParam,
  parsePageSizeParam,
  proposeCrewTeam,
  SUPPLIER_KIND_LABELS,
  TEAM_TYPE_LABELS,
  transitionContractRate,
  transitionCrewTeam,
  transitionSupplierContract,
  transitionSupplierStatus,
  updateSupplierCapabilities,
  validatePlanningWindow,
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
import {
  canSupplierCreateCrewTeam,
  computeMaxVersionByKey,
  formatCatalogBlockerStatusVi,
  formatCatalogPlanningBlockerVi,
  formatRateActivationModeVi,
  formatTeamEligibilityVi,
  getAllowedCrewTeamTypes,
  getContractApproveBlockers,
  getContractSubmitBlockers,
  getRateApproveBlockers,
  isContractProposable,
  isTeamTypeAllowedByCapabilities,
  isValidCatalogCode,
} from './catalog-stage3-helpers'
import styles from './CatalogWorkspace.module.css'

const PAGE_SIZE_OPTIONS = [20, 50] as const
const SUB_PAGE_SIZE = 20
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat('vi-VN').format(amount)} ₫`
}

function statusTone(status: string): 'success' | 'warning' | 'error' | 'neutral' {
  if (status === 'ACTIVE' || status === 'APPROVED' || status === 'PUBLISHED') return 'success'
  if (status === 'PROPOSED' || status === 'DRAFT') return 'warning'
  if (status === 'REJECTED' || status === 'TERMINATED') return 'error'
  return 'neutral'
}

function calendarPeriodBadge(validFrom: string, validTo: string, today: string): { label: string; tone: 'success' | 'warning' | 'neutral' } {
  if (validTo < today) return { label: 'Hết kỳ hiệu lực', tone: 'warning' }
  if (validFrom > today) return { label: 'Chưa đến kỳ hiệu lực', tone: 'neutral' }
  return { label: 'Trong kỳ hiệu lực', tone: 'success' }
}

type DetailNavState = {
  listSearch?: string
  focusedSupplierId?: string
}

type ConfirmActionState =
  | { kind: 'supplier-activate'; supplier: SupplierProfile }
  | { kind: 'supplier-deactivate'; supplier: SupplierProfile }
  | { kind: 'contract'; contract: SupplierContract; action: 'submit' | 'approve' | 'terminate' }
  | { kind: 'rate'; contract: SupplierContract; rate: CommercialRate; action: 'approve' | 'reject' | 'retire' }
  | { kind: 'team'; team: CrewTeamPackage; action: 'approve' | 'retire' }

export function SuppliersWorkspacePage({ mode }: { mode: 'asm' | 'finance' }) {
  const isAsm = mode === 'asm'
  const isFinance = mode === 'finance'
  const basePath = isAsm ? '/asm/suppliers' : '/finance/contracts'
  const { supplierId: rawRouteSupplierId } = useParams<{ supplierId?: string }>()
  const invalidRouteSupplierId = Boolean(rawRouteSupplierId && !isCleanCoreUuid(rawRouteSupplierId))
  const routeSupplierId = invalidRouteSupplierId ? undefined : rawRouteSupplierId
  const navigate = useNavigate()
  const location = useLocation()
  const navState = (location.state ?? null) as DetailNavState | null
  const [searchParams, setSearchParams] = useSearchParams()

  // URL-backed list state
  const appliedQuery = (searchParams.get('q') ?? '').trim()
  const rawKindParam = (searchParams.get('kind') ?? '').trim()
  const appliedKind: SupplierKind | '' =
    rawKindParam === 'SERVICE_ACTIVITY' || rawKindParam === 'CREW' ? rawKindParam : ''
  const rawStatusParam = (searchParams.get('status') ?? '').trim()
  const appliedStatus: 'DRAFT' | 'ACTIVE' | 'INACTIVE' | '' =
    rawStatusParam === 'DRAFT' || rawStatusParam === 'ACTIVE' || rawStatusParam === 'INACTIVE' ? rawStatusParam : ''
  const page = parsePageIndexParam(searchParams.get('page'))
  const pageSize = parsePageSizeParam(searchParams.get('size'), PAGE_SIZE_OPTIONS, 20)

  const [draftQuery, setDraftQuery] = useState(appliedQuery)
  const [reloadTick, setReloadTick] = useState(0)

  const prevAppliedQueryRef = useRef(appliedQuery)
  useEffect(() => {
    if (prevAppliedQueryRef.current !== appliedQuery) {
      prevAppliedQueryRef.current = appliedQuery
      setDraftQuery(appliedQuery)
    }
  }, [appliedQuery])

  // Live debounced search when typing on the supplier list
  useEffect(() => {
    if (routeSupplierId) return
    const trimmed = draftQuery.trim()
    if (trimmed === appliedQuery) return
    const timer = window.setTimeout(() => {
      const next = new URLSearchParams()
      if (trimmed) next.set('q', trimmed)
      if (appliedKind) next.set('kind', appliedKind)
      if (appliedStatus) next.set('status', appliedStatus)
      if (pageSize !== 20) next.set('size', String(pageSize))
      setSearchParams(next, { replace: true })
    }, 300)
    return () => window.clearTimeout(timer)
  }, [draftQuery, appliedQuery, appliedKind, appliedStatus, routeSupplierId, pageSize, setSearchParams])

  // List state
  const detailScopeKey = `${mode}|${routeSupplierId ?? ''}`
  const listKey = `${mode}|${appliedQuery}|${appliedKind}|${appliedStatus}|${page}|${pageSize}|${reloadTick}`
  const [suppliersPage, setSuppliersPage] = useState<CatalogPage<SupplierProfile> | null>(null)
  const [settledListKey, setSettledListKey] = useState('')
  const [listError, setListError] = useState<string | null>(null)
  const [feedbackState, setFeedbackState] = useState<{ scope: string; value: { title: string; message: string } | null }>({
    scope: '',
    value: null,
  })
  const feedback = feedbackState.scope === detailScopeKey ? feedbackState.value : null
  const setFeedback = (value: { title: string; message: string } | null, scopeOverride?: string) =>
    setFeedbackState({ scope: scopeOverride ?? detailScopeKey, value })
  const listSeqRef = useRef(0)

  // Detail state — keyed by ownerKey so switching supplier/contract has zero stale frames
  const [headerState, setHeaderState] = useState<{ key: string; detail: SupplierProfile | null; error: string | null }>({
    key: '',
    detail: null,
    error: null,
  })
  const [activeTabState, setActiveTabState] = useState<{ scope: string; tab: 'overview' | 'contracts' | 'offerings' | 'teams' }>({
    scope: '',
    tab: isFinance ? 'contracts' : 'overview',
  })
  const activeTab = activeTabState.scope === detailScopeKey ? activeTabState.tab : (isFinance ? 'contracts' : 'overview')
  const setActiveTab = (tab: 'overview' | 'contracts' | 'offerings' | 'teams') =>
    setActiveTabState({ scope: detailScopeKey, tab })

  // Commercial validity window (Detail: Contracts, Rates, Crew Teams)
  const [windowState, setWindowState] = useState<{
    scope: string
    draftFrom: string
    draftTo: string
    appliedFrom: string
    appliedTo: string
    fieldError: { field: 'from' | 'to'; message: string } | null
  }>({
    scope: '',
    draftFrom: '',
    draftTo: '',
    appliedFrom: '',
    appliedTo: '',
    fieldError: null,
  })
  const activeWindow =
    windowState.scope === detailScopeKey
      ? windowState
      : { scope: detailScopeKey, draftFrom: '', draftTo: '', appliedFrom: '', appliedTo: '', fieldError: null }
  const draftUseFrom = activeWindow.draftFrom
  const draftUseTo = activeWindow.draftTo
  const appliedUseFrom = activeWindow.appliedFrom
  const appliedUseTo = activeWindow.appliedTo
  const windowFieldError = activeWindow.fieldError

  // Independent paginated sub-sections
  const [contractsPageIdxState, setContractsPageIdxState] = useState<{ scope: string; idx: number }>({ scope: '', idx: 0 })
  const contractsPageIdx = contractsPageIdxState.scope === detailScopeKey ? contractsPageIdxState.idx : 0
  const setContractsPageIdx = (idx: number) => setContractsPageIdxState({ scope: detailScopeKey, idx })
  const [contractsTick, setContractsTick] = useState(0)
  const [contractsState, setContractsState] = useState<{ key: string; page: CatalogPage<SupplierContract> | null; error: string | null }>({
    key: '',
    page: null,
    error: null,
  })

  const [selectedContractState, setSelectedContractState] = useState<{ scope: string; contract: SupplierContract | null }>({
    scope: '',
    contract: null,
  })
  const selectedContract = selectedContractState.scope === detailScopeKey ? selectedContractState.contract : null
  const setSelectedContract = (contract: SupplierContract | null) =>
    setSelectedContractState({ scope: detailScopeKey, contract })

  const [ratesPageIdxState, setRatesPageIdxState] = useState<{ scope: string; idx: number }>({ scope: '', idx: 0 })
  const ratesPageIdx = ratesPageIdxState.scope === detailScopeKey ? ratesPageIdxState.idx : 0
  const setRatesPageIdx = (idx: number) => setRatesPageIdxState({ scope: detailScopeKey, idx })
  const [ratesTick, setRatesTick] = useState(0)
  const [ratesState, setRatesState] = useState<{ key: string; page: CatalogPage<CommercialRate> | null; error: string | null }>({
    key: '',
    page: null,
    error: null,
  })

  const [offeringsPageIdxState, setOfferingsPageIdxState] = useState<{ scope: string; idx: number }>({ scope: '', idx: 0 })
  const offeringsPageIdx = offeringsPageIdxState.scope === detailScopeKey ? offeringsPageIdxState.idx : 0
  const setOfferingsPageIdx = (idx: number) => setOfferingsPageIdxState({ scope: detailScopeKey, idx })
  const [offeringsTick, setOfferingsTick] = useState(0)
  const [offeringsState, setOfferingsState] = useState<{ key: string; page: CatalogPage<CatalogOffering> | null; error: string | null }>({
    key: '',
    page: null,
    error: null,
  })
  const [offeringLookupState, setOfferingLookupState] = useState<{ scope: string; map: ReadonlyMap<string, CatalogOffering> }>({
    scope: '',
    map: new Map(),
  })
  const offeringLookup = offeringLookupState.scope === detailScopeKey ? offeringLookupState.map : new Map<string, CatalogOffering>()

  const [teamsPageIdxState, setTeamsPageIdxState] = useState<{ scope: string; idx: number }>({ scope: '', idx: 0 })
  const teamsPageIdx = teamsPageIdxState.scope === detailScopeKey ? teamsPageIdxState.idx : 0
  const setTeamsPageIdx = (idx: number) => setTeamsPageIdxState({ scope: detailScopeKey, idx })
  const [teamsTick, setTeamsTick] = useState(0)
  const [teamsState, setTeamsState] = useState<{ key: string; page: CatalogPage<CrewTeamPackage> | null; error: string | null }>({
    key: '',
    page: null,
    error: null,
  })
  const [teamMaxVersionState, setTeamMaxVersionState] = useState<{ scope: string; map: ReadonlyMap<string, number> }>({
    scope: '',
    map: new Map(),
  })
  const teamMaxVersionByCode = teamMaxVersionState.scope === detailScopeKey ? teamMaxVersionState.map : new Map<string, number>()

  const [actionErrorState, setActionErrorState] = useState<{ scope: string; message: string | null }>({ scope: '', message: null })
  const actionError = actionErrorState.scope === detailScopeKey ? actionErrorState.message : null
  const setActionError = (message: string | null) => setActionErrorState({ scope: detailScopeKey, message })

  // Modals & synchronous submission lock (prevents double-click duplicate mutations)
  const [modal, setModal] = useState<'create-supplier' | 'edit-supplier' | 'capabilities' | 'create-contract' | 'edit-contract' | 'propose-team' | null>(null)
  const [confirmAction, setConfirmAction] = useState<ConfirmActionState | null>(null)
  const [confirmBlockers, setConfirmBlockers] = useState<readonly CleanCoreOperationalBlocker[]>([])
  const [mutating, setMutating] = useState(false)
  const mutatingRef = useRef(false)
  const contractsSectionRef = useRef<HTMLDivElement | null>(null)
  const ratesSectionRef = useRef<HTMLDivElement | null>(null)
  const [modalError, setModalError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string | undefined>>({})
  const [allContractsForModal, setAllContractsForModal] = useState<readonly SupplierContract[]>([])
  const [modalContractsLoading, setModalContractsLoading] = useState(false)
  const [editingContract, setEditingContract] = useState<SupplierContract | null>(null)
  const [teamPredecessor, setTeamPredecessor] = useState<CrewTeamPackage | null>(null)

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
  const [conSignedOn, setConSignedOn] = useState('')
  const [conDocRef, setConDocRef] = useState('')
  const [conTerms, setConTerms] = useState('')

  // Team form (zero unsafe financial/headcount defaults)
  const [teamContractId, setTeamContractId] = useState('')
  const [teamCode, setTeamCode] = useState('')
  const [teamName, setTeamName] = useState('')
  const [teamType, setTeamType] = useState<CrewTeamType>('SHIP_CREW')
  const [teamHeadcount, setTeamHeadcount] = useState('')
  const [teamRateVnd, setTeamRateVnd] = useState('')
  const [teamContact, setTeamContact] = useState('')

  const headerSeqRef = useRef(0)
  const contractsSeqRef = useRef(0)
  const ratesSeqRef = useRef(0)
  const offeringsSeqRef = useRef(0)
  const teamsSeqRef = useRef(0)
  const modalContractsAbortRef = useRef<AbortController | null>(null)
  const modalContractsSeqRef = useRef(0)

  useEffect(() => {
    return () => {
      modalContractsAbortRef.current?.abort()
    }
  }, [])

  const isDetailView = Boolean(routeSupplierId)
  const listLoading = settledListKey !== listKey
  const vnToday = todayVnLocalDate()

  function updateListUrl(
    nextQ: string,
    nextPage: number,
    nextSize: number = pageSize,
    nextKind: SupplierKind | '' = appliedKind,
    nextStatus: 'DRAFT' | 'ACTIVE' | 'INACTIVE' | '' = appliedStatus,
  ) {
    const next = new URLSearchParams()
    const trimmed = nextQ.trim()
    if (trimmed) next.set('q', trimmed)
    if (nextKind) next.set('kind', nextKind)
    if (nextStatus) next.set('status', nextStatus)
    if (nextPage > 0) next.set('page', String(nextPage + 1))
    if (nextSize !== 20) next.set('size', String(nextSize))
    setSearchParams(next, { replace: false })
  }

  // Fetch suppliers list
  useEffect(() => {
    if (isDetailView || invalidRouteSupplierId) return
    const controller = new AbortController()
    const seq = ++listSeqRef.current
    // BE-G6-01 (PR #157–158): Forward status & kind (SERVICE_ACTIVITY / CREW) directly server-side;
    // keep graceful fallback only if an older server build returns 400 INVALID_SUPPLIER_KIND.
    const loadPromise: Promise<CatalogPage<SupplierProfile>> = listSuppliers({
      q: appliedQuery,
      status: appliedStatus || undefined,
      kind: appliedKind || undefined,
      page,
      size: pageSize,
      signal: controller.signal,
    }).catch(err => {
      if (
        appliedKind === 'SERVICE_ACTIVITY'
        && err instanceof CleanCoreApiError
        && err.status === 400
        && err.code === 'INVALID_SUPPLIER_KIND'
      ) {
        return listAllSuppliers({
          q: appliedQuery || undefined,
          status: appliedStatus || undefined,
          signal: controller.signal,
        }).then(all => {
          const filtered = all.filter(sup => sup.kind === 'SERVICE_ACTIVITY')
          const total = filtered.length
          const maxPage = Math.max(0, Math.ceil(total / pageSize) - 1)
          const safePage = Math.min(page, maxPage)
          const start = safePage * pageSize
          return {
            items: filtered.slice(start, start + pageSize),
            total,
            page: safePage,
            size: pageSize,
          }
        })
      }
      throw err
    })

    loadPromise
      .then(res => {
        if (controller.signal.aborted || seq !== listSeqRef.current) return
        setSuppliersPage(res)
        setListError(null)
        setSettledListKey(listKey)
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== listSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setSuppliersPage(null)
        setListError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách đối tác.')
        setSettledListKey(listKey)
      })
    return () => controller.abort()
  }, [isDetailView, invalidRouteSupplierId, appliedQuery, appliedKind, appliedStatus, page, pageSize, listKey])

  // Restore focus on return to list
  useEffect(() => {
    if (isDetailView || listLoading || !navState?.focusedSupplierId) return
    const targetBtn = document.querySelector<HTMLButtonElement>(
      `[data-supplier-open-id="${navState.focusedSupplierId}"]`,
    )
    if (targetBtn) {
      window.requestAnimationFrame(() => targetBtn.focus())
    }
  }, [isDetailView, listLoading, navState?.focusedSupplierId])

  const headerReqKey = routeSupplierId ? `${routeSupplierId}|${reloadTick}` : ''
  const headerLoading = Boolean(headerReqKey && headerState.key !== headerReqKey)
  const supplierDetail = headerState.key === headerReqKey ? headerState.detail : null
  const headerError = headerState.key === headerReqKey ? headerState.error : null

  // 1) Load supplier header directly via GET /suppliers/{id} (ASM & Finance)
  useEffect(() => {
    if (!routeSupplierId || !headerReqKey) return
    const controller = new AbortController()
    const seq = ++headerSeqRef.current
    getSupplier({ supplierId: routeSupplierId, signal: controller.signal })
      .then(detail => {
        if (controller.signal.aborted || seq !== headerSeqRef.current) return
        setHeaderState({ key: headerReqKey, detail, error: null })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== headerSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setHeaderState({
          key: headerReqKey,
          detail: null,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải hồ sơ đối tác.',
        })
      })
    return () => controller.abort()
  }, [routeSupplierId, headerReqKey])

  const contractsReqKey = routeSupplierId
    ? `${routeSupplierId}|${appliedUseFrom}|${appliedUseTo}|${contractsPageIdx}|${contractsTick}|${reloadTick}`
    : ''
  const contractsLoading = Boolean(contractsReqKey && contractsState.key !== contractsReqKey)
  const contractsPage = contractsState.key === contractsReqKey ? contractsState.page : null
  const contractsError = contractsState.key === contractsReqKey ? contractsState.error : null

  // 2) Load contracts independently
  useEffect(() => {
    if (!routeSupplierId || !contractsReqKey) return
    const controller = new AbortController()
    const seq = ++contractsSeqRef.current
    const dateRange = appliedUseFrom && appliedUseTo ? { useFrom: appliedUseFrom, useTo: appliedUseTo } : {}
    listSupplierContracts({
      supplierId: routeSupplierId,
      ...dateRange,
      page: contractsPageIdx,
      size: SUB_PAGE_SIZE,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted || seq !== contractsSeqRef.current) return
        setContractsState({ key: contractsReqKey, page: res, error: null })
        setSelectedContractState(prev => {
          if (prev.scope === detailScopeKey && prev.contract && prev.contract.supplierId === routeSupplierId) {
            const refreshed = res.items.find(c => c.id === prev.contract?.id)
            return { scope: detailScopeKey, contract: refreshed ?? prev.contract }
          }
          return { scope: detailScopeKey, contract: res.items[0] ?? null }
        })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== contractsSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setContractsState({
          key: contractsReqKey,
          page: null,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách hợp đồng.',
        })
      })
    return () => controller.abort()
  }, [routeSupplierId, detailScopeKey, appliedUseFrom, appliedUseTo, contractsPageIdx, contractsReqKey])

  const ratesReqKey =
    routeSupplierId && selectedContract && selectedContract.supplierId === routeSupplierId
      ? `${routeSupplierId}|${selectedContract.id}|${appliedUseFrom}|${appliedUseTo}|${ratesPageIdx}|${ratesTick}|${reloadTick}`
      : ''
  const ratesLoading = Boolean(ratesReqKey && ratesState.key !== ratesReqKey)
  const ratesPage = ratesState.key === ratesReqKey ? ratesState.page : null
  const ratesError = ratesState.key === ratesReqKey ? ratesState.error : null

  // 3) Load commercial rates independently
  useEffect(() => {
    if (!routeSupplierId || !selectedContract || selectedContract.supplierId !== routeSupplierId || !ratesReqKey) {
      return
    }
    const controller = new AbortController()
    const seq = ++ratesSeqRef.current
    const dateRange = appliedUseFrom && appliedUseTo ? { useFrom: appliedUseFrom, useTo: appliedUseTo } : {}

    listContractRates({
      supplierId: routeSupplierId,
      contractId: selectedContract.id,
      ...dateRange,
      page: ratesPageIdx,
      size: SUB_PAGE_SIZE,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted || seq !== ratesSeqRef.current) return
        setRatesState({ key: ratesReqKey, page: res, error: null })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== ratesSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setRatesState({
          key: ratesReqKey,
          page: null,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách đơn giá thỏa thuận.',
        })
      })
    return () => controller.abort()
  }, [routeSupplierId, selectedContract, appliedUseFrom, appliedUseTo, ratesPageIdx, ratesReqKey])

  const offeringsReqKey = routeSupplierId
    ? `${routeSupplierId}|${offeringsPageIdx}|${offeringsTick}|${reloadTick}`
    : ''
  const offeringsLoading = Boolean(offeringsReqKey && offeringsState.key !== offeringsReqKey)
  const offeringsPage = offeringsState.key === offeringsReqKey ? offeringsState.page : null
  const offeringsError = offeringsState.key === offeringsReqKey ? offeringsState.error : null

  // 4) Load supplier offerings independently (Finance mode loads full offering lookup so rates for offerings #21+ resolve names)
  useEffect(() => {
    if (!routeSupplierId || !offeringsReqKey) return
    const controller = new AbortController()
    const seq = ++offeringsSeqRef.current
    if (isFinance) {
      listAllOfferings({ scope: routeSupplierId, signal: controller.signal })
        .then(allItems => {
          if (controller.signal.aborted || seq !== offeringsSeqRef.current) return
          const map = new Map<string, CatalogOffering>()
          for (const item of allItems) map.set(item.id, item)
          setOfferingLookupState({ scope: detailScopeKey, map })
          setOfferingsState({
            key: offeringsReqKey,
            page: { items: allItems.slice(0, SUB_PAGE_SIZE), total: allItems.length, page: 0, size: SUB_PAGE_SIZE },
            error: null,
          })
        })
        .catch(err => {
          if (controller.signal.aborted || seq !== offeringsSeqRef.current) return
          if (err instanceof CleanCoreApiError && err.kind === 'abort') return
          setOfferingsState({
            key: offeringsReqKey,
            page: null,
            error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách dịch vụ và hoạt động.',
          })
        })
      return () => controller.abort()
    }
    listOfferings({
      scope: routeSupplierId,
      page: offeringsPageIdx,
      size: SUB_PAGE_SIZE,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted || seq !== offeringsSeqRef.current) return
        setOfferingsState({ key: offeringsReqKey, page: res, error: null })
        setOfferingLookupState(prev => {
          const base = prev.scope === detailScopeKey ? prev.map : new Map<string, CatalogOffering>()
          const next = new Map(base)
          for (const item of res.items) next.set(item.id, item)
          return { scope: detailScopeKey, map: next }
        })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== offeringsSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setOfferingsState({
          key: offeringsReqKey,
          page: null,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách dịch vụ và hoạt động.',
        })
      })
    return () => controller.abort()
  }, [routeSupplierId, detailScopeKey, isFinance, offeringsPageIdx, offeringsReqKey])

  // GĐ3-R2-P1-01: Populate complete offering name lookup in ASM mode when supplier has >20 offerings
  useEffect(() => {
    if (!routeSupplierId || isFinance || !offeringsPage || offeringsPage.total <= offeringsPage.items.length) return
    const controller = new AbortController()
    listAllOfferings({ scope: routeSupplierId, signal: controller.signal })
      .then(allItems => {
        if (controller.signal.aborted) return
        const map = new Map<string, CatalogOffering>()
        for (const item of allItems) map.set(item.id, item)
        setOfferingLookupState({ scope: detailScopeKey, map })
      })
      .catch(() => {
        // Keep partial page lookup if background prefetch fails
      })
    return () => controller.abort()
  }, [routeSupplierId, detailScopeKey, isFinance, offeringsPage])

  const teamsReqKey = routeSupplierId && isAsm
    ? `${routeSupplierId}|${appliedUseFrom}|${appliedUseTo}|${teamsPageIdx}|${teamsTick}|${reloadTick}`
    : ''
  const teamsLoading = Boolean(teamsReqKey && teamsState.key !== teamsReqKey)
  const teamsPage = teamsState.key === teamsReqKey ? teamsState.page : null
  const teamsError = teamsState.key === teamsReqKey ? teamsState.error : null

  // 5) Load crew teams independently for ASM
  useEffect(() => {
    if (!routeSupplierId || !isAsm || !teamsReqKey) return
    const controller = new AbortController()
    const seq = ++teamsSeqRef.current
    const dateRange = appliedUseFrom && appliedUseTo ? { useFrom: appliedUseFrom, useTo: appliedUseTo } : {}
    listCrewTeams({
      supplierId: routeSupplierId,
      ...dateRange,
      page: teamsPageIdx,
      size: SUB_PAGE_SIZE,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted || seq !== teamsSeqRef.current) return
        setTeamsState({ key: teamsReqKey, page: res, error: null })
        if (res.total <= res.items.length) {
          setTeamMaxVersionState({
            scope: detailScopeKey,
            map: computeMaxVersionByKey(res.items, t => t.code.toUpperCase(), t => t.version),
          })
        }
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== teamsSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setTeamsState({
          key: teamsReqKey,
          page: null,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách đội thuê ngoài.',
        })
      })
    return () => controller.abort()
  }, [routeSupplierId, detailScopeKey, isAsm, appliedUseFrom, appliedUseTo, teamsPageIdx, teamsReqKey])

  // GĐ3-R2-P1-02: Cross-page max version resolution when crew teams exceed a single page (BE orders by UUID id)
  useEffect(() => {
    if (!routeSupplierId || !isAsm || !teamsPage || teamsPage.total <= teamsPage.items.length || teamsPage.total > 500) return
    const controller = new AbortController()
    listAllCatalogPages(
      (p, s, sig) => listCrewTeams({ supplierId: routeSupplierId, page: p, size: s, signal: sig }),
      { pageSize: 100, maxPages: 6, signal: controller.signal, codePrefix: 'ASM_TEAMS_MAXVER', entityLabel: 'đội thuê ngoài' },
    )
      .then(allTeams => {
        if (controller.signal.aborted) return
        setTeamMaxVersionState({
          scope: detailScopeKey,
          map: computeMaxVersionByKey(allTeams, t => t.code.toUpperCase(), t => t.version),
        })
      })
      .catch(() => {
        // Fallback to current page max versions
      })
    return () => controller.abort()
  }, [routeSupplierId, detailScopeKey, isAsm, teamsPage])

  function closeModal() {
    if (!mutatingRef.current) {
      modalContractsAbortRef.current?.abort()
      setModal(null)
      setConfirmAction(null)
      setConfirmBlockers([])
      setEditingContract(null)
      setTeamPredecessor(null)
      setModalError(null)
      setFieldErrors({})
    }
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault()
    const trimmed = draftQuery.trim()
    if (!trimmed && !appliedQuery) {
      setDraftQuery('')
      return
    }
    setDraftQuery(trimmed)
    updateListUrl(trimmed, 0, pageSize)
  }

  function handleResetListFilters() {
    setDraftQuery('')
    updateListUrl('', 0, 20, '', '')
  }

  function handleApplyWindow(e: FormEvent) {
    e.preventDefault()
    const check = validatePlanningWindow(draftUseFrom, draftUseTo)
    if (!check.valid) {
      setWindowState({
        ...activeWindow,
        fieldError: { field: check.field, message: check.error },
      })
      return
    }
    setWindowState({
      scope: detailScopeKey,
      draftFrom: check.useFrom,
      draftTo: check.useTo,
      appliedFrom: check.useFrom,
      appliedTo: check.useTo,
      fieldError: null,
    })
    setContractsPageIdx(0)
    setRatesPageIdx(0)
    setTeamsPageIdx(0)
  }

  function handleClearWindow() {
    setWindowState({
      scope: detailScopeKey,
      draftFrom: '',
      draftTo: '',
      appliedFrom: '',
      appliedTo: '',
      fieldError: null,
    })
    setContractsPageIdx(0)
    setRatesPageIdx(0)
    setTeamsPageIdx(0)
  }

  function handleBackToList() {
    const backTarget = navState?.listSearch ? `${basePath}?${navState.listSearch}` : basePath
    navigate(backTarget, {
      state: { focusedSupplierId: routeSupplierId },
    })
  }

  function validateSupplierForm(isEdit: boolean): boolean {
    const errs: Record<string, string | undefined> = {}
    if (!isEdit) {
      if (!supCode.trim()) errs.supCode = 'Vui lòng nhập mã đối tác.'
      else if (!isValidCatalogCode(supCode)) {
        errs.supCode = 'Mã đối tác bắt đầu bằng chữ/số, gồm A–Z, 0–9, _, ., - (tối đa 60 ký tự).'
      }
    }
    if (!supName.trim()) errs.supName = 'Vui lòng nhập tên đối tác.'
    else if (supName.trim().length > 200) errs.supName = 'Tên đối tác không vượt quá 200 ký tự.'
    if (supContactName.trim().length > 200) errs.supContactName = 'Tên người liên hệ không vượt quá 200 ký tự.'
    if (supContactEmail.trim() && (supContactEmail.trim().length > 254 || !EMAIL_RE.test(supContactEmail.trim()))) {
      errs.supContactEmail = 'Địa chỉ email liên hệ không đúng định dạng (ví dụ: lienhe@doitac.vn, tối đa 254 ký tự).'
    }
    const trimmedPhone = supContactPhone.trim()
    if (trimmedPhone) {
      const digitsOnly = trimmedPhone.replace(/\D/g, '')
      if (trimmedPhone.length > 50) {
        errs.supContactPhone = 'Số điện thoại không vượt quá 50 ký tự.'
      } else if (!/^\+?[0-9][0-9\s\-().]{6,24}$/.test(trimmedPhone) || digitsOnly.length < 8 || digitsOnly.length > 15) {
        errs.supContactPhone = 'Số điện thoại không hợp lệ (cần 8–15 chữ số, ví dụ: 0901 234 567 hoặc +84 901 234 567).'
      }
    }
    setFieldErrors(errs)
    return Object.keys(errs).length === 0
  }

  async function openProposeTeamModal(predecessor?: CrewTeamPackage) {
    if (!routeSupplierId) return
    modalContractsAbortRef.current?.abort()
    const controller = new AbortController()
    modalContractsAbortRef.current = controller
    const seq = ++modalContractsSeqRef.current
    const allowedTypes = activeDetail ? getAllowedCrewTeamTypes(activeDetail) : []
    const defaultTeamType: CrewTeamType = predecessor
      ? predecessor.teamType
      : (allowedTypes[0] ?? 'SHIP_CREW')
    setTeamPredecessor(predecessor ?? null)
    setTeamCode(predecessor ? predecessor.code : '')
    setTeamName(predecessor ? predecessor.name : '')
    setTeamType(defaultTeamType)
    setTeamHeadcount(predecessor ? String(predecessor.headcount) : '')
    setTeamRateVnd(predecessor?.pricePerDayVnd != null ? String(predecessor.pricePerDayVnd) : '')
    setTeamContact(predecessor?.contactName ?? '')
    setTeamContractId(predecessor ? predecessor.contractId : '')
    setFieldErrors({})
    setModalError(null)
    setModal('propose-team')
    setModalContractsLoading(true)
    try {
      const allContracts = await listAllSupplierContracts({ supplierId: routeSupplierId, signal: controller.signal })
      if (controller.signal.aborted || seq !== modalContractsSeqRef.current) return
      setAllContractsForModal(allContracts)
      const proposable = allContracts.filter(c => isContractProposable(c, vnToday))
      if (predecessor) {
        const predValid = proposable.some(c => c.id === predecessor.contractId)
        setTeamContractId(predValid ? predecessor.contractId : (proposable.length === 1 ? proposable[0].id : ''))
      } else {
        setTeamContractId(proposable.length === 1 ? proposable[0].id : '')
      }
    } catch (err) {
      if (controller.signal.aborted || seq !== modalContractsSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      setAllContractsForModal([])
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải đầy đủ danh sách hợp đồng.')
    } finally {
      if (!controller.signal.aborted && seq === modalContractsSeqRef.current) {
        setModalContractsLoading(false)
      }
    }
  }

  async function handleCreateSupplier(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current) return
    if (!validateSupplierForm(false)) return
    mutatingRef.current = true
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
      setActiveTab('overview')
      setFeedback(
        { title: 'Đã tạo hồ sơ đối tác', message: `Đối tác ${created.name} (${created.code}) đã được tạo ở trạng thái Bản nháp.` },
        `${mode}|${created.id}`,
      )
      setModal(null)
      navigate(`${basePath}/${created.id}`, {
        state: { listSearch: searchParams.toString(), focusedSupplierId: created.id },
      })
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo hồ sơ đối tác.')
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleEditSupplier(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current || !supplierDetail || supplierDetail.id !== routeSupplierId) return
    if (!validateSupplierForm(true)) return
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      const updated = await editSupplier({
        supplierId: supplierDetail.id,
        name: supName,
        kind: supKind,
        contactName: supContactName,
        contactEmail: supContactEmail,
        contactPhone: supContactPhone,
        revision: supplierDetail.revision,
      })
      const mergedUpdated = updated.capabilities.length > 0
        ? updated
        : { ...updated, capabilities: supplierDetail.capabilities }
      setHeaderState({ key: headerReqKey, detail: mergedUpdated, error: null })
      setFeedback({ title: 'Đã cập nhật hồ sơ đối tác', message: `Thông tin đối tác ${updated.name} (${updated.code}) đã được lưu.` })
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.code) {
        setModalError(err.message)
      } else if (err instanceof CleanCoreApiError && err.status === 409) {
        setModalError('Hồ sơ đối tác vừa được cập nhật từ phiên khác. Vui lòng tải lại trước khi lưu để tránh ghi đè.')
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật hồ sơ đối tác.')
      }
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleSaveCapabilities(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current || !supplierDetail || supplierDetail.id !== routeSupplierId) return
    if (supplierDetail.status === 'ACTIVE' && selectedCaps.length === 0) {
      setModalError('Đối tác đang hoạt động cần giữ tối thiểu 1 năng lực cung ứng.')
      return
    }
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      const updated = await updateSupplierCapabilities({
        supplierId: supplierDetail.id,
        capabilities: selectedCaps,
        revision: supplierDetail.revision,
      })
      setHeaderState({ key: headerReqKey, detail: updated, error: null })
      setFeedback({ title: 'Đã cập nhật năng lực cung ứng', message: `Năng lực của đối tác ${updated.name} đã được lưu.` })
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      const removedAny = supplierDetail.capabilities.some(c => !selectedCaps.includes(c))
      if (err instanceof CleanCoreApiError && err.code) {
        setModalError(err.message)
      } else if (err instanceof CleanCoreApiError && err.status === 409) {
        setModalError(
          removedAny
            ? 'Không thể gỡ năng lực đang được sử dụng bởi dịch vụ/hoạt động hoặc gói đội chưa ngừng áp dụng, hoặc hồ sơ vừa thay đổi từ phiên khác.'
            : 'Hồ sơ đối tác vừa thay đổi từ phiên khác. Vui lòng tải lại trước khi lưu năng lực.',
        )
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật năng lực cung ứng.')
      }
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleCreateContract(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current || !supplierDetail || supplierDetail.id !== routeSupplierId) return
    const errs: Record<string, string | undefined> = {}
    if (!conCode.trim()) errs.conCode = 'Vui lòng nhập mã hợp đồng.'
    else if (!isValidCatalogCode(conCode)) {
      errs.conCode = 'Mã hợp đồng bắt đầu bằng chữ/số, gồm A–Z, 0–9, _, ., - (tối đa 60 ký tự).'
    }
    if (!conValidFrom) errs.conValidFrom = 'Vui lòng chọn ngày bắt đầu hiệu lực.'
    else if (isIncompleteOrInvalidDateSentinel(conValidFrom)) errs.conValidFrom = 'Ngày bắt đầu hiệu lực chưa hợp lệ (định dạng dd/MM/yyyy).'
    if (!conValidTo) errs.conValidTo = 'Vui lòng chọn ngày kết thúc hiệu lực.'
    else if (isIncompleteOrInvalidDateSentinel(conValidTo)) errs.conValidTo = 'Ngày kết thúc hiệu lực chưa hợp lệ (định dạng dd/MM/yyyy).'
    else if (conValidFrom && !isIncompleteOrInvalidDateSentinel(conValidFrom) && conValidTo < conValidFrom) errs.conValidTo = 'Ngày kết thúc không được trước ngày bắt đầu.'
    else if (conValidFrom && !isIncompleteOrInvalidDateSentinel(conValidFrom) && !isContractDurationValid(conValidFrom, conValidTo)) {
      errs.conValidTo = 'Hợp đồng dài hạn phải có ngày kết thúc lớn hơn ngày bắt đầu tối thiểu 3 tháng theo lịch.'
    }
    if (isIncompleteOrInvalidDateSentinel(conSignedOn)) {
      errs.conSignedOn = 'Ngày ký kết chưa hợp lệ (định dạng dd/MM/yyyy).'
    }
    if (conDocRef.trim().length > 2000) errs.conDocRef = 'Số hiệu văn bản không vượt quá 2.000 ký tự.'
    if (conTerms.trim().length > 20000) errs.conTerms = 'Tóm tắt điều khoản không vượt quá 20.000 ký tự.'
    setFieldErrors(errs)
    if (Object.keys(errs).length > 0) return

    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      const created = await createSupplierContract({
        supplierId: supplierDetail.id,
        code: conCode,
        validFrom: conValidFrom,
        validTo: conValidTo,
        signedOn: conSignedOn || undefined,
        documentRef: conDocRef,
        terms: conTerms,
      })
      setSelectedContract(created)
      setRatesPageIdx(0)
      setFeedback({ title: 'Đã tạo hợp đồng nháp', message: `Hợp đồng ${created.code} đã được tạo.` })
      setModal(null)
      setContractsTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo hợp đồng.')
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleEditContract(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current || !supplierDetail || supplierDetail.id !== routeSupplierId || !editingContract) return
    const errs: Record<string, string | undefined> = {}
    if (!conValidFrom) errs.conValidFrom = 'Vui lòng chọn ngày bắt đầu hiệu lực.'
    else if (isIncompleteOrInvalidDateSentinel(conValidFrom)) errs.conValidFrom = 'Ngày bắt đầu hiệu lực chưa hợp lệ (định dạng dd/MM/yyyy).'
    if (!conValidTo) errs.conValidTo = 'Vui lòng chọn ngày kết thúc hiệu lực.'
    else if (isIncompleteOrInvalidDateSentinel(conValidTo)) errs.conValidTo = 'Ngày kết thúc hiệu lực chưa hợp lệ (định dạng dd/MM/yyyy).'
    else if (conValidFrom && !isIncompleteOrInvalidDateSentinel(conValidFrom) && conValidTo < conValidFrom) errs.conValidTo = 'Ngày kết thúc không được trước ngày bắt đầu.'
    else if (conValidFrom && !isIncompleteOrInvalidDateSentinel(conValidFrom) && !isContractDurationValid(conValidFrom, conValidTo)) {
      errs.conValidTo = 'Hợp đồng dài hạn phải có ngày kết thúc lớn hơn ngày bắt đầu tối thiểu 3 tháng theo lịch.'
    }
    if (isIncompleteOrInvalidDateSentinel(conSignedOn)) {
      errs.conSignedOn = 'Ngày ký kết chưa hợp lệ (định dạng dd/MM/yyyy).'
    }
    if (conDocRef.trim().length > 2000) errs.conDocRef = 'Số hiệu văn bản không vượt quá 2.000 ký tự.'
    if (conTerms.trim().length > 20000) errs.conTerms = 'Tóm tắt điều khoản không vượt quá 20.000 ký tự.'
    setFieldErrors(errs)
    if (Object.keys(errs).length > 0) return

    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      const updated = await editSupplierContract({
        supplierId: supplierDetail.id,
        contractId: editingContract.id,
        validFrom: conValidFrom,
        validTo: conValidTo,
        signedOn: conSignedOn || null,
        documentRef: conDocRef,
        terms: conTerms,
        revision: editingContract.revision,
      })
      setSelectedContract(updated)
      setFeedback({ title: 'Đã cập nhật hợp đồng nháp', message: `Hợp đồng ${updated.code} đã được lưu.` })
      setModal(null)
      setEditingContract(null)
      setContractsTick(t => t + 1)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.code) {
        setModalError(err.message)
      } else if (err instanceof CleanCoreApiError && err.status === 409) {
        setModalError('Không thể chỉnh sửa hợp đồng nháp: hợp đồng đã có đề xuất đơn giá gắn vào, đã được gửi duyệt, hoặc vừa thay đổi từ phiên khác. Vui lòng tải lại để kiểm tra.')
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật hợp đồng.')
      }
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleConfirmSubmit() {
    if (mutatingRef.current || !confirmAction || !supplierDetail || supplierDetail.id !== routeSupplierId) return
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    setConfirmBlockers([])
    setActionError(null)
    try {
      if (confirmAction.kind === 'supplier-activate' || confirmAction.kind === 'supplier-deactivate') {
        const action = confirmAction.kind === 'supplier-activate' ? 'activate' : 'deactivate'
        const updated = await transitionSupplierStatus({
          supplierId: confirmAction.supplier.id,
          action,
          revision: confirmAction.supplier.revision,
        })
        const mergedUpdated = updated.capabilities.length > 0
          ? updated
          : { ...updated, capabilities: confirmAction.supplier.capabilities }
        setHeaderState({ key: headerReqKey, detail: mergedUpdated, error: null })
        setFeedback({
          title: action === 'activate' ? 'Đã kích hoạt đối tác' : 'Đã ngừng hoạt động đối tác',
          message: `Trạng thái đối tác ${updated.name} (${updated.code}) đã được cập nhật.`,
        })
        setConfirmAction(null)
        setConfirmBlockers([])
        setReloadTick(t => t + 1)
      } else if (confirmAction.kind === 'contract') {
        const { contract, action } = confirmAction
        if (contract.supplierId !== routeSupplierId) return
        const updated = await transitionSupplierContract({
          supplierId: supplierDetail.id,
          contractId: contract.id,
          action,
          revision: contract.revision,
        })
        if (selectedContract?.id === updated.id) {
          setSelectedContract(updated)
        }
        setFeedback({
          title: action === 'submit' ? 'Đã gửi duyệt hợp đồng' : action === 'approve' ? 'Đã phê duyệt hợp đồng' : 'Đã chấm dứt hợp đồng',
          message: `Hợp đồng ${updated.code}: ${formatContractStatusLabel(updated)}.`,
        })
        setConfirmAction(null)
        setConfirmBlockers([])
        setContractsTick(t => t + 1)
        setRatesTick(t => t + 1)
      } else if (confirmAction.kind === 'rate') {
        const { contract, rate, action } = confirmAction
        if (
          !selectedContract
          || selectedContract.id !== contract.id
          || !ratesReqKey
          || ratesState.key !== ratesReqKey
          || ratesLoading
          || Boolean(ratesError)
          || rate.contractId !== contract.id
          || !Number.isSafeInteger(rate.revision)
          || rate.revision < 0
        ) {
          setModalError('Ngữ cảnh hợp đồng hoặc dữ liệu đơn giá đã thay đổi. Vui lòng tải lại trước khi thực hiện.')
          return
        }
        await transitionContractRate({
          supplierId: supplierDetail.id,
          contractId: contract.id,
          rateId: rate.id,
          action,
          revision: rate.revision,
        })
        setFeedback({
          title: 'Đã cập nhật đơn giá thỏa thuận',
          message: action === 'approve' ? 'Đơn giá đã được phê duyệt.' : action === 'reject' ? 'Đơn giá đã bị từ chối.' : 'Đơn giá đã chuyển sang ngừng áp dụng.',
        })
        setConfirmAction(null)
        setConfirmBlockers([])
        setRatesTick(t => t + 1)
      } else if (confirmAction.kind === 'team') {
        const { team, action } = confirmAction
        if (team.supplierId !== routeSupplierId) return
        await transitionCrewTeam({
          supplierId: supplierDetail.id,
          teamId: team.id,
          action,
          revision: team.revision,
        })
        setFeedback({
          title: action === 'approve' ? 'Đã phê duyệt đội thuê ngoài' : 'Đã ngừng áp dụng đội thuê ngoài',
          message: `Đội ${team.name} (${team.code}) đã được cập nhật.`,
        })
        setConfirmAction(null)
        setConfirmBlockers([])
        setTeamsTick(t => t + 1)
      }
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.blockers?.length) {
        setConfirmBlockers(err.blockers)
      }
      if (err instanceof CleanCoreApiError && err.code) {
        setModalError(err.message)
      } else if (err instanceof CleanCoreApiError && err.status === 409) {
        if (confirmAction.kind === 'supplier-deactivate') {
          setModalError('Không thể ngừng hoạt động đối tác: vẫn còn dịch vụ đang hoạt động, hợp đồng còn hiệu lực, hoặc gói đội đã phê duyệt. Vui lòng ngừng/chấm dứt các tài nguyên đó trước.')
        } else if (confirmAction.kind === 'rate' && confirmAction.action === 'approve') {
          setModalError('Không thể phê duyệt đơn giá: khoảng hiệu lực đơn giá có thể đang chồng lấn với đơn giá đã duyệt/đã ngừng trước đó của cùng dịch vụ, dịch vụ/hợp đồng không còn hiệu lực, hoặc dữ liệu vừa thay đổi.')
        } else if (confirmAction.kind === 'team' && confirmAction.action === 'approve' && confirmAction.team.previousTeamId) {
          setModalError('Không thể phê duyệt phiên bản đội kế nhiệm: hợp đồng áp dụng phải đang trong kỳ hiệu lực hiện tại (từ ngày đến ngày bao gồm hôm nay) và ở trạng thái Đang hiệu lực.')
        } else if (confirmAction.kind === 'contract' && confirmAction.action === 'submit') {
          setModalError('Không thể gửi duyệt hợp đồng: cần khai báo đầy đủ Ngày ký kết, Số hiệu văn bản và Điều khoản hợp đồng, đồng thời hợp đồng chưa hết hạn.')
        } else {
          setModalError('Dữ liệu đã thay đổi bởi phiên làm việc khác hoặc đang có ràng buộc nghiệp vụ. Vui lòng tải lại và kiểm tra trước khi thực hiện lại.')
        }
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Thao tác chưa hoàn tất. Vui lòng thử lại.')
      }
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleProposeTeam(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current || !supplierDetail || supplierDetail.id !== routeSupplierId) return
    const errs: Record<string, string | undefined> = {}
    const headcount = Number(teamHeadcount)
    const rate = parseExactVnd(teamRateVnd)
    const selectedContractForTeam = allContractsForModal.find(c => c.id === teamContractId) ?? null
    if (!teamContractId) errs.teamContractId = 'Vui lòng chọn hợp đồng áp dụng.'
    else if (selectedContractForTeam && !isContractProposable(selectedContractForTeam, vnToday)) {
      errs.teamContractId = 'Hợp đồng đã chấm dứt hoặc quá hạn hiệu lực nên không thể đề xuất đội mới.'
    }
    const trimmedTeamCode = teamCode.trim()
    if (!teamPredecessor && trimmedTeamCode && !isValidCatalogCode(trimmedTeamCode)) {
      errs.teamCode = 'Mã gói đội bắt đầu bằng chữ/số, gồm A–Z, 0–9, _, ., - (tối đa 60 ký tự).'
    }
    if (!teamName.trim()) errs.teamName = 'Vui lòng nhập tên gói đội.'
    else if (teamName.trim().length > 200) errs.teamName = 'Tên gói đội không vượt quá 200 ký tự.'
    if (teamContact.trim().length > 200) errs.teamContact = 'Tên đại diện đội không vượt quá 200 ký tự.'
    const allowedTeamTypesForSupplier = getAllowedCrewTeamTypes(supplierDetail)
    if (!teamPredecessor && (!canSupplierCreateCrewTeam(supplierDetail) || !allowedTeamTypesForSupplier.includes(teamType))) {
      errs.teamType = `Đối tác chưa đủ điều kiện hoặc chưa được cấp năng lực "${TEAM_TYPE_LABELS[teamType]}".`
    }
    if (!/^\d+$/.test(teamHeadcount.trim()) || !Number.isSafeInteger(headcount) || headcount < 1) {
      errs.teamHeadcount = 'Vui lòng nhập số người là số nguyên dương.'
    }
    if (rate === null) errs.teamRateVnd = 'Vui lòng nhập đơn giá / ngày là số nguyên VNĐ không âm.'
    setFieldErrors(errs)
    if (Object.keys(errs).length > 0 || rate === null) return

    const normalizedTeamCode = trimmedTeamCode.toUpperCase()
    if (!teamPredecessor && normalizedTeamCode) {
      const duplicateLocalTeam = teams.find(t => t.code.toUpperCase() === normalizedTeamCode)
      if (duplicateLocalTeam) {
        setFieldErrors({ teamCode: `Mã gói đội "${normalizedTeamCode}" đã tồn tại (${duplicateLocalTeam.name}). Hãy dùng "Phiên bản kế nhiệm" trên phiên bản mới nhất.` })
        setModalError(`Mã gói đội "${normalizedTeamCode}" đã tồn tại. Nếu muốn nâng cấp gói đội này, hãy dùng nút "Phiên bản kế nhiệm".`)
        return
      }
    }

    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      const created = await proposeCrewTeam({
        supplierId: supplierDetail.id,
        contractId: teamContractId,
        code: teamPredecessor ? teamPredecessor.code : (normalizedTeamCode || undefined),
        name: teamName,
        teamType: teamPredecessor ? teamPredecessor.teamType : teamType,
        headcount,
        contactName: teamContact,
        pricePerDayVnd: rate,
        previousTeamId: teamPredecessor?.id ?? null,
      })
      setFeedback({
        title: teamPredecessor ? 'Đã đề xuất phiên bản đội kế nhiệm' : 'Đã đề xuất gói đội thuê ngoài',
        message: `Đội ${created.name} (${created.code} · v${created.version}) đã được tạo ở trạng thái Chờ duyệt.`,
      })
      setTeamPredecessor(null)
      setModal(null)
      setTeamsTick(t => t + 1)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.code) {
        setModalError(err.message)
      } else if (err instanceof CleanCoreApiError && err.status === 409) {
        setModalError(
          teamPredecessor
            ? `Không thể đề xuất phiên bản kế nhiệm cho "${teamPredecessor.code}": cần đảm bảo đây là phiên bản mới nhất và hợp đồng áp dụng còn hạn cho phép đề xuất.`
            : `Không thể đề xuất gói đội: ${normalizedTeamCode ? `mã gói đội "${normalizedTeamCode}" đã tồn tại trong hệ thống, ` : ''}đối tác chưa có năng lực tương ứng, hoặc hợp đồng áp dụng đã hết hạn / không còn ở trạng thái cho phép đề xuất.`,
        )
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể đề xuất gói đội thuê ngoài.')
      }
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  const activeDetail = isDetailView && supplierDetail?.id === routeSupplierId ? supplierDetail : null
  const contracts = contractsPage?.items ?? []
  const rates = ratesPage?.items ?? []
  const offerings = offeringsPage?.items ?? []
  const teams = teamsPage?.items ?? []
  const pageTeamMaxByCode = computeMaxVersionByKey(teams, t => t.code.toUpperCase(), t => t.version)
  const isLatestTeamVersion = (team: CrewTeamPackage): boolean => {
    const codeKey = team.code.toUpperCase()
    const knownMax = teamMaxVersionByCode.get(codeKey) ?? pageTeamMaxByCode.get(codeKey) ?? team.version
    return team.version >= knownMax
  }
  const ratesReadyForSelection = Boolean(ratesReqKey && ratesState.key === ratesReqKey && !ratesLoading && !ratesError)
  const hasActiveWindow = Boolean(appliedUseFrom && appliedUseTo)
  const showOfferingsTab = Boolean(isAsm && activeDetail && (activeDetail.kind === 'SERVICE_ACTIVITY' || (offeringsPage?.total ?? 0) > 0))
  const showTeamsTab = Boolean(isAsm && activeDetail && (activeDetail.kind === 'CREW' || (teamsPage?.total ?? 0) > 0))
  const effectiveActiveTab: 'overview' | 'contracts' | 'offerings' | 'teams' =
    (activeTab === 'offerings' && !showOfferingsTab) || (activeTab === 'teams' && !showTeamsTab)
      ? (isFinance ? 'contracts' : 'overview')
      : activeTab

  const supplierKindLocked = Boolean(
    activeDetail
      && (activeDetail.capabilities.length > 0 || (offeringsPage?.total ?? 0) > 0 || (teamsPage?.total ?? 0) > 0),
  )
  const editSupplierDirty = Boolean(
    modal === 'edit-supplier' && activeDetail && (
      supName.trim() !== activeDetail.name
      || supKind !== activeDetail.kind
      || supContactName.trim() !== (activeDetail.contactName ?? '')
      || supContactEmail.trim() !== (activeDetail.contactEmail ?? '')
      || supContactPhone.trim() !== (activeDetail.contactPhone ?? '')
    ),
  )
  const createSupplierDirty = Boolean(
    modal === 'create-supplier'
      && (supCode.trim() || supName.trim() || supContactName.trim() || supContactEmail.trim() || supContactPhone.trim()),
  )
  const capsDirty = Boolean(
    modal === 'capabilities' && activeDetail && (
      selectedCaps.length !== activeDetail.capabilities.length
      || selectedCaps.some(c => !activeDetail.capabilities.includes(c))
    ),
  )
  const editContractDirty = Boolean(
    modal === 'edit-contract' && editingContract && (
      conValidFrom !== editingContract.validFrom
      || conValidTo !== editingContract.validTo
      || (conSignedOn || '') !== (editingContract.signedOn ?? '')
      || conDocRef.trim() !== (editingContract.documentRef ?? '')
      || conTerms.trim() !== (editingContract.terms ?? '')
    ),
  )
  const createContractDirty = Boolean(
    modal === 'create-contract'
      && (conCode.trim() || conValidFrom || conValidTo || conSignedOn || conDocRef.trim() || conTerms.trim()),
  )
  const proposeTeamDirty = Boolean(
    modal === 'propose-team' && (
      teamPredecessor
        ? teamName.trim() !== teamPredecessor.name
          || teamHeadcount.trim() !== String(teamPredecessor.headcount)
          || teamRateVnd.trim() !== (teamPredecessor.pricePerDayVnd != null ? String(teamPredecessor.pricePerDayVnd) : '')
          || teamContact.trim() !== (teamPredecessor.contactName ?? '')
          || teamContractId !== teamPredecessor.contractId
        : Boolean(teamContractId || teamCode.trim() || teamName.trim() || teamHeadcount.trim() || teamRateVnd.trim() || teamContact.trim())
    ),
  )
  const proposableContractsInList = contracts.filter(c => isContractProposable(c, vnToday))
  const proposableModalContracts = allContractsForModal.filter(c => isContractProposable(c, vnToday))

  const renderContractEligibility = (c: SupplierContract) => {
    if (c.status !== 'ACTIVE') {
      if (c.eligible === true || c.planningEligible === true) {
        return 'Chưa đồng bộ trạng thái (cần tải lại)'
      }
      if (c.status === 'TERMINATED') return 'Không còn hiệu lực'
      return c.submittedAt ? 'Chờ phê duyệt hợp đồng' : 'Chưa hiệu lực (bản nháp)'
    }
    if (hasActiveWindow) {
      if (c.planningBlockerReason) return formatCatalogPlanningBlockerVi(c.planningBlockerReason)
      if (c.planningEligible === true) return 'Đủ điều kiện cho khoảng ngày đang kiểm tra'
      if (c.planningEligible === false) return 'Không đủ điều kiện cho khoảng ngày đang kiểm tra'
      return 'Chưa có kết quả kiểm tra'
    }
    if (c.eligible === true) return 'Đang hiệu lực hôm nay'
    if (c.validFrom > vnToday) return 'Chưa đến kỳ hiệu lực'
    if (c.validTo < vnToday) return 'Hết kỳ hiệu lực'
    if (c.eligible === false) return 'Chưa đủ điều kiện hôm nay'
    return 'Chưa kiểm tra khoảng ngày'
  }

  const selectContractAndScrollToRates = (contract: SupplierContract) => {
    if (selectedContract?.id !== contract.id) {
      setSelectedContract(contract)
      setRatesPageIdx(0)
    }
    requestAnimationFrame(() => {
      const target = ratesSectionRef.current
      if (!target) return
      const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
      target.focus({ preventScroll: true })
    })
  }

  const scrollBackToContractRow = (contractId: string) => {
    const btn = document.querySelector<HTMLButtonElement>(`button[data-contract-rates-id="${contractId}"]`)
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (btn) {
      btn.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' })
      btn.focus({ preventScroll: true })
    } else {
      contractsSectionRef.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
    }
  }

  const commercialWindowBlock = (
    <div className={styles.windowSection}>
      <h3 className={styles.windowTitle}>Thời gian dự kiến sử dụng dịch vụ</h3>
      <ListFilters
        label="Kiểm tra hiệu lực thương mại"
        onSubmit={handleApplyWindow}
        actions={
          <div className={styles.actionRow}>
            <Button type="submit" tone="secondary" autoWidth>
              Kiểm tra hiệu lực
            </Button>
            {(draftUseFrom || draftUseTo || appliedUseFrom || appliedUseTo) && (
              <Button type="button" tone="text" autoWidth onClick={handleClearWindow}>
                Xóa điều kiện
              </Button>
            )}
          </div>
        }
      >
        <Field
          htmlFor="commercial-use-from"
          label="Từ ngày"
          error={windowFieldError?.field === 'from' ? windowFieldError.message : undefined}
        >
          <CleanCoreDateInput
            id="commercial-use-from"
            emitSentinels
            value={draftUseFrom}
            onChangeIso={next => {
              setWindowState({
                ...activeWindow,
                draftFrom: next,
                fieldError: activeWindow.fieldError?.field === 'from' ? null : activeWindow.fieldError,
              })
            }}
          />
        </Field>
        <Field
          htmlFor="commercial-use-to"
          label="Đến ngày"
          error={windowFieldError?.field === 'to' ? windowFieldError.message : undefined}
        >
          <CleanCoreDateInput
            id="commercial-use-to"
            emitSentinels
            value={draftUseTo}
            onChangeIso={next => {
              setWindowState({
                ...activeWindow,
                draftTo: next,
                fieldError: activeWindow.fieldError?.field === 'to' ? null : activeWindow.fieldError,
              })
            }}
          />
        </Field>
      </ListFilters>
      {hasActiveWindow && (
        <div className={styles.filterChips}>
          <span className={styles.filterChip}>
            Đang kiểm tra hiệu lực: {formatVnDateOnly(appliedUseFrom)} → {formatVnDateOnly(appliedUseTo)}
          </span>
        </div>
      )}
    </div>
  )

  if (invalidRouteSupplierId) {
    return (
      <div className={styles.stack}>
        <PageHeader
          title="Mã đối tác không hợp lệ"
          breadcrumbItems={[{ label: isAsm ? 'Đối tác cung ứng' : 'Hợp đồng và đơn giá', to: basePath }]}
        />
        <Panel>
          <Empty title="Đường dẫn hồ sơ đối tác không hợp lệ">
            <p style={{ margin: '0 0 12px' }}>Mã đối tác trên đường dẫn không đúng định dạng. Vui lòng chọn đối tác từ danh sách.</p>
            <Button type="button" tone="secondary" autoWidth onClick={() => navigate(basePath)}>
              Quay lại danh sách
            </Button>
          </Empty>
        </Panel>
      </div>
    )
  }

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
                    setFieldErrors({})
                    setModalError(null)
                    setModal('create-supplier')
                  }}
                >
                  Thêm đối tác
                </Button>
              ) : undefined
            }
          />

          {feedback && (
            <Notice tone="success" title={feedback.title}>
              {feedback.message}
            </Notice>
          )}

          <Panel title={`Danh sách đối tác${suppliersPage ? ` (${suppliersPage.total})` : ''}`}>
            <ListFilters
              label="Tìm đối tác"
              onSubmit={handleSearchSubmit}
              actions={
                <div className={styles.actionRow}>
                  <Button type="submit" tone="secondary" autoWidth>
                    Tìm kiếm
                  </Button>
                  {(draftQuery || appliedQuery || appliedKind || appliedStatus || page > 0 || pageSize !== 20) && (
                    <Button type="button" tone="text" autoWidth onClick={handleResetListFilters}>
                      Đặt lại
                    </Button>
                  )}
                </div>
              }
            >
              <Field htmlFor="sup-search" label="Tên đối tác">
                <input
                  id="sup-search"
                  type="search"
                  maxLength={100}
                  placeholder="Nhập tên đối tác…"
                  value={draftQuery}
                  onChange={e => setDraftQuery(e.target.value)}
                />
              </Field>
              <Field htmlFor="sup-kind-filter" label="Nhóm cung ứng">
                <select
                  id="sup-kind-filter"
                  value={appliedKind}
                  onChange={e => updateListUrl(draftQuery, 0, pageSize, e.target.value as SupplierKind | '', appliedStatus)}
                >
                  <option value="">Tất cả nhóm</option>
                  <option value="SERVICE_ACTIVITY">{SUPPLIER_KIND_LABELS.SERVICE_ACTIVITY}</option>
                  <option value="CREW">{SUPPLIER_KIND_LABELS.CREW}</option>
                </select>
              </Field>
              <Field htmlFor="sup-status-filter" label="Trạng thái">
                <select
                  id="sup-status-filter"
                  value={appliedStatus}
                  onChange={e => updateListUrl(draftQuery, 0, pageSize, appliedKind, e.target.value as 'DRAFT' | 'ACTIVE' | 'INACTIVE' | '')}
                >
                  <option value="">Tất cả trạng thái</option>
                  <option value="DRAFT">{formatCatalogStatusLabel('DRAFT')}</option>
                  <option value="ACTIVE">{formatCatalogStatusLabel('ACTIVE')}</option>
                  <option value="INACTIVE">{formatCatalogStatusLabel('INACTIVE')}</option>
                </select>
              </Field>
            </ListFilters>

            {(appliedQuery || appliedKind || appliedStatus) && !listError && (
              <div className={styles.filterSummaryBar}>
                <div className={styles.filterChips}>
                  {appliedQuery && <span className={styles.filterChip}>Từ khóa: “{appliedQuery}”</span>}
                  {appliedKind && <span className={styles.filterChip}>Nhóm: {SUPPLIER_KIND_LABELS[appliedKind]}</span>}
                  {appliedStatus && <span className={styles.filterChip}>Trạng thái: {formatCatalogStatusLabel(appliedStatus)}</span>}
                </div>
                {suppliersPage && <span>{suppliersPage.total} kết quả</span>}
              </div>
            )}

            {listError ? (
              <Notice tone="error" title="Không thể tải danh sách đối tác">
                <div>{listError}</div>
                <div className={styles.inlineActions}>
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                    Thử lại
                  </Button>
                </div>
              </Notice>
            ) : listLoading && !suppliersPage ? (
              <Loading label="Đang tải danh sách đối tác…" />
            ) : suppliersPage && suppliersPage.items.length === 0 ? (
              appliedQuery || appliedKind || appliedStatus ? (
                <Empty title="Không tìm thấy đối tác phù hợp.">
                  <div className={styles.inlineActions}>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={handleResetListFilters}>
                      Đặt lại bộ lọc
                    </Button>
                  </div>
                </Empty>
              ) : (
                <Empty title="Chưa có đối tác cung ứng." />
              )
            ) : suppliersPage ? (
              <>
                <div className={styles.desktopTable}>
                  <DataTable label="Danh sách đối tác" headers={['Đối tác', 'Nhóm cung ứng', 'Trạng thái', 'Chờ duyệt', '']}>
                    {suppliersPage.items.map(sup => {
                      const pendingRates = sup.pendingRateCount ?? 0
                      const pendingContracts = sup.pendingContractCount ?? 0
                      return (
                      <tr key={sup.id}>
                        <td>
                          <EntityIdentity name={sup.name} code={sup.code} />
                        </td>
                        <td>{SUPPLIER_KIND_LABELS[sup.kind]}</td>
                        <td className={styles.nowrap}>
                          <Badge label={formatCatalogStatusLabel(sup.status)} tone={statusTone(sup.status)} />
                        </td>
                        <td>
                          {pendingRates > 0 || pendingContracts > 0 ? (
                            <div className={styles.actionRow}>
                              {pendingRates > 0 && (
                                <Badge label={`${pendingRates} đơn giá chờ duyệt`} tone="warning" />
                              )}
                              {pendingContracts > 0 && (
                                <Badge label={`${pendingContracts} HĐ nháp / chờ duyệt`} tone="info" />
                              )}
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>
                          <div className={styles.actionRow}>
                            <Button
                              data-supplier-open-id={sup.id}
                              type="button"
                              tone="secondary"
                              size="compact"
                              autoWidth
                              onClick={() => {
                                navigate(`${basePath}/${sup.id}`, {
                                  state: { listSearch: searchParams.toString(), focusedSupplierId: sup.id },
                                })
                              }}
                            >
                              Mở hồ sơ
                            </Button>
                          </div>
                        </td>
                      </tr>
                      )
                    })}
                  </DataTable>
                </div>

                <div className={styles.mobileList} aria-label="Danh sách đối tác">
                  {suppliersPage.items.map(sup => {
                    const pendingRates = sup.pendingRateCount ?? 0
                    const pendingContracts = sup.pendingContractCount ?? 0
                    return (
                    <article key={sup.id} className={styles.mobileCard}>
                      <div className={styles.mobileCardTop}>
                        <EntityIdentity name={sup.name} code={sup.code} />
                        <Badge label={formatCatalogStatusLabel(sup.status)} tone={statusTone(sup.status)} />
                      </div>
                      <div className={styles.mobileCardMeta}>
                        <span>{SUPPLIER_KIND_LABELS[sup.kind]}</span>
                        {(pendingRates > 0 || pendingContracts > 0) && (
                          <div className={styles.actionRow}>
                            {pendingRates > 0 && (
                              <Badge label={`${pendingRates} đơn giá chờ duyệt`} tone="warning" />
                            )}
                            {pendingContracts > 0 && (
                              <Badge label={`${pendingContracts} HĐ nháp / chờ duyệt`} tone="info" />
                            )}
                          </div>
                        )}
                      </div>
                      <div className={styles.mobileCardActions}>
                        <Button
                          data-supplier-open-mobile-id={sup.id}
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          onClick={() => {
                            navigate(`${basePath}/${sup.id}`, {
                              state: { listSearch: searchParams.toString(), focusedSupplierId: sup.id },
                            })
                          }}
                        >
                          Mở hồ sơ
                        </Button>
                      </div>
                    </article>
                    )
                  })}
                </div>

                <HrPagination
                  page={(suppliersPage.page ?? page) + 1}
                  pageSize={pageSize}
                  totalItems={suppliersPage.total}
                  pageSizeOptions={PAGE_SIZE_OPTIONS}
                  itemLabel="đối tác"
                  ariaLabel="Phân trang danh sách đối tác"
                  onPageChange={next1Based => updateListUrl(appliedQuery, Math.max(0, next1Based - 1), pageSize)}
                  onPageSizeChange={nextSize => updateListUrl(appliedQuery, 0, nextSize)}
                />
              </>
            ) : null}
          </Panel>
        </>
      )}

      {isDetailView && headerLoading && !activeDetail && (
        <Panel><Loading label="Đang tải hồ sơ đối tác…" /></Panel>
      )}

      {isDetailView && !headerLoading && headerError && !activeDetail && (
        <Panel>
          <Notice tone="error" title="Không thể tải hồ sơ đối tác">
            <div>{headerError}</div>
            <div className={styles.inlineActions}>
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                Thử lại
              </Button>
              <Button type="button" tone="text" size="compact" autoWidth onClick={handleBackToList}>
                Quay lại danh sách
              </Button>
            </div>
          </Notice>
        </Panel>
      )}

      {isDetailView && activeDetail && (
        <>
          <PageHeader
            variant="detail"
            title={`${activeDetail.name} (${activeDetail.code})`}
            description={SUPPLIER_KIND_LABELS[activeDetail.kind]}
            breadcrumbItems={[{ label: isAsm ? 'Đối tác cung ứng' : 'Hợp đồng và đơn giá', to: navState?.listSearch ? `${basePath}?${navState.listSearch}` : basePath }]}
            meta={<Badge label={formatCatalogStatusLabel(activeDetail.status)} tone={statusTone(activeDetail.status)} />}
            actions={
              <div className={styles.actionRow}>
                <Button type="button" tone="text" size="compact" autoWidth onClick={handleBackToList}>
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
                        setSupCode(activeDetail.code)
                        setSupName(activeDetail.name)
                        setSupKind(activeDetail.kind)
                        setSupContactName(activeDetail.contactName ?? '')
                        setSupContactEmail(activeDetail.contactEmail ?? '')
                        setSupContactPhone(activeDetail.contactPhone ?? '')
                        setFieldErrors({})
                        setModalError(null)
                        setModal('edit-supplier')
                      }}
                    >
                      Cập nhật hồ sơ
                    </Button>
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
                      <Button
                        type="button"
                        tone="primary"
                        size="compact"
                        autoWidth
                        disabled={mutating}
                        onClick={() => {
                          setModalError(null)
                          setConfirmBlockers([])
                          setConfirmAction({ kind: 'supplier-activate', supplier: activeDetail })
                        }}
                      >
                        Kích hoạt đối tác
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        tone="danger"
                        size="compact"
                        autoWidth
                        disabled={mutating}
                        onClick={() => {
                          setModalError(null)
                          setConfirmBlockers([])
                          setConfirmAction({ kind: 'supplier-deactivate', supplier: activeDetail })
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
              {actionError && <Notice tone="error" title="Thao tác chưa hoàn tất">{actionError}</Notice>}

              <Tabs
                id="supplier-workspace"
                label="Danh mục thông tin đối tác"
                value={effectiveActiveTab}
                onChange={setActiveTab}
                items={[
                  ...(isAsm ? [{ key: 'overview' as const, label: 'Tổng quan' }] : []),
                  {
                    key: 'contracts' as const,
                    label: (() => {
                      const pendingCount = isFinance
                        ? contracts.filter(c => c.status === 'DRAFT' && Boolean(c.submittedAt)).length
                        : 0
                      if (!contractsPage) return 'Hợp đồng'
                      return pendingCount > 0
                        ? `Hợp đồng (${contractsPage.total} · ${pendingCount} chờ duyệt)`
                        : `Hợp đồng (${contractsPage.total})`
                    })(),
                  },
                  ...(showOfferingsTab
                    ? [{ key: 'offerings' as const, label: `Dịch vụ & hoạt động${offeringsPage ? ` (${offeringsPage.total})` : ''}` }]
                    : []),
                  ...(showTeamsTab
                    ? [{ key: 'teams' as const, label: `Đội thuê ngoài${teamsPage ? ` (${teamsPage.total})` : ''}` }]
                    : []),
                ]}
              />

              {effectiveActiveTab === 'overview' && isAsm && (
                <div className={styles.stack}>
                  <div className={styles.confirmBox}>
                    <div>
                      <span className={styles.confirmLabel}>Nhóm cung ứng</span>
                      <strong>{SUPPLIER_KIND_LABELS[activeDetail.kind]}</strong>
                    </div>
                    <div>
                      <span className={styles.confirmLabel}>Người liên hệ</span>
                      <strong>{activeDetail.contactName ?? 'Chưa cập nhật'}</strong>
                    </div>
                    <div>
                      <span className={styles.confirmLabel}>Email liên hệ</span>
                      <strong>{activeDetail.contactEmail ?? 'Chưa cập nhật'}</strong>
                    </div>
                    <div>
                      <span className={styles.confirmLabel}>Số điện thoại</span>
                      <strong>{activeDetail.contactPhone ?? 'Chưa cập nhật'}</strong>
                    </div>
                  </div>
                  <div>
                    <strong>Năng lực đã khai báo: </strong>
                    {activeDetail.capabilities.length === 0
                      ? 'Chưa khai báo (cần tối thiểu 1 năng lực trước khi kích hoạt đối tác).'
                      : activeDetail.capabilities.map(c => CAPABILITY_LABELS[c] ?? 'Năng lực cung ứng khác').join(', ')}
                  </div>
                </div>
              )}

              {effectiveActiveTab === 'contracts' && (
                <div ref={contractsSectionRef} className={styles.stack}>
                  {commercialWindowBlock}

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
                          setConSignedOn('')
                          setConDocRef('')
                          setConTerms('')
                          setFieldErrors({})
                          setModalError(null)
                          setModal('create-contract')
                        }}
                      >
                        Tạo hợp đồng nháp
                      </Button>
                    </div>
                  )}

                  {contractsError ? (
                    <Notice tone="error" title="Không thể tải danh sách hợp đồng">
                      <div>{contractsError}</div>
                      <div className={styles.inlineActions}>
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setContractsTick(t => t + 1)}>
                          Thử lại
                        </Button>
                      </div>
                    </Notice>
                  ) : contractsLoading && !contractsPage ? (
                    <Loading label="Đang tải danh sách hợp đồng…" />
                  ) : contracts.length === 0 ? (
                    <Empty title={hasActiveWindow ? 'Không có hợp đồng phù hợp khoảng thời gian đã chọn.' : 'Đối tác này chưa có hợp đồng nào.'} />
                  ) : (
                    <>
                      <div className={styles.desktopTable}>
                        <DataTable
                          label="Danh sách hợp đồng"
                          headers={['Mã hợp đồng', 'Kỳ hiệu lực', 'Trạng thái hợp đồng', 'Khả năng áp dụng', '']}
                          compact
                          stickyLastColumn
                        >
                          {(isFinance
                            ? [...contracts].sort((a, b) => {
                                const aPending = a.status === 'DRAFT' && Boolean(a.submittedAt) ? 0 : 1
                                const bPending = b.status === 'DRAFT' && Boolean(b.submittedAt) ? 0 : 1
                                return aPending - bPending
                              })
                            : contracts
                          ).map(c => {
                            const period = calendarPeriodBadge(c.validFrom, c.validTo, vnToday)
                            return (
                              <tr key={c.id}>
                                <td className={styles.nowrap}><strong>{c.code}</strong></td>
                                <td className={styles.nowrap}>
                                  <div>{formatVnDateOnly(c.validFrom)} → {formatVnDateOnly(c.validTo)}</div>
                                  <Badge label={period.label} tone={period.tone} />
                                </td>
                                <td className={styles.nowrap}>
                                  <Badge label={formatContractStatusLabel(c)} tone={statusTone(c.status)} />
                                </td>
                                <td>{renderContractEligibility(c)}</td>
                                <td>
                                  <div className={styles.actionRow}>
                                    <Button
                                      type="button"
                                      tone={selectedContract?.id === c.id ? 'primary' : 'secondary'}
                                      size="compact"
                                      autoWidth
                                      data-contract-rates-id={c.id}
                                      onClick={() => selectContractAndScrollToRates(c)}
                                    >
                                      Đơn giá
                                    </Button>
                                    {isAsm && c.status === 'DRAFT' && !c.submittedAt && (
                                      <>
                                        <Button
                                          type="button"
                                          tone="secondary"
                                          size="compact"
                                          autoWidth
                                          disabled={mutating}
                                          onClick={() => {
                                            setEditingContract(c)
                                            setConCode(c.code)
                                            setConValidFrom(c.validFrom)
                                            setConValidTo(c.validTo)
                                            setConSignedOn(c.signedOn ?? '')
                                            setConDocRef(c.documentRef ?? '')
                                            setConTerms(c.terms ?? '')
                                            setFieldErrors({})
                                            setModalError(null)
                                            setModal('edit-contract')
                                          }}
                                        >
                                          Sửa nháp
                                        </Button>
                                        <Button
                                          type="button"
                                          tone="secondary"
                                          size="compact"
                                          autoWidth
                                          disabled={mutating}
                                          onClick={() => {
                                            setModalError(null)
                                            setConfirmAction({ kind: 'contract', contract: c, action: 'submit' })
                                          }}
                                        >
                                          Gửi duyệt
                                        </Button>
                                      </>
                                    )}
                                    {isFinance && c.status === 'DRAFT' && Boolean(c.submittedAt) && (
                                      <Button
                                        type="button"
                                        tone="primary"
                                        size="compact"
                                        autoWidth
                                        disabled={mutating}
                                        onClick={() => {
                                          setModalError(null)
                                          setConfirmAction({ kind: 'contract', contract: c, action: 'approve' })
                                        }}
                                      >
                                        Phê duyệt
                                      </Button>
                                    )}
                                    {isFinance && c.status === 'ACTIVE' && (
                                      <Button
                                        type="button"
                                        tone="danger"
                                        size="compact"
                                        autoWidth
                                        disabled={mutating}
                                        onClick={() => {
                                          setModalError(null)
                                          setConfirmAction({ kind: 'contract', contract: c, action: 'terminate' })
                                        }}
                                      >
                                        Chấm dứt
                                      </Button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )
                          })}
                        </DataTable>
                      </div>

                      <div className={styles.mobileList} aria-label="Danh sách hợp đồng">
                        {(isFinance
                          ? [...contracts].sort((a, b) => {
                              const aPending = a.status === 'DRAFT' && Boolean(a.submittedAt) ? 0 : 1
                              const bPending = b.status === 'DRAFT' && Boolean(b.submittedAt) ? 0 : 1
                              return aPending - bPending
                            })
                          : contracts
                        ).map(c => {
                          const period = calendarPeriodBadge(c.validFrom, c.validTo, vnToday)
                          return (
                            <article key={c.id} className={styles.mobileCard}>
                              <div className={styles.mobileCardTop}>
                                <strong>{c.code}</strong>
                                <Badge label={formatContractStatusLabel(c)} tone={statusTone(c.status)} />
                              </div>
                              <div className={styles.mobileCardMeta}>
                                <span>{formatVnDateOnly(c.validFrom)} → {formatVnDateOnly(c.validTo)}</span>
                                <Badge label={period.label} tone={period.tone} />
                                <span>{renderContractEligibility(c)}</span>
                              </div>
                              <div className={styles.mobileCardActions}>
                                <Button
                                  type="button"
                                  tone={selectedContract?.id === c.id ? 'primary' : 'secondary'}
                                  size="compact"
                                  autoWidth
                                  data-contract-rates-id={c.id}
                                  onClick={() => selectContractAndScrollToRates(c)}
                                >
                                  Đơn giá
                                </Button>
                                {isAsm && c.status === 'DRAFT' && !c.submittedAt && (
                                  <>
                                    <Button
                                      type="button"
                                      tone="secondary"
                                      size="compact"
                                      autoWidth
                                      disabled={mutating}
                                      onClick={() => {
                                        setEditingContract(c)
                                        setConCode(c.code)
                                        setConValidFrom(c.validFrom)
                                        setConValidTo(c.validTo)
                                        setConSignedOn(c.signedOn ?? '')
                                        setConDocRef(c.documentRef ?? '')
                                        setConTerms(c.terms ?? '')
                                        setFieldErrors({})
                                        setModalError(null)
                                        setModal('edit-contract')
                                      }}
                                    >
                                      Sửa nháp
                                    </Button>
                                    <Button
                                      type="button"
                                      tone="secondary"
                                      size="compact"
                                      autoWidth
                                      disabled={mutating}
                                      onClick={() => {
                                        setModalError(null)
                                        setConfirmAction({ kind: 'contract', contract: c, action: 'submit' })
                                      }}
                                    >
                                      Gửi duyệt
                                    </Button>
                                  </>
                                )}
                                {isFinance && c.status === 'DRAFT' && Boolean(c.submittedAt) && (
                                  <Button
                                    type="button"
                                    tone="primary"
                                    size="compact"
                                    autoWidth
                                    disabled={mutating}
                                    onClick={() => {
                                      setModalError(null)
                                      setConfirmAction({ kind: 'contract', contract: c, action: 'approve' })
                                    }}
                                  >
                                    Phê duyệt
                                  </Button>
                                )}
                                {isFinance && c.status === 'ACTIVE' && (
                                  <Button
                                    type="button"
                                    tone="danger"
                                    size="compact"
                                    autoWidth
                                    disabled={mutating}
                                    onClick={() => {
                                      setModalError(null)
                                      setConfirmAction({ kind: 'contract', contract: c, action: 'terminate' })
                                    }}
                                  >
                                    Chấm dứt
                                  </Button>
                                )}
                              </div>
                            </article>
                          )
                        })}
                      </div>

                      {contractsPage && (
                        <HrPagination
                          page={contractsPageIdx + 1}
                          pageSize={SUB_PAGE_SIZE}
                          totalItems={contractsPage.total}
                          itemLabel="hợp đồng"
                          ariaLabel="Phân trang danh sách hợp đồng"
                          onPageChange={next1Based => setContractsPageIdx(Math.max(0, next1Based - 1))}
                        />
                      )}
                    </>
                  )}

                  {selectedContract && selectedContract.supplierId === activeDetail.id && (
                    <div
                      ref={ratesSectionRef}
                      tabIndex={-1}
                      style={{ scrollMarginTop: 84, outline: 'none' }}
                      aria-label={`Đơn giá thỏa thuận hợp đồng ${selectedContract.code}`}
                    >
                    <Panel
                      title={`Đơn giá thỏa thuận — Hợp đồng ${selectedContract.code}${ratesPage && ratesReadyForSelection ? ` (${ratesPage.total})` : ''}`}
                      actions={
                        <Button
                          type="button"
                          tone="text"
                          size="compact"
                          autoWidth
                          onClick={() => scrollBackToContractRow(selectedContract.id)}
                        >
                          ↑ Về danh sách hợp đồng
                        </Button>
                      }
                    >
                      <div className={styles.contractContextBar}>
                        <div className={styles.contractContextMeta}>
                          <span>
                            Đối tác: <strong>{activeDetail.name} ({activeDetail.code})</strong>
                          </span>
                          <span>·</span>
                          <span>
                            Thời hạn hợp đồng: <strong>{formatVnDateOnly(selectedContract.validFrom)} → {formatVnDateOnly(selectedContract.validTo)}</strong>
                          </span>
                          {selectedContract.signedOn && (
                            <>
                              <span>·</span>
                              <span>Ngày ký: <strong>{formatVnDateOnly(selectedContract.signedOn)}</strong></span>
                            </>
                          )}
                          {selectedContract.documentRef && (
                            <>
                              <span>·</span>
                              <span>Văn bản: <strong>{selectedContract.documentRef}</strong></span>
                            </>
                          )}
                          <Badge label={formatContractStatusLabel(selectedContract)} tone={statusTone(selectedContract.status)} />
                        </div>
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          onClick={() => {
                            setRatesPageIdx(0)
                            setWindowState({
                              ...activeWindow,
                              draftFrom: selectedContract.validFrom,
                              draftTo: selectedContract.validTo,
                              appliedFrom: selectedContract.validFrom,
                              appliedTo: selectedContract.validTo,
                              fieldError: null,
                            })
                          }}
                        >
                          Dùng thời hạn hợp đồng này
                        </Button>
                      </div>
                      {selectedContract.terms && (
                        <p className={styles.metaText} style={{ marginBottom: 12 }}>
                          <strong>Tóm tắt điều khoản:</strong> {selectedContract.terms}
                        </p>
                      )}
                      {isFinance && selectedContract.status !== 'ACTIVE' && (
                        <div style={{ marginBottom: 12 }}>
                          <Notice tone="warning" title="Điều kiện phê duyệt đơn giá">
                            Hợp đồng hiện ở trạng thái {formatContractStatusLabel(selectedContract).toLowerCase()}. Vui lòng phê duyệt hợp đồng trước khi phê duyệt các đơn giá đề xuất.
                          </Notice>
                        </div>
                      )}
                      {ratesError ? (
                        <Notice tone="error" title="Chưa thể xác minh thông tin đơn giá">
                          <div>Chưa thể xác minh thông tin đơn giá. Vui lòng tải lại trước khi tiếp tục.</div>
                          <div className={styles.inlineActions}>
                            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setRatesTick(t => t + 1)}>
                              Tải lại thông tin
                            </Button>
                          </div>
                        </Notice>
                      ) : ratesLoading || !ratesReadyForSelection ? (
                        <Loading label={`Đang tải đơn giá cho hợp đồng ${selectedContract.code}…`} />
                      ) : rates.length === 0 ? (
                        <Empty title="Chưa có đề xuất đơn giá nào cho hợp đồng này." />
                      ) : (
                        <>
                          <div className={styles.desktopTable}>
                            <DataTable
                              label="Đơn giá thỏa thuận"
                              headers={[
                                'Dịch vụ / Hoạt động',
                                'Đơn giá thỏa thuận',
                                'Hoa hồng / Phải trả NCC',
                                'Thời hạn áp dụng',
                                hasActiveWindow ? 'Trạng thái & hiệu lực kiểm tra' : 'Trạng thái',
                                '',
                              ]}
                              numericColumns={[1, 2]}
                              compact
                              stickyLastColumn
                            >
                              {rates.map(r => {
                                const off = offeringLookup.get(r.offeringId)
                                const offName = r.offeringName ?? off?.name ?? 'Dịch vụ thuộc hợp đồng'
                                const offCode = r.offeringCode ?? off?.code ?? null
                                const breakdown = computeCommissionBreakdownVnd(r.priceVnd, r.commissionRate * 100)
                                const withinContract =
                                  r.effectiveFrom >= selectedContract.validFrom
                                  && r.effectiveTo <= selectedContract.validTo
                                const rateTemporal =
                                  r.effectiveTo < vnToday
                                    ? { label: 'Đã hết hiệu lực', tone: 'warning' as const }
                                    : !withinContract
                                      ? { label: 'Ngoài thời hạn HĐ', tone: 'warning' as const }
                                      : { label: 'Trong kỳ hợp đồng', tone: 'success' as const }
                                const planningSummary = hasActiveWindow
                                  ? r.planningBlockerReason
                                    ? formatCatalogPlanningBlockerVi(r.planningBlockerReason)
                                    : r.planningEligible === true
                                      ? 'Đủ điều kiện cho khoảng ngày kiểm tra'
                                      : r.planningEligible === false
                                        ? 'Không đủ điều kiện cho khoảng ngày kiểm tra'
                                        : null
                                  : null
                                return (
                                  <tr key={r.id}>
                                    <td style={{ maxWidth: 200 }}>
                                      <EntityIdentity name={offName} code={offCode} />
                                      {off && off.status !== 'ACTIVE' && (
                                        <div className={styles.subtleText}>
                                          Dịch vụ: {formatCatalogStatusLabel(off.status)}
                                        </div>
                                      )}
                                    </td>
                                    <td className={styles.numericCell}><strong>{formatVnd(r.priceVnd)}</strong></td>
                                    <td className={styles.numericCell}>
                                      <div>{Number((r.commissionRate * 100).toFixed(4))}%{breakdown ? ` (${formatVnd(breakdown.companyCommissionVnd)})` : ''}</div>
                                      {breakdown && (
                                        <div className={styles.subtleText}>Trả NCC: {formatVnd(breakdown.supplierPayableVnd)}</div>
                                      )}
                                    </td>
                                    <td>
                                      <div className={styles.nowrap}>Từ: {formatVnDateOnly(r.effectiveFrom)}</div>
                                      <div className={styles.nowrap}>Đến: {formatVnDateOnly(r.effectiveTo)}</div>
                                      <div style={{ marginTop: 4 }}>
                                        <Badge label={rateTemporal.label} tone={rateTemporal.tone} />
                                      </div>
                                    </td>
                                    <td>
                                      <div className={styles.nowrap}>
                                        <Badge label={formatCatalogStatusLabel(r.status)} tone={statusTone(r.status)} />
                                      </div>
                                      {formatRateActivationModeVi(r.activationMode) && (
                                        <div className={styles.rateMetaTag}>
                                          {formatRateActivationModeVi(r.activationMode)}{r.predecessorRateId ? ' · Kế nhiệm' : ''}
                                        </div>
                                      )}
                                      {r.supersededAt && (
                                        <div className={styles.rateMetaTag}>
                                          Đã thay thế{r.originalEffectiveTo ? ` (gốc đến ${formatVnDateOnly(r.originalEffectiveTo)})` : ''}
                                        </div>
                                      )}
                                      {planningSummary && (
                                        <div className={styles.subtleText}>{planningSummary}</div>
                                      )}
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
                                                disabled={mutating || !ratesReadyForSelection || selectedContract.status !== 'ACTIVE'}
                                                onClick={() => {
                                                  setModalError(null)
                                                  setConfirmBlockers([])
                                                  setConfirmAction({ kind: 'rate', contract: selectedContract, rate: r, action: 'approve' })
                                                }}
                                              >
                                                Phê duyệt
                                              </Button>
                                              <Button
                                                type="button"
                                                tone="danger"
                                                size="compact"
                                                autoWidth
                                                disabled={mutating || !ratesReadyForSelection}
                                                onClick={() => {
                                                  setModalError(null)
                                                  setConfirmBlockers([])
                                                  setConfirmAction({ kind: 'rate', contract: selectedContract, rate: r, action: 'reject' })
                                                }}
                                              >
                                                Từ chối
                                              </Button>
                                            </>
                                          )}
                                          {r.status === 'APPROVED' && (
                                            <Button
                                              type="button"
                                              tone="secondary"
                                              size="compact"
                                              autoWidth
                                              disabled={mutating || !ratesReadyForSelection}
                                              onClick={() => {
                                                setModalError(null)
                                                setConfirmBlockers([])
                                                setConfirmAction({ kind: 'rate', contract: selectedContract, rate: r, action: 'retire' })
                                              }}
                                            >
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
                          </div>

                          <div className={styles.mobileList} aria-label="Đơn giá thỏa thuận">
                            {rates.map(r => {
                              const off = offeringLookup.get(r.offeringId)
                              const offName = r.offeringName ?? off?.name ?? 'Dịch vụ thuộc hợp đồng'
                              const offCode = r.offeringCode ?? off?.code ?? null
                              const breakdown = computeCommissionBreakdownVnd(r.priceVnd, r.commissionRate * 100)
                              const planningSummary = hasActiveWindow
                                ? r.planningBlockerReason
                                  ? formatCatalogPlanningBlockerVi(r.planningBlockerReason)
                                  : r.planningEligible === true
                                    ? 'Đủ điều kiện khoảng ngày kiểm tra'
                                    : null
                                : null
                              return (
                                <article key={r.id} className={styles.mobileCard}>
                                  <div className={styles.mobileCardTop}>
                                    <EntityIdentity name={offName} code={offCode} />
                                    <Badge label={formatCatalogStatusLabel(r.status)} tone={statusTone(r.status)} />
                                  </div>
                                  <div className={styles.mobileCardMeta}>
                                    <span><strong>{formatVnd(r.priceVnd)}</strong></span>
                                    <span>Hoa hồng: {Number((r.commissionRate * 100).toFixed(4))}%</span>
                                    {breakdown && <span>Trả NCC: {formatVnd(breakdown.supplierPayableVnd)}</span>}
                                    <span>{formatVnDateOnly(r.effectiveFrom)} → {formatVnDateOnly(r.effectiveTo)}</span>
                                    {planningSummary && <span>{planningSummary}</span>}
                                  </div>
                                  {isFinance && (r.status === 'PROPOSED' || r.status === 'APPROVED') && (
                                    <div className={styles.mobileCardActions}>
                                      {r.status === 'PROPOSED' && (
                                        <>
                                          <Button
                                            type="button"
                                            tone="primary"
                                            size="compact"
                                            autoWidth
                                            disabled={mutating || !ratesReadyForSelection || selectedContract.status !== 'ACTIVE'}
                                            onClick={() => {
                                              setModalError(null)
                                              setConfirmBlockers([])
                                              setConfirmAction({ kind: 'rate', contract: selectedContract, rate: r, action: 'approve' })
                                            }}
                                          >
                                            Phê duyệt
                                          </Button>
                                          <Button
                                            type="button"
                                            tone="danger"
                                            size="compact"
                                            autoWidth
                                            disabled={mutating || !ratesReadyForSelection}
                                            onClick={() => {
                                              setModalError(null)
                                              setConfirmBlockers([])
                                              setConfirmAction({ kind: 'rate', contract: selectedContract, rate: r, action: 'reject' })
                                            }}
                                          >
                                            Từ chối
                                          </Button>
                                        </>
                                      )}
                                      {r.status === 'APPROVED' && (
                                        <Button
                                          type="button"
                                          tone="secondary"
                                          size="compact"
                                          autoWidth
                                          disabled={mutating || !ratesReadyForSelection}
                                          onClick={() => {
                                            setModalError(null)
                                            setConfirmBlockers([])
                                            setConfirmAction({ kind: 'rate', contract: selectedContract, rate: r, action: 'retire' })
                                          }}
                                        >
                                          Ngừng áp dụng
                                        </Button>
                                      )}
                                    </div>
                                  )}
                                </article>
                              )
                            })}
                          </div>
                          {ratesPage && (
                            <HrPagination
                              page={ratesPageIdx + 1}
                              pageSize={SUB_PAGE_SIZE}
                              totalItems={ratesPage.total}
                              itemLabel="đơn giá"
                              ariaLabel="Phân trang đơn giá thỏa thuận"
                              onPageChange={next1Based => setRatesPageIdx(Math.max(0, next1Based - 1))}
                            />
                          )}
                        </>
                      )}
                    </Panel>
                    </div>
                  )}
                </div>
              )}

              {effectiveActiveTab === 'offerings' && isAsm && (
                offeringsError ? (
                  <Notice tone="error" title="Không thể tải danh sách dịch vụ và hoạt động">
                    <div>{offeringsError}</div>
                    <div className={styles.inlineActions}>
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setOfferingsTick(t => t + 1)}>
                        Thử lại
                      </Button>
                    </div>
                  </Notice>
                ) : offeringsLoading && !offeringsPage ? (
                  <Loading label="Đang tải danh sách dịch vụ và hoạt động…" />
                ) : offerings.length === 0 ? (
                  <Empty title="Đối tác chưa đăng ký dịch vụ hoặc hoạt động nào." />
                ) : (
                  <>
                    <div className={styles.desktopTable}>
                      <DataTable
                        label="Dịch vụ và hoạt động của đối tác"
                        headers={['Dịch vụ / Hoạt động', 'Loại', 'Vị trí', 'Thời lượng', 'Sức chứa', 'Trạng thái']}
                        numericColumns={[4]}
                        compact
                      >
                        {offerings.map(o => {
                          const durLabel =
                            o.durationMinutes !== null && o.durationMinutes > 0
                              ? formatDurationHmVi(o.durationMinutes)
                              : '—'
                          return (
                            <tr key={o.id}>
                              <td><EntityIdentity name={o.name} code={o.code} /></td>
                              <td className={styles.nowrap}>{o.kind === 'SERVICE' ? 'Dịch vụ' : 'Hoạt động'}</td>
                              <td className={styles.nowrap}>{o.locationType === 'ONBOARD' ? 'Trên tàu' : 'Trên bờ'}</td>
                              <td className={styles.nowrap}>{durLabel}</td>
                              <td className={styles.numericCell}>{o.capacity ?? '—'}</td>
                              <td className={styles.nowrap}><Badge label={formatCatalogStatusLabel(o.status)} tone={statusTone(o.status)} /></td>
                            </tr>
                          )
                        })}
                      </DataTable>
                    </div>
                    <div className={styles.mobileList} aria-label="Dịch vụ và hoạt động của đối tác">
                      {offerings.map(o => (
                        <article key={o.id} className={styles.mobileCard}>
                          <div className={styles.mobileCardTop}>
                            <EntityIdentity name={o.name} code={o.code} />
                            <Badge label={formatCatalogStatusLabel(o.status)} tone={statusTone(o.status)} />
                          </div>
                          <div className={styles.mobileCardMeta}>
                            <span>{o.kind === 'SERVICE' ? 'Dịch vụ' : 'Hoạt động'}</span>
                            <span>{o.locationType === 'ONBOARD' ? 'Trên tàu' : 'Trên bờ'}</span>
                            {o.durationMinutes !== null && o.durationMinutes > 0 && (
                              <span>Thời lượng: {formatDurationHmVi(o.durationMinutes)}</span>
                            )}
                            {o.capacity !== null && <span>Sức chứa: {o.capacity}</span>}
                          </div>
                        </article>
                      ))}
                    </div>
                    {offeringsPage && (
                      <HrPagination
                        page={offeringsPageIdx + 1}
                        pageSize={SUB_PAGE_SIZE}
                        totalItems={offeringsPage.total}
                        itemLabel="dịch vụ"
                        ariaLabel="Phân trang dịch vụ và hoạt động"
                        onPageChange={next1Based => setOfferingsPageIdx(Math.max(0, next1Based - 1))}
                      />
                    )}
                  </>
                )
              )}

              {effectiveActiveTab === 'teams' && isAsm && (
                <div className={styles.stack}>
                  {commercialWindowBlock}

                  {activeDetail.kind === 'CREW' && activeDetail.status !== 'ACTIVE' && (
                    <Notice tone="warning" title="Đối tác chưa ở trạng thái Đang hoạt động">
                      Cần kích hoạt đối tác cung ứng trước khi đề xuất gói đội nhân sự mới hoặc phiên bản kế nhiệm.
                    </Notice>
                  )}

                  {activeDetail.kind === 'CREW' && activeDetail.status === 'ACTIVE' && !canSupplierCreateCrewTeam(activeDetail) && (
                    <Notice tone="warning" title="Chưa được cấp năng lực đội thuyền viên hoặc buồng phòng">
                      Cần gán năng lực Đội thuyền viên hoặc Đội buồng phòng trong hồ sơ đối tác trước khi tạo gói đội nhân sự.
                    </Notice>
                  )}

                  {activeDetail.kind === 'CREW' && (
                    <div className={styles.actionRow}>
                      <Button
                        type="button"
                        tone="primary"
                        size="compact"
                        autoWidth
                        disabled={
                          !canSupplierCreateCrewTeam(activeDetail)
                          || (proposableContractsInList.length === 0 && (contractsPage?.total ?? 0) === 0)
                        }
                        onClick={() => void openProposeTeamModal()}
                      >
                        Đề xuất đội nhân sự
                      </Button>
                    </div>
                  )}
                  {activeDetail.kind === 'CREW' && activeDetail.status === 'ACTIVE' && (contractsPage?.total ?? 0) === 0 && !contractsLoading && !contractsError && (
                    <p className={styles.metaText}>
                      Cần có tối thiểu một hợp đồng còn hạn với đối tác trước khi đề xuất gói đội nhân sự thuê ngoài.
                    </p>
                  )}

                  {teamsError ? (
                    <Notice tone="error" title="Không thể tải danh sách đội thuê ngoài">
                      <div>{teamsError}</div>
                      <div className={styles.inlineActions}>
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setTeamsTick(t => t + 1)}>
                          Thử lại
                        </Button>
                      </div>
                    </Notice>
                  ) : teamsLoading && !teamsPage ? (
                    <Loading label="Đang tải danh sách đội thuê ngoài…" />
                  ) : teams.length === 0 ? (
                    <Empty title={hasActiveWindow ? 'Không có đội thuê ngoài phù hợp khoảng thời gian đã chọn.' : 'Chưa có gói đội thuê ngoài nào.'} />
                  ) : (
                    <>
                      <div className={styles.desktopTable}>
                        <DataTable
                          label="Đội thuê ngoài"
                          headers={['Gói đội', 'Phân loại', 'Số người', 'Đơn giá / ngày', 'Trạng thái', 'Khả năng áp dụng', '']}
                          numericColumns={[2, 3]}
                          compact
                          stickyLastColumn
                        >
                          {teams.map(t => (
                            <tr key={t.id}>
                              <td style={{ maxWidth: 230 }}><EntityIdentity name={t.name} code={`${t.code} · v${t.version}`} /></td>
                              <td>{TEAM_TYPE_LABELS[t.teamType]}</td>
                              <td className={styles.numericCell}>{t.headcount}</td>
                              <td className={styles.numericCell}>{t.pricePerDayVnd === null ? 'Không hiển thị' : formatVnd(t.pricePerDayVnd)}</td>
                              <td className={styles.nowrap}><Badge label={formatCatalogStatusLabel(t.status)} tone={statusTone(t.status)} /></td>
                              <td><span className={styles.subtleText}>{formatTeamEligibilityVi(t, hasActiveWindow)}</span></td>
                              <td className={styles.nowrap}>
                                <div className={styles.actionRow}>
                                  {t.status === 'PROPOSED' && (
                                    <Button
                                      type="button"
                                      tone="primary"
                                      size="compact"
                                      autoWidth
                                      disabled={mutating}
                                      onClick={() => {
                                        setModalError(null)
                                        setConfirmBlockers([])
                                        setConfirmAction({ kind: 'team', team: t, action: 'approve' })
                                      }}
                                    >
                                      Phê duyệt
                                    </Button>
                                  )}
                                  {t.status === 'APPROVED' && (
                                    <Button
                                      type="button"
                                      tone="secondary"
                                      size="compact"
                                      autoWidth
                                      disabled={mutating}
                                      onClick={() => {
                                        setModalError(null)
                                        setConfirmBlockers([])
                                        setConfirmAction({ kind: 'team', team: t, action: 'retire' })
                                      }}
                                    >
                                      Ngừng áp dụng
                                    </Button>
                                  )}
                                  {activeDetail.kind === 'CREW'
                                    && activeDetail.status === 'ACTIVE'
                                    && (t.status === 'APPROVED' || t.status === 'RETIRED')
                                    && isLatestTeamVersion(t) && (
                                    <Button
                                      type="button"
                                      tone="secondary"
                                      size="compact"
                                      autoWidth
                                      disabled={mutating}
                                      onClick={() => void openProposeTeamModal(t)}
                                    >
                                      Phiên bản kế nhiệm
                                    </Button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </DataTable>
                      </div>

                      <div className={styles.mobileList} aria-label="Đội thuê ngoài">
                        {teams.map(t => (
                          <article key={t.id} className={styles.mobileCard}>
                            <div className={styles.mobileCardTop}>
                              <EntityIdentity name={t.name} code={`${t.code} · v${t.version}`} />
                              <Badge label={formatCatalogStatusLabel(t.status)} tone={statusTone(t.status)} />
                            </div>
                            <div className={styles.mobileCardMeta}>
                              <span>{TEAM_TYPE_LABELS[t.teamType]}</span>
                              <span>{t.headcount} người</span>
                              <span>{t.pricePerDayVnd === null ? 'Đơn giá: Không hiển thị' : `${formatVnd(t.pricePerDayVnd)} / ngày`}</span>
                              <span>{formatTeamEligibilityVi(t, hasActiveWindow)}</span>
                            </div>
                            {(t.status === 'PROPOSED' || t.status === 'APPROVED' || (activeDetail.kind === 'CREW' && activeDetail.status === 'ACTIVE' && t.status === 'RETIRED' && isLatestTeamVersion(t))) && (
                              <div className={styles.mobileCardActions}>
                                {t.status === 'PROPOSED' && (
                                  <Button
                                    type="button"
                                    tone="primary"
                                    size="compact"
                                    autoWidth
                                    disabled={mutating}
                                    onClick={() => {
                                      setModalError(null)
                                      setConfirmBlockers([])
                                      setConfirmAction({ kind: 'team', team: t, action: 'approve' })
                                    }}
                                  >
                                    Phê duyệt
                                  </Button>
                                )}
                                {t.status === 'APPROVED' && (
                                  <Button
                                    type="button"
                                    tone="secondary"
                                    size="compact"
                                    autoWidth
                                    disabled={mutating}
                                    onClick={() => {
                                      setModalError(null)
                                      setConfirmBlockers([])
                                      setConfirmAction({ kind: 'team', team: t, action: 'retire' })
                                    }}
                                  >
                                    Ngừng áp dụng
                                  </Button>
                                )}
                                {activeDetail.kind === 'CREW'
                                  && activeDetail.status === 'ACTIVE'
                                  && (t.status === 'APPROVED' || t.status === 'RETIRED')
                                  && isLatestTeamVersion(t) && (
                                  <Button
                                    type="button"
                                    tone="secondary"
                                    size="compact"
                                    autoWidth
                                    disabled={mutating}
                                    onClick={() => void openProposeTeamModal(t)}
                                  >
                                    Phiên bản kế nhiệm
                                  </Button>
                                )}
                              </div>
                            )}
                          </article>
                        ))}
                      </div>

                      {teamsPage && (
                        <HrPagination
                          page={teamsPageIdx + 1}
                          pageSize={SUB_PAGE_SIZE}
                          totalItems={teamsPage.total}
                          itemLabel="đội nhân sự"
                          ariaLabel="Phân trang đội thuê ngoài"
                          onPageChange={next1Based => setTeamsPageIdx(Math.max(0, next1Based - 1))}
                        />
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </Panel>
        </>
      )}

      {/* Create / Edit Supplier Modal (Batch 2) */}
      {(modal === 'create-supplier' || modal === 'edit-supplier') && (
        <Modal
          title={modal === 'create-supplier' ? 'Thêm đối tác cung ứng' : `Cập nhật hồ sơ — ${activeDetail?.name ?? ''}`}
          onClose={closeModal}
          busy={mutating}
          dirty={modal === 'edit-supplier' ? editSupplierDirty : createSupplierDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button
                type="submit"
                form="cc-supplier-form"
                tone="primary"
                autoWidth
                busy={mutating}
                disabled={modal === 'edit-supplier' && !editSupplierDirty}
              >
                {modal === 'create-supplier' ? 'Tạo hồ sơ' : 'Lưu thay đổi'}
              </Button>
            </div>
          }
        >
          <form
            id="cc-supplier-form"
            className={styles.formStack}
            onSubmit={modal === 'create-supplier' ? handleCreateSupplier : handleEditSupplier}
            noValidate
          >
            {modalError && <Notice tone="error" title="Không thể lưu hồ sơ đối tác">{modalError}</Notice>}
            <fieldset className={styles.formGroup}>
              <legend className={styles.formGroupLegend}>Thông tin đối tác</legend>
              <div className={styles.formGrid}>
                <Field
                  htmlFor="sup-code"
                  label="Mã đối tác *"
                  hint={modal === 'edit-supplier' ? 'Mã đối tác không thể thay đổi sau khi tạo.' : 'A–Z, 0–9, _, ., - (tối đa 60 ký tự)'}
                  error={fieldErrors.supCode}
                >
                  <input
                    id="sup-code"
                    type="text"
                    maxLength={60}
                    value={supCode}
                    onChange={e => {
                      setSupCode(e.target.value)
                      if (fieldErrors.supCode) setFieldErrors(prev => ({ ...prev, supCode: undefined }))
                    }}
                    disabled={mutating || modal === 'edit-supplier'}
                    placeholder="Ví dụ: SUP-HL01"
                  />
                </Field>
                <Field
                  htmlFor="sup-kind"
                  label="Nhóm cung ứng *"
                  hint={
                    modal === 'edit-supplier' && supplierKindLocked
                      ? 'Không thể đổi nhóm khi đối tác đã có năng lực, dịch vụ hoặc gói đội.'
                      : undefined
                  }
                >
                  <select
                    id="sup-kind"
                    value={supKind}
                    onChange={e => setSupKind(e.target.value as SupplierKind)}
                    disabled={mutating || (modal === 'edit-supplier' && supplierKindLocked)}
                  >
                    <option value="SERVICE_ACTIVITY">{SUPPLIER_KIND_LABELS.SERVICE_ACTIVITY}</option>
                    <option value="CREW">{SUPPLIER_KIND_LABELS.CREW}</option>
                  </select>
                </Field>
              </div>
              <Field htmlFor="sup-name" label="Tên đối tác *" error={fieldErrors.supName}>
                <input
                  id="sup-name"
                  type="text"
                  maxLength={200}
                  value={supName}
                  onChange={e => {
                    setSupName(e.target.value)
                    if (fieldErrors.supName) setFieldErrors(prev => ({ ...prev, supName: undefined }))
                  }}
                  disabled={mutating}
                  placeholder="Nhập tên đầy đủ của đối tác"
                />
              </Field>
            </fieldset>

            <fieldset className={styles.formGroup}>
              <legend className={styles.formGroupLegend}>Người liên hệ</legend>
              <Field htmlFor="sup-contact-name" label="Họ và tên" error={fieldErrors.supContactName}>
                <input
                  id="sup-contact-name"
                  type="text"
                  maxLength={200}
                  value={supContactName}
                  onChange={e => {
                    setSupContactName(e.target.value)
                    if (fieldErrors.supContactName) setFieldErrors(prev => ({ ...prev, supContactName: undefined }))
                  }}
                  disabled={mutating}
                />
              </Field>
              <div className={styles.formGrid}>
                <Field htmlFor="sup-contact-email" label="Email liên hệ" error={fieldErrors.supContactEmail}>
                  <input
                    id="sup-contact-email"
                    type="email"
                    maxLength={254}
                    value={supContactEmail}
                    onChange={e => {
                      setSupContactEmail(e.target.value)
                      if (fieldErrors.supContactEmail) setFieldErrors(prev => ({ ...prev, supContactEmail: undefined }))
                    }}
                    disabled={mutating}
                    placeholder="lienhe@doitac.vn"
                  />
                </Field>
                <Field htmlFor="sup-contact-phone" label="Số điện thoại" error={fieldErrors.supContactPhone}>
                  <input
                    id="sup-contact-phone"
                    type="tel"
                    inputMode="tel"
                    maxLength={50}
                    placeholder="0901 234 567"
                    value={supContactPhone}
                    onChange={e => {
                      setSupContactPhone(e.target.value)
                      if (fieldErrors.supContactPhone) setFieldErrors(prev => ({ ...prev, supContactPhone: undefined }))
                    }}
                    disabled={mutating}
                  />
                </Field>
              </div>
            </fieldset>
          </form>
        </Modal>
      )}

      {/* Capabilities Modal (Batch 2 — diff summary + impact warning) */}
      {modal === 'capabilities' && activeDetail && (() => {
        const added = selectedCaps.filter(c => !activeDetail.capabilities.includes(c))
        const removed = activeDetail.capabilities.filter(c => !selectedCaps.includes(c))
        return (
          <Modal
            title={`Năng lực cung ứng — ${activeDetail.name}`}
            onClose={closeModal}
            busy={mutating}
            dirty={capsDirty}
            footer={
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
                <Button type="submit" form="cc-caps-form" tone="primary" autoWidth busy={mutating} disabled={!capsDirty}>Lưu năng lực</Button>
              </div>
            }
          >
            <form id="cc-caps-form" className={styles.formStack} onSubmit={handleSaveCapabilities} noValidate>
              {modalError && <Notice tone="error" title="Không thể lưu năng lực">{modalError}</Notice>}
              <p className={styles.metaText}>
                Chỉ hiển thị các năng lực tương thích với nhóm cung ứng <strong>{SUPPLIER_KIND_LABELS[activeDetail.kind]}</strong>.
              </p>
              <div className={styles.checkGrid}>
                {CAPABILITIES_BY_KIND[activeDetail.kind].map(cap => {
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
              {(added.length > 0 || removed.length > 0) && (
                <Notice tone={removed.length > 0 ? 'warning' : 'info'} title="Thay đổi năng lực dự kiến">
                  {added.length > 0 && <div><strong>Bổ sung:</strong> {added.map(c => CAPABILITY_LABELS[c]).join(', ')}</div>}
                  {removed.length > 0 && (
                    <div>
                      <strong>Gỡ bỏ:</strong> {removed.map(c => CAPABILITY_LABELS[c]).join(', ')}. Lưu ý: hệ thống sẽ chặn gỡ năng lực nếu vẫn còn dịch vụ/hoạt động hoặc gói đội chưa ngừng áp dụng thuộc năng lực này.
                    </div>
                  )}
                </Notice>
              )}
            </form>
          </Modal>
        )
      })()}

      {/* Create / Edit Draft Contract Modal (Batch 3) */}
      {(modal === 'create-contract' || modal === 'edit-contract') && activeDetail && (
        <Modal
          title={modal === 'create-contract' ? `Tạo hợp đồng nháp — ${activeDetail.name}` : `Cập nhật hợp đồng nháp — ${editingContract?.code ?? ''}`}
          onClose={closeModal}
          busy={mutating}
          dirty={modal === 'edit-contract' ? editContractDirty : createContractDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button
                type="submit"
                form="cc-contract-form"
                tone="primary"
                autoWidth
                busy={mutating}
                disabled={modal === 'edit-contract' && !editContractDirty}
              >
                {modal === 'create-contract' ? 'Tạo hợp đồng' : 'Lưu thay đổi'}
              </Button>
            </div>
          }
        >
          <form
            id="cc-contract-form"
            className={styles.formStack}
            onSubmit={modal === 'create-contract' ? handleCreateContract : handleEditContract}
            noValidate
          >
            {modalError && <Notice tone="error" title="Không thể lưu hợp đồng">{modalError}</Notice>}
            <Field
              htmlFor="con-code"
              label="Mã hợp đồng *"
              hint={modal === 'edit-contract' ? 'Mã hợp đồng không thể thay đổi sau khi tạo.' : 'A–Z, 0–9, _, ., - (tối đa 60 ký tự)'}
              error={fieldErrors.conCode}
            >
              <input
                id="con-code"
                type="text"
                maxLength={60}
                value={conCode}
                onChange={e => {
                  setConCode(e.target.value)
                  if (fieldErrors.conCode) setFieldErrors(prev => ({ ...prev, conCode: undefined }))
                }}
                disabled={mutating || modal === 'edit-contract'}
                placeholder="Ví dụ: HD-2026-001"
              />
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="con-from" label="Hiệu lực từ ngày *" error={fieldErrors.conValidFrom}>
                <CleanCoreDateInput
                  id="con-from"
                  emitSentinels
                  value={conValidFrom}
                  onChangeIso={next => {
                    setConValidFrom(next)
                    if (fieldErrors.conValidFrom) setFieldErrors(prev => ({ ...prev, conValidFrom: undefined }))
                  }}
                  disabled={mutating}
                />
              </Field>
              <Field
                htmlFor="con-to"
                label="Hiệu lực đến ngày *"
                hint="Phải lớn hơn ngày bắt đầu trên 3 tháng."
                error={fieldErrors.conValidTo}
              >
                <CleanCoreDateInput
                  id="con-to"
                  emitSentinels
                  value={conValidTo}
                  onChangeIso={next => {
                    setConValidTo(next)
                    if (fieldErrors.conValidTo) setFieldErrors(prev => ({ ...prev, conValidTo: undefined }))
                  }}
                  disabled={mutating}
                />
              </Field>
            </div>
            {conValidTo && !isIncompleteOrInvalidDateSentinel(conValidTo) && conValidTo < vnToday && (
              <Notice tone="warning" title="Ngày kết thúc hiệu lực đã qua">
                Hợp đồng có ngày kết thúc ({formatVnDateOnly(conValidTo)}) trước hôm nay sẽ không thể gửi duyệt hoặc phê duyệt.
              </Notice>
            )}
            <div className={styles.formGrid}>
              <Field htmlFor="con-signed" label="Ngày ký kết" hint="Bắt buộc trước khi gửi duyệt." error={fieldErrors.conSignedOn}>
                <CleanCoreDateInput
                  id="con-signed"
                  emitSentinels
                  value={conSignedOn}
                  onChangeIso={next => {
                    setConSignedOn(next)
                    if (fieldErrors.conSignedOn) setFieldErrors(prev => ({ ...prev, conSignedOn: undefined }))
                  }}
                  disabled={mutating}
                />
              </Field>
              <Field htmlFor="con-doc" label="Số hiệu văn bản / tham chiếu" hint="Bắt buộc trước khi gửi duyệt (tối đa 2.000 ký tự)." error={fieldErrors.conDocRef}>
                <input
                  id="con-doc"
                  type="text"
                  maxLength={2000}
                  value={conDocRef}
                  onChange={e => {
                    setConDocRef(e.target.value)
                    if (fieldErrors.conDocRef) setFieldErrors(prev => ({ ...prev, conDocRef: undefined }))
                  }}
                  disabled={mutating}
                />
              </Field>
            </div>
            <Field htmlFor="con-terms" label="Tóm tắt điều khoản" hint="Bắt buộc trước khi gửi duyệt (tối đa 20.000 ký tự)." error={fieldErrors.conTerms}>
              <textarea
                id="con-terms"
                rows={3}
                maxLength={20000}
                value={conTerms}
                onChange={e => {
                  setConTerms(e.target.value)
                  if (fieldErrors.conTerms) setFieldErrors(prev => ({ ...prev, conTerms: undefined }))
                }}
                disabled={mutating}
              />
            </Field>
          </form>
        </Modal>
      )}

      {/* Propose Team Modal (Batch 5 — Zero Unsafe Defaults + Successor Version Support) */}
      {modal === 'propose-team' && activeDetail && (
        <Modal
          title={teamPredecessor ? `Đề xuất phiên bản kế nhiệm — ${teamPredecessor.code} (v${teamPredecessor.version + 1})` : 'Đề xuất đội nhân sự'}
          onClose={closeModal}
          busy={mutating}
          dirty={proposeTeamDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-propose-team-form" tone="primary" autoWidth busy={mutating} disabled={modalContractsLoading || proposableModalContracts.length === 0}>
                {teamPredecessor ? 'Gửi đề xuất phiên bản mới' : 'Gửi đề xuất đội'}
              </Button>
            </div>
          }
        >
          <form id="cc-propose-team-form" className={styles.formStack} onSubmit={handleProposeTeam} noValidate>
            {modalError && <Notice tone="error" title="Không thể tạo gói đội">{modalError}</Notice>}
            {teamPredecessor && (
              <Notice tone="info" title={`Kế nhiệm từ ${teamPredecessor.code} · v${teamPredecessor.version}`}>
                Phiên bản mới sẽ tự động mang số hiệu <strong>v{teamPredecessor.version + 1}</strong> và giữ nguyên mã đội cùng phân loại đội theo quy tắc hệ thống. Khi được phê duyệt, phiên bản trước sẽ tự động chuyển sang ngừng áp dụng.
              </Notice>
            )}
            {modalContractsLoading ? (
              <Loading label="Đang tải danh sách hợp đồng…" />
            ) : proposableModalContracts.length === 0 ? (
              <Notice tone="warning" title="Chưa có hợp đồng đủ điều kiện đề xuất">
                Đối tác chưa có hợp đồng ở trạng thái Bản nháp / Đang hiệu lực còn hạn đến hôm nay ({formatVnDateOnly(vnToday)}).
              </Notice>
            ) : (
              <Field htmlFor="team-contract" label="Hợp đồng áp dụng *" error={fieldErrors.teamContractId}>
                <select
                  id="team-contract"
                  value={teamContractId}
                  onChange={e => {
                    setTeamContractId(e.target.value)
                    if (fieldErrors.teamContractId) setFieldErrors(prev => ({ ...prev, teamContractId: undefined }))
                  }}
                  disabled={mutating}
                >
                  <option value="">Chọn hợp đồng còn hạn của đối tác</option>
                  {proposableModalContracts.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.code} ({formatVnDateOnly(c.validFrom)} → {formatVnDateOnly(c.validTo)}) · {formatContractStatusLabel(c)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <div className={styles.formGrid}>
              <Field
                htmlFor="team-code"
                label={teamPredecessor ? 'Mã gói đội *' : 'Mã gói đội (tùy chọn)'}
                hint={teamPredecessor ? 'Giữ nguyên mã gói đội gốc cho phiên bản kế nhiệm.' : 'Có thể bỏ trống để hệ thống tự sinh mã (hoặc nhập A–Z, 0–9, _, ., - tối đa 60 ký tự).'}
                error={fieldErrors.teamCode}
              >
                <input
                  id="team-code"
                  type="text"
                  maxLength={60}
                  value={teamCode}
                  onChange={e => {
                    setTeamCode(e.target.value)
                    if (fieldErrors.teamCode) setFieldErrors(prev => ({ ...prev, teamCode: undefined }))
                  }}
                  disabled={mutating || Boolean(teamPredecessor)}
                  placeholder={teamPredecessor ? undefined : 'Để trống để hệ thống tự sinh mã'}
                />
              </Field>
              <Field
                htmlFor="team-type"
                label="Loại đội *"
                hint={teamPredecessor ? 'Phân loại đội giữ nguyên theo phiên bản trước.' : undefined}
                error={fieldErrors.teamType}
              >
                <select
                  id="team-type"
                  value={teamType}
                  onChange={e => {
                    setTeamType(e.target.value as CrewTeamType)
                    if (fieldErrors.teamType) setFieldErrors(prev => ({ ...prev, teamType: undefined }))
                  }}
                  disabled={mutating || Boolean(teamPredecessor)}
                >
                  {(teamPredecessor
                    ? [teamPredecessor.teamType]
                    : getAllowedCrewTeamTypes(activeDetail).length > 0
                      ? getAllowedCrewTeamTypes(activeDetail)
                      : (['SHIP_CREW', 'HOUSEKEEPING_CREW'] as const)
                  ).map(tt => (
                    <option key={tt} value={tt}>
                      {TEAM_TYPE_LABELS[tt]}
                      {!teamPredecessor && !isTeamTypeAllowedByCapabilities(tt, activeDetail.capabilities) ? ' (Chưa cấp năng lực)' : ''}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field htmlFor="team-name" label="Tên gói đội *" error={fieldErrors.teamName}>
              <input
                id="team-name"
                type="text"
                maxLength={200}
                value={teamName}
                onChange={e => {
                  setTeamName(e.target.value)
                  if (fieldErrors.teamName) setFieldErrors(prev => ({ ...prev, teamName: undefined }))
                }}
                disabled={mutating}
                placeholder="Nhập tên gói đội thuê ngoài"
              />
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="team-headcount" label="Số người tham chiếu *" error={fieldErrors.teamHeadcount}>
                <input
                  id="team-headcount"
                  type="number"
                  min={1}
                  value={teamHeadcount}
                  onChange={e => {
                    setTeamHeadcount(e.target.value)
                    if (fieldErrors.teamHeadcount) setFieldErrors(prev => ({ ...prev, teamHeadcount: undefined }))
                  }}
                  disabled={mutating}
                  placeholder="Ví dụ: 10"
                />
              </Field>
              <Field
                htmlFor="team-rate"
                label="Đơn giá / ngày (VNĐ) *"
                hint={parseExactVnd(teamRateVnd) !== null ? `Hiển thị: ${formatVnd(parseExactVnd(teamRateVnd)!)}` : 'Nhập số nguyên VNĐ không âm.'}
                error={fieldErrors.teamRateVnd}
              >
                <input
                  id="team-rate"
                  type="text"
                  value={teamRateVnd}
                  onChange={e => {
                    setTeamRateVnd(e.target.value)
                    if (fieldErrors.teamRateVnd) setFieldErrors(prev => ({ ...prev, teamRateVnd: undefined }))
                  }}
                  disabled={mutating}
                  placeholder="Ví dụ: 15.000.000"
                />
              </Field>
            </div>
            <Field htmlFor="team-contact" label="Đại diện đội" error={fieldErrors.teamContact}>
              <input
                id="team-contact"
                type="text"
                maxLength={200}
                value={teamContact}
                onChange={e => {
                  setTeamContact(e.target.value)
                  if (fieldErrors.teamContact) setFieldErrors(prev => ({ ...prev, teamContact: undefined }))
                }}
                disabled={mutating}
              />
            </Field>
          </form>
        </Modal>
      )}

      {/* Unified Business Confirmation Modal (Batches 2, 3, 5 + Stage 3 Prerequisite Guards & Blockers) */}
      {confirmAction && activeDetail && (() => {
        const isDanger =
          confirmAction.kind === 'supplier-deactivate'
          || (confirmAction.kind === 'contract' && confirmAction.action === 'terminate')
          || (confirmAction.kind === 'rate' && confirmAction.action === 'reject')

        const title =
          confirmAction.kind === 'supplier-activate'
            ? 'Xác nhận kích hoạt đối tác'
            : confirmAction.kind === 'supplier-deactivate'
              ? 'Xác nhận ngừng hoạt động đối tác'
              : confirmAction.kind === 'contract'
                ? confirmAction.action === 'submit'
                  ? 'Xác nhận gửi duyệt hợp đồng'
                  : confirmAction.action === 'approve'
                    ? 'Xác nhận phê duyệt hợp đồng'
                    : 'Xác nhận chấm dứt hợp đồng'
                : confirmAction.kind === 'rate'
                  ? confirmAction.action === 'approve'
                    ? 'Xác nhận phê duyệt đơn giá thỏa thuận'
                    : confirmAction.action === 'reject'
                      ? 'Xác nhận từ chối đơn giá'
                      : 'Xác nhận ngừng áp dụng đơn giá'
                  : confirmAction.action === 'approve'
                    ? 'Xác nhận phê duyệt đội thuê ngoài'
                    : 'Xác nhận ngừng áp dụng đội thuê ngoài'

        const confirmLabel =
          confirmAction.kind === 'supplier-activate'
            ? 'Kích hoạt đối tác'
            : confirmAction.kind === 'supplier-deactivate'
              ? 'Ngừng hoạt động'
              : confirmAction.kind === 'contract'
                ? confirmAction.action === 'submit'
                  ? 'Gửi duyệt'
                  : confirmAction.action === 'approve'
                    ? 'Phê duyệt hợp đồng'
                    : 'Chấm dứt hợp đồng'
                : confirmAction.kind === 'rate'
                  ? confirmAction.action === 'approve'
                    ? 'Phê duyệt đơn giá'
                    : confirmAction.action === 'reject'
                      ? 'Từ chối đơn giá'
                      : 'Ngừng áp dụng'
                  : confirmAction.action === 'approve'
                    ? 'Phê duyệt đội'
                    : 'Ngừng áp dụng'

        const rateBreakdown =
          confirmAction.kind === 'rate'
            ? computeCommissionBreakdownVnd(confirmAction.rate.priceVnd, confirmAction.rate.commissionRate * 100)
            : null
        const rateOffering = confirmAction.kind === 'rate' ? offeringLookup.get(confirmAction.rate.offeringId) : null
        const rateOfferingName =
          confirmAction.kind === 'rate'
            ? (confirmAction.rate.offeringName ?? rateOffering?.name ?? null)
            : null
        const rateOfferingCode =
          confirmAction.kind === 'rate'
            ? (confirmAction.rate.offeringCode ?? rateOffering?.code ?? null)
            : null

        const supplierActivateMissingCap =
          confirmAction.kind === 'supplier-activate' && confirmAction.supplier.capabilities.length === 0
        const contractSubmitBlockers =
          confirmAction.kind === 'contract' && confirmAction.action === 'submit'
            ? getContractSubmitBlockers(confirmAction.contract, vnToday)
            : []
        const contractApproveBlockers =
          confirmAction.kind === 'contract' && confirmAction.action === 'approve'
            ? getContractApproveBlockers(confirmAction.contract, activeDetail.status, vnToday)
            : []
        const rateApproveBlockers =
          confirmAction.kind === 'rate' && confirmAction.action === 'approve'
            ? getRateApproveBlockers({
                supplierStatus: activeDetail.status,
                contract: confirmAction.contract,
                rate: confirmAction.rate,
                offeringStatus: rateOffering?.status ?? null,
                vnToday,
              })
            : []
        const confirmBlocked =
          supplierActivateMissingCap
          || contractSubmitBlockers.length > 0
          || contractApproveBlockers.length > 0
          || rateApproveBlockers.length > 0

        return (
          <Modal
            title={title}
            onClose={closeModal}
            busy={mutating}
            protectChanges={false}
            footer={
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
                <Button
                  type="button"
                  tone={isDanger ? 'danger' : 'primary'}
                  autoWidth
                  busy={mutating}
                  disabled={confirmBlocked}
                  onClick={() => void handleConfirmSubmit()}
                >
                  {confirmLabel}
                </Button>
              </div>
            }
          >
            <div className={styles.formStack}>
              {modalError && (
                <Notice tone="error" title="Thao tác chưa hoàn tất">
                  <div>{modalError}</div>
                  {confirmBlockers.length > 0 && (
                    <ul className={styles.blockerList}>
                      {confirmBlockers.map(b => (
                        <li key={`${b.entityType}-${b.entityId}`}>
                          Chuyến <strong>{b.entityCode}</strong> ({formatCatalogBlockerStatusVi(b.entityStatus)})
                        </li>
                      ))}
                    </ul>
                  )}
                </Notice>
              )}

              {confirmAction.kind === 'supplier-activate' && (
                <>
                  <div className={styles.confirmBox}>
                    <div><span className={styles.confirmLabel}>Đối tác</span><strong>{confirmAction.supplier.name} ({confirmAction.supplier.code})</strong></div>
                    <div><span className={styles.confirmLabel}>Năng lực đã khai báo</span><strong>{confirmAction.supplier.capabilities.map(c => CAPABILITY_LABELS[c]).join(', ') || 'Chưa khai báo'}</strong></div>
                  </div>
                  {supplierActivateMissingCap ? (
                    <Notice tone="warning" title="Chưa thể kích hoạt đối tác">
                      <div>Cần khai báo tối thiểu 1 năng lực cung ứng trước khi kích hoạt đối tác.</div>
                      <div className={styles.inlineActions}>
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          onClick={() => {
                            setConfirmAction(null)
                            setSelectedCaps([...activeDetail.capabilities])
                            setModalError(null)
                            setModal('capabilities')
                          }}
                        >
                          Mở cấu hình năng lực
                        </Button>
                      </div>
                    </Notice>
                  ) : (
                    <Notice tone="info" title="Tác động">
                      Đối tác sẽ chuyển sang trạng thái <strong>Đang hoạt động</strong> để tiếp tục thiết lập hợp đồng và cung ứng dịch vụ.
                    </Notice>
                  )}
                </>
              )}

              {confirmAction.kind === 'supplier-deactivate' && (
                <>
                  <div className={styles.confirmBox}>
                    <div><span className={styles.confirmLabel}>Đối tác</span><strong>{confirmAction.supplier.name} ({confirmAction.supplier.code})</strong></div>
                    <div><span className={styles.confirmLabel}>Trạng thái hiện tại</span><strong>{formatCatalogStatusLabel(confirmAction.supplier.status)}</strong></div>
                  </div>
                  <Notice tone="warning" title="Tác động & điều kiện tiên quyết">
                    Khi ngừng hoạt động đối tác này, toàn bộ tài khoản đăng nhập liên kết sẽ bị vô hiệu hóa, lời mời chờ kích hoạt bị hủy và phiên hoạt động bị thu hồi (không tự bật lại khi kích hoạt lại đối tác). Yêu cầu đã ngừng các dịch vụ đang hoạt động, chấm dứt hợp đồng còn hiệu lực và ngừng các gói đội đã phê duyệt trước khi thực hiện.
                  </Notice>
                </>
              )}

              {confirmAction.kind === 'contract' && (
                <>
                  <div className={styles.confirmBox}>
                    <div><span className={styles.confirmLabel}>Đối tác</span><strong>{activeDetail.name} ({activeDetail.code})</strong></div>
                    <div><span className={styles.confirmLabel}>Hợp đồng</span><strong>{confirmAction.contract.code}</strong></div>
                    <div><span className={styles.confirmLabel}>Kỳ hiệu lực</span><strong>{formatVnDateOnly(confirmAction.contract.validFrom)} → {formatVnDateOnly(confirmAction.contract.validTo)}</strong></div>
                    <div><span className={styles.confirmLabel}>Ngày ký</span><strong>{confirmAction.contract.signedOn ? formatVnDateOnly(confirmAction.contract.signedOn) : 'Chưa khai báo'}</strong></div>
                    <div><span className={styles.confirmLabel}>Tài liệu tham chiếu</span><strong>{confirmAction.contract.documentRef?.trim() || 'Chưa khai báo'}</strong></div>
                    <div><span className={styles.confirmLabel}>Điều khoản hợp đồng</span><strong>{confirmAction.contract.terms?.trim() || 'Chưa khai báo'}</strong></div>
                    <div><span className={styles.confirmLabel}>Trạng thái hiện tại</span><strong>{formatContractStatusLabel(confirmAction.contract)}</strong></div>
                  </div>
                  {contractSubmitBlockers.length > 0 && (
                    <Notice tone="warning" title="Thiếu thông tin bắt buộc để gửi duyệt">
                      <ul className={styles.blockerList}>
                        {contractSubmitBlockers.map(reason => <li key={reason}>{reason}</li>)}
                      </ul>
                      <div className={styles.inlineActions}>
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          onClick={() => {
                            const c = confirmAction.contract
                            setConfirmAction(null)
                            setEditingContract(c)
                            setConCode(c.code)
                            setConValidFrom(c.validFrom)
                            setConValidTo(c.validTo)
                            setConSignedOn(c.signedOn ?? '')
                            setConDocRef(c.documentRef ?? '')
                            setConTerms(c.terms ?? '')
                            setFieldErrors({})
                            setModalError(null)
                            setModal('edit-contract')
                          }}
                        >
                          Chỉnh sửa hợp đồng nháp
                        </Button>
                      </div>
                    </Notice>
                  )}
                  {contractApproveBlockers.length > 0 && (
                    <Notice tone="warning" title="Chưa đủ điều kiện phê duyệt hợp đồng">
                      <ul className={styles.blockerList}>
                        {contractApproveBlockers.map(reason => <li key={reason}>{reason}</li>)}
                      </ul>
                    </Notice>
                  )}
                  {contractSubmitBlockers.length === 0 && contractApproveBlockers.length === 0 && (
                    <Notice tone={isDanger ? 'warning' : 'info'} title="Lưu ý nghiệp vụ">
                      {confirmAction.action === 'submit'
                        ? 'Hợp đồng sẽ được chuyển cho Quản lý tài chính xem xét phê duyệt. Sau khi gửi duyệt sẽ không thể chỉnh sửa bản nháp.'
                        : confirmAction.action === 'approve'
                          ? 'Hợp đồng sẽ chuyển sang Đang hiệu lực. Các đơn giá đề xuất thuộc hợp đồng vẫn cần được phê duyệt riêng từng mục.'
                          : 'Hợp đồng sẽ chuyển sang Đã chấm dứt và không thể tiếp tục áp dụng cho các đơn giá mới. Nếu còn chuyến đã duyệt/đang vận hành cam kết hợp đồng này, hệ thống sẽ chặn thao tác.'}
                    </Notice>
                  )}
                </>
              )}

              {confirmAction.kind === 'rate' && (
                <>
                  <div className={styles.confirmBox}>
                    <div><span className={styles.confirmLabel}>Đối tác</span><strong>{activeDetail.name} ({activeDetail.code})</strong></div>
                    <div><span className={styles.confirmLabel}>Hợp đồng</span><strong>{confirmAction.contract.code}</strong></div>
                    <div><span className={styles.confirmLabel}>Dịch vụ / Hoạt động</span><strong>{rateOfferingName ? (rateOfferingCode ? `${rateOfferingName} (${rateOfferingCode})` : rateOfferingName) : 'Dịch vụ thuộc hợp đồng'}</strong></div>
                    <div><span className={styles.confirmLabel}>Hiệu lực áp dụng</span><strong>{formatVnDateOnly(confirmAction.rate.effectiveFrom)} → {formatVnDateOnly(confirmAction.rate.effectiveTo)}</strong></div>
                    <div><span className={styles.confirmLabel}>Đơn giá thỏa thuận</span><strong>{formatVnd(confirmAction.rate.priceVnd)}</strong></div>
                    <div><span className={styles.confirmLabel}>Tỷ lệ hoa hồng</span><strong>{Number((confirmAction.rate.commissionRate * 100).toFixed(4))}%</strong></div>
                    {rateBreakdown && (
                      <>
                        <div><span className={styles.confirmLabel}>Hoa hồng công ty</span><strong>{formatVnd(rateBreakdown.companyCommissionVnd)}</strong></div>
                        <div><span className={styles.confirmLabel}>Phải trả nhà cung cấp</span><strong>{formatVnd(rateBreakdown.supplierPayableVnd)}</strong></div>
                      </>
                    )}
                  </div>
                  {rateApproveBlockers.length > 0 ? (
                    <Notice tone="warning" title="Chưa đủ điều kiện phê duyệt đơn giá">
                      <ul className={styles.blockerList}>
                        {rateApproveBlockers.map(reason => <li key={reason}>{reason}</li>)}
                      </ul>
                    </Notice>
                  ) : (
                    <Notice tone={isDanger ? 'warning' : 'info'} title="Xác nhận quyết định tài chính">
                      {confirmAction.action === 'approve'
                        ? 'Đơn giá này sẽ được phê duyệt làm căn cứ áp dụng thương mại trong kỳ hiệu lực đã khai báo (không được chồng lấn ngày với đơn giá đã duyệt trước đó của cùng dịch vụ).'
                        : confirmAction.action === 'reject'
                          ? 'Đơn giá đề xuất sẽ chuyển sang trạng thái Từ chối.'
                          : 'Đơn giá sẽ chuyển sang Ngừng áp dụng cho các kế hoạch mới (hệ thống sẽ chặn nếu còn chuyến đã duyệt/đang vận hành sử dụng đơn giá này).'}
                    </Notice>
                  )}
                </>
              )}

              {confirmAction.kind === 'team' && (
                <>
                  <div className={styles.confirmBox}>
                    <div><span className={styles.confirmLabel}>Gói đội</span><strong>{confirmAction.team.name} ({confirmAction.team.code} · v{confirmAction.team.version})</strong></div>
                    <div><span className={styles.confirmLabel}>Phân loại</span><strong>{TEAM_TYPE_LABELS[confirmAction.team.teamType]}</strong></div>
                    <div><span className={styles.confirmLabel}>Số người tham chiếu</span><strong>{confirmAction.team.headcount} người</strong></div>
                    <div><span className={styles.confirmLabel}>Đơn giá / ngày</span><strong>{confirmAction.team.pricePerDayVnd === null ? 'Không hiển thị' : formatVnd(confirmAction.team.pricePerDayVnd)}</strong></div>
                  </div>
                  <Notice tone={confirmAction.action === 'approve' && confirmAction.team.previousTeamId ? 'warning' : 'info'} title="Tác động">
                    {confirmAction.action === 'approve'
                      ? confirmAction.team.previousTeamId
                        ? 'Đây là phiên bản kế nhiệm: khi phê duyệt, phiên bản trước sẽ tự động chuyển sang Ngừng áp dụng. Hợp đồng áp dụng phải đang trong kỳ hiệu lực hiện tại.'
                        : 'Gói đội thuê ngoài sẽ chuyển sang Đã phê duyệt để điều phối theo kế hoạch chuyến.'
                      : 'Gói đội thuê ngoài sẽ chuyển sang Ngừng áp dụng (hệ thống sẽ chặn nếu còn chuyến đã duyệt/đang vận hành đang cam kết gói đội này).'}
                  </Notice>
                </>
              )}
            </div>
          </Modal>
        )
      })()}
    </div>
  )
}
