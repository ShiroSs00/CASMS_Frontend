import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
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
  Tabs,
} from '@/shared/ui'
import { CleanCoreApiError, type CleanCoreOperationalBlocker } from '@/shared/api/clean-core-errors'
import { isIncompleteOrInvalidDateSentinel } from '@/shared/lib/clean-core-date-input'
import {
  computeCommissionBreakdownVnd,
  formatDurationHmVi,
  formatVnDateOnly,
  PRODUCT_UNIT_SUGGESTIONS,
  todayVnLocalDate,
} from '@/shared/lib/smart-data-entry'
import { DateTime24Field } from '@/shared/components/DateTime24Field'
import { SHIP_TIME_ZONE, wallTimeToInstant } from '@/shared/lib/journey-time'
import {
  buildPreservedShoreTermsUpsert,
  CAPABILITY_LABELS,
  createMenu,
  createOffering,
  createProduct,
  createSupplierShoreConfirmation,
  editContractRate,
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
  getSupplier,
  isStrictLocalDate,
  listAllCatalogPages,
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
  SUPPLIER_KIND_LABELS,
  TEAM_TYPE_LABELS,
  transitionMenu,
  transitionOffering,
  type CatalogMenu,
  type CatalogMenuItem,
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
  type SupplierProfile,
  type SupplierScopedCruiseDiscoveryItem,
  type SupplierShoreConfirmationView,
} from './catalog-api'
import {
  addDaysLocalDate,
  canRateBeEditedBySupplier,
  canRevokeShoreConfirmationRow,
  canSupplierCreateCrewTeam,
  computeMaxVersionByKey,
  filterActiveOfferingsForDirectRate,
  filterProposableOfferings,
  findInactiveSelectedMenuProducts,
  formatCatalogBlockerStatusVi,
  formatRateActivationModeVi,
  formatShoreActionBlockerVi,
  getAllowedCrewTeamTypes,
  hasMatchingShoreStopAndOffering,
  hydrateShoreAvailabilityDrafts,
  isContractEligibleForDirectRate,
  isContractProposable,
  isOfferingAllowedByCapabilities,
  isTeamTypeAllowedByCapabilities,
  isValidCatalogCode,
  MAX_MENU_ITEMS,
  pickDefaultOfferingComboForCapabilities,
  requiredOfferingCapability,
  resolveRateEditModeKind,
  serializeShoreAvailabilityDrafts,
  validateShoreConfirmationInput,
  type ShoreAvailabilityDraft,
} from './catalog-stage3-helpers'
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
    description: 'Theo dõi hợp đồng của đơn vị và tạo mới hoặc chỉnh sửa đơn giá thỏa thuận áp dụng trực tiếp trên hợp đồng đang hiệu lực.',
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

function isoToVnWallDateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const dt = new Date(iso)
  if (!Number.isFinite(dt.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(dt)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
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
    case 'IN_PROGRESS': return 'Đang vận hành'
    case 'COMPLETED': return 'Đã hoàn thành'
    case 'CANCELLED': return 'Đã hủy'
    default: return 'Đang xử lý'
  }
}

