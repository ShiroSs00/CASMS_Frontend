import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import {
  Badge,
  Button,
  CleanCoreDateInput,
  DataTable,
  DateRangeCell,
  DurationInput,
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
import {
  computeCommissionBreakdownVnd,
  formatDurationHmVi,
  formatVnDateOnly,
  PRODUCT_UNIT_SUGGESTIONS,
  suggestBusinessCode,
  todayVnLocalDate,
} from '@/shared/lib/smart-data-entry'
import { DateTime24Field } from '@/shared/components/DateTime24Field'
import { SHIP_TIME_ZONE, wallTimeToInstant } from '@/shared/lib/journey-time'
import {
  buildPreservedMenuItemsPayload,
  buildPreservedShoreTermsUpsert,
  createMenu,
  createOffering,
  createProduct,
  createSupplierShoreConfirmation,
  editMenu,
  editOffering,
  editProduct,
  formatCatalogStatusLabel,
  formatContractStatusLabel,
  formatProductUnitLabelVi,
  formatMenuItemCountSummary,
  getMenuDetail,
  getOfferingShoreLocation,
  getOfferingShoreTerms,
  isStrictLocalDate,
  listAllOfferings,
  listAllProducts,
  listAllSupplierContracts,
  listContractRates,
  listCrewTeams,
  listMenus,
  listOfferings,
  listProducts,
  listSupplierContracts,
  listSupplierShoreConfirmationCruises,
  parseCommissionPercentInput,
  parseExactVnd,
  parsePageIndexParam,
  parsePageSizeParam,
  proposeContractRate,
  proposeCrewTeam,
  putOfferingShoreLocation,
  putOfferingShoreTerms,
  replaceMenuItems,
  revokeSupplierShoreConfirmation,
  TEAM_TYPE_LABELS,
  transitionMenu,
  transitionOffering,
  type CatalogMenu,
  type CatalogOffering,
  type CatalogPage,
  type CatalogProduct,
  type CommercialRate,
  type CrewTeamPackage,
  type CrewTeamType,
  type OfferingKind,
  type OfferingLocationType,
  type ProductStatus,
  type ShoreLocationView,
  type ShoreTermsView,
  type SupplierContract,
  type SupplierScopedCruiseDiscoveryItem,
  type SupplierShoreConfirmationView,
} from './catalog-api'
import styles from './CatalogWorkspace.module.css'

export type SupplierSection = 'offerings' | 'products' | 'menus' | 'contracts' | 'teams' | 'shore-confirmations'

export type SupplierPortOption = { id: string; code: string; name: string }
export type SupplierDestinationOption = { id: string; portId: string; code: string; name: string }

const PAGE_SIZE_OPTIONS = [20, 50] as const
const RATES_PAGE_SIZE = 20

const SECTION_META: Readonly<Record<SupplierSection, { title: string; description: string; searchLabel: string; searchPlaceholder: string; itemLabel: string; emptyLabel: string; filteredEmptyLabel: string }>> = {
  offerings: {
    title: 'Dịch vụ và hoạt động',
    description: 'Quản lý dịch vụ trên tàu, hoạt động trên tàu và hoạt động tại điểm dừng bờ của đơn vị bạn.',
    searchLabel: 'Tên dịch vụ / hoạt động',
    searchPlaceholder: 'Nhập tên dịch vụ hoặc hoạt động…',
    itemLabel: 'dịch vụ',
    emptyLabel: 'Chưa có dịch vụ hoặc hoạt động nào.',
    filteredEmptyLabel: 'Không tìm thấy dịch vụ hoặc hoạt động phù hợp.',
  },
  products: {
    title: 'Sản phẩm / món',
    description: 'Quản lý danh mục món ăn, đồ uống hoặc hạng mục phục vụ dùng để xây dựng thực đơn (không khai báo giá bán lẻ).',
    searchLabel: 'Tên sản phẩm / món',
    searchPlaceholder: 'Nhập tên sản phẩm hoặc món…',
    itemLabel: 'sản phẩm',
    emptyLabel: 'Chưa có sản phẩm hoặc món nào.',
    filteredEmptyLabel: 'Không tìm thấy sản phẩm hoặc món phù hợp.',
  },
  menus: {
    title: 'Thực đơn',
    description: 'Tạo thực đơn nháp, lựa chọn danh sách món đang hoạt động và phát hành theo khoảng thời gian hiệu lực.',
    searchLabel: 'Tên thực đơn',
    searchPlaceholder: 'Nhập tên thực đơn…',
    itemLabel: 'thực đơn',
    emptyLabel: 'Chưa có thực đơn nào.',
    filteredEmptyLabel: 'Không tìm thấy thực đơn phù hợp.',
  },
  contracts: {
    title: 'Hợp đồng và đơn giá',
    description: 'Theo dõi hợp đồng của đơn vị bạn và gửi đề xuất đơn giá thỏa thuận cho Quản lý tài chính phê duyệt.',
    searchLabel: 'Mã hợp đồng',
    searchPlaceholder: 'Nhập mã hợp đồng…',
    itemLabel: 'hợp đồng',
    emptyLabel: 'Chưa có hợp đồng nào được thiết lập với đơn vị của bạn.',
    filteredEmptyLabel: 'Không tìm thấy hợp đồng phù hợp.',
  },
  teams: {
    title: 'Đội nhân sự',
    description: 'Đề xuất và theo dõi các gói đội thuyền viên hoặc đội buồng phòng gắn với hợp đồng của đơn vị bạn.',
    searchLabel: 'Tên gói đội',
    searchPlaceholder: 'Nhập tên gói đội…',
    itemLabel: 'đội nhân sự',
    emptyLabel: 'Chưa có gói đội thuê ngoài nào.',
    filteredEmptyLabel: 'Không tìm thấy gói đội phù hợp.',
  },
  'shore-confirmations': {
    title: 'Xác nhận tour bờ',
    description: 'Theo dõi các chuyến du thuyền có điểm dừng phù hợp và xác nhận hoặc thu hồi lịch tổ chức hoạt động bờ của đơn vị bạn.',
    searchLabel: 'Mã hoặc tên chuyến',
    searchPlaceholder: 'Nhập mã hoặc tên chuyến du thuyền…',
    itemLabel: 'chuyến',
    emptyLabel: 'Hiện chưa có chuyến du thuyền nào phù hợp để xác nhận hoạt động bờ.',
    filteredEmptyLabel: 'Không tìm thấy chuyến du thuyền phù hợp.',
  },
}

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat('vi-VN').format(amount)} ₫`
}

function formatVnDateTime24(iso: string | null | undefined): string {
  if (!iso) return '—'
  const dt = new Date(iso)
  if (!Number.isFinite(dt.getTime())) return iso
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: SHIP_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(dt)
}

function formatCruiseStatusVi(status: string): string {
  switch (status.toUpperCase()) {
    case 'DRAFT': return 'Bản nháp'
    case 'PENDING_APPROVAL': return 'Chờ phê duyệt'
    case 'APPROVED': return 'Đã phê duyệt'
    case 'IN_PROGRESS': return 'Đang khởi hành'
    case 'COMPLETED': return 'Đã hoàn thành'
    case 'CANCELLED': return 'Đã hủy'
    default: return 'Đang xử lý'
  }
}

export function SupplierPortalPage({
  section,
  loadPorts,
  loadPortDestinations,
}: {
  section: SupplierSection
  loadPorts?: (signal: AbortSignal) => Promise<readonly SupplierPortOption[]>
  loadPortDestinations?: (portId: string, signal: AbortSignal) => Promise<readonly SupplierDestinationOption[]>
}) {
  const [searchParams, setSearchParams] = useSearchParams()
  const appliedQuery = (searchParams.get('q') ?? '').trim()
  const page = parsePageIndexParam(searchParams.get('page'))
  const pageSize = parsePageSizeParam(searchParams.get('size'), PAGE_SIZE_OPTIONS, 20)

  const [draftQuery, setDraftQuery] = useState(appliedQuery)
  const prevAppliedRef = useRef(appliedQuery)
  useEffect(() => {
    if (prevAppliedRef.current !== appliedQuery) {
      prevAppliedRef.current = appliedQuery
      setDraftQuery(appliedQuery)
    }
  }, [appliedQuery])

  // Live debounced search on supplier portal lists
  useEffect(() => {
    const trimmed = draftQuery.trim()
    if (trimmed === appliedQuery) return
    const timer = window.setTimeout(() => {
      const next = new URLSearchParams()
      if (trimmed) next.set('q', trimmed)
      if (pageSize !== 20) next.set('size', String(pageSize))
      setSearchParams(next, { replace: true })
    }, 300)
    return () => window.clearTimeout(timer)
  }, [draftQuery, appliedQuery, pageSize, setSearchParams])

  const [includePortMatchedDrafts, setIncludePortMatchedDrafts] = useState(true)
  const [reloadTick, setReloadTick] = useState(0)
  const requestKey = `${section}|${appliedQuery}|${page}|${pageSize}|${section === 'shore-confirmations' ? includePortMatchedDrafts : ''}|${reloadTick}`
  const [settledKey, setSettledKey] = useState('')
  const listSeqRef = useRef(0)

  const [offeringsPage, setOfferingsPage] = useState<CatalogPage<CatalogOffering> | null>(null)
  const [productsPage, setProductsPage] = useState<CatalogPage<CatalogProduct> | null>(null)
  const [menusPage, setMenusPage] = useState<CatalogPage<CatalogMenu> | null>(null)
  const [contractsPage, setContractsPage] = useState<CatalogPage<SupplierContract> | null>(null)
  const [teamsPage, setTeamsPage] = useState<CatalogPage<CrewTeamPackage> | null>(null)
  const [shoreCruisesPage, setShoreCruisesPage] = useState<CatalogPage<SupplierScopedCruiseDiscoveryItem> | null>(null)

  // Selected contract & independent paginated rates state (keyed for zero stale frames)
  const [selectedContract, setSelectedContract] = useState<SupplierContract | null>(null)
  const [ratesPageIdx, setRatesPageIdx] = useState(0)
  const [ratesTick, setRatesTick] = useState(0)
  const [rateOfferingsLookup, setRateOfferingsLookup] = useState<ReadonlyMap<string, CatalogOffering>>(() => new Map())
  const [ratesState, setRatesState] = useState<{ key: string; page: CatalogPage<CommercialRate> | null; error: string | null }>({
    key: '',
    page: null,
    error: null,
  })
  const ratesSeqRef = useRef(0)

  const [error, setError] = useState<string | null>(null)
  const [actionErrorState, setActionErrorState] = useState<{ section: SupplierSection; title: string; message: string } | null>(null)
  const actionError = actionErrorState && actionErrorState.section === section ? actionErrorState : null
  const setActionError = (next: { title: string; message: string } | null) =>
    setActionErrorState(next ? { section, ...next } : null)
  const [feedbackState, setFeedbackState] = useState<{ section: SupplierSection; text: string } | null>(null)
  const feedback = feedbackState && feedbackState.section === section ? feedbackState.text : null
  const setFeedback = (text: string | null) => setFeedbackState(text ? { section, text } : null)

  // R1-03: Mutation succeeded, GET readback failed -> GET-only sync recovery banner (NEVER re-sends PUT)
  const [readbackPending, setReadbackPending] = useState<{ menuId: string; menuName: string } | null>(null)
  const [readbackRetrying, setReadbackRetrying] = useState(false)

  const [modal, setModal] = useState<
    | 'offering'
    | 'edit-offering'
    | 'confirm-offering-transition'
    | 'product'
    | 'edit-product'
    | 'menu'
    | 'edit-menu'
    | 'confirm-menu-transition'
    | 'menu-items'
    | 'rate'
    | 'team'
    | 'shore-location'
    | 'shore-terms'
    | 'shore-confirm-create'
    | 'shore-confirm-revoke'
    | null
  >(null)
  const [mutating, setMutating] = useState(false)
  const mutatingRef = useRef(false)
  const [modalError, setModalError] = useState<string | null>(null)

  // Edit / lifecycle targets (S2-11, S2-12)
  const [editOfferingTarget, setEditOfferingTarget] = useState<CatalogOffering | null>(null)
  const [offeringTransitionTarget, setOfferingTransitionTarget] = useState<{ offering: CatalogOffering; action: 'activate' | 'retire' } | null>(null)
  const [editProductTarget, setEditProductTarget] = useState<CatalogProduct | null>(null)
  const [prodStatus, setProdStatus] = useState<ProductStatus>('ACTIVE')
  const [menuTransitionTarget, setMenuTransitionTarget] = useState<{ menu: CatalogMenu; action: 'publish' | 'retire' } | null>(null)
  const [teamPredecessor, setTeamPredecessor] = useState<CrewTeamPackage | null>(null)

  // Shore confirmation modal state (S3-07)
  const [shoreConfirmCruise, setShoreConfirmCruise] = useState<SupplierScopedCruiseDiscoveryItem | null>(null)
  const [shoreConfirmStopId, setShoreConfirmStopId] = useState('')
  const [shoreConfirmOfferingId, setShoreConfirmOfferingId] = useState('')
  const [shoreConfirmStartsAt, setShoreConfirmStartsAt] = useState('')
  const [shoreConfirmEndsAt, setShoreConfirmEndsAt] = useState('')
  const [shoreConfirmCap, setShoreConfirmCap] = useState('')
  const [shoreConfirmRef, setShoreConfirmRef] = useState('')
  const [revokeConfirmTarget, setRevokeConfirmTarget] = useState<{ cruiseId: string; cruiseCode: string; confirmation: SupplierShoreConfirmationView } | null>(null)

  // Bounded selector catalogs loaded on modal open
  const [modalOfferings, setModalOfferings] = useState<readonly CatalogOffering[]>([])
  const [modalContracts, setModalContracts] = useState<readonly SupplierContract[]>([])
  const [modalProducts, setModalProducts] = useState<readonly CatalogProduct[]>([])
  const [modalCatalogLoading, setModalCatalogLoading] = useState(false)

  // Offering form (zero unsafe capacity/duration defaults)
  const [offCode, setOffCode] = useState('')
  const [offName, setOffName] = useState('')
  const [offKind, setOffKind] = useState<OfferingKind>('SERVICE')
  const [offLoc, setOffLoc] = useState<OfferingLocationType>('ONBOARD')
  const [offCap, setOffCap] = useState('')
  const [offDuration, setOffDuration] = useState('')
  const [offRes, setOffRes] = useState(false)

  // Product form
  const [prodCode, setProdCode] = useState('')
  const [prodName, setProdName] = useState('')
  const [prodUnit, setProdUnit] = useState('')

  // Menu form & canonical 2-pane menu items state (R1-02 + 04-F)
  const [menuOffId, setMenuOffId] = useState('')
  const [menuName, setMenuName] = useState('')
  const [menuFrom, setMenuFrom] = useState('')
  const [menuTo, setMenuTo] = useState('')
  const [editMenuTarget, setEditMenuTarget] = useState<CatalogMenu | null>(null)
  const [canonicalMenuDetail, setCanonicalMenuDetail] = useState<CatalogMenu | null>(null)
  const [menuDetailLoading, setMenuDetailLoading] = useState(false)
  const [menuDetailError, setMenuDetailError] = useState<string | null>(null)
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([])
  const [menuProductFilter, setMenuProductFilter] = useState('')
  const [menuMobilePane, setMenuMobilePane] = useState<'catalog' | 'selected'>('catalog')
  const [confirmClearAllItems, setConfirmClearAllItems] = useState(false)
  const menuDetailAbortRef = useRef<AbortController | null>(null)
  const menuDetailSeqRef = useRef(0)

  // Rate form (zero unsafe financial defaults — 03-E / 05-B)
  const [rateOffId, setRateOffId] = useState('')
  const [rateVnd, setRateVnd] = useState('')
  const [rateCommPct, setRateCommPct] = useState('')
  const [rateFrom, setRateFrom] = useState('')
  const [rateTo, setRateTo] = useState('')

  // Team form (zero unsafe defaults — 05-B)
  const [teamContractId, setTeamContractId] = useState('')
  const [teamCode, setTeamCode] = useState('')
  const [teamName, setTeamName] = useState('')
  const [teamType, setTeamType] = useState<CrewTeamType>('SHIP_CREW')
  const [teamHeadcount, setTeamHeadcount] = useState('')
  const [teamRateVnd, setTeamRateVnd] = useState('')

  // Shore location state
  const [shoreOffTarget, setShoreOffTarget] = useState<CatalogOffering | null>(null)
  const [ports, setPorts] = useState<readonly SupplierPortOption[]>([])
  const [destinations, setDestinations] = useState<readonly SupplierDestinationOption[]>([])
  const [shorePortId, setShorePortId] = useState('')
  const [shoreDestId, setShoreDestId] = useState('')
  const [shoreCond, setShoreCond] = useState('')
  const [shoreLoaded, setShoreLoaded] = useState<ShoreLocationView | null>(null)
  const [shoreLoading, setShoreLoading] = useState(false)

  // Shore terms form
  const [existingShoreTerms, setExistingShoreTerms] = useState<ShoreTermsView | null>(null)
  const [shoreLoadFailed, setShoreLoadFailed] = useState(false)
  const [durationBasis, setDurationBasis] = useState<'TOTAL_INCLUSIVE' | 'COMPONENT_BASED'>('TOTAL_INCLUSIVE')
  const [totalDur, setTotalDur] = useState('')
  const [outMin, setOutMin] = useState('')
  const [actMin, setActMin] = useState('')
  const [retMin, setRetMin] = useState('')
  const [bufMin, setBufMin] = useState('')
  const [shoreSourceRef, setShoreSourceRef] = useState('')
  const [shoreConfirmedCap, setShoreConfirmedCap] = useState('')
  const [shoreEffFrom, setShoreEffFrom] = useState('')
  const [shoreEffTo, setShoreEffTo] = useState('')
  const [shoreConfirmedByExt, setShoreConfirmedByExt] = useState('')
  const [shoreTripSpecific, setShoreTripSpecific] = useState(false)
  const [shoreWindows, setShoreWindows] = useState<readonly { start: string; end: string }[]>([])

  const loading = settledKey !== requestKey

  function updateListUrl(nextQ: string, nextPage: number, nextSize: number = pageSize) {
    const next = new URLSearchParams()
    const trimmed = nextQ.trim()
    if (trimmed) next.set('q', trimmed)
    if (nextPage > 0) next.set('page', String(nextPage + 1))
    if (nextSize !== 20) next.set('size', String(nextSize))
    setSearchParams(next, { replace: false })
  }

  useEffect(() => {
    return () => {
      menuDetailAbortRef.current?.abort()
    }
  }, [])

  // Fetch ONLY the APIs needed for the active submenu section (zero N+1 menu detail calls)
  useEffect(() => {
    const controller = new AbortController()
    const seq = ++listSeqRef.current
    const run = async () => {
      try {
        if (section === 'offerings') {
          const res = await listOfferings({ scope: 'me', q: appliedQuery, page, size: pageSize, signal: controller.signal })
          if (!controller.signal.aborted && seq === listSeqRef.current) setOfferingsPage(res)
        } else if (section === 'products') {
          const res = await listProducts({ scope: 'me', q: appliedQuery, page, size: pageSize, signal: controller.signal })
          if (!controller.signal.aborted && seq === listSeqRef.current) setProductsPage(res)
        } else if (section === 'menus') {
          const res = await listMenus({ scope: 'me', q: appliedQuery, page, size: pageSize, signal: controller.signal })
          if (!controller.signal.aborted && seq === listSeqRef.current) setMenusPage(res)
        } else if (section === 'contracts') {
          const res = await listSupplierContracts({ supplierId: 'me', q: appliedQuery, page, size: pageSize, signal: controller.signal })
          if (!controller.signal.aborted && seq === listSeqRef.current) {
            setContractsPage(res)
            setSelectedContract(prev => (prev && res.items.some(x => x.id === prev.id) ? res.items.find(x => x.id === prev.id) ?? prev : prev ?? res.items[0] ?? null))
          }
        } else if (section === 'teams') {
          const res = await listCrewTeams({ supplierId: 'me', page, size: pageSize, signal: controller.signal })
          if (!controller.signal.aborted && seq === listSeqRef.current) setTeamsPage(res)
        } else if (section === 'shore-confirmations') {
          const res = await listSupplierShoreConfirmationCruises({
            q: appliedQuery,
            includePortMatchedDrafts,
            page,
            size: pageSize,
            signal: controller.signal,
          })
          if (!controller.signal.aborted && seq === listSeqRef.current) setShoreCruisesPage(res)
        }
        if (!controller.signal.aborted && seq === listSeqRef.current) {
          setError(null)
          setSettledKey(requestKey)
        }
      } catch (err) {
        if (controller.signal.aborted || seq !== listSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải dữ liệu cung ứng.')
        setSettledKey(requestKey)
      }
    }
    void run()
    return () => controller.abort()
  }, [section, appliedQuery, page, pageSize, includePortMatchedDrafts, requestKey])

  const ratesReqKey = section === 'contracts' && selectedContract
    ? `${selectedContract.id}|${ratesPageIdx}|${ratesTick}|${reloadTick}`
    : ''
  const ratesLoading = Boolean(ratesReqKey && ratesState.key !== ratesReqKey)
  const ratesPage = ratesState.key === ratesReqKey ? ratesState.page : null
  const ratesError = ratesState.key === ratesReqKey ? ratesState.error : null

  useEffect(() => {
    if (section !== 'contracts') return
    const controller = new AbortController()
    listAllOfferings({ scope: 'me', signal: controller.signal })
      .then(allOff => {
        if (controller.signal.aborted) return
        setRateOfferingsLookup(new Map(allOff.map(o => [o.id, o])))
      })
      .catch(() => {
        // Fallback: BE rate DTO may already include offeringName/offeringCode
      })
    return () => controller.abort()
  }, [section, reloadTick])

  useEffect(() => {
    if (section !== 'contracts' || !selectedContract || !ratesReqKey) {
      return
    }
    const controller = new AbortController()
    const seq = ++ratesSeqRef.current
    const targetContractId = selectedContract.id

    listContractRates({
      supplierId: 'me',
      contractId: targetContractId,
      page: ratesPageIdx,
      size: RATES_PAGE_SIZE,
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
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách đơn giá cho hợp đồng này.',
        })
      })
    return () => controller.abort()
  }, [section, selectedContract, ratesPageIdx, ratesReqKey])

  // Load destinations whenever port changes inside shore-location modal
  useEffect(() => {
    if (modal !== 'shore-location' || !shorePortId || !loadPortDestinations) return
    const controller = new AbortController()
    loadPortDestinations(shorePortId, controller.signal)
      .then(items => {
        if (!controller.signal.aborted) {
          setDestinations(items)
          setShoreDestId(prev => (items.some(d => d.id === prev) ? prev : ''))
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setDestinations([])
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách điểm đến bờ.')
      })
    return () => controller.abort()
  }, [modal, shorePortId, loadPortDestinations])

  function closeModal() {
    if (!mutatingRef.current) {
      menuDetailAbortRef.current?.abort()
      setModal(null)
      setModalError(null)
      setMenuDetailError(null)
      setConfirmClearAllItems(false)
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

  function handleResetFilters() {
    setDraftQuery('')
    updateListUrl('', 0, 20)
  }

  async function openCreateMenuModal() {
    setMenuName('')
    setMenuFrom('')
    setMenuTo('')
    setMenuOffId('')
    setModalError(null)
    setModal('menu')
    setModalCatalogLoading(true)
    try {
      const allOff = await listAllOfferings({ scope: 'me' })
      setModalOfferings(allOff)
      setMenuOffId(allOff.length === 1 ? allOff[0].id : '')
    } catch (err) {
      setModalOfferings([])
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách dịch vụ áp dụng.')
    } finally {
      setModalCatalogLoading(false)
    }
  }

  async function openProposeRateModal(contract: SupplierContract) {
    setRateVnd('')
    setRateCommPct('')
    setRateOffId('')
    setRateFrom(contract.validFrom)
    setRateTo(contract.validTo)
    setModalError(null)
    setModal('rate')
    setModalCatalogLoading(true)
    try {
      const allOff = await listAllOfferings({ scope: 'me' })
      setModalOfferings(allOff)
      setRateOffId(allOff.length === 1 ? allOff[0].id : '')
    } catch (err) {
      setModalOfferings([])
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách dịch vụ.')
    } finally {
      setModalCatalogLoading(false)
    }
  }

  async function openProposeTeamModal(predecessor?: CrewTeamPackage) {
    setTeamPredecessor(predecessor ?? null)
    setTeamCode(predecessor ? `${predecessor.code}-V${predecessor.version + 1}` : '')
    setTeamName(predecessor ? predecessor.name : '')
    setTeamType(predecessor ? predecessor.teamType : 'SHIP_CREW')
    setTeamHeadcount(predecessor ? String(predecessor.headcount) : '')
    setTeamRateVnd(predecessor?.pricePerDayVnd != null ? String(predecessor.pricePerDayVnd) : '')
    setTeamContractId(predecessor ? predecessor.contractId : '')
    setModalError(null)
    setModal('team')
    setModalCatalogLoading(true)
    try {
      const allContracts = await listAllSupplierContracts({ supplierId: 'me' })
      setModalContracts(allContracts)
      if (!predecessor) {
        setTeamContractId(allContracts.length === 1 ? allContracts[0].id : '')
      }
    } catch (err) {
      setModalContracts([])
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách hợp đồng.')
    } finally {
      setModalCatalogLoading(false)
    }
  }

  // Open Menu Items modal: MUST load canonical GET /supplier/me/menus/{id} (strict decoder) + all products
  async function openMenuItemsModal(menu: CatalogMenu) {
    menuDetailAbortRef.current?.abort()
    const controller = new AbortController()
    menuDetailAbortRef.current = controller
    const seq = ++menuDetailSeqRef.current

    setEditMenuTarget(menu)
    setCanonicalMenuDetail(null)
    setSelectedProductIds([])
    setMenuProductFilter('')
    setMenuMobilePane('catalog')
    setConfirmClearAllItems(false)
    setModalError(null)
    setMenuDetailError(null)
    setMenuDetailLoading(true)
    setModal('menu-items')

    try {
      const [detail, allProducts] = await Promise.all([
        getMenuDetail({ scope: 'me', menuId: menu.id, signal: controller.signal }),
        listAllProducts({ scope: 'me', signal: controller.signal }),
      ])
      if (controller.signal.aborted || seq !== menuDetailSeqRef.current) return
      setCanonicalMenuDetail(detail)
      setModalProducts(allProducts)
      setSelectedProductIds(detail.items.map(it => it.productId))
      setMenuDetailError(null)
    } catch (err) {
      if (controller.signal.aborted || seq !== menuDetailSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      setCanonicalMenuDetail(null)
      setMenuDetailError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải chi tiết thực đơn hiện tại. Không thể chỉnh sửa cho đến khi tải thành công.')
    } finally {
      if (!controller.signal.aborted && seq === menuDetailSeqRef.current) {
        setMenuDetailLoading(false)
      }
    }
  }

  // R1-03: GET-only retry after PUT succeeded and readback failed (NEVER re-sends PUT)
  async function handleRetryMenuReadback() {
    if (!readbackPending || readbackRetrying) return
    setReadbackRetrying(true)
    try {
      const confirmed = await getMenuDetail({ scope: 'me', menuId: readbackPending.menuId })
      setReadbackPending(null)
      setFeedback(`Đã đồng bộ thực đơn ${confirmed.name} (${confirmed.items.length} món).`)
      setReloadTick(t => t + 1)
    } catch (err) {
      setReadbackPending(prev =>
        prev
          ? {
              ...prev,
              message:
                err instanceof CleanCoreApiError
                  ? `${err.message} Bạn có thể thử đồng bộ lại.`
                  : 'Chưa thể đồng bộ lại thực đơn lúc này. Vui lòng thử lại sau ít giây.',
            }
          : null,
      )
    } finally {
      setReadbackRetrying(false)
    }
  }

  async function openShoreLocationModal(offering: CatalogOffering) {
    setShoreOffTarget(offering)
    setShoreLoaded(null)
    setShorePortId('')
    setShoreDestId('')
    setShoreCond('')
    setDestinations([])
    setModalError(null)
    setShoreLoading(true)
    setModal('shore-location')

    const controller = new AbortController()
    try {
      const [loadedPorts, existing] = await Promise.all([
        loadPorts ? loadPorts(controller.signal) : Promise.resolve([] as readonly SupplierPortOption[]),
        getOfferingShoreLocation({ offeringId: offering.id, signal: controller.signal }).catch(err => {
          if (err instanceof CleanCoreApiError && err.status === 404) return null
          throw err
        }),
      ])
      setPorts(loadedPorts)
      if (existing) {
        setShoreLoaded(existing)
        setShorePortId(existing.portId ?? '')
        setShoreDestId(existing.destinationId ?? '')
        setShoreCond(existing.operatingConditions ?? '')
      }
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải thông tin địa điểm bờ.')
    } finally {
      setShoreLoading(false)
    }
  }

  async function handleSaveShoreLocation(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current || !shoreOffTarget) return
    if (shoreOffTarget.status !== 'DRAFT' || shoreOffTarget.locationType !== 'ONSHORE' || shoreOffTarget.kind !== 'ACTIVITY') {
      setModalError('Chỉ có thể cập nhật địa điểm bờ cho hoạt động trên bờ ở trạng thái Bản nháp.')
      return
    }
    if (!shorePortId || !shoreDestId) {
      setModalError('Vui lòng chọn cảng và điểm đến bờ tương ứng.')
      return
    }
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      await putOfferingShoreLocation({
        offeringId: shoreOffTarget.id,
        portId: shorePortId,
        destinationId: shoreDestId,
        operatingConditions: shoreCond,
      })
      const canonical = await getOfferingShoreLocation({ offeringId: shoreOffTarget.id })
      setShoreLoaded(canonical)
      setFeedback(`Đã lưu địa điểm bờ cho hoạt động ${shoreOffTarget.name}.`)
      setModal(null)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu địa điểm bờ.')
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleCreateOffering(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current) return
    if (offKind === 'SERVICE' && offLoc === 'ONSHORE') {
      setModalError('Dịch vụ không áp dụng trên bờ; chỉ hoạt động mới có thể cấu hình trên bờ.')
      return
    }
    const trimmedCode = offCode.trim()
    const trimmedName = offName.trim()
    if (!trimmedCode || trimmedCode.length > 64 || !trimmedName || trimmedName.length > 200) {
      setModalError('Vui lòng nhập mã (tối đa 64 ký tự) và tên dịch vụ/hoạt động (tối đa 200 ký tự).')
      return
    }
    const capTrim = offCap.trim()
    const durTrim = offDuration.trim()
    if (capTrim && (!/^[1-9]\d*$/.test(capTrim) || Number(capTrim) > 10000)) {
      setModalError('Sức chứa phải là số nguyên dương (tối đa 10.000 khách).')
      return
    }
    if (durTrim && (!/^[1-9]\d*$/.test(durTrim) || Number(durTrim) > 1440)) {
      setModalError('Thời lượng phải là số nguyên dương (tối đa 1.440 phút).')
      return
    }
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      const created = await createOffering({
        code: trimmedCode,
        name: trimmedName,
        kind: offKind,
        locationType: offLoc,
        capacity: capTrim ? Number(capTrim) : null,
        durationMinutes: durTrim ? Number(durTrim) : null,
        requiresReservation: offRes,
      })
      setFeedback(`Đã tạo ${created.name} (${created.code}).`)
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo dịch vụ/hoạt động.')
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleEditOffering(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current || !editOfferingTarget) return
    if (offKind === 'SERVICE' && offLoc === 'ONSHORE') {
      setModalError('Dịch vụ không áp dụng trên bờ; chỉ hoạt động mới có thể cấu hình trên bờ.')
      return
    }
    const trimmedName = offName.trim()
    if (!trimmedName || trimmedName.length > 200) {
      setModalError('Vui lòng nhập tên dịch vụ/hoạt động (tối đa 200 ký tự).')
      return
    }
    const capTrim = offCap.trim()
    const durTrim = offDuration.trim()
    if (capTrim && (!/^[1-9]\d*$/.test(capTrim) || Number(capTrim) > 10000)) {
      setModalError('Sức chứa phải là số nguyên dương (tối đa 10.000 khách).')
      return
    }
    if (durTrim && (!/^[1-9]\d*$/.test(durTrim) || Number(durTrim) > 1440)) {
      setModalError('Thời lượng phải là số nguyên dương (tối đa 1.440 phút).')
      return
    }
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      const updated = await editOffering({
        offeringId: editOfferingTarget.id,
        revision: editOfferingTarget.revision,
        name: trimmedName,
        kind: offKind,
        locationType: offLoc,
        capacity: capTrim ? Number(capTrim) : null,
        durationMinutes: durTrim ? Number(durTrim) : null,
        requiresReservation: offRes,
      })
      setFeedback(`Đã cập nhật ${updated.name} (${updated.code}).`)
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật dịch vụ/hoạt động.')
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleConfirmOfferingTransition() {
    if (mutatingRef.current || !offeringTransitionTarget) return
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      const { offering, action } = offeringTransitionTarget
      await transitionOffering({ offeringId: offering.id, action, revision: offering.revision })
      setActionError(null)
      setFeedback(action === 'activate' ? `Đã kích hoạt ${offering.name}.` : `Đã ngừng áp dụng ${offering.name}.`)
      setModal(null)
      setOfferingTransitionTarget(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể chuyển trạng thái dịch vụ lúc này.')
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleEditProduct(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current || !editProductTarget) return
    if (!prodName.trim() || !prodUnit.trim()) {
      setModalError('Vui lòng nhập đầy đủ tên sản phẩm/món và đơn vị tính.')
      return
    }
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      const updated = await editProduct({
        productId: editProductTarget.id,
        revision: editProductTarget.revision,
        name: prodName,
        unit: prodUnit,
        status: prodStatus,
      })
      setFeedback(`Đã cập nhật sản phẩm ${updated.name} (${updated.unit}).`)
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật sản phẩm/món.')
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleEditMenu(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current || !editMenuTarget) return
    if (!menuName.trim() || !menuFrom || !menuTo) {
      setModalError('Vui lòng nhập đầy đủ tên thực đơn và thời gian hiệu lực.')
      return
    }
    if (menuTo < menuFrom) {
      setModalError('Ngày kết thúc hiệu lực không được trước ngày bắt đầu.')
      return
    }
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      const updated = await editMenu({
        menuId: editMenuTarget.id,
        revision: editMenuTarget.revision,
        name: menuName,
        effectiveFrom: menuFrom,
        effectiveTo: menuTo,
      })
      setFeedback(`Đã cập nhật thực đơn ${updated.name}.`)
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật thực đơn.')
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleConfirmMenuTransition() {
    if (mutatingRef.current || !menuTransitionTarget) return
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      const { menu, action } = menuTransitionTarget
      await transitionMenu({ menuId: menu.id, action, revision: menu.revision })
      setActionError(null)
      setFeedback(action === 'publish' ? `Đã áp dụng thực đơn ${menu.name}.` : `Đã ngừng áp dụng thực đơn ${menu.name}.`)
      setModal(null)
      setMenuTransitionTarget(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      const { menu, action } = menuTransitionTarget
      const msg =
        err instanceof CleanCoreApiError && err.code
          ? err.message
          : action === 'publish' && err instanceof CleanCoreApiError && err.status === 409
            ? `Không thể áp dụng thực đơn "${menu.name}": thực đơn cần ở trạng thái Bản nháp và kỳ hiệu lực (${formatVnDateOnly(menu.effectiveFrom)} → ${formatVnDateOnly(menu.effectiveTo)}) phải bao gồm ngày hiện tại của máy chủ, hoặc dữ liệu vừa thay đổi ở phiên khác.`
            : err instanceof CleanCoreApiError
              ? err.message
              : 'Không thể cập nhật trạng thái thực đơn.'
      setModalError(msg)
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleCreateShoreConfirmation(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current || !shoreConfirmCruise) return
    if (!shoreConfirmStopId || !shoreConfirmOfferingId) {
      setModalError('Vui lòng chọn điểm dừng và hoạt động bờ cần xác nhận.')
      return
    }
    const cap = Number(shoreConfirmCap)
    if (!/^[1-9]\d*$/.test(shoreConfirmCap.trim()) || !Number.isSafeInteger(cap) || cap < 1) {
      setModalError('Sức chứa xác nhận phải là số nguyên dương.')
      return
    }
    let startsIso: string
    let endsIso: string
    try {
      startsIso = wallTimeToInstant(shoreConfirmStartsAt, SHIP_TIME_ZONE)
      endsIso = wallTimeToInstant(shoreConfirmEndsAt, SHIP_TIME_ZONE)
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Thời gian bắt đầu hoặc kết thúc không hợp lệ (dd/MM/yyyy HH:mm).')
      return
    }
    if (Date.parse(endsIso) <= Date.parse(startsIso)) {
      setModalError('Thời gian kết thúc phải sau thời gian bắt đầu.')
      return
    }
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      await createSupplierShoreConfirmation({
        cruiseId: shoreConfirmCruise.cruiseId,
        cruisePortId: shoreConfirmStopId,
        offeringId: shoreConfirmOfferingId,
        confirmedStartsAt: startsIso,
        confirmedEndsAt: endsIso,
        confirmedCapacity: cap,
        sourceReference: shoreConfirmRef.trim() || null,
      })
      setFeedback(`Đã ghi nhận xác nhận hoạt động bờ cho chuyến ${shoreConfirmCruise.cruiseCode}.`)
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo xác nhận hoạt động bờ.')
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleRevokeShoreConfirmation() {
    if (mutatingRef.current || !revokeConfirmTarget) return
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      await revokeSupplierShoreConfirmation({
        cruiseId: revokeConfirmTarget.cruiseId,
        confirmationId: revokeConfirmTarget.confirmation.id,
      })
      setFeedback(`Đã thu hồi xác nhận hoạt động bờ của chuyến ${revokeConfirmTarget.cruiseCode}.`)
      setModal(null)
      setRevokeConfirmTarget(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể thu hồi xác nhận hoạt động bờ.')
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleCreateProduct(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current) return
    if (!prodCode.trim() || !prodName.trim() || !prodUnit.trim()) {
      setModalError('Vui lòng nhập đầy đủ mã, tên sản phẩm/món và đơn vị tính.')
      return
    }
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      const created = await createProduct({ code: prodCode, name: prodName, unit: prodUnit })
      setFeedback(`Đã thêm ${created.name} (${created.unit}).`)
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể thêm sản phẩm/món.')
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleCreateMenu(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current) return
    if (!menuOffId || !menuName.trim() || !menuFrom || !menuTo) {
      setModalError('Vui lòng chọn dịch vụ và nhập tên, thời gian hiệu lực thực đơn.')
      return
    }
    if (menuTo < menuFrom) {
      setModalError('Ngày kết thúc hiệu lực không được trước ngày bắt đầu.')
      return
    }
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      const created = await createMenu({ offeringId: menuOffId, name: menuName, effectiveFrom: menuFrom, effectiveTo: menuTo })
      setFeedback(`Đã tạo thực đơn nháp ${created.name}.`)
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo thực đơn.')
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  // R1-02 + R1-03: Canonical non-destructive Menu Items save with explicit readback failure handling
  async function handleSaveMenuItems(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current || !canonicalMenuDetail || menuDetailLoading || menuDetailError) return

    const clearingAllExisting = canonicalMenuDetail.items.length > 0 && selectedProductIds.length === 0
    if (clearingAllExisting && !confirmClearAllItems) {
      setModalError('Vui lòng đánh dấu xác nhận nếu bạn chủ động xóa toàn bộ món khỏi thực đơn này.')
      return
    }

    let items
    try {
      items = buildPreservedMenuItemsPayload(
        canonicalMenuDetail.items,
        selectedProductIds,
        modalProducts,
      )
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể xác định đầy đủ thông tin các món đã chọn.')
      return
    }

    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      await replaceMenuItems({
        menuId: canonicalMenuDetail.id,
        revision: canonicalMenuDetail.revision,
        items,
      })
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.code) {
        setModalError(err.message)
      } else if (err instanceof CleanCoreApiError && err.status === 409) {
        setModalError('Thực đơn vừa được cập nhật từ phiên làm việc khác. Vui lòng tải lại chi tiết thực đơn trước khi lưu để tránh ghi đè dữ liệu.')
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu danh sách món.')
      }
      mutatingRef.current = false
      setMutating(false)
      return
    }

    // PUT succeeded — now perform canonical GET readback (separate try/catch so GET failure NEVER re-sends PUT)
    try {
      const canonicalAfter = await getMenuDetail({ scope: 'me', menuId: canonicalMenuDetail.id })
      setReadbackPending(null)
      setFeedback(`Đã cập nhật ${canonicalAfter.items.length} món trong thực đơn ${canonicalAfter.name}.`)
      setModal(null)
      setReloadTick(t => t + 1)
    } catch {
      setReadbackPending({ menuId: canonicalMenuDetail.id, menuName: canonicalMenuDetail.name })
      setFeedback(null)
      setModal(null)
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleProposeRate(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current || !selectedContract) return
    if (!rateOffId) {
      setModalError('Vui lòng chọn dịch vụ hoặc hoạt động cần đề xuất đơn giá.')
      document.getElementById('rate-off')?.focus()
      return
    }
    const vnd = parseExactVnd(rateVnd)
    if (vnd === null) {
      setModalError('Vui lòng nhập đơn giá thỏa thuận là số nguyên VNĐ không âm.')
      document.getElementById('rate-vnd')?.focus()
      return
    }
    const commParsed = parseCommissionPercentInput(rateCommPct)
    if (!commParsed.ok) {
      setModalError(commParsed.message)
      document.getElementById('rate-comm')?.focus()
      return
    }
    if (!rateFrom || !rateTo || !isStrictLocalDate(rateFrom) || !isStrictLocalDate(rateTo)) {
      setModalError('Vui lòng nhập đầy đủ ngày bắt đầu và ngày kết thúc hiệu lực hợp lệ.')
      document.getElementById(!rateFrom || !isStrictLocalDate(rateFrom) ? 'rate-from' : 'rate-to')?.focus()
      return
    }
    if (rateTo < rateFrom) {
      setModalError('Ngày kết thúc hiệu lực không được trước ngày bắt đầu.')
      document.getElementById('rate-to')?.focus()
      return
    }
    if (rateFrom < selectedContract.validFrom || rateTo > selectedContract.validTo) {
      setModalError(
        `Khoảng hiệu lực đơn giá phải nằm trong thời hạn hợp đồng (${formatVnDateOnly(selectedContract.validFrom)} → ${formatVnDateOnly(selectedContract.validTo)}).`,
      )
      document.getElementById(rateFrom < selectedContract.validFrom ? 'rate-from' : 'rate-to')?.focus()
      return
    }
    if (rateTo < vnToday) {
      setModalError('Ngày kết thúc hiệu lực đơn giá không được ở trong quá khứ.')
      document.getElementById('rate-to')?.focus()
      return
    }
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      await proposeContractRate({
        contractId: selectedContract.id,
        offeringId: rateOffId,
        priceVnd: vnd,
        commissionRate: commParsed.fraction,
        effectiveFrom: rateFrom,
        effectiveTo: rateTo,
      })
      setFeedback('Đã gửi đề xuất đơn giá thỏa thuận cho bộ phận Quản lý tài chính xem xét.')
      setModal(null)
      setRatesTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể gửi đề xuất đơn giá.')
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleProposeTeam(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current) return
    const hc = Number(teamHeadcount)
    const vnd = parseExactVnd(teamRateVnd)
    if (!teamContractId || !teamCode.trim() || !teamName.trim() || !/^\d+$/.test(teamHeadcount.trim()) || !Number.isSafeInteger(hc) || hc < 1 || hc > 2147483647 || vnd === null) {
      setModalError('Vui lòng chọn hợp đồng và nhập đầy đủ mã, tên đội, số người dương và đơn giá VNĐ nguyên hợp lệ.')
      return
    }
    const normalizedCode = teamCode.trim().toUpperCase()
    const duplicateLocalTeam = teamsPage?.items.find(t => t.code.toUpperCase() === normalizedCode)
    if (duplicateLocalTeam) {
      setModalError(`Mã gói đội "${normalizedCode}" đã tồn tại (${duplicateLocalTeam.name}). Vui lòng chọn mã gói đội khác.`)
      return
    }
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      await proposeCrewTeam({
        supplierId: 'me',
        contractId: teamContractId,
        code: teamCode,
        name: teamName,
        teamType,
        headcount: hc,
        pricePerDayVnd: vnd,
        previousTeamId: teamPredecessor?.id ?? null,
      })
      setFeedback(teamPredecessor ? `Đã gửi đề xuất phiên bản kế nhiệm cho đội ${teamPredecessor.name}.` : 'Đã gửi đề xuất gói đội thuê ngoài.')
      setTeamPredecessor(null)
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.code) {
        setModalError(err.message)
      } else if (err instanceof CleanCoreApiError && err.status === 409) {
        setModalError(
          `Không thể gửi đề xuất: mã gói đội "${normalizedCode}" đã tồn tại trong hệ thống, hoặc hợp đồng áp dụng đã hết hạn / không còn ở trạng thái cho phép đề xuất. Vui lòng đổi mã gói đội hoặc kiểm tra lại thời hạn hợp đồng.`,
        )
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể đề xuất gói đội.')
      }
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleSaveShoreTerms(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current || !shoreOffTarget || shoreLoading || shoreLoadFailed || !canEditShoreTerms) return
    if (shoreSourceRef.trim().length > 500) {
      setModalError('Nguồn xác nhận tham chiếu không được vượt quá 500 ký tự.')
      return
    }
    if (durationBasis === 'TOTAL_INCLUSIVE') {
      const total = Number(totalDur)
      if (!totalDur.trim() || !Number.isInteger(total) || total <= 0) {
        setModalError('Tổng thời lượng trọn gói phải là số nguyên dương (phút).')
        return
      }
    } else {
      const out = outMin.trim() ? Number(outMin) : 0
      const act = Number(actMin)
      const ret = retMin.trim() ? Number(retMin) : 0
      const buf = bufMin.trim() ? Number(bufMin) : 0
      if (!actMin.trim() || !Number.isInteger(act) || act <= 0) {
        setModalError('Thời lượng hoạt động chính phải là số nguyên dương (phút).')
        return
      }
      if (!Number.isInteger(out) || out < 0 || !Number.isInteger(ret) || ret < 0 || !Number.isInteger(buf) || buf < 0) {
        setModalError('Thời lượng di chuyển và dự phòng phải là số nguyên không âm.')
        return
      }
    }
    const capTrim = shoreConfirmedCap.trim()
    if (capTrim && (!/^[1-9]\d*$/.test(capTrim) || Number(capTrim) > 10000)) {
      setModalError('Sức chứa xác nhận phải là số nguyên dương (tối đa 10.000 khách).')
      return
    }
    if ((shoreEffFrom && !isStrictLocalDate(shoreEffFrom)) || (shoreEffTo && !isStrictLocalDate(shoreEffTo))) {
      setModalError('Ngày hiệu lực điều kiện bờ không hợp lệ.')
      return
    }
    if (shoreEffFrom && shoreEffTo && shoreEffTo < shoreEffFrom) {
      setModalError('Ngày kết thúc hiệu lực điều kiện bờ không được trước ngày bắt đầu.')
      return
    }
    const hhmmRe = /^([01]\d|2[0-3]):[0-5]\d$/
    for (const w of shoreWindows) {
      if (!hhmmRe.test(w.start.trim()) || !hhmmRe.test(w.end.trim()) || w.end.trim() <= w.start.trim()) {
        setModalError('Khung giờ sẵn sàng phải theo định dạng HH:mm (24 giờ) và giờ kết thúc sau giờ bắt đầu.')
        return
      }
    }
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      const commonExtra = {
        availabilityWindows: shoreWindows.map(w => ({ start: w.start.trim(), end: w.end.trim() })),
        tripSpecificConfirmed: shoreTripSpecific,
        confirmedCapacity: capTrim ? Number(capTrim) : null,
        effectiveFrom: shoreEffFrom || null,
        effectiveTo: shoreEffTo || null,
        confirmedByExternal: shoreConfirmedByExt.trim() || null,
      }
      const body = buildPreservedShoreTermsUpsert(
        existingShoreTerms,
        durationBasis === 'TOTAL_INCLUSIVE'
          ? {
              ...commonExtra,
              durationBasis: 'TOTAL_INCLUSIVE',
              totalDurationMinutes: Number(totalDur),
              sourceReference: shoreSourceRef.trim() || null,
            }
          : {
              ...commonExtra,
              durationBasis: 'COMPONENT_BASED',
              outboundTransferMinutes: outMin.trim() ? Number(outMin) : 0,
              activityDurationMinutes: Number(actMin),
              returnTransferMinutes: retMin.trim() ? Number(retMin) : 0,
              tourBufferMinutes: bufMin.trim() ? Number(bufMin) : 0,
              sourceReference: shoreSourceRef.trim() || null,
            },
      )
      await putOfferingShoreTerms({ offeringId: shoreOffTarget.id, body })
      const canonical = await getOfferingShoreTerms({ offeringId: shoreOffTarget.id }).catch(() => null)
      if (canonical) setExistingShoreTerms(canonical)
      setFeedback(`Đã lưu điều kiện hoạt động bờ cho ${shoreOffTarget.name}.`)
      setModal(null)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu điều kiện hoạt động bờ.')
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function openShoreTermsModal(o: CatalogOffering) {
    setShoreOffTarget(o)
    setExistingShoreTerms(null)
    setShoreLoadFailed(false)
    setModalError(null)
    setShoreLoading(true)
    setModal('shore-terms')
    try {
      const existing = await getOfferingShoreTerms({ offeringId: o.id })
      setExistingShoreTerms(existing)
      setDurationBasis(existing.durationBasis)
      setTotalDur(existing.totalDurationMinutes !== null ? String(existing.totalDurationMinutes) : '')
      setOutMin(existing.outboundTransferMinutes !== null ? String(existing.outboundTransferMinutes) : '')
      setActMin(existing.activityDurationMinutes !== null ? String(existing.activityDurationMinutes) : '')
      setRetMin(existing.returnTransferMinutes !== null ? String(existing.returnTransferMinutes) : '')
      setBufMin(String(existing.tourBufferMinutes))
      setShoreSourceRef(existing.sourceReference ?? '')
      setShoreConfirmedCap(existing.confirmedCapacity !== null ? String(existing.confirmedCapacity) : '')
      setShoreEffFrom(existing.effectiveFrom ?? '')
      setShoreEffTo(existing.effectiveTo ?? '')
      setShoreConfirmedByExt(existing.confirmedByExternal ?? '')
      setShoreTripSpecific(existing.tripSpecificConfirmed)
      setShoreWindows(existing.availabilityWindows.map(w => ({ start: w.start, end: w.end })))
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.status === 404) {
        setExistingShoreTerms(null)
        setDurationBasis('TOTAL_INCLUSIVE')
        setTotalDur('')
        setOutMin('')
        setActMin('')
        setRetMin('')
        setBufMin('0')
        setShoreSourceRef('')
        setShoreConfirmedCap('')
        setShoreEffFrom('')
        setShoreEffTo('')
        setShoreConfirmedByExt('')
        setShoreTripSpecific(false)
        setShoreWindows([])
      } else {
        setShoreLoadFailed(true)
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải điều kiện hoạt động bờ hiện có. Đóng và thử mở lại trước khi lưu để tránh ghi đè dữ liệu.')
      }
    } finally {
      setShoreLoading(false)
    }
  }

  const meta = SECTION_META[section]
  const canEditShoreLocation = Boolean(
    shoreOffTarget
      && shoreOffTarget.status === 'DRAFT'
      && shoreOffTarget.locationType === 'ONSHORE'
      && shoreOffTarget.kind === 'ACTIVITY',
  )
  // BE-22: Backend rejects shore-terms mutation on RETIRED offerings (HTTP 409)
  const canEditShoreTerms = Boolean(
    shoreOffTarget
      && shoreOffTarget.status !== 'RETIRED'
      && shoreOffTarget.locationType === 'ONSHORE',
  )

  const activePage =
    section === 'offerings'
      ? offeringsPage
      : section === 'products'
        ? productsPage
        : section === 'menus'
          ? menusPage
          : section === 'contracts'
            ? contractsPage
            : section === 'shore-confirmations'
              ? shoreCruisesPage
              : teamsPage

  const supportsServerSearch = section !== 'teams'
  const vnToday = todayVnLocalDate()
  const ratesReady = Boolean(ratesReqKey && ratesState.key === ratesReqKey && !ratesLoading && !ratesError)

  const headerAction =
    section === 'offerings' ? (
      <Button type="button" tone="primary" autoWidth onClick={() => { setOffCode(''); setOffName(''); setOffCap(''); setOffDuration(''); setOffRes(false); setModalError(null); setModal('offering') }}>
        Tạo dịch vụ / hoạt động
      </Button>
    ) : section === 'products' ? (
      <Button type="button" tone="primary" autoWidth onClick={() => { setProdCode(''); setProdName(''); setProdUnit(''); setModalError(null); setModal('product') }}>
        Thêm sản phẩm
      </Button>
    ) : section === 'menus' ? (
      <Button type="button" tone="primary" autoWidth onClick={() => void openCreateMenuModal()}>
        Tạo thực đơn
      </Button>
    ) : section === 'teams' ? (
      <Button type="button" tone="primary" autoWidth onClick={() => void openProposeTeamModal()}>
        Đề xuất đội nhân sự
      </Button>
    ) : undefined

  const toolbar = supportsServerSearch ? (
    <>
      <ListFilters
        label={`Tìm kiếm ${meta.title}`}
        onSubmit={handleSearchSubmit}
        actions={
          <div className={styles.actionRow}>
            <Button type="submit" tone="secondary" autoWidth>
              Tìm kiếm
            </Button>
            {(draftQuery || appliedQuery || page > 0 || pageSize !== 20) && (
              <Button type="button" tone="text" autoWidth onClick={handleResetFilters}>
                Đặt lại
              </Button>
            )}
          </div>
        }
      >
        <Field htmlFor={`sup-portal-search-${section}`} label={meta.searchLabel}>
          <input
            id={`sup-portal-search-${section}`}
            type="search"
            placeholder={meta.searchPlaceholder}
            value={draftQuery}
            onChange={e => setDraftQuery(e.target.value)}
          />
        </Field>
      </ListFilters>
      {appliedQuery && !error && (
        <div className={styles.filterSummaryBar}>
          <div className={styles.filterChips}>
            <span className={styles.filterChip}>Từ khóa: “{appliedQuery}”</span>
          </div>
          {activePage && <span>{activePage.total} kết quả</span>}
        </div>
      )}
    </>
  ) : null

  const renderSectionState = (content: React.ReactNode) => {
    if (error) {
      return (
        <Notice tone="error" title="Không thể tải dữ liệu">
          <div>{error}</div>
          <div className={styles.inlineActions}>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
              Thử lại
            </Button>
          </div>
        </Notice>
      )
    }
    if (loading && !activePage) {
      return <Loading label={`Đang tải ${meta.title.toLowerCase()}…`} />
    }
    if (activePage && activePage.items.length === 0) {
      if (appliedQuery && supportsServerSearch) {
        return (
          <Empty title={meta.filteredEmptyLabel}>
            <div className={styles.inlineActions}>
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={handleResetFilters}>
                Đặt lại bộ lọc
              </Button>
            </div>
          </Empty>
        )
      }
      return <Empty title={meta.emptyLabel} />
    }
    return (
      <>
        {content}
        {activePage && (
          <HrPagination
            page={page + 1}
            pageSize={pageSize}
            totalItems={activePage.total}
            pageSizeOptions={PAGE_SIZE_OPTIONS}
            itemLabel={meta.itemLabel}
            ariaLabel={`Phân trang ${meta.title.toLowerCase()}`}
            onPageChange={next1Based => updateListUrl(appliedQuery, Math.max(0, next1Based - 1), pageSize)}
            onPageSizeChange={nextSize => updateListUrl(appliedQuery, 0, nextSize)}
          />
        )}
      </>
    )
  }

  return (
    <div className={styles.stack}>
      <PageHeader
        title={meta.title}
        description={meta.description}
        breadcrumbItems={[{ label: 'Không gian cung ứng', to: '/supplier/offerings' }]}
        actions={headerAction}
      />

      {feedback && <Notice tone="success" title="Đã cập nhật">{feedback}</Notice>}

      {actionError && (
        <Notice tone="error" title={actionError.title}>
          <div>{actionError.message}</div>
          <div className={styles.inlineActions}>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => { setActionError(null); setReloadTick(t => t + 1) }}>
              Tải lại danh sách
            </Button>
            <Button type="button" tone="text" size="compact" autoWidth onClick={() => setActionError(null)}>
              Đóng thông báo
            </Button>
          </div>
        </Notice>
      )}

      {readbackPending && section === 'menus' && (
        <Notice tone="warning" title="Đã lưu thay đổi. Chưa thể tải lại thực đơn.">
          <div>
            Thay đổi cho thực đơn <strong>{readbackPending.menuName}</strong> đã được ghi nhận, nhưng hệ thống chưa đồng bộ lại được chi tiết mới nhất.
          </div>
          <div className={styles.inlineActions}>
            <Button type="button" tone="secondary" size="compact" autoWidth busy={readbackRetrying} onClick={() => void handleRetryMenuReadback()}>
              Thử lại đồng bộ
            </Button>
          </div>
        </Notice>
      )}

      {section === 'offerings' && (
        <Panel title={`Danh sách dịch vụ và hoạt động${offeringsPage ? ` (${offeringsPage.total})` : ''}`}>
          {toolbar}
          {renderSectionState(
            offeringsPage && (
              <>
                <div className={styles.desktopTable}>
                  <DataTable label="Dịch vụ và hoạt động" headers={['Tên', 'Loại', 'Vị trí', 'Thời lượng', 'Trạng thái', '']}>
                    {offeringsPage.items.map(o => (
                      <tr key={o.id}>
                        <td><EntityIdentity name={o.name} code={o.code} /></td>
                        <td className={styles.nowrap}>{o.kind === 'SERVICE' ? 'Dịch vụ' : 'Hoạt động'}</td>
                        <td className={styles.nowrap}>{o.locationType === 'ONBOARD' ? 'Trên tàu' : 'Trên bờ'}</td>
                        <td className={styles.nowrap}>{o.durationMinutes ? formatDurationHmVi(o.durationMinutes) : '—'}</td>
                        <td className={styles.nowrap}><Badge label={formatCatalogStatusLabel(o.status)} tone={o.status === 'ACTIVE' ? 'success' : 'neutral'} /></td>
                        <td>
                          <div className={styles.actionRow}>
                            {o.locationType === 'ONSHORE' && o.kind === 'ACTIVITY' && (
                              <>
                                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void openShoreLocationModal(o)}>
                                  Địa điểm bờ
                                </Button>
                                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void openShoreTermsModal(o)}>
                                  Điều kiện bờ
                                </Button>
                              </>
                            )}
                            {o.status === 'DRAFT' && (
                              <>
                                <Button
                                  type="button"
                                  tone="secondary"
                                  size="compact"
                                  autoWidth
                                  onClick={() => {
                                    setEditOfferingTarget(o)
                                    setOffName(o.name)
                                    setOffKind(o.kind)
                                    setOffLoc(o.locationType)
                                    setOffCap(o.capacity !== null ? String(o.capacity) : '')
                                    setOffDuration(o.durationMinutes !== null ? String(o.durationMinutes) : '')
                                    setOffRes(o.requiresReservation)
                                    setModalError(null)
                                    setModal('edit-offering')
                                  }}
                                >
                                  Chỉnh sửa
                                </Button>
                                <Button
                                  type="button"
                                  tone="primary"
                                  size="compact"
                                  autoWidth
                                  onClick={() => {
                                    setOfferingTransitionTarget({ offering: o, action: 'activate' })
                                    setModalError(null)
                                    setModal('confirm-offering-transition')
                                  }}
                                >
                                  Kích hoạt
                                </Button>
                              </>
                            )}
                            {o.status === 'ACTIVE' && (
                              <Button
                                type="button"
                                tone="danger"
                                size="compact"
                                autoWidth
                                onClick={() => {
                                  setOfferingTransitionTarget({ offering: o, action: 'retire' })
                                  setModalError(null)
                                  setModal('confirm-offering-transition')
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

                <div className={styles.mobileList} aria-label="Dịch vụ và hoạt động">
                  {offeringsPage.items.map(o => (
                    <article key={o.id} className={styles.mobileCard}>
                      <div className={styles.mobileCardTop}>
                        <EntityIdentity name={o.name} code={o.code} />
                        <Badge label={formatCatalogStatusLabel(o.status)} tone={o.status === 'ACTIVE' ? 'success' : 'neutral'} />
                      </div>
                      <div className={styles.mobileCardMeta}>
                        <span>{o.kind === 'SERVICE' ? 'Dịch vụ' : 'Hoạt động'}</span>
                        <span>{o.locationType === 'ONBOARD' ? 'Trên tàu' : 'Trên bờ'}</span>
                        {o.durationMinutes !== null && <span>{formatDurationHmVi(o.durationMinutes)}</span>}
                      </div>
                      {(o.status === 'DRAFT' || o.status === 'ACTIVE' || (o.locationType === 'ONSHORE' && o.kind === 'ACTIVITY')) && (
                        <div className={styles.mobileCardActions}>
                          {o.locationType === 'ONSHORE' && o.kind === 'ACTIVITY' && (
                            <>
                              <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void openShoreLocationModal(o)}>
                                Địa điểm bờ
                              </Button>
                              <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void openShoreTermsModal(o)}>
                                Điều kiện bờ
                              </Button>
                            </>
                          )}
                          {o.status === 'DRAFT' && (
                            <>
                              <Button
                                type="button"
                                tone="secondary"
                                size="compact"
                                autoWidth
                                onClick={() => {
                                  setEditOfferingTarget(o)
                                  setOffName(o.name)
                                  setOffKind(o.kind)
                                  setOffLoc(o.locationType)
                                  setOffCap(o.capacity !== null ? String(o.capacity) : '')
                                  setOffDuration(o.durationMinutes !== null ? String(o.durationMinutes) : '')
                                  setOffRes(o.requiresReservation)
                                  setModalError(null)
                                  setModal('edit-offering')
                                }}
                              >
                                Chỉnh sửa
                              </Button>
                              <Button
                                type="button"
                                tone="primary"
                                size="compact"
                                autoWidth
                                onClick={() => {
                                  setOfferingTransitionTarget({ offering: o, action: 'activate' })
                                  setModalError(null)
                                  setModal('confirm-offering-transition')
                                }}
                              >
                                Kích hoạt
                              </Button>
                            </>
                          )}
                          {o.status === 'ACTIVE' && (
                            <Button
                              type="button"
                              tone="danger"
                              size="compact"
                              autoWidth
                              onClick={() => {
                                setOfferingTransitionTarget({ offering: o, action: 'retire' })
                                setModalError(null)
                                setModal('confirm-offering-transition')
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
              </>
            ),
          )}
        </Panel>
      )}

      {section === 'products' && (
        <Panel title={`Danh mục sản phẩm / món${productsPage ? ` (${productsPage.total})` : ''}`}>
          {toolbar}
          {renderSectionState(
            productsPage && (
              <>
                <div className={styles.desktopTable}>
                  <DataTable label="Sản phẩm và món" headers={['Tên sản phẩm / món', 'Đơn vị tính', 'Trạng thái', '']}>
                    {productsPage.items.map(p => (
                      <tr key={p.id}>
                        <td><EntityIdentity name={p.name} code={p.code} /></td>
                        <td className={styles.nowrap}>{formatProductUnitLabelVi(p.unit)}</td>
                        <td className={styles.nowrap}><Badge label={formatCatalogStatusLabel(p.status)} tone={p.status === 'ACTIVE' ? 'success' : 'neutral'} /></td>
                        <td className={styles.nowrap}>
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            onClick={() => {
                              setEditProductTarget(p)
                              setProdName(p.name)
                              setProdUnit(p.unit)
                              setProdStatus(p.status)
                              setModalError(null)
                              setModal('edit-product')
                            }}
                          >
                            Chỉnh sửa
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </DataTable>
                </div>
                <div className={styles.mobileList} aria-label="Sản phẩm và món">
                  {productsPage.items.map(p => (
                    <article key={p.id} className={styles.mobileCard}>
                      <div className={styles.mobileCardTop}>
                        <EntityIdentity name={p.name} code={p.code} />
                        <Badge label={formatCatalogStatusLabel(p.status)} tone={p.status === 'ACTIVE' ? 'success' : 'neutral'} />
                      </div>
                      <div className={styles.mobileCardMeta}>
                        <span>Đơn vị: {formatProductUnitLabelVi(p.unit)}</span>
                      </div>
                      <div className={styles.mobileCardActions}>
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          onClick={() => {
                            setEditProductTarget(p)
                            setProdName(p.name)
                            setProdUnit(p.unit)
                            setProdStatus(p.status)
                            setModalError(null)
                            setModal('edit-product')
                          }}
                        >
                          Chỉnh sửa
                        </Button>
                      </div>
                    </article>
                  ))}
                </div>
              </>
            ),
          )}
        </Panel>
      )}

      {section === 'menus' && (
        <Panel title={`Danh sách thực đơn${menusPage ? ` (${menusPage.total})` : ''}`}>
          {toolbar}
          {renderSectionState(
            menusPage && (
              <>
                <div className={styles.desktopTable}>
                  <DataTable
                    label="Thực đơn"
                    headers={['Tên thực đơn', 'Số món', 'Hiệu lực', 'Trạng thái', '']}
                    compact
                    stickyLastColumn
                  >
                    {menusPage.items.map(m => {
                      const temporal =
                        m.effectiveTo < vnToday
                          ? { label: 'Hết kỳ hiệu lực', tone: 'warning' as const }
                          : m.effectiveFrom > vnToday
                            ? { label: 'Chưa đến kỳ hiệu lực', tone: 'neutral' as const }
                            : { label: 'Trong kỳ hiệu lực', tone: 'success' as const }
                      const countSummary = formatMenuItemCountSummary(m)
                      return (
                        <tr key={m.id}>
                          <td style={{ maxWidth: 260 }}>
                            <EntityIdentity name={m.name} code={m.version !== null ? `Phiên bản v${m.version}` : undefined} />
                          </td>
                          <td className={styles.nowrap}>
                            {countSummary ?? <span className={styles.subtleText}>Xem chi tiết</span>}
                          </td>
                          <td>
                            <DateRangeCell from={formatVnDateOnly(m.effectiveFrom)} to={formatVnDateOnly(m.effectiveTo)} />
                            <div style={{ marginTop: 4 }}><Badge label={temporal.label} tone={temporal.tone} /></div>
                          </td>
                          <td className={styles.nowrap}><Badge label={formatCatalogStatusLabel(m.status)} tone={m.status === 'PUBLISHED' || m.status === 'ACTIVE' ? 'success' : 'neutral'} /></td>
                          <td className={styles.nowrap}>
                            <div className={styles.actionRow}>
                              {m.status === 'DRAFT' && (
                                <>
                                  <Button
                                    type="button"
                                    tone="secondary"
                                    size="compact"
                                    autoWidth
                                    onClick={() => {
                                      setEditMenuTarget(m)
                                      setMenuName(m.name)
                                      setMenuFrom(m.effectiveFrom)
                                      setMenuTo(m.effectiveTo)
                                      setModalError(null)
                                      setModal('edit-menu')
                                    }}
                                  >
                                    Sửa thông tin
                                  </Button>
                                  <Button
                                    type="button"
                                    tone="secondary"
                                    size="compact"
                                    autoWidth
                                    onClick={() => void openMenuItemsModal(m)}
                                  >
                                    Chọn món
                                  </Button>
                                  <Button
                                    type="button"
                                    tone="primary"
                                    size="compact"
                                    autoWidth
                                    onClick={() => {
                                      setMenuTransitionTarget({ menu: m, action: 'publish' })
                                      setModalError(null)
                                      setModal('confirm-menu-transition')
                                    }}
                                  >
                                    Áp dụng
                                  </Button>
                                </>
                              )}
                              {(m.status === 'ACTIVE' || m.status === 'PUBLISHED') && (
                                <>
                                  <Button
                                    type="button"
                                    tone="secondary"
                                    size="compact"
                                    autoWidth
                                    onClick={async () => {
                                      if (mutatingRef.current) return
                                      mutatingRef.current = true
                                      setActionError(null)
                                      try {
                                        const nextVer = await transitionMenu({ menuId: m.id, action: 'versions', revision: m.revision })
                                        setFeedback(`Đã tạo phiên bản nháp mới (${nextVer.version !== null ? `v${nextVer.version}` : 'mới'}) từ thực đơn ${m.name}.`)
                                        setReloadTick(t => t + 1)
                                      } catch (err) {
                                        setActionError({
                                          title: 'Không thể tạo phiên bản mới',
                                          message: err instanceof CleanCoreApiError ? err.message : 'Không thể tạo phiên bản thực đơn mới.',
                                        })
                                      } finally {
                                        mutatingRef.current = false
                                      }
                                    }}
                                  >
                                    Tạo phiên bản mới
                                  </Button>
                                  <Button
                                    type="button"
                                    tone="danger"
                                    size="compact"
                                    autoWidth
                                    onClick={() => {
                                      setMenuTransitionTarget({ menu: m, action: 'retire' })
                                      setModalError(null)
                                      setModal('confirm-menu-transition')
                                    }}
                                  >
                                    Ngừng áp dụng
                                  </Button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </DataTable>
                </div>

                <div className={styles.mobileList} aria-label="Thực đơn">
                  {menusPage.items.map(m => {
                    const temporal =
                      m.effectiveTo < vnToday
                        ? { label: 'Hết kỳ hiệu lực', tone: 'warning' as const }
                        : m.effectiveFrom > vnToday
                          ? { label: 'Chưa đến kỳ hiệu lực', tone: 'neutral' as const }
                          : { label: 'Trong kỳ hiệu lực', tone: 'success' as const }
                    return (
                      <article key={m.id} className={styles.mobileCard}>
                        <div className={styles.mobileCardTop}>
                          <strong>{m.name}{m.version !== null ? ` (v${m.version})` : ''}</strong>
                          <Badge label={formatCatalogStatusLabel(m.status)} tone={m.status === 'PUBLISHED' || m.status === 'ACTIVE' ? 'success' : 'neutral'} />
                        </div>
                        <div className={styles.mobileCardMeta}>
                          <span>{formatVnDateOnly(m.effectiveFrom)} → {formatVnDateOnly(m.effectiveTo)}</span>
                          <span>{formatMenuItemCountSummary(m) ?? 'Xem món trong chi tiết'}</span>
                          <Badge label={temporal.label} tone={temporal.tone} />
                        </div>
                        {(m.status === 'DRAFT' || m.status === 'ACTIVE' || m.status === 'PUBLISHED') && (
                          <div className={styles.mobileCardActions}>
                            {m.status === 'DRAFT' && (
                              <>
                                <Button
                                  type="button"
                                  tone="secondary"
                                  size="compact"
                                  autoWidth
                                  onClick={() => {
                                    setEditMenuTarget(m)
                                    setMenuName(m.name)
                                    setMenuFrom(m.effectiveFrom)
                                    setMenuTo(m.effectiveTo)
                                    setModalError(null)
                                    setModal('edit-menu')
                                  }}
                                >
                                  Sửa thông tin
                                </Button>
                                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void openMenuItemsModal(m)}>
                                  Chọn món
                                </Button>
                                <Button
                                  type="button"
                                  tone="primary"
                                  size="compact"
                                  autoWidth
                                  onClick={() => {
                                    setMenuTransitionTarget({ menu: m, action: 'publish' })
                                    setModalError(null)
                                    setModal('confirm-menu-transition')
                                  }}
                                >
                                  Áp dụng
                                </Button>
                              </>
                            )}
                            {(m.status === 'ACTIVE' || m.status === 'PUBLISHED') && (
                              <>
                                <Button
                                  type="button"
                                  tone="secondary"
                                  size="compact"
                                  autoWidth
                                  onClick={async () => {
                                    if (mutatingRef.current) return
                                    mutatingRef.current = true
                                    try {
                                      const nextVer = await transitionMenu({ menuId: m.id, action: 'versions', revision: m.revision })
                                      setActionError(null)
                                      setFeedback(`Đã tạo phiên bản nháp mới (${nextVer.version !== null ? `v${nextVer.version}` : 'mới'}) từ thực đơn ${m.name}.`)
                                      setReloadTick(t => t + 1)
                                    } catch (err) {
                                      setActionError({
                                        title: 'Không thể tạo phiên bản mới',
                                        message: err instanceof CleanCoreApiError ? err.message : 'Không thể tạo phiên bản thực đơn mới.',
                                      })
                                    } finally {
                                      mutatingRef.current = false
                                    }
                                  }}
                                >
                                  Tạo phiên bản mới
                                </Button>
                                <Button
                                  type="button"
                                  tone="danger"
                                  size="compact"
                                  autoWidth
                                  onClick={() => {
                                    setMenuTransitionTarget({ menu: m, action: 'retire' })
                                    setModalError(null)
                                    setModal('confirm-menu-transition')
                                  }}
                                >
                                  Ngừng áp dụng
                                </Button>
                              </>
                            )}
                          </div>
                        )}
                      </article>
                    )
                  })}
                </div>
              </>
            ),
          )}
        </Panel>
      )}

      {section === 'contracts' && (
        <div className={styles.stack}>
          <Panel title={`Hợp đồng của đơn vị${contractsPage ? ` (${contractsPage.total})` : ''}`}>
            {toolbar}
            {renderSectionState(
              contractsPage && (
                <>
                  <div className={styles.desktopTable}>
                    <DataTable label="Hợp đồng của tôi" headers={['Mã hợp đồng', 'Hiệu lực', 'Trạng thái', '']}>
                      {contractsPage.items.map(c => (
                        <tr key={c.id}>
                          <td className={styles.nowrap}><strong>{c.code}</strong></td>
                          <td className={styles.nowrap}>{formatVnDateOnly(c.validFrom)} → {formatVnDateOnly(c.validTo)}</td>
                          <td className={styles.nowrap}><Badge label={formatContractStatusLabel(c)} tone={c.status === 'ACTIVE' ? 'success' : 'warning'} /></td>
                          <td>
                            <div className={styles.actionRow}>
                              <Button
                                type="button"
                                tone={selectedContract?.id === c.id ? 'primary' : 'secondary'}
                                size="compact"
                                autoWidth
                                onClick={() => {
                                  if (selectedContract?.id !== c.id) {
                                    setSelectedContract(c)
                                    setRatesPageIdx(0)
                                  }
                                }}
                              >
                                Xem đơn giá
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </DataTable>
                  </div>

                  <div className={styles.mobileList} aria-label="Hợp đồng của tôi">
                    {contractsPage.items.map(c => (
                      <article key={c.id} className={styles.mobileCard}>
                        <div className={styles.mobileCardTop}>
                          <strong>{c.code}</strong>
                          <Badge label={formatContractStatusLabel(c)} tone={c.status === 'ACTIVE' ? 'success' : 'warning'} />
                        </div>
                        <div className={styles.mobileCardMeta}>
                          <span>{formatVnDateOnly(c.validFrom)} → {formatVnDateOnly(c.validTo)}</span>
                        </div>
                        <div className={styles.mobileCardActions}>
                          <Button
                            type="button"
                            tone={selectedContract?.id === c.id ? 'primary' : 'secondary'}
                            size="compact"
                            autoWidth
                            onClick={() => {
                              if (selectedContract?.id !== c.id) {
                                setSelectedContract(c)
                                setRatesPageIdx(0)
                              }
                            }}
                          >
                            Xem đơn giá
                          </Button>
                        </div>
                      </article>
                    ))}
                  </div>
                </>
              ),
            )}
          </Panel>

          {selectedContract && (
            <Panel
              title={`Đơn giá thỏa thuận — ${selectedContract.code}${ratesPage && ratesReady ? ` (${ratesPage.total})` : ''}`}
              actions={
                selectedContract.status !== 'TERMINATED' && selectedContract.status !== 'EXPIRED' ? (
                  <Button
                    type="button"
                    tone="primary"
                    size="compact"
                    autoWidth
                    onClick={() => void openProposeRateModal(selectedContract)}
                  >
                    Đề xuất đơn giá
                  </Button>
                ) : undefined
              }
            >
              {ratesError ? (
                <Notice tone="error" title="Không thể tải đơn giá thỏa thuận">
                  <div>{ratesError}</div>
                  <div className={styles.inlineActions}>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setRatesTick(t => t + 1)}>
                      Thử lại
                    </Button>
                  </div>
                </Notice>
              ) : ratesLoading || !ratesReady ? (
                <Loading label={`Đang tải đơn giá cho hợp đồng ${selectedContract.code}…`} />
              ) : !ratesPage || ratesPage.items.length === 0 ? (
                <Empty title="Chưa có đơn giá nào cho hợp đồng này." />
              ) : (
                <>
                  <DataTable
                    label="Đơn giá của tôi"
                    headers={['Dịch vụ / Hoạt động', 'Đơn giá thỏa thuận', 'Tỷ lệ hoa hồng', 'Hiệu lực', 'Trạng thái']}
                    numericColumns={[1, 2]}
                    compact
                  >
                    {ratesPage.items.map(r => {
                      const matchedOff = rateOfferingsLookup.get(r.offeringId)
                      const offName = r.offeringName ?? matchedOff?.name ?? 'Dịch vụ theo hợp đồng'
                      const offCode = r.offeringCode ?? matchedOff?.code ?? null
                      return (
                        <tr key={r.id}>
                          <td style={{ maxWidth: 260 }}><EntityIdentity name={offName} code={offCode} /></td>
                          <td className={styles.numericCell}><strong>{formatVnd(r.priceVnd)}</strong></td>
                          <td className={styles.numericCell}>{Number((r.commissionRate * 100).toFixed(4))}%</td>
                          <td><DateRangeCell from={formatVnDateOnly(r.effectiveFrom)} to={formatVnDateOnly(r.effectiveTo)} /></td>
                          <td className={styles.nowrap}><Badge label={formatCatalogStatusLabel(r.status)} tone={r.status === 'APPROVED' ? 'success' : 'warning'} /></td>
                        </tr>
                      )
                    })}
                  </DataTable>
                  <HrPagination
                    page={ratesPageIdx + 1}
                    pageSize={RATES_PAGE_SIZE}
                    totalItems={ratesPage.total}
                    itemLabel="đơn giá"
                    ariaLabel="Phân trang đơn giá thỏa thuận"
                    onPageChange={next1Based => setRatesPageIdx(Math.max(0, next1Based - 1))}
                  />
                </>
              )}
            </Panel>
          )}
        </div>
      )}

      {section === 'teams' && (
        <Panel title={`Đội nhân sự${teamsPage ? ` (${teamsPage.total})` : ''}`}>
          {renderSectionState(
            teamsPage && (
              <>
                <div className={styles.desktopTable}>
                  <DataTable label="Đội nhân sự của nhà cung cấp" headers={['Gói đội', 'Phân loại', 'Số người', 'Đơn giá / ngày', 'Trạng thái', '']} numericColumns={[2, 3]}>
                    {teamsPage.items.map(t => (
                      <tr key={t.id}>
                        <td><EntityIdentity name={t.name} code={`${t.code} · v${t.version}`} /></td>
                        <td className={styles.nowrap}>{TEAM_TYPE_LABELS[t.teamType]}</td>
                        <td className={styles.numericCell}>{t.headcount}</td>
                        <td className={styles.numericCell}>{t.pricePerDayVnd === null ? 'Không hiển thị' : formatVnd(t.pricePerDayVnd)}</td>
                        <td className={styles.nowrap}><Badge label={formatCatalogStatusLabel(t.status)} tone={t.status === 'APPROVED' ? 'success' : 'warning'} /></td>
                        <td className={styles.nowrap}>
                          {(t.status === 'APPROVED' || t.status === 'RETIRED') && (
                            <Button
                              type="button"
                              tone="secondary"
                              size="compact"
                              autoWidth
                              onClick={() => void openProposeTeamModal(t)}
                            >
                              Phiên bản kế nhiệm
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </DataTable>
                </div>

                <div className={styles.mobileList} aria-label="Đội nhân sự của nhà cung cấp">
                  {teamsPage.items.map(t => (
                    <article key={t.id} className={styles.mobileCard}>
                      <div className={styles.mobileCardTop}>
                        <EntityIdentity name={t.name} code={`${t.code} · v${t.version}`} />
                        <Badge label={formatCatalogStatusLabel(t.status)} tone={t.status === 'APPROVED' ? 'success' : 'warning'} />
                      </div>
                      <div className={styles.mobileCardMeta}>
                        <span>{TEAM_TYPE_LABELS[t.teamType]}</span>
                        <span>{t.headcount} người</span>
                        <span>{t.pricePerDayVnd === null ? 'Đơn giá: Không hiển thị' : `${formatVnd(t.pricePerDayVnd)} / ngày`}</span>
                      </div>
                      {(t.status === 'APPROVED' || t.status === 'RETIRED') && (
                        <div className={styles.mobileCardActions}>
                          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void openProposeTeamModal(t)}>
                            Phiên bản kế nhiệm
                          </Button>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </>
            ),
          )}
        </Panel>
      )}

      {section === 'shore-confirmations' && (
        <Panel
          title={`Chuyến du thuyền cần xác nhận hoạt động bờ${shoreCruisesPage ? ` (${shoreCruisesPage.total})` : ''}`}
        >
          {toolbar}
          <div className={styles.filterSummaryBar}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={includePortMatchedDrafts}
                onChange={e => {
                  setIncludePortMatchedDrafts(e.target.checked)
                  if (page !== 0) {
                    const next = new URLSearchParams(searchParams)
                    next.delete('page')
                    setSearchParams(next, { replace: true })
                  }
                }}
              />
              <span>Hiển thị cả chuyến bản nháp có cảng khớp địa bàn cung ứng</span>
            </label>
          </div>
          {renderSectionState(
            shoreCruisesPage && (
              <div className={styles.stack}>
                {shoreCruisesPage.items.map(cruise => {
                  const stopById = new Map(cruise.stops.map(s => [s.cruisePortId, s]))
                  const offById = new Map(cruise.ownOfferings.map(o => [o.offeringId, o]))
                  const canCreate = cruise.allowedActions.includes('CREATE_SHORE_CONFIRMATION') || cruise.cruiseStatus === 'DRAFT'
                  return (
                    <Panel
                      key={cruise.cruiseId}
                      title={`${cruise.cruiseCode} — ${cruise.cruiseTitle}`}
                      actions={
                        canCreate && cruise.stops.length > 0 && cruise.ownOfferings.length > 0 ? (
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            onClick={() => {
                              const firstStop = cruise.stops.find(s => s.shoreAccessApplicable) ?? cruise.stops[0]
                              const firstOff = cruise.ownOfferings.find(o => o.portId === firstStop?.portId) ?? cruise.ownOfferings[0]
                              setShoreConfirmCruise(cruise)
                              setShoreConfirmStopId(firstStop?.cruisePortId ?? '')
                              setShoreConfirmOfferingId(firstOff?.offeringId ?? '')
                              setShoreConfirmStartsAt('')
                              setShoreConfirmEndsAt('')
                              setShoreConfirmCap(firstOff?.capacity ? String(firstOff.capacity) : '')
                              setShoreConfirmRef('')
                              setModalError(null)
                              setModal('shore-confirm-create')
                            }}
                          >
                            Xác nhận lịch bờ
                          </Button>
                        ) : undefined
                      }
                    >
                      <div className={styles.stack}>
                        <div className={styles.actionRow}>
                          <Badge label={formatCruiseStatusVi(cruise.cruiseStatus)} tone={cruise.cruiseStatus === 'APPROVED' ? 'success' : 'neutral'} />
                          <span className={styles.subtleText}>
                            {formatVnDateTime24(cruise.departureAt)} → {formatVnDateTime24(cruise.returnAt)}
                          </span>
                          <span className={styles.subtleText}>
                            · {cruise.stops.length} điểm dừng phù hợp · {cruise.ownOfferings.length} hoạt động bờ của đơn vị
                          </span>
                        </div>

                        {cruise.existingConfirmations.length === 0 ? (
                          <p className={styles.subtleText} style={{ margin: 0 }}>
                            Chưa có xác nhận hoạt động bờ nào cho chuyến này.
                          </p>
                        ) : (
                          <DataTable
                            label={`Xác nhận hoạt động bờ của chuyến ${cruise.cruiseCode}`}
                            headers={['Điểm dừng', 'Hoạt động bờ', 'Khung giờ xác nhận', 'Sức chứa', 'Trạng thái', '']}
                            compact
                          >
                            {cruise.existingConfirmations.map(cf => {
                              const st = stopById.get(cf.cruisePortId)
                              const off = offById.get(cf.offeringId)
                              return (
                                <tr key={cf.id}>
                                  <td className={styles.nowrap}>{st ? `${st.portName} (${st.portCode})` : 'Điểm dừng trên hải trình'}</td>
                                  <td><EntityIdentity name={off?.offeringName ?? 'Hoạt động bờ'} code={off?.offeringCode} /></td>
                                  <td className={styles.nowrap}>{formatVnDateTime24(cf.confirmedStartsAt)} → {formatVnDateTime24(cf.confirmedEndsAt)}</td>
                                  <td className={styles.numericCell}>{cf.confirmedCapacity} khách</td>
                                  <td className={styles.nowrap}>
                                    <Badge
                                      label={cf.status === 'CONFIRMED' ? 'Đã xác nhận' : 'Đã thu hồi'}
                                      tone={cf.status === 'CONFIRMED' ? 'success' : 'neutral'}
                                    />
                                  </td>
                                  <td className={styles.nowrap}>
                                    {cf.status === 'CONFIRMED' && (
                                      <Button
                                        type="button"
                                        tone="danger"
                                        size="compact"
                                        autoWidth
                                        onClick={() => {
                                          setRevokeConfirmTarget({ cruiseId: cruise.cruiseId, cruiseCode: cruise.cruiseCode, confirmation: cf })
                                          setModalError(null)
                                          setModal('shore-confirm-revoke')
                                        }}
                                      >
                                        Thu hồi
                                      </Button>
                                    )}
                                  </td>
                                </tr>
                              )
                            })}
                          </DataTable>
                        )}
                      </div>
                    </Panel>
                  )
                })}
              </div>
            ),
          )}
        </Panel>
      )}

      {/* Shore Activity Location Modal */}
      {modal === 'shore-location' && shoreOffTarget && (
        <Modal
          title={`Địa điểm bờ — ${shoreOffTarget.name}`}
          description="Khai báo cảng dừng và điểm đến bờ để CASMS điều phối và xây dựng gói nghỉ dưỡng. Nhà cung cấp chịu trách nhiệm tổ chức; CASMS hỗ trợ bán tour trong gói."
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>
                {canEditShoreLocation ? 'Hủy' : 'Đóng'}
              </Button>
              {canEditShoreLocation && (
                <Button type="submit" form="cc-shore-loc-form" tone="primary" autoWidth busy={mutating} disabled={shoreLoading}>
                  {mutating ? 'Đang lưu…' : 'Lưu địa điểm bờ'}
                </Button>
              )}
            </div>
          }
        >
          {shoreLoading ? (
            <Loading label="Đang tải thông tin địa điểm bờ…" />
          ) : (
            <form id="cc-shore-loc-form" className={styles.formStack} onSubmit={handleSaveShoreLocation} noValidate>
              {modalError && <Notice tone="error" title="Không thể xử lý">{modalError}</Notice>}
              {!canEditShoreLocation && (
                <Notice tone="info" title="Chế độ chỉ xem">
                  Hoạt động này không ở trạng thái Bản nháp nên không thể thay đổi địa điểm bờ.
                </Notice>
              )}
              {!shoreLoaded && !modalError && (
                <Notice tone="info" title="Chưa khai báo địa điểm bờ">
                  Hoạt động này hiện chưa được gắn với cảng và điểm đến bờ nào.
                </Notice>
              )}
              <Field htmlFor="shore-port" label="Cảng dừng *">
                <select
                  id="shore-port"
                  value={shorePortId}
                  onChange={e => {
                    setShorePortId(e.target.value)
                    setShoreDestId('')
                    setDestinations([])
                  }}
                  disabled={mutating || !canEditShoreLocation}
                >
                  <option value="">Chọn cảng dừng</option>
                  {ports.map(p => (
                    <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
                  ))}
                </select>
              </Field>
              <Field htmlFor="shore-dest" label="Điểm đến bờ *" hint="Danh sách điểm đến sẽ tự động lọc theo cảng đã chọn.">
                <select
                  id="shore-dest"
                  value={shoreDestId}
                  onChange={e => setShoreDestId(e.target.value)}
                  disabled={mutating || !canEditShoreLocation || !shorePortId}
                >
                  <option value="">{shorePortId ? 'Chọn điểm đến bờ' : 'Hãy chọn cảng trước'}</option>
                  {destinations.map(d => (
                    <option key={d.id} value={d.id}>{d.name} ({d.code})</option>
                  ))}
                </select>
              </Field>
              <Field htmlFor="shore-cond" label="Điều kiện tổ chức (tùy chọn)">
                <textarea
                  id="shore-cond"
                  rows={3}
                  value={shoreCond}
                  onChange={e => setShoreCond(e.target.value)}
                  disabled={mutating || !canEditShoreLocation}
                />
              </Field>
            </form>
          )}
        </Modal>
      )}

      {/* Offering Modal (04-B — Zero Unsafe Defaults) */}
      {modal === 'offering' && (
        <Modal
          title="Tạo dịch vụ / hoạt động mới"
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-sup-offering-form" tone="primary" autoWidth busy={mutating}>Tạo mới</Button>
            </div>
          }
        >
          <form id="cc-sup-offering-form" className={styles.formStack} onSubmit={handleCreateOffering} noValidate>
            {modalError && <Notice tone="error" title="Không thể tạo">{modalError}</Notice>}
            <div className={styles.formGrid}>
              <Field htmlFor="off-name" label="Tên *"><input id="off-name" type="text" value={offName} onChange={e => setOffName(e.target.value)} disabled={mutating} placeholder="Nhập tên dịch vụ hoặc hoạt động" /></Field>
              <Field htmlFor="off-code" label="Mã *">
                <div className={styles.actionRow}>
                  <input id="off-code" type="text" value={offCode} onChange={e => setOffCode(e.target.value)} disabled={mutating} style={{ flex: 1 }} placeholder="Ví dụ: OFF-SPA01" />
                  <Button type="button" tone="secondary" size="compact" autoWidth disabled={mutating || !offName.trim()} onClick={() => setOffCode(suggestBusinessCode(offName, 'OFF'))}>
                    Gợi ý mã
                  </Button>
                </div>
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="off-kind" label="Phân loại *">
                <select id="off-kind" value={offKind} onChange={e => { const k = e.target.value as OfferingKind; setOffKind(k); if (k === 'SERVICE') setOffLoc('ONBOARD') }} disabled={mutating}>
                  <option value="SERVICE">Dịch vụ</option>
                  <option value="ACTIVITY">Hoạt động</option>
                </select>
              </Field>
              <Field htmlFor="off-loc" label="Địa điểm *">
                <select id="off-loc" value={offLoc} onChange={e => setOffLoc(e.target.value as OfferingLocationType)} disabled={mutating}>
                  <option value="ONBOARD">Trên tàu</option>
                  {offKind === 'ACTIVITY' && <option value="ONSHORE">Trên bờ</option>}
                </select>
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="off-cap" label="Sức chứa (khách)"><input id="off-cap" type="number" min={1} value={offCap} onChange={e => setOffCap(e.target.value)} disabled={mutating} placeholder="Ví dụ: 40" /></Field>
              <Field htmlFor="off-dur" label="Thời lượng (phút)"><input id="off-dur" type="number" min={1} value={offDuration} onChange={e => setOffDuration(e.target.value)} disabled={mutating} placeholder="Ví dụ: 90" /></Field>
            </div>
            <label className={styles.checkCard}>
              <input type="checkbox" checked={offRes} onChange={e => setOffRes(e.target.checked)} disabled={mutating} />
              <span>Yêu cầu đặt chỗ trước</span>
            </label>
          </form>
        </Modal>
      )}

      {modal === 'product' && (
        <Modal
          title="Thêm sản phẩm / món"
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-sup-prod-form" tone="primary" autoWidth busy={mutating}>Lưu</Button>
            </div>
          }
        >
          <form id="cc-sup-prod-form" className={styles.formStack} onSubmit={handleCreateProduct} noValidate>
            {modalError && <Notice tone="error" title="Không thể lưu">{modalError}</Notice>}
            <Field htmlFor="prod-name" label="Tên sản phẩm / món *"><input id="prod-name" type="text" value={prodName} onChange={e => setProdName(e.target.value)} disabled={mutating} placeholder="Nhập tên món hoặc sản phẩm" /></Field>
            <Field htmlFor="prod-code" label="Mã sản phẩm / món *">
              <div className={styles.actionRow}>
                <input id="prod-code" type="text" value={prodCode} onChange={e => setProdCode(e.target.value)} disabled={mutating} style={{ flex: 1 }} placeholder="Ví dụ: PRD-001" />
                <Button type="button" tone="secondary" size="compact" autoWidth disabled={mutating || !prodName.trim()} onClick={() => setProdCode(suggestBusinessCode(prodName, 'PRD'))}>
                  Gợi ý mã
                </Button>
              </div>
            </Field>
            <Field htmlFor="prod-unit" label="Đơn vị tính *" hint="Chọn đơn vị phổ biến hoặc tự nhập (không khai báo giá bán lẻ).">
              <input id="prod-unit" list="cc-prod-unit-suggestions" type="text" value={prodUnit} onChange={e => setProdUnit(e.target.value)} disabled={mutating} placeholder="Ví dụ: Phần, Suất, Ly" />
              <datalist id="cc-prod-unit-suggestions">
                {PRODUCT_UNIT_SUGGESTIONS.map(u => <option key={u} value={u} />)}
              </datalist>
            </Field>
          </form>
        </Modal>
      )}

      {modal === 'menu' && (
        <Modal
          title="Tạo thực đơn"
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-sup-menu-form" tone="primary" autoWidth busy={mutating} disabled={modalCatalogLoading || modalOfferings.length === 0}>Tạo thực đơn</Button>
            </div>
          }
        >
          <form id="cc-sup-menu-form" className={styles.formStack} onSubmit={handleCreateMenu} noValidate>
            {modalError && <Notice tone="error" title="Không thể tạo thực đơn">{modalError}</Notice>}
            {modalCatalogLoading ? (
              <Loading label="Đang tải danh sách dịch vụ…" />
            ) : (
              <Field htmlFor="menu-off" label="Dịch vụ áp dụng *">
                <select id="menu-off" value={menuOffId} onChange={e => setMenuOffId(e.target.value)} disabled={mutating}>
                  <option value="">Chọn dịch vụ áp dụng</option>
                  {modalOfferings.map(o => <option key={o.id} value={o.id}>{o.name} ({o.code})</option>)}
                </select>
              </Field>
            )}
            <Field htmlFor="menu-name" label="Tên thực đơn *"><input id="menu-name" type="text" value={menuName} onChange={e => setMenuName(e.target.value)} disabled={mutating} /></Field>
            <div className={styles.formGrid}>
              <Field htmlFor="menu-from" label="Hiệu lực từ *"><CleanCoreDateInput id="menu-from" value={menuFrom} onChangeIso={setMenuFrom} disabled={mutating} /></Field>
              <Field htmlFor="menu-to" label="Hiệu lực đến *"><CleanCoreDateInput id="menu-to" value={menuTo} onChangeIso={setMenuTo} disabled={mutating} /></Field>
            </div>
          </form>
        </Modal>
      )}

      {/* Structured 2-Pane Menu Items Modal (Batch 4 + R1-02 + R1-03) */}
      {modal === 'menu-items' && editMenuTarget && (() => {
        const activeProducts = modalProducts.filter(p => p.status === 'ACTIVE')
        const productById = new Map(modalProducts.map(p => [p.id, p]))
        const existingByProductId = new Map((canonicalMenuDetail?.items ?? []).map(it => [it.productId, it]))
        const selectedSet = new Set(selectedProductIds)

        const filterKw = menuProductFilter.trim().toLowerCase()
        const filteredCatalogProducts = filterKw
          ? activeProducts.filter(
              p => p.name.toLowerCase().includes(filterKw) || p.code.toLowerCase().includes(filterKw),
            )
          : activeProducts

        const selectedEntries = selectedProductIds.map(pid => {
          const existing = existingByProductId.get(pid)
          const prod = productById.get(pid)
          return {
            productId: pid,
            displayName: existing?.displayName ?? prod?.name ?? 'Món đã chọn',
            portion: existing?.portionDescription ?? prod?.unit ?? null,
            enabled: existing ? existing.enabled : true,
            inactiveCatalog: !prod || prod.status !== 'ACTIVE',
          }
        })

        const clearingAllExisting = Boolean(canonicalMenuDetail && canonicalMenuDetail.items.length > 0 && selectedProductIds.length === 0)
        const canSaveMenu = Boolean(canonicalMenuDetail && !menuDetailLoading && !menuDetailError)

        return (
          <Modal
            title={`Chọn món cho thực đơn: ${editMenuTarget.name}`}
            wide
            onClose={closeModal}
            busy={mutating}
            footer={
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
                <Button type="submit" form="cc-menu-items-form" tone="primary" autoWidth busy={mutating} disabled={!canSaveMenu}>
                  Lưu danh sách món ({selectedProductIds.length})
                </Button>
              </div>
            }
          >
            {menuDetailLoading ? (
              <Loading label="Đang tải chi tiết thực đơn và danh mục sản phẩm…" />
            ) : menuDetailError ? (
              <Notice tone="error" title="Không thể tải chi tiết thực đơn">
                <div>{menuDetailError}</div>
                <div className={styles.inlineActions}>
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void openMenuItemsModal(editMenuTarget)}>
                    Thử lại
                  </Button>
                </div>
              </Notice>
            ) : (
              <form id="cc-menu-items-form" className={styles.formStack} onSubmit={handleSaveMenuItems} noValidate>
                {modalError && <Notice tone="error" title="Không thể lưu">{modalError}</Notice>}
                <p className={styles.metaText}>
                  Đang chọn <strong>{selectedProductIds.length}</strong> món. Tên hiển thị, khẩu phần, thứ tự và trạng thái bật/tắt của các món hiện có sẽ được bảo toàn khi lưu.
                </p>

                <div className={styles.menuMobileTabs} role="tablist" aria-label="Chuyển vùng chọn món">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={menuMobilePane === 'catalog'}
                    className={`${styles.tabButton} ${menuMobilePane === 'catalog' ? styles.tabButtonActive : ''}`.trim()}
                    onClick={() => setMenuMobilePane('catalog')}
                  >
                    Danh mục sản phẩm ({activeProducts.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={menuMobilePane === 'selected'}
                    className={`${styles.tabButton} ${menuMobilePane === 'selected' ? styles.tabButtonActive : ''}`.trim()}
                    onClick={() => setMenuMobilePane('selected')}
                  >
                    Món đã chọn ({selectedProductIds.length})
                  </button>
                </div>

                <div className={styles.menuPickerGrid}>
                  <div className={`${styles.menuPickerPane} ${menuMobilePane !== 'catalog' ? styles.menuPaneHiddenMobile : ''}`.trim()}>
                    <strong className={styles.windowTitle}>Danh mục sản phẩm ({activeProducts.length})</strong>
                    <Field htmlFor="menu-product-filter" label="Tìm sản phẩm đang hoạt động">
                      <input
                        id="menu-product-filter"
                        type="search"
                        placeholder="Nhập tên hoặc mã sản phẩm…"
                        value={menuProductFilter}
                        onChange={e => setMenuProductFilter(e.target.value)}
                        disabled={mutating}
                      />
                    </Field>
                    <div className={styles.menuPickerList}>
                      {filteredCatalogProducts.length === 0 ? (
                        <Empty title="Không tìm thấy sản phẩm phù hợp." />
                      ) : (
                        filteredCatalogProducts.map(p => {
                          const isSelected = selectedSet.has(p.id)
                          return (
                            <div key={p.id} className={styles.menuPickerRow}>
                              <div className={styles.menuPickerRowCopy}>
                                <div className={styles.menuPickerRowTitle}>{p.name}</div>
                                <div className={styles.menuPickerRowMeta}>{p.code} · {formatProductUnitLabelVi(p.unit)}</div>
                              </div>
                              <Button
                                type="button"
                                tone={isSelected ? 'text' : 'secondary'}
                                size="compact"
                                autoWidth
                                disabled={mutating || isSelected}
                                onClick={() => setSelectedProductIds(prev => (prev.includes(p.id) ? prev : [...prev, p.id]))}
                              >
                                {isSelected ? 'Đã chọn' : 'Thêm'}
                              </Button>
                            </div>
                          )
                        })
                      )}
                    </div>
                  </div>

                  <div className={`${styles.menuPickerPane} ${menuMobilePane !== 'selected' ? styles.menuPaneHiddenMobile : ''}`.trim()}>
                    <strong className={styles.windowTitle}>Món đã chọn ({selectedEntries.length})</strong>
                    <div className={styles.menuPickerList}>
                      {selectedEntries.length === 0 ? (
                        <Empty title="Chưa chọn món nào cho thực đơn." />
                      ) : (
                        selectedEntries.map(entry => (
                          <div key={entry.productId} className={styles.menuPickerRow}>
                            <div className={styles.menuPickerRowCopy}>
                              <div className={styles.menuPickerRowTitle}>{entry.displayName}</div>
                              <div className={styles.menuPickerRowMeta}>
                                {entry.portion ?? '—'}
                                {!entry.enabled ? ' · Đang tắt (được bảo toàn)' : ''}
                                {entry.inactiveCatalog ? ' · Không thuộc danh mục đang hoạt động' : ''}
                              </div>
                            </div>
                            <Button
                              type="button"
                              tone="danger"
                              size="compact"
                              autoWidth
                              disabled={mutating}
                              onClick={() => setSelectedProductIds(prev => prev.filter(id => id !== entry.productId))}
                            >
                              Bỏ chọn
                            </Button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                {clearingAllExisting && (
                  <Notice tone="warning" title="Xác nhận xóa toàn bộ món">
                    <p style={{ margin: '0 0 8px' }}>
                      Bạn đang bỏ chọn tất cả {canonicalMenuDetail?.items.length} món hiện có trong thực đơn này.
                    </p>
                    <label className={styles.checkCard}>
                      <input
                        type="checkbox"
                        checked={confirmClearAllItems}
                        onChange={e => setConfirmClearAllItems(e.target.checked)}
                        disabled={mutating}
                      />
                      <span>Tôi xác nhận xóa toàn bộ món khỏi thực đơn này</span>
                    </label>
                  </Notice>
                )}
              </form>
            )}
          </Modal>
        )
      })()}

      {/* Rate Proposal Modal (Batch 3 + F01/F04 Unified Validation) */}
      {modal === 'rate' && selectedContract && (() => {
        const parsedGross = parseExactVnd(rateVnd)
        const commParsed = parseCommissionPercentInput(rateCommPct)
        const breakdown = parsedGross !== null && commParsed.ok ? computeCommissionBreakdownVnd(parsedGross, commParsed.percent) : null
        const outOfContractRange =
          (Boolean(rateFrom) && isStrictLocalDate(rateFrom) && rateFrom < selectedContract.validFrom)
          || (Boolean(rateTo) && isStrictLocalDate(rateTo) && rateTo > selectedContract.validTo)
          || (Boolean(rateFrom) && Boolean(rateTo) && rateFrom > rateTo)
          || (Boolean(rateTo) && isStrictLocalDate(rateTo) && rateTo < vnToday)

        return (
          <Modal
            title={`Đề xuất đơn giá thỏa thuận — ${selectedContract.code}`}
            onClose={closeModal}
            busy={mutating}
            footer={
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
                <Button type="submit" form="cc-sup-rate-form" tone="primary" autoWidth busy={mutating} disabled={modalCatalogLoading || modalOfferings.length === 0}>Gửi đề xuất</Button>
              </div>
            }
          >
            <form id="cc-sup-rate-form" className={styles.formStack} onSubmit={handleProposeRate} noValidate>
              {modalError && <Notice tone="error" title="Không thể gửi đề xuất">{modalError}</Notice>}
              <Notice tone="info" title={`Hiệu lực hợp đồng: ${formatVnDateOnly(selectedContract.validFrom)} → ${formatVnDateOnly(selectedContract.validTo)}`}>
                Đơn giá đề xuất nên nằm trong kỳ hiệu lực hợp đồng. Theo quy tắc thương mại, hoa hồng đã bao gồm trong đơn giá thỏa thuận.
              </Notice>
              {modalCatalogLoading ? (
                <Loading label="Đang tải danh sách dịch vụ…" />
              ) : (
                <Field htmlFor="rate-off" label="Dịch vụ / hoạt động *">
                  <select id="rate-off" value={rateOffId} onChange={e => setRateOffId(e.target.value)} disabled={mutating}>
                    <option value="">Chọn dịch vụ hoặc hoạt động</option>
                    {modalOfferings.map(o => <option key={o.id} value={o.id}>{o.name} ({o.code})</option>)}
                  </select>
                </Field>
              )}
              <div className={styles.formGrid}>
                <Field
                  htmlFor="rate-vnd"
                  label="Đơn giá thỏa thuận (VNĐ) *"
                  hint={parsedGross !== null ? `Hiển thị: ${formatVnd(parsedGross)}` : 'Nhập số nguyên VNĐ không âm.'}
                >
                  <input id="rate-vnd" type="text" value={rateVnd} onChange={e => setRateVnd(e.target.value)} disabled={mutating} placeholder="Ví dụ: 500.000" />
                </Field>
                <Field
                  htmlFor="rate-comm"
                  label="Tỷ lệ hoa hồng (%) *"
                  hint={commParsed.ok ? `Tỷ lệ áp dụng: ${commParsed.percent}% trên đơn giá thỏa thuận.` : 'Nhập từ 0 đến 100 (tối đa 4 chữ số thập phân).'}
                  error={rateCommPct !== '' && !commParsed.ok ? commParsed.message : undefined}
                >
                  <input id="rate-comm" type="text" inputMode="decimal" value={rateCommPct} onChange={e => setRateCommPct(e.target.value)} disabled={mutating} placeholder="Ví dụ: 10" />
                </Field>
              </div>
              {breakdown && (
                <div className={styles.confirmBox}>
                  <div>
                    <span className={styles.confirmLabel}>Đơn giá thỏa thuận</span>
                    <strong>{formatVnd(breakdown.grossPriceVnd)}</strong>
                  </div>
                  <div>
                    <span className={styles.confirmLabel}>Hoa hồng công ty ({rateCommPct}%)</span>
                    <strong>{formatVnd(breakdown.companyCommissionVnd)}</strong>
                  </div>
                  <div>
                    <span className={styles.confirmLabel}>Phải trả nhà cung cấp</span>
                    <strong>{formatVnd(breakdown.supplierPayableVnd)}</strong>
                  </div>
                </div>
              )}
              <div className={styles.formGrid}>
                <Field htmlFor="rate-from" label="Hiệu lực từ *"><CleanCoreDateInput id="rate-from" value={rateFrom} onChangeIso={setRateFrom} disabled={mutating} /></Field>
                <Field htmlFor="rate-to" label="Hiệu lực đến *"><CleanCoreDateInput id="rate-to" value={rateTo} onChangeIso={setRateTo} disabled={mutating} /></Field>
              </div>
              {outOfContractRange && (
                <Notice tone="warning" title="Khoảng hiệu lực vượt ngoài kỳ hợp đồng">
                  Kỳ hiệu lực đơn giá ({formatVnDateOnly(rateFrom)} → {formatVnDateOnly(rateTo)}) cần nằm trong khoảng hợp đồng ({formatVnDateOnly(selectedContract.validFrom)} → {formatVnDateOnly(selectedContract.validTo)}).
                </Notice>
              )}
            </form>
          </Modal>
        )
      })()}

      {/* Propose Team Modal (Batch 5 — Zero Unsafe Defaults) */}
      {modal === 'team' && (
        <Modal
          title="Đề xuất đội nhân sự"
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-sup-team-form" tone="primary" autoWidth busy={mutating} disabled={modalCatalogLoading || modalContracts.length === 0}>Gửi đề xuất</Button>
            </div>
          }
        >
          <form id="cc-sup-team-form" className={styles.formStack} onSubmit={handleProposeTeam} noValidate>
            {modalError && <Notice tone="error" title="Không thể gửi đề xuất">{modalError}</Notice>}
            {modalCatalogLoading ? (
              <Loading label="Đang tải danh sách hợp đồng…" />
            ) : (
              <Field htmlFor="s-team-contract" label="Hợp đồng áp dụng *">
                <select id="s-team-contract" value={teamContractId} onChange={e => setTeamContractId(e.target.value)} disabled={mutating}>
                  <option value="">Chọn hợp đồng áp dụng</option>
                  {modalContracts.map(c => <option key={c.id} value={c.id}>{c.code} ({formatVnDateOnly(c.validFrom)} → {formatVnDateOnly(c.validTo)})</option>)}
                </select>
              </Field>
            )}
            <div className={styles.formGrid}>
              <Field htmlFor="s-team-code" label="Mã gói đội *"><input id="s-team-code" type="text" value={teamCode} onChange={e => setTeamCode(e.target.value)} disabled={mutating} placeholder="Ví dụ: TEAM-01" /></Field>
              <Field htmlFor="s-team-type" label="Loại đội *">
                <select id="s-team-type" value={teamType} onChange={e => setTeamType(e.target.value as CrewTeamType)} disabled={mutating}>
                  <option value="SHIP_CREW">{TEAM_TYPE_LABELS.SHIP_CREW}</option>
                  <option value="HOUSEKEEPING_CREW">{TEAM_TYPE_LABELS.HOUSEKEEPING_CREW}</option>
                </select>
              </Field>
            </div>
            <Field htmlFor="s-team-name" label="Tên gói đội *"><input id="s-team-name" type="text" value={teamName} onChange={e => setTeamName(e.target.value)} disabled={mutating} placeholder="Nhập tên gói đội thuê ngoài" /></Field>
            <div className={styles.formGrid}>
              <Field htmlFor="s-team-hc" label="Số người tham chiếu *"><input id="s-team-hc" type="number" min={1} value={teamHeadcount} onChange={e => setTeamHeadcount(e.target.value)} disabled={mutating} placeholder="Ví dụ: 8" /></Field>
              <Field
                htmlFor="s-team-vnd"
                label="Đơn giá / ngày (VNĐ) *"
                hint={parseExactVnd(teamRateVnd) !== null ? `Hiển thị: ${formatVnd(parseExactVnd(teamRateVnd)!)}` : 'Nhập số nguyên VNĐ không âm.'}
              >
                <input id="s-team-vnd" type="text" value={teamRateVnd} onChange={e => setTeamRateVnd(e.target.value)} disabled={mutating} placeholder="Ví dụ: 12.000.000" />
              </Field>
            </div>
          </form>
        </Modal>
      )}

      {modal === 'shore-terms' && shoreOffTarget && (
        <Modal
          title={`Điều kiện hoạt động bờ — ${shoreOffTarget.name}`}
          onClose={closeModal}
          busy={mutating}
          protectChanges={canEditShoreTerms}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>
                {canEditShoreTerms ? 'Hủy' : 'Đóng'}
              </Button>
              {canEditShoreTerms && (
                <Button type="submit" form="cc-shore-terms-form" tone="primary" autoWidth busy={mutating} disabled={shoreLoading || shoreLoadFailed}>
                  Lưu điều kiện
                </Button>
              )}
            </div>
          }
        >
          <form id="cc-shore-terms-form" className={styles.formStack} onSubmit={handleSaveShoreTerms} noValidate>
            {modalError && <Notice tone="error" title="Không thể lưu điều kiện">{modalError}</Notice>}
            {!canEditShoreTerms ? (
              <Notice tone="info" title="Chế độ chỉ xem">
                Hoạt động này đã ngừng áp dụng nên không thể chỉnh sửa điều kiện hoạt động bờ.
              </Notice>
            ) : (
              <Notice tone="info" title="Cấu hình điều kiện tổ chức hoạt động bờ">
                Bạn có thể cập nhật đầy đủ thời lượng, sức chứa xác nhận, kỳ hiệu lực, khung giờ sẵn sàng và người xác nhận bên ngoài cho hoạt động bờ này.
              </Notice>
            )}
            {existingShoreTerms?.confirmedAt && (
              <p className={styles.metaText} style={{ margin: 0 }}>
                Xác nhận gần nhất lúc: <strong>{formatVnDateTime24(existingShoreTerms.confirmedAt)}</strong>
              </p>
            )}
            <Field htmlFor="shore-basis" label="Cách tính thời lượng *">
              <select id="shore-basis" value={durationBasis} onChange={e => setDurationBasis(e.target.value as 'TOTAL_INCLUSIVE' | 'COMPONENT_BASED')} disabled={mutating || !canEditShoreTerms}>
                <option value="TOTAL_INCLUSIVE">Tổng thời lượng trọn gói</option>
                <option value="COMPONENT_BASED">Tách thành phần (di chuyển đi + hoạt động + về + dự phòng)</option>
              </select>
            </Field>
            {durationBasis === 'TOTAL_INCLUSIVE' ? (
              <DurationInput
                label="Tổng thời lượng trọn gói *"
                valueMinutes={Number(totalDur) || 0}
                onChangeMinutes={mins => setTotalDur(String(mins))}
                disabled={mutating || !canEditShoreTerms}
                hint="Nhập theo giờ và phút (hệ thống tự quy đổi sang phút tiêu chuẩn)."
              />
            ) : (
              <>
                <div className={styles.formGrid}>
                  <Field htmlFor="shore-out" label="Di chuyển đi (phút)"><input id="shore-out" type="number" min={0} value={outMin} onChange={e => setOutMin(e.target.value)} disabled={mutating || !canEditShoreTerms} placeholder="Ví dụ: 20" /></Field>
                  <Field htmlFor="shore-act" label="Hoạt động chính (phút) *"><input id="shore-act" type="number" min={1} value={actMin} onChange={e => setActMin(e.target.value)} disabled={mutating || !canEditShoreTerms} placeholder="Ví dụ: 90" /></Field>
                  <Field htmlFor="shore-ret" label="Di chuyển về (phút)"><input id="shore-ret" type="number" min={0} value={retMin} onChange={e => setRetMin(e.target.value)} disabled={mutating || !canEditShoreTerms} placeholder="Ví dụ: 20" /></Field>
                  <Field htmlFor="shore-buf" label="Dự phòng (phút)"><input id="shore-buf" type="number" min={0} value={bufMin} onChange={e => setBufMin(e.target.value)} disabled={mutating || !canEditShoreTerms} placeholder="Ví dụ: 15" /></Field>
                </div>
                <p className={styles.metaText}>
                  Tổng thời lượng tham chiếu:{' '}
                  <strong>
                    {formatDurationHmVi(
                      (Number(outMin) || 0) + (Number(actMin) || 0) + (Number(retMin) || 0) + (Number(bufMin) || 0),
                    )}
                  </strong>
                  {' '}({(Number(outMin) || 0) + (Number(actMin) || 0) + (Number(retMin) || 0) + (Number(bufMin) || 0)} phút).
                </p>
              </>
            )}
            <div className={styles.formGrid}>
              <Field htmlFor="shore-conf-cap" label="Sức chứa xác nhận (khách)">
                <input id="shore-conf-cap" type="number" min={1} max={10000} value={shoreConfirmedCap} onChange={e => setShoreConfirmedCap(e.target.value)} disabled={mutating || !canEditShoreTerms} placeholder="VD: 40" />
              </Field>
              <Field htmlFor="shore-conf-ext" label="Người xác nhận (đối tác)">
                <input id="shore-conf-ext" type="text" maxLength={200} value={shoreConfirmedByExt} onChange={e => setShoreConfirmedByExt(e.target.value)} disabled={mutating || !canEditShoreTerms} placeholder="VD: Nguyễn Văn A - Điều hành tour" />
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="shore-eff-from" label="Hiệu lực từ">
                <CleanCoreDateInput id="shore-eff-from" value={shoreEffFrom} onChangeIso={setShoreEffFrom} disabled={mutating || !canEditShoreTerms} />
              </Field>
              <Field htmlFor="shore-eff-to" label="Hiệu lực đến">
                <CleanCoreDateInput id="shore-eff-to" value={shoreEffTo} onChangeIso={setShoreEffTo} disabled={mutating || !canEditShoreTerms} />
              </Field>
            </div>
            <div className={styles.stack} style={{ gap: 8 }}>
              <div className={styles.actionRow} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Khung giờ sẵn sàng theo ngày (Giờ VN 24h)</strong>
                {canEditShoreTerms && (
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={mutating}
                    onClick={() => setShoreWindows(prev => [...prev, { start: '08:00', end: '17:00' }])}
                  >
                    Thêm khung giờ
                  </Button>
                )}
              </div>
              {shoreWindows.length === 0 ? (
                <p className={styles.subtleText} style={{ margin: 0 }}>Chưa khai báo khung giờ cố định.</p>
              ) : (
                shoreWindows.map((win, idx) => (
                  <div key={idx} className={styles.actionRow} style={{ alignItems: 'flex-end' }}>
                    <Field htmlFor={`shore-win-start-${idx}`} label="Từ (HH:mm)">
                      <input
                        id={`shore-win-start-${idx}`}
                        type="text"
                        placeholder="08:00"
                        value={win.start}
                        disabled={mutating || !canEditShoreTerms}
                        onChange={e => setShoreWindows(prev => prev.map((w, i) => (i === idx ? { ...w, start: e.target.value } : w)))}
                      />
                    </Field>
                    <Field htmlFor={`shore-win-end-${idx}`} label="Đến (HH:mm)">
                      <input
                        id={`shore-win-end-${idx}`}
                        type="text"
                        placeholder="17:00"
                        value={win.end}
                        disabled={mutating || !canEditShoreTerms}
                        onChange={e => setShoreWindows(prev => prev.map((w, i) => (i === idx ? { ...w, end: e.target.value } : w)))}
                      />
                    </Field>
                    {canEditShoreTerms && (
                      <Button
                        type="button"
                        tone="danger"
                        size="compact"
                        autoWidth
                        disabled={mutating}
                        onClick={() => setShoreWindows(prev => prev.filter((_, i) => i !== idx))}
                      >
                        Xóa
                      </Button>
                    )}
                  </div>
                ))
              )}
            </div>
            <label className={styles.checkCard}>
              <input type="checkbox" checked={shoreTripSpecific} onChange={e => setShoreTripSpecific(e.target.checked)} disabled={mutating || !canEditShoreTerms} />
              <span>Yêu cầu xác nhận riêng theo từng chuyến du thuyền</span>
            </label>
            <Field htmlFor="shore-ref" label="Nguồn xác nhận tham chiếu"><input id="shore-ref" type="text" maxLength={500} value={shoreSourceRef} onChange={e => setShoreSourceRef(e.target.value)} disabled={mutating || !canEditShoreTerms} /></Field>
          </form>
        </Modal>
      )}

      {/* Edit Offering Modal (S2-11) */}
      {modal === 'edit-offering' && editOfferingTarget && (
        <Modal
          title={`Chỉnh sửa dịch vụ / hoạt động — ${editOfferingTarget.code}`}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-sup-edit-offering-form" tone="primary" autoWidth busy={mutating}>Lưu thay đổi</Button>
            </div>
          }
        >
          <form id="cc-sup-edit-offering-form" className={styles.formStack} onSubmit={handleEditOffering} noValidate>
            {modalError && <Notice tone="error" title="Không thể cập nhật">{modalError}</Notice>}
            <Field htmlFor="edit-off-name" label="Tên *">
              <input id="edit-off-name" type="text" value={offName} onChange={e => setOffName(e.target.value)} disabled={mutating} />
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="edit-off-kind" label="Phân loại *">
                <select id="edit-off-kind" value={offKind} onChange={e => { const k = e.target.value as OfferingKind; setOffKind(k); if (k === 'SERVICE') setOffLoc('ONBOARD') }} disabled={mutating}>
                  <option value="SERVICE">Dịch vụ</option>
                  <option value="ACTIVITY">Hoạt động</option>
                </select>
              </Field>
              <Field htmlFor="edit-off-loc" label="Địa điểm *">
                <select id="edit-off-loc" value={offLoc} onChange={e => setOffLoc(e.target.value as OfferingLocationType)} disabled={mutating}>
                  <option value="ONBOARD">Trên tàu</option>
                  {offKind === 'ACTIVITY' && <option value="ONSHORE">Trên bờ</option>}
                </select>
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="edit-off-cap" label="Sức chứa (khách)"><input id="edit-off-cap" type="number" min={1} value={offCap} onChange={e => setOffCap(e.target.value)} disabled={mutating} /></Field>
              <Field htmlFor="edit-off-dur" label="Thời lượng (phút)"><input id="edit-off-dur" type="number" min={1} value={offDuration} onChange={e => setOffDuration(e.target.value)} disabled={mutating} /></Field>
            </div>
            <label className={styles.checkCard}>
              <input type="checkbox" checked={offRes} onChange={e => setOffRes(e.target.checked)} disabled={mutating} />
              <span>Yêu cầu đặt chỗ trước</span>
            </label>
          </form>
        </Modal>
      )}

      {/* Confirm Offering Activate / Retire Modal (S2-12) */}
      {modal === 'confirm-offering-transition' && offeringTransitionTarget && (
        <Modal
          title={offeringTransitionTarget.action === 'activate' ? 'Xác nhận kích hoạt dịch vụ / hoạt động' : 'Xác nhận ngừng áp dụng dịch vụ / hoạt động'}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button
                type="button"
                tone={offeringTransitionTarget.action === 'retire' ? 'danger' : 'primary'}
                autoWidth
                busy={mutating}
                onClick={() => void handleConfirmOfferingTransition()}
              >
                {offeringTransitionTarget.action === 'activate' ? 'Xác nhận kích hoạt' : 'Xác nhận ngừng áp dụng'}
              </Button>
            </div>
          }
        >
          <div className={styles.stack}>
            {modalError && <Notice tone="error" title="Không thể cập nhật trạng thái">{modalError}</Notice>}
            <p style={{ margin: 0 }}>
              {offeringTransitionTarget.action === 'activate'
                ? <>Sau khi kích hoạt <strong>{offeringTransitionTarget.offering.name}</strong> ({offeringTransitionTarget.offering.code}), bạn sẽ không thể chỉnh sửa cấu trúc gốc hoặc địa điểm bờ của mục này.</>
                : <>Ngừng áp dụng <strong>{offeringTransitionTarget.offering.name}</strong> ({offeringTransitionTarget.offering.code}) sẽ khóa không cho gán vào các chuyến mới và không thể khôi phục lại.</>}
            </p>
          </div>
        </Modal>
      )}

      {/* Edit Product Modal (S2-11) */}
      {modal === 'edit-product' && editProductTarget && (
        <Modal
          title={`Chỉnh sửa sản phẩm / món — ${editProductTarget.code}`}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-sup-edit-prod-form" tone="primary" autoWidth busy={mutating}>Lưu thay đổi</Button>
            </div>
          }
        >
          <form id="cc-sup-edit-prod-form" className={styles.formStack} onSubmit={handleEditProduct} noValidate>
            {modalError && <Notice tone="error" title="Không thể cập nhật">{modalError}</Notice>}
            <Field htmlFor="edit-prod-name" label="Tên sản phẩm / món *">
              <input id="edit-prod-name" type="text" value={prodName} onChange={e => setProdName(e.target.value)} disabled={mutating} />
            </Field>
            <Field htmlFor="edit-prod-unit" label="Đơn vị tính *">
              <input id="edit-prod-unit" list="cc-prod-unit-suggestions" type="text" value={prodUnit} onChange={e => setProdUnit(e.target.value)} disabled={mutating} />
            </Field>
            <Field htmlFor="edit-prod-status" label="Trạng thái">
              <select id="edit-prod-status" value={prodStatus} onChange={e => setProdStatus(e.target.value as ProductStatus)} disabled={mutating}>
                <option value="ACTIVE">Đang hoạt động</option>
                <option value="INACTIVE">Tạm ngưng</option>
              </select>
            </Field>
          </form>
        </Modal>
      )}

      {/* Edit Menu Modal (S2-11) */}
      {modal === 'edit-menu' && editMenuTarget && (
        <Modal
          title={`Chỉnh sửa thực đơn — ${editMenuTarget.name}`}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-sup-edit-menu-form" tone="primary" autoWidth busy={mutating}>Lưu thay đổi</Button>
            </div>
          }
        >
          <form id="cc-sup-edit-menu-form" className={styles.formStack} onSubmit={handleEditMenu} noValidate>
            {modalError && <Notice tone="error" title="Không thể cập nhật thực đơn">{modalError}</Notice>}
            <Field htmlFor="edit-menu-name" label="Tên thực đơn *">
              <input id="edit-menu-name" type="text" value={menuName} onChange={e => setMenuName(e.target.value)} disabled={mutating} />
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="edit-menu-from" label="Hiệu lực từ *"><CleanCoreDateInput id="edit-menu-from" value={menuFrom} onChangeIso={setMenuFrom} disabled={mutating} /></Field>
              <Field htmlFor="edit-menu-to" label="Hiệu lực đến *"><CleanCoreDateInput id="edit-menu-to" value={menuTo} onChangeIso={setMenuTo} disabled={mutating} /></Field>
            </div>
          </form>
        </Modal>
      )}

      {/* Confirm Menu Publish / Retire Modal (S2-12) */}
      {modal === 'confirm-menu-transition' && menuTransitionTarget && (
        <Modal
          title={menuTransitionTarget.action === 'publish' ? 'Xác nhận áp dụng thực đơn' : 'Xác nhận ngừng áp dụng thực đơn'}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button
                type="button"
                tone={menuTransitionTarget.action === 'retire' ? 'danger' : 'primary'}
                autoWidth
                busy={mutating}
                onClick={() => void handleConfirmMenuTransition()}
              >
                {menuTransitionTarget.action === 'publish' ? 'Xác nhận áp dụng' : 'Xác nhận ngừng áp dụng'}
              </Button>
            </div>
          }
        >
          <div className={styles.stack}>
            {modalError && <Notice tone="error" title="Không thể thực hiện">{modalError}</Notice>}
            <p style={{ margin: 0 }}>
              {menuTransitionTarget.action === 'publish'
                ? <>Áp dụng thực đơn <strong>{menuTransitionTarget.menu.name}</strong> ({formatVnDateOnly(menuTransitionTarget.menu.effectiveFrom)} → {formatVnDateOnly(menuTransitionTarget.menu.effectiveTo)}) sẽ khóa danh sách món của phiên bản này.</>
                : <>Ngừng áp dụng thực đơn <strong>{menuTransitionTarget.menu.name}</strong>? Thao tác này không thể hoàn tác.</>}
            </p>
          </div>
        </Modal>
      )}

      {/* Create Shore Confirmation Modal (S3-07) */}
      {modal === 'shore-confirm-create' && shoreConfirmCruise && (
        <Modal
          title={`Xác nhận lịch hoạt động bờ — ${shoreConfirmCruise.cruiseCode}`}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-sup-shore-confirm-form" tone="primary" autoWidth busy={mutating}>Xác nhận lịch bờ</Button>
            </div>
          }
        >
          <form id="cc-sup-shore-confirm-form" className={styles.formStack} onSubmit={handleCreateShoreConfirmation} noValidate>
            {modalError && <Notice tone="error" title="Không thể xác nhận lịch bờ">{modalError}</Notice>}
            <Field htmlFor="sc-stop" label="Điểm dừng trên hải trình *">
              <select id="sc-stop" value={shoreConfirmStopId} onChange={e => setShoreConfirmStopId(e.target.value)} disabled={mutating}>
                <option value="">Chọn điểm dừng</option>
                {shoreConfirmCruise.stops.map(st => (
                  <option key={st.cruisePortId} value={st.cruisePortId}>
                    Chặng #{st.seq}: {st.portName} ({st.portCode}) · {formatVnDateTime24(st.arrivalAt)} → {formatVnDateTime24(st.departureAt)}
                  </option>
                ))}
              </select>
            </Field>
            <Field htmlFor="sc-offering" label="Hoạt động bờ của đơn vị *">
              <select id="sc-offering" value={shoreConfirmOfferingId} onChange={e => setShoreConfirmOfferingId(e.target.value)} disabled={mutating}>
                <option value="">Chọn hoạt động bờ</option>
                {shoreConfirmCruise.ownOfferings.map(o => (
                  <option key={o.offeringId} value={o.offeringId}>{o.offeringName} ({o.offeringCode})</option>
                ))}
              </select>
            </Field>
            <DateTime24Field id="sc-start" label="Bắt đầu xác nhận (Giờ VN) *" value={shoreConfirmStartsAt} onChange={setShoreConfirmStartsAt} disabled={mutating} required />
            <DateTime24Field id="sc-end" label="Kết thúc xác nhận (Giờ VN) *" value={shoreConfirmEndsAt} onChange={setShoreConfirmEndsAt} disabled={mutating} required />
            <div className={styles.formGrid}>
              <Field htmlFor="sc-cap" label="Sức chứa xác nhận (khách) *">
                <input id="sc-cap" type="number" min={1} value={shoreConfirmCap} onChange={e => setShoreConfirmCap(e.target.value)} disabled={mutating} />
              </Field>
              <Field htmlFor="sc-ref" label="Mã / biên bản tham chiếu">
                <input id="sc-ref" type="text" maxLength={500} value={shoreConfirmRef} onChange={e => setShoreConfirmRef(e.target.value)} disabled={mutating} />
              </Field>
            </div>
          </form>
        </Modal>
      )}

      {/* Revoke Shore Confirmation Modal (S3-07) */}
      {modal === 'shore-confirm-revoke' && revokeConfirmTarget && (
        <Modal
          title={`Thu hồi xác nhận hoạt động bờ — ${revokeConfirmTarget.cruiseCode}`}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Giữ lại</Button>
              <Button type="button" tone="danger" autoWidth busy={mutating} onClick={() => void handleRevokeShoreConfirmation()}>Xác nhận thu hồi</Button>
            </div>
          }
        >
          <div className={styles.stack}>
            {modalError && <Notice tone="error" title="Không thể thu hồi xác nhận">{modalError}</Notice>}
            <p style={{ margin: 0 }}>
              Thu hồi xác nhận khung giờ <strong>{formatVnDateTime24(revokeConfirmTarget.confirmation.confirmedStartsAt)} → {formatVnDateTime24(revokeConfirmTarget.confirmation.confirmedEndsAt)}</strong> ({revokeConfirmTarget.confirmation.confirmedCapacity} khách)?
            </p>
          </div>
        </Modal>
      )}
    </div>
  )
}
