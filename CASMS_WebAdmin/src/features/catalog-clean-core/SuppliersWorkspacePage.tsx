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
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { isCleanCoreUuid, isIncompleteOrInvalidDateSentinel } from '@/shared/lib/clean-core-date-input'
import {
  computeCommissionBreakdownVnd,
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
  listAllOfferings,
  listAllSupplierContracts,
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
      if (pageSize !== 20) next.set('size', String(pageSize))
      setSearchParams(next, { replace: true })
    }, 300)
    return () => window.clearTimeout(timer)
  }, [draftQuery, appliedQuery, routeSupplierId, pageSize, setSearchParams])

  // List state
  const listKey = `${mode}|${appliedQuery}|${page}|${pageSize}|${reloadTick}`
  const [suppliersPage, setSuppliersPage] = useState<CatalogPage<SupplierProfile> | null>(null)
  const [settledListKey, setSettledListKey] = useState('')
  const [listError, setListError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null)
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
  const detailScopeKey = `${mode}|${routeSupplierId ?? ''}`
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

  const [actionErrorState, setActionErrorState] = useState<{ scope: string; message: string | null }>({ scope: '', message: null })
  const actionError = actionErrorState.scope === detailScopeKey ? actionErrorState.message : null
  const setActionError = (message: string | null) => setActionErrorState({ scope: detailScopeKey, message })

  // Modals & synchronous submission lock (prevents double-click duplicate mutations)
  const [modal, setModal] = useState<'create-supplier' | 'edit-supplier' | 'capabilities' | 'create-contract' | 'edit-contract' | 'propose-team' | null>(null)
  const [confirmAction, setConfirmAction] = useState<ConfirmActionState | null>(null)
  const [mutating, setMutating] = useState(false)
  const mutatingRef = useRef(false)
  const contractsSectionRef = useRef<HTMLDivElement | null>(null)
  const ratesSectionRef = useRef<HTMLDivElement | null>(null)
  const [modalError, setModalError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string | undefined>>({})
  const [allContractsForModal, setAllContractsForModal] = useState<readonly SupplierContract[]>([])
  const [modalContractsLoading, setModalContractsLoading] = useState(false)
  const [editingContract, setEditingContract] = useState<SupplierContract | null>(null)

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

  const isDetailView = Boolean(routeSupplierId)
  const listLoading = settledListKey !== listKey
  const vnToday = todayVnLocalDate()

  function updateListUrl(nextQ: string, nextPage: number, nextSize: number = pageSize) {
    const next = new URLSearchParams()
    const trimmed = nextQ.trim()
    if (trimmed) next.set('q', trimmed)
    if (nextPage > 0) next.set('page', String(nextPage + 1))
    if (nextSize !== 20) next.set('size', String(nextSize))
    setSearchParams(next, { replace: false })
  }

  // Fetch suppliers list
  useEffect(() => {
    if (isDetailView || invalidRouteSupplierId) return
    const controller = new AbortController()
    const seq = ++listSeqRef.current
    listSuppliers({ q: appliedQuery, page, size: pageSize, signal: controller.signal })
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
  }, [isDetailView, invalidRouteSupplierId, appliedQuery, page, pageSize, listKey])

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
  }, [routeSupplierId, isAsm, appliedUseFrom, appliedUseTo, teamsPageIdx, teamsReqKey])

  function closeModal() {
    if (!mutatingRef.current) {
      setModal(null)
      setConfirmAction(null)
      setEditingContract(null)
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
    updateListUrl('', 0, 20)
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
    if (!isEdit && !supCode.trim()) errs.supCode = 'Vui lòng nhập mã đối tác.'
    if (!supName.trim()) errs.supName = 'Vui lòng nhập tên đối tác.'
    else if (supName.trim().length > 200) errs.supName = 'Tên đối tác không vượt quá 200 ký tự.'
    if (supContactName.trim().length > 200) errs.supContactName = 'Tên người liên hệ không vượt quá 200 ký tự.'
    if (supContactEmail.trim() && !EMAIL_RE.test(supContactEmail.trim())) {
      errs.supContactEmail = 'Địa chỉ email liên hệ không đúng định dạng (ví dụ: lienhe@doitac.vn).'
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

  async function openProposeTeamModal() {
    if (!routeSupplierId) return
    setTeamCode('')
    setTeamName('')
    setTeamType('SHIP_CREW')
    setTeamHeadcount('')
    setTeamRateVnd('')
    setTeamContact('')
    setTeamContractId('')
    setFieldErrors({})
    setModalError(null)
    setModal('propose-team')
    setModalContractsLoading(true)
    try {
      const allContracts = await listAllSupplierContracts({ supplierId: routeSupplierId })
      setAllContractsForModal(allContracts)
      // Only pre-select if there is exactly 1 contract; otherwise require deliberate selection (05-B)
      setTeamContractId(allContracts.length === 1 ? allContracts[0].id : '')
    } catch (err) {
      setAllContractsForModal([])
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải đầy đủ danh sách hợp đồng.')
    } finally {
      setModalContractsLoading(false)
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
      setFeedback({ title: 'Đã tạo hồ sơ đối tác', message: `Đối tác ${created.name} (${created.code}) đã được tạo ở trạng thái Bản nháp.` })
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
      if (err instanceof CleanCoreApiError && err.code) {
        setModalError(err.message)
      } else if (err instanceof CleanCoreApiError && err.status === 409) {
        setModalError('Hồ sơ đối tác vừa thay đổi từ phiên khác. Vui lòng tải lại trước khi lưu năng lực.')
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
        setModalError('Hợp đồng vừa thay đổi từ phiên khác. Vui lòng tải lại trước khi lưu.')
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
    setActionError(null)
    try {
      if (confirmAction.kind === 'supplier-activate' || confirmAction.kind === 'supplier-deactivate') {
        const action = confirmAction.kind === 'supplier-activate' ? 'activate' : 'deactivate'
        const updated = await transitionSupplierStatus({
          supplierId: confirmAction.supplier.id,
          action,
          revision: confirmAction.supplier.revision,
        })
        setHeaderState({ key: headerReqKey, detail: updated, error: null })
        setFeedback({
          title: action === 'activate' ? 'Đã kích hoạt đối tác' : 'Đã ngừng hoạt động đối tác',
          message: `Trạng thái đối tác ${updated.name} (${updated.code}) đã được cập nhật.`,
        })
        setConfirmAction(null)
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
        setFeedback({
          title: action === 'submit' ? 'Đã gửi duyệt hợp đồng' : action === 'approve' ? 'Đã phê duyệt hợp đồng' : 'Đã chấm dứt hợp đồng',
          message: `Hợp đồng ${updated.code}: ${formatContractStatusLabel(updated)}.`,
        })
        setConfirmAction(null)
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
        setTeamsTick(t => t + 1)
      }
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.code) {
        setModalError(err.message)
      } else if (err instanceof CleanCoreApiError && err.status === 409) {
        setModalError('Dữ liệu đã thay đổi bởi phiên làm việc khác hoặc đang có ràng buộc nghiệp vụ. Vui lòng tải lại và kiểm tra trước khi thực hiện lại.')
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
    if (!teamContractId) errs.teamContractId = 'Vui lòng chọn hợp đồng áp dụng.'
    if (!teamCode.trim()) errs.teamCode = 'Vui lòng nhập mã gói đội.'
    if (!teamName.trim()) errs.teamName = 'Vui lòng nhập tên gói đội.'
    if (!/^\d+$/.test(teamHeadcount.trim()) || !Number.isSafeInteger(headcount) || headcount < 1) {
      errs.teamHeadcount = 'Vui lòng nhập số người là số nguyên dương.'
    }
    if (rate === null) errs.teamRateVnd = 'Vui lòng nhập đơn giá / ngày là số nguyên VNĐ không âm.'
    setFieldErrors(errs)
    if (Object.keys(errs).length > 0 || rate === null) return

    const normalizedTeamCode = teamCode.trim().toUpperCase()
    const duplicateLocalTeam = teams.find(t => t.code.toUpperCase() === normalizedTeamCode)
    if (duplicateLocalTeam) {
      setFieldErrors({ teamCode: `Mã gói đội "${normalizedTeamCode}" đã tồn tại (${duplicateLocalTeam.name}).` })
      setModalError(`Mã gói đội "${normalizedTeamCode}" đã tồn tại. Vui lòng nhập mã gói đội mới.`)
      return
    }

    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      const created = await proposeCrewTeam({
        supplierId: supplierDetail.id,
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
      setTeamsTick(t => t + 1)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.code) {
        setModalError(err.message)
      } else if (err instanceof CleanCoreApiError && err.status === 409) {
        setModalError(
          `Không thể đề xuất gói đội: mã gói đội "${normalizedTeamCode}" đã tồn tại trong hệ thống, hoặc hợp đồng áp dụng đã hết hạn / không còn ở trạng thái cho phép đề xuất. Vui lòng kiểm tra mã đội và thời hạn hợp đồng.`,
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
  const ratesReadyForSelection = Boolean(ratesReqKey && ratesState.key === ratesReqKey && !ratesLoading && !ratesError)
  const hasActiveWindow = Boolean(appliedUseFrom && appliedUseTo)

  const formatPlanningBlockerVi = (reason: string): string => {
    switch (reason) {
      case 'SUPPLIER_NOT_ACTIVE': return 'Đối tác chưa ở trạng thái hoạt động'
      case 'CONTRACT_NOT_ACTIVE': return 'Hợp đồng chưa ở trạng thái đang hiệu lực'
      case 'CONTRACT_DATE_OUT_OF_RANGE': return 'Khoảng sử dụng nằm ngoài thời hạn hợp đồng'
      case 'OFFERING_NOT_ACTIVE': return 'Dịch vụ chưa ở trạng thái đang hoạt động'
      case 'TEAM_NOT_APPROVED': return 'Đội thuê ngoài chưa được phê duyệt'
      default: return 'Chưa đáp ứng điều kiện áp dụng cho khoảng ngày chọn'
    }
  }

  const renderContractEligibility = (c: SupplierContract) => {
    if (c.status !== 'ACTIVE') {
      if (c.eligible === true || c.planningEligible === true) {
        return 'Chưa đồng bộ trạng thái (cần tải lại)'
      }
      if (c.status === 'TERMINATED') return 'Không còn hiệu lực'
      return c.submittedAt ? 'Chờ phê duyệt hợp đồng' : 'Chưa hiệu lực (bản nháp)'
    }
    if (hasActiveWindow) {
      if (c.planningBlockerReason) return formatPlanningBlockerVi(c.planningBlockerReason)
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
                  {(draftQuery || appliedQuery || page > 0 || pageSize !== 20) && (
                    <Button type="button" tone="text" autoWidth onClick={handleResetListFilters}>
                      Đặt lại
                    </Button>
                  )}
                </div>
              }
            >
              <Field htmlFor="sup-search" label="Tên hoặc mã đối tác">
                <input
                  id="sup-search"
                  type="search"
                  maxLength={100}
                  placeholder="Nhập tên hoặc mã đối tác…"
                  value={draftQuery}
                  onChange={e => setDraftQuery(e.target.value)}
                />
              </Field>
            </ListFilters>

            {appliedQuery && !listError && (
              <div className={styles.filterSummaryBar}>
                <div className={styles.filterChips}>
                  <span className={styles.filterChip}>Từ khóa: “{appliedQuery}”</span>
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
              appliedQuery ? (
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
                    ))}
                  </DataTable>
                </div>

                <div className={styles.mobileList} aria-label="Danh sách đối tác">
                  {suppliersPage.items.map(sup => (
                    <article key={sup.id} className={styles.mobileCard}>
                      <div className={styles.mobileCardTop}>
                        <EntityIdentity name={sup.name} code={sup.code} />
                        <Badge label={formatCatalogStatusLabel(sup.status)} tone={statusTone(sup.status)} />
                      </div>
                      <div className={styles.mobileCardMeta}>
                        <span>{SUPPLIER_KIND_LABELS[sup.kind]}</span>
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
                  ))}
                </div>

                <HrPagination
                  page={page + 1}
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
                  Hợp đồng{contractsPage ? ` (${contractsPage.total})` : ''}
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
                      Dịch vụ & hoạt động{offeringsPage ? ` (${offeringsPage.total})` : ''}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'teams'}
                      className={`${styles.tabButton} ${activeTab === 'teams' ? styles.tabButtonActive : ''}`.trim()}
                      onClick={() => setActiveTab('teams')}
                    >
                      Đội thuê ngoài{teamsPage ? ` (${teamsPage.total})` : ''}
                    </button>
                  </>
                )}
              </div>

              {activeTab === 'overview' && isAsm && (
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
                      : activeDetail.capabilities.map(c => CAPABILITY_LABELS[c] ?? c).join(', ')}
                  </div>
                </div>
              )}

              {activeTab === 'contracts' && (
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
                        <DataTable label="Danh sách hợp đồng" headers={['Mã hợp đồng', 'Kỳ hiệu lực', 'Trạng thái hợp đồng', 'Khả năng áp dụng', '']}>
                          {contracts.map(c => {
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
                        {contracts.map(c => {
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
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          padding: '10px 14px',
                          marginBottom: 12,
                          borderRadius: 8,
                          background: 'var(--surface-warm, #f3ebdd)',
                          border: '1px solid var(--border-soft, #d5e0e4)',
                        }}
                      >
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: '0.875rem' }}>
                          <span>
                            Đối tác: <strong>{activeDetail.name} ({activeDetail.code})</strong>
                          </span>
                          <span>·</span>
                          <span>
                            Thời hạn hợp đồng: <strong>{formatVnDateOnly(selectedContract.validFrom)} → {formatVnDateOnly(selectedContract.validTo)}</strong>
                          </span>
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
                          <DataTable
                            label="Đơn giá thỏa thuận"
                            headers={['Dịch vụ / Hoạt động', 'Đơn giá thỏa thuận', 'Tỷ lệ hoa hồng', 'Thời hạn áp dụng', 'Trạng thái', '']}
                            numericColumns={[1, 2]}
                            compact
                            stickyLastColumn
                          >
                            {rates.map(r => {
                              const off = offeringLookup.get(r.offeringId)
                              const offName = r.offeringName ?? off?.name ?? 'Dịch vụ thuộc hợp đồng'
                              const offCode = r.offeringCode ?? off?.code ?? null
                              const withinContract =
                                r.effectiveFrom >= selectedContract.validFrom
                                && r.effectiveTo <= selectedContract.validTo
                              const rateTemporal =
                                r.effectiveTo < vnToday
                                  ? { label: 'Đã hết hiệu lực', tone: 'warning' as const }
                                  : !withinContract
                                    ? { label: 'Ngoài thời hạn HĐ', tone: 'warning' as const }
                                    : { label: 'Trong kỳ hợp đồng', tone: 'success' as const }
                              return (
                                <tr key={r.id}>
                                  <td style={{ maxWidth: 240 }}>
                                    <EntityIdentity name={offName} code={offCode} />
                                  </td>
                                  <td className={styles.numericCell}><strong>{formatVnd(r.priceVnd)}</strong></td>
                                  <td className={styles.numericCell}>{Number((r.commissionRate * 100).toFixed(4))}%</td>
                                  <td className={styles.nowrap}>
                                    <div>{formatVnDateOnly(r.effectiveFrom)} → {formatVnDateOnly(r.effectiveTo)}</div>
                                    <Badge label={rateTemporal.label} tone={rateTemporal.tone} />
                                  </td>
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
                                              disabled={mutating || !ratesReadyForSelection || selectedContract.status !== 'ACTIVE'}
                                              onClick={() => {
                                                setModalError(null)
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

              {activeTab === 'offerings' && isAsm && (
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

              {activeTab === 'teams' && isAsm && (
                <div className={styles.stack}>
                  {commercialWindowBlock}

                  <div className={styles.actionRow}>
                    <Button
                      type="button"
                      tone="primary"
                      size="compact"
                      autoWidth
                      disabled={(contractsPage?.total ?? 0) === 0}
                      onClick={() => void openProposeTeamModal()}
                    >
                      Đề xuất đội nhân sự
                    </Button>
                  </div>
                  {(contractsPage?.total ?? 0) === 0 && !contractsLoading && !contractsError && (
                    <p className={styles.metaText}>
                      Cần có tối thiểu một hợp đồng với đối tác trước khi đề xuất gói đội nhân sự thuê ngoài.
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
                          headers={['Gói đội', 'Phân loại', 'Số người', 'Đơn giá / ngày', 'Trạng thái', '']}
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
                                        setConfirmAction({ kind: 'team', team: t, action: 'retire' })
                                      }}
                                    >
                                      Ngừng áp dụng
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
                              <EntityIdentity name={t.name} code={t.code} />
                              <Badge label={formatCatalogStatusLabel(t.status)} tone={statusTone(t.status)} />
                            </div>
                            <div className={styles.mobileCardMeta}>
                              <span>{TEAM_TYPE_LABELS[t.teamType]}</span>
                              <span>{t.headcount} người</span>
                              <span>{t.pricePerDayVnd === null ? 'Đơn giá: Không hiển thị' : `${formatVnd(t.pricePerDayVnd)} / ngày`}</span>
                            </div>
                            {(t.status === 'PROPOSED' || t.status === 'APPROVED') && (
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
                                      setConfirmAction({ kind: 'team', team: t, action: 'retire' })
                                    }}
                                  >
                                    Ngừng áp dụng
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
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button
                type="submit"
                form="cc-supplier-form"
                tone="primary"
                autoWidth
                busy={mutating}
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
                  hint={modal === 'edit-supplier' ? 'Mã đối tác không thể thay đổi sau khi tạo.' : undefined}
                  error={fieldErrors.supCode}
                >
                  <input
                    id="sup-code"
                    type="text"
                    value={supCode}
                    onChange={e => setSupCode(e.target.value)}
                    disabled={mutating || modal === 'edit-supplier'}
                    placeholder="Ví dụ: SUP-HL01"
                  />
                </Field>
                <Field htmlFor="sup-kind" label="Nhóm cung ứng *">
                  <select id="sup-kind" value={supKind} onChange={e => setSupKind(e.target.value as SupplierKind)} disabled={mutating}>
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
                  onChange={e => setSupName(e.target.value)}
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
                  onChange={e => setSupContactName(e.target.value)}
                  disabled={mutating}
                />
              </Field>
              <div className={styles.formGrid}>
                <Field htmlFor="sup-contact-email" label="Email liên hệ" error={fieldErrors.supContactEmail}>
                  <input
                    id="sup-contact-email"
                    type="email"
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
            footer={
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
                <Button type="submit" form="cc-caps-form" tone="primary" autoWidth busy={mutating}>Lưu năng lực</Button>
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
                  {removed.length > 0 && <div><strong>Gỡ bỏ:</strong> {removed.map(c => CAPABILITY_LABELS[c]).join(', ')}</div>}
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
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-contract-form" tone="primary" autoWidth busy={mutating}>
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
              hint={modal === 'edit-contract' ? 'Mã hợp đồng không thể thay đổi sau khi tạo.' : undefined}
              error={fieldErrors.conCode}
            >
              <input
                id="con-code"
                type="text"
                value={conCode}
                onChange={e => setConCode(e.target.value)}
                disabled={mutating || modal === 'edit-contract'}
                placeholder="Ví dụ: HD-2026-001"
              />
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="con-from" label="Hiệu lực từ ngày *" error={fieldErrors.conValidFrom}>
                <CleanCoreDateInput id="con-from" emitSentinels value={conValidFrom} onChangeIso={setConValidFrom} disabled={mutating} />
              </Field>
              <Field
                htmlFor="con-to"
                label="Hiệu lực đến ngày *"
                hint="Phải lớn hơn ngày bắt đầu trên 3 tháng."
                error={fieldErrors.conValidTo}
              >
                <CleanCoreDateInput id="con-to" emitSentinels value={conValidTo} onChangeIso={setConValidTo} disabled={mutating} />
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="con-signed" label="Ngày ký kết" error={fieldErrors.conSignedOn}>
                <CleanCoreDateInput id="con-signed" emitSentinels value={conSignedOn} onChangeIso={setConSignedOn} disabled={mutating} />
              </Field>
              <Field htmlFor="con-doc" label="Số hiệu văn bản / tham chiếu">
                <input id="con-doc" type="text" value={conDocRef} onChange={e => setConDocRef(e.target.value)} disabled={mutating} />
              </Field>
            </div>
            <Field htmlFor="con-terms" label="Tóm tắt điều khoản">
              <textarea id="con-terms" rows={3} value={conTerms} onChange={e => setConTerms(e.target.value)} disabled={mutating} />
            </Field>
          </form>
        </Modal>
      )}

      {/* Propose Team Modal (Batch 5 — Zero Unsafe Defaults) */}
      {modal === 'propose-team' && activeDetail && (
        <Modal
          title="Đề xuất đội nhân sự"
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-propose-team-form" tone="primary" autoWidth busy={mutating} disabled={modalContractsLoading}>Gửi đề xuất đội</Button>
            </div>
          }
        >
          <form id="cc-propose-team-form" className={styles.formStack} onSubmit={handleProposeTeam} noValidate>
            {modalError && <Notice tone="error" title="Không thể tạo gói đội">{modalError}</Notice>}
            {modalContractsLoading ? (
              <Loading label="Đang tải danh sách hợp đồng…" />
            ) : (
              <Field htmlFor="team-contract" label="Hợp đồng áp dụng *" error={fieldErrors.teamContractId}>
                <select id="team-contract" value={teamContractId} onChange={e => setTeamContractId(e.target.value)} disabled={mutating}>
                  <option value="">Chọn hợp đồng của đối tác</option>
                  {allContractsForModal.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.code} ({formatVnDateOnly(c.validFrom)} → {formatVnDateOnly(c.validTo)}) · {formatContractStatusLabel(c)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <div className={styles.formGrid}>
              <Field htmlFor="team-code" label="Mã gói đội *" error={fieldErrors.teamCode}>
                <input id="team-code" type="text" value={teamCode} onChange={e => setTeamCode(e.target.value)} disabled={mutating} placeholder="Ví dụ: TEAM-SC01" />
              </Field>
              <Field htmlFor="team-type" label="Loại đội *">
                <select id="team-type" value={teamType} onChange={e => setTeamType(e.target.value as CrewTeamType)} disabled={mutating}>
                  <option value="SHIP_CREW">{TEAM_TYPE_LABELS.SHIP_CREW}</option>
                  <option value="HOUSEKEEPING_CREW">{TEAM_TYPE_LABELS.HOUSEKEEPING_CREW}</option>
                </select>
              </Field>
            </div>
            <Field htmlFor="team-name" label="Tên gói đội *" error={fieldErrors.teamName}>
              <input id="team-name" type="text" value={teamName} onChange={e => setTeamName(e.target.value)} disabled={mutating} placeholder="Nhập tên gói đội thuê ngoài" />
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="team-headcount" label="Số người tham chiếu *" error={fieldErrors.teamHeadcount}>
                <input id="team-headcount" type="number" min={1} value={teamHeadcount} onChange={e => setTeamHeadcount(e.target.value)} disabled={mutating} placeholder="Ví dụ: 10" />
              </Field>
              <Field
                htmlFor="team-rate"
                label="Đơn giá / ngày (VNĐ) *"
                hint={parseExactVnd(teamRateVnd) !== null ? `Hiển thị: ${formatVnd(parseExactVnd(teamRateVnd)!)}` : 'Nhập số nguyên VNĐ không âm.'}
                error={fieldErrors.teamRateVnd}
              >
                <input id="team-rate" type="text" value={teamRateVnd} onChange={e => setTeamRateVnd(e.target.value)} disabled={mutating} placeholder="Ví dụ: 15.000.000" />
              </Field>
            </div>
            <Field htmlFor="team-contact" label="Đại diện đội">
              <input id="team-contact" type="text" value={teamContact} onChange={e => setTeamContact(e.target.value)} disabled={mutating} />
            </Field>
          </form>
        </Modal>
      )}

      {/* Unified Business Confirmation Modal (Batches 2, 3, 5) */}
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

        return (
          <Modal
            title={title}
            onClose={closeModal}
            busy={mutating}
            footer={
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
                <Button
                  type="button"
                  tone={isDanger ? 'danger' : 'primary'}
                  autoWidth
                  busy={mutating}
                  onClick={() => void handleConfirmSubmit()}
                >
                  {confirmLabel}
                </Button>
              </div>
            }
          >
            <div className={styles.formStack}>
              {modalError && <Notice tone="error" title="Thao tác chưa hoàn tất">{modalError}</Notice>}

              {confirmAction.kind === 'supplier-activate' && (
                <>
                  <div className={styles.confirmBox}>
                    <div><span className={styles.confirmLabel}>Đối tác</span><strong>{confirmAction.supplier.name} ({confirmAction.supplier.code})</strong></div>
                    <div><span className={styles.confirmLabel}>Năng lực đã khai báo</span><strong>{confirmAction.supplier.capabilities.map(c => CAPABILITY_LABELS[c]).join(', ') || 'Chưa khai báo'}</strong></div>
                  </div>
                  <Notice tone="info" title="Tác động">
                    Đối tác sẽ chuyển sang trạng thái <strong>Đang hoạt động</strong> để tiếp tục thiết lập hợp đồng và cung ứng dịch vụ. Yêu cầu tối thiểu 1 năng lực đã khai báo.
                  </Notice>
                </>
              )}

              {confirmAction.kind === 'supplier-deactivate' && (
                <>
                  <div className={styles.confirmBox}>
                    <div><span className={styles.confirmLabel}>Đối tác</span><strong>{confirmAction.supplier.name} ({confirmAction.supplier.code})</strong></div>
                    <div><span className={styles.confirmLabel}>Trạng thái hiện tại</span><strong>{formatCatalogStatusLabel(confirmAction.supplier.status)}</strong></div>
                  </div>
                  <Notice tone="warning" title="Tác động quan trọng">
                    Khi ngừng hoạt động đối tác này, các tài khoản đăng nhập liên kết sẽ bị vô hiệu hóa và phiên hoạt động sẽ bị thu hồi. Khi kích hoạt lại sau này, tài khoản không tự động bật lại.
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
                  <Notice tone={isDanger ? 'warning' : 'info'} title="Lưu ý nghiệp vụ">
                    {confirmAction.action === 'submit'
                      ? 'Hợp đồng sẽ được chuyển cho Quản lý tài chính xem xét phê duyệt. Sau khi gửi duyệt sẽ không thể chỉnh sửa bản nháp.'
                      : confirmAction.action === 'approve'
                        ? 'Hợp đồng sẽ chuyển sang Đang hiệu lực. Các đơn giá đề xuất thuộc hợp đồng vẫn cần được phê duyệt riêng từng mục.'
                        : 'Hợp đồng sẽ chuyển sang Đã chấm dứt và không thể tiếp tục áp dụng cho các đơn giá mới.'}
                  </Notice>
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
                  <Notice tone={isDanger ? 'warning' : 'info'} title="Xác nhận quyết định tài chính">
                    {confirmAction.action === 'approve'
                      ? 'Đơn giá này sẽ được phê duyệt làm căn cứ áp dụng thương mại trong kỳ hiệu lực đã khai báo.'
                      : confirmAction.action === 'reject'
                        ? 'Đơn giá đề xuất sẽ chuyển sang trạng thái Từ chối.'
                        : 'Đơn giá sẽ chuyển sang Ngừng áp dụng cho các kế hoạch mới.'}
                  </Notice>
                </>
              )}

              {confirmAction.kind === 'team' && (
                <>
                  <div className={styles.confirmBox}>
                    <div><span className={styles.confirmLabel}>Gói đội</span><strong>{confirmAction.team.name} ({confirmAction.team.code})</strong></div>
                    <div><span className={styles.confirmLabel}>Phân loại</span><strong>{TEAM_TYPE_LABELS[confirmAction.team.teamType]}</strong></div>
                    <div><span className={styles.confirmLabel}>Số người tham chiếu</span><strong>{confirmAction.team.headcount} người</strong></div>
                    <div><span className={styles.confirmLabel}>Đơn giá / ngày</span><strong>{confirmAction.team.pricePerDayVnd === null ? 'Không hiển thị' : formatVnd(confirmAction.team.pricePerDayVnd)}</strong></div>
                  </div>
                  <Notice tone="info" title="Tác động">
                    {confirmAction.action === 'approve'
                      ? 'Gói đội thuê ngoài sẽ chuyển sang Đã phê duyệt để điều phối theo kế hoạch chuyến.'
                      : 'Gói đội thuê ngoài sẽ chuyển sang Ngừng áp dụng.'}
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