export function SupplierPortalPage({
  section,
  ownSupplierId = null,
  loadPorts,
  loadPortDestinations,
}: {
  section: SupplierSection
  ownSupplierId?: string | null
  loadPorts?: (signal: AbortSignal) => Promise<readonly SupplierPortOption[]>
  loadPortDestinations?: (portId: string, signal: AbortSignal) => Promise<readonly SupplierDestinationOption[]>
}) {
  const navigate = useNavigate()
  const [ownProfile, setOwnProfile] = useState<SupplierProfile | null>(null)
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
  const [shoreFilter, setShoreFilter] = useState<'ALL' | 'ACTIONABLE' | 'CONFIRMED' | 'HISTORY'>('ALL')
  const [expandedShoreCruiseIds, setExpandedShoreCruiseIds] = useState<ReadonlySet<string>>(() => new Set())
  const [reloadTick, setReloadTick] = useState(0)
  const requestKey = `${section}|${appliedQuery}|${page}|${pageSize}|${section === 'shore-confirmations' ? includePortMatchedDrafts : ''}|${reloadTick}`
  const [settledKey, setSettledKey] = useState('')
  const listSeqRef = useRef(0)

  const [offeringsPage, setOfferingsPage] = useState<CatalogPage<CatalogOffering> | null>(null)
  const [productsPage, setProductsPage] = useState<CatalogPage<CatalogProduct> | null>(null)
  const [menusPage, setMenusPage] = useState<CatalogPage<CatalogMenu> | null>(null)
  const [menuMaxVersionByOffering, setMenuMaxVersionByOffering] = useState<ReadonlyMap<string, number>>(() => new Map())
  const [contractsPage, setContractsPage] = useState<CatalogPage<SupplierContract> | null>(null)
  const [teamsPage, setTeamsPage] = useState<CatalogPage<CrewTeamPackage> | null>(null)
  const [teamMaxVersionByCode, setTeamMaxVersionByCode] = useState<ReadonlyMap<string, number>>(() => new Map())
  const [shoreCruisesPage, setShoreCruisesPage] = useState<CatalogPage<SupplierScopedCruiseDiscoveryItem> | null>(null)
  const ratesPanelRef = useRef<HTMLDivElement | null>(null)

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

  // R1-03 + GĐ3-R2-P0-03: Mutation succeeded, GET readback failed -> GET-only sync recovery banner with error detail
  const [readbackPending, setReadbackPending] = useState<{ menuId: string; menuName: string; message?: string } | null>(null)
  const [readbackRetrying, setReadbackRetrying] = useState(false)

  const [modal, setModal] = useState<
    | 'offering'
    | 'edit-offering'
    | 'offering-detail'
    | 'confirm-offering-transition'
    | 'product'
    | 'edit-product'
    | 'menu'
    | 'edit-menu'
    | 'confirm-menu-transition'
    | 'menu-items'
    | 'rate'
    | 'edit-rate'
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
  const modalLoadAbortRef = useRef<AbortController | null>(null)
  const modalLoadSeqRef = useRef(0)

  // Edit / lifecycle / detail targets (S2-11, S2-12, GĐ3-R2, BE-02 V50)
  const [editOfferingTarget, setEditOfferingTarget] = useState<CatalogOffering | null>(null)
  const [detailOfferingTarget, setDetailOfferingTarget] = useState<CatalogOffering | null>(null)
  const [offeringTransitionTarget, setOfferingTransitionTarget] = useState<{ offering: CatalogOffering; action: 'activate' | 'retire' } | null>(null)
  const [offeringTransitionBlockers, setOfferingTransitionBlockers] = useState<readonly CleanCoreOperationalBlocker[]>([])
  const [editRateTarget, setEditRateTarget] = useState<CommercialRate | null>(null)
  const [rateEditBlockers, setRateEditBlockers] = useState<readonly CleanCoreOperationalBlocker[]>([])
  const [editProductTarget, setEditProductTarget] = useState<CatalogProduct | null>(null)
  const [prodStatus, setProdStatus] = useState<ProductStatus>('ACTIVE')
  const [menuTransitionTarget, setMenuTransitionTarget] = useState<{ menu: CatalogMenu; action: 'publish' | 'retire' } | null>(null)
  const [menuVersionBusyId, setMenuVersionBusyId] = useState<string | null>(null)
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
  const [offDescription, setOffDescription] = useState('')
  const [offKind, setOffKind] = useState<OfferingKind>('SERVICE')
  const [offLoc, setOffLoc] = useState<OfferingLocationType>('ONBOARD')
  const [offCap, setOffCap] = useState('')
  const [offDuration, setOffDuration] = useState('')
  const [offRes, setOffRes] = useState(false)

  // Product form
  const [prodCode, setProdCode] = useState('')
  const [prodName, setProdName] = useState('')
  const [prodDescription, setProdDescription] = useState('')
  const [prodUnit, setProdUnit] = useState('')

  // Menu form & canonical 2-pane menu items state (R1-02 + 04-F + GĐ3 item editing)
  const [menuOffId, setMenuOffId] = useState('')
  const [menuName, setMenuName] = useState('')
  const [menuFrom, setMenuFrom] = useState('')
  const [menuTo, setMenuTo] = useState('')
  const [editMenuTarget, setEditMenuTarget] = useState<CatalogMenu | null>(null)
  const [canonicalMenuDetail, setCanonicalMenuDetail] = useState<CatalogMenu | null>(null)
  const [menuDetailLoading, setMenuDetailLoading] = useState(false)
  const [menuDetailError, setMenuDetailError] = useState<string | null>(null)
  const [menuItemDrafts, setMenuItemDrafts] = useState<readonly CatalogMenuItem[]>([])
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
  const [teamContact, setTeamContact] = useState('')

  // Shore location state
  const [shoreOffTarget, setShoreOffTarget] = useState<CatalogOffering | null>(null)
  const [ports, setPorts] = useState<readonly SupplierPortOption[]>([])
  const [destinationsState, setDestinationsState] = useState<{ portId: string; items: readonly SupplierDestinationOption[] }>({
    portId: '',
    items: [],
  })
  const [shorePortId, setShorePortId] = useState('')
  const [shoreDestId, setShoreDestId] = useState('')
  const [shoreCond, setShoreCond] = useState('')
  const [shoreLoaded, setShoreLoaded] = useState<ShoreLocationView | null>(null)
  const [shoreLocationLoadFailed, setShoreLocationLoadFailed] = useState(false)
  const [shoreLoading, setShoreLoading] = useState(false)
  const destinations = destinationsState.portId === shorePortId ? destinationsState.items : []
  const destinationsLoading = Boolean(
    modal === 'shore-location' && shorePortId && loadPortDestinations && destinationsState.portId !== shorePortId,
  )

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
  const [shoreWindows, setShoreWindows] = useState<readonly ShoreAvailabilityDraft[]>([])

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
      modalLoadAbortRef.current?.abort()
    }
  }, [])

  // GĐ3-P0-10: Load own supplier profile (kind & capabilities) via authorized GET /suppliers/{supplierId}
  useEffect(() => {
    if (!ownSupplierId) return
    const controller = new AbortController()
    getSupplier({ supplierId: ownSupplierId, signal: controller.signal })
      .then(profile => {
        if (!controller.signal.aborted) setOwnProfile(profile)
      })
      .catch(() => {
        // Graceful degradation: server remains enforcement boundary
      })
    return () => controller.abort()
  }, [ownSupplierId])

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
          if (!controller.signal.aborted && seq === listSeqRef.current) {
            setMenusPage(res)
            if (res.total <= res.items.length) {
              setMenuMaxVersionByOffering(computeMaxVersionByKey(res.items, m => m.offeringId, m => m.version))
            }
          }
        } else if (section === 'contracts') {
          const res = await listSupplierContracts({ supplierId: 'me', q: appliedQuery, page, size: pageSize, signal: controller.signal })
          if (!controller.signal.aborted && seq === listSeqRef.current) {
            setContractsPage(res)
            setSelectedContract(prev => {
              if (res.items.length === 0) return null
              if (prev) {
                const matched = res.items.find(x => x.id === prev.id)
                if (matched) return matched
              }
              return res.items[0] ?? null
            })
          }
        } else if (section === 'teams') {
          const res = await listCrewTeams({ supplierId: 'me', q: appliedQuery, page, size: pageSize, signal: controller.signal })
          if (!controller.signal.aborted && seq === listSeqRef.current) {
            setTeamsPage(res)
            if (res.total <= res.items.length) {
              setTeamMaxVersionByCode(computeMaxVersionByKey(res.items, t => t.code.toUpperCase(), t => t.version))
            }
          }
        } else if (section === 'shore-confirmations') {
          if (ownProfile && !ownProfile.capabilities.includes('SHORE_ACTIVITY')) {
            if (!controller.signal.aborted && seq === listSeqRef.current) {
              setShoreCruisesPage({ items: [], page: 0, size: pageSize, total: 0 })
            }
          } else {
            const res = await listSupplierShoreConfirmationCruises({
              q: appliedQuery,
              includePortMatchedDrafts,
              page,
              size: pageSize,
              signal: controller.signal,
            })
            if (!controller.signal.aborted && seq === listSeqRef.current) setShoreCruisesPage(res)
          }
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
  }, [section, appliedQuery, page, pageSize, includePortMatchedDrafts, requestKey, ownProfile])

  const ratesReqKey = section === 'contracts' && selectedContract
    ? `${selectedContract.id}|${ratesPageIdx}|${ratesTick}|${reloadTick}`
    : ''
  const ratesLoading = Boolean(ratesReqKey && ratesState.key !== ratesReqKey)
  const ratesPage = ratesState.key === ratesReqKey ? ratesState.page : null
  const ratesError = ratesState.key === ratesReqKey ? ratesState.error : null

  useEffect(() => {
    if (section !== 'contracts' && section !== 'menus') return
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

  // GĐ3-R2-P1-02: Cross-page max version resolution when menus or crew teams exceed a single page
  useEffect(() => {
    if (section !== 'menus' || !menusPage || menusPage.total <= menusPage.items.length || menusPage.total > 500) return
    const controller = new AbortController()
    listAllCatalogPages(
      (p, s, sig) => listMenus({ scope: 'me', page: p, size: s, signal: sig }),
      { pageSize: 100, maxPages: 6, signal: controller.signal, codePrefix: 'SUP_MENUS_MAXVER', entityLabel: 'thực đơn' },
    )
      .then(allMenus => {
        if (!controller.signal.aborted) {
          setMenuMaxVersionByOffering(computeMaxVersionByKey(allMenus, m => m.offeringId, m => m.version))
        }
      })
      .catch(() => {
        // Fallback to visible page max version
      })
    return () => controller.abort()
  }, [section, menusPage])

  useEffect(() => {
    if (section !== 'teams' || !teamsPage || teamsPage.total <= teamsPage.items.length || teamsPage.total > 500) return
    const controller = new AbortController()
    listAllCatalogPages(
      (p, s, sig) => listCrewTeams({ supplierId: 'me', page: p, size: s, signal: sig }),
      { pageSize: 100, maxPages: 6, signal: controller.signal, codePrefix: 'SUP_TEAMS_MAXVER', entityLabel: 'đội nhân sự' },
    )
      .then(allTeams => {
        if (!controller.signal.aborted) {
          setTeamMaxVersionByCode(computeMaxVersionByKey(allTeams, t => t.code.toUpperCase(), t => t.version))
        }
      })
      .catch(() => {
        // Fallback to visible page max version
      })
    return () => controller.abort()
  }, [section, teamsPage])

  // Load destinations whenever port changes inside shore-location modal
  useEffect(() => {
    if (modal !== 'shore-location' || !shorePortId || !loadPortDestinations) return
    const controller = new AbortController()
    loadPortDestinations(shorePortId, controller.signal)
      .then(items => {
        if (!controller.signal.aborted) {
          setDestinationsState({ portId: shorePortId, items })
          setShoreDestId(prev => (items.some(d => d.id === prev) ? prev : ''))
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setDestinationsState({ portId: shorePortId, items: [] })
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách điểm đến bờ.')
      })
    return () => controller.abort()
  }, [modal, shorePortId, loadPortDestinations])

  function closeModal() {
    if (!mutatingRef.current) {
      menuDetailAbortRef.current?.abort()
      modalLoadAbortRef.current?.abort()
      setModal(null)
      setModalError(null)
      setOfferingTransitionBlockers([])
      setEditRateTarget(null)
      setRateEditBlockers([])
      setMenuDetailError(null)
      setConfirmClearAllItems(false)
      setTeamPredecessor(null)
      setDetailOfferingTarget(null)
      setShoreLocationLoadFailed(false)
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
    modalLoadAbortRef.current?.abort()
    const controller = new AbortController()
    modalLoadAbortRef.current = controller
    const seq = ++modalLoadSeqRef.current
    setMenuName('')
    setMenuFrom('')
    setMenuTo('')
    setMenuOffId('')
    setModalError(null)
    setModal('menu')
    setModalCatalogLoading(true)
    try {
      const allOff = await listAllOfferings({ scope: 'me', signal: controller.signal })
      if (controller.signal.aborted || seq !== modalLoadSeqRef.current) return
      const eligibleOff = filterProposableOfferings(allOff)
      setModalOfferings(eligibleOff)
      setMenuOffId(eligibleOff.length === 1 ? eligibleOff[0].id : '')
    } catch (err) {
      if (controller.signal.aborted || seq !== modalLoadSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      setModalOfferings([])
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách dịch vụ áp dụng.')
    } finally {
      if (!controller.signal.aborted && seq === modalLoadSeqRef.current) {
        setModalCatalogLoading(false)
      }
    }
  }

  async function openProposeRateModal(contract: SupplierContract) {
    modalLoadAbortRef.current?.abort()
    const controller = new AbortController()
    modalLoadAbortRef.current = controller
    const seq = ++modalLoadSeqRef.current
    setEditRateTarget(null)
    setRateEditBlockers([])
    setRateVnd('')
    setRateCommPct('')
    setRateOffId('')
    setRateFrom(contract.validFrom)
    setRateTo(contract.validTo)
    setModalError(null)
    setModal('rate')
    setModalCatalogLoading(true)
    try {
      const allOff = await listAllOfferings({ scope: 'me', signal: controller.signal })
      if (controller.signal.aborted || seq !== modalLoadSeqRef.current) return
      const eligibleOff = filterActiveOfferingsForDirectRate(allOff, ownCaps)
      setModalOfferings(eligibleOff)
      setRateOffId(eligibleOff.length === 1 ? eligibleOff[0].id : '')
    } catch (err) {
      if (controller.signal.aborted || seq !== modalLoadSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      setModalOfferings([])
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách dịch vụ.')
    } finally {
      if (!controller.signal.aborted && seq === modalLoadSeqRef.current) {
        setModalCatalogLoading(false)
      }
    }
  }

  function openEditRateModal(rate: CommercialRate) {
    modalLoadAbortRef.current?.abort()
    setEditRateTarget(rate)
    setRateEditBlockers([])
    setRateOffId(rate.offeringId)
    setRateVnd(String(rate.priceVnd))
    setRateCommPct(String(Number((rate.commissionRate * 100).toFixed(4))))
    const modeKind = resolveRateEditModeKind(rate)
    const vnTomorrow = addDaysLocalDate(todayVnLocalDate(), 1)
    if (modeKind === 'SUPERSEDE' && rate.effectiveFrom < vnTomorrow && vnTomorrow <= rate.effectiveTo) {
      setRateFrom(vnTomorrow)
    } else {
      setRateFrom(rate.effectiveFrom)
    }
    setRateTo(rate.effectiveTo)
    setModalError(null)
    setModal('edit-rate')
  }

  async function openProposeTeamModal(predecessor?: CrewTeamPackage) {
    modalLoadAbortRef.current?.abort()
    const controller = new AbortController()
    modalLoadAbortRef.current = controller
    const seq = ++modalLoadSeqRef.current
    const allowedTypes = getAllowedCrewTeamTypes(ownProfile)
    const defaultTeamType: CrewTeamType = predecessor
      ? predecessor.teamType
      : allowedTypes[0]
        ?? (ownProfile?.capabilities.includes('SHIP_CREW')
          ? 'SHIP_CREW'
          : ownProfile?.capabilities.includes('HOUSEKEEPING_CREW')
            ? 'HOUSEKEEPING_CREW'
            : 'SHIP_CREW')
    setTeamPredecessor(predecessor ?? null)
    // GĐ3-P0-01: BE CommercialCatalog.proposeTeam requires keeping the exact predecessor code & teamType!
    setTeamCode(predecessor ? predecessor.code : '')
    setTeamName(predecessor ? predecessor.name : '')
    setTeamType(defaultTeamType)
    setTeamHeadcount(predecessor ? String(predecessor.headcount) : '')
    setTeamRateVnd(predecessor?.pricePerDayVnd != null ? String(predecessor.pricePerDayVnd) : '')
    setTeamContact(predecessor?.contactName ?? '')
    setTeamContractId(predecessor ? predecessor.contractId : '')
    setModalError(null)
    setModal('team')
    setModalCatalogLoading(true)
    try {
      const allContracts = await listAllSupplierContracts({ supplierId: 'me', signal: controller.signal })
      if (controller.signal.aborted || seq !== modalLoadSeqRef.current) return
      setModalContracts(allContracts)
      const proposable = allContracts.filter(c => isContractProposable(c, vnToday))
      if (predecessor) {
        const predValid = proposable.some(c => c.id === predecessor.contractId)
        setTeamContractId(predValid ? predecessor.contractId : (proposable.length === 1 ? proposable[0].id : ''))
      } else {
        setTeamContractId(proposable.length === 1 ? proposable[0].id : '')
      }
    } catch (err) {
      if (controller.signal.aborted || seq !== modalLoadSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      setModalContracts([])
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách hợp đồng.')
    } finally {
      if (!controller.signal.aborted && seq === modalLoadSeqRef.current) {
        setModalCatalogLoading(false)
      }
    }
  }

  // Open Menu Items modal: loads canonical GET /supplier/me/menus/{id}; supports read-only mode for ACTIVE/RETIRED menus
  async function openMenuItemsModal(menu: CatalogMenu) {
    menuDetailAbortRef.current?.abort()
    const controller = new AbortController()
    menuDetailAbortRef.current = controller
    const seq = ++menuDetailSeqRef.current
    const isReadOnly = menu.status !== 'DRAFT'

    setEditMenuTarget(menu)
    setCanonicalMenuDetail(null)
    setMenuItemDrafts([])
    setMenuProductFilter('')
    setMenuMobilePane(isReadOnly ? 'selected' : 'catalog')
    setConfirmClearAllItems(false)
    setModalError(null)
    setMenuDetailError(null)
    setMenuDetailLoading(true)
    setModal('menu-items')

    try {
      const [detail, allProducts] = await Promise.all([
        getMenuDetail({ scope: 'me', menuId: menu.id, signal: controller.signal }),
        isReadOnly
          ? listAllProducts({ scope: 'me', signal: controller.signal }).catch(() => [] as readonly CatalogProduct[])
          : listAllProducts({ scope: 'me', signal: controller.signal }),
      ])
      if (controller.signal.aborted || seq !== menuDetailSeqRef.current) return
      const sortedItems = [...detail.items].sort((a, b) => a.sortOrder - b.sortOrder)
      setCanonicalMenuDetail(detail)
      setModalProducts(allProducts)
      setMenuItemDrafts(sortedItems)
      setMenuDetailError(null)
    } catch (err) {
      if (controller.signal.aborted || seq !== menuDetailSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      setCanonicalMenuDetail(null)
      setMenuDetailError(
        err instanceof CleanCoreApiError
          ? err.message
          : isReadOnly
            ? 'Không thể tải danh sách món của thực đơn này.'
            : 'Không thể tải chi tiết thực đơn hiện tại. Không thể chỉnh sửa cho đến khi tải thành công.',
      )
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
    modalLoadAbortRef.current?.abort()
    const controller = new AbortController()
    modalLoadAbortRef.current = controller
    const seq = ++modalLoadSeqRef.current
    setShoreOffTarget(offering)
    setShoreLoaded(null)
    setShoreLocationLoadFailed(false)
    setShorePortId('')
    setShoreDestId('')
    setShoreCond('')
    setDestinationsState({ portId: '', items: [] })
    setModalError(null)
    setShoreLoading(true)
    setModal('shore-location')

    try {
      const [loadedPorts, existing] = await Promise.all([
        loadPorts ? loadPorts(controller.signal) : Promise.resolve([] as readonly SupplierPortOption[]),
        getOfferingShoreLocation({ offeringId: offering.id, signal: controller.signal }).catch(err => {
          if (err instanceof CleanCoreApiError && err.status === 404) return null
          throw err
        }),
      ])
      if (controller.signal.aborted || seq !== modalLoadSeqRef.current) return
      setPorts(loadedPorts)
      if (existing) {
        setShoreLoaded(existing)
        setShorePortId(existing.portId ?? '')
        setShoreDestId(existing.destinationId ?? '')
        setShoreCond(existing.operatingConditions ?? '')
      }
    } catch (err) {
      if (controller.signal.aborted || seq !== modalLoadSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      setShoreLocationLoadFailed(true)
      setModalError(
        err instanceof CleanCoreApiError
          ? err.message
          : 'Không thể tải thông tin địa điểm bờ hiện có. Vui lòng thử lại trước khi lưu để tránh ghi đè dữ liệu.',
      )
    } finally {
      if (!controller.signal.aborted && seq === modalLoadSeqRef.current) {
        setShoreLoading(false)
      }
    }
  }

  async function handleSaveShoreLocation(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current || !shoreOffTarget || shoreLoading || shoreLocationLoadFailed || destinationsLoading) return
    if (shoreOffTarget.status !== 'DRAFT' || shoreOffTarget.locationType !== 'ONSHORE' || shoreOffTarget.kind !== 'ACTIVITY') {
      setModalError('Chỉ có thể cập nhật địa điểm bờ cho hoạt động trên bờ ở trạng thái Bản nháp.')
      return
    }
    if (!shorePortId || !shoreDestId) {
      setModalError('Vui lòng chọn cảng và điểm đến bờ tương ứng.')
      return
    }
    if (shoreCond.trim().length > 2000) {
      setModalError('Điều kiện tổ chức không được vượt quá 2.000 ký tự.')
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
    if (ownProfile && !isOfferingAllowedByCapabilities(offKind, offLoc, ownProfile.capabilities)) {
      const reqCap = requiredOfferingCapability(offKind, offLoc)
      setModalError(`Đơn vị của bạn chưa được cấp năng lực "${CAPABILITY_LABELS[reqCap]}". Vui lòng liên hệ Quản lý dịch vụ & hoạt động để bổ sung năng lực.`)
      return
    }
    const trimmedCode = offCode.trim()
    const trimmedName = offName.trim()
    const trimmedDesc = offDescription.trim()
    if (trimmedCode && !isValidCatalogCode(trimmedCode)) {
      setModalError('Mã dịch vụ/hoạt động phải bắt đầu bằng chữ hoặc số, gồm A–Z, 0–9, _, ., - (tối đa 60 ký tự).')
      return
    }
    if (!trimmedName || trimmedName.length > 200) {
      setModalError('Vui lòng nhập tên dịch vụ/hoạt động (tối đa 200 ký tự).')
      return
    }
    if (trimmedDesc.length > 10000) {
      setModalError('Mô tả chi tiết không được vượt quá 10.000 ký tự.')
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
        code: trimmedCode || undefined,
        name: trimmedName,
        description: trimmedDesc || undefined,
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
    if (ownProfile && !isOfferingAllowedByCapabilities(offKind, offLoc, ownProfile.capabilities)) {
      const reqCap = requiredOfferingCapability(offKind, offLoc)
      setModalError(`Đơn vị của bạn chưa được cấp năng lực "${CAPABILITY_LABELS[reqCap]}".`)
      return
    }
    const trimmedName = offName.trim()
    const trimmedDesc = offDescription.trim()
    if (!trimmedName || trimmedName.length > 200) {
      setModalError('Vui lòng nhập tên dịch vụ/hoạt động (tối đa 200 ký tự).')
      return
    }
    if (trimmedDesc.length > 10000) {
      setModalError('Mô tả chi tiết không được vượt quá 10.000 ký tự.')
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
        description: trimmedDesc || null,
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
    setOfferingTransitionBlockers([])
    try {
      const { offering, action } = offeringTransitionTarget
      await transitionOffering({ offeringId: offering.id, action, revision: offering.revision })
      setActionError(null)
      setFeedback(action === 'activate' ? `Đã kích hoạt ${offering.name}.` : `Đã ngừng áp dụng ${offering.name}.`)
      setModal(null)
      setOfferingTransitionTarget(null)
      setOfferingTransitionBlockers([])
      setReloadTick(t => t + 1)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.blockers?.length) {
        setOfferingTransitionBlockers(err.blockers)
      }
      if (err instanceof CleanCoreApiError && err.code) {
        setModalError(err.message)
      } else if (
        offeringTransitionTarget.action === 'retire'
        && err instanceof CleanCoreApiError
        && err.status === 409
      ) {
        setModalError('Không thể ngừng áp dụng: hãy ngừng thực đơn đang hoạt động gắn với dịch vụ này trước, hoặc kiểm tra các chuyến du thuyền đang cam kết.')
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể chuyển trạng thái dịch vụ lúc này.')
      }
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleEditProduct(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current || !editProductTarget) return
    const trimmedName = prodName.trim()
    const trimmedUnit = prodUnit.trim()
    const trimmedDesc = prodDescription.trim()
    if (!trimmedName || trimmedName.length > 200 || !trimmedUnit || trimmedUnit.length > 60) {
      setModalError('Vui lòng nhập đầy đủ tên sản phẩm/món (tối đa 200 ký tự) và đơn vị tính (tối đa 60 ký tự).')
      return
    }
    if (trimmedDesc.length > 10000) {
      setModalError('Mô tả chi tiết không được vượt quá 10.000 ký tự.')
      return
    }
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      const updated = await editProduct({
        productId: editProductTarget.id,
        revision: editProductTarget.revision,
        name: trimmedName,
        description: trimmedDesc || null,
        unit: trimmedUnit,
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
    if (isIncompleteOrInvalidDateSentinel(menuFrom) || isIncompleteOrInvalidDateSentinel(menuTo)) {
      setModalError('Ngày bắt đầu hoặc ngày kết thúc hiệu lực chưa hợp lệ (định dạng dd/MM/yyyy).')
      return
    }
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
    const selectedStop = shoreConfirmCruise.stops.find(st => st.cruisePortId === shoreConfirmStopId) ?? null
    const selectedOff = shoreConfirmCruise.ownOfferings.find(o => o.offeringId === shoreConfirmOfferingId) ?? null
    const guard = validateShoreConfirmationInput({
      stop: selectedStop,
      offeringPortId: selectedOff?.portId ?? null,
      offeringCapacity: selectedOff?.capacity ?? null,
      startsIso,
      endsIso,
      confirmedCapacity: cap,
    })
    if (!guard.ok) {
      setModalError(guard.error)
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
      if (err instanceof CleanCoreApiError && err.code) {
        setModalError(err.message)
      } else if (err instanceof CleanCoreApiError && err.status === 409) {
        setModalError('Không thể xác nhận lịch bờ: cần có đơn giá đã được phê duyệt trên hợp đồng đang hiệu lực phủ khoảng ngày hoạt động, hoặc chuyến không còn ở Bản nháp.')
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo xác nhận hoạt động bờ.')
      }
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
      if (err instanceof CleanCoreApiError && err.code) {
        setModalError(err.message)
      } else if (err instanceof CleanCoreApiError && err.status === 409) {
        setModalError('Không thể thu hồi xác nhận: chuyến du thuyền đã rời trạng thái Bản nháp, hoặc có khung lịch trình hoạt động bờ trên chuyến đang phụ thuộc vào xác nhận này mà chưa có khung sẵn sàng thay thế.')
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể thu hồi xác nhận hoạt động bờ.')
      }
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleCreateProduct(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current) return
    const trimmedCode = prodCode.trim()
    const trimmedName = prodName.trim()
    const trimmedUnit = prodUnit.trim()
    const trimmedDesc = prodDescription.trim()
    if (trimmedCode && !isValidCatalogCode(trimmedCode)) {
      setModalError('Mã sản phẩm/món phải bắt đầu bằng chữ hoặc số, gồm A–Z, 0–9, _, ., - (tối đa 60 ký tự).')
      return
    }
    if (!trimmedName || trimmedName.length > 200 || !trimmedUnit || trimmedUnit.length > 60) {
      setModalError('Vui lòng nhập đầy đủ tên sản phẩm/món (tối đa 200 ký tự) và đơn vị tính (tối đa 60 ký tự).')
      return
    }
    if (trimmedDesc.length > 10000) {
      setModalError('Mô tả chi tiết không được vượt quá 10.000 ký tự.')
      return
    }
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      const created = await createProduct({
        code: trimmedCode || undefined,
        name: trimmedName,
        description: trimmedDesc || undefined,
        unit: trimmedUnit,
      })
      setFeedback(`Đã thêm ${created.name} (${created.code} · ${created.unit}).`)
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
    if (isIncompleteOrInvalidDateSentinel(menuFrom) || isIncompleteOrInvalidDateSentinel(menuTo)) {
      setModalError('Ngày bắt đầu hoặc ngày kết thúc hiệu lực chưa hợp lệ (định dạng dd/MM/yyyy).')
      return
    }
    if (!menuOffId || !menuName.trim() || menuName.trim().length > 200 || !menuFrom || !menuTo) {
      setModalError('Vui lòng chọn dịch vụ và nhập tên (tối đa 200 ký tự), thời gian hiệu lực thực đơn.')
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

  // R1-02 + R1-03 + GĐ3-P0-05: Canonical non-destructive Menu Items save with INACTIVE product guard & full item editing
  async function handleSaveMenuItems(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current || !canonicalMenuDetail || menuDetailLoading || menuDetailError) return

    const clearingAllExisting = canonicalMenuDetail.items.length > 0 && menuItemDrafts.length === 0
    if (clearingAllExisting && !confirmClearAllItems) {
      setModalError('Vui lòng đánh dấu xác nhận nếu bạn chủ động xóa toàn bộ món khỏi thực đơn này.')
      return
    }

    const inactiveIds = findInactiveSelectedMenuProducts(
      menuItemDrafts.map(it => it.productId),
      modalProducts,
    )
    if (inactiveIds.length > 0) {
      setModalError(`Thực đơn đang chứa ${inactiveIds.length} món thuộc sản phẩm đã tạm ngưng. Vui lòng gỡ các món tạm ngưng hoặc kích hoạt lại sản phẩm trước khi lưu.`)
      return
    }

    if (menuItemDrafts.length > MAX_MENU_ITEMS) {
      setModalError(`Mỗi thực đơn chỉ hỗ trợ tối đa ${MAX_MENU_ITEMS} món.`)
      return
    }
    for (let i = 0; i < menuItemDrafts.length; i += 1) {
      const item = menuItemDrafts[i]
      if (!item.displayName.trim() || item.displayName.trim().length > 200) {
        setModalError(`Món #${i + 1}: tên hiển thị là bắt buộc và tối đa 200 ký tự.`)
        return
      }
      if ((item.portionDescription ?? '').trim().length > 4000) {
        setModalError(`Món #${i + 1}: mô tả khẩu phần không vượt quá 4.000 ký tự.`)
        return
      }
    }

    const items: readonly CatalogMenuItem[] = menuItemDrafts.map((it, idx) => ({
      productId: it.productId,
      displayName: it.displayName.trim(),
      portionDescription: it.portionDescription?.trim() || null,
      sortOrder: idx,
      enabled: it.enabled,
    }))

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
        setModalError('Thực đơn vừa được cập nhật từ phiên làm việc khác hoặc có sản phẩm đã tạm ngưng. Vui lòng tải lại chi tiết thực đơn trước khi lưu.')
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
      setModalError('Vui lòng chọn dịch vụ hoặc hoạt động cần thiết lập đơn giá.')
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
    if (isIncompleteOrInvalidDateSentinel(rateFrom) || isIncompleteOrInvalidDateSentinel(rateTo)) {
      setModalError('Ngày bắt đầu hoặc ngày kết thúc hiệu lực đơn giá chưa hợp lệ.')
      document.getElementById(isIncompleteOrInvalidDateSentinel(rateFrom) ? 'rate-from' : 'rate-to')?.focus()
      return
    }
    if (!rateFrom || !rateTo || !isStrictLocalDate(rateFrom) || !isStrictLocalDate(rateTo)) {
      setModalError('Vui lòng chọn đầy đủ ngày bắt đầu và ngày kết thúc hiệu lực hợp lệ.')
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
    setRateEditBlockers([])
    try {
      await proposeContractRate({
        contractId: selectedContract.id,
        offeringId: rateOffId,
        priceVnd: vnd,
        commissionRate: commParsed.fraction,
        effectiveFrom: rateFrom,
        effectiveTo: rateTo,
      })
      setFeedback('Đã tạo và kích hoạt áp dụng trực tiếp đơn giá thỏa thuận mới.')
      setModal(null)
      setRatesTick(t => t + 1)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.blockers && err.blockers.length > 0) {
        setRateEditBlockers(err.blockers)
      }
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu đơn giá thỏa thuận.')
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleEditRate(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current || !selectedContract || !editRateTarget) return
    const vnd = parseExactVnd(rateVnd)
    if (vnd === null) {
      setModalError('Vui lòng nhập đơn giá thỏa thuận là số nguyên VNĐ không âm.')
      document.getElementById('edit-rate-vnd')?.focus()
      return
    }
    const commParsed = parseCommissionPercentInput(rateCommPct)
    if (!commParsed.ok) {
      setModalError(commParsed.message)
      document.getElementById('edit-rate-comm')?.focus()
      return
    }
    if (isIncompleteOrInvalidDateSentinel(rateFrom) || isIncompleteOrInvalidDateSentinel(rateTo)) {
      setModalError('Ngày bắt đầu hoặc ngày kết thúc hiệu lực đơn giá chưa hợp lệ.')
      return
    }
    if (!rateFrom || !rateTo || !isStrictLocalDate(rateFrom) || !isStrictLocalDate(rateTo)) {
      setModalError('Vui lòng chọn đầy đủ ngày bắt đầu và ngày kết thúc hiệu lực hợp lệ.')
      return
    }
    if (rateTo < rateFrom) {
      setModalError('Ngày kết thúc hiệu lực không được trước ngày bắt đầu.')
      return
    }
    if (rateFrom < selectedContract.validFrom || rateTo > selectedContract.validTo) {
      setModalError(
        `Khoảng hiệu lực đơn giá phải nằm trong thời hạn hợp đồng (${formatVnDateOnly(selectedContract.validFrom)} → ${formatVnDateOnly(selectedContract.validTo)}).`,
      )
      return
    }
    if (rateTo < vnToday) {
      setModalError('Ngày kết thúc hiệu lực đơn giá không được ở trong quá khứ.')
      return
    }
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    setRateEditBlockers([])
    try {
      const updated = await editContractRate({
        contractId: selectedContract.id,
        rateId: editRateTarget.id,
        priceVnd: vnd,
        commissionRate: commParsed.fraction,
        effectiveFrom: rateFrom,
        effectiveTo: rateTo,
        revision: editRateTarget.revision,
      })
      setFeedback(
        updated.editMode === 'SUCCESSOR_CREATED'
          ? updated.predecessorCutoffTo
            ? `Đã kích hoạt đơn giá kế nhiệm từ ${formatVnDateOnly(updated.effectiveFrom)} và tự động chốt hạn đơn giá cũ đến ${formatVnDateOnly(updated.predecessorCutoffTo)}.`
            : 'Đã tạo đơn giá kế nhiệm áp dụng trực tiếp cho khoảng ngày mới; đơn giá cũ được giữ nguyên lịch sử.'
          : 'Đã cập nhật đơn giá thỏa thuận và áp dụng ngay.',
      )
      setEditRateTarget(null)
      setModal(null)
      setRatesTick(t => t + 1)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.blockers && err.blockers.length > 0) {
        setRateEditBlockers(err.blockers)
      }
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật đơn giá thỏa thuận.')
    } finally {
      mutatingRef.current = false
      setMutating(false)
    }
  }

  async function handleProposeTeam(e: FormEvent) {
    e.preventDefault()
    if (mutatingRef.current) return
    if (!canSupplierCreateCrewTeam(ownProfile)) {
      setModalError('Chỉ nhà cung cấp đội thuyền viên hoặc đội buồng phòng đang hoạt động mới được phép tạo gói đội nhân sự.')
      return
    }
    const hc = Number(teamHeadcount)
    const vnd = parseExactVnd(teamRateVnd)
    const chosenContract = modalContracts.find(c => c.id === teamContractId) ?? null
    if (!teamContractId || (chosenContract && !isContractProposable(chosenContract, vnToday))) {
      setModalError('Vui lòng chọn hợp đồng đang còn hạn hiệu lực (Bản nháp hoặc Đang hiệu lực).')
      return
    }
    const trimmedCode = teamCode.trim()
    if (!teamPredecessor && trimmedCode && !isValidCatalogCode(trimmedCode)) {
      setModalError('Mã gói đội phải bắt đầu bằng chữ hoặc số, gồm A–Z, 0–9, _, ., - (tối đa 60 ký tự).')
      return
    }
    if (!teamName.trim() || teamName.trim().length > 200) {
      setModalError('Vui lòng nhập tên gói đội (tối đa 200 ký tự).')
      return
    }
    if (teamContact.trim().length > 200) {
      setModalError('Tên đại diện đội không vượt quá 200 ký tự.')
      return
    }
    const allowedTeamTypes = getAllowedCrewTeamTypes(ownProfile)
    if (!teamPredecessor && (!allowedTeamTypes.includes(teamType) || (ownProfile && !isTeamTypeAllowedByCapabilities(teamType, ownProfile.capabilities)))) {
      setModalError(`Đơn vị của bạn chưa được cấp năng lực "${TEAM_TYPE_LABELS[teamType]}". Vui lòng liên hệ Quản lý dịch vụ & hoạt động.`)
      return
    }
    if (!/^\d+$/.test(teamHeadcount.trim()) || !Number.isSafeInteger(hc) || hc < 1 || hc > 2147483647 || vnd === null) {
      setModalError('Vui lòng nhập số lượng nhân sự lớn hơn 0 và đơn giá VNĐ nguyên hợp lệ.')
      return
    }
    const normalizedCode = (teamPredecessor ? teamPredecessor.code : trimmedCode).trim().toUpperCase()
    if (!teamPredecessor && normalizedCode) {
      const duplicateLocalTeam = teamsPage?.items.find(t => t.code.toUpperCase() === normalizedCode)
      if (duplicateLocalTeam) {
        setModalError(`Mã gói đội "${normalizedCode}" đã tồn tại (${duplicateLocalTeam.name}). Nếu muốn cập nhật, hãy dùng nút "Phiên bản kế nhiệm" trên phiên bản mới nhất.`)
        return
      }
    }
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      const created = await proposeCrewTeam({
        supplierId: 'me',
        contractId: teamContractId,
        code: teamPredecessor ? teamPredecessor.code : (normalizedCode || undefined),
        name: teamName,
        teamType: teamPredecessor ? teamPredecessor.teamType : teamType,
        headcount: hc,
        contactName: teamContact,
        pricePerDayVnd: vnd,
        previousTeamId: teamPredecessor?.id ?? null,
      })
      setFeedback(
        teamPredecessor
          ? `Đã gửi đề xuất phiên bản kế nhiệm (${created.code} · v${created.version}) cho đội ${created.name}.`
          : `Đã tạo đề xuất gói đội ${created.name} (${created.code}).`,
      )
      setTeamPredecessor(null)
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.code) {
        setModalError(err.message)
      } else if (err instanceof CleanCoreApiError && err.status === 409) {
        setModalError(
          teamPredecessor
            ? `Không thể gửi đề xuất phiên bản kế nhiệm cho "${normalizedCode}": cần đảm bảo đây là phiên bản mới nhất và hợp đồng áp dụng còn hạn cho phép đề xuất.`
            : 'Không thể tạo gói đội: mã gói đội đã tồn tại, đơn vị chưa có năng lực tương ứng, hoặc hợp đồng áp dụng không còn hiệu lực.',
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
    if (
      isIncompleteOrInvalidDateSentinel(shoreEffFrom)
      || isIncompleteOrInvalidDateSentinel(shoreEffTo)
      || (shoreEffFrom && !isStrictLocalDate(shoreEffFrom))
      || (shoreEffTo && !isStrictLocalDate(shoreEffTo))
    ) {
      setModalError('Ngày hiệu lực điều kiện bờ không hợp lệ (định dạng dd/MM/yyyy).')
      return
    }
    if (shoreEffFrom && shoreEffTo && shoreEffTo < shoreEffFrom) {
      setModalError('Ngày kết thúc hiệu lực điều kiện bờ không được trước ngày bắt đầu.')
      return
    }
    // GĐ3-P0-02: Serialize VN wall-time drafts into BE-expected ISO-8601 Instant TimeRanges
    const serializedWindows = serializeShoreAvailabilityDrafts(
      shoreWindows,
      wall => wallTimeToInstant(wall, SHIP_TIME_ZONE),
    )
    if (!serializedWindows.ok) {
      setModalError(serializedWindows.error)
      return
    }
    mutatingRef.current = true
    setMutating(true)
    setModalError(null)
    try {
      const commonExtra = {
        availabilityWindows: serializedWindows.windows,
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
    modalLoadAbortRef.current?.abort()
    const controller = new AbortController()
    modalLoadAbortRef.current = controller
    const seq = ++modalLoadSeqRef.current
    setShoreOffTarget(o)
    setExistingShoreTerms(null)
    setShoreLoadFailed(false)
    setModalError(null)
    setShoreLoading(true)
    setModal('shore-terms')
    try {
      const existing = await getOfferingShoreTerms({ offeringId: o.id, signal: controller.signal })
      if (controller.signal.aborted || seq !== modalLoadSeqRef.current) return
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
      setShoreWindows(hydrateShoreAvailabilityDrafts(existing.availabilityWindows, isoToVnWallDateTime))
    } catch (err) {
      if (controller.signal.aborted || seq !== modalLoadSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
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
      if (!controller.signal.aborted && seq === modalLoadSeqRef.current) {
        setShoreLoading(false)
      }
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

  const supportsServerSearch = true
  const vnToday = todayVnLocalDate()
  const ratesReady = Boolean(ratesReqKey && ratesState.key === ratesReqKey && !ratesLoading && !ratesError)

  const isCrewSupplier = ownProfile?.kind === 'CREW'
  const isServiceSupplier = ownProfile?.kind === 'SERVICE_ACTIVITY'
  const canCreateCrewTeam = canSupplierCreateCrewTeam(ownProfile)
  const allowedCrewTeamTypes = getAllowedCrewTeamTypes(ownProfile)
  const sectionMismatchForKind = Boolean(
    (isCrewSupplier && (section === 'offerings' || section === 'products' || section === 'menus' || section === 'shore-confirmations'))
    || (isServiceSupplier && section === 'teams'),
  )
  const ownCaps = ownProfile?.capabilities ?? []
  const pageMenuMaxByOffering = computeMaxVersionByKey(menusPage?.items ?? [], m => m.offeringId, m => m.version)
  const isLatestMenuVersion = (menu: CatalogMenu): boolean => {
    const knownMax = menuMaxVersionByOffering.get(menu.offeringId) ?? pageMenuMaxByOffering.get(menu.offeringId) ?? (menu.version ?? 0)
    return (menu.version ?? 0) >= knownMax
  }
  const pageTeamMaxByCode = computeMaxVersionByKey(teamsPage?.items ?? [], t => t.code.toUpperCase(), t => t.version)
  const isLatestTeamVersion = (team: CrewTeamPackage): boolean => {
    const codeKey = team.code.toUpperCase()
    const knownMax = teamMaxVersionByCode.get(codeKey) ?? pageTeamMaxByCode.get(codeKey) ?? team.version
    return team.version >= knownMax
  }
  const proposableModalContracts = modalContracts.filter(c => isContractProposable(c, vnToday))

  const createOfferingDirty = Boolean(
    modal === 'offering' && (offCode.trim() || offName.trim() || offDescription.trim() || offCap.trim() || offDuration.trim() || offRes),
  )
  const createProductDirty = Boolean(
    modal === 'product' && (prodCode.trim() || prodName.trim() || prodDescription.trim() || prodUnit.trim()),
  )
  const createMenuDirty = Boolean(
    modal === 'menu' && (menuName.trim() || menuFrom || menuTo),
  )
  const proposeRateDirty = Boolean(
    modal === 'rate' && (rateVnd.trim() || rateCommPct.trim()),
  )
  const editRateInitialFrom = editRateTarget
    ? (resolveRateEditModeKind(editRateTarget) === 'SUPERSEDE'
        && editRateTarget.effectiveFrom < addDaysLocalDate(vnToday, 1)
        && addDaysLocalDate(vnToday, 1) <= editRateTarget.effectiveTo
        ? addDaysLocalDate(vnToday, 1)
        : editRateTarget.effectiveFrom)
    : ''
  const editRateDirty = Boolean(
    modal === 'edit-rate' && editRateTarget && (
      rateVnd.trim() !== String(editRateTarget.priceVnd)
      || rateCommPct.trim() !== String(Number((editRateTarget.commissionRate * 100).toFixed(4)))
      || rateFrom !== editRateInitialFrom
      || rateTo !== editRateTarget.effectiveTo
    ),
  )
  const proposeTeamDirty = Boolean(
    modal === 'team' && (
      teamPredecessor
        ? teamName.trim() !== teamPredecessor.name
          || teamHeadcount.trim() !== String(teamPredecessor.headcount)
          || teamRateVnd.trim() !== (teamPredecessor.pricePerDayVnd != null ? String(teamPredecessor.pricePerDayVnd) : '')
          || teamContact.trim() !== (teamPredecessor.contactName ?? '')
          || teamContractId !== teamPredecessor.contractId
        : Boolean(teamCode.trim() || teamName.trim() || teamHeadcount.trim() || teamRateVnd.trim() || teamContact.trim())
    ),
  )
  const selectPortalContractAndScroll = (contract: SupplierContract) => {
    if (selectedContract?.id !== contract.id) {
      setSelectedContract(contract)
      setRatesPageIdx(0)
    }
    requestAnimationFrame(() => {
      const target = ratesPanelRef.current
      if (!target) return
      const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
      target.focus({ preventScroll: true })
    })
  }

  const editOfferingDirty = Boolean(
    modal === 'edit-offering' && editOfferingTarget && (
      offName.trim() !== editOfferingTarget.name
      || offDescription.trim() !== (editOfferingTarget.description ?? '')
      || offKind !== editOfferingTarget.kind
      || offLoc !== editOfferingTarget.locationType
      || offCap.trim() !== (editOfferingTarget.capacity !== null ? String(editOfferingTarget.capacity) : '')
      || offDuration.trim() !== (editOfferingTarget.durationMinutes !== null ? String(editOfferingTarget.durationMinutes) : '')
      || offRes !== editOfferingTarget.requiresReservation
    ),
  )
  const editProductDirty = Boolean(
    modal === 'edit-product' && editProductTarget && (
      prodName.trim() !== editProductTarget.name
      || prodDescription.trim() !== (editProductTarget.description ?? '')
      || prodUnit.trim() !== editProductTarget.unit
      || prodStatus !== editProductTarget.status
    ),
  )
  const editMenuDirty = Boolean(
    modal === 'edit-menu' && editMenuTarget && (
      menuName.trim() !== editMenuTarget.name
      || menuFrom !== editMenuTarget.effectiveFrom
      || menuTo !== editMenuTarget.effectiveTo
    ),
  )
  const shoreLocationDirty = Boolean(
    modal === 'shore-location' && canEditShoreLocation && (
      shorePortId !== (shoreLoaded?.portId ?? '')
      || shoreDestId !== (shoreLoaded?.destinationId ?? '')
      || shoreCond.trim() !== (shoreLoaded?.operatingConditions ?? '')
    ),
  )
  const shoreTermsDirty = Boolean(
    modal === 'shore-terms' && canEditShoreTerms && !shoreLoading && !shoreLoadFailed && (() => {
      if (!existingShoreTerms) {
        return Boolean(
          totalDur.trim() || outMin.trim() || actMin.trim() || retMin.trim()
          || (bufMin.trim() && bufMin.trim() !== '0')
          || shoreSourceRef.trim() || shoreConfirmedCap.trim()
          || shoreEffFrom || shoreEffTo || shoreConfirmedByExt.trim()
          || shoreTripSpecific || shoreWindows.length > 0,
        )
      }
      const origWin = hydrateShoreAvailabilityDrafts(existingShoreTerms.availabilityWindows, isoToVnWallDateTime)
      const winsChanged =
        shoreWindows.length !== origWin.length
        || shoreWindows.some((w, i) => w.startWall !== origWin[i]?.startWall || w.endWall !== origWin[i]?.endWall)
      return (
        durationBasis !== existingShoreTerms.durationBasis
        || totalDur.trim() !== (existingShoreTerms.totalDurationMinutes !== null ? String(existingShoreTerms.totalDurationMinutes) : '')
        || outMin.trim() !== (existingShoreTerms.outboundTransferMinutes !== null ? String(existingShoreTerms.outboundTransferMinutes) : '')
        || actMin.trim() !== (existingShoreTerms.activityDurationMinutes !== null ? String(existingShoreTerms.activityDurationMinutes) : '')
        || retMin.trim() !== (existingShoreTerms.returnTransferMinutes !== null ? String(existingShoreTerms.returnTransferMinutes) : '')
        || bufMin.trim() !== String(existingShoreTerms.tourBufferMinutes)
        || shoreSourceRef.trim() !== (existingShoreTerms.sourceReference ?? '')
        || shoreConfirmedCap.trim() !== (existingShoreTerms.confirmedCapacity !== null ? String(existingShoreTerms.confirmedCapacity) : '')
        || shoreEffFrom !== (existingShoreTerms.effectiveFrom ?? '')
        || shoreEffTo !== (existingShoreTerms.effectiveTo ?? '')
        || shoreConfirmedByExt.trim() !== (existingShoreTerms.confirmedByExternal ?? '')
        || shoreTripSpecific !== existingShoreTerms.tripSpecificConfirmed
        || winsChanged
      )
    })(),
  )
  const menuItemsDirty = Boolean(
    modal === 'menu-items' && canonicalMenuDetail && (() => {
      const orig = [...canonicalMenuDetail.items].sort((a, b) => a.sortOrder - b.sortOrder)
      if (menuItemDrafts.length !== orig.length) return true
      return menuItemDrafts.some((it, i) => {
        const o = orig[i]
        return !o
          || it.productId !== o.productId
          || it.displayName.trim() !== o.displayName
          || (it.portionDescription?.trim() || null) !== (o.portionDescription ?? null)
          || it.enabled !== o.enabled
      })
    })(),
  )
  const shoreConfirmCreateDirty = Boolean(
    modal === 'shore-confirm-create'
      && (shoreConfirmStartsAt || shoreConfirmEndsAt || shoreConfirmRef.trim()),
  )

  const headerAction = sectionMismatchForKind ? undefined
    : section === 'offerings' ? (
      <Button
        type="button"
        tone="primary"
        autoWidth
        onClick={() => {
          const defCombo = pickDefaultOfferingComboForCapabilities(ownCaps)
          setOffCode('')
          setOffName('')
          setOffDescription('')
          setOffKind(defCombo.kind)
          setOffLoc(defCombo.locationType)
          setOffCap('')
          setOffDuration('')
          setOffRes(false)
          setModalError(null)
          setModal('offering')
        }}
      >
        Tạo dịch vụ / hoạt động
      </Button>
    ) : section === 'products' ? (
      <Button
        type="button"
        tone="primary"
        autoWidth
        onClick={() => {
          setProdCode('')
          setProdName('')
          setProdDescription('')
          setProdUnit('')
          setModalError(null)
          setModal('product')
        }}
      >
        Thêm sản phẩm
      </Button>
    ) : section === 'menus' ? (
      <Button type="button" tone="primary" autoWidth onClick={() => void openCreateMenuModal()}>
        Tạo thực đơn
      </Button>
    ) : section === 'teams' && canCreateCrewTeam ? (
      <Button type="button" tone="primary" autoWidth onClick={() => void openProposeTeamModal()}>
        Tạo gói đội nhân sự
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

  const formatOfferingNextStep = (o: CatalogOffering): string => {
    if (o.status === 'RETIRED') return 'Đã ngừng áp dụng'
    if (o.status === 'DRAFT') {
      return o.locationType === 'ONSHORE' && o.kind === 'ACTIVITY'
        ? 'Gắn địa điểm & điều kiện bờ rồi kích hoạt'
        : 'Rà soát thông tin và bấm Kích hoạt'
    }
    if (o.locationType === 'ONSHORE' && o.kind === 'ACTIVITY') {
      return 'Thiết lập đơn giá hợp đồng & xác nhận tour bờ'
    }
    return o.kind === 'SERVICE'
      ? 'Tạo/công bố thực đơn & thiết lập đơn giá hợp đồng'
      : 'Thiết lập đơn giá trên hợp đồng để đưa lên chuyến'
  }

  return (
    <div className={styles.stack}>
      <PageHeader
        title={meta.title}
        description={meta.description}
        breadcrumbItems={[{ label: 'Không gian cung ứng', to: '/overview' }]}
        actions={headerAction}
      />

      {sectionMismatchForKind && ownProfile && (
        <Notice tone="info" title={`Phân hệ này không thuộc nhóm cung ứng ${SUPPLIER_KIND_LABELS[ownProfile.kind]}`}>
          <div>
            Hồ sơ đơn vị <strong>{ownProfile.name}</strong> ({ownProfile.code}) thuộc nhóm <strong>{SUPPLIER_KIND_LABELS[ownProfile.kind]}</strong>.
            {isCrewSupplier
              ? ' Để quản lý gói đội thuyền viên / buồng phòng và hợp đồng, hãy chuyển sang phân hệ Đội nhân sự hoặc Hợp đồng và đơn giá.'
              : ' Để quản lý dịch vụ, hoạt động, sản phẩm và thực đơn, hãy chuyển sang phân hệ Dịch vụ và hoạt động.'}
          </div>
          <div className={styles.inlineActions}>
            <Button
              type="button"
              tone="secondary"
              size="compact"
              autoWidth
              onClick={() => navigate(isCrewSupplier ? '/supplier/teams' : '/supplier/offerings')}
            >
              {isCrewSupplier ? 'Chuyển sang Đội nhân sự' : 'Chuyển sang Dịch vụ và hoạt động'}
            </Button>
            <Button type="button" tone="text" size="compact" autoWidth onClick={() => navigate('/overview')}>
              Về Tổng quan
            </Button>
          </div>
        </Notice>
      )}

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
          {readbackPending.message && <div className={styles.subtleText} style={{ marginTop: 6 }}>{readbackPending.message}</div>}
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
                  <DataTable
                    label="Dịch vụ và hoạt động"
                    headers={['Tên', 'Loại / Vị trí', 'Sức chứa & thời lượng', 'Trạng thái', 'Bước tiếp theo', '']}
                    compact
                    stickyLastColumn
                  >
                    {offeringsPage.items.map(o => (
                      <tr key={o.id}>
                        <td><EntityIdentity name={o.name} code={o.code} /></td>
                        <td className={styles.nowrap}>
                          <div>{o.kind === 'SERVICE' ? 'Dịch vụ' : 'Hoạt động'}</div>
                          <div className={styles.subtleText}>{o.locationType === 'ONBOARD' ? 'Trên tàu' : 'Trên bờ'}</div>
                        </td>
                        <td className={styles.nowrap}>
                          <div>{o.capacity !== null ? `${o.capacity} khách` : 'Không giới hạn'} · {o.durationMinutes ? formatDurationHmVi(o.durationMinutes) : '—'}</div>
                          {o.requiresReservation && <div className={styles.subtleText}>Yêu cầu đặt trước</div>}
                        </td>
                        <td className={styles.nowrap}><Badge label={formatCatalogStatusLabel(o.status)} tone={o.status === 'ACTIVE' ? 'success' : 'neutral'} /></td>
                        <td><span className={styles.subtleText}>{formatOfferingNextStep(o)}</span></td>
                        <td className={styles.nowrap}>
                          <div className={styles.actionRow}>
                            <Button
                              type="button"
                              tone="text"
                              size="compact"
                              autoWidth
                              onClick={() => {
                                setDetailOfferingTarget(o)
                                setModal('offering-detail')
                              }}
                            >
                              Chi tiết
                            </Button>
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
                                    setOffDescription(o.description ?? '')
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
                                    setOfferingTransitionBlockers([])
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
                                  setOfferingTransitionBlockers([])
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
                        {o.capacity !== null && <span>{o.capacity} khách</span>}
                        {o.durationMinutes !== null && <span>{formatDurationHmVi(o.durationMinutes)}</span>}
                        {o.requiresReservation && <span>Đặt trước</span>}
                      </div>
                      <div className={styles.subtleText}>Bước tiếp theo: {formatOfferingNextStep(o)}</div>
                      <div className={styles.mobileCardActions}>
                        <Button
                          type="button"
                          tone="text"
                          size="compact"
                          autoWidth
                          onClick={() => {
                            setDetailOfferingTarget(o)
                            setModal('offering-detail')
                          }}
                        >
                          Chi tiết
                        </Button>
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
                                  setOffDescription(o.description ?? '')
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
                                  setOfferingTransitionBlockers([])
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
                                setOfferingTransitionBlockers([])
                                setModalError(null)
                                setModal('confirm-offering-transition')
                              }}
                            >
                              Ngừng áp dụng
                            </Button>
                          )}
                      </div>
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
                              setProdDescription(p.description ?? '')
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
                            setProdDescription(p.description ?? '')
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
                    headers={['Tên thực đơn', 'Dịch vụ áp dụng', 'Số món', 'Hiệu lực', 'Trạng thái', '']}
                    compact
                    stickyLastColumn
                  >
                    {menusPage.items.map(m => {
                      const menuOff = rateOfferingsLookup.get(m.offeringId)
                      const isLatestMenu = isLatestMenuVersion(m)
                      const temporal =
                        m.effectiveTo < vnToday
                          ? { label: 'Hết kỳ hiệu lực', tone: 'warning' as const }
                          : m.effectiveFrom > vnToday
                            ? { label: 'Chưa đến kỳ hiệu lực', tone: 'neutral' as const }
                            : { label: 'Trong kỳ hiệu lực', tone: 'success' as const }
                      const countSummary = formatMenuItemCountSummary(m)
                      return (
                        <tr key={m.id}>
                          <td style={{ maxWidth: 240 }}>
                            <EntityIdentity name={m.name} code={m.version !== null ? `Phiên bản v${m.version}` : undefined} />
                          </td>
                          <td style={{ maxWidth: 200 }}>
                            {menuOff ? <EntityIdentity name={menuOff.name} code={menuOff.code} /> : <span className={styles.subtleText}>Dịch vụ của đơn vị</span>}
                          </td>
                          <td className={styles.nowrap}>
                            {countSummary ?? <span className={styles.subtleText}>Xem món</span>}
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
                              {m.status !== 'DRAFT' && (
                                <Button
                                  type="button"
                                  tone="text"
                                  size="compact"
                                  autoWidth
                                  onClick={() => void openMenuItemsModal(m)}
                                >
                                  Xem món
                                </Button>
                              )}
                              {(m.status === 'ACTIVE' || m.status === 'PUBLISHED') && (
                                <>
                                  {isLatestMenu && (
                                    <Button
                                      type="button"
                                      tone="secondary"
                                      size="compact"
                                      autoWidth
                                      busy={menuVersionBusyId === m.id}
                                      disabled={Boolean(menuVersionBusyId)}
                                      onClick={async () => {
                                        if (mutatingRef.current) return
                                        mutatingRef.current = true
                                        setMenuVersionBusyId(m.id)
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
                                          setMenuVersionBusyId(null)
                                        }
                                      }}
                                    >
                                      Tạo phiên bản mới
                                    </Button>
                                  )}
                                  <Button
                                    type="button"
                                    tone="danger"
                                    size="compact"
                                    autoWidth
                                    disabled={Boolean(menuVersionBusyId)}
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
                    const menuOff = rateOfferingsLookup.get(m.offeringId)
                    const isLatestMenu = isLatestMenuVersion(m)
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
                          {menuOff && <span>Dịch vụ: {menuOff.name} ({menuOff.code})</span>}
                          <span>{formatVnDateOnly(m.effectiveFrom)} → {formatVnDateOnly(m.effectiveTo)}</span>
                          <span>{formatMenuItemCountSummary(m) ?? 'Xem món'}</span>
                          <Badge label={temporal.label} tone={temporal.tone} />
                        </div>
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
                          {m.status !== 'DRAFT' && (
                            <Button type="button" tone="text" size="compact" autoWidth onClick={() => void openMenuItemsModal(m)}>
                              Xem món
                            </Button>
                          )}
                          {(m.status === 'ACTIVE' || m.status === 'PUBLISHED') && (
                            <>
                              {isLatestMenu && (
                                <Button
                                  type="button"
                                  tone="secondary"
                                  size="compact"
                                  autoWidth
                                  busy={menuVersionBusyId === m.id}
                                  disabled={Boolean(menuVersionBusyId)}
                                  onClick={async () => {
                                    if (mutatingRef.current) return
                                    mutatingRef.current = true
                                    setMenuVersionBusyId(m.id)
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
                                      setMenuVersionBusyId(null)
                                    }
                                  }}
                                >
                                  Tạo phiên bản mới
                                </Button>
                              )}
                              <Button
                                type="button"
                                tone="danger"
                                size="compact"
                                autoWidth
                                disabled={Boolean(menuVersionBusyId)}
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
              contractsPage && (() => {
                const hasMultipleContracts = contractsPage.items.length > 1 || contractsPage.total > 1
                return (
                <>
                  <div className={styles.desktopTable}>
                    <DataTable
                      label="Hợp đồng của tôi"
                      headers={hasMultipleContracts ? ['Mã hợp đồng', 'Hiệu lực', 'Trạng thái', ''] : ['Mã hợp đồng', 'Hiệu lực', 'Trạng thái']}
                      compact
                      stickyLastColumn={hasMultipleContracts}
                    >
                      {contractsPage.items.map(c => {
                        const isSelected = selectedContract?.id === c.id
                        const periodBadge =
                          c.validTo < vnToday
                            ? { label: 'Hết kỳ hiệu lực', tone: 'warning' as const }
                            : c.validFrom > vnToday
                              ? { label: 'Chưa đến kỳ hiệu lực', tone: 'neutral' as const }
                              : { label: 'Trong kỳ hiệu lực', tone: 'success' as const }
                        return (
                          <tr
                            key={c.id}
                            className={hasMultipleContracts ? `${styles.selectableRow} ${isSelected ? styles.selectableRowActive : ''}`.trim() : undefined}
                            onClick={hasMultipleContracts && !isSelected ? () => selectPortalContractAndScroll(c) : undefined}
                          >
                            <td className={styles.nowrap}><strong>{c.code}</strong></td>
                            <td>
                              <DateRangeCell from={formatVnDateOnly(c.validFrom)} to={formatVnDateOnly(c.validTo)} />
                              <div style={{ marginTop: 4 }}><Badge label={periodBadge.label} tone={periodBadge.tone} /></div>
                            </td>
                            <td className={styles.nowrap}><Badge label={formatContractStatusLabel(c)} tone={c.status === 'ACTIVE' ? 'success' : 'warning'} /></td>
                            {hasMultipleContracts && (
                              <td className={styles.nowrap}>
                                <div className={styles.actionRow}>
                                  {isSelected ? (
                                    <span className={styles.selectedMarker}>Đang xem</span>
                                  ) : (
                                    <Button
                                      type="button"
                                      tone="secondary"
                                      size="compact"
                                      autoWidth
                                      onClick={e => {
                                        e.stopPropagation()
                                        selectPortalContractAndScroll(c)
                                      }}
                                    >
                                      Chọn hợp đồng
                                    </Button>
                                  )}
                                </div>
                              </td>
                            )}
                          </tr>
                        )
                      })}
                    </DataTable>
                  </div>

                  <div className={styles.mobileList} aria-label="Hợp đồng của tôi">
                    {contractsPage.items.map(c => {
                      const isSelected = selectedContract?.id === c.id
                      const periodBadge =
                        c.validTo < vnToday
                          ? { label: 'Hết kỳ hiệu lực', tone: 'warning' as const }
                          : c.validFrom > vnToday
                            ? { label: 'Chưa đến kỳ hiệu lực', tone: 'neutral' as const }
                            : { label: 'Trong kỳ hiệu lực', tone: 'success' as const }
                      return (
                        <article key={c.id} className={styles.mobileCard}>
                          <div className={styles.mobileCardTop}>
                            <strong>{c.code}</strong>
                            <Badge label={formatContractStatusLabel(c)} tone={c.status === 'ACTIVE' ? 'success' : 'warning'} />
                          </div>
                          <div className={styles.mobileCardMeta}>
                            <span>{formatVnDateOnly(c.validFrom)} → {formatVnDateOnly(c.validTo)}</span>
                            <Badge label={periodBadge.label} tone={periodBadge.tone} />
                          </div>
                          {hasMultipleContracts && (
                            <div className={styles.mobileCardActions}>
                              {isSelected ? (
                                <span className={styles.selectedMarker}>Đang xem bảng đơn giá bên dưới</span>
                              ) : (
                                <Button
                                  type="button"
                                  tone="secondary"
                                  size="compact"
                                  autoWidth
                                  onClick={() => selectPortalContractAndScroll(c)}
                                >
                                  Chọn hợp đồng
                                </Button>
                              )}
                            </div>
                          )}
                        </article>
                      )
                    })}
                  </div>
                </>
                )
              })(),
            )}
          </Panel>

          {selectedContract && (() => {
            const canDirectManageRates = !isCrewSupplier && isContractEligibleForDirectRate(selectedContract, vnToday)
            return (
            <div ref={ratesPanelRef} tabIndex={-1} style={{ scrollMarginTop: 84, outline: 'none' }}>
            <Panel
              title={`Đơn giá thỏa thuận — ${selectedContract.code}${ratesPage && ratesReady ? ` (${ratesPage.total})` : ''}`}
              actions={
                canDirectManageRates ? (
                  <Button
                    type="button"
                    tone="primary"
                    size="compact"
                    autoWidth
                    onClick={() => void openProposeRateModal(selectedContract)}
                  >
                    Thêm đơn giá
                  </Button>
                ) : undefined
              }
            >
              <div className={styles.contractContextBar}>
                <div className={styles.contractContextMeta}>
                  <span>Hiệu lực: <strong>{formatVnDateOnly(selectedContract.validFrom)} → {formatVnDateOnly(selectedContract.validTo)}</strong></span>
                  {selectedContract.signedOn && (
                    <>
                      <span>·</span>
                      <span>Ngày ký: <strong>{formatVnDateOnly(selectedContract.signedOn)}</strong></span>
                    </>
                  )}
                  {selectedContract.documentRef && (
                    <>
                      <span>·</span>
                      <span>Số hiệu: <strong>{selectedContract.documentRef}</strong></span>
                    </>
                  )}
                  <Badge label={formatContractStatusLabel(selectedContract)} tone={selectedContract.status === 'ACTIVE' ? 'success' : 'warning'} />
                </div>
              </div>
              {selectedContract.terms && (
                <p className={styles.metaText} style={{ marginBottom: 12 }}>
                  <strong>Tóm tắt điều khoản:</strong> {selectedContract.terms}
                </p>
              )}
              {!isCrewSupplier && !canDirectManageRates && (
                <div style={{ marginBottom: 12 }}>
                  <Notice tone="info" title="Hợp đồng chưa thể tạo hoặc chỉnh sửa đơn giá">
                    {selectedContract.validTo < vnToday
                      ? `Hợp đồng đã kết thúc hiệu lực từ ngày ${formatVnDateOnly(selectedContract.validTo)}.`
                      : `Hợp đồng hiện ở trạng thái ${formatContractStatusLabel(selectedContract).toLowerCase()}. Chỉ có thể thiết lập và chỉnh sửa đơn giá trực tiếp khi hợp đồng đang hiệu lực.`}
                  </Notice>
                </div>
              )}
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
                  <div className={styles.desktopTable}>
                    <DataTable
                      label="Đơn giá của tôi"
                      headers={
                        canDirectManageRates
                          ? ['Dịch vụ / Hoạt động', 'Đơn giá thỏa thuận', 'Hoa hồng / Phải trả NCC', 'Hiệu lực', 'Trạng thái', '']
                          : ['Dịch vụ / Hoạt động', 'Đơn giá thỏa thuận', 'Hoa hồng / Phải trả NCC', 'Hiệu lực', 'Trạng thái']
                      }
                      numericColumns={[1, 2]}
                      compact
                      stickyLastColumn={canDirectManageRates}
                    >
                      {ratesPage.items.map(r => {
                        const matchedOff = rateOfferingsLookup.get(r.offeringId)
                        const offName = r.offeringName ?? matchedOff?.name ?? 'Dịch vụ theo hợp đồng'
                        const offCode = r.offeringCode ?? matchedOff?.code ?? null
                        const breakdown = computeCommissionBreakdownVnd(r.priceVnd, r.commissionRate * 100)
                        const activationLabel = formatRateActivationModeVi(r.activationMode)
                        const rateTemporal =
                          r.effectiveTo < vnToday
                            ? { label: 'Đã hết hiệu lực', tone: 'warning' as const }
                            : r.effectiveFrom < selectedContract.validFrom || r.effectiveTo > selectedContract.validTo
                              ? { label: 'Ngoài thời hạn HĐ', tone: 'warning' as const }
                              : r.effectiveFrom > vnToday
                                ? { label: 'Chưa đến kỳ hiệu lực', tone: 'neutral' as const }
                                : { label: 'Trong kỳ hợp đồng', tone: 'success' as const }
                        return (
                          <tr key={r.id}>
                            <td style={{ maxWidth: 260 }}><EntityIdentity name={offName} code={offCode} /></td>
                            <td className={styles.numericCell}><strong>{formatVnd(r.priceVnd)}</strong></td>
                            <td className={styles.numericCell}>
                              <div>{Number((r.commissionRate * 100).toFixed(4))}%{breakdown ? ` (${formatVnd(breakdown.companyCommissionVnd)})` : ''}</div>
                              {breakdown && <div className={styles.subtleText}>Thực nhận: {formatVnd(breakdown.supplierPayableVnd)}</div>}
                            </td>
                            <td>
                              <DateRangeCell from={formatVnDateOnly(r.effectiveFrom)} to={formatVnDateOnly(r.effectiveTo)} />
                              <div style={{ marginTop: 4 }}><Badge label={rateTemporal.label} tone={rateTemporal.tone} /></div>
                            </td>
                            <td className={styles.nowrap}>
                              <div><Badge label={formatCatalogStatusLabel(r.status)} tone={r.status === 'APPROVED' ? 'success' : r.status === 'REJECTED' ? 'error' : 'warning'} /></div>
                              {activationLabel && <span className={styles.rateMetaTag}>{activationLabel}{r.predecessorRateId ? ' · Kế nhiệm' : ''}</span>}
                              {r.supersededAt && (
                                <span className={styles.rateMetaTag}>
                                  Đã thay thế{r.originalEffectiveTo ? ` (gốc đến ${formatVnDateOnly(r.originalEffectiveTo)})` : ''}
                                </span>
                              )}
                            </td>
                            {canDirectManageRates && (
                              <td className={styles.nowrap}>
                                {canRateBeEditedBySupplier(r, vnToday) ? (
                                  <div className={styles.actionRow}>
                                    <Button
                                      type="button"
                                      tone="secondary"
                                      size="compact"
                                      autoWidth
                                      onClick={() => openEditRateModal(r)}
                                    >
                                      {resolveRateEditModeKind(r) === 'SUPERSEDE' ? 'Cập nhật giá mới' : 'Chỉnh sửa'}
                                    </Button>
                                  </div>
                                ) : r.supersededAt ? (
                                  <span className={styles.subtleText}>Đã kế nhiệm</span>
                                ) : null}
                              </td>
                            )}
                          </tr>
                        )
                      })}
                    </DataTable>
                  </div>
                  <div className={styles.mobileList} aria-label="Đơn giá của tôi">
                    {ratesPage.items.map(r => {
                      const matchedOff = rateOfferingsLookup.get(r.offeringId)
                      const offName = r.offeringName ?? matchedOff?.name ?? 'Dịch vụ theo hợp đồng'
                      const offCode = r.offeringCode ?? matchedOff?.code ?? null
                      const breakdown = computeCommissionBreakdownVnd(r.priceVnd, r.commissionRate * 100)
                      const activationLabel = formatRateActivationModeVi(r.activationMode)
                      const rateTemporal =
                        r.effectiveTo < vnToday
                          ? { label: 'Đã hết hiệu lực', tone: 'warning' as const }
                          : r.effectiveFrom < selectedContract.validFrom || r.effectiveTo > selectedContract.validTo
                            ? { label: 'Ngoài thời hạn HĐ', tone: 'warning' as const }
                            : r.effectiveFrom > vnToday
                              ? { label: 'Chưa đến kỳ hiệu lực', tone: 'neutral' as const }
                              : { label: 'Trong kỳ hợp đồng', tone: 'success' as const }
                      return (
                        <article key={r.id} className={styles.mobileCard}>
                          <div className={styles.mobileCardTop}>
                            <EntityIdentity name={offName} code={offCode} />
                            <Badge label={formatCatalogStatusLabel(r.status)} tone={r.status === 'APPROVED' ? 'success' : r.status === 'REJECTED' ? 'error' : 'warning'} />
                          </div>
                          <div className={styles.mobileCardMeta}>
                            <span><strong>{formatVnd(r.priceVnd)}</strong></span>
                            <span>Hoa hồng: {Number((r.commissionRate * 100).toFixed(4))}%</span>
                            {breakdown && <span>Thực nhận: {formatVnd(breakdown.supplierPayableVnd)}</span>}
                            <span>{formatVnDateOnly(r.effectiveFrom)} → {formatVnDateOnly(r.effectiveTo)}</span>
                            <Badge label={rateTemporal.label} tone={rateTemporal.tone} />
                            {activationLabel && <span className={styles.subtleText}>{activationLabel}</span>}
                            {r.supersededAt && <span className={styles.subtleText}>Đã thay thế</span>}
                          </div>
                          {canDirectManageRates && canRateBeEditedBySupplier(r, vnToday) && (
                            <div className={styles.mobileCardActions}>
                              <Button
                                type="button"
                                tone="secondary"
                                size="compact"
                                autoWidth
                                onClick={() => openEditRateModal(r)}
                              >
                                {resolveRateEditModeKind(r) === 'SUPERSEDE' ? 'Cập nhật giá mới' : 'Chỉnh sửa'}
                              </Button>
                            </div>
                          )}
                        </article>
                      )
                    })}
                  </div>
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
            </div>
            )
          })()}
        </div>
      )}

      {section === 'teams' && (
        ownProfile && !isCrewSupplier ? (
          <Panel title="Đội nhân sự">
            <Empty title="Phân hệ chỉ áp dụng cho nhà cung cấp buồng phòng hoặc đội thuyền viên">
              <p>
                Hồ sơ đơn vị <strong>{ownProfile.name}</strong> thuộc nhóm <strong>{SUPPLIER_KIND_LABELS[ownProfile.kind]}</strong>,
                không thuộc nhóm cung ứng đội thuyền viên hoặc đội buồng phòng nên không được phép tạo gói đội nhân sự.
              </p>
              <div style={{ marginTop: 12 }}>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/supplier/offerings')}>
                  Chuyển sang Dịch vụ và hoạt động
                </Button>
              </div>
            </Empty>
          </Panel>
        ) : (
        <Panel title={`Đội nhân sự${teamsPage ? ` (${teamsPage.total})` : ''}`}>
          {ownProfile && isCrewSupplier && !canCreateCrewTeam && (
            <div style={{ marginBottom: 12 }}>
              <Notice tone="warning" title="Chưa thể tạo gói đội nhân sự mới">
                {ownProfile.status !== 'ACTIVE'
                  ? 'Hồ sơ đối tác hiện chưa ở trạng thái Đang hoạt động nên chưa thể tạo mới gói đội.'
                  : 'Đơn vị chưa được cấp năng lực Đội thuyền viên hoặc Đội buồng phòng. Vui lòng liên hệ Quản lý dịch vụ và hoạt động.'}
              </Notice>
            </div>
          )}
          {toolbar}
          {renderSectionState(
            teamsPage && (
              <>
                <div className={styles.desktopTable}>
                  <DataTable label="Đội nhân sự của nhà cung cấp" headers={['Gói đội', 'Phân loại', 'Số người', 'Đơn giá / ngày', 'Trạng thái', '']} numericColumns={[2, 3]} compact stickyLastColumn>
                    {teamsPage.items.map(t => (
                      <tr key={t.id}>
                        <td><EntityIdentity name={t.name} code={`${t.code} · v${t.version}`} /></td>
                        <td className={styles.nowrap}>{TEAM_TYPE_LABELS[t.teamType]}</td>
                        <td className={styles.numericCell}>{t.headcount}</td>
                        <td className={styles.numericCell}>{t.pricePerDayVnd === null ? 'Không hiển thị' : formatVnd(t.pricePerDayVnd)}</td>
                        <td className={styles.nowrap}><Badge label={formatCatalogStatusLabel(t.status)} tone={t.status === 'APPROVED' ? 'success' : 'warning'} /></td>
                        <td className={styles.nowrap}>
                          {canCreateCrewTeam && allowedCrewTeamTypes.includes(t.teamType) && (t.status === 'APPROVED' || t.status === 'RETIRED') && isLatestTeamVersion(t) && (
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
                      {canCreateCrewTeam && allowedCrewTeamTypes.includes(t.teamType) && (t.status === 'APPROVED' || t.status === 'RETIRED') && isLatestTeamVersion(t) && (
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
        )
      )}

      {section === 'shore-confirmations' && (
        ownProfile && !ownCaps.includes('SHORE_ACTIVITY') ? (
          <Panel title="Xác nhận hoạt động trên bờ">
            <Empty title="Đơn vị chưa đăng ký cung cấp hoạt động trên bờ">
              <p>
                Hồ sơ đơn vị <strong>{ownProfile.name}</strong> hiện không bao gồm năng lực hoạt động trên bờ,
                nên không phát sinh yêu cầu xác nhận lịch đón/trả khách tại cảng.
              </p>
              {isServiceSupplier && (
                <div style={{ marginTop: 12 }}>
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => navigate('/supplier/offerings')}>
                    Chuyển sang Dịch vụ &amp; hoạt động trên tàu
                  </Button>
                </div>
              )}
            </Empty>
          </Panel>
        ) : (
        <Panel
          title={`Xác nhận hoạt động trên bờ${shoreCruisesPage ? ` (${shoreCruisesPage.total})` : ''}`}
        >
          {toolbar}
          <div className={styles.shoreToolbar}>
            <div className={styles.shoreFilterPills} role="group" aria-label="Lọc nhanh trạng thái xác nhận tour bờ">
              {(() => {
                const allItems = shoreCruisesPage?.items ?? []
                const actionableCount = allItems.filter(c => c.allowedActions.includes('CAN_CONFIRM')).length
                const confirmedCount = allItems.filter(c => c.existingConfirmations.some(x => x.status === 'CONFIRMED')).length
                const historyCount = allItems.filter(c => c.cruiseStatus !== 'DRAFT' && !c.existingConfirmations.some(x => x.status === 'CONFIRMED')).length
                const tabs: ReadonlyArray<{ id: 'ALL' | 'ACTIONABLE' | 'CONFIRMED' | 'HISTORY'; label: string; count: number }> = [
                  { id: 'ALL', label: 'Tất cả', count: allItems.length },
                  { id: 'ACTIONABLE', label: 'Cần xác nhận', count: actionableCount },
                  { id: 'CONFIRMED', label: 'Đã xác nhận', count: confirmedCount },
                  { id: 'HISTORY', label: 'Đã kết thúc / Khác', count: historyCount },
                ]
                return tabs.map(t => (
                  <button
                    key={t.id}
                    type="button"
                    className={`${styles.shorePillBtn} ${shoreFilter === t.id ? styles.shorePillBtnActive : ''}`.trim()}
                    aria-pressed={shoreFilter === t.id}
                    onClick={() => setShoreFilter(t.id)}
                  >
                    {t.label} ({t.count})
                  </button>
                ))
              })()}
            </div>
            <label className={styles.shoreToggleLabel}>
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
              <span>Gồm chuyến nháp có cảng khớp địa bàn</span>
            </label>
          </div>
          {renderSectionState(
            shoreCruisesPage && (() => {
              const filteredCruises = shoreCruisesPage.items.filter(c => {
                if (shoreFilter === 'ACTIONABLE') return c.allowedActions.includes('CAN_CONFIRM')
                if (shoreFilter === 'CONFIRMED') return c.existingConfirmations.some(x => x.status === 'CONFIRMED')
                if (shoreFilter === 'HISTORY') return c.cruiseStatus !== 'DRAFT' && !c.existingConfirmations.some(x => x.status === 'CONFIRMED')
                return true
              })
              if (filteredCruises.length === 0) {
                return (
                  <Empty title="Không có chuyến nào thuộc nhóm lọc đang chọn.">
                    <div className={styles.inlineActions}>
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setShoreFilter('ALL')}>
                        Xem tất cả chuyến trên trang
                      </Button>
                    </div>
                  </Empty>
                )
              }
              const toggleExpand = (cruiseId: string) => {
                setExpandedShoreCruiseIds(prev => {
                  const next = new Set(prev)
                  if (next.has(cruiseId)) next.delete(cruiseId)
                  else next.add(cruiseId)
                  return next
                })
              }
              const openShoreConfirmCreate = (cruise: SupplierScopedCruiseDiscoveryItem) => {
                const eligibleStops = cruise.stops.filter(s => s.shoreAccessApplicable && s.earliestDisembarkAt && s.allAboardDeadlineAt)
                const firstStop =
                  eligibleStops.find(s => cruise.ownOfferings.some(o => o.portId === s.portId))
                  ?? eligibleStops[0]
                const firstOff = cruise.ownOfferings.find(o => o.portId === firstStop?.portId) ?? null
                setShoreConfirmCruise(cruise)
                setShoreConfirmStopId(firstStop?.cruisePortId ?? '')
                setShoreConfirmOfferingId(firstOff?.offeringId ?? '')
                setShoreConfirmStartsAt('')
                setShoreConfirmEndsAt('')
                setShoreConfirmCap(firstOff?.capacity ? String(firstOff.capacity) : '')
                setShoreConfirmRef('')
                setModalError(null)
                setModal('shore-confirm-create')
              }
              return (
                <>
                  <div className={styles.desktopTable}>
                    <DataTable
                      label="Danh sách chuyến du thuyền xác nhận hoạt động bờ"
                      headers={['Chuyến du thuyền', 'Thời gian', 'Trạng thái', 'Điểm dừng & HĐ bờ', 'Tình trạng xác nhận', '']}
                      compact
                      stickyLastColumn
                    >
                      {filteredCruises.map(cruise => {
                        const stopById = new Map(cruise.stops.map(s => [s.cruisePortId, s]))
                        const offById = new Map(cruise.ownOfferings.map(o => [o.offeringId, o]))
                        const canCreate = !sectionMismatchForKind && cruise.allowedActions.includes('CAN_CONFIRM')
                        const canRevoke = !sectionMismatchForKind && cruise.allowedActions.includes('CAN_REVOKE')
                        const eligibleStops = cruise.stops.filter(s => s.shoreAccessApplicable && s.earliestDisembarkAt && s.allAboardDeadlineAt)
                        const hasMatchingStopOffering = hasMatchingShoreStopAndOffering(cruise.stops, cruise.ownOfferings)
                        const activeConfirmations = cruise.existingConfirmations.filter(x => x.status === 'CONFIRMED')
                        const isExpanded = expandedShoreCruiseIds.has(cruise.cruiseId)
                        const confirmBlocker = cruise.actionBlockers.find(b => b !== 'REVOKE_BLOCKED_BY_OFFERING_WINDOW')
                        const revokeBlocked = cruise.actionBlockers.includes('REVOKE_BLOCKED_BY_OFFERING_WINDOW')
                        return (
                          <Fragment key={cruise.cruiseId}>
                            <tr>
                              <td>
                                <div className={styles.shoreCruiseIdentity}>
                                  <strong>{cruise.cruiseCode}</strong>
                                  <span className={styles.shoreCruiseTitle} title={cruise.cruiseTitle}>{cruise.cruiseTitle}</span>
                                </div>
                              </td>
                              <td className={styles.shoreTimeCell}>
                                <div>{formatVnDateTime24(cruise.departureAt)}</div>
                                <div className={styles.subtleText}>→ {formatVnDateTime24(cruise.returnAt)}</div>
                              </td>
                              <td className={styles.nowrap}>
                                <Badge
                                  label={formatCruiseStatusVi(cruise.cruiseStatus)}
                                  tone={cruise.cruiseStatus === 'APPROVED' || cruise.cruiseStatus === 'COMPLETED' ? 'success' : cruise.cruiseStatus === 'IN_PROGRESS' ? 'info' : 'neutral'}
                                />
                              </td>
                              <td className={styles.nowrap}>
                                <div><strong>{eligibleStops.length}/{cruise.stops.length}</strong> điểm dừng mở</div>
                                <div className={styles.subtleText}>{cruise.ownOfferings.length} hoạt động bờ</div>
                              </td>
                              <td>
                                <div className={styles.shoreConfirmSummary}>
                                  {activeConfirmations.length > 0 ? (
                                    <Badge label={`${activeConfirmations.length} lịch đã xác nhận`} tone="success" />
                                  ) : cruise.existingConfirmations.length > 0 ? (
                                    <Badge label={`${cruise.existingConfirmations.length} lịch đã thu hồi`} tone="neutral" />
                                  ) : canCreate ? (
                                    <Badge label="Sẵn sàng xác nhận" tone="warning" />
                                  ) : (
                                    <Badge label="Chưa có xác nhận" tone="neutral" />
                                  )}
                                  {!canCreate && cruise.cruiseStatus === 'DRAFT' && confirmBlocker && (
                                    <span className={styles.shoreBlockerHint}>{formatShoreActionBlockerVi(confirmBlocker)}</span>
                                  )}
                                </div>
                              </td>
                              <td className={styles.nowrap}>
                                <div className={styles.actionRow}>
                                  {canCreate && hasMatchingStopOffering && (
                                    <Button
                                      type="button"
                                      tone="primary"
                                      size="compact"
                                      autoWidth
                                      onClick={() => openShoreConfirmCreate(cruise)}
                                    >
                                      Xác nhận lịch bờ
                                    </Button>
                                  )}
                                  {cruise.existingConfirmations.length > 0 && (
                                    <Button
                                      type="button"
                                      tone="secondary"
                                      size="compact"
                                      autoWidth
                                      aria-expanded={isExpanded}
                                      onClick={() => toggleExpand(cruise.cruiseId)}
                                    >
                                      {isExpanded ? 'Thu gọn' : `Xem lịch (${cruise.existingConfirmations.length})`}
                                    </Button>
                                  )}
                                </div>
                              </td>
                            </tr>
                            {isExpanded && cruise.existingConfirmations.length > 0 && (
                              <tr className={styles.shoreExpandRow}>
                                <td colSpan={6}>
                                  <div className={styles.shoreSubBox}>
                                    <div className={styles.shoreSubHeader}>
                                      <span>Chi tiết xác nhận hoạt động bờ — <strong>{cruise.cruiseCode}</strong></span>
                                      {revokeBlocked && (
                                        <span className={styles.shoreBlockerHint}>
                                          {formatShoreActionBlockerVi('REVOKE_BLOCKED_BY_OFFERING_WINDOW')}
                                        </span>
                                      )}
                                    </div>
                                    <DataTable
                                      label={`Xác nhận hoạt động bờ của chuyến ${cruise.cruiseCode}`}
                                      headers={['Điểm dừng', 'Hoạt động bờ', 'Khung giờ xác nhận', 'Sức chứa', 'Trạng thái', '']}
                                      compact
                                      stickyLastColumn
                                    >
                                      {cruise.existingConfirmations.map(cf => {
                                        const st = stopById.get(cf.cruisePortId)
                                        const off = offById.get(cf.offeringId)
                                        const rowCanRevoke = !sectionMismatchForKind && canRevokeShoreConfirmationRow(cf, canRevoke)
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
                                              {cf.status === 'CONFIRMED' && !rowCanRevoke && cf.revokeBlocker && (
                                                <div className={styles.shoreBlockerHint}>{formatShoreActionBlockerVi(cf.revokeBlocker)}</div>
                                              )}
                                            </td>
                                            <td className={styles.nowrap}>
                                              {rowCanRevoke && (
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
                                  </div>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        )
                      })}
                    </DataTable>
                  </div>

                  <div className={styles.mobileList} aria-label="Danh sách chuyến du thuyền xác nhận hoạt động bờ">
                    {filteredCruises.map(cruise => {
                      const stopById = new Map(cruise.stops.map(s => [s.cruisePortId, s]))
                      const offById = new Map(cruise.ownOfferings.map(o => [o.offeringId, o]))
                      const canCreate = !sectionMismatchForKind && cruise.allowedActions.includes('CAN_CONFIRM')
                      const canRevoke = !sectionMismatchForKind && cruise.allowedActions.includes('CAN_REVOKE')
                      const eligibleStops = cruise.stops.filter(s => s.shoreAccessApplicable && s.earliestDisembarkAt && s.allAboardDeadlineAt)
                      const hasMatchingStopOffering = hasMatchingShoreStopAndOffering(cruise.stops, cruise.ownOfferings)
                      const activeConfirmations = cruise.existingConfirmations.filter(x => x.status === 'CONFIRMED')
                      const isExpanded = expandedShoreCruiseIds.has(cruise.cruiseId)
                      const confirmBlocker = cruise.actionBlockers.find(b => b !== 'REVOKE_BLOCKED_BY_OFFERING_WINDOW')
                      return (
                        <article key={cruise.cruiseId} className={styles.mobileCard}>
                          <div className={styles.mobileCardTop}>
                            <div className={styles.shoreCruiseIdentity}>
                              <strong>{cruise.cruiseCode}</strong>
                              <span className={styles.subtleText}>{cruise.cruiseTitle}</span>
                            </div>
                            <Badge
                              label={formatCruiseStatusVi(cruise.cruiseStatus)}
                              tone={cruise.cruiseStatus === 'APPROVED' || cruise.cruiseStatus === 'COMPLETED' ? 'success' : 'neutral'}
                            />
                          </div>
                          <div className={styles.mobileCardMeta}>
                            <span>{formatVnDateTime24(cruise.departureAt)} → {formatVnDateTime24(cruise.returnAt)}</span>
                            <span>{eligibleStops.length}/{cruise.stops.length} điểm dừng mở · {cruise.ownOfferings.length} HĐ bờ</span>
                            {activeConfirmations.length > 0 ? (
                              <Badge label={`${activeConfirmations.length} lịch đã xác nhận`} tone="success" />
                            ) : canCreate ? (
                              <Badge label="Sẵn sàng xác nhận" tone="warning" />
                            ) : (
                              <Badge label="Chưa có xác nhận" tone="neutral" />
                            )}
                          </div>
                          {!canCreate && cruise.cruiseStatus === 'DRAFT' && confirmBlocker && (
                            <p className={styles.shoreBlockerHint} style={{ margin: 0 }}>{formatShoreActionBlockerVi(confirmBlocker)}</p>
                          )}
                          {(canCreate && hasMatchingStopOffering) || cruise.existingConfirmations.length > 0 ? (
                            <div className={styles.mobileCardActions}>
                              {canCreate && hasMatchingStopOffering && (
                                <Button type="button" tone="primary" size="compact" autoWidth onClick={() => openShoreConfirmCreate(cruise)}>
                                  Xác nhận lịch bờ
                                </Button>
                              )}
                              {cruise.existingConfirmations.length > 0 && (
                                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => toggleExpand(cruise.cruiseId)}>
                                  {isExpanded ? 'Thu gọn' : `Xem lịch (${cruise.existingConfirmations.length})`}
                                </Button>
                              )}
                            </div>
                          ) : null}
                          {isExpanded && cruise.existingConfirmations.length > 0 && (
                            <div className={styles.shoreSubBox} style={{ marginTop: 8 }}>
                              {cruise.existingConfirmations.map(cf => {
                                const st = stopById.get(cf.cruisePortId)
                                const off = offById.get(cf.offeringId)
                                const rowCanRevoke = !sectionMismatchForKind && canRevokeShoreConfirmationRow(cf, canRevoke)
                                return (
                                  <div key={cf.id} className={styles.shoreWindowCard}>
                                    <div className={styles.mobileCardTop}>
                                      <EntityIdentity name={off?.offeringName ?? 'Hoạt động bờ'} code={off?.offeringCode} />
                                      <Badge
                                        label={cf.status === 'CONFIRMED' ? 'Đã xác nhận' : 'Đã thu hồi'}
                                        tone={cf.status === 'CONFIRMED' ? 'success' : 'neutral'}
                                      />
                                    </div>
                                    <div className={styles.mobileCardMeta}>
                                      <span>{st ? `${st.portName} (${st.portCode})` : 'Điểm dừng trên hải trình'}</span>
                                      <span>{formatVnDateTime24(cf.confirmedStartsAt)} → {formatVnDateTime24(cf.confirmedEndsAt)}</span>
                                      <span>{cf.confirmedCapacity} khách</span>
                                    </div>
                                    {cf.status === 'CONFIRMED' && !rowCanRevoke && cf.revokeBlocker && (
                                      <p className={styles.shoreBlockerHint} style={{ margin: '4px 0 0' }}>{formatShoreActionBlockerVi(cf.revokeBlocker)}</p>
                                    )}
                                    {rowCanRevoke && (
                                      <div className={styles.mobileCardActions}>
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
                                      </div>
                                    )}
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </article>
                      )
                    })}
                  </div>
                </>
              )
            })(),
          )}
        </Panel>
        )
      )}

      {/* Shore Activity Location Modal */}
      {modal === 'shore-location' && shoreOffTarget && (
        <Modal
          title={`Địa điểm bờ — ${shoreOffTarget.name}`}
          description="Khai báo cảng dừng và điểm đến bờ để CASMS điều phối và xây dựng gói nghỉ dưỡng. Nhà cung cấp chịu trách nhiệm tổ chức; CASMS hỗ trợ bán tour trong gói."
          onClose={closeModal}
          busy={mutating}
          dirty={shoreLocationDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>
                {canEditShoreLocation ? 'Hủy' : 'Đóng'}
              </Button>
              {canEditShoreLocation && (
                <Button type="submit" form="cc-shore-loc-form" tone="primary" autoWidth busy={mutating} disabled={shoreLoading || shoreLocationLoadFailed || destinationsLoading}>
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
              {modalError && (
                <Notice tone="error" title="Không thể xử lý">
                  <div>{modalError}</div>
                  {shoreLocationLoadFailed && (
                    <div className={styles.inlineActions}>
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void openShoreLocationModal(shoreOffTarget)}>
                        Thử lại
                      </Button>
                    </div>
                  )}
                </Notice>
              )}
              {!canEditShoreLocation && (
                <Notice tone="info" title="Chế độ chỉ xem">
                  Hoạt động này không ở trạng thái Bản nháp nên không thể thay đổi địa điểm bờ.
                </Notice>
              )}
              {!shoreLoaded && !modalError && (
                <Notice tone="info" title="Chưa khai báo địa điểm bờ">
                  {canEditShoreLocation
                    ? 'Hoạt động này hiện chưa được gắn với cảng và điểm đến bờ nào.'
                    : 'Hoạt động này chưa gắn địa điểm bờ và không còn ở Bản nháp nên không thể bổ sung địa điểm bờ mới.'}
                </Notice>
              )}
              <Field htmlFor="shore-port" label="Cảng dừng *">
                <select
                  id="shore-port"
                  value={shorePortId}
                  onChange={e => {
                    setShorePortId(e.target.value)
                    setShoreDestId('')
                    setDestinationsState({ portId: '', items: [] })
                  }}
                  disabled={mutating || !canEditShoreLocation || shoreLocationLoadFailed}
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
                  disabled={mutating || !canEditShoreLocation || !shorePortId || destinationsLoading || shoreLocationLoadFailed}
                >
                  <option value="">
                    {!shorePortId
                      ? 'Hãy chọn cảng trước'
                      : destinationsLoading
                        ? 'Đang tải điểm đến bờ…'
                        : 'Chọn điểm đến bờ'}
                  </option>
                  {destinations.map(d => (
                    <option key={d.id} value={d.id}>{d.name} ({d.code})</option>
                  ))}
                </select>
              </Field>
              <Field htmlFor="shore-cond" label="Điều kiện tổ chức (tùy chọn)" hint="Tối đa 2.000 ký tự.">
                <textarea
                  id="shore-cond"
                  rows={3}
                  maxLength={2000}
                  value={shoreCond}
                  onChange={e => setShoreCond(e.target.value)}
                  disabled={mutating || !canEditShoreLocation || shoreLocationLoadFailed}
                />
              </Field>
            </form>
          )}
        </Modal>
      )}

      {/* Offering Modal (04-B — Zero Unsafe Defaults + Capability Guard + Description) */}
      {modal === 'offering' && (
        <Modal
          title="Tạo dịch vụ / hoạt động mới"
          onClose={closeModal}
          busy={mutating}
          dirty={createOfferingDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-sup-offering-form" tone="primary" autoWidth busy={mutating}>Tạo mới</Button>
            </div>
          }
        >
          <form id="cc-sup-offering-form" className={styles.formStack} onSubmit={handleCreateOffering} noValidate>
            {modalError && <Notice tone="error" title="Không thể tạo">{modalError}</Notice>}
            {ownCaps.length > 0 && (
              <p className={styles.metaText}>
                Năng lực đã cấp cho đơn vị: <strong>{ownCaps.map(c => CAPABILITY_LABELS[c]).join(', ')}</strong>.
              </p>
            )}
            <div className={styles.formGrid}>
              <Field htmlFor="off-name" label="Tên *"><input id="off-name" type="text" maxLength={200} value={offName} onChange={e => setOffName(e.target.value)} disabled={mutating} placeholder="Nhập tên dịch vụ hoặc hoạt động" /></Field>
              <Field htmlFor="off-code" label="Mã (tùy chọn)" hint="Có thể bỏ trống để hệ thống tự sinh mã.">
                <input id="off-code" type="text" maxLength={60} value={offCode} onChange={e => setOffCode(e.target.value)} disabled={mutating} placeholder="Để trống để hệ thống tự sinh mã" />
              </Field>
            </div>
            <Field htmlFor="off-desc" label="Mô tả chi tiết (tùy chọn)">
              <textarea id="off-desc" rows={3} maxLength={10000} value={offDescription} onChange={e => setOffDescription(e.target.value)} disabled={mutating} placeholder="Mô tả dịch vụ/hoạt động, phạm vi phục vụ hoặc lưu ý…" />
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="off-kind" label="Phân loại *">
                <select id="off-kind" value={offKind} onChange={e => { const k = e.target.value as OfferingKind; setOffKind(k); if (k === 'SERVICE') setOffLoc('ONBOARD') }} disabled={mutating}>
                  <option value="SERVICE">
                    Dịch vụ{ownCaps.length > 0 && !isOfferingAllowedByCapabilities('SERVICE', 'ONBOARD', ownCaps) ? ' (Chưa cấp năng lực)' : ''}
                  </option>
                  <option value="ACTIVITY">
                    Hoạt động{ownCaps.length > 0 && !isOfferingAllowedByCapabilities('ACTIVITY', 'ONBOARD', ownCaps) && !isOfferingAllowedByCapabilities('ACTIVITY', 'ONSHORE', ownCaps) ? ' (Chưa cấp năng lực)' : ''}
                  </option>
                </select>
              </Field>
              <Field htmlFor="off-loc" label="Địa điểm *">
                <select id="off-loc" value={offLoc} onChange={e => setOffLoc(e.target.value as OfferingLocationType)} disabled={mutating}>
                  <option value="ONBOARD">
                    Trên tàu{ownCaps.length > 0 && !isOfferingAllowedByCapabilities(offKind, 'ONBOARD', ownCaps) ? ' (Chưa cấp năng lực)' : ''}
                  </option>
                  {offKind === 'ACTIVITY' && (
                    <option value="ONSHORE">
                      Trên bờ{ownCaps.length > 0 && !isOfferingAllowedByCapabilities('ACTIVITY', 'ONSHORE', ownCaps) ? ' (Chưa cấp năng lực)' : ''}
                    </option>
                  )}
                </select>
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="off-cap" label="Sức chứa (khách)"><input id="off-cap" type="number" min={1} max={10000} value={offCap} onChange={e => setOffCap(e.target.value)} disabled={mutating} placeholder="Ví dụ: 40" /></Field>
              <Field htmlFor="off-dur" label="Thời lượng (phút)"><input id="off-dur" type="number" min={1} max={1440} value={offDuration} onChange={e => setOffDuration(e.target.value)} disabled={mutating} placeholder="Ví dụ: 90" /></Field>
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
          dirty={createProductDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-sup-prod-form" tone="primary" autoWidth busy={mutating}>Lưu</Button>
            </div>
          }
        >
          <form id="cc-sup-prod-form" className={styles.formStack} onSubmit={handleCreateProduct} noValidate>
            {modalError && <Notice tone="error" title="Không thể lưu">{modalError}</Notice>}
            <Field htmlFor="prod-name" label="Tên sản phẩm / món *"><input id="prod-name" type="text" maxLength={200} value={prodName} onChange={e => setProdName(e.target.value)} disabled={mutating} placeholder="Nhập tên món hoặc sản phẩm" /></Field>
            <Field htmlFor="prod-code" label="Mã sản phẩm / món (tùy chọn)" hint="Có thể bỏ trống — hệ thống sẽ tự sinh mã chuẩn khi lưu.">
              <input id="prod-code" type="text" maxLength={60} value={prodCode} onChange={e => setProdCode(e.target.value)} disabled={mutating} placeholder="Để trống để hệ thống tự sinh mã" />
            </Field>
            <Field htmlFor="prod-unit" label="Đơn vị tính *" hint="Chọn đơn vị phổ biến hoặc tự nhập (tối đa 60 ký tự, không khai báo giá bán lẻ).">
              <input id="prod-unit" list="cc-prod-unit-suggestions" type="text" maxLength={60} value={prodUnit} onChange={e => setProdUnit(e.target.value)} disabled={mutating} placeholder="Ví dụ: Phần, Suất, Ly" />
              <datalist id="cc-prod-unit-suggestions">
                {PRODUCT_UNIT_SUGGESTIONS.map(u => <option key={u} value={u} />)}
              </datalist>
            </Field>
            <Field htmlFor="prod-desc" label="Mô tả chi tiết (tùy chọn)">
              <textarea id="prod-desc" rows={3} maxLength={10000} value={prodDescription} onChange={e => setProdDescription(e.target.value)} disabled={mutating} placeholder="Thành phần, định lượng chuẩn hoặc lưu ý dị ứng…" />
            </Field>
          </form>
        </Modal>
      )}

      {modal === 'menu' && (
        <Modal
          title="Tạo thực đơn"
          onClose={closeModal}
          busy={mutating}
          dirty={createMenuDirty}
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
            ) : modalOfferings.length === 0 ? (
              <Notice tone="warning" title="Chưa có dịch vụ đủ điều kiện">
                Cần có tối thiểu một dịch vụ hoặc hoạt động chưa ngừng áp dụng trước khi tạo thực đơn.
              </Notice>
            ) : (
              <Field htmlFor="menu-off" label="Dịch vụ áp dụng *" hint="Chỉ hiển thị dịch vụ chưa ngừng áp dụng. Dịch vụ ở Bản nháp cần được kích hoạt trước khi áp dụng thực đơn.">
                <select id="menu-off" value={menuOffId} onChange={e => setMenuOffId(e.target.value)} disabled={mutating}>
                  <option value="">Chọn dịch vụ áp dụng</option>
                  {modalOfferings.map(o => (
                    <option key={o.id} value={o.id}>
                      {o.name} ({o.code}){o.status !== 'ACTIVE' ? ` · [${formatCatalogStatusLabel(o.status)}]` : ''}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field htmlFor="menu-name" label="Tên thực đơn *"><input id="menu-name" type="text" maxLength={200} value={menuName} onChange={e => setMenuName(e.target.value)} disabled={mutating} /></Field>
            <div className={styles.formGrid}>
              <Field htmlFor="menu-from" label="Hiệu lực từ *"><CleanCoreDateInput id="menu-from" emitSentinels value={menuFrom} onChangeIso={setMenuFrom} disabled={mutating} /></Field>
              <Field htmlFor="menu-to" label="Hiệu lực đến *"><CleanCoreDateInput id="menu-to" emitSentinels value={menuTo} onChangeIso={setMenuTo} disabled={mutating} /></Field>
            </div>
          </form>
        </Modal>
      )}

      {/* Structured 2-Pane Menu Items Modal (Batch 4 + R1-02 + R1-03 + GĐ3-P0-05/P1-03 + GĐ3-R2-P0-02 Read-Only View) */}
      {modal === 'menu-items' && editMenuTarget && (() => {
        const menuItemsReadOnly = editMenuTarget.status !== 'DRAFT'
        const activeProducts = modalProducts.filter(p => p.status === 'ACTIVE')
        const productById = new Map(modalProducts.map(p => [p.id, p]))
        const selectedSet = new Set(menuItemDrafts.map(it => it.productId))
        const inactiveSelectedIds = menuItemsReadOnly
          ? []
          : findInactiveSelectedMenuProducts(
              menuItemDrafts.map(it => it.productId),
              modalProducts,
            )
        const inactiveSelectedSet = new Set(inactiveSelectedIds)

        const filterKw = menuProductFilter.trim().toLowerCase()
        const filteredCatalogProducts = filterKw
          ? activeProducts.filter(
              p => p.name.toLowerCase().includes(filterKw) || p.code.toLowerCase().includes(filterKw),
            )
          : activeProducts

        const atMaxMenuItems = menuItemDrafts.length >= MAX_MENU_ITEMS
        const allDisabledWarning = !menuItemsReadOnly && menuItemDrafts.length > 0 && menuItemDrafts.every(it => !it.enabled)
        const clearingAllExisting = !menuItemsReadOnly && Boolean(canonicalMenuDetail && canonicalMenuDetail.items.length > 0 && menuItemDrafts.length === 0)
        const canSaveMenu = Boolean(
          !menuItemsReadOnly
            && canonicalMenuDetail
            && !menuDetailLoading
            && !menuDetailError
            && inactiveSelectedIds.length === 0
            && menuItemDrafts.length <= MAX_MENU_ITEMS,
        )

        return (
          <Modal
            title={menuItemsReadOnly ? `Danh sách món — ${editMenuTarget.name}` : `Chọn món cho thực đơn: ${editMenuTarget.name}`}
            wide={!menuItemsReadOnly}
            onClose={closeModal}
            busy={mutating}
            protectChanges={!menuItemsReadOnly}
            dirty={!menuItemsReadOnly && menuItemsDirty}
            footer={
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>
                  {menuItemsReadOnly ? 'Đóng' : 'Hủy'}
                </Button>
                {!menuItemsReadOnly && (
                  <Button type="submit" form="cc-menu-items-form" tone="primary" autoWidth busy={mutating} disabled={!canSaveMenu}>
                    Lưu danh sách món ({menuItemDrafts.length})
                  </Button>
                )}
              </div>
            }
          >
            {menuDetailLoading ? (
              <Loading label={menuItemsReadOnly ? 'Đang tải danh sách món của thực đơn…' : 'Đang tải chi tiết thực đơn và danh mục sản phẩm…'} />
            ) : menuDetailError ? (
              <Notice tone="error" title="Không thể tải chi tiết thực đơn">
                <div>{menuDetailError}</div>
                <div className={styles.inlineActions}>
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void openMenuItemsModal(editMenuTarget)}>
                    Thử lại
                  </Button>
                </div>
              </Notice>
            ) : menuItemsReadOnly ? (
              <div className={styles.stack}>
                <div className={styles.actionRow}>
                  <Badge
                    label={formatCatalogStatusLabel(editMenuTarget.status)}
                    tone={editMenuTarget.status === 'ACTIVE' || editMenuTarget.status === 'PUBLISHED' ? 'success' : 'neutral'}
                  />
                  {editMenuTarget.version !== null && <span className={styles.subtleText}>Phiên bản v{editMenuTarget.version}</span>}
                  <span className={styles.subtleText}>
                    Hiệu lực: {formatVnDateOnly(editMenuTarget.effectiveFrom)} → {formatVnDateOnly(editMenuTarget.effectiveTo)}
                  </span>
                </div>
                <Notice tone="info" title="Chế độ chỉ xem">
                  Thực đơn đã áp dụng hoặc ngừng áp dụng sẽ khóa danh sách món. Để điều chỉnh món, hãy dùng <strong>Tạo phiên bản mới</strong> từ thực đơn đang áp dụng.
                </Notice>
                <p className={styles.metaText} style={{ margin: 0 }}>
                  Tổng cộng <strong>{menuItemDrafts.length}</strong> món ({menuItemDrafts.filter(it => it.enabled).length} đang bật phục vụ).
                </p>
                {menuItemDrafts.length === 0 ? (
                  <Empty title="Thực đơn này không có món nào." />
                ) : (
                  <div className={styles.menuPickerList}>
                    {menuItemDrafts.map((entry, idx) => {
                      const prod = productById.get(entry.productId)
                      return (
                        <div key={entry.productId} className={styles.menuSelectedRow}>
                          <div className={styles.menuSelectedHeader}>
                            <div className={styles.menuPickerRowCopy}>
                              <div className={styles.menuPickerRowTitle}>
                                #{idx + 1} · {entry.displayName}
                              </div>
                              <div className={styles.menuPickerRowMeta}>
                                {prod ? `${prod.code} · ${formatProductUnitLabelVi(prod.unit)}` : 'Sản phẩm trong thực đơn'}
                                {entry.portionDescription ? ` · Khẩu phần: ${entry.portionDescription}` : ''}
                              </div>
                            </div>
                            <Badge label={entry.enabled ? 'Đang bật' : 'Tạm ẩn'} tone={entry.enabled ? 'success' : 'neutral'} />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            ) : (
              <form id="cc-menu-items-form" className={styles.formStack} onSubmit={handleSaveMenuItems} noValidate>
                {modalError && <Notice tone="error" title="Không thể lưu">{modalError}</Notice>}
                {inactiveSelectedIds.length > 0 && (
                  <Notice tone="warning" title="Có sản phẩm đã tạm ngưng trong thực đơn">
                    <div>
                      Đang có <strong>{inactiveSelectedIds.length}</strong> món thuộc sản phẩm ở trạng thái Tạm ngưng. Hệ thống chỉ cho phép lưu các sản phẩm Đang hoạt động vào thực đơn.
                    </div>
                    <div className={styles.inlineActions}>
                      <Button
                        type="button"
                        tone="secondary"
                        size="compact"
                        autoWidth
                        disabled={mutating}
                        onClick={() => setMenuItemDrafts(prev => prev.filter(it => !inactiveSelectedSet.has(it.productId)))}
                      >
                        Gỡ tất cả món tạm ngưng
                      </Button>
                    </div>
                  </Notice>
                )}
                {atMaxMenuItems && (
                  <Notice tone="warning" title={`Đã đạt giới hạn tối đa ${MAX_MENU_ITEMS} món`}>
                    Mỗi thực đơn chỉ chứa tối đa {MAX_MENU_ITEMS} món. Vui lòng bỏ chọn bớt món hiện có trước khi thêm mới.
                  </Notice>
                )}
                {allDisabledWarning && (
                  <Notice tone="info" title="Chưa có món nào đang bật phục vụ">
                    Tất cả món trong thực đơn hiện đang ở trạng thái tạm ẩn. Bạn vẫn có thể lưu nháp, nhưng cần bật tối thiểu 1 món trước khi áp dụng thực đơn.
                  </Notice>
                )}
                <p className={styles.metaText}>
                  Đang chọn <strong>{menuItemDrafts.length}/{MAX_MENU_ITEMS}</strong> món ({menuItemDrafts.filter(it => it.enabled).length} đang bật phục vụ). Bạn có thể sắp xếp thứ tự, bật/tắt hoặc điều chỉnh tên hiển thị và khẩu phần từng món.
                </p>

                <div className={styles.menuMobileTabs}>
                  <Tabs
                    id="supplier-menu-mobile-pane"
                    label="Chuyển vùng chọn món"
                    value={menuMobilePane}
                    onChange={setMenuMobilePane}
                    items={[
                      { key: 'catalog' as const, label: `Danh mục sản phẩm (${activeProducts.length})` },
                      { key: 'selected' as const, label: `Món đã chọn (${menuItemDrafts.length})` },
                    ]}
                  />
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
                                disabled={mutating || isSelected || atMaxMenuItems}
                                onClick={() =>
                                  setMenuItemDrafts(prev =>
                                    prev.length >= MAX_MENU_ITEMS || prev.some(it => it.productId === p.id)
                                      ? prev
                                      : [
                                          ...prev,
                                          {
                                            productId: p.id,
                                            displayName: p.name,
                                            portionDescription: p.unit,
                                            sortOrder: prev.length,
                                            enabled: true,
                                          },
                                        ],
                                  )
                                }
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
                    <strong className={styles.windowTitle}>Món đã chọn ({menuItemDrafts.length})</strong>
                    <div className={styles.menuPickerList}>
                      {menuItemDrafts.length === 0 ? (
                        <Empty title="Chưa chọn món nào cho thực đơn." />
                      ) : (
                        menuItemDrafts.map((entry, idx) => {
                          const prod = productById.get(entry.productId)
                          const isInactive = inactiveSelectedSet.has(entry.productId)
                          return (
                            <div
                              key={entry.productId}
                              className={`${styles.menuSelectedRow} ${isInactive ? styles.menuSelectedRowWarning : ''}`.trim()}
                            >
                              <div className={styles.menuSelectedHeader}>
                                <div className={styles.menuPickerRowCopy}>
                                  <div className={styles.menuPickerRowTitle}>
                                    #{idx + 1} · {prod?.name ?? entry.displayName}
                                  </div>
                                  <div className={styles.menuPickerRowMeta}>
                                    {prod ? `${prod.code} · ${formatProductUnitLabelVi(prod.unit)}` : 'Sản phẩm trong thực đơn'}
                                    {isInactive ? ' · Sản phẩm đang tạm ngưng (cần gỡ trước khi lưu)' : ''}
                                  </div>
                                </div>
                                <div className={styles.actionRow}>
                                  <Button
                                    type="button"
                                    tone="secondary"
                                    size="compact"
                                    autoWidth
                                    disabled={mutating || idx === 0}
                                    aria-label={`Đưa món ${entry.displayName} lên trên`}
                                    onClick={() =>
                                      setMenuItemDrafts(prev => {
                                        if (idx <= 0) return prev
                                        const next = [...prev]
                                        ;[next[idx - 1], next[idx]] = [next[idx], next[idx - 1]]
                                        return next
                                      })
                                    }
                                  >
                                    ↑
                                  </Button>
                                  <Button
                                    type="button"
                                    tone="secondary"
                                    size="compact"
                                    autoWidth
                                    disabled={mutating || idx === menuItemDrafts.length - 1}
                                    aria-label={`Đưa món ${entry.displayName} xuống dưới`}
                                    onClick={() =>
                                      setMenuItemDrafts(prev => {
                                        if (idx >= prev.length - 1) return prev
                                        const next = [...prev]
                                        ;[next[idx], next[idx + 1]] = [next[idx + 1], next[idx]]
                                        return next
                                      })
                                    }
                                  >
                                    ↓
                                  </Button>
                                  <Button
                                    type="button"
                                    tone="danger"
                                    size="compact"
                                    autoWidth
                                    disabled={mutating}
                                    onClick={() => setMenuItemDrafts(prev => prev.filter(it => it.productId !== entry.productId))}
                                  >
                                    Bỏ chọn
                                  </Button>
                                </div>
                              </div>
                              <div className={styles.menuSelectedFields}>
                                <label>
                                  <span className={styles.subtleText}>Tên hiển thị *</span>
                                  <input
                                    type="text"
                                    maxLength={200}
                                    value={entry.displayName}
                                    disabled={mutating}
                                    onChange={e =>
                                      setMenuItemDrafts(prev =>
                                        prev.map((it, i) => (i === idx ? { ...it, displayName: e.target.value } : it)),
                                      )
                                    }
                                  />
                                </label>
                                <label>
                                  <span className={styles.subtleText}>Khẩu phần / mô tả</span>
                                  <input
                                    type="text"
                                    maxLength={4000}
                                    value={entry.portionDescription ?? ''}
                                    disabled={mutating}
                                    placeholder="VD: 1 phần 200g"
                                    onChange={e =>
                                      setMenuItemDrafts(prev =>
                                        prev.map((it, i) => (i === idx ? { ...it, portionDescription: e.target.value } : it)),
                                      )
                                    }
                                  />
                                </label>
                              </div>
                              <div className={styles.menuSelectedControls}>
                                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                                  <input
                                    type="checkbox"
                                    checked={entry.enabled}
                                    disabled={mutating}
                                    onChange={e =>
                                      setMenuItemDrafts(prev =>
                                        prev.map((it, i) => (i === idx ? { ...it, enabled: e.target.checked } : it)),
                                      )
                                    }
                                  />
                                  <span>{entry.enabled ? 'Đang bật phục vụ' : 'Tạm ẩn trên thực đơn'}</span>
                                </label>
                              </div>
                            </div>
                          )
                        })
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

      {/* Direct Commercial Rate Create Modal (BE-02 / V50) */}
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
            title={`Thêm đơn giá thỏa thuận — ${selectedContract.code}`}
            onClose={closeModal}
            busy={mutating}
            dirty={proposeRateDirty}
            footer={
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
                <Button type="submit" form="cc-sup-rate-form" tone="primary" autoWidth busy={mutating} disabled={modalCatalogLoading || modalOfferings.length === 0}>Lưu & áp dụng</Button>
              </div>
            }
          >
            <form id="cc-sup-rate-form" className={styles.formStack} onSubmit={handleProposeRate} noValidate>
              {modalError && (
                <Notice tone="error" title="Không thể lưu đơn giá">
                  <div>{modalError}</div>
                  {rateEditBlockers.length > 0 && (
                    <ul className={styles.blockerList}>
                      {rateEditBlockers.map((b, idx) => (
                        <li key={`${b.entityId ?? idx}-${idx}`}>
                          {b.entityType === 'CRUISE'
                            ? `Chuyến ${b.entityCode ?? ''} (${formatCatalogBlockerStatusVi(b.entityStatus)})`
                            : `Trùng khoảng thời gian hiệu lực (${b.entityCode ?? 'đơn giá đang áp dụng'})`}
                        </li>
                      ))}
                    </ul>
                  )}
                </Notice>
              )}
              <Notice tone="info" title={`Áp dụng trực tiếp · Hiệu lực hợp đồng: ${formatVnDateOnly(selectedContract.validFrom)} → ${formatVnDateOnly(selectedContract.validTo)}`}>
                Đơn giá mới sẽ có hiệu lực áp dụng ngay sau khi lưu (không cần gửi đề xuất phê duyệt). Hoa hồng đã bao gồm trong đơn giá thỏa thuận.
              </Notice>
              {modalCatalogLoading ? (
                <Loading label="Đang tải danh sách dịch vụ…" />
              ) : modalOfferings.length === 0 ? (
                <Notice tone="warning" title="Chưa có dịch vụ đang hoạt động đủ điều kiện">
                  Cần kích hoạt tối thiểu một dịch vụ hoặc hoạt động phù hợp năng lực của đơn vị trước khi thêm đơn giá.
                </Notice>
              ) : (
                <Field htmlFor="rate-off" label="Dịch vụ / hoạt động *" hint="Chỉ hiển thị dịch vụ đang hoạt động phù hợp năng lực của đơn vị.">
                  <select id="rate-off" value={rateOffId} onChange={e => setRateOffId(e.target.value)} disabled={mutating}>
                    <option value="">Chọn dịch vụ hoặc hoạt động</option>
                    {modalOfferings.map(o => (
                      <option key={o.id} value={o.id}>
                        {o.name} ({o.code})
                      </option>
                    ))}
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
                <Field htmlFor="rate-from" label="Hiệu lực từ *"><CleanCoreDateInput id="rate-from" emitSentinels value={rateFrom} onChangeIso={setRateFrom} disabled={mutating} /></Field>
                <Field htmlFor="rate-to" label="Hiệu lực đến *"><CleanCoreDateInput id="rate-to" emitSentinels value={rateTo} onChangeIso={setRateTo} disabled={mutating} /></Field>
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

      {/* Direct Commercial Rate Edit Modal (BE-02 / V50 PATCH) */}
      {modal === 'edit-rate' && selectedContract && editRateTarget && (() => {
        const matchedOff = rateOfferingsLookup.get(editRateTarget.offeringId)
        const offName = editRateTarget.offeringName ?? matchedOff?.name ?? 'Dịch vụ theo hợp đồng'
        const offCode = editRateTarget.offeringCode ?? matchedOff?.code ?? null
        const parsedGross = parseExactVnd(rateVnd)
        const commParsed = parseCommissionPercentInput(rateCommPct)
        const breakdown = parsedGross !== null && commParsed.ok ? computeCommissionBreakdownVnd(parsedGross, commParsed.percent) : null
        const outOfContractRange =
          (Boolean(rateFrom) && isStrictLocalDate(rateFrom) && rateFrom < selectedContract.validFrom)
          || (Boolean(rateTo) && isStrictLocalDate(rateTo) && rateTo > selectedContract.validTo)
          || (Boolean(rateFrom) && Boolean(rateTo) && rateFrom > rateTo)
          || (Boolean(rateTo) && isStrictLocalDate(rateTo) && rateTo < vnToday)
        const editModeKind = resolveRateEditModeKind(editRateTarget)
        const vnTomorrow = addDaysLocalDate(vnToday, 1)

        return (
          <Modal
            title={editModeKind === 'SUPERSEDE' ? `Cập nhật giá mới (kế nhiệm) — ${selectedContract.code}` : `Chỉnh sửa đơn giá — ${selectedContract.code}`}
            description={`${offName}${offCode ? ` (${offCode})` : ''}`}
            onClose={closeModal}
            busy={mutating}
            dirty={editRateDirty}
            footer={
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
                <Button type="submit" form="cc-sup-edit-rate-form" tone="primary" autoWidth busy={mutating} disabled={!editRateDirty}>
                  {editModeKind === 'SUPERSEDE' ? 'Áp dụng giá kế nhiệm' : 'Lưu thay đổi'}
                </Button>
              </div>
            }
          >
            <form id="cc-sup-edit-rate-form" className={styles.formStack} onSubmit={handleEditRate} noValidate>
              {modalError && (
                <Notice tone="error" title="Không thể cập nhật đơn giá">
                  <div>{modalError}</div>
                  {rateEditBlockers.length > 0 && (
                    <ul className={styles.blockerList}>
                      {rateEditBlockers.map((b, idx) => (
                        <li key={`${b.entityId ?? idx}-${idx}`}>
                          {b.entityType === 'CRUISE'
                            ? `Chuyến ${b.entityCode ?? ''} (${formatCatalogBlockerStatusVi(b.entityStatus)}) đang sử dụng đơn giá này`
                            : `Trùng khoảng thời gian hiệu lực (${b.entityCode ?? 'đơn giá đang áp dụng'})`}
                        </li>
                      ))}
                    </ul>
                  )}
                </Notice>
              )}
              <Notice
                tone="info"
                title={editModeKind === 'SUPERSEDE' ? 'Tạo đơn giá kế nhiệm và tự động cắt ngắn đơn giá cũ' : 'Cập nhật trực tiếp đơn giá'}
              >
                {editModeKind === 'SUPERSEDE'
                  ? `Đơn giá gốc (${formatVnDateOnly(editRateTarget.effectiveFrom)} → ${formatVnDateOnly(editRateTarget.effectiveTo)}) sẽ được giữ nguyên lịch sử cho các chuyến đã cam kết. Chọn ngày bắt đầu từ ${formatVnDateOnly(vnTomorrow)} trở đi và ngày kết thúc tối thiểu đến ${formatVnDateOnly(editRateTarget.effectiveTo)} để hệ thống tự động chốt hạn bản cũ và áp dụng giá mới liền mạch.`
                  : 'Đơn giá chưa phát sinh chuyến hoặc đơn đặt chỗ sẽ được cập nhật trực tiếp và áp dụng ngay.'}
              </Notice>
              <div className={styles.formGrid}>
                <Field
                  htmlFor="edit-rate-vnd"
                  label="Đơn giá thỏa thuận (VNĐ) *"
                  hint={parsedGross !== null ? `Hiển thị: ${formatVnd(parsedGross)}` : 'Nhập số nguyên VNĐ không âm.'}
                >
                  <input id="edit-rate-vnd" type="text" value={rateVnd} onChange={e => setRateVnd(e.target.value)} disabled={mutating} placeholder="Ví dụ: 500.000" />
                </Field>
                <Field
                  htmlFor="edit-rate-comm"
                  label="Tỷ lệ hoa hồng (%) *"
                  hint={commParsed.ok ? `Tỷ lệ áp dụng: ${commParsed.percent}% trên đơn giá thỏa thuận.` : 'Nhập từ 0 đến 100 (tối đa 4 chữ số thập phân).'}
                  error={rateCommPct !== '' && !commParsed.ok ? commParsed.message : undefined}
                >
                  <input id="edit-rate-comm" type="text" inputMode="decimal" value={rateCommPct} onChange={e => setRateCommPct(e.target.value)} disabled={mutating} placeholder="Ví dụ: 10" />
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
                <Field htmlFor="edit-rate-from" label="Hiệu lực từ *"><CleanCoreDateInput id="edit-rate-from" emitSentinels value={rateFrom} onChangeIso={setRateFrom} disabled={mutating} /></Field>
                <Field htmlFor="edit-rate-to" label="Hiệu lực đến *"><CleanCoreDateInput id="edit-rate-to" emitSentinels value={rateTo} onChangeIso={setRateTo} disabled={mutating} /></Field>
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

      {/* Propose Team Modal (Batch 5 + GĐ3-P0-01 Successor Version Fix + Contact Name) */}
      {modal === 'team' && (
        <Modal
          title={teamPredecessor ? `Đề xuất phiên bản kế nhiệm — ${teamPredecessor.code} (v${teamPredecessor.version + 1})` : 'Đề xuất đội nhân sự'}
          onClose={closeModal}
          busy={mutating}
          dirty={proposeTeamDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-sup-team-form" tone="primary" autoWidth busy={mutating} disabled={modalCatalogLoading || proposableModalContracts.length === 0}>
                {teamPredecessor ? 'Gửi đề xuất phiên bản mới' : 'Gửi đề xuất'}
              </Button>
            </div>
          }
        >
          <form id="cc-sup-team-form" className={styles.formStack} onSubmit={handleProposeTeam} noValidate>
            {modalError && <Notice tone="error" title="Không thể gửi đề xuất">{modalError}</Notice>}
            {teamPredecessor && (
              <Notice tone="info" title={`Kế nhiệm từ ${teamPredecessor.code} · v${teamPredecessor.version}`}>
                Phiên bản mới sẽ tự động mang số hiệu <strong>v{teamPredecessor.version + 1}</strong> và bắt buộc giữ nguyên mã đội và phân loại đội của phiên bản trước.
              </Notice>
            )}
            {modalCatalogLoading ? (
              <Loading label="Đang tải danh sách hợp đồng…" />
            ) : proposableModalContracts.length === 0 ? (
              <Notice tone="warning" title="Chưa có hợp đồng đủ điều kiện đề xuất">
                Đơn vị hiện chưa có hợp đồng ở trạng thái Bản nháp / Đang hiệu lực còn hạn đến hôm nay ({formatVnDateOnly(vnToday)}).
              </Notice>
            ) : (
              <Field htmlFor="s-team-contract" label="Hợp đồng áp dụng *">
                <select id="s-team-contract" value={teamContractId} onChange={e => setTeamContractId(e.target.value)} disabled={mutating}>
                  <option value="">Chọn hợp đồng còn hạn áp dụng</option>
                  {proposableModalContracts.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.code} ({formatVnDateOnly(c.validFrom)} → {formatVnDateOnly(c.validTo)}) · {formatContractStatusLabel(c)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field htmlFor="s-team-name" label="Tên gói đội *"><input id="s-team-name" type="text" maxLength={200} value={teamName} onChange={e => setTeamName(e.target.value)} disabled={mutating} placeholder="Nhập tên gói đội thuê ngoài" /></Field>
            <div className={styles.formGrid}>
              <Field
                htmlFor="s-team-code"
                label={teamPredecessor ? 'Mã gói đội *' : 'Mã gói đội (tùy chọn)'}
                hint={teamPredecessor ? 'Giữ nguyên mã gói đội gốc theo quy tắc kế nhiệm.' : 'Có thể bỏ trống để hệ thống tự sinh mã.'}
              >
                <input id="s-team-code" type="text" maxLength={60} value={teamCode} onChange={e => setTeamCode(e.target.value)} disabled={mutating || Boolean(teamPredecessor)} placeholder={teamPredecessor ? undefined : 'Để trống để hệ thống tự sinh mã'} />
              </Field>
              <Field
                htmlFor="s-team-type"
                label="Loại đội *"
                hint={teamPredecessor ? 'Giữ nguyên phân loại đội của phiên bản trước.' : undefined}
              >
                <select id="s-team-type" value={teamType} onChange={e => setTeamType(e.target.value as CrewTeamType)} disabled={mutating || Boolean(teamPredecessor)}>
                  {(teamPredecessor
                    ? [teamPredecessor.teamType]
                    : allowedCrewTeamTypes.length > 0
                      ? allowedCrewTeamTypes
                      : (['SHIP_CREW', 'HOUSEKEEPING_CREW'] as const)
                  ).map(tt => (
                    <option key={tt} value={tt}>
                      {TEAM_TYPE_LABELS[tt]}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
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
            <Field htmlFor="s-team-contact" label="Đại diện đội (tùy chọn)">
              <input id="s-team-contact" type="text" maxLength={200} value={teamContact} onChange={e => setTeamContact(e.target.value)} disabled={mutating} placeholder="Ví dụ: Nguyễn Văn B — Đội trưởng" />
            </Field>
          </form>
        </Modal>
      )}

      {modal === 'shore-terms' && shoreOffTarget && (
        <Modal
          title={`Điều kiện hoạt động bờ — ${shoreOffTarget.name}`}
          onClose={closeModal}
          busy={mutating}
          protectChanges={canEditShoreTerms}
          dirty={canEditShoreTerms && shoreTermsDirty}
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
          {shoreLoading ? (
            <Loading label="Đang tải điều kiện hoạt động bờ…" />
          ) : (
            <form id="cc-shore-terms-form" className={styles.formStack} onSubmit={handleSaveShoreTerms} noValidate>
              {modalError && <Notice tone="error" title="Không thể lưu điều kiện">{modalError}</Notice>}
              {!canEditShoreTerms ? (
                <Notice tone="info" title="Chế độ chỉ xem">
                  Hoạt động này đã ngừng áp dụng nên không thể chỉnh sửa điều kiện hoạt động bờ.
                </Notice>
              ) : (
                <Notice tone="info" title="Cấu hình điều kiện tổ chức hoạt động bờ">
                  Bạn có thể cập nhật đầy đủ thời lượng, sức chứa xác nhận, kỳ hiệu lực, các khung ngày giờ sẵn sàng (Giờ VN 24h) và người xác nhận bên ngoài cho hoạt động bờ này.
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
                  <CleanCoreDateInput id="shore-eff-from" emitSentinels value={shoreEffFrom} onChangeIso={setShoreEffFrom} disabled={mutating || !canEditShoreTerms} />
                </Field>
                <Field htmlFor="shore-eff-to" label="Hiệu lực đến">
                  <CleanCoreDateInput id="shore-eff-to" emitSentinels value={shoreEffTo} onChangeIso={setShoreEffTo} disabled={mutating || !canEditShoreTerms} />
                </Field>
              </div>
              <div className={styles.stack} style={{ gap: 8 }}>
                <div className={styles.actionRow} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>Khung ngày giờ sẵn sàng (Giờ VN 24h)</strong>
                  {canEditShoreTerms && (
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={mutating}
                      onClick={() =>
                        setShoreWindows(prev => [
                          ...prev,
                          { startWall: `${shoreEffFrom || vnToday}T08:00`, endWall: `${shoreEffFrom || vnToday}T17:00` },
                        ])
                      }
                    >
                      Thêm khung giờ
                    </Button>
                  )}
                </div>
                {shoreWindows.length === 0 ? (
                  <p className={styles.subtleText} style={{ margin: 0 }}>Chưa khai báo khung ngày giờ sẵn sàng chung (hệ thống sẽ yêu cầu xác nhận riêng theo từng chuyến nếu không phủ giờ dừng bờ).</p>
                ) : (
                  shoreWindows.map((win, idx) => (
                    <div key={idx} className={styles.shoreWindowCard}>
                      {win.legacyNote && (
                        <Notice tone="warning" title={`Khung giờ #${idx + 1} cần chuẩn hóa ngày giờ`}>
                          {win.legacyNote}
                        </Notice>
                      )}
                      <div className={styles.formGrid}>
                        <DateTime24Field
                          id={`shore-win-start-${idx}`}
                          label={`Bắt đầu #${idx + 1} (Giờ VN) *`}
                          value={win.startWall}
                          disabled={mutating || !canEditShoreTerms}
                          onChange={next =>
                            setShoreWindows(prev =>
                              prev.map((w, i) => (i === idx ? { ...w, startWall: next, legacyNote: undefined } : w)),
                            )
                          }
                        />
                        <DateTime24Field
                          id={`shore-win-end-${idx}`}
                          label={`Kết thúc #${idx + 1} (Giờ VN) *`}
                          value={win.endWall}
                          disabled={mutating || !canEditShoreTerms}
                          onChange={next =>
                            setShoreWindows(prev =>
                              prev.map((w, i) => (i === idx ? { ...w, endWall: next, legacyNote: undefined } : w)),
                            )
                          }
                        />
                      </div>
                      {canEditShoreTerms && (
                        <div className={styles.actionRow}>
                          <Button
                            type="button"
                            tone="danger"
                            size="compact"
                            autoWidth
                            disabled={mutating}
                            onClick={() => setShoreWindows(prev => prev.filter((_, i) => i !== idx))}
                          >
                            Xóa khung #{idx + 1}
                          </Button>
                        </div>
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
          )}
        </Modal>
      )}

      {/* Edit Offering Modal (S2-11 + GĐ3-P0-09 Description Preservation + Dirty Guard) */}
      {modal === 'edit-offering' && editOfferingTarget && (
        <Modal
          title={`Chỉnh sửa dịch vụ / hoạt động — ${editOfferingTarget.code}`}
          onClose={closeModal}
          busy={mutating}
          dirty={editOfferingDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-sup-edit-offering-form" tone="primary" autoWidth busy={mutating} disabled={!editOfferingDirty}>Lưu thay đổi</Button>
            </div>
          }
        >
          <form id="cc-sup-edit-offering-form" className={styles.formStack} onSubmit={handleEditOffering} noValidate>
            {modalError && <Notice tone="error" title="Không thể cập nhật">{modalError}</Notice>}
            <Field htmlFor="edit-off-name" label="Tên *">
              <input id="edit-off-name" type="text" maxLength={200} value={offName} onChange={e => setOffName(e.target.value)} disabled={mutating} />
            </Field>
            <Field htmlFor="edit-off-desc" label="Mô tả chi tiết (tùy chọn)">
              <textarea id="edit-off-desc" rows={3} maxLength={10000} value={offDescription} onChange={e => setOffDescription(e.target.value)} disabled={mutating} placeholder="Mô tả dịch vụ/hoạt động, phạm vi phục vụ hoặc lưu ý…" />
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="edit-off-kind" label="Phân loại *">
                <select id="edit-off-kind" value={offKind} onChange={e => { const k = e.target.value as OfferingKind; setOffKind(k); if (k === 'SERVICE') setOffLoc('ONBOARD') }} disabled={mutating}>
                  <option value="SERVICE">
                    Dịch vụ{ownCaps.length > 0 && !isOfferingAllowedByCapabilities('SERVICE', 'ONBOARD', ownCaps) ? ' (Chưa cấp năng lực)' : ''}
                  </option>
                  <option value="ACTIVITY">
                    Hoạt động{ownCaps.length > 0 && !isOfferingAllowedByCapabilities('ACTIVITY', 'ONBOARD', ownCaps) && !isOfferingAllowedByCapabilities('ACTIVITY', 'ONSHORE', ownCaps) ? ' (Chưa cấp năng lực)' : ''}
                  </option>
                </select>
              </Field>
              <Field htmlFor="edit-off-loc" label="Địa điểm *">
                <select id="edit-off-loc" value={offLoc} onChange={e => setOffLoc(e.target.value as OfferingLocationType)} disabled={mutating}>
                  <option value="ONBOARD">
                    Trên tàu{ownCaps.length > 0 && !isOfferingAllowedByCapabilities(offKind, 'ONBOARD', ownCaps) ? ' (Chưa cấp năng lực)' : ''}
                  </option>
                  {offKind === 'ACTIVITY' && (
                    <option value="ONSHORE">
                      Trên bờ{ownCaps.length > 0 && !isOfferingAllowedByCapabilities('ACTIVITY', 'ONSHORE', ownCaps) ? ' (Chưa cấp năng lực)' : ''}
                    </option>
                  )}
                </select>
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="edit-off-cap" label="Sức chứa (khách)"><input id="edit-off-cap" type="number" min={1} max={10000} value={offCap} onChange={e => setOffCap(e.target.value)} disabled={mutating} /></Field>
              <Field htmlFor="edit-off-dur" label="Thời lượng (phút)"><input id="edit-off-dur" type="number" min={1} max={1440} value={offDuration} onChange={e => setOffDuration(e.target.value)} disabled={mutating} /></Field>
            </div>
            <label className={styles.checkCard}>
              <input type="checkbox" checked={offRes} onChange={e => setOffRes(e.target.checked)} disabled={mutating} />
              <span>Yêu cầu đặt chỗ trước</span>
            </label>
          </form>
        </Modal>
      )}

      {/* Confirm Offering Activate / Retire Modal (S2-12 + GĐ3-P0-06 Blockers Display) */}
      {modal === 'confirm-offering-transition' && offeringTransitionTarget && (
        <Modal
          title={offeringTransitionTarget.action === 'activate' ? 'Xác nhận kích hoạt dịch vụ / hoạt động' : 'Xác nhận ngừng áp dụng dịch vụ / hoạt động'}
          onClose={closeModal}
          busy={mutating}
          protectChanges={false}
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
            {modalError && (
              <Notice tone="error" title="Không thể cập nhật trạng thái">
                <div>{modalError}</div>
                {offeringTransitionBlockers.length > 0 && (
                  <ul className={styles.blockerList}>
                    {offeringTransitionBlockers.map(b => (
                      <li key={`${b.entityType}-${b.entityId}`}>
                        Chuyến <strong>{b.entityCode}</strong> ({formatCatalogBlockerStatusVi(b.entityStatus)})
                      </li>
                    ))}
                  </ul>
                )}
              </Notice>
            )}
            <p style={{ margin: 0 }}>
              {offeringTransitionTarget.action === 'activate'
                ? <>Sau khi kích hoạt <strong>{offeringTransitionTarget.offering.name}</strong> ({offeringTransitionTarget.offering.code}), bạn sẽ không thể chỉnh sửa cấu trúc gốc hoặc địa điểm bờ của mục này.</>
                : <>Ngừng áp dụng <strong>{offeringTransitionTarget.offering.name}</strong> ({offeringTransitionTarget.offering.code}) sẽ khóa không cho gán vào các chuyến mới và không thể khôi phục lại. Lưu ý cần ngừng thực đơn đang hoạt động gắn với dịch vụ này trước (nếu có).</>}
            </p>
          </div>
        </Modal>
      )}

      {/* Edit Product Modal (S2-11 + GĐ3-P0-09 Description Preservation + Dirty Guard) */}
      {modal === 'edit-product' && editProductTarget && (
        <Modal
          title={`Chỉnh sửa sản phẩm / món — ${editProductTarget.code}`}
          onClose={closeModal}
          busy={mutating}
          dirty={editProductDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-sup-edit-prod-form" tone="primary" autoWidth busy={mutating} disabled={!editProductDirty}>Lưu thay đổi</Button>
            </div>
          }
        >
          <form id="cc-sup-edit-prod-form" className={styles.formStack} onSubmit={handleEditProduct} noValidate>
            {modalError && <Notice tone="error" title="Không thể cập nhật">{modalError}</Notice>}
            <Field htmlFor="edit-prod-name" label="Tên sản phẩm / món *">
              <input id="edit-prod-name" type="text" maxLength={200} value={prodName} onChange={e => setProdName(e.target.value)} disabled={mutating} />
            </Field>
            <Field htmlFor="edit-prod-unit" label="Đơn vị tính *">
              <input id="edit-prod-unit" list="cc-prod-unit-suggestions" type="text" maxLength={60} value={prodUnit} onChange={e => setProdUnit(e.target.value)} disabled={mutating} />
            </Field>
            <Field htmlFor="edit-prod-desc" label="Mô tả chi tiết (tùy chọn)">
              <textarea id="edit-prod-desc" rows={3} maxLength={10000} value={prodDescription} onChange={e => setProdDescription(e.target.value)} disabled={mutating} placeholder="Thành phần, định lượng chuẩn hoặc lưu ý dị ứng…" />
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

      {/* Edit Menu Modal (S2-11 + Dirty Guard) */}
      {modal === 'edit-menu' && editMenuTarget && (
        <Modal
          title={`Chỉnh sửa thực đơn — ${editMenuTarget.name}`}
          onClose={closeModal}
          busy={mutating}
          dirty={editMenuDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-sup-edit-menu-form" tone="primary" autoWidth busy={mutating} disabled={!editMenuDirty}>Lưu thay đổi</Button>
            </div>
          }
        >
          <form id="cc-sup-edit-menu-form" className={styles.formStack} onSubmit={handleEditMenu} noValidate>
            {modalError && <Notice tone="error" title="Không thể cập nhật thực đơn">{modalError}</Notice>}
            <Field htmlFor="edit-menu-name" label="Tên thực đơn *">
              <input id="edit-menu-name" type="text" maxLength={200} value={menuName} onChange={e => setMenuName(e.target.value)} disabled={mutating} />
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="edit-menu-from" label="Hiệu lực từ *"><CleanCoreDateInput id="edit-menu-from" emitSentinels value={menuFrom} onChangeIso={setMenuFrom} disabled={mutating} /></Field>
              <Field htmlFor="edit-menu-to" label="Hiệu lực đến *"><CleanCoreDateInput id="edit-menu-to" emitSentinels value={menuTo} onChangeIso={setMenuTo} disabled={mutating} /></Field>
            </div>
          </form>
        </Modal>
      )}

      {/* Confirm Menu Publish / Retire Modal (S2-12 + GĐ3-P0-05 Current-Date & Replacement Guard) */}
      {modal === 'confirm-menu-transition' && menuTransitionTarget && (() => {
        const isPublish = menuTransitionTarget.action === 'publish'
        const targetMenu = menuTransitionTarget.menu
        const menuOutsideToday = isPublish && (targetMenu.effectiveFrom > vnToday || targetMenu.effectiveTo < vnToday)
        return (
          <Modal
            title={isPublish ? 'Xác nhận áp dụng thực đơn' : 'Xác nhận ngừng áp dụng thực đơn'}
            onClose={closeModal}
            busy={mutating}
            protectChanges={false}
            footer={
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
                <Button
                  type="button"
                  tone={isPublish ? 'primary' : 'danger'}
                  autoWidth
                  busy={mutating}
                  disabled={menuOutsideToday}
                  onClick={() => void handleConfirmMenuTransition()}
                >
                  {isPublish ? 'Xác nhận áp dụng' : 'Xác nhận ngừng áp dụng'}
                </Button>
              </div>
            }
          >
            <div className={styles.stack}>
              {modalError && <Notice tone="error" title="Không thể thực hiện">{modalError}</Notice>}
              {menuOutsideToday && (
                <Notice tone="warning" title="Kỳ hiệu lực chưa bao gồm ngày hôm nay">
                  Thực đơn có kỳ hiệu lực <strong>{formatVnDateOnly(targetMenu.effectiveFrom)} → {formatVnDateOnly(targetMenu.effectiveTo)}</strong> không bao gồm hôm nay ({formatVnDateOnly(vnToday)}). Hãy điều chỉnh kỳ hiệu lực trong <strong>Sửa thông tin</strong> trước khi áp dụng.
                </Notice>
              )}
              <p style={{ margin: 0 }}>
                {isPublish
                  ? <>Áp dụng thực đơn <strong>{targetMenu.name}</strong> ({formatVnDateOnly(targetMenu.effectiveFrom)} → {formatVnDateOnly(targetMenu.effectiveTo)}) sẽ khóa danh sách món của phiên bản này và <strong>tự động chuyển thực đơn đang áp dụng trước đó</strong> của cùng dịch vụ sang Ngừng áp dụng.</>
                  : <>Ngừng áp dụng thực đơn <strong>{targetMenu.name}</strong>? Thao tác này không thể hoàn tác.</>}
              </p>
              {isPublish && !menuOutsideToday && (
                <Notice tone="info" title="Điều kiện áp dụng thực đơn">
                  Hệ thống yêu cầu dịch vụ áp dụng đang hoạt động, đã có đơn giá được duyệt trên hợp đồng đang hiệu lực phủ trọn kỳ thực đơn, và thực đơn có tối thiểu 1 món đang bật thuộc sản phẩm Đang hoạt động.
                </Notice>
              )}
            </div>
          </Modal>
        )
      })()}

      {/* Create Shore Confirmation Modal (S3-07 + GĐ3-P0-03 Strict Shore Window & Port Match) */}
      {modal === 'shore-confirm-create' && shoreConfirmCruise && (() => {
        const selectedStop = shoreConfirmCruise.stops.find(st => st.cruisePortId === shoreConfirmStopId) ?? null
        const stopShoreEligible = Boolean(
          selectedStop
            && selectedStop.shoreAccessApplicable
            && selectedStop.earliestDisembarkAt
            && selectedStop.allAboardDeadlineAt,
        )
        const matchingPortOfferings = selectedStop
          ? shoreConfirmCruise.ownOfferings.filter(o => o.portId === selectedStop.portId)
          : []
        const selectedShoreOff = matchingPortOfferings.find(o => o.offeringId === shoreConfirmOfferingId) ?? null
        return (
        <Modal
          title={`Xác nhận lịch hoạt động bờ — ${shoreConfirmCruise.cruiseCode}`}
          onClose={closeModal}
          busy={mutating}
          dirty={shoreConfirmCreateDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button
                type="submit"
                form="cc-sup-shore-confirm-form"
                tone="primary"
                autoWidth
                busy={mutating}
                disabled={!stopShoreEligible || matchingPortOfferings.length === 0}
              >
                Xác nhận lịch bờ
              </Button>
            </div>
          }
        >
          <form id="cc-sup-shore-confirm-form" className={styles.formStack} onSubmit={handleCreateShoreConfirmation} noValidate>
            {modalError && <Notice tone="error" title="Không thể xác nhận lịch bờ">{modalError}</Notice>}
            <Field htmlFor="sc-stop" label="Điểm dừng trên hải trình *">
              <select
                id="sc-stop"
                value={shoreConfirmStopId}
                onChange={e => {
                  const nextStopId = e.target.value
                  setShoreConfirmStopId(nextStopId)
                  const nextStop = shoreConfirmCruise.stops.find(st => st.cruisePortId === nextStopId)
                  if (nextStop) {
                    const matchedOffs = shoreConfirmCruise.ownOfferings.filter(o => o.portId === nextStop.portId)
                    if (matchedOffs.length > 0) {
                      if (!matchedOffs.some(o => o.offeringId === shoreConfirmOfferingId)) {
                        setShoreConfirmOfferingId(matchedOffs[0].offeringId)
                        if (matchedOffs[0].capacity) setShoreConfirmCap(String(matchedOffs[0].capacity))
                      }
                    } else {
                      setShoreConfirmOfferingId('')
                    }
                  }
                }}
                disabled={mutating}
              >
                <option value="">Chọn điểm dừng</option>
                {shoreConfirmCruise.stops.map(st => {
                  const eligible = Boolean(st.shoreAccessApplicable && st.earliestDisembarkAt && st.allAboardDeadlineAt)
                  return (
                    <option key={st.cruisePortId} value={st.cruisePortId} disabled={!eligible}>
                      Chặng #{st.seq}: {st.portName} ({st.portCode}) · {formatVnDateTime24(st.arrivalAt)} → {formatVnDateTime24(st.departureAt)}
                      {!eligible ? ' [Chưa mở cửa sổ xuống bờ]' : ''}
                    </option>
                  )
                })}
              </select>
            </Field>
            {selectedStop && (
              stopShoreEligible ? (
                <div className={styles.shoreWindowCard}>
                  <span className={styles.metaText}>
                    Cửa sổ xuống bờ tại <strong>{selectedStop.portName}</strong>:{' '}
                    <strong>{formatVnDateTime24(selectedStop.earliestDisembarkAt)} → {formatVnDateTime24(selectedStop.allAboardDeadlineAt)}</strong>
                  </span>
                  <span className={styles.subtleText}>
                    Khung tàu đậu: {formatVnDateTime24(selectedStop.arrivalAt)} → {formatVnDateTime24(selectedStop.departureAt)}
                  </span>
                  <div className={styles.actionRow}>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={mutating}
                      onClick={() => {
                        const startWall = isoToVnWallDateTime(selectedStop.earliestDisembarkAt)
                        const endWall = isoToVnWallDateTime(selectedStop.allAboardDeadlineAt)
                        if (startWall) setShoreConfirmStartsAt(startWall)
                        if (endWall) setShoreConfirmEndsAt(endWall)
                      }}
                    >
                      Điền theo cửa sổ xuống bờ
                    </Button>
                  </div>
                </div>
              ) : (
                <Notice tone="warning" title="Điểm dừng chưa mở cửa sổ xuống bờ">
                  Điểm dừng <strong>{selectedStop.portName}</strong> chưa bật quyền lên bờ hoặc chưa có mốc giờ xuống/lên tàu hợp lệ nên không thể xác nhận hoạt động bờ.
                </Notice>
              )
            )}
            {selectedStop && matchingPortOfferings.length === 0 ? (
              <Notice tone="warning" title="Chưa có hoạt động bờ khớp cảng">
                Đơn vị của bạn chưa có hoạt động bờ đang hoạt động gắn với điểm đến thuộc cảng <strong>{selectedStop.portName}</strong>.
              </Notice>
            ) : (
              <Field
                htmlFor="sc-offering"
                label="Hoạt động bờ của đơn vị *"
                hint={
                  selectedStop && matchingPortOfferings.length > 0
                    ? `Đang hiển thị ${matchingPortOfferings.length} hoạt động bờ gắn tại cảng ${selectedStop.portName}.`
                    : undefined
                }
              >
                <select
                  id="sc-offering"
                  value={shoreConfirmOfferingId}
                  onChange={e => {
                    const nextOffId = e.target.value
                    setShoreConfirmOfferingId(nextOffId)
                    const found = matchingPortOfferings.find(o => o.offeringId === nextOffId)
                    if (found?.capacity) setShoreConfirmCap(String(found.capacity))
                  }}
                  disabled={mutating || !stopShoreEligible}
                >
                  <option value="">Chọn hoạt động bờ</option>
                  {matchingPortOfferings.map(o => (
                    <option key={o.offeringId} value={o.offeringId}>
                      {o.offeringName} ({o.offeringCode}){o.capacity ? ` · Tối đa ${o.capacity} khách` : ''}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <DateTime24Field id="sc-start" label="Bắt đầu xác nhận (Giờ VN) *" value={shoreConfirmStartsAt} onChange={setShoreConfirmStartsAt} disabled={mutating || !stopShoreEligible} required />
            <DateTime24Field id="sc-end" label="Kết thúc xác nhận (Giờ VN) *" value={shoreConfirmEndsAt} onChange={setShoreConfirmEndsAt} disabled={mutating || !stopShoreEligible} required />
            <div className={styles.formGrid}>
              <Field
                htmlFor="sc-cap"
                label="Sức chứa xác nhận (khách) *"
                hint={selectedShoreOff?.capacity ? `Tối đa ${selectedShoreOff.capacity} khách theo khai báo hoạt động.` : undefined}
              >
                <input
                  id="sc-cap"
                  type="number"
                  min={1}
                  max={selectedShoreOff?.capacity ?? undefined}
                  value={shoreConfirmCap}
                  onChange={e => setShoreConfirmCap(e.target.value)}
                  disabled={mutating || !stopShoreEligible}
                />
              </Field>
              <Field htmlFor="sc-ref" label="Mã / biên bản tham chiếu">
                <input id="sc-ref" type="text" maxLength={500} value={shoreConfirmRef} onChange={e => setShoreConfirmRef(e.target.value)} disabled={mutating || !stopShoreEligible} />
              </Field>
            </div>
          </form>
        </Modal>
        )
      })()}

      {/* Read-only Offering Detail Modal (GĐ3-R2-P0-02) */}
      {modal === 'offering-detail' && detailOfferingTarget && (
        <Modal
          title={`Chi tiết dịch vụ / hoạt động — ${detailOfferingTarget.code}`}
          onClose={closeModal}
          protectChanges={false}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="primary" autoWidth data-overlay-dismiss onClick={closeModal}>
                Đóng
              </Button>
            </div>
          }
        >
          <div className={styles.stack}>
            <div className={styles.actionRow}>
              <EntityIdentity name={detailOfferingTarget.name} code={detailOfferingTarget.code} />
              <Badge
                label={formatCatalogStatusLabel(detailOfferingTarget.status)}
                tone={detailOfferingTarget.status === 'ACTIVE' ? 'success' : 'neutral'}
              />
            </div>
            <div className={styles.confirmBox}>
              <div>
                <span className={styles.confirmLabel}>Phân loại</span>
                <strong>{detailOfferingTarget.kind === 'SERVICE' ? 'Dịch vụ' : 'Hoạt động'}</strong>
              </div>
              <div>
                <span className={styles.confirmLabel}>Địa điểm</span>
                <strong>{detailOfferingTarget.locationType === 'ONBOARD' ? 'Trên tàu' : 'Trên bờ'}</strong>
              </div>
              <div>
                <span className={styles.confirmLabel}>Sức chứa</span>
                <strong>{detailOfferingTarget.capacity !== null ? `${detailOfferingTarget.capacity} khách` : 'Không giới hạn'}</strong>
              </div>
              <div>
                <span className={styles.confirmLabel}>Thời lượng</span>
                <strong>{detailOfferingTarget.durationMinutes !== null ? formatDurationHmVi(detailOfferingTarget.durationMinutes) : 'Không cố định'}</strong>
              </div>
              <div>
                <span className={styles.confirmLabel}>Đặt chỗ trước</span>
                <strong>{detailOfferingTarget.requiresReservation ? 'Bắt buộc đặt trước' : 'Không bắt buộc'}</strong>
              </div>
            </div>
            <div>
              <strong style={{ display: 'block', marginBottom: 4 }}>Mô tả chi tiết</strong>
              <p className={styles.metaText} style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                {detailOfferingTarget.description?.trim() ? detailOfferingTarget.description : 'Chưa cập nhật mô tả.'}
              </p>
            </div>
            <p className={styles.subtleText} style={{ margin: 0 }}>
              Bước tiếp theo: {formatOfferingNextStep(detailOfferingTarget)}
            </p>
          </div>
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
