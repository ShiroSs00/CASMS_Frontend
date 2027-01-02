import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import {
  ActionOverflowMenu,
  Badge,
  Button,
  DataTable,
  Empty,
  EntityIdentity,
  Field,
  Icon,
  ListFilters,
  ListFooter,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
  ReferencePicker,
  Tabs,
  useUnsavedFormGuard,
  type OverflowMenuItem,
  type ReferencePickerOption,
} from '@/shared/ui'
import { CleanCoreApiError, type CleanCoreOperationalBlocker } from '@/shared/api/clean-core-errors'
import { getCleanCoreServerNowMs } from '@/shared/api/clean-core-session'
import { isCleanCoreUuid } from '@/shared/lib/clean-core-date-input'
import { formatDeckCodeOrFallback, formatModelCabinCodeVi } from '@/shared/lib/clean-core-labels'
import { copyTextToClipboard } from '@/shared/lib/copy-to-clipboard'
import { DateTime24Field } from '@/shared/components/DateTime24Field'
import { SHIP_TIME_ZONE, wallTimeToInstant } from '@/shared/lib/journey-time'
import {
  applyShipModelCutover,
  cancelShipMaintenanceBlock,
  createShip,
  createShipCabin,
  createShipMaintenanceBlock,
  decommissionShip,
  dryRunShipModelCutover,
  FLEET_AREA_TYPE_LABELS,
  FLEET_DEVICE_STATUS_LABELS,
  FLEET_SHIP_STATUS_LABELS,
  FLEET_STANDARD_ELIGIBILITY_LABELS,
  formatPosDeviceTypeVi,
  formatShipModelCodeVi,
  formatShipSpeedSourceLabel,
  getDevicePlacement,
  getModelVersion,
  getShip,
  getShipAreaDetail,
  getShipModelBinding,
  getShipModelDetail,
  listAllFleetPages,
  listCabinTypes,
  listDevicePlacementHistory,
  listModelCabinCandidates,
  listModelVersions,
  listPosDeviceTypes,
  listShipAreas,
  listShipCabins,
  listShipDecks,
  listShipDevices,
  listShipMaintenanceBlocks,
  listShipManagerHistory,
  listShipModelBindings,
  listShipModels,
  listShipOfferingPlacements,
  listShips,
  moveShipDevice,
  patchShip,
  patchShipArea,
  patchShipCabin,
  patchShipDeviceStatus,
  patchShipPlanningSpeed,
  provisionPosDeviceCredential,
  reassignShipManager,
  registerShipDevice,
  revokePosDeviceCredential,
  getPosDeviceOfferingScope,
  setPosDeviceOfferingScope,
  validateShipSpeedInput,
  type FleetArea,
  type FleetAreaDetail,
  type FleetAreaStatus,
  type FleetCabinType,
  type FleetDevice,
  type FleetDevicePosition,
  type FleetDeviceStatus,
  type FleetDeviceTypeReference,
  type FleetMaintenanceBlock,
  type FleetMaintenanceScope,
  type FleetManagerAssignment,
  type FleetModel,
  type FleetModelCabinCandidate,
  type FleetModelDeck,
  type FleetModelDetail,
  type FleetModelVersion,
  type FleetOfferingLocation,
  type FleetPage,
  type FleetShip,
  type FleetShipCabin,
  type FleetShipModelBinding,
  type PosDeviceCredentialView,
  type ShipModelBindingHistoryEntry,
  type ShipModelCutoverDryRun,
} from './fleet-api'
import type { ModelViewerRenderer } from './ShipModelsPage'
import {
  filterShipAreasForDisplay,
  formatMaintenanceBlockerStatusVi,
  formatRegistrationCountryLabel,
  loadAllShipAreasCanonical,
  reconcileDevicePlacementAreas,
  reconcilePosScopeSelection,
  sanitizeCutoverBlockerDetail,
} from './fleet-stage2-helpers'
import styles from './FleetWorkspace.module.css'

const DEVICES_TABLE_PAGE_SIZE = 20
const DEVICE_PLACEMENT_FETCH_CONCURRENCY = 6

async function fetchVisibleDevicePlacementsBounded(
  shipId: string,
  devices: readonly FleetDevice[],
  signal: AbortSignal,
): Promise<Map<string, { readonly ok: true; readonly shipAreaId: string } | { readonly ok: false }>> {
  const placed = devices.filter(item => Boolean(item.currentPlacementId))
  const out = new Map<string, { readonly ok: true; readonly shipAreaId: string } | { readonly ok: false }>()
  for (let i = 0; i < placed.length; i += DEVICE_PLACEMENT_FETCH_CONCURRENCY) {
    if (signal.aborted) break
    const batch = placed.slice(i, i + DEVICE_PLACEMENT_FETCH_CONCURRENCY)
    const settled = await Promise.allSettled(
      batch.map(item =>
        getDevicePlacement({ shipId, placementId: item.currentPlacementId!, signal })
          .then(pos => ({ id: item.id, shipAreaId: pos.shipAreaId })),
      ),
    )
    if (signal.aborted) break
    for (let j = 0; j < batch.length; j += 1) {
      const dev = batch[j]
      const res = settled[j]
      if (res.status === 'fulfilled') {
        out.set(dev.id, { ok: true, shipAreaId: res.value.shipAreaId })
      } else if (!(res.reason instanceof CleanCoreApiError && res.reason.kind === 'abort')) {
        out.set(dev.id, { ok: false })
      }
    }
  }
  return out
}

type ShipTab = 'overview' | 'cabins' | 'areas' | 'devices' | 'maintenance' | 'inspections'

export type ShipInspectionCruiseOption = {
  id: string
  code: string
  title: string
  shipId: string
  status: string
  departureAt: string
}

export type ShipInspectionChecklistItem = {
  id: string
  itemCode: string
  label: string
  mandatory: boolean
  passed: boolean
  evidenceNote: string | null
  checkedAt: string | null
}

export type ShipInspectionRecord = {
  id: string
  cruiseId: string
  shipId: string
  status: string
  departureReady: boolean
  checklistTemplateId: string | null
  t3Policy: string | null
  dueStatus: string | null
  items: readonly ShipInspectionChecklistItem[]
}

export type ShipInspectionPort = {
  listCruisesForShip: (shipId: string, signal?: AbortSignal) => Promise<readonly ShipInspectionCruiseOption[]>
  getInspection: (cruiseId: string, signal?: AbortSignal) => Promise<ShipInspectionRecord>
  upsertItem: (params: {
    cruiseId: string
    itemCode: string
    label: string
    mandatory: boolean
    passed: boolean
    evidenceNote?: string | null
    signal?: AbortSignal
  }) => Promise<ShipInspectionRecord>
}
type ResourceStatus = 'idle' | 'loaded' | 'error' | 'forbidden'
type ShipDetailSlice = {
  shipId: string
  requestKey: string
  ship: FleetShip | null
  shipStatus: ResourceStatus
  shipError: string | null
  decks: readonly FleetModelDeck[]
  decksStatus: ResourceStatus
  decksError: string | null
  areas: readonly FleetArea[]
  areasTotal: number | null
  areasStatus: ResourceStatus
  areasError: string | null
  allUnfilteredAreas: readonly FleetArea[]
  areasComplete: boolean
  areasPartialError: string | null
  cabins: readonly FleetShipCabin[]
  cabinTypes: readonly FleetCabinType[]
  modelCabinCandidates: readonly FleetModelCabinCandidate[]
  candidatesStatus: ResourceStatus
  candidatesError: string | null
  posDeviceTypes: readonly FleetDeviceTypeReference[]
  devices: readonly FleetDevice[]
  devicesTotal: number | null
  devicesStatus: ResourceStatus
  devicesError: string | null
  devicesPartialError: string | null
  deviceAreaById: Record<string, string>
  managerHistory: readonly FleetManagerAssignment[]
  maintenanceBlocks: readonly FleetMaintenanceBlock[]
  maintenanceStatus: ResourceStatus
  maintenanceError: string | null
  modelBinding: FleetShipModelBinding | null
  bindingStatus: ResourceStatus
  bindingError: string | null
  bindingMismatch: boolean
}

const EMPTY_DETAIL_SLICE: ShipDetailSlice = {
  shipId: '',
  requestKey: '',
  ship: null,
  shipStatus: 'idle',
  shipError: null,
  decks: [],
  decksStatus: 'idle',
  decksError: null,
  areas: [],
  areasTotal: null,
  areasStatus: 'idle',
  areasError: null,
  allUnfilteredAreas: [],
  areasComplete: false,
  areasPartialError: null,
  cabins: [],
  cabinTypes: [],
  modelCabinCandidates: [],
  candidatesStatus: 'idle',
  candidatesError: null,
  posDeviceTypes: [],
  devices: [],
  devicesTotal: null,
  devicesStatus: 'idle',
  devicesError: null,
  devicesPartialError: null,
  deviceAreaById: {},
  managerHistory: [],
  maintenanceBlocks: [],
  maintenanceStatus: 'idle',
  maintenanceError: null,
  modelBinding: null,
  bindingStatus: 'idle',
  bindingError: null,
  bindingMismatch: false,
}

export type CandidatePickerRenderer = (props: {
  selectedId: string | null
  onSelect: (candidate: { id: string; username: string }) => void
}) => ReactNode

function formatInstantVietnam(iso: string): string {
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) return iso
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SHIP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const get = (t: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === t)?.value ?? ''
  const hh = get('hour') === '24' ? '00' : get('hour')
  return `${hh}:${get('minute')} ${get('day')}/${get('month')}/${get('year')}`
}

function registrationLabel(value: string | null | undefined) {
  return !value?.trim() || /^CHUA-DANG-KY(?:-|$)/i.test(value.trim()) ? 'Chưa cập nhật' : value
}

// The current paginated endpoint supports q only. Never filter just the visible page.
async function loadFleetList(q: string, page: number, status: string, signal: AbortSignal): Promise<FleetPage<FleetShip>> {
  if (!status) return listShips({ q, page, size: 20, signal })
  const matches: FleetShip[] = []
  const seen = new Set<string>()
  let expected: number | undefined
  for (let index = 0; ; index++) {
    signal.throwIfAborted()
    const batch = await listShips({ q, page: index, size: 100, signal })
    expected ??= batch.total
    if (batch.total !== expected || batch.page !== index || (!batch.items.length && seen.size < expected)) {
      throw new Error('Fleet list changed')
    }
    for (const ship of batch.items) {
      if (seen.has(ship.id)) throw new Error('Duplicate ship')
      seen.add(ship.id)
      if (ship.status === status) matches.push(ship)
    }
    if (seen.size >= expected) break
  }
  return { items: matches.slice(page * 20, page * 20 + 20), total: matches.length, page, size: 20 }
}

function shipStatusTone(status: FleetShip['status']): 'success' | 'warning' | 'neutral' {
  if (status === 'ACTIVE') return 'success'
  if (status === 'MAINTENANCE') return 'warning'
  return 'neutral'
}

const VALID_SHIP_TABS: readonly ShipTab[] = ['overview', 'cabins', 'areas', 'devices', 'maintenance', 'inspections']

function formatInspectionDueStatusVi(dueStatus: string | null | undefined): { label: string; tone: 'success' | 'warning' | 'error' | 'info' | 'neutral' } {
  switch ((dueStatus ?? '').toUpperCase()) {
    case 'READY': return { label: 'Đã đạt kiểm tra T-3', tone: 'success' }
    case 'FAILED': return { label: 'Chưa đạt hạng mục bắt buộc', tone: 'error' }
    case 'OVERDUE': return { label: 'Quá hạn kiểm tra T-3', tone: 'error' }
    case 'IN_PROGRESS': return { label: 'Đang kiểm tra T-3', tone: 'info' }
    case 'DUE': return { label: 'Đến hạn kiểm tra T-3', tone: 'warning' }
    case 'NOT_DUE': return { label: 'Chưa đến hạn kiểm tra', tone: 'neutral' }
    default: return { label: 'Chưa xác định hạn', tone: 'neutral' }
  }
}

function formatT3PolicyLabelVi(policy: string | null | undefined): string {
  switch ((policy ?? '').toUpperCase()) {
    case 'CALENDAR_DAYS_3_VN': return 'Trước 3 ngày theo lịch Việt Nam'
    case 'HOURS_72': return 'Trước 72 giờ khởi hành'
    default: return 'Theo quy chuẩn vận hành trước khởi hành'
  }
}

export function ShipsWorkspacePage({
  mode,
  renderViewer,
  renderShipManagerPicker,
  inspectionPort,
}: {
  mode: 'ship-manager' | 'ops'
  renderViewer?: ModelViewerRenderer
  renderShipManagerPicker?: CandidatePickerRenderer
  inspectionPort?: ShipInspectionPort
}) {
  const isShipManager = mode === 'ship-manager'
  const isOps = mode === 'ops'
  const basePath = isShipManager ? '/ship/fleet' : '/ops/fleet'
  const { shipId: rawRouteShipId } = useParams<{ shipId?: string }>()
  const invalidRouteShipId = Boolean(rawRouteShipId && !isCleanCoreUuid(rawRouteShipId))
  const routeShipId = invalidRouteShipId ? undefined : rawRouteShipId
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const navState = (location.state as { returnSearch?: string; returnScrollY?: number; restoreScrollY?: number } | null) ?? null
  const returnSearch = navState?.returnSearch ?? ''
  const returnTo = `${basePath}${returnSearch}`

  // List state derived directly from URL search params so Back preserves filter & page
  const appliedQuery = routeShipId ? '' : (searchParams.get('q') ?? '')
  const urlPageRaw = routeShipId ? 0 : Number.parseInt(searchParams.get('page') ?? '0', 10)
  const page = Number.isFinite(urlPageRaw) && urlPageRaw > 0 ? urlPageRaw : 0

  const rawStatus = searchParams.get('status') ?? ''
  const appliedStatus = Object.prototype.hasOwnProperty.call(FLEET_SHIP_STATUS_LABELS, rawStatus) ? rawStatus : ''
  const [draftStatus, setDraftStatus] = useState(appliedStatus)
  const [draftQuery, setDraftQuery] = useState(appliedQuery)
  const [reloadTick, setReloadTick] = useState(0)
  const listKey = appliedStatus + "|" + `${appliedQuery}|${page}|${reloadTick}`

  // Live debounced search & status sync on ships list
  useEffect(() => {
    if (routeShipId) return
    const trimmed = draftQuery.trim()
    if (trimmed === appliedQuery && draftStatus === appliedStatus) return
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams()
      if (draftStatus) params.set('status', draftStatus)
      if (trimmed) params.set('q', trimmed)
      setSearchParams(params, { replace: true })
    }, 300)
    return () => window.clearTimeout(timer)
  }, [draftQuery, appliedQuery, draftStatus, appliedStatus, routeShipId, setSearchParams])

  // Restore scroll position when returning from ship detail to list
  useEffect(() => {
    if (routeShipId) return
    if (typeof navState?.restoreScrollY === 'number') {
      const targetY = navState.restoreScrollY
      requestAnimationFrame(() => {
        window.scrollTo({ top: targetY, behavior: 'auto' })
      })
    }
  }, [routeShipId, navState?.restoreScrollY])

  function updateListParams(nextQ: string, nextPage: number, status = appliedStatus) {
    const trimmed = nextQ.trim()
    const params = new URLSearchParams()
    if (status) params.set('status', status)
    if (trimmed) params.set('q', trimmed)
    if (nextPage > 0) params.set('page', String(nextPage))
    setSearchParams(params, { replace: true })
  }

  const [shipsPage, setShipsPage] = useState<FleetPage<FleetShip> | null>(null)
  const [settledKey, setSettledKey] = useState('')
  const [listError, setListError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ title: string; message: string; shipId?: string; tab?: ShipTab } | null>(null)
  const [provisionPending, setProvisionPending] = useState<{ shipId: string; shipName: string; shipCode: string; modelVersionId: string } | null>(null)
  const [deviceHistoryTick, setDeviceHistoryTick] = useState(0)
  const [devicesTableState, setDevicesTableState] = useState<{
    shipId: string
    draftQuery: string
    appliedQuery: string
    page: number
    items: readonly FleetDevice[] | null
    total: number | null
    settledKey: string
    error: string | null
  }>({
    shipId: '',
    draftQuery: '',
    appliedQuery: '',
    page: 0,
    items: null,
    total: null,
    settledKey: '',
    error: null,
  })

  // Strictly routeShipId-isolated ship detail state (R2-01/02/03 & U03: zero cross-ship leakage)
  const [detailSlice, setDetailSlice] = useState<ShipDetailSlice>(EMPTY_DETAIL_SLICE)
  const rawTabParam = routeShipId ? searchParams.get('tab') : null
  const routeTabKey = `${routeShipId ?? ''}|${rawTabParam ?? ''}`
  const defaultTabFromRoute: ShipTab =
    rawTabParam && VALID_SHIP_TABS.includes(rawTabParam as ShipTab) && (rawTabParam !== 'inspections' || Boolean(inspectionPort))
      ? (rawTabParam as ShipTab)
      : 'overview'
  const [tabOverride, setTabOverride] = useState<{ routeKey: string; tab: ShipTab } | null>(null)
  const activeTab: ShipTab = tabOverride?.routeKey === routeTabKey ? tabOverride.tab : defaultTabFromRoute
  const setActiveTab = (next: ShipTab) => setTabOverride({ routeKey: routeTabKey, tab: next })
  const [deckFilter, setDeckFilter] = useState<{ shipId: string; deckCode: string } | null>(null)
  const [areasTableState, setAreasTableState] = useState<{
    shipId: string
    draftQuery: string
    appliedQuery: string
    page: number
    items: readonly FleetArea[] | null
    total: number | null
    settledKey: string
    error: string | null
  }>({
    shipId: '',
    draftQuery: '',
    appliedQuery: '',
    page: 0,
    items: null,
    total: null,
    settledKey: '',
    error: null,
  })

  // Live debounced search for ship areas and devices sub-tabs
  useEffect(() => {
    if (!routeShipId || areasTableState.shipId !== routeShipId) return
    const trimmed = areasTableState.draftQuery.trim()
    if (trimmed === areasTableState.appliedQuery) return
    const timer = window.setTimeout(() => {
      setAreasTableState(prev =>
        prev.shipId === routeShipId
          ? { ...prev, appliedQuery: trimmed, page: 0, settledKey: '', error: null }
          : prev,
      )
    }, 300)
    return () => window.clearTimeout(timer)
  }, [routeShipId, areasTableState.shipId, areasTableState.draftQuery, areasTableState.appliedQuery])

  useEffect(() => {
    if (!routeShipId || devicesTableState.shipId !== routeShipId) return
    const trimmed = devicesTableState.draftQuery.trim()
    if (trimmed === devicesTableState.appliedQuery) return
    const timer = window.setTimeout(() => {
      setDevicesTableState(prev =>
        prev.shipId === routeShipId
          ? { ...prev, appliedQuery: trimmed, page: 0, settledKey: '', error: null }
          : prev,
      )
    }, 300)
    return () => window.clearTimeout(timer)
  }, [routeShipId, devicesTableState.shipId, devicesTableState.draftQuery, devicesTableState.appliedQuery])
  const [selectedNode, setSelectedNode] = useState('')
  const setSelectedShip = (ship: FleetShip | null) => {
    if (!ship) return
    setDetailSlice(prev =>
      prev.shipId === ship.id
        ? { ...prev, ship, shipStatus: 'loaded', shipError: null }
        : { ...EMPTY_DETAIL_SLICE, shipId: ship.id, ship, shipStatus: 'loaded' },
    )
  }

  // Device placement detail/history (R2-01: strictly isolated by shipId + deviceId + requestKey)
  const [deviceHistorySelection, setDeviceHistorySelection] = useState<{ shipId: string; deviceId: string } | null>(null)
  const [deviceHistorySlice, setDeviceHistorySlice] = useState<{
    shipId: string
    deviceId: string
    requestKey: string
    status: ResourceStatus
    currentPosition: FleetDevicePosition | null
    history: readonly FleetDevicePosition[]
    error: string | null
  }>({
    shipId: '',
    deviceId: '',
    requestKey: '',
    status: 'idle',
    currentPosition: null,
    history: [],
    error: null,
  })
  function clearDeviceHistory() {
    setDeviceHistorySelection(null)
    setDeviceHistorySlice({
      shipId: '',
      deviceId: '',
      requestKey: '',
      status: 'idle',
      currentPosition: null,
      history: [],
      error: null,
    })
  }
  function openDeviceHistory(shipId: string, deviceId: string) {
    setDeviceHistorySelection({ shipId, deviceId })
  }
  function closeDeviceHistoryWithFocus(deviceId: string) {
    clearDeviceHistory()
    requestAnimationFrame(() => {
      const target = document.getElementById(`fleet-device-row-focus-${deviceId}`) ?? document.getElementById('ship-devices-search')
      target?.focus({ preventScroll: true })
    })
  }

  // Modals
  const [modal, setModal] = useState<
    | 'create-ship'
    | 'edit-ship'
    | 'planning-speed'
    | 'create-cabin'
    | 'edit-cabin'
    | 'edit-area'
    | 'create-maintenance'
    | 'cancel-maintenance'
    | 'register-device'
    | 'move-device'
    | 'device-status'
    | 'pos-credential'
    | 'revoke-pos-credential'
    | 'pos-scope'
    | 'model-cutover'
    | 'handoff'
    | 'decommission'
    | null
  >(null)
  const [mutating, setMutating] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)
  const [staleConflict, setStaleConflict] = useState(false)
  const [cancelMaintTarget, setCancelMaintTarget] = useState<FleetMaintenanceBlock | null>(null)
  const [maintenanceActionError, setMaintenanceActionError] = useState<string | null>(null)

  // OPS Model Cutover & Binding History state (S2-01)
  const [cutoverBindings, setCutoverBindings] = useState<readonly ShipModelBindingHistoryEntry[]>([])
  const [cutoverModels, setCutoverModels] = useState<readonly FleetModel[]>([])
  const [cutoverSelectedModelId, setCutoverSelectedModelId] = useState('')
  const [cutoverVersions, setCutoverVersions] = useState<readonly FleetModelVersion[]>([])
  const [cutoverTargetVersionId, setCutoverTargetVersionId] = useState('')
  const [cutoverTargetCap, setCutoverTargetCap] = useState('')
  const [cutoverReason, setCutoverReason] = useState('')
  const [cutoverDryRun, setCutoverDryRun] = useState<ShipModelCutoverDryRun | null>(null)
  const [cutoverLoading, setCutoverLoading] = useState(false)
  const [cutoverVersionsLoading, setCutoverVersionsLoading] = useState(false)
  const cutoverAbortRef = useRef<AbortController | null>(null)
  const cutoverSeqRef = useRef(0)
  const cutoverVersionsAbortRef = useRef<AbortController | null>(null)
  const cutoverVersionsSeqRef = useRef(0)

  // Ad-hoc T-3 inspection item form keyed by cruiseId (when checklistTemplateId === null)
  const [adHocInspState, setAdHocInspState] = useState<{
    cruiseId: string
    code: string
    label: string
    mandatory: boolean
    passed: boolean
    note: string
    errors: { code?: string; label?: string }
  }>({
    cruiseId: '',
    code: '',
    label: '',
    mandatory: true,
    passed: false,
    note: '',
    errors: {},
  })

  // Cabins tab local search & filters (GĐ2-P1-01)
  const [cabinFilterState, setCabinFilterState] = useState<{
    shipId: string
    q: string
    cabinTypeId: string
    status: string
  }>({ shipId: '', q: '', cabinTypeId: '', status: '' })

  // POS device credentials & offering scope state
  const [posCredTtlHours, setPosCredTtlHours] = useState('24')
  const [issuedPosCred, setIssuedPosCred] = useState<PosDeviceCredentialView | null>(null)
  const [posTokenCopied, setPosTokenCopied] = useState(false)
  const [posScopeRequest, setPosScopeRequest] = useState<{
    shipId: string
    deviceId: string
    currentPlacementId: string | null
    knownAreaId: string | null
    seq: number
  } | null>(null)
  const [posScopePlacements, setPosScopePlacements] = useState<readonly FleetOfferingLocation[]>([])
  const [posScopeLoading, setPosScopeLoading] = useState(false)
  const [posScopeHydrated, setPosScopeHydrated] = useState(false)
  const [posScopeRemovedStaleCount, setPosScopeRemovedStaleCount] = useState(0)
  const [posScopeError, setPosScopeError] = useState<string | null>(null)
  const [posScopeSelectedIds, setPosScopeSelectedIds] = useState<readonly string[]>([])

  // T-3 Ship Inspection tab state (D2)
  const [inspCruises, setInspCruises] = useState<readonly ShipInspectionCruiseOption[]>([])
  const [inspCruisesSettledKey, setInspCruisesSettledKey] = useState('')
  const [inspCruisesError, setInspCruisesError] = useState<string | null>(null)
  const [inspSelectedCruiseId, setInspSelectedCruiseId] = useState('')
  const [inspRecord, setInspRecord] = useState<ShipInspectionRecord | null>(null)
  const [inspSettledKey, setInspSettledKey] = useState('')
  const [inspError, setInspError] = useState<string | null>(null)
  const [inspReloadTick, setInspReloadTick] = useState(0)
  const [inspDrafts, setInspDrafts] = useState<Record<string, { passed: boolean; evidenceNote: string }>>({})
  const [inspSavingCode, setInspSavingCode] = useState<string | null>(null)
  const [pendingInspDiscard, setPendingInspDiscard] = useState<
    { kind: 'cruise'; cruiseId: string } | { kind: 'tab'; tab: ShipTab } | null
  >(null)
  const [inspFeedback, setInspFeedback] = useState<string | null>(null)

  // Create ship form (omits managerUserId — server self-assigns)
  const [shipCode, setShipCode] = useState('')
  const [shipName, setShipName] = useState('')
  const [selectedCreateModelId, setSelectedCreateModelId] = useState('')
  const [shipModelVersionId, setShipModelVersionId] = useState('')
  const [shipRegNo, setShipRegNo] = useState('')
  const [shipRegCountry, setShipRegCountry] = useState('VN')
  const [shipCapacity, setShipCapacity] = useState('60')
  const [shipStatus, setShipStatus] = useState<'ACTIVE' | 'INACTIVE' | 'MAINTENANCE'>('ACTIVE')
  const [shipMaxSpeed, setShipMaxSpeed] = useState('')
  const [shipMaxSpeedSource, setShipMaxSpeedSource] = useState('')
  const [shipCruisingSpeed, setShipCruisingSpeed] = useState('')
  const [shipCruisingSpeedSource, setShipCruisingSpeedSource] = useState('')

  // P01-UX-02: Decoupled model catalog & on-demand detail verification for Create Ship modal
  const [createModelDraftQuery, setCreateModelDraftQuery] = useState('')
  const [createModelAppliedQuery, setCreateModelAppliedQuery] = useState('')
  const [createModelPageIndex, setCreateModelPageIndex] = useState(0)
  const [createModelsReloadTick, setCreateModelsReloadTick] = useState(0)
  const [createModelsPage, setCreateModelsPage] = useState<FleetPage<FleetModel> | null>(null)
  const [createModelsSettledKey, setCreateModelsSettledKey] = useState('')
  const [createModelsError, setCreateModelsError] = useState<string | null>(null)
  const [createModelsForbidden, setCreateModelsForbidden] = useState(false)

  const [createModelDetailReloadTick, setCreateModelDetailReloadTick] = useState(0)
  const [createModelDetailState, setCreateModelDetailState] = useState<{
    modelId: string
    settledKey: string
    status: 'idle' | 'loaded' | 'error' | 'forbidden'
    detail: FleetModelDetail | null
    versions: readonly FleetModelVersion[]
    error: string | null
  }>({
    modelId: '',
    settledKey: '',
    status: 'idle',
    detail: null,
    versions: [],
    error: null,
  })
  const [createFieldErrors, setCreateFieldErrors] = useState<
    Partial<Record<'model' | 'version' | 'code' | 'name' | 'regNo' | 'regCountry' | 'capacity' | 'speed', string>>
  >({})
  const createShipLockRef = useRef(false)

  // OPS planning speed modal state
  const [planningSpeedKnots, setPlanningSpeedKnots] = useState('')
  const [planningSpeedSource, setPlanningSpeedSource] = useState('')
  const [planningSpeedReason, setPlanningSpeedReason] = useState('')

  // Cabin create / edit form
  const [cabinCode, setCabinCode] = useState('')
  const [cabinDeckCode, setCabinDeckCode] = useState('')
  const [cabinTypeId, setCabinTypeId] = useState('')
  const [cabinModelCode, setCabinModelCode] = useState('')
  const [editCabinTarget, setEditCabinTarget] = useState<FleetShipCabin | null>(null)
  const [editCabinStatus, setEditCabinStatus] = useState('ACTIVE')

  // Area edit form
  const [editAreaTarget, setEditAreaTarget] = useState<FleetArea | null>(null)
  const [editAreaDetail, setEditAreaDetail] = useState<FleetAreaDetail | null>(null)
  const [areaCap, setAreaCap] = useState('')
  const [areaStatus, setAreaStatus] = useState<FleetAreaStatus>('ACTIVE')
  const [areaExclusive, setAreaExclusive] = useState(false)
  const [areaDetailLoading, setAreaDetailLoading] = useState(false)
  const [areaDetailLoadFailed, setAreaDetailLoadFailed] = useState(false)
  const areaDetailSeqRef = useRef(0)

  // Edit-ship design capacity cap fetched on demand from active modelBinding
  const [editShipDesignCapState, setEditShipDesignCapState] = useState<{
    versionId: string
    capacity: number | null
  }>({ versionId: '', capacity: null })

  // Maintenance block form
  const [maintScope, setMaintScope] = useState<FleetMaintenanceScope>('SHIP')
  const [maintCabinId, setMaintCabinId] = useState('')
  const [maintAreaId, setMaintAreaId] = useState('')
  const [maintStartsAt, setMaintStartsAt] = useState('')
  const [maintEndsAt, setMaintEndsAt] = useState('')
  const [maintReason, setMaintReason] = useState('')
  const [maintBlockers, setMaintBlockers] = useState<readonly CleanCoreOperationalBlocker[]>([])

  // Device forms
  const [deviceTarget, setDeviceTarget] = useState<FleetDevice | null>(null)
  const [devCode, setDevCode] = useState('')
  const [devSerial, setDevSerial] = useState('')
  const [devType, setDevType] = useState('')
  const [devModel, setDevModel] = useState('')
  const [moveAreaId, setMoveAreaId] = useState('')
  const [nextDevStatus, setNextDevStatus] = useState<FleetDeviceStatus>('ACTIVE')

  // OPS handoff / decommission forms
  const [handoffCandidate, setHandoffCandidate] = useState<{ id: string; username: string } | null>(null)
  const [opsReason, setOpsReason] = useState('')

  const loading = settledKey !== listKey

  useEffect(() => {
    if (rawRouteShipId) return
    const controller = new AbortController()
    loadFleetList(appliedQuery, page, appliedStatus, controller.signal)
      .then(res => {
        if (!controller.signal.aborted) {
          setShipsPage(res)
          setListError(null)
          setSettledKey(listKey)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setListError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách tàu.')
        setSettledKey(listKey)
      })
    return () => controller.abort()
  }, [rawRouteShipId, appliedQuery, page, appliedStatus, listKey])

  // P01-UX-02: Load paginated/searchable models on demand when Create Ship modal is open
  const createModelsRequestKey = `${createModelAppliedQuery}|${createModelPageIndex}|${createModelsReloadTick}`
  const createModelsLoading = modal === 'create-ship' && createModelsSettledKey !== createModelsRequestKey

  useEffect(() => {
    if (modal !== 'create-ship') return
    const controller = new AbortController()
    listShipModels({
      q: createModelAppliedQuery,
      page: createModelPageIndex,
      size: 20,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted) return
        setCreateModelsPage(res)
        setCreateModelsError(null)
        setCreateModelsForbidden(false)
        setCreateModelsSettledKey(createModelsRequestKey)
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        const forbidden = err instanceof CleanCoreApiError && err.status === 403
        setCreateModelsForbidden(forbidden)
        setCreateModelsError(
          forbidden
            ? 'Bạn không có quyền xem danh sách mô hình tàu để tạo tàu mới.'
            : err instanceof CleanCoreApiError
              ? err.message
              : 'Không thể tải danh sách mô hình tàu.',
        )
        setCreateModelsSettledKey(createModelsRequestKey)
      })
    return () => controller.abort()
  }, [modal, createModelAppliedQuery, createModelPageIndex, createModelsRequestKey])

  // P01-UX-02: Load verified detail & active versions ONLY for the selected model in Create Ship modal
  const createModelDetailRequestKey = `${selectedCreateModelId}|${createModelDetailReloadTick}`
  const createModelDetailLoading = Boolean(
    modal === 'create-ship'
      && selectedCreateModelId
      && createModelDetailState.settledKey !== createModelDetailRequestKey,
  )

  useEffect(() => {
    if (modal !== 'create-ship' || !selectedCreateModelId) return
    const targetModelId = selectedCreateModelId
    const reqKey = createModelDetailRequestKey
    const controller = new AbortController()
    Promise.all([
      getShipModelDetail({ modelId: targetModelId, signal: controller.signal }),
      listAllFleetPages(
        (p, s, sig) => listModelVersions({ modelId: targetModelId, page: p, size: s, signal: sig }),
        { pageSize: 50, maxPages: 20, signal: controller.signal, codePrefix: 'CREATE_SHIP_VERSIONS', entityLabel: 'phiên bản mô hình' },
      ).catch(() => [] as readonly FleetModelVersion[]),
    ])
      .then(([detail, allVersionItems]) => {
        if (controller.signal.aborted) return
        if (detail.id !== targetModelId) return
        const pageItems = allVersionItems.filter(v => v.modelId === targetModelId)
        const mergedVersions: FleetModelVersion[] = []
        if (detail.latestVersion && detail.latestVersion.modelId === targetModelId) {
          mergedVersions.push(detail.latestVersion)
        }
        for (const item of pageItems) {
          if (!mergedVersions.some(v => v.id === item.id)) {
            mergedVersions.push(item)
          }
        }
        mergedVersions.sort((a, b) => b.version - a.version)
        setCreateModelDetailState({
          modelId: targetModelId,
          settledKey: reqKey,
          status: 'loaded',
          detail,
          versions: mergedVersions,
          error: null,
        })
        if (detail.status === 'ACTIVE' && mergedVersions.length > 0) {
          const suggested = detail.latestVersion?.id ?? mergedVersions[0].id
          setShipModelVersionId(suggested)
        } else {
          setShipModelVersionId('')
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        const forbidden = err instanceof CleanCoreApiError && err.status === 403
        setCreateModelDetailState({
          modelId: targetModelId,
          settledKey: reqKey,
          status: forbidden ? 'forbidden' : 'error',
          detail: null,
          versions: [],
          error: forbidden
            ? 'Bạn không có quyền đọc chi tiết mô hình này nên không thể xác minh phiên bản để tạo tàu.'
            : err instanceof CleanCoreApiError
              ? err.message
              : 'Không thể tải thông tin phiên bản của mô hình đã chọn.',
        })
        setShipModelVersionId('')
      })
    return () => controller.abort()
  }, [modal, selectedCreateModelId, createModelDetailRequestKey])

  const verifiedCreateDetail =
    !createModelDetailLoading
      && createModelDetailState.modelId === selectedCreateModelId
      && createModelDetailState.status === 'loaded'
      ? createModelDetailState.detail
      : null
  const verifiedCreateVersions =
    !createModelDetailLoading
      && createModelDetailState.modelId === selectedCreateModelId
      && createModelDetailState.status === 'loaded'
      ? createModelDetailState.versions
      : []
  const selectedCreateVersion =
    verifiedCreateVersions.find(v => v.id === shipModelVersionId && v.modelId === selectedCreateModelId) ?? null
  const selectedDesignCapacity = selectedCreateVersion?.manifest.capacity ?? null
  const createModelReady = Boolean(
    selectedCreateModelId
      && verifiedCreateDetail
      && verifiedCreateDetail.status === 'ACTIVE'
      && selectedCreateVersion
      && selectedCreateVersion.modelId === selectedCreateModelId,
  )

  // Load detail resources ONLY when on dedicated /fleet/:shipId detail route (R2-01/02/03)
  const detailRequestKey = routeShipId ? `${routeShipId}|${isOps ? 'ops' : 'sm'}|${reloadTick}` : ''
  const isCurrentDetail = Boolean(routeShipId && detailSlice.shipId === routeShipId)
  const isDetailLoading = Boolean(routeShipId && detailSlice.requestKey !== detailRequestKey)

  const selectedShip = isCurrentDetail ? detailSlice.ship : null
  const decks = isCurrentDetail ? detailSlice.decks : []
  const decksStatus = isCurrentDetail ? detailSlice.decksStatus : 'idle'
  const decksError = isCurrentDetail ? detailSlice.decksError : null
  const areas = isCurrentDetail ? detailSlice.areas : []
  const areasTotal = isCurrentDetail ? detailSlice.areasTotal : null
  const areasStatus = isCurrentDetail ? detailSlice.areasStatus : 'idle'
  const areasError = isCurrentDetail ? detailSlice.areasError : null
  const allUnfilteredAreas = isCurrentDetail ? detailSlice.allUnfilteredAreas : []
  const areasPartialError = isCurrentDetail ? detailSlice.areasPartialError : null
  const devicesPartialError = isCurrentDetail ? detailSlice.devicesPartialError : null
  const refreshAreasAbortRef = useRef<AbortController | null>(null)
  const refreshDevicesAbortRef = useRef<AbortController | null>(null)
  useEffect(() => {
    return () => {
      refreshAreasAbortRef.current?.abort()
      refreshDevicesAbortRef.current?.abort()
    }
  }, [routeShipId])
  const cabins = isCurrentDetail ? detailSlice.cabins : []
  const cabinTypes = isCurrentDetail ? detailSlice.cabinTypes : []
  const modelCabinCandidates = isCurrentDetail ? detailSlice.modelCabinCandidates : []
  const candidatesStatus = isCurrentDetail ? detailSlice.candidatesStatus : 'idle'
  const candidatesError = isCurrentDetail ? detailSlice.candidatesError : null
  const posDeviceTypes = isCurrentDetail ? detailSlice.posDeviceTypes : []
  const devices = isCurrentDetail ? detailSlice.devices : []
  const devicesTotal = isCurrentDetail ? detailSlice.devicesTotal : null
  const devicesStatus = isCurrentDetail ? detailSlice.devicesStatus : 'idle'
  const devicesError = isCurrentDetail ? detailSlice.devicesError : null
  const deviceAreaById = isCurrentDetail ? detailSlice.deviceAreaById : {}
  const maintenanceBlocks = isCurrentDetail ? detailSlice.maintenanceBlocks : []
  const maintenanceStatus = isCurrentDetail ? detailSlice.maintenanceStatus : 'idle'
  const maintenanceError = isCurrentDetail ? detailSlice.maintenanceError : null
  const modelBinding = isCurrentDetail ? detailSlice.modelBinding : null
  const bindingStatus = isCurrentDetail ? detailSlice.bindingStatus : 'idle'
  const bindingError = isCurrentDetail ? detailSlice.bindingError : null
  const bindingMismatch = isCurrentDetail ? detailSlice.bindingMismatch : false
  const managerHistory = isCurrentDetail ? detailSlice.managerHistory : []
  const detailError = isCurrentDetail ? detailSlice.shipError : null
  const detailForbidden = isCurrentDetail && detailSlice.shipStatus === 'forbidden'
  const activeDeckFilter = routeShipId && deckFilter?.shipId === routeShipId ? deckFilter.deckCode : ''

  useEffect(() => {
    if (!routeShipId) return
    const targetShipId = routeShipId
    const reqKey = detailRequestKey
    const controller = new AbortController()

    function classifyErr(reason: unknown, fallback: string): { status: 'error' | 'forbidden'; message: string } {
      if (reason instanceof CleanCoreApiError && reason.status === 403) {
        return { status: 'forbidden', message: reason.message || 'Bạn không có quyền truy cập dữ liệu này.' }
      }
      return { status: 'error', message: reason instanceof CleanCoreApiError ? reason.message : fallback }
    }

    Promise.allSettled([
      getShip({ shipId: targetShipId, signal: controller.signal }),
      listShipDecks({ shipId: targetShipId, signal: controller.signal }),
      listShipAreas({ shipId: targetShipId, page: 0, size: 50, signal: controller.signal }),
      listShipCabins({ shipId: targetShipId, signal: controller.signal }),
      listCabinTypes({ signal: controller.signal }),
      listShipDevices({ shipId: targetShipId, page: 0, size: DEVICES_TABLE_PAGE_SIZE, signal: controller.signal }),
      isOps ? listShipManagerHistory({ shipId: targetShipId, signal: controller.signal }) : Promise.resolve({ items: [], total: 0, page: 0, size: 20 }),
      listShipMaintenanceBlocks({ shipId: targetShipId, signal: controller.signal }),
      getShipModelBinding({ shipId: targetShipId, signal: controller.signal }),
      listModelCabinCandidates({ shipId: targetShipId, signal: controller.signal }),
      listPosDeviceTypes({ signal: controller.signal }),
    ]).then(([shipRes, decksRes, areasRes, cabinsRes, ctRes, devRes, histRes, maintRes, bindRes, candRes, posTypesRes]) => {
      if (controller.signal.aborted) return

      if (shipRes.status === 'rejected') {
        if (shipRes.reason instanceof CleanCoreApiError && shipRes.reason.kind === 'abort') return
        const err = classifyErr(shipRes.reason, 'Không thể tải thông tin tàu.')
        setDetailSlice({
          ...EMPTY_DETAIL_SLICE,
          shipId: targetShipId,
          requestKey: reqKey,
          shipStatus: err.status,
          shipError: err.message,
        })
        return
      }

      const ship = shipRes.value
      const dErr = decksRes.status === 'rejected' ? classifyErr(decksRes.reason, 'Không thể tải danh sách boong tàu.') : null
      const aErr = areasRes.status === 'rejected' ? classifyErr(areasRes.reason, 'Không thể tải danh sách khu vực trên tàu.') : null
      const bErr = bindRes.status === 'rejected' ? classifyErr(bindRes.reason, 'Không thể tải liên kết mô hình tàu.') : null
      const mErr = maintRes.status === 'rejected' ? classifyErr(maintRes.reason, 'Không thể tải danh sách lịch bảo trì.') : null
      const cErr = candRes.status === 'rejected' ? classifyErr(candRes.reason, 'Không thể tải danh sách phòng thiết kế từ mô hình.') : null
      const devErr = devRes.status === 'rejected' ? classifyErr(devRes.reason, 'Không thể tải danh sách thiết bị trên tàu.') : null

      const rawBinding = bindRes.status === 'fulfilled' ? bindRes.value : null
      const isBindingMismatch = Boolean(
        rawBinding && (rawBinding.shipId !== ship.id || rawBinding.modelVersionId !== ship.modelVersionId),
      )
      const verifiedBinding = rawBinding && !isBindingMismatch ? rawBinding : null
      const loadedDevices = devRes.status === 'fulfilled' ? devRes.value.items : []
      const loadedDevicesTotal = devRes.status === 'fulfilled' ? devRes.value.total : null
      const firstPageAreas = areasRes.status === 'fulfilled' ? areasRes.value.items : []
      const totalAreaCount = areasRes.status === 'fulfilled' ? areasRes.value.total : null

      setDetailSlice({
        shipId: targetShipId,
        requestKey: reqKey,
        ship,
        shipStatus: 'loaded',
        shipError: null,
        decks: decksRes.status === 'fulfilled' ? decksRes.value : [],
        decksStatus: decksRes.status === 'fulfilled' ? 'loaded' : dErr!.status,
        decksError: dErr?.message ?? null,
        areas: firstPageAreas,
        areasTotal: totalAreaCount,
        areasStatus: areasRes.status === 'fulfilled' ? 'loaded' : aErr!.status,
        areasError: aErr?.message ?? null,
        allUnfilteredAreas:
          areasRes.status === 'fulfilled' && totalAreaCount !== null && totalAreaCount <= firstPageAreas.length
            ? firstPageAreas
            : [],
        areasComplete: areasRes.status === 'fulfilled' && totalAreaCount !== null && totalAreaCount <= firstPageAreas.length,
        areasPartialError: null,
        cabins: cabinsRes.status === 'fulfilled' ? cabinsRes.value : [],
        cabinTypes: ctRes.status === 'fulfilled' ? ctRes.value : [],
        modelCabinCandidates: candRes.status === 'fulfilled' ? candRes.value : [],
        candidatesStatus: candRes.status === 'fulfilled' ? 'loaded' : cErr!.status,
        candidatesError: cErr?.message ?? null,
        posDeviceTypes: posTypesRes.status === 'fulfilled' ? posTypesRes.value : [],
        devices: loadedDevices,
        devicesTotal: loadedDevicesTotal,
        devicesStatus: devRes.status === 'fulfilled' ? 'loaded' : devErr!.status,
        devicesError: devErr?.message ?? null,
        devicesPartialError: null,
        deviceAreaById: {},
        managerHistory: histRes.status === 'fulfilled' ? histRes.value.items : [],
        maintenanceBlocks: maintRes.status === 'fulfilled' ? maintRes.value : [],
        maintenanceStatus: maintRes.status === 'fulfilled' ? 'loaded' : mErr!.status,
        maintenanceError: mErr?.message ?? null,
        modelBinding: verifiedBinding,
        bindingStatus: bindRes.status === 'fulfilled' ? 'loaded' : bErr!.status,
        bindingError: bErr?.message ?? null,
        bindingMismatch: isBindingMismatch,
      })

      // F04 / ADM-05: Canonical pagination until all areas are loaded (no cap at 300, no silent catch -> []).
      if (areasRes.status === 'fulfilled' && totalAreaCount !== null && totalAreaCount > firstPageAreas.length) {
        loadAllShipAreasCanonical({
          shipId: targetShipId,
          firstPage: { items: firstPageAreas, total: totalAreaCount },
          pageSize: 50,
          signal: controller.signal,
          fetchPage: ({ shipId: sid, page, size, signal }) => listShipAreas({ shipId: sid, page, size, signal }),
        })
          .then(result => {
            if (controller.signal.aborted) return
            if (result.status === 'complete') {
              setDetailSlice(prev =>
                prev.shipId === targetShipId && prev.requestKey === reqKey
                  ? {
                      ...prev,
                      allUnfilteredAreas: result.allItems,
                      areasTotal: result.total,
                      areasComplete: true,
                      areasPartialError: null,
                    }
                  : prev,
              )
            } else {
              // Never expose a partial area list as complete for placement/viewer/filter selectors
              setDetailSlice(prev =>
                prev.shipId === targetShipId && prev.requestKey === reqKey
                  ? {
                      ...prev,
                      allUnfilteredAreas: [],
                      areasComplete: false,
                      areasPartialError: result.reason,
                    }
                  : prev,
              )
            }
          })
          .catch(() => {
            // AbortError on ship switch is expected; ignore cleanly
          })
      }

      if (loadedDevices.length > 0) {
        fetchVisibleDevicePlacementsBounded(targetShipId, loadedDevices, controller.signal).then(fetched => {
          if (controller.signal.aborted) return
          setDetailSlice(prev => {
            if (prev.shipId !== targetShipId || prev.requestKey !== reqKey) return prev
            const reconciled = reconcileDevicePlacementAreas({
              prevAreaById: {},
              visibleDevices: loadedDevices,
              fetchedByDeviceId: fetched,
            })
            return {
              ...prev,
              deviceAreaById: reconciled.nextAreaById,
              devicesPartialError:
                reconciled.failedCount > 0
                  ? `Không thể xác minh vị trí khu vực cho ${reconciled.failedCount} thiết bị POS trên trang này.`
                  : null,
            }
          })
        })
      }
    })

    return () => controller.abort()
  }, [routeShipId, isOps, detailRequestKey])

  // Server-paginated & searchable Areas table (U03-05: supports 51+ areas without affecting unfiltered pickers)
  const areasTablePage = routeShipId && areasTableState.shipId === routeShipId ? areasTableState.page : 0
  const areasTableQuery = routeShipId && areasTableState.shipId === routeShipId ? areasTableState.appliedQuery : ''
  const areasTableDraft = routeShipId && areasTableState.shipId === routeShipId ? areasTableState.draftQuery : ''
  const areasTableKey = routeShipId ? `${routeShipId}|${areasTableQuery}|${areasTablePage}|${reloadTick}` : ''
  const areasTableNeedsCustomFetch = Boolean(routeShipId && (areasTablePage > 0 || areasTableQuery.trim() !== ''))
  const areasTableLoading = Boolean(areasTableNeedsCustomFetch && areasTableState.settledKey !== areasTableKey)

  useEffect(() => {
    if (!routeShipId || !areasTableNeedsCustomFetch) return
    const targetShipId = routeShipId
    const reqKey = areasTableKey
    const controller = new AbortController()
    listShipAreas({
      shipId: targetShipId,
      q: areasTableQuery || undefined,
      page: areasTablePage,
      size: 50,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted) return
        setAreasTableState(prev => ({
          ...prev,
          shipId: targetShipId,
          items: res.items,
          total: res.total,
          settledKey: reqKey,
          error: null,
        }))
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setAreasTableState(prev => ({
          ...prev,
          shipId: targetShipId,
          settledKey: reqKey,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách khu vực trên tàu.',
        }))
      })
    return () => controller.abort()
  }, [routeShipId, areasTableNeedsCustomFetch, areasTableQuery, areasTablePage, areasTableKey])

  // Server-paginated & searchable Devices table (R1-01: q by d.code, supports devices beyond page 1)
  const devicesTablePage = routeShipId && devicesTableState.shipId === routeShipId ? devicesTableState.page : 0
  const devicesTableQuery = routeShipId && devicesTableState.shipId === routeShipId ? devicesTableState.appliedQuery : ''
  const devicesTableDraft = routeShipId && devicesTableState.shipId === routeShipId ? devicesTableState.draftQuery : ''
  const devicesTableKey = routeShipId ? `${routeShipId}|${devicesTableQuery}|${devicesTablePage}|${deviceHistoryTick}|${reloadTick}` : ''
  const devicesTableNeedsCustomFetch = Boolean(routeShipId && (devicesTablePage > 0 || devicesTableQuery.trim() !== ''))
  const devicesTableLoading = Boolean(devicesTableNeedsCustomFetch && devicesTableState.settledKey !== devicesTableKey)

  useEffect(() => {
    if (!routeShipId || !devicesTableNeedsCustomFetch) return
    const targetShipId = routeShipId
    const reqKey = devicesTableKey
    const controller = new AbortController()
    listShipDevices({
      shipId: targetShipId,
      q: devicesTableQuery || undefined,
      page: devicesTablePage,
      size: DEVICES_TABLE_PAGE_SIZE,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted) return
        setDevicesTableState(prev => ({
          ...prev,
          shipId: targetShipId,
          items: res.items,
          total: res.total,
          settledKey: reqKey,
          error: null,
        }))
        fetchVisibleDevicePlacementsBounded(targetShipId, res.items, controller.signal).then(fetched => {
          if (controller.signal.aborted) return
          setDetailSlice(prev => {
            if (prev.shipId !== targetShipId) return prev
            const reconciled = reconcileDevicePlacementAreas({
              prevAreaById: prev.deviceAreaById,
              visibleDevices: res.items,
              fetchedByDeviceId: fetched,
            })
            return {
              ...prev,
              deviceAreaById: reconciled.nextAreaById,
              devicesPartialError:
                reconciled.failedCount > 0
                  ? `Không thể xác minh vị trí khu vực cho ${reconciled.failedCount} thiết bị POS trên trang ${devicesTablePage + 1}.`
                  : null,
            }
          })
        })
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setDevicesTableState(prev => ({
          ...prev,
          shipId: targetShipId,
          settledKey: reqKey,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách thiết bị trên tàu.',
        }))
      })
    return () => controller.abort()
  }, [routeShipId, devicesTableNeedsCustomFetch, devicesTableQuery, devicesTablePage, devicesTableKey])

  // Compute active visible devices list & resolve deviceHistoryTarget strictly within visible set (R2-01)
  const visibleDevicesForActiveShip = devicesTableNeedsCustomFetch
    ? (devicesTableState.shipId === routeShipId && !devicesTableLoading && !devicesTableState.error && devicesTableState.items ? devicesTableState.items : [])
    : devices
  const devicesTotalCount = devicesTableNeedsCustomFetch
    ? (devicesTableState.shipId === routeShipId && devicesTableState.total !== null ? devicesTableState.total : 0)
    : (devicesTotal ?? devices.length)
  const devicesPageSize = 20 // aligned with DEVICES_TABLE_PAGE_SIZE (F09)
  const devicesTotalPages = Math.max(1, Math.ceil(devicesTotalCount / devicesPageSize))
  const devicesTabErr = devicesTableNeedsCustomFetch && devicesTableState.shipId === routeShipId ? devicesTableState.error : devicesError
  const resolvedHistoryTarget: FleetDevice | null =
    routeShipId
      && deviceHistorySelection?.shipId === routeShipId
      && !devicesTableLoading
      && !(devicesTableNeedsCustomFetch && devicesTableState.shipId === routeShipId && devicesTableState.error)
      ? visibleDevicesForActiveShip.find(d => d.id === deviceHistorySelection.deviceId) ?? null
      : null
  const historyTargetId = resolvedHistoryTarget?.id ?? ''
  const historyTargetPlacementId = resolvedHistoryTarget?.currentPlacementId ?? null
  const historyRequestKey = selectedShip && historyTargetId
    ? `${selectedShip.id}|${historyTargetId}|${historyTargetPlacementId ?? 'none'}|${deviceHistoryTick}|${reloadTick}`
    : ''
  const historyLoading = Boolean(historyRequestKey && deviceHistorySlice.requestKey !== historyRequestKey)

  // Load device current position & history strictly isolated by shipId + deviceId + requestKey (R2-01)
  useEffect(() => {
    if (!selectedShip || !historyTargetId || !historyRequestKey) return
    const targetShipId = selectedShip.id
    const targetDeviceId = historyTargetId
    const reqKey = historyRequestKey
    const controller = new AbortController()
    Promise.all([
      historyTargetPlacementId
        ? getDevicePlacement({ shipId: targetShipId, placementId: historyTargetPlacementId, signal: controller.signal })
        : Promise.resolve(null),
      listDevicePlacementHistory({ shipId: targetShipId, deviceId: targetDeviceId, signal: controller.signal }),
    ])
      .then(([pos, hist]) => {
        if (controller.signal.aborted) return
        setDeviceHistorySlice({
          shipId: targetShipId,
          deviceId: targetDeviceId,
          requestKey: reqKey,
          status: 'loaded',
          currentPosition: pos,
          history: hist.items,
          error: null,
        })
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        const isForbidden = err instanceof CleanCoreApiError && err.status === 403
        setDeviceHistorySlice({
          shipId: targetShipId,
          deviceId: targetDeviceId,
          requestKey: reqKey,
          status: isForbidden ? 'forbidden' : 'error',
          currentPosition: null,
          history: [],
          error: isForbidden
            ? 'Bạn không có quyền xem lịch sử vị trí của thiết bị này.'
            : err instanceof CleanCoreApiError
              ? err.message
              : 'Không thể tải lịch sử vị trí thiết bị.',
        })
      })
    return () => controller.abort()
  }, [selectedShip, historyTargetId, historyTargetPlacementId, historyRequestKey])

  // R1-04: Targeted domain refresh helpers (avoid re-fetching static catalogs & unrelated resources on mutations)
  async function refreshCabinsOnly(shipId: string) {
    const [cabinsRes, candRes, bindRes] = await Promise.allSettled([
      listShipCabins({ shipId }),
      listModelCabinCandidates({ shipId }),
      getShipModelBinding({ shipId }),
    ])
    setDetailSlice(prev => {
      if (prev.shipId !== shipId) return prev
      const rawBinding = bindRes.status === 'fulfilled' ? bindRes.value : prev.modelBinding
      const mismatch = Boolean(rawBinding && prev.ship && (rawBinding.shipId !== prev.ship.id || rawBinding.modelVersionId !== prev.ship.modelVersionId))
      return {
        ...prev,
        cabins: cabinsRes.status === 'fulfilled' ? cabinsRes.value : prev.cabins,
        modelCabinCandidates: candRes.status === 'fulfilled' ? candRes.value : prev.modelCabinCandidates,
        candidatesStatus: candRes.status === 'fulfilled' ? 'loaded' : prev.candidatesStatus,
        modelBinding: mismatch ? null : rawBinding,
        bindingMismatch: mismatch,
      }
    })
  }

  async function refreshAreasOnly(shipId: string) {
    refreshAreasAbortRef.current?.abort()
    const controller = new AbortController()
    refreshAreasAbortRef.current = controller
    const [canonicalRes, bindRes] = await Promise.allSettled([
      loadAllShipAreasCanonical({
        shipId,
        pageSize: 50,
        signal: controller.signal,
        fetchPage: ({ shipId: sid, page, size, signal }) => listShipAreas({ shipId: sid, page, size, signal }),
      }),
      getShipModelBinding({ shipId, signal: controller.signal }),
    ])
    if (controller.signal.aborted) return
    if (canonicalRes.status === 'fulfilled') {
      const result = canonicalRes.value
      setDetailSlice(prev => {
        if (prev.shipId !== shipId) return prev
        return {
          ...prev,
          areas: result.firstPageItems,
          areasTotal: result.total,
          areasStatus: 'loaded',
          areasError: null,
          allUnfilteredAreas: result.status === 'complete' ? result.allItems : [],
          areasComplete: result.status === 'complete',
          areasPartialError: result.status === 'partial' ? result.reason : null,
          modelBinding: bindRes.status === 'fulfilled' ? bindRes.value : prev.modelBinding,
        }
      })
    } else if (!(canonicalRes.reason instanceof CleanCoreApiError && canonicalRes.reason.kind === 'abort')) {
      const errMsg = canonicalRes.reason instanceof Error ? canonicalRes.reason.message : 'Không thể tải lại danh sách khu vực.'
      setDetailSlice(prev =>
        prev.shipId === shipId
          ? { ...prev, areasPartialError: errMsg, areasComplete: false, allUnfilteredAreas: [] }
          : prev,
      )
    }
    if (areasTableNeedsCustomFetch) {
      setAreasTableState(prev => ({ ...prev, settledKey: '' }))
    }
  }

  async function refreshDevicesOnly(shipId: string) {
    refreshDevicesAbortRef.current?.abort()
    const controller = new AbortController()
    refreshDevicesAbortRef.current = controller
    try {
      const devRes = await listShipDevices({
        shipId,
        page: 0,
        size: DEVICES_TABLE_PAGE_SIZE,
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      const page0Devices = devRes.items
      const fetched = await fetchVisibleDevicePlacementsBounded(shipId, page0Devices, controller.signal)
      if (controller.signal.aborted) return
      setDetailSlice(prev => {
        if (prev.shipId !== shipId) return prev
        const reconciled = reconcileDevicePlacementAreas({
          prevAreaById: prev.deviceAreaById,
          visibleDevices: page0Devices,
          fetchedByDeviceId: fetched,
        })
        return {
          ...prev,
          devices: page0Devices,
          devicesTotal: devRes.total,
          devicesStatus: 'loaded',
          devicesError: null,
          devicesPartialError:
            reconciled.failedCount > 0
              ? `Không thể đồng bộ vị trí khu vực cho ${reconciled.failedCount} thiết bị POS trên trang 1.`
              : null,
          deviceAreaById: reconciled.nextAreaById,
        }
      })
    } catch (err) {
      if (controller.signal.aborted || (err instanceof CleanCoreApiError && err.kind === 'abort') || (err instanceof DOMException && err.name === 'AbortError')) {
        return
      }
      const errMsg = err instanceof Error && err.message ? err.message : 'Không thể tải lại danh sách thiết bị POS.'
      setDetailSlice(prev => (
        prev.shipId === shipId
          ? { ...prev, devicesPartialError: errMsg }
          : prev
      ))
    } finally {
      if (!controller.signal.aborted) {
        if (devicesTableNeedsCustomFetch) {
          setDevicesTableState(prev => ({ ...prev, settledKey: '' }))
        }
        setDeviceHistoryTick(t => t + 1)
      }
    }
  }

  async function refreshMaintenanceOnly(shipId: string) {
    const blocks = await listShipMaintenanceBlocks({ shipId })
    setDetailSlice(prev =>
      prev.shipId === shipId
        ? { ...prev, maintenanceBlocks: blocks, maintenanceStatus: 'loaded', maintenanceError: null }
        : prev,
    )
  }

  const areaById = new Map(allUnfilteredAreas.map(a => [a.id, a]))
  const cabinTypeById = new Map(cabinTypes.map(ct => [ct.id, ct]))
  const posTypeByCode = new Map(posDeviceTypes.map(pt => [pt.code, pt.displayName]))
  const resolveDeviceTypeLabel = (code: string) => formatPosDeviceTypeVi(code, posTypeByCode.get(code))

  function closeModal() {
    if (!mutating) {
      areaDetailSeqRef.current += 1
      cutoverAbortRef.current?.abort()
      cutoverAbortRef.current = null
      cutoverSeqRef.current += 1
      cutoverVersionsAbortRef.current?.abort()
      cutoverVersionsAbortRef.current = null
      cutoverVersionsSeqRef.current += 1
      setPosScopeRequest(null)
      setAreaDetailLoading(false)
      setAreaDetailLoadFailed(false)
      setEditAreaDetail(null)
      setMaintBlockers([])
      setPosScopeLoading(false)
      setPosScopeRemovedStaleCount(0)
      setCutoverLoading(false)
      setCutoverVersionsLoading(false)
      setModal(null)
      setModalError(null)
      setStaleConflict(false)
      setCancelMaintTarget(null)
      setIssuedPosCred(null)
      setPosTokenCopied(false)
      setPosScopeError(null)
    }
  }

  // Load cruises for T-3 inspection tab on demand
  const inspCruisesReqKey = activeTab === 'inspections' && routeShipId && inspectionPort
    ? `${routeShipId}|${inspReloadTick}`
    : ''
  const inspCruisesLoading = Boolean(inspCruisesReqKey) && inspCruisesSettledKey !== inspCruisesReqKey

  useEffect(() => {
    if (!inspCruisesReqKey || !routeShipId || !inspectionPort) return
    const controller = new AbortController()
    inspectionPort.listCruisesForShip(routeShipId, controller.signal)
      .then(list => {
        if (controller.signal.aborted) return
        setInspCruises(list)
        setInspCruisesError(null)
        setInspSelectedCruiseId(prev => {
          if (prev && list.some(c => c.id === prev)) return prev
          const preferred =
            list.find(c => c.status === 'APPROVED')
            ?? list.find(c => c.status === 'PENDING_APPROVAL')
            ?? list.find(c => c.status === 'DRAFT')
            ?? list[0]
          return preferred?.id ?? ''
        })
        setInspCruisesSettledKey(inspCruisesReqKey)
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setInspCruises([])
        setInspCruisesError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách chuyến của tàu.')
        setInspCruisesSettledKey(inspCruisesReqKey)
      })
    return () => controller.abort()
  }, [inspCruisesReqKey, inspectionPort, routeShipId])

  const inspRecordReqKey = activeTab === 'inspections' && inspSelectedCruiseId && inspectionPort
    ? `${inspSelectedCruiseId}|${inspReloadTick}`
    : ''
  const inspRecordLoading = Boolean(inspRecordReqKey) && inspSettledKey !== inspRecordReqKey

  useEffect(() => {
    if (!inspRecordReqKey || !inspSelectedCruiseId || !inspectionPort) return
    const controller = new AbortController()
    inspectionPort.getInspection(inspSelectedCruiseId, controller.signal)
      .then(rec => {
        if (controller.signal.aborted) return
        setInspRecord(rec)
        const nextDrafts: Record<string, { passed: boolean; evidenceNote: string }> = {}
        for (const item of rec.items) {
          nextDrafts[item.itemCode] = { passed: item.passed, evidenceNote: item.evidenceNote ?? '' }
        }
        setInspDrafts(nextDrafts)
        setInspError(null)
        setInspSettledKey(inspRecordReqKey)
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setInspRecord(null)
        setInspError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải hồ sơ kiểm tra tàu trước khởi hành.')
        setInspSettledKey(inspRecordReqKey)
      })
    return () => controller.abort()
  }, [inspRecordReqKey, inspSelectedCruiseId, inspectionPort])

  async function handleSaveInspectionItem(item: ShipInspectionChecklistItem) {
    if (!inspectionPort || !inspSelectedCruiseId || inspSavingCode) return
    const draft = inspDrafts[item.itemCode] ?? { passed: item.passed, evidenceNote: item.evidenceNote ?? '' }
    setInspSavingCode(item.itemCode)
    setInspError(null)
    setInspFeedback(null)
    try {
      const updated = await inspectionPort.upsertItem({
        cruiseId: inspSelectedCruiseId,
        itemCode: item.itemCode,
        label: item.label,
        mandatory: item.mandatory,
        passed: draft.passed,
        evidenceNote: draft.evidenceNote,
      })
      setInspRecord(updated)
      const savedRow = updated.items.find(it => it.itemCode === item.itemCode)
      setInspDrafts(prev => {
        const next = { ...prev }
        if (savedRow) {
          next[item.itemCode] = { passed: savedRow.passed, evidenceNote: savedRow.evidenceNote ?? '' }
        }
        for (const it of updated.items) {
          if (!(it.itemCode in next)) {
            next[it.itemCode] = { passed: it.passed, evidenceNote: it.evidenceNote ?? '' }
          }
        }
        return next
      })
      setInspFeedback(`Đã lưu kết quả hạng mục "${item.label}".`)
    } catch (err) {
      setInspError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu kết quả hạng mục kiểm tra.')
    } finally {
      setInspSavingCode(null)
    }
  }

  const dirtyInspItems = (inspRecord?.items ?? []).filter(item => {
    const draft = inspDrafts[item.itemCode]
    if (!draft) return false
    return draft.passed !== item.passed || draft.evidenceNote.trim() !== (item.evidenceNote ?? '').trim()
  })
  const hasUnsavedInspDrafts = activeTab === 'inspections' && dirtyInspItems.length > 0
  const { prompt: unsavedInspPrompt } = useUnsavedFormGuard(hasUnsavedInspDrafts, inspSavingCode !== null)

  async function handleSaveAllInspectionDrafts() {
    if (!inspectionPort || !inspSelectedCruiseId || inspSavingCode || dirtyInspItems.length === 0) return
    setInspSavingCode('__batch__')
    setInspError(null)
    setInspFeedback(null)
    let savedCount = 0
    try {
      for (const item of dirtyInspItems) {
        const draft = inspDrafts[item.itemCode] ?? { passed: item.passed, evidenceNote: item.evidenceNote ?? '' }
        const updated = await inspectionPort.upsertItem({
          cruiseId: inspSelectedCruiseId,
          itemCode: item.itemCode,
          label: item.label,
          mandatory: item.mandatory,
          passed: draft.passed,
          evidenceNote: draft.evidenceNote,
        })
        savedCount += 1
        setInspRecord(updated)
        const savedRow = updated.items.find(it => it.itemCode === item.itemCode)
        if (savedRow) {
          setInspDrafts(prev => ({
            ...prev,
            [item.itemCode]: { passed: savedRow.passed, evidenceNote: savedRow.evidenceNote ?? '' },
          }))
        }
      }
      setInspFeedback(`Đã lưu tất cả ${savedCount} hạng mục kiểm tra T-3 vừa chỉnh sửa.`)
    } catch (err) {
      const msg = err instanceof CleanCoreApiError ? err.message : 'Không thể lưu tất cả hạng mục kiểm tra.'
      setInspError(
        savedCount > 0
          ? `Đã lưu thành công ${savedCount}/${dirtyInspItems.length} hạng mục; dừng lại do lỗi: ${msg}`
          : msg,
      )
    } finally {
      setInspSavingCode(null)
    }
  }

  function handleRequestTabSwitch(nextTab: ShipTab) {
    if (nextTab === activeTab) return
    if (hasUnsavedInspDrafts) {
      setPendingInspDiscard({ kind: 'tab', tab: nextTab })
      return
    }
    setActiveTab(nextTab)
  }

  const adHocIsCurrent = adHocInspState.cruiseId === inspSelectedCruiseId
  const newInspCode = adHocIsCurrent ? adHocInspState.code : ''
  const newInspLabel = adHocIsCurrent ? adHocInspState.label : ''
  const newInspMandatory = adHocIsCurrent ? adHocInspState.mandatory : true
  const newInspPassed = adHocIsCurrent ? adHocInspState.passed : false
  const newInspNote = adHocIsCurrent ? adHocInspState.note : ''
  const newInspFieldErrors = adHocIsCurrent ? adHocInspState.errors : {}

  function patchAdHocInsp(patch: Partial<Omit<typeof adHocInspState, 'cruiseId'>>) {
    setAdHocInspState(prev => {
      const base =
        prev.cruiseId === inspSelectedCruiseId
          ? prev
          : {
              cruiseId: inspSelectedCruiseId,
              code: '',
              label: '',
              mandatory: true,
              passed: false,
              note: '',
              errors: {},
            }
      return { ...base, ...patch }
    })
  }

  async function handleAddAdHocInspectionItem(e: FormEvent) {
    e.preventDefault()
    if (!inspectionPort || !inspSelectedCruiseId || inspSavingCode) return
    const code = newInspCode.trim().toUpperCase()
    const label = newInspLabel.trim()
    const nextErrors: { code?: string; label?: string } = {}
    if (!code) nextErrors.code = 'Vui lòng nhập mã hạng mục kiểm tra.'
    if (!label) nextErrors.label = 'Vui lòng nhập tên hạng mục kiểm tra.'
    if (nextErrors.code || nextErrors.label) {
      patchAdHocInsp({ errors: nextErrors })
      return
    }
    patchAdHocInsp({ errors: {} })
    setInspSavingCode('__new__')
    setInspError(null)
    setInspFeedback(null)
    try {
      const updated = await inspectionPort.upsertItem({
        cruiseId: inspSelectedCruiseId,
        itemCode: code,
        label,
        mandatory: newInspMandatory,
        passed: newInspPassed,
        evidenceNote: newInspNote.trim() || null,
      })
      setInspRecord(updated)
      const savedRow = updated.items.find(it => it.itemCode === code)
      setInspDrafts(prev => ({
        ...prev,
        ...(savedRow ? { [savedRow.itemCode]: { passed: savedRow.passed, evidenceNote: savedRow.evidenceNote ?? '' } } : {}),
      }))
      setAdHocInspState({
        cruiseId: inspSelectedCruiseId,
        code: '',
        label: '',
        mandatory: true,
        passed: false,
        note: '',
        errors: {},
      })
      setInspFeedback(`Đã bổ sung hạng mục kiểm tra "${label}".`)
    } catch (err) {
      setInspError(err instanceof CleanCoreApiError ? err.message : 'Không thể thêm hạng mục kiểm tra.')
    } finally {
      setInspSavingCode(null)
    }
  }

  function invalidateDraftPreview(shipId: string) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('casms:draft-preview-invalidate', { detail: { shipId } }))
    }
  }

  async function handleCreateShip(e: FormEvent) {
    e.preventDefault()
    if (mutating || createShipLockRef.current) return

    const nextErrors: Partial<Record<'model' | 'version' | 'code' | 'name' | 'regNo' | 'regCountry' | 'capacity' | 'speed', string>> = {}
    let firstInvalidId: string | null = null

    if (!selectedCreateModelId) {
      nextErrors.model = 'Vui lòng chọn mô hình tàu.'
      firstInvalidId ??= 'ship-model-select'
    } else if (createModelDetailLoading) {
      nextErrors.model = 'Đang xác minh chi tiết phiên bản của mô hình. Vui lòng chờ hoàn tất.'
      firstInvalidId ??= 'ship-model-select'
    } else if (!verifiedCreateDetail || verifiedCreateDetail.status !== 'ACTIVE') {
      nextErrors.model = 'Mô hình đã chọn chưa sẵn sàng hoặc đã ngừng sử dụng.'
      firstInvalidId ??= 'ship-model-select'
    }

    if (selectedCreateModelId && verifiedCreateDetail?.status === 'ACTIVE') {
      if (!selectedCreateVersion || selectedCreateVersion.modelId !== selectedCreateModelId) {
        nextErrors.version = 'Vui lòng chọn phiên bản mô hình đang hoạt động thuộc đúng mô hình đã chọn.'
        firstInvalidId ??= 'ship-model-version-select'
      }
    }

    if (!shipCode.trim()) {
      nextErrors.code = 'Vui lòng nhập mã tàu.'
      firstInvalidId ??= 'ship-code'
    }
    if (!shipName.trim()) {
      nextErrors.name = 'Vui lòng nhập tên tàu.'
      firstInvalidId ??= 'ship-name'
    }
    const trimmedRegNo = shipRegNo.trim().toUpperCase()
    if (!trimmedRegNo) {
      nextErrors.regNo = 'Vui lòng nhập số đăng ký tàu.'
      firstInvalidId ??= 'ship-reg'
    } else if (!/^[A-Z0-9][A-Z0-9_.-]{1,59}$/.test(trimmedRegNo)) {
      nextErrors.regNo = 'Số đăng ký tàu gồm 2–60 ký tự in hoa (A–Z, 0–9, _, ., -), không chứa khoảng trắng (ví dụ: QN-8688 hoặc IMO-9123456).'
      firstInvalidId ??= 'ship-reg'
    }
    const trimmedRegCountry = shipRegCountry.trim()
    if (!trimmedRegCountry) {
      nextErrors.regCountry = 'Vui lòng nhập quốc gia đăng ký.'
      firstInvalidId ??= 'ship-country'
    } else if (!/^[A-Za-z]{2}$/.test(trimmedRegCountry)) {
      nextErrors.regCountry = 'Nhập mã quốc gia ISO gồm 2 chữ cái (ví dụ: VN, SG).'
      firstInvalidId ??= 'ship-country'
    }

    const rawCap = shipCapacity.trim()
    const isPositiveInt = /^[1-9]\d*$/.test(rawCap)
    const cap = isPositiveInt ? Number(rawCap) : NaN
    if (!rawCap) {
      nextErrors.capacity = 'Vui lòng nhập sức chứa khai thác.'
      firstInvalidId ??= 'ship-cap'
    } else if (!isPositiveInt || !Number.isSafeInteger(cap) || cap < 1) {
      nextErrors.capacity = 'Sức chứa khai thác phải là số nguyên dương (từ 1 trở lên, không nhập số lẻ).'
      firstInvalidId ??= 'ship-cap'
    } else if (selectedDesignCapacity !== null && cap > selectedDesignCapacity) {
      nextErrors.capacity = `Sức chứa khai thác không được vượt quá ${selectedDesignCapacity.toLocaleString('vi-VN')} khách theo thiết kế của mô hình này.`
      firstInvalidId ??= 'ship-cap'
    }

    const speedCheck = validateShipSpeedInput({
      maxSpeedRaw: shipMaxSpeed,
      maxSpeedSource: shipMaxSpeedSource,
      cruisingSpeedRaw: shipCruisingSpeed,
      cruisingSpeedSource: shipCruisingSpeedSource,
      requireMaxSource: Boolean(shipMaxSpeed.trim()),
      requireCruisingSource: Boolean(shipCruisingSpeed.trim()),
    })
    if (!speedCheck.valid) {
      nextErrors.speed = speedCheck.error ?? 'Thông số tốc độ không hợp lệ.'
      firstInvalidId ??= 'ship-max-speed'
    }

    if (Object.keys(nextErrors).length > 0 || !selectedCreateVersion) {
      setCreateFieldErrors(nextErrors)
      setModalError(
        nextErrors.model
          ?? nextErrors.version
          ?? nextErrors.capacity
          ?? nextErrors.speed
          ?? 'Vui lòng kiểm tra lại các thông tin bắt buộc trước khi tạo tàu.',
      )
      if (firstInvalidId) {
        const targetId = firstInvalidId
        requestAnimationFrame(() => {
          const el = document.getElementById(targetId)
          el?.focus()
          const fieldBox = el?.closest('[data-field-group]') ?? el?.parentElement
          fieldBox?.scrollIntoView({ block: 'center', behavior: 'auto' })
        })
      }
      return
    }

    createShipLockRef.current = true
    setMutating(true)
    setCreateFieldErrors({})
    setModalError(null)
    setStaleConflict(false)
    try {
      const created = await createShip({
        code: shipCode.trim(),
        name: shipName.trim(),
        modelVersionId: selectedCreateVersion.id,
        registrationNumber: shipRegNo.trim(),
        registrationCountry: shipRegCountry.trim() || 'VN',
        operatingCapacity: cap,
        ...(speedCheck.maxSpeedKnots !== null
          ? { maxSpeedKnots: speedCheck.maxSpeedKnots, maxSpeedSource: shipMaxSpeedSource.trim() }
          : {}),
        ...(speedCheck.cruisingSpeedKnots !== null
          ? { cruisingSpeedKnots: speedCheck.cruisingSpeedKnots, cruisingSpeedSource: shipCruisingSpeedSource.trim() }
          : {}),
      })
      setSelectedShip(created)
      setActiveTab('overview')
      setFeedback(null)
      setProvisionPending({
        shipId: created.id,
        shipName: created.name,
        shipCode: created.code,
        modelVersionId: created.modelVersionId,
      })
      setModal(null)
      navigate(`${basePath}/${created.id}`)
    } catch (err) {
      if (err instanceof CleanCoreApiError && (err.kind === 'timeout' || err.kind === 'network')) {
        setModalError(
          'Mất kết nối hoặc quá thời gian chờ khi tạo tàu. Hệ thống không tự gửi lại để tránh trùng lặp — vui lòng kiểm tra danh sách tàu trước khi thử lại.',
        )
      } else if (err instanceof CleanCoreApiError && err.code) {
        setModalError(err.message)
        if (err.code === 'SHIP_CODE_ALREADY_EXISTS' || err.field === 'code') {
          setCreateFieldErrors({ code: err.message })
          requestAnimationFrame(() => document.getElementById('ship-code')?.focus())
        } else if (
          err.code === 'REGISTRATION_NUMBER_ALREADY_EXISTS'
          || err.code === 'INVALID_REGISTRATION_NUMBER'
          || err.field === 'registrationNumber'
        ) {
          setCreateFieldErrors({ regNo: err.message })
          requestAnimationFrame(() => document.getElementById('ship-reg')?.focus())
        } else if (err.code === 'INVALID_REGISTRATION_COUNTRY' || err.field === 'registrationCountry') {
          setCreateFieldErrors({ regCountry: err.message })
          requestAnimationFrame(() => document.getElementById('ship-country')?.focus())
        }
      } else if (err instanceof CleanCoreApiError && err.status === 409) {
        setModalError(
          `${err.message} Dữ liệu mô hình hoặc mã tàu có thể đã thay đổi — vui lòng kiểm tra lại thông tin đã nhập và xác nhận lại (hệ thống không tự gửi lại).`,
        )
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo tàu mới.')
      }
    } finally {
      createShipLockRef.current = false
      setMutating(false)
    }
  }

  const editShipDesignCap =
    selectedShip && editShipDesignCapState.versionId === selectedShip.modelVersionId
      ? editShipDesignCapState.capacity
      : null

  useEffect(() => {
    if (modal !== 'edit-ship' || !selectedShip || !modelBinding) return
    if (modelBinding.modelVersionId !== selectedShip.modelVersionId) return
    if (editShipDesignCapState.versionId === selectedShip.modelVersionId) return
    const controller = new AbortController()
    const targetVersionId = selectedShip.modelVersionId
    getModelVersion({
      modelId: modelBinding.modelId,
      versionId: targetVersionId,
      signal: controller.signal,
    })
      .then(ver => {
        if (!controller.signal.aborted) {
          setEditShipDesignCapState({ versionId: targetVersionId, capacity: ver.manifest.capacity })
        }
      })
      .catch(() => {
        // Non-blocking capacity hint lookup
      })
    return () => controller.abort()
  }, [modal, selectedShip, modelBinding, editShipDesignCapState.versionId])

  async function handleEditShip(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedShip) return
    const cap = Number(shipCapacity)
    if (!shipName.trim() || !Number.isInteger(cap) || cap < 1) {
      setModalError('Vui lòng nhập tên tàu và sức chứa khai thác hợp lệ.')
      return
    }
    if (editShipDesignCap !== null && cap > editShipDesignCap) {
      setModalError(
        `Sức chứa khai thác (${cap.toLocaleString('vi-VN')} khách) không được vượt quá sức chứa thiết kế của mô hình (${editShipDesignCap.toLocaleString('vi-VN')} khách).`,
      )
      return
    }

    const prevMaxStr = selectedShip.maxSpeedKnots !== null ? String(selectedShip.maxSpeedKnots) : ''
    const prevMaxSrc = selectedShip.maxSpeedSource ?? ''
    const prevCruiseStr = selectedShip.cruisingSpeedKnots !== null ? String(selectedShip.cruisingSpeedKnots) : ''
    const prevCruiseSrc = selectedShip.cruisingSpeedSource ?? ''

    if (selectedShip.maxSpeedKnots !== null && !shipMaxSpeed.trim()) {
      setModalError('Tốc độ tối đa đã cấu hình không thể xóa trắng; hãy giữ nguyên giá trị cũ hoặc nhập tốc độ mới kèm nguồn xác minh.')
      return
    }
    if (selectedShip.cruisingSpeedKnots !== null && !shipCruisingSpeed.trim()) {
      setModalError('Tốc độ hành trình đã cấu hình không thể xóa trắng; hãy giữ nguyên giá trị cũ hoặc nhập tốc độ mới kèm nguồn xác minh.')
      return
    }

    const maxChanged = shipMaxSpeed.trim() !== prevMaxStr || shipMaxSpeedSource.trim() !== prevMaxSrc
    const cruiseChanged = shipCruisingSpeed.trim() !== prevCruiseStr || shipCruisingSpeedSource.trim() !== prevCruiseSrc

    let maxSpeedPayload: { maxSpeedKnots?: number; maxSpeedSource?: string } = {}
    let cruisingSpeedPayload: { cruisingSpeedKnots?: number; cruisingSpeedSource?: string } = {}

    if (maxChanged || cruiseChanged) {
      const speedCheck = validateShipSpeedInput({
        maxSpeedRaw: maxChanged ? shipMaxSpeed : selectedShip.maxSpeedKnots,
        maxSpeedSource: maxChanged ? shipMaxSpeedSource : selectedShip.maxSpeedSource,
        cruisingSpeedRaw: cruiseChanged ? shipCruisingSpeed : selectedShip.cruisingSpeedKnots,
        cruisingSpeedSource: cruiseChanged ? shipCruisingSpeedSource : selectedShip.cruisingSpeedSource,
        requireMaxSource: maxChanged && Boolean(shipMaxSpeed.trim()),
        requireCruisingSource: cruiseChanged && Boolean(shipCruisingSpeed.trim()),
        effectiveMaxSpeedKnots: selectedShip.maxSpeedKnots,
      })
      if (!speedCheck.valid) {
        setModalError(speedCheck.error)
        return
      }
      if (maxChanged && speedCheck.maxSpeedKnots !== null) {
        maxSpeedPayload = { maxSpeedKnots: speedCheck.maxSpeedKnots, maxSpeedSource: shipMaxSpeedSource.trim() }
      }
      if (cruiseChanged && speedCheck.cruisingSpeedKnots !== null) {
        cruisingSpeedPayload = { cruisingSpeedKnots: speedCheck.cruisingSpeedKnots, cruisingSpeedSource: shipCruisingSpeedSource.trim() }
      }
    }

    setMutating(true)
    setModalError(null)
    setStaleConflict(false)
    try {
      const updated = await patchShip({
        shipId: selectedShip.id,
        name: shipName,
        operatingCapacity: cap,
        status: shipStatus,
        revision: selectedShip.revision,
        ...maxSpeedPayload,
        ...cruisingSpeedPayload,
      })
      setSelectedShip(updated)
      invalidateDraftPreview(updated.id)
      setFeedback({ title: 'Đã cập nhật thông tin tàu', message: `Thông tin tàu ${updated.name} đã được lưu.` })
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.status === 409 && (err.code === 'REVISION_CONFLICT' || err.code === 'STALE_REVISION')) {
        setStaleConflict(true)
        setModalError('Thông tin tàu đã thay đổi. Tải lại để xem bản mới nhất.')
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật thông tin tàu.')
      }
    } finally {
      setMutating(false)
    }
  }

  async function handlePatchPlanningSpeed(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedShip) return
    const check = validateShipSpeedInput({
      cruisingSpeedRaw: planningSpeedKnots,
      cruisingSpeedSource: planningSpeedSource,
      requireCruisingSource: true,
      effectiveMaxSpeedKnots: selectedShip.maxSpeedKnots,
    })
    if (!check.valid || check.cruisingSpeedKnots === null) {
      setModalError(check.error ?? 'Vui lòng nhập tốc độ hành trình hợp lệ và nguồn xác minh.')
      return
    }
    setMutating(true)
    setModalError(null)
    setStaleConflict(false)
    try {
      const updated = await patchShipPlanningSpeed({
        shipId: selectedShip.id,
        revision: selectedShip.revision,
        cruisingSpeedKnots: check.cruisingSpeedKnots,
        cruisingSpeedSource: planningSpeedSource.trim(),
        reason: planningSpeedReason.trim() || undefined,
      })
      setSelectedShip(updated)
      invalidateDraftPreview(updated.id)
      setFeedback({
        title: 'Đã cập nhật tốc độ lập kế hoạch',
        message: `Tốc độ hành trình của tàu ${updated.name} đã cập nhật thành ${updated.cruisingSpeedKnots ?? check.cruisingSpeedKnots} kn. Các lịch trình đã phê duyệt không bị thay đổi.`,
      })
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.status === 409) {
        setStaleConflict(true)
        setModalError('Thông tin tàu đã thay đổi. Tải lại để xem bản mới nhất.')
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật tốc độ lập kế hoạch.')
      }
    } finally {
      setMutating(false)
    }
  }

  async function handleCreateCabin(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedShip) return
    if (!cabinCode.trim() || !cabinDeckCode || !cabinTypeId) {
      setModalError('Vui lòng chọn boong, hạng phòng và nhập mã phòng.')
      return
    }
    setMutating(true)
    setModalError(null)
    try {
      const created = await createShipCabin({
        shipId: selectedShip.id,
        cabinTypeId,
        deckCode: cabinDeckCode,
        code: cabinCode,
        modelCabinCode: cabinModelCode || undefined,
      })
      const typeName = cabinTypeById.get(created.cabinTypeId)?.name ?? created.cabinTypeCode
      setFeedback({
        title: 'Đã khai báo phòng mới',
        message: `Đã thêm phòng ${created.code}, hạng ${typeName}, tại ${formatDeckCodeOrFallback(created.deckCode)}.`,
        shipId: selectedShip.id,
        tab: 'cabins',
      })
      setModal(null)
      void refreshCabinsOnly(selectedShip.id)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể thêm phòng trên tàu.')
    } finally {
      setMutating(false)
    }
  }

  async function handleEditCabin(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedShip || !editCabinTarget) return
    setMutating(true)
    setModalError(null)
    try {
      const prevModelCode = (editCabinTarget.modelCabinCode ?? '').trim()
      const nextModelCode = cabinModelCode.trim()
      // U03-04 #4 (CruisePlanningService.java L161-163):
      // - unchanged -> omit field (undefined)
      // - explicitly cleared -> send '' (empty string so BE unlinks!)
      // - changed -> send new code
      const modelCabinCodePatch =
        nextModelCode === prevModelCode
          ? undefined
          : nextModelCode === ''
            ? ''
            : nextModelCode

      const updated = await patchShipCabin({
        shipId: selectedShip.id,
        cabinId: editCabinTarget.id,
        cabinTypeId: cabinTypeId !== editCabinTarget.cabinTypeId ? cabinTypeId : undefined,
        status: editCabinStatus !== editCabinTarget.status ? editCabinStatus : undefined,
        modelCabinCode: modelCabinCodePatch,
        revision: editCabinTarget.revision,
      })
      const affectedNote = updated.affectedDraftCruiseIds.length > 0
        ? ` (${updated.affectedDraftCruiseIds.length} chuyến nháp đang tham chiếu cần rà soát lại.)`
        : ''
      setFeedback({ title: 'Đã cập nhật phòng', message: `Phòng ${updated.code} đã được cập nhật.${affectedNote}`, shipId: selectedShip.id, tab: 'cabins' })
      setModal(null)
      void refreshCabinsOnly(selectedShip.id)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật phòng.')
    } finally {
      setMutating(false)
    }
  }

  async function handleCreateMaintenance(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedShip) return
    const trimmedReason = maintReason.trim()
    if (!maintStartsAt || !maintEndsAt || !trimmedReason) {
      setModalError('Vui lòng nhập đầy đủ thời gian bắt đầu, kết thúc và lý do bảo trì.')
      return
    }
    if (trimmedReason.length > 1000) {
      setModalError('Lý do bảo trì không được vượt quá 1.000 ký tự.')
      return
    }
    let startsAtIso: string
    let endsAtIso: string
    try {
      startsAtIso = wallTimeToInstant(maintStartsAt, SHIP_TIME_ZONE)
      endsAtIso = wallTimeToInstant(maintEndsAt, SHIP_TIME_ZONE)
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Ngày hoặc giờ bảo trì không hợp lệ (dd/MM/yyyy HH:mm).')
      return
    }
    const startMs = Date.parse(startsAtIso)
    const endMs = Date.parse(endsAtIso)
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      setModalError('Thời điểm kết thúc bảo trì phải sau thời điểm bắt đầu.')
      return
    }
    if (maintScope === 'CABIN' && !maintCabinId) {
      setModalError('Vui lòng chọn phòng cần bảo trì.')
      return
    }
    if (maintScope === 'AREA' && !maintAreaId) {
      setModalError('Vui lòng chọn khu vực cần bảo trì.')
      return
    }
    setMutating(true)
    setModalError(null)
    setMaintBlockers([])
    try {
      await createShipMaintenanceBlock({
        shipId: selectedShip.id,
        scopeType: maintScope,
        shipCabinId: maintScope === 'CABIN' ? maintCabinId : null,
        shipAreaId: maintScope === 'AREA' ? maintAreaId : null,
        startsAt: startsAtIso,
        endsAt: endsAtIso,
        reason: trimmedReason,
      })
      setFeedback({
        title: 'Đã tạo lịch bảo trì',
        message: 'Khung thời gian bảo trì đã được ghi nhận vào kế hoạch khả dụng của tàu.',
        shipId: selectedShip.id,
        tab: 'maintenance',
      })
      setModal(null)
      void refreshMaintenanceOnly(selectedShip.id)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.code === 'MAINTENANCE_OVERLAPS_COMMITTED_CRUISE') {
        setMaintBlockers(err.blockers ?? [])
        setModalError(
          'Khung thời gian bảo trì bị trùng với chuyến du thuyền đã cam kết bên dưới. Vui lòng chọn khoảng thời gian khác (hệ thống không tự hủy chuyến).',
        )
      } else {
        setMaintBlockers([])
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo lịch bảo trì.')
      }
    } finally {
      setMutating(false)
    }
  }

  async function handleCancelMaintenance(block: FleetMaintenanceBlock) {
    if (mutating || !selectedShip) return
    setMutating(true)
    setMaintenanceActionError(null)
    try {
      await cancelShipMaintenanceBlock({ shipId: selectedShip.id, blockId: block.id, revision: block.revision })
      setFeedback({
        title: 'Đã hủy lịch bảo trì',
        message: 'Lịch bảo trì đã chuyển sang trạng thái Đã hủy.',
        shipId: selectedShip.id,
        tab: 'maintenance',
      })
      setCancelMaintTarget(null)
      setModal(null)
      void refreshMaintenanceOnly(selectedShip.id)
    } catch (err) {
      const msg =
        err instanceof CleanCoreApiError && err.status === 409
          ? 'Không thể hủy lịch bảo trì vì lịch đã kết thúc hoặc vừa có thay đổi. Danh sách đang được tải lại.'
          : err instanceof CleanCoreApiError
            ? err.message
            : 'Không thể hủy lịch bảo trì.'
      setMaintenanceActionError(msg)
      setCancelMaintTarget(null)
      setModal(null)
      if (err instanceof CleanCoreApiError && err.status === 409) {
        void refreshMaintenanceOnly(selectedShip.id)
      }
    } finally {
      setMutating(false)
    }
  }

  async function handleProvisionPosCredential(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedShip || !deviceTarget) return
    const ttl = Number(posCredTtlHours)
    if (!posCredTtlHours.trim() || !Number.isInteger(ttl) || ttl < 1 || ttl > 720) {
      setModalError('Thời hạn hiệu lực khóa phải là số nguyên từ 1 đến 720 giờ.')
      return
    }
    setMutating(true)
    setModalError(null)
    setIssuedPosCred(null)
    setPosTokenCopied(false)
    try {
      const res = await provisionPosDeviceCredential({
        shipId: selectedShip.id,
        deviceId: deviceTarget.id,
        ttlHours: ttl,
      })
      setIssuedPosCred(res)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cấp khóa thiết bị POS.')
    } finally {
      setMutating(false)
    }
  }

  async function handleRevokePosCredential() {
    if (mutating || !selectedShip || !deviceTarget) return
    setMutating(true)
    setModalError(null)
    try {
      await revokePosDeviceCredential({ shipId: selectedShip.id, deviceId: deviceTarget.id })
      setFeedback({
        title: 'Đã thu hồi khóa POS',
        message: `Toàn bộ khóa truy cập đang hoạt động của thiết bị ${deviceTarget.code} đã bị thu hồi.`,
        shipId: selectedShip.id,
        tab: 'devices',
      })
      setModal(null)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể thu hồi khóa thiết bị POS.')
    } finally {
      setMutating(false)
    }
  }

  function openPosScopeModal(shipId: string, dev: FleetDevice) {
    setDeviceTarget(dev)
    setPosScopePlacements([])
    setPosScopeSelectedIds([])
    setPosScopeHydrated(false)
    setPosScopeRemovedStaleCount(0)
    setPosScopeError(null)
    setModalError(null)
    setPosScopeLoading(true)
    setModal('pos-scope')
    setPosScopeRequest(prev => ({
      shipId,
      deviceId: dev.id,
      currentPlacementId: dev.currentPlacementId,
      knownAreaId: deviceAreaById[dev.id] ?? null,
      seq: (prev?.seq ?? 0) + 1,
    }))
  }

  useEffect(() => {
    if (!posScopeRequest) return
    const { shipId, deviceId, currentPlacementId, knownAreaId } = posScopeRequest
    const controller = new AbortController()
    let active = true
    ;(async () => {
      try {
        let placedAreaId: string | null = knownAreaId
        if (!placedAreaId && currentPlacementId) {
          const placement = await getDevicePlacement({
            shipId,
            placementId: currentPlacementId,
            signal: controller.signal,
          })
          if (!active || controller.signal.aborted) return
          placedAreaId = placement.shipAreaId
          setDetailSlice(prev =>
            prev.shipId === shipId
              ? { ...prev, deviceAreaById: { ...prev.deviceAreaById, [deviceId]: placement.shipAreaId } }
              : prev,
          )
        }
        let scopeSupported = true
        const [scopeResult, collected] = await Promise.all([
          getPosDeviceOfferingScope({ shipId, deviceId, signal: controller.signal }).catch(err => {
            if (err instanceof CleanCoreApiError && (err.status === 404 || err.status === 405)) {
              scopeSupported = false
              return { deviceId, shipId, offeringIds: [] as readonly string[] }
            }
            throw err
          }),
          (async () => {
            const items: FleetOfferingLocation[] = []
            const seenIds = new Set<string>()
            for (let pageIdx = 0; pageIdx < 20; pageIdx += 1) {
              const batch = await listShipOfferingPlacements({
                shipId,
                status: 'ACTIVE',
                page: pageIdx,
                size: 50,
                signal: controller.signal,
              })
              for (const item of batch.items) {
                if (!seenIds.has(item.id)) {
                  seenIds.add(item.id)
                  items.push(item)
                }
              }
              if (items.length >= batch.total || batch.items.length === 0) break
            }
            return items
          })(),
        ])
        if (!active || controller.signal.aborted) return
        const eligibleRaw = collected.filter(p =>
          p.status === 'ACTIVE' && (!placedAreaId || p.shipAreaId === placedAreaId),
        )
        const reconciled = reconcilePosScopeSelection(eligibleRaw, scopeResult.offeringIds)
        setPosScopePlacements(reconciled.uniquePlacements)
        setPosScopeSelectedIds(reconciled.validSelectedIds)
        setPosScopeRemovedStaleCount(reconciled.removedStaleCount)
        setPosScopeHydrated(scopeSupported)
      } catch (err) {
        if (!active || controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setPosScopeError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách dịch vụ bố trí trên tàu.')
      } finally {
        if (active && !controller.signal.aborted) setPosScopeLoading(false)
      }
    })()
    return () => {
      active = false
      controller.abort()
    }
  }, [posScopeRequest])

  async function openModelCutoverModal(ship: FleetShip) {
    cutoverAbortRef.current?.abort()
    cutoverVersionsAbortRef.current?.abort()
    const controller = new AbortController()
    cutoverAbortRef.current = controller
    const seq = ++cutoverSeqRef.current
    setCutoverBindings([])
    setCutoverModels([])
    setCutoverSelectedModelId('')
    setCutoverVersions([])
    setCutoverTargetVersionId('')
    setCutoverTargetCap(String(ship.operatingCapacity))
    setCutoverReason('')
    setCutoverDryRun(null)
    setModalError(null)
    setCutoverLoading(true)
    setModal('model-cutover')
    try {
      const [bindings, allModels] = await Promise.all([
        listShipModelBindings({ shipId: ship.id, signal: controller.signal }),
        listAllFleetPages(
          (p, s, sig) => listShipModels({ page: p, size: s, signal: sig }),
          { pageSize: 50, maxPages: 20, signal: controller.signal, codePrefix: 'CUTOVER_MODELS', entityLabel: 'mô hình tàu' },
        ),
      ])
      if (controller.signal.aborted || seq !== cutoverSeqRef.current) return
      setCutoverBindings(bindings)
      setCutoverModels(allModels.filter(m => m.status === 'ACTIVE'))
    } catch (err) {
      if (controller.signal.aborted || seq !== cutoverSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải lịch sử gắn mô hình tàu.')
    } finally {
      if (seq === cutoverSeqRef.current) setCutoverLoading(false)
    }
  }

  async function handleSelectCutoverModel(modelId: string) {
    cutoverVersionsAbortRef.current?.abort()
    const seq = ++cutoverVersionsSeqRef.current
    setCutoverSelectedModelId(modelId)
    setCutoverVersions([])
    setCutoverTargetVersionId('')
    setCutoverDryRun(null)
    setModalError(null)
    if (!modelId) {
      setCutoverVersionsLoading(false)
      return
    }
    const controller = new AbortController()
    cutoverVersionsAbortRef.current = controller
    setCutoverVersionsLoading(true)
    try {
      const allVersions = await listAllFleetPages(
        (p, s, sig) => listModelVersions({ modelId, page: p, size: s, signal: sig }),
        { pageSize: 50, maxPages: 20, signal: controller.signal, codePrefix: 'CUTOVER_VERSIONS', entityLabel: 'phiên bản mô hình' },
      )
      if (controller.signal.aborted || seq !== cutoverVersionsSeqRef.current) return
      const sorted = [...allVersions].sort((a, b) => b.version - a.version)
      setCutoverVersions(sorted)
      if (sorted.length > 0) setCutoverTargetVersionId(sorted[0].id)
    } catch (err) {
      if (controller.signal.aborted || seq !== cutoverVersionsSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách phiên bản mô hình.')
    } finally {
      if (seq === cutoverVersionsSeqRef.current) setCutoverVersionsLoading(false)
    }
  }

  async function handleDryRunCutover() {
    if (mutating || !selectedShip || !cutoverTargetVersionId) return
    const capTrim = cutoverTargetCap.trim()
    const parsedCap = capTrim ? Number(capTrim) : null
    if (parsedCap !== null && (!Number.isInteger(parsedCap) || parsedCap < 1)) {
      setModalError('Sức chứa khai thác mục tiêu phải là số nguyên dương.')
      return
    }
    setMutating(true)
    setModalError(null)
    setCutoverDryRun(null)
    try {
      const preview = await dryRunShipModelCutover({
        shipId: selectedShip.id,
        targetModelVersionId: cutoverTargetVersionId,
        targetOperatingCapacity: parsedCap,
      })
      setCutoverDryRun(preview)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể chạy thử chuyển đổi phiên bản mô hình.')
    } finally {
      setMutating(false)
    }
  }

  async function handleApplyCutover(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedShip || !cutoverDryRun || !cutoverDryRun.eligible) return
    if (!cutoverReason.trim()) {
      setModalError('Vui lòng nhập lý do chuyển đổi phiên bản mô hình.')
      return
    }
    setMutating(true)
    setModalError(null)
    try {
      const res = await applyShipModelCutover({
        shipId: selectedShip.id,
        targetModelVersionId: cutoverDryRun.targetModelVersionId,
        targetOperatingCapacity: cutoverDryRun.targetOperatingCapacity,
        revision: cutoverDryRun.shipRevision,
        planHash: cutoverDryRun.planHash,
        reason: cutoverReason.trim(),
      })
      setFeedback({
        title: 'Đã chuyển đổi phiên bản mô hình tàu',
        message: `Tàu ${selectedShip.name} đã chuyển sang phiên bản mới (${res.materializedCabins} phòng, ${res.materializedAreas} khu vực đồng bộ).`,
      })
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể áp dụng chuyển đổi mô hình tàu.')
    } finally {
      setMutating(false)
    }
  }

  async function handleSavePosScope(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedShip || !deviceTarget) return
    setMutating(true)
    setModalError(null)
    try {
      const saved = await setPosDeviceOfferingScope({
        shipId: selectedShip.id,
        deviceId: deviceTarget.id,
        offeringIds: posScopeSelectedIds,
      })
      setFeedback({
        title: 'Đã cập nhật phạm vi dịch vụ POS',
        message: `Thiết bị ${deviceTarget.code} hiện được gắn ${saved.offeringIds.length} dịch vụ được phép quét.`,
        shipId: selectedShip.id,
        tab: 'devices',
      })
      setModal(null)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật phạm vi dịch vụ cho thiết bị POS.')
    } finally {
      setMutating(false)
    }
  }

  async function handleEditArea(e: FormEvent) {
    e.preventDefault()
    if (mutating || areaDetailLoading || areaDetailLoadFailed || !selectedShip || !editAreaTarget) return
    const parsedCap = areaCap.trim() === '' ? null : Number(areaCap)
    if (parsedCap !== null && (!Number.isInteger(parsedCap) || parsedCap < 1)) {
      setModalError('Sức chứa khu vực phải là số nguyên dương hoặc để trống.')
      return
    }
    setMutating(true)
    setModalError(null)
    try {
      const updated = await patchShipArea({
        shipId: selectedShip.id,
        areaId: editAreaTarget.id,
        operatingCapacity: parsedCap,
        status: areaStatus,
        revision: editAreaTarget.revision,
        exclusiveOccupancy: areaExclusive,
      })
      setFeedback({
        title: 'Đã cập nhật khu vực',
        message: `Khu vực ${updated.name} đã được cập nhật.`,
        shipId: selectedShip.id,
        tab: 'areas',
      })
      setModal(null)
      void refreshAreasOnly(selectedShip.id)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật khu vực.')
    } finally {
      setMutating(false)
    }
  }

  async function handleRegisterDevice(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedShip) return
    if (!devCode.trim() || !devSerial.trim() || !posTypeByCode.has(devType)) {
      setModalError('Vui lòng nhập đầy đủ mã thiết bị, số sê-ri và loại thiết bị.')
      return
    }
    setMutating(true)
    setModalError(null)
    try {
      const created = await registerShipDevice({
        shipId: selectedShip.id,
        code: devCode,
        serialNumber: devSerial,
        deviceType: devType,
        deviceModel: devModel,
      })
      setDetailSlice(prev => {
        if (prev.shipId !== selectedShip.id) return prev
        const exists = prev.devices.some(d => d.id === created.id)
        const nextDevices = exists
          ? prev.devices.map(d => (d.id === created.id ? created : d))
          : [created, ...prev.devices].slice(0, 20)
        return {
          ...prev,
          devices: nextDevices,
          devicesTotal: exists ? (prev.devicesTotal ?? nextDevices.length) : (prev.devicesTotal ?? prev.devices.length) + 1,
          devicesStatus: 'loaded',
          devicesError: null,
        }
      })
      setFeedback({
        title: 'Đã đăng ký thiết bị',
        message: `Thiết bị ${created.code} đã được thêm vào tàu.`,
        shipId: selectedShip.id,
        tab: 'devices',
      })
      setModal(null)
      await refreshDevicesOnly(selectedShip.id)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể đăng ký thiết bị.')
    } finally {
      setMutating(false)
    }
  }

  async function handleMoveDevice(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedShip || !deviceTarget || !moveAreaId) {
      setModalError('Vui lòng chọn khu vực đích trên tàu.')
      return
    }
    setMutating(true)
    setModalError(null)
    try {
      const wasPlaced = Boolean(deviceTarget.currentPlacementId)
      const moved = await moveShipDevice({
        shipId: selectedShip.id,
        deviceId: deviceTarget.id,
        shipAreaId: moveAreaId,
        revision: deviceTarget.revision,
      })
      setDetailSlice(prev => {
        if (prev.shipId !== selectedShip.id) return prev
        return {
          ...prev,
          devices: prev.devices.map(d => (
            d.id === deviceTarget.id
              ? { ...d, currentPlacementId: moved.id, revision: d.revision + 1 }
              : d
          )),
          deviceAreaById: {
            ...prev.deviceAreaById,
            [deviceTarget.id]: moved.shipAreaId || moveAreaId,
          },
        }
      })
      setFeedback({
        title: 'Đã bố trí thiết bị',
        message: wasPlaced
          ? `Thiết bị ${deviceTarget.code} đã được chuyển vị trí thành công. Các phạm vi dịch vụ thuộc khu vực cũ đã được tự động gỡ — hãy mở "Phạm vi dịch vụ POS" để gán dịch vụ tại khu vực mới.`
          : `Thiết bị ${deviceTarget.code} đã được bố trí vào khu vực mới thành công.`,
        shipId: selectedShip.id,
        tab: 'devices',
      })
      setModal(null)
      await refreshDevicesOnly(selectedShip.id)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể chuyển vị trí thiết bị.')
    } finally {
      setMutating(false)
    }
  }

  async function handleDeviceStatus(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedShip || !deviceTarget) return
    setMutating(true)
    setModalError(null)
    try {
      await patchShipDeviceStatus({
        shipId: selectedShip.id,
        deviceId: deviceTarget.id,
        status: nextDevStatus,
        revision: deviceTarget.revision,
      })
      setDetailSlice(prev => {
        if (prev.shipId !== selectedShip.id) return prev
        return {
          ...prev,
          devices: prev.devices.map(d => (
            d.id === deviceTarget.id ? { ...d, status: nextDevStatus, revision: d.revision + 1 } : d
          )),
        }
      })
      setFeedback({
        title: 'Đã đổi trạng thái thiết bị',
        message: `Thiết bị ${deviceTarget.code} đã chuyển sang ${FLEET_DEVICE_STATUS_LABELS[nextDevStatus] ?? 'trạng thái mới'}.`,
        shipId: selectedShip.id,
        tab: 'devices',
      })
      setModal(null)
      await refreshDevicesOnly(selectedShip.id)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật trạng thái thiết bị.')
    } finally {
      setMutating(false)
    }
  }

  async function handleHandoff(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedShip || !handoffCandidate || !opsReason.trim()) {
      setModalError('Vui lòng chọn Quản lý tàu tiếp nhận và nhập lý do bàn giao.')
      return
    }
    const activeManager = managerHistory.find(h => h.assignmentStatus === 'ACTIVE')
    if (activeManager && handoffCandidate.id === activeManager.managerUserId) {
      setModalError('Người được chọn hiện đã là Quản lý tàu đang phụ trách tàu này. Vui lòng chọn Quản lý tàu khác.')
      return
    }
    if (opsReason.trim().length > 1000) {
      setModalError('Lý do bàn giao không được vượt quá 1.000 ký tự.')
      return
    }
    setMutating(true)
    setModalError(null)
    try {
      const updated = await reassignShipManager({
        shipId: selectedShip.id,
        managerUserId: handoffCandidate.id,
        reason: opsReason,
        revision: selectedShip.revision,
      })
      setSelectedShip(updated)
      setFeedback({ title: 'Đã bàn giao quản lý tàu', message: `Tàu ${updated.name} đã được bàn giao cho ${handoffCandidate.username}.` })
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể bàn giao quản lý tàu.')
    } finally {
      setMutating(false)
    }
  }

  async function handleDecommission(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedShip || !opsReason.trim()) {
      setModalError('Vui lòng nhập lý do ngừng khai thác vĩnh viễn.')
      return
    }
    setMutating(true)
    setModalError(null)
    try {
      const updated = await decommissionShip({
        shipId: selectedShip.id,
        reason: opsReason,
        revision: selectedShip.revision,
      })
      setSelectedShip(updated)
      setFeedback({ title: 'Đã ngừng khai thác tàu', message: `Tàu ${updated.name} đã chuyển sang trạng thái ngừng khai thác vĩnh viễn.` })
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể ngừng khai thác tàu.')
    } finally {
      setMutating(false)
    }
  }

  const total = shipsPage?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / 20))
  const isDetailView = Boolean(routeShipId)
  const activeShip = isDetailView && selectedShip?.id === routeShipId ? selectedShip : null

  if (invalidRouteShipId) {
    return (
      <div className={styles.stack}>
        <PageHeader
          title="Mã tàu không hợp lệ"
        />
        <Panel>
          <Empty title="Đường dẫn hồ sơ tàu không hợp lệ">
            <p style={{ margin: '0 0 12px' }}>Mã tàu trên đường dẫn không đúng định dạng. Vui lòng chọn một tàu từ danh sách đội tàu.</p>
            <Button type="button" tone="secondary" autoWidth onClick={() => navigate(basePath)}>
              Quay lại danh sách tàu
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
            title={isShipManager ? 'Tàu của tôi' : 'Danh sách tàu'}
            description={
              isShipManager
                ? 'Tạo tàu từ mô hình đã xác minh, khai báo phòng, cấu hình khu vực và bố trí thiết bị trên các tàu được giao.'
                : 'Theo dõi danh sách đội tàu, lịch sử phụ trách, thực hiện bàn giao Quản lý tàu hoặc ngừng khai thác theo thẩm quyền.'
            }
            actions={
              isShipManager ? (
                <Button
                  type="button"
                  tone="primary"
                  autoWidth
                  onClick={() => {
                    setShipCode('')
                    setShipName('')
                    setSelectedCreateModelId('')
                    setShipModelVersionId('')
                    setCreateModelDraftQuery('')
                    setCreateModelAppliedQuery('')
                    setCreateModelPageIndex(0)
                    setCreateModelsSettledKey('')
                    setCreateModelsError(null)
                    setCreateModelsForbidden(false)
                    setCreateModelDetailState({
                      modelId: '',
                      settledKey: '',
                      status: 'idle',
                      detail: null,
                      versions: [],
                      error: null,
                    })
                    setCreateFieldErrors({})
                    setShipRegNo('')
                    setShipRegCountry('VN')
                    setShipCapacity('')
                    setShipMaxSpeed('')
                    setShipMaxSpeedSource('')
                    setShipCruisingSpeed('')
                    setShipCruisingSpeedSource('')
                    setStaleConflict(false)
                    setModalError(null)
                    setModal('create-ship')
                  }}
                >
                  Tạo tàu mới
                </Button>
              ) : undefined
            }
          />

          {feedback && (
            <Notice tone="success" title={feedback.title}>
              {feedback.message}
            </Notice>
          )}

          <Panel title={isShipManager ? 'Danh sách tàu được giao' : 'Danh sách tàu'}>
            <ListFilters
              label="Tìm tàu"
              onSubmit={e => {
                e.preventDefault()
                updateListParams(draftQuery, 0, draftStatus)
              }}
              actions={
                <>
                  <Button type="submit" tone="secondary" autoWidth>
                    Tìm kiếm
                  </Button>
                  {(draftStatus || appliedStatus || draftQuery.trim() || appliedQuery.trim()) && (
                    <Button
                      type="button"
                      tone="text"
                      autoWidth
                      onClick={() => {
                        setDraftQuery('')
                        setDraftStatus('')
                        updateListParams('', 0, '')
                      }}
                    >
                      Xóa bộ lọc
                    </Button>
                  )}
                </>
              }
            >
              <Field htmlFor="ships-search" label="Tìm theo tên tàu">
                <input
                  id="ships-search"
                  type="search"
                  maxLength={100}
                  placeholder="Nhập tên tàu…"
                  value={draftQuery}
                  onChange={e => setDraftQuery(e.target.value)}
                />
              </Field>
              <Field htmlFor="fleet-status" label="Trạng thái tàu">
                <select id="fleet-status" value={draftStatus} onChange={e => setDraftStatus(e.target.value)}>
                  <option value="">Tất cả trạng thái</option>
                  {Object.entries(FLEET_SHIP_STATUS_LABELS).map(([code, label]) => (
                    <option key={code} value={code}>{label}</option>
                  ))}
                </select>
              </Field>
            </ListFilters>

            {!loading && listError && <Notice tone="error" title="Không thể tải danh sách tàu">
              {listError} <Button tone="text" autoWidth onClick={() => setReloadTick(t => t + 1)}>Thử lại</Button>
            </Notice>}
            {loading && <Loading label="Đang tải danh sách tàu…" />}
            {!loading && !listError && shipsPage && shipsPage.items.length === 0 && (
              appliedQuery.trim() || appliedStatus || page > 0 ? (
                <Empty title="Không tìm thấy tàu phù hợp">
                  <p style={{ margin: '0 0 10px' }}>
                    Thử chọn trạng thái khác hoặc xóa bộ lọc để xem lại danh sách.
                  </p>
                  <Button
                    type="button"
                    tone="secondary"
                    autoWidth
                    onClick={() => {
                      setDraftQuery('')
                      setDraftStatus('')
                      updateListParams('', 0, '')
                    }}
                  >
                    Xóa bộ lọc
                  </Button>
                </Empty>
              ) : (
                <Empty title={isShipManager ? 'Bạn chưa quản lý tàu nào' : 'Chưa có tàu nào trong hệ thống'} />
              )
            )}

            {!loading && !listError && shipsPage && shipsPage.items.length > 0 && (
              <>
                <DataTable
                  label="Danh sách tàu"
                  headers={['Tàu', 'Số đăng ký', 'Sức chứa khai thác', 'Trạng thái', '']}
                  numericColumns={[2]}
                  compact
                  stickyLastColumn
                >
                  {shipsPage.items.map(ship => (
                    <tr key={ship.id}>
                      <td>
                        <EntityIdentity name={ship.name} code={ship.code} />
                      </td>
                      <td className={styles.nowrap}>
                        {registrationLabel(ship.registrationNumber)} ({formatRegistrationCountryLabel(ship.registrationCountry)})
                      </td>
                      <td className={styles.numericCell}>{ship.operatingCapacity} khách</td>
                      <td className={styles.nowrap}>
                        <Badge label={FLEET_SHIP_STATUS_LABELS[ship.status] ?? 'Đang cập nhật'} tone={shipStatusTone(ship.status)} />
                      </td>
                      <td>
                        <div className={styles.actionRow}>
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            onClick={() => {
                              setFeedback(null)
                              setProvisionPending(null)
                              setModal(null)
                              clearDeviceHistory()
                              setSelectedNode('')
                              setActiveTab('overview')
                              navigate(`${basePath}/${ship.id}`, {
                                state: {
                                  returnSearch: location.search,
                                  returnScrollY: window.scrollY,
                                },
                              })
                            }}
                          >
                            Xem chi tiết
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </DataTable>

                <ListFooter summary={`Hiển thị ${shipsPage.items.length} / ${total} tàu`}>
                  <div className={styles.actionRow}>
                    <Button type="button" tone="secondary" size="compact" autoWidth disabled={page <= 0 || loading} onClick={() => updateListParams(appliedQuery, Math.max(0, page - 1))}>
                      Trang trước
                    </Button>
                    <span style={{ fontSize: '0.875rem', color: 'var(--muted, #506777)' }}>
                      Trang {page + 1} / {totalPages}
                    </span>
                    <Button type="button" tone="secondary" size="compact" autoWidth disabled={page + 1 >= totalPages || loading} onClick={() => updateListParams(appliedQuery, page + 1)}>
                      Trang sau
                    </Button>
                  </div>
                </ListFooter>
              </>
            )}
          </Panel>
        </>
      )}

      {isDetailView && !activeShip && !detailError && (
        <Panel><Loading label="Đang tải thông tin tàu…" /></Panel>
      )}

      {isDetailView && !activeShip && detailError && (
        <Panel>
          <Notice
            tone="error"
            title={detailForbidden ? 'Không có quyền truy cập tàu này' : 'Không thể tải thông tin tàu'}
          >
            <p style={{ margin: '0 0 8px' }}>{detailError}</p>
            <div className={styles.actionRow} style={{ justifyContent: 'flex-start' }}>
              {!detailForbidden && (
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                  Thử lại
                </Button>
              )}
              <Button
                type="button"
                tone="secondary"
                size="compact"
                autoWidth
                onClick={() => navigate(returnTo, { state: { restoreScrollY: navState?.returnScrollY } })}
              >
                Quay lại danh sách
              </Button>
            </div>
          </Notice>
        </Panel>
      )}

      {isDetailView && activeShip && (
        <>
          <PageHeader
            variant="detail"
            title={`${activeShip.name} (${activeShip.code})`}
            description={`Số đăng ký: ${registrationLabel(activeShip.registrationNumber)} (${activeShip.registrationCountry === 'VN' ? 'Việt Nam' : activeShip.registrationCountry}) · Sức chứa khai thác tàu: ${activeShip.operatingCapacity} khách${modelBinding && modelBinding.shipId === activeShip.id ? ` · Mô hình ${formatShipModelCodeVi(modelBinding.modelCode)} (Phiên bản ${modelBinding.version})` : ''}`}
            meta={
              <Badge label={FLEET_SHIP_STATUS_LABELS[activeShip.status] ?? 'Đang cập nhật'} tone={shipStatusTone(activeShip.status)} />
            }
            actions={
              <div className={styles.detailHeaderActions}>
                <Button
                  type="button"
                  tone="text"
                  size="compact"
                  autoWidth
                  onClick={() => navigate(returnTo, { state: { restoreScrollY: navState?.returnScrollY } })}
                >
                  Quay lại danh sách
                </Button>
                {isShipManager && activeShip.status !== 'DECOMMISSIONED' && (
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    onClick={() => {
                      setShipName(activeShip.name)
                      setShipCapacity(String(activeShip.operatingCapacity))
                      setShipStatus(activeShip.status === 'MAINTENANCE' || activeShip.status === 'INACTIVE' ? activeShip.status : 'ACTIVE')
                      setShipMaxSpeed(activeShip.maxSpeedKnots !== null ? String(activeShip.maxSpeedKnots) : '')
                      setShipMaxSpeedSource(activeShip.maxSpeedSource ?? '')
                      setShipCruisingSpeed(activeShip.cruisingSpeedKnots !== null ? String(activeShip.cruisingSpeedKnots) : '')
                      setShipCruisingSpeedSource(activeShip.cruisingSpeedSource ?? '')
                      setStaleConflict(false)
                      setModalError(null)
                      setModal('edit-ship')
                    }}
                  >
                    Chỉnh thông tin
                  </Button>
                )}
                {isOps && activeShip.status !== 'DECOMMISSIONED' && (
                  <>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setPlanningSpeedKnots(activeShip.cruisingSpeedKnots !== null ? String(activeShip.cruisingSpeedKnots) : '')
                        setPlanningSpeedSource(activeShip.cruisingSpeedSource ?? '')
                        setPlanningSpeedReason('')
                        setStaleConflict(false)
                        setModalError(null)
                        setModal('planning-speed')
                      }}
                    >
                      Cập nhật tốc độ
                    </Button>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => void openModelCutoverModal(activeShip)}
                    >
                      Chuyển đổi mô hình
                    </Button>
                    <ActionOverflowMenu
                      label="Quản trị tàu"
                      items={[
                        {
                          id: 'handoff',
                          label: 'Bàn giao quản lý tàu',
                          onSelect: () => {
                            setHandoffCandidate(null)
                            setOpsReason('')
                            setModalError(null)
                            setModal('handoff')
                          },
                        },
                        {
                          id: 'decommission',
                          label: 'Ngừng khai thác tàu',
                          danger: true,
                          dividerBefore: true,
                          onSelect: () => {
                            setOpsReason('')
                            setModalError(null)
                            setModal('decommission')
                          },
                        },
                      ]}
                    />
                  </>
                )}
              </div>
            }
          />

          {provisionPending && provisionPending.shipId === activeShip.id && (
            areasStatus === 'error' || areasStatus === 'forbidden' ? (
              <Notice tone="warning" title={`Đã tạo tàu ${provisionPending.shipName} (${provisionPending.shipCode})`}>
                <p style={{ margin: '0 0 8px' }}>
                  Đã tạo tàu. Chưa tải được danh sách khu vực trên tàu.{areasError ? ` (${areasError})` : ''}
                </p>
                {areasStatus === 'error' && (
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                    Tải lại
                  </Button>
                )}
              </Notice>
            ) : isDetailLoading || areasStatus !== 'loaded' ? (
              <Notice tone="info" title={`Đã tạo tàu ${provisionPending.shipName} (${provisionPending.shipCode})`}>
                Đã tạo tàu. Đang kiểm tra danh sách khu vực trên tàu.
              </Notice>
            ) : (
              <Notice tone="success" title={`Đã tạo tàu ${provisionPending.shipName} (${provisionPending.shipCode})`}>
                Tàu đã được gán cho bạn quản lý và xác nhận {areasTotal ?? 0} khu vực trên tàu.
              </Notice>
            )
          )}

          {feedback && (!feedback.shipId || feedback.shipId === activeShip.id) && (!feedback.tab || feedback.tab === activeTab) && (
            <Notice tone="success" title={feedback.title}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <span>{feedback.message}</span>
                <Button type="button" tone="text" size="compact" autoWidth onClick={() => setFeedback(null)}>
                  Đóng
                </Button>
              </div>
            </Notice>
          )}

          {bindingMismatch && (
            <Notice tone="warning" title="Chưa xác minh được liên kết mô hình">
              Phiên bản mô hình từ liên kết không khớp với mã phiên bản đang gắn trên tàu. Vui lòng tải lại để kiểm tra.
            </Notice>
          )}

          {modelBinding && !bindingMismatch && areasStatus === 'loaded' && areasTotal !== null && areasTotal !== modelBinding.mappingCompleteness.areaCount && (
            <Notice tone="warning" title="Chênh lệch khu vực thiết kế và khu vực trên tàu">
              Mô hình {formatShipModelCodeVi(modelBinding.modelCode)} (Phiên bản {modelBinding.version}) có{' '}
              <strong>{modelBinding.mappingCompleteness.areaCount} khu vực thiết kế</strong>, nhưng tàu hiện ghi nhận{' '}
              <strong>{areasTotal} khu vực trên tàu</strong>. Vui lòng kiểm tra lại dữ liệu (hệ thống không tự tạo bù).
            </Notice>
          )}

          <Panel>
          <div className={styles.stack}>
            {unsavedInspPrompt}
            {detailError && <Notice tone="error" title="Không thể tải chi tiết tàu">{detailError}</Notice>}

            <Tabs<ShipTab>
              id="ship-workspace"
              label="Cấu hình tàu"
              value={activeTab}
              onChange={handleRequestTabSwitch}
              items={[
                { key: 'overview', label: 'Tổng quan' },
                { key: 'cabins', label: `Phòng (${cabins.length})` },
                {
                  key: 'areas',
                  label:
                    areasStatus === 'loaded' && areasTotal !== null
                      ? `Khu vực trên tàu (${areasTotal})`
                      : areasStatus === 'error' || areasStatus === 'forbidden'
                        ? 'Khu vực trên tàu (!)'
                        : 'Khu vực trên tàu (…)',
                },
                {
                  key: 'devices',
                  label:
                    devicesStatus === 'loaded' && devicesTotal !== null
                      ? `Thiết bị (${devicesTotal})`
                      : devicesStatus === 'error' || devicesStatus === 'forbidden'
                        ? 'Thiết bị (!)'
                        : 'Thiết bị (…)',
                },
                {
                  key: 'maintenance',
                  label:
                    maintenanceStatus === 'loaded'
                      ? `Bảo trì (${maintenanceBlocks.filter(m => m.status === 'SCHEDULED' && (Number.isNaN(Date.parse(m.endsAt)) || Date.parse(m.endsAt) > getCleanCoreServerNowMs())).length})`
                      : maintenanceStatus === 'error' || maintenanceStatus === 'forbidden'
                        ? 'Bảo trì (!)'
                        : 'Bảo trì (…)',
                },
                ...(inspectionPort ? [{ key: 'inspections' as const, label: 'Kiểm tra T\u20113' }] : []),
              ]}
            />

            {activeTab === 'overview' && (() => {
              const boundCabinsCount = cabins.filter(c => Boolean(c.modelCabinCode)).length
              const placedDevicesCount = devices.filter(d => Boolean(d.currentPlacementId)).length
              const scheduledMaintCount = maintenanceBlocks.filter(
                m => m.status === 'SCHEDULED' && (Number.isNaN(Date.parse(m.endsAt)) || Date.parse(m.endsAt) > getCleanCoreServerNowMs()),
              ).length
              const canEditShipStructure = Boolean(isShipManager && activeShip.status !== 'DECOMMISSIONED')
              const allDevicesLoadedInPage1 = devicesStatus === 'loaded' && devicesTotal !== null && devices.length >= devicesTotal
              return (
              <div className={styles.stack}>
                <div className={styles.metaGrid} aria-label="Tóm tắt cấu trúc tàu">
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Phòng trên tàu</span>
                    <span className={styles.metaValue}>
                      {cabins.length === 0 ? 'Chưa khai báo phòng' : `${boundCabinsCount} / ${cabins.length} đã liên kết`}
                    </span>
                    <button
                      type="button"
                      className={`${styles.deckPillBtn} ${styles.deckBtnCabins} ${styles.metaItemAction}`}
                      onClick={() => setActiveTab('cabins')}
                    >
                      <Icon name="bedDouble" size={14} />
                      <span>{canEditShipStructure ? 'Quản lý phòng' : 'Xem phòng'}</span>
                    </button>
                  </div>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Khu vực trên tàu / thiết kế</span>
                    <span className={styles.metaValue}>
                      {areasStatus === 'loaded' && areasTotal !== null ? areasTotal : areasStatus === 'error' ? 'Lỗi tải' : areasStatus === 'forbidden' ? 'Không có quyền' : 'Đang tải…'}
                      {' / '}
                      {modelBinding && !bindingMismatch ? modelBinding.mappingCompleteness.areaCount : '—'}
                    </span>
                    <button
                      type="button"
                      className={`${styles.deckPillBtn} ${styles.deckBtnAreas} ${styles.metaItemAction}`}
                      onClick={() => setActiveTab('areas')}
                    >
                      <Icon name="layoutGrid" size={14} />
                      <span>Xem khu vực</span>
                    </button>
                  </div>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Thiết bị POS</span>
                    <span className={styles.metaValue}>
                      {devicesStatus === 'forbidden'
                        ? 'Không có quyền'
                        : devicesStatus === 'error'
                          ? 'Lỗi tải'
                          : devicesStatus !== 'loaded' || devicesTotal === null
                            ? 'Đang tải…'
                            : devicesTotal === 0
                              ? 'Chưa có thiết bị'
                              : allDevicesLoadedInPage1
                                ? `${placedDevicesCount} / ${devicesTotal} đã bố trí`
                                : `${devicesTotal} thiết bị`}
                    </span>
                    <button
                      type="button"
                      className={`${styles.deckPillBtn} ${styles.deckBtnDevices} ${styles.metaItemAction}`}
                      onClick={() => setActiveTab('devices')}
                    >
                      <Icon name="scanLine" size={14} />
                      <span>{canEditShipStructure ? 'Quản lý thiết bị' : 'Xem thiết bị'}</span>
                    </button>
                  </div>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Lịch bảo trì đã lên lịch</span>
                    <span className={styles.metaValue}>
                      {maintenanceStatus === 'loaded'
                        ? `${scheduledMaintCount} lịch`
                        : maintenanceStatus === 'forbidden'
                          ? 'Không có quyền'
                          : maintenanceStatus === 'error'
                            ? 'Lỗi tải'
                            : 'Đang tải…'}
                    </span>
                    <button
                      type="button"
                      className={`${styles.deckPillBtn} ${styles.deckBtnMaintenance} ${styles.metaItemAction}`}
                      onClick={() => setActiveTab('maintenance')}
                    >
                      <Icon name="calendarDays" size={14} />
                      <span>Lịch bảo trì</span>
                    </button>
                  </div>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Tệp mô hình 3D</span>
                    <span className={styles.metaValue}>
                      {bindingStatus === 'forbidden'
                        ? 'Không có quyền'
                        : bindingStatus === 'error'
                          ? 'Lỗi tải'
                          : bindingStatus === 'loaded' && modelBinding
                            ? (modelBinding.binaryAssetAvailable ? 'Có tệp 3D' : 'Chưa có tệp 3D')
                            : 'Đang tải…'}
                    </span>
                  </div>
                </div>

                <div className={styles.viewerSplit}>
                  <div>
                    {bindingStatus === 'error' || bindingStatus === 'forbidden' ? (
                      <Notice
                        tone="error"
                        title={bindingStatus === 'forbidden' ? 'Không có quyền xem liên kết mô hình' : 'Không thể tải liên kết mô hình tàu'}
                      >
                        <p style={{ margin: '0 0 8px' }}>{bindingError}</p>
                        {bindingStatus === 'error' && (
                          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                            Thử lại
                          </Button>
                        )}
                      </Notice>
                    ) : isDetailLoading && bindingStatus === 'idle' ? (
                      <Loading label="Đang tải liên kết mô hình tàu…" />
                    ) : modelBinding?.binaryAssetAvailable && renderViewer ? (
                      renderViewer({
                        modelId: modelBinding.modelId,
                        versionId: modelBinding.modelVersionId,
                        selectedNode,
                        onPick: setSelectedNode,
                        selectionLabel: selectedNode || undefined,
                        selectionContext: selectedNode ? 'Đối tượng đang chọn trên tàu' : undefined,
                      })
                    ) : (
                      <Notice tone="info" title="Tra cứu cấu trúc dạng bảng">
                        Sử dụng các mục phía trên và danh sách boong trong khu vực cấu trúc để xem, lọc và cấu hình đầy đủ phòng, khu vực, thiết bị và lịch bảo trì.
                      </Notice>
                    )}
                    {modelBinding && !bindingMismatch && (
                      <p style={{ margin: '10px 0 0', fontSize: '0.82rem', color: 'var(--muted, #506777)' }}>
                        Liên kết mô hình {formatShipModelCodeVi(modelBinding.modelCode)} (Phiên bản {modelBinding.version}):{' '}
                        {modelBinding.mappingCompleteness.boundPhysicalCabinCount}/{modelBinding.mappingCompleteness.totalPhysicalCabinCount} phòng đã gắn mã mô hình ·{' '}
                        Khu vực thiết kế: {modelBinding.mappingCompleteness.areaCount}
                        {areasStatus === 'loaded' && areasTotal !== null ? ` · Khu vực trên tàu: ${areasTotal}` : ''}.
                      </p>
                    )}
                  </div>
                  <div className={styles.stack}>
                    <strong>
                      Boong tàu ({decksStatus === 'loaded' ? decks.length : decksStatus === 'error' || decksStatus === 'forbidden' ? '!' : '…'})
                    </strong>
                    {decksStatus === 'error' || decksStatus === 'forbidden' ? (
                      <Notice
                        tone="error"
                        title={decksStatus === 'forbidden' ? 'Không có quyền xem danh sách boong' : 'Không thể tải danh sách boong tàu'}
                      >
                        <p style={{ margin: '0 0 8px' }}>{decksError}</p>
                        {decksStatus === 'error' && (
                          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                            Thử lại
                          </Button>
                        )}
                      </Notice>
                    ) : isDetailLoading && decksStatus === 'idle' ? (
                      <Loading label="Đang tải danh sách boong…" />
                    ) : decks.length === 0 ? (
                      <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--muted, #506777)' }}>Chưa có dữ liệu boong.</p>
                    ) : (
                      <ul className={styles.inspectorList}>
                        {decks.map(d => (
                          <li
                            key={d.code}
                            className={`${styles.deckRow} ${selectedNode === d.code ? styles.deckRowActive : ''}`.trim()}
                          >
                            <button
                              type="button"
                              className={styles.deckSelectBtn}
                              aria-pressed={selectedNode === d.code}
                              onClick={() => setSelectedNode(d.code)}
                            >
                              <span className={styles.inspectorPrimary}>{formatDeckCodeOrFallback(d.code, d.name)}</span>
                              {d.ordinal != null && (
                                <span className={styles.deckCodeBadge}>Tầng {d.ordinal}</span>
                              )}
                            </button>
                            <div className={styles.deckActionBar}>
                              <button
                                type="button"
                                className={`${styles.deckPillBtn} ${styles.deckBtnCabins}`}
                                aria-label={`Xem phòng ${formatDeckCodeOrFallback(d.code, d.name)}`}
                                onClick={() => {
                                  setDeckFilter({ shipId: activeShip.id, deckCode: d.code })
                                  setActiveTab('cabins')
                                }}
                              >
                                <Icon name="bedDouble" size={14} />
                                <span>Xem phòng</span>
                              </button>
                              <button
                                type="button"
                                className={`${styles.deckPillBtn} ${styles.deckBtnAreas}`}
                                aria-label={`Xem khu vực ${formatDeckCodeOrFallback(d.code, d.name)}`}
                                onClick={() => {
                                  setDeckFilter({ shipId: activeShip.id, deckCode: d.code })
                                  setActiveTab('areas')
                                }}
                              >
                                <Icon name="layoutGrid" size={14} />
                                <span>Xem khu vực</span>
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                <div className={styles.stack} aria-label="Thông số hành trình">
                  <strong>Thông số hành trình</strong>
                  <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--muted, #506777)' }}>
                    Đơn vị kn là hải lý/giờ (1 kn = 1 hải lý/giờ). Cập nhật thông số hành trình sẽ làm mới kết quả xem trước bản nháp nhưng không thay đổi lịch trình đã phê duyệt.
                  </p>
                  <DataTable
                    label="Thông số hành trình tàu"
                    headers={['Thông số', 'Giá trị', 'Nguồn xác minh']}
                    compact
                  >
                    <tr>
                      <td>Tốc độ tối đa (kn)</td>
                      <td className={styles.numericCell}>
                        {activeShip.maxSpeedKnots !== null ? `${activeShip.maxSpeedKnots} kn` : 'Chưa cấu hình'}
                      </td>
                      <td>
                        {formatShipSpeedSourceLabel(activeShip.maxSpeedSource)}
                        {activeShip.maxSpeedUpdatedAt
                          ? ` · Xác minh ${new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' }).format(new Date(activeShip.maxSpeedUpdatedAt))}`
                          : ''}
                      </td>
                    </tr>
                    <tr>
                      <td>Tốc độ hành trình (kn)</td>
                      <td className={styles.numericCell}>
                        {activeShip.cruisingSpeedKnots !== null ? `${activeShip.cruisingSpeedKnots} kn` : 'Chưa cấu hình'}
                      </td>
                      <td>
                        {formatShipSpeedSourceLabel(activeShip.cruisingSpeedSource)}
                        {activeShip.cruisingSpeedUpdatedAt
                          ? ` · Xác minh ${new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' }).format(new Date(activeShip.cruisingSpeedUpdatedAt))}`
                          : ''}
                        {activeShip.cruisingSpeedUpdateReason ? ` · ${activeShip.cruisingSpeedUpdateReason}` : ''}
                      </td>
                    </tr>
                  </DataTable>
                </div>

                {isOps && (
                  <div className={styles.stack}>
                    <strong>Lịch sử phụ trách tàu ({managerHistory.length})</strong>
                    {managerHistory.length === 0 ? (
                      <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--muted, #506777)' }}>Chưa có lịch sử bàn giao.</p>
                    ) : (
                      <DataTable label="Lịch sử phụ trách tàu" headers={['Người phụ trách', 'Trạng thái', 'Hiệu lực từ', 'Hiệu lực đến', 'Lý do']} compact>
                        {managerHistory.map(h => (
                          <tr key={h.id}>
                            <td className={styles.nowrap}>{h.managerUsername ?? 'Chưa có tên đăng nhập'}</td>
                            <td className={styles.nowrap}>
                              <Badge label={h.assignmentStatus === 'ACTIVE' ? 'Đang phụ trách' : 'Đã bàn giao'} tone={h.assignmentStatus === 'ACTIVE' ? 'success' : 'neutral'} />
                            </td>
                            <td className={styles.nowrap}>
                              {new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' }).format(new Date(h.effectiveFrom))}
                            </td>
                            <td className={styles.nowrap}>
                              {h.effectiveTo
                                ? new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' }).format(new Date(h.effectiveTo))
                                : 'Hiện tại'}
                            </td>
                            <td>
                              {h.reason && /phân công mô phỏng|giả định phòng lab|f1\s*demo/i.test(h.reason)
                                ? 'Phân công quản lý phụ trách tàu'
                                : (h.reason ?? '—')}
                            </td>
                          </tr>
                        ))}
                      </DataTable>
                    )}
                  </div>
                )}
              </div>
              )
            })()}

            {activeTab === 'cabins' && (() => {
              const canEditCabins = Boolean(isShipManager && selectedShip && selectedShip.status !== 'DECOMMISSIONED')
              const activeCabinQ = cabinFilterState.shipId === activeShip.id ? cabinFilterState.q : ''
              const activeCabinTypeFilter = cabinFilterState.shipId === activeShip.id ? cabinFilterState.cabinTypeId : ''
              const activeCabinStatusFilter = cabinFilterState.shipId === activeShip.id ? cabinFilterState.status : ''
              const normCabinQ = activeCabinQ.trim().toLowerCase()
              const usedCabinTypes = [...new Map(
                cabins.map(c => {
                  const matched = cabinTypeById.get(c.cabinTypeId)
                  return [c.cabinTypeId, matched ? `${matched.name} (${matched.code})` : c.cabinTypeCode] as const
                }),
              ).entries()]
              const filteredCabins = cabins.filter(c => {
                if (activeDeckFilter && c.deckCode !== activeDeckFilter) return false
                if (activeCabinTypeFilter && c.cabinTypeId !== activeCabinTypeFilter) return false
                if (activeCabinStatusFilter && c.status !== activeCabinStatusFilter) return false
                if (normCabinQ) {
                  const matchedType = cabinTypeById.get(c.cabinTypeId)
                  const hay = `${c.code} ${c.modelCabinCode ?? ''} ${c.cabinTypeCode} ${matchedType?.name ?? ''}`.toLowerCase()
                  if (!hay.includes(normCabinQ)) return false
                }
                return true
              })
              const hasCabinLocalFilter = Boolean(normCabinQ || activeCabinTypeFilter || activeCabinStatusFilter || activeDeckFilter)
              return (
              <div className={styles.stack}>
                <div className={styles.actionRow} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <div className={styles.actionRow} style={{ justifyContent: 'flex-start', alignItems: 'center' }}>
                    {activeDeckFilter && (
                      <>
                        <Badge label={`Đang lọc: ${formatDeckCodeOrFallback(activeDeckFilter)}`} tone="info" />
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          onClick={() => setDeckFilter(null)}
                        >
                          Bỏ lọc boong
                        </Button>
                      </>
                    )}
                  </div>
                  {canEditCabins && (
                    <Button
                      type="button"
                      tone="primary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setCabinCode('')
                        setCabinModelCode('')
                        setCabinDeckCode(activeDeckFilter || decks[0]?.code || '')
                        const firstActiveType = cabinTypes.find(ct => ct.status === 'ACTIVE')
                        setCabinTypeId(firstActiveType?.id ?? '')
                        setModalError(null)
                        setModal('create-cabin')
                      }}
                    >
                      Thêm phòng
                    </Button>
                  )}
                </div>
                {cabins.length > 0 && (
                  <div className={styles.formGrid} style={{ alignItems: 'end' }}>
                    <Field htmlFor="ship-cabins-search" label="Tìm phòng theo mã / mã mô hình">
                      <input
                        id="ship-cabins-search"
                        type="search"
                        maxLength={60}
                        placeholder="VD: D1-101, SUITE…"
                        value={activeCabinQ}
                        onChange={e =>
                          setCabinFilterState({
                            shipId: activeShip.id,
                            q: e.target.value,
                            cabinTypeId: activeCabinTypeFilter,
                            status: activeCabinStatusFilter,
                          })
                        }
                      />
                    </Field>
                    <Field htmlFor="ship-cabins-type" label="Hạng phòng">
                      <select
                        id="ship-cabins-type"
                        value={activeCabinTypeFilter}
                        onChange={e =>
                          setCabinFilterState({
                            shipId: activeShip.id,
                            q: activeCabinQ,
                            cabinTypeId: e.target.value,
                            status: activeCabinStatusFilter,
                          })
                        }
                      >
                        <option value="">Tất cả hạng phòng</option>
                        {usedCabinTypes.map(([id, label]) => (
                          <option key={id} value={id}>{label}</option>
                        ))}
                      </select>
                    </Field>
                    <Field htmlFor="ship-cabins-status" label="Trạng thái phòng">
                      <select
                        id="ship-cabins-status"
                        value={activeCabinStatusFilter}
                        onChange={e =>
                          setCabinFilterState({
                            shipId: activeShip.id,
                            q: activeCabinQ,
                            cabinTypeId: activeCabinTypeFilter,
                            status: e.target.value,
                          })
                        }
                      >
                        <option value="">Tất cả trạng thái</option>
                        <option value="ACTIVE">Đang sử dụng</option>
                        <option value="MAINTENANCE">Đang bảo trì</option>
                        <option value="INACTIVE">Tạm ngưng</option>
                      </select>
                    </Field>
                    {hasCabinLocalFilter && (
                      <div className={styles.actionRow} style={{ justifyContent: 'flex-start' }}>
                        <Button
                          type="button"
                          tone="text"
                          size="compact"
                          autoWidth
                          onClick={() => {
                            setCabinFilterState({ shipId: activeShip.id, q: '', cabinTypeId: '', status: '' })
                            if (activeDeckFilter) setDeckFilter(null)
                          }}
                        >
                          Đặt lại bộ lọc
                        </Button>
                      </div>
                    )}
                  </div>
                )}
                {filteredCabins.length === 0 ? (
                  <Empty title={hasCabinLocalFilter ? 'Không có phòng nào khớp bộ lọc hiện tại' : 'Chưa khai báo phòng nào cho tàu này'}>
                    <p style={{ margin: '8px 0 0' }}>
                      {hasCabinLocalFilter
                        ? 'Bạn có thể đặt lại bộ lọc để xem toàn bộ danh sách phòng trên tàu.'
                        : 'Tạo tàu tự động sinh khu vực nhưng không tự tạo phòng bán. Hãy khai báo từng phòng theo boong và hạng phòng đã xác nhận.'}
                    </p>
                  </Empty>
                ) : (
                  <DataTable
                    label="Danh sách phòng trên tàu"
                    headers={
                      canEditCabins
                        ? ['Mã phòng', 'Boong', 'Hạng phòng', 'Phòng trên mô hình', 'Số khách', 'Trạng thái', '']
                        : ['Mã phòng', 'Boong', 'Hạng phòng', 'Phòng trên mô hình', 'Số khách', 'Trạng thái']
                    }
                    compact
                    stickyLastColumn={canEditCabins}
                  >
                    {filteredCabins.map(c => {
                      const matchedType = cabinTypeById.get(c.cabinTypeId)
                      return (
                      <tr key={c.id}>
                        <td className={styles.nowrap}><strong>{c.code}</strong></td>
                        <td className={styles.nowrap}>{formatDeckCodeOrFallback(c.deckCode)}</td>
                        <td className={styles.wrapCodeCell}>
                          {matchedType ? (
                            <EntityIdentity name={matchedType.name} />
                          ) : (
                            <span>Chưa tải được tên hạng phòng</span>
                          )}
                        </td>
                        <td className={styles.wrapCodeCell}>{formatModelCabinCodeVi(c.modelCabinCode)}</td>
                        <td className={styles.nowrap}>{c.minOccupancy}–{c.maxOccupancy} khách</td>
                        <td className={styles.nowrap}>
                          <Badge
                            label={c.status === 'ACTIVE' ? 'Đang sử dụng' : c.status === 'MAINTENANCE' ? 'Đang bảo trì' : 'Tạm ngưng'}
                            tone={c.status === 'ACTIVE' ? 'success' : c.status === 'MAINTENANCE' ? 'warning' : 'neutral'}
                          />
                        </td>
                        {canEditCabins && (
                          <td className={styles.nowrap}>
                            <Button
                              type="button"
                              tone="secondary"
                              size="compact"
                              autoWidth
                              onClick={() => {
                                setEditCabinTarget(c)
                                setCabinTypeId(c.cabinTypeId)
                                setEditCabinStatus(c.status)
                                setCabinModelCode(c.modelCabinCode ?? '')
                                setModalError(null)
                                setModal('edit-cabin')
                              }}
                            >
                              Chỉnh sửa
                            </Button>
                          </td>
                        )}
                      </tr>
                      )
                    })}
                  </DataTable>
                )}
              </div>
              )
            })()}

            {activeTab === 'areas' && (() => {
              const tableItemsRaw = areasTableNeedsCustomFetch
                ? (areasTableState.shipId === routeShipId && areasTableState.items ? areasTableState.items : [])
                : areas
              const tableTotalRaw = areasTableNeedsCustomFetch
                ? (areasTableState.shipId === routeShipId && areasTableState.total !== null ? areasTableState.total : 0)
                : (areasTotal ?? areas.length)
              const areasDisplay = filterShipAreasForDisplay({
                allUnfilteredAreas,
                pageItems: tableItemsRaw,
                pageTotal: tableTotalRaw,
                page: areasTablePage,
                pageSize: 50,
                deckFilter: activeDeckFilter,
                query: areasTableQuery,
              })
              const visibleAreas = areasDisplay.items
              const tableTotalPages = areasDisplay.totalPages
              const displayAreasTotal = areasDisplay.total
              const displayAreasPage = areasDisplay.currentPage
              const tableErr = areasTableNeedsCustomFetch && areasTableState.shipId === routeShipId ? areasTableState.error : areasError
              return (
              <div className={styles.stack}>
                {areasPartialError && (
                  <Notice tone="warning" title="Chưa tải đầy đủ toàn bộ khu vực của tàu">
                    <div className={styles.actionRow}>
                      <span>{areasPartialError} Danh sách bộ chọn khu vực/3D tạm không dùng dữ liệu thiếu để tránh sai lệch.</span>
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => { void refreshAreasOnly(activeShip.id) }}>
                        Tải lại đầy đủ khu vực
                      </Button>
                    </div>
                  </Notice>
                )}
                <ListFilters
                  label="Tìm khu vực trên tàu"
                  onSubmit={e => {
                    e.preventDefault()
                    setAreasTableState(prev => ({
                      ...prev,
                      shipId: activeShip.id,
                      appliedQuery: areasTableDraft.trim(),
                      page: 0,
                      settledKey: '',
                      error: null,
                    }))
                  }}
                  actions={
                    <>
                      <Button type="submit" tone="secondary" size="compact" autoWidth disabled={areasTableLoading}>
                        Tìm kiếm
                      </Button>
                      {(areasTableDraft.trim() || areasTableQuery.trim()) && (
                        <Button
                          type="button"
                          tone="text"
                          size="compact"
                          autoWidth
                          onClick={() => {
                            setAreasTableState({
                              shipId: activeShip.id,
                              draftQuery: '',
                              appliedQuery: '',
                              page: 0,
                              items: null,
                              total: null,
                              settledKey: '',
                              error: null,
                            })
                          }}
                        >
                          Xóa bộ lọc
                        </Button>
                      )}
                      {activeDeckFilter && (
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          aria-label={`Bỏ lọc ${formatDeckCodeOrFallback(activeDeckFilter)}`}
                          onClick={() => setDeckFilter(null)}
                        >
                          Bỏ lọc boong
                        </Button>
                      )}
                    </>
                  }
                >
                  <Field htmlFor="ship-areas-search" label="Tìm khu vực theo tên">
                    <input
                      id="ship-areas-search"
                      type="search"
                      maxLength={100}
                      placeholder="Nhập tên khu vực…"
                      value={areasTableDraft}
                      onChange={e =>
                        setAreasTableState(prev => ({
                          ...prev,
                          shipId: activeShip.id,
                          draftQuery: e.target.value,
                        }))
                      }
                    />
                  </Field>
                </ListFilters>

                {activeDeckFilter && (
                  <p className={styles.listHintNote}>
                    Đang lọc toàn bộ khu vực trên tàu theo {formatDeckCodeOrFallback(activeDeckFilter)} ({displayAreasTotal.toLocaleString('vi-VN')} khu vực).
                  </p>
                )}

                {areasStatus === 'error' || areasStatus === 'forbidden' || tableErr ? (
                  <Notice
                    tone="error"
                    title={areasStatus === 'forbidden' ? 'Không có quyền xem danh sách khu vực trên tàu' : 'Không thể tải danh sách khu vực trên tàu'}
                  >
                    <p style={{ margin: '0 0 8px' }}>{tableErr}</p>
                    {areasStatus !== 'forbidden' && (
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                        Tải lại
                      </Button>
                    )}
                  </Notice>
                ) : (isDetailLoading && areasStatus === 'idle') || (areasTableLoading && !areasDisplay.isClientDeckFiltered) ? (
                  <Loading label="Đang tải danh sách khu vực trên tàu…" />
                ) : visibleAreas.length === 0 ? (
                  <Empty title={areasTableQuery ? `Không tìm thấy khu vực khớp với “${areasTableQuery}”` : activeDeckFilter ? `Không có khu vực nào tại ${formatDeckCodeOrFallback(activeDeckFilter)}` : 'Chưa có khu vực nào trên tàu'} />
                ) : (
                  <>
                    <DataTable
                      label="Danh sách khu vực trên tàu"
                      headers={['Khu vực', 'Boong', 'Phân loại', 'Sức chứa (người)', 'Trạng thái', '']}
                      numericColumns={[3]}
                      compact
                      stickyLastColumn
                    >
                      {visibleAreas.map(area => (
                        <tr key={area.id}>
                          <td className={styles.wrapCodeCell}>
                            <EntityIdentity name={area.name} />
                          </td>
                          <td className={styles.nowrap}>{formatDeckCodeOrFallback(area.deckCode)}</td>
                          <td>{FLEET_AREA_TYPE_LABELS[area.areaType] ?? 'Khu vực khác'}</td>
                          <td className={styles.numericCell}>
                            {area.operatingCapacity !== null ? area.operatingCapacity.toLocaleString('vi-VN') : 'Chưa thiết lập'}
                          </td>
                          <td className={styles.nowrap}>
                            <Badge label={area.status === 'ACTIVE' ? 'Đang hoạt động' : 'Tạm ngưng'} tone={area.status === 'ACTIVE' ? 'success' : 'neutral'} />
                          </td>
                          <td className={styles.nowrap}>
                            {isShipManager && selectedShip && selectedShip.status !== 'DECOMMISSIONED' && (
                              <div className={styles.actionRow}>
                                <Button
                                  type="button"
                                  tone="secondary"
                                  size="compact"
                                  autoWidth
                                  onClick={() => {
                                    const seq = ++areaDetailSeqRef.current
                                    setEditAreaTarget(area)
                                    setEditAreaDetail(null)
                                    setAreaCap(area.operatingCapacity !== null ? String(area.operatingCapacity) : '')
                                    setAreaStatus(area.status)
                                    setAreaExclusive(false)
                                    setAreaDetailLoading(true)
                                    setAreaDetailLoadFailed(false)
                                    setModalError(null)
                                    setModal('edit-area')
                                    getShipAreaDetail({ shipId: selectedShip.id, areaId: area.id })
                                      .then(detail => {
                                        if (seq !== areaDetailSeqRef.current) return
                                        setEditAreaDetail(detail)
                                        setAreaExclusive(detail.exclusiveOccupancy)
                                        setAreaCap(detail.operatingCapacity !== null ? String(detail.operatingCapacity) : '')
                                        setAreaStatus(detail.status)
                                        setAreaDetailLoading(false)
                                      })
                                      .catch(err => {
                                        if (seq !== areaDetailSeqRef.current) return
                                        setAreaDetailLoading(false)
                                        setAreaDetailLoadFailed(true)
                                        setModalError(
                                          err instanceof CleanCoreApiError
                                            ? err.message
                                            : 'Không thể tải chi tiết cấu hình khu vực hiện tại. Vui lòng đóng và mở lại để tránh ghi đè sai thuộc tính dùng riêng.',
                                        )
                                      })
                                  }}
                                >
                                  Cập nhật
                                </Button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </DataTable>

                    <ListFooter
                      summary={
                        visibleAreas.length < displayAreasTotal
                          ? `Đang hiển thị ${visibleAreas.length} / ${displayAreasTotal.toLocaleString('vi-VN')} khu vực trên tàu (trang ${displayAreasPage + 1} / ${tableTotalPages})`
                          : `Hiển thị ${visibleAreas.length} / ${displayAreasTotal.toLocaleString('vi-VN')} khu vực trên tàu`
                      }
                    >
                      {tableTotalPages > 1 && (
                        <div className={styles.actionRow}>
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            disabled={displayAreasPage <= 0 || (areasTableLoading && !areasDisplay.isClientDeckFiltered)}
                            onClick={() =>
                              setAreasTableState(prev => ({
                                ...prev,
                                shipId: activeShip.id,
                                page: Math.max(0, displayAreasPage - 1),
                                settledKey: areasDisplay.isClientDeckFiltered ? prev.settledKey : '',
                              }))
                            }
                          >
                            Trang khu vực trước
                          </Button>
                          <span style={{ fontSize: '0.875rem', color: 'var(--muted, #506777)' }}>
                            Trang {displayAreasPage + 1} / {tableTotalPages}
                          </span>
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            disabled={displayAreasPage + 1 >= tableTotalPages || (areasTableLoading && !areasDisplay.isClientDeckFiltered)}
                            onClick={() =>
                              setAreasTableState(prev => ({
                                ...prev,
                                shipId: activeShip.id,
                                page: Math.min(tableTotalPages - 1, displayAreasPage + 1),
                                settledKey: areasDisplay.isClientDeckFiltered ? prev.settledKey : '',
                              }))
                            }
                          >
                            Trang khu vực sau
                          </Button>
                        </div>
                      )}
                    </ListFooter>
                  </>
                )}
              </div>
              )
            })()}

            {activeTab === 'devices' && (
              <div className={styles.stack}>
                {devicesPartialError && (
                  <Notice tone="warning" title="Chưa đồng bộ đầy đủ danh sách thiết bị POS">
                    <div className={styles.actionRow}>
                      <span>{devicesPartialError}</span>
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => { void refreshDevicesOnly(activeShip.id) }}>
                        Tải lại thiết bị
                      </Button>
                    </div>
                  </Notice>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' }}>
                  <div style={{ flex: '1 1 280px' }}>
                    <ListFilters
                      label="Tìm thiết bị theo mã"
                      onSubmit={e => {
                        e.preventDefault()
                        clearDeviceHistory()
                        setDevicesTableState(prev => ({
                          ...prev,
                          shipId: activeShip.id,
                          appliedQuery: devicesTableDraft.trim(),
                          page: 0,
                          settledKey: '',
                          error: null,
                        }))
                      }}
                      actions={
                        <>
                          <Button type="submit" tone="secondary" size="compact" autoWidth disabled={devicesTableLoading}>
                            Tìm kiếm
                          </Button>
                          {(devicesTableDraft.trim() || devicesTableQuery.trim()) && (
                            <Button
                              type="button"
                              tone="text"
                              size="compact"
                              autoWidth
                              onClick={() => {
                                clearDeviceHistory()
                                setDevicesTableState({
                                  shipId: activeShip.id,
                                  draftQuery: '',
                                  appliedQuery: '',
                                  page: 0,
                                  items: null,
                                  total: null,
                                  settledKey: '',
                                  error: null,
                                })
                              }}
                            >
                              Xóa bộ lọc
                            </Button>
                          )}
                        </>
                      }
                    >
                      <Field htmlFor="ship-devices-search" label="Tìm theo mã thiết bị">
                        <input
                          id="ship-devices-search"
                          type="search"
                          maxLength={100}
                          placeholder="Nhập mã thiết bị…"
                          value={devicesTableDraft}
                          onChange={e =>
                            setDevicesTableState(prev => ({
                              ...prev,
                              shipId: activeShip.id,
                              draftQuery: e.target.value,
                            }))
                          }
                        />
                      </Field>
                    </ListFilters>
                  </div>
                  {isShipManager && selectedShip && selectedShip.status !== 'DECOMMISSIONED' && (
                    <Button
                      type="button"
                      tone="primary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        if (feedback?.tab === 'devices') setFeedback(null)
                        setDevCode('')
                        setDevSerial('')
                        setDevType('')
                        setDevModel('')
                        setModalError(null)
                        setModal('register-device')
                      }}
                    >
                      Đăng ký thiết bị
                    </Button>
                  )}
                </div>

                {devicesTabErr && (
                  <Notice tone="error" title="Không thể tải danh sách thiết bị">
                    <p style={{ margin: '0 0 8px' }}>{devicesTabErr}</p>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setDeviceHistoryTick(t => t + 1)}>
                      Thử lại
                    </Button>
                  </Notice>
                )}

                {devicesTableLoading && <Loading label="Đang tải danh sách thiết bị…" />}

                {!devicesTableLoading && !devicesTabErr && visibleDevicesForActiveShip.length === 0 ? (
                  <Empty title={devicesTableQuery ? `Không tìm thấy thiết bị khớp với “${devicesTableQuery}”` : 'Chưa có thiết bị nào được đăng ký trên tàu này'} />
                ) : !devicesTableLoading && !devicesTabErr && (
                  <>
                    <DataTable label="Thiết bị trên tàu" headers={['Thiết bị', 'Số sê-ri', 'Loại / Mẫu máy', 'Trạng thái', 'Vị trí', 'Thao tác']} compact stickyLastColumn>
                      {visibleDevicesForActiveShip.map(dev => {
                        const typeLabel = resolveDeviceTypeLabel(dev.deviceType)
                        const showModel = Boolean(
                          dev.deviceModel
                            && dev.deviceModel.trim().toLowerCase() !== typeLabel.trim().toLowerCase()
                            && dev.deviceModel.trim().toLowerCase() !== dev.deviceType.trim().toLowerCase()
                            && !dev.deviceModel.trim().toLowerCase().startsWith(typeLabel.toLowerCase()),
                        )
                        const canMove = Boolean(isShipManager && selectedShip?.status === 'ACTIVE' && dev.status === 'ACTIVE')
                        const overflowItems: OverflowMenuItem[] = []
                        if (dev.status === 'ACTIVE') {
                          overflowItems.push({
                            id: 'history',
                            label: 'Vị trí & lịch sử',
                            onSelect: () => openDeviceHistory(activeShip.id, dev.id),
                          })
                          if (isShipManager || isOps) {
                            overflowItems.push({
                              id: 'pos-credential',
                              label: 'Cấp khóa thiết bị POS',
                              onSelect: () => {
                                if (feedback?.tab === 'devices') setFeedback(null)
                                setDeviceTarget(dev)
                                setPosCredTtlHours('24')
                                setIssuedPosCred(null)
                                setPosTokenCopied(false)
                                setModalError(null)
                                setModal('pos-credential')
                              },
                            })
                            overflowItems.push({
                              id: 'revoke-pos-credential',
                              label: 'Thu hồi khóa POS',
                              onSelect: () => {
                                if (feedback?.tab === 'devices') setFeedback(null)
                                setDeviceTarget(dev)
                                setModalError(null)
                                setModal('revoke-pos-credential')
                              },
                            })
                            overflowItems.push({
                              id: 'pos-scope',
                              label: dev.status === 'ACTIVE' ? 'Phạm vi dịch vụ POS' : 'Phạm vi dịch vụ POS (cần thiết bị đang hoạt động)',
                              disabled: dev.status !== 'ACTIVE',
                              onSelect: () => {
                                if (feedback?.tab === 'devices') setFeedback(null)
                                void openPosScopeModal(activeShip.id, dev)
                              },
                            })
                          }
                        }
                        if (isShipManager && selectedShip?.status !== 'DECOMMISSIONED' && dev.status !== 'RETIRED') {
                          overflowItems.push({
                            id: 'status',
                            label: 'Đổi trạng thái',
                            onSelect: () => {
                              if (feedback?.tab === 'devices') setFeedback(null)
                              setDeviceTarget(dev)
                              setNextDevStatus(dev.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE')
                              setModalError(null)
                              setModal('device-status')
                            },
                          })
                        }
                        return (
                        <tr key={dev.id}>
                          <td className={styles.nowrap}><strong>{dev.code}</strong></td>
                          <td className={styles.nowrap}>{dev.serialNumber}</td>
                          <td>{dev.deviceModel?.trim().toLowerCase().startsWith(typeLabel.toLowerCase()) ? dev.deviceModel : typeLabel}{showModel ? ` · ${dev.deviceModel}` : ''}</td>
                          <td className={styles.nowrap}>
                            <Badge label={FLEET_DEVICE_STATUS_LABELS[dev.status] ?? 'Đang cập nhật'} tone={dev.status === 'ACTIVE' ? 'success' : 'neutral'} />
                          </td>
                          <td className={styles.nowrap}>
                            {dev.currentPlacementId
                              ? (() => {
                                  const resolvedArea = deviceAreaById[dev.id] ? areaById.get(deviceAreaById[dev.id]) : null
                                  return resolvedArea ? `${resolvedArea.name} (${formatDeckCodeOrFallback(resolvedArea.deckCode)})` : 'Đang xác minh vị trí'
                                })()
                              : 'Chưa bố trí'}
                          </td>
                          <td>
                            <div className={styles.actionRow}>
                              {dev.status === 'ACTIVE' && canMove ? (
                                <Button
                                  id={`fleet-device-row-focus-${dev.id}`}
                                  type="button"
                                  tone="secondary"
                                  size="compact"
                                  autoWidth
                                  onClick={() => {
                                    if (feedback?.tab === 'devices') setFeedback(null)
                                    setDeviceTarget(dev)
                                    setMoveAreaId('')
                                    setModalError(null)
                                    setModal('move-device')
                                  }}
                                >
                                  {dev.currentPlacementId ? 'Chuyển vị trí' : 'Bố trí thiết bị'}
                                </Button>
                              ) : dev.status === 'INACTIVE' ? (
                                <Button id={`fleet-device-row-focus-${dev.id}`} type="button" tone="secondary" size="compact" autoWidth onClick={() => openDeviceHistory(activeShip.id, dev.id)}>
                                  Xem chi tiết
                                </Button>
                              ) : (
                                <Button id={`fleet-device-row-focus-${dev.id}`} type="button" tone="secondary" size="compact" autoWidth onClick={() => openDeviceHistory(activeShip.id, dev.id)}>
                                  Xem lịch sử
                                </Button>
                              )}
                              {overflowItems.length > 0 && (
                                <ActionOverflowMenu
                                  label={`Thao tác khác cho thiết bị ${dev.code}`}
                                  items={overflowItems}
                                />
                              )}
                            </div>
                          </td>
                        </tr>
                        )
                      })}
                    </DataTable>

                    {devicesTotalPages > 1 && (
                      <ListFooter summary={`Hiển thị ${visibleDevicesForActiveShip.length} / ${devicesTotalCount} thiết bị`}>
                        <div className={styles.actionRow}>
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            disabled={devicesTablePage <= 0 || devicesTableLoading}
                            onClick={() => {
                              clearDeviceHistory()
                              setDevicesTableState(prev => ({
                                ...prev,
                                shipId: activeShip.id,
                                page: Math.max(0, devicesTablePage - 1),
                                settledKey: '',
                              }))
                            }}
                          >
                            Trang thiết bị trước
                          </Button>
                          <span style={{ fontSize: '0.875rem', color: 'var(--muted, #506777)' }}>
                            Trang {devicesTablePage + 1} / {devicesTotalPages}
                          </span>
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            disabled={devicesTablePage + 1 >= devicesTotalPages || devicesTableLoading}
                            onClick={() => {
                              clearDeviceHistory()
                              setDevicesTableState(prev => ({
                                ...prev,
                                shipId: activeShip.id,
                                page: devicesTablePage + 1,
                                settledKey: '',
                              }))
                            }}
                          >
                            Trang thiết bị sau
                          </Button>
                        </div>
                      </ListFooter>
                    )}
                  </>
                )}

                {resolvedHistoryTarget && (
                  <Panel
                    title={`Vị trí & lịch sử thiết bị: ${resolvedHistoryTarget.code}`}
                    actions={
                      <Button
                        type="button"
                        tone="text"
                        size="compact"
                        autoWidth
                        onClick={() => closeDeviceHistoryWithFocus(resolvedHistoryTarget.id)}
                      >
                        Đóng lịch sử
                      </Button>
                    }
                  >
                    <div className={styles.stack} data-device-history-id={resolvedHistoryTarget.id}>
                      {historyLoading ? (
                        <Loading label="Đang tải vị trí và lịch sử thiết bị…" />
                      ) : deviceHistorySlice.shipId === activeShip.id && deviceHistorySlice.deviceId === resolvedHistoryTarget.id && (deviceHistorySlice.status === 'error' || deviceHistorySlice.status === 'forbidden') ? (
                        <Notice
                          tone="error"
                          title={deviceHistorySlice.status === 'forbidden' ? 'Không có quyền xem lịch sử thiết bị' : 'Không thể tải lịch sử thiết bị'}
                        >
                          <p style={{ margin: '0 0 8px' }}>{deviceHistorySlice.error}</p>
                          {deviceHistorySlice.status === 'error' && (
                            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setDeviceHistoryTick(t => t + 1)}>
                              Thử lại
                            </Button>
                          )}
                        </Notice>
                      ) : deviceHistorySlice.shipId === activeShip.id && deviceHistorySlice.deviceId === resolvedHistoryTarget.id && deviceHistorySlice.status === 'loaded' ? (
                        <>
                          <p style={{ margin: 0, fontSize: '0.875rem' }}>
                            <strong>Vị trí hiện tại: </strong>
                            {deviceHistorySlice.currentPosition
                              ? `${areaById.get(deviceHistorySlice.currentPosition.shipAreaId)?.name ?? 'Khu vực trên tàu'} (đặt lúc ${formatInstantVietnam(deviceHistorySlice.currentPosition.placedAt)})`
                              : 'Hiện chưa bố trí tại khu vực nào.'}
                          </p>
                          {deviceHistorySlice.history.length > 0 && (
                            <DataTable label="Lịch sử vị trí thiết bị" headers={['Khu vực', 'Thời điểm bố trí', 'Thời điểm gỡ']} compact>
                              {deviceHistorySlice.history.map(pos => (
                                <tr key={pos.id}>
                                  <td>{areaById.get(pos.shipAreaId)?.name ?? 'Khu vực trên tàu'}</td>
                                  <td className={styles.nowrap}>{formatInstantVietnam(pos.placedAt)}</td>
                                  <td className={styles.nowrap}>{pos.releasedAt ? formatInstantVietnam(pos.releasedAt) : 'Đang đặt'}</td>
                                </tr>
                              ))}
                            </DataTable>
                          )}
                        </>
                      ) : null}
                    </div>
                  </Panel>
                )}
              </div>
            )}

            {activeTab === 'maintenance' && (
              <div className={styles.stack}>
                {maintenanceActionError && (
                  <Notice tone="error" title="Không thể hủy lịch bảo trì">
                    {maintenanceActionError}
                  </Notice>
                )}
                <div className={styles.actionRow}>
                  {isShipManager && selectedShip && selectedShip.status !== 'DECOMMISSIONED' && (
                    <Button
                      type="button"
                      tone="primary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        if (feedback?.tab === 'maintenance') setFeedback(null)
                        setMaintScope('SHIP')
                        setMaintCabinId('')
                        setMaintAreaId('')
                        setMaintStartsAt('')
                        setMaintEndsAt('')
                        setMaintReason('')
                        setModalError(null)
                        setModal('create-maintenance')
                      }}
                    >
                      Tạo lịch bảo trì
                    </Button>
                  )}
                </div>
                {maintenanceStatus === 'error' || maintenanceStatus === 'forbidden' ? (
                  <Notice
                    tone="error"
                    title={maintenanceStatus === 'forbidden' ? 'Không có quyền xem lịch bảo trì' : 'Không thể tải danh sách lịch bảo trì'}
                  >
                    <p style={{ margin: '0 0 8px' }}>{maintenanceError}</p>
                    {maintenanceStatus === 'error' && (
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                        Tải lại
                      </Button>
                    )}
                  </Notice>
                ) : isDetailLoading && maintenanceStatus === 'idle' ? (
                  <Loading label="Đang tải danh sách lịch bảo trì…" />
                ) : maintenanceBlocks.length === 0 ? (
                  <Empty title="Chưa có lịch bảo trì nào được đăng ký cho tàu này" />
                ) : (
                  <DataTable label="Lịch bảo trì tàu, phòng và khu vực" headers={['Phạm vi', 'Đối tượng', 'Thời gian (Giờ Việt Nam)', 'Lý do', 'Trạng thái', '']} compact stickyLastColumn>
                    {maintenanceBlocks.map(b => {
                      const targetLabel =
                        b.scopeType === 'SHIP'
                          ? selectedShip?.name ?? 'Toàn bộ tàu'
                          : b.scopeType === 'CABIN'
                            ? cabins.find(c => c.id === b.shipCabinId)?.code ?? 'Phòng trên tàu'
                            : (b.shipAreaId ? areaById.get(b.shipAreaId)?.name : null) ?? 'Khu vực trên tàu'
                      const ended = Number.isFinite(Date.parse(b.endsAt)) && Date.parse(b.endsAt) <= getCleanCoreServerNowMs()
                      return (
                        <tr key={b.id}>
                          <td className={styles.nowrap}>
                            {b.scopeType === 'SHIP' ? 'Toàn tàu' : b.scopeType === 'CABIN' ? 'Phòng' : 'Khu vực'}
                          </td>
                          <td className={styles.nowrap}><strong>{targetLabel}</strong></td>
                          <td className={styles.nowrap}>
                            {formatInstantVietnam(b.startsAt)} → {formatInstantVietnam(b.endsAt)}
                          </td>
                          <td>{b.reason || '—'}</td>
                          <td className={styles.nowrap}>
                            <Badge
                              label={b.status === 'SCHEDULED' ? (ended ? 'Đã kết thúc' : 'Đã lên lịch') : 'Đã hủy'}
                              tone={b.status === 'SCHEDULED' && !ended ? 'warning' : 'neutral'}
                            />
                          </td>
                          <td>
                            {isShipManager && b.status === 'SCHEDULED' && !ended && (
                              <Button
                                type="button"
                                tone="secondary"
                                size="compact"
                                autoWidth
                                disabled={mutating}
                                onClick={() => {
                                  setMaintenanceActionError(null)
                                  setCancelMaintTarget(b)
                                  setModal('cancel-maintenance')
                                }}
                              >
                                Hủy lịch
                              </Button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </DataTable>
                )}
              </div>
            )}

            {activeTab === 'inspections' && inspectionPort && (() => {
              const selectedInspCruise = inspCruises.find(c => c.id === inspSelectedCruiseId) ?? null
              const canEditInspection = Boolean(
                isShipManager
                  && selectedInspCruise
                  && selectedInspCruise.status !== 'IN_PROGRESS'
                  && selectedInspCruise.status !== 'COMPLETED'
                  && selectedInspCruise.status !== 'CANCELLED',
              )
              return (
                <div className={styles.stack}>
                  {inspFeedback && <Notice tone="success" title="Đã cập nhật">{inspFeedback}</Notice>}
                  {inspCruisesError && (
                    <Notice tone="error" title="Không thể tải danh sách chuyến của tàu">
                      <p style={{ margin: '0 0 8px' }}>{inspCruisesError}</p>
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setInspReloadTick(t => t + 1)}>
                        Thử lại
                      </Button>
                    </Notice>
                  )}
                  {inspCruisesLoading ? (
                    <Loading label="Đang tải danh sách chuyến gắn với tàu…" />
                  ) : inspCruises.length === 0 ? (
                    <Empty title="Tàu chưa có chuyến du thuyền nào cần kiểm tra trước khởi hành" />
                  ) : (
                    <>
                      <div className={styles.actionRow} style={{ alignItems: 'flex-end', gap: 12 }}>
                        <div style={{ flex: '1 1 360px', minWidth: 'min(280px, 100%)' }}>
                          <Field htmlFor="ship-insp-cruise" label="Chọn chuyến cần kiểm tra tàu T-3">
                            <select
                              id="ship-insp-cruise"
                              value={inspSelectedCruiseId}
                              onChange={e => {
                                const nextId = e.target.value
                                if (nextId === inspSelectedCruiseId) return
                                if (hasUnsavedInspDrafts) {
                                  setPendingInspDiscard({ kind: 'cruise', cruiseId: nextId })
                                  return
                                }
                                setInspSelectedCruiseId(nextId)
                                setInspFeedback(null)
                                setInspError(null)
                              }}
                            >
                              {(() => {
                                const upcoming = inspCruises.filter(c => c.status !== 'IN_PROGRESS' && c.status !== 'COMPLETED' && c.status !== 'CANCELLED')
                                const closed = inspCruises.filter(c => c.status === 'IN_PROGRESS' || c.status === 'COMPLETED' || c.status === 'CANCELLED')
                                const statusLabel = (st: string) =>
                                  st === 'APPROVED'
                                    ? 'Đã phê duyệt'
                                    : st === 'PENDING_APPROVAL'
                                      ? 'Chờ duyệt'
                                      : st === 'DRAFT'
                                        ? 'Bản nháp'
                                        : st === 'IN_PROGRESS'
                                          ? 'Đang vận hành'
                                          : st === 'COMPLETED'
                                            ? 'Hoàn thành'
                                            : 'Đã hủy'
                                return (
                                  <>
                                    {upcoming.length > 0 && (
                                      <optgroup label={`Cần kiểm tra trước khởi hành (${upcoming.length})`}>
                                        {upcoming.map(c => (
                                          <option key={c.id} value={c.id}>
                                            {c.code} — {c.title} ({statusLabel(c.status)} · {formatInstantVietnam(c.departureAt)})
                                          </option>
                                        ))}
                                      </optgroup>
                                    )}
                                    {closed.length > 0 && (
                                      <optgroup label={`Đang chạy / Đã kết thúc (${closed.length})`}>
                                        {closed.map(c => (
                                          <option key={c.id} value={c.id}>
                                            {c.code} — {c.title} ({statusLabel(c.status)} · {formatInstantVietnam(c.departureAt)})
                                          </option>
                                        ))}
                                      </optgroup>
                                    )}
                                  </>
                                )
                              })()}
                            </select>
                          </Field>
                        </div>
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setInspReloadTick(t => t + 1)}>
                          Tải lại phiếu kiểm tra
                        </Button>
                      </div>

                      {selectedInspCruise && !canEditInspection && isShipManager && (
                        <Notice tone="info" title="Phiếu kiểm tra đang ở chế độ chỉ đọc">
                          Chuyến đã khởi hành, hoàn thành hoặc bị hủy nên không thể chỉnh sửa kết quả kiểm tra T-3.
                        </Notice>
                      )}

                      {inspError && (
                        <Notice tone="error" title="Chưa thể tải hoặc cập nhật phiếu kiểm tra">
                          {inspError}
                        </Notice>
                      )}

                      {inspRecordLoading ? (
                        <Loading label="Đang tải danh sách hạng mục kiểm tra tàu…" />
                      ) : inspRecord ? (() => {
                        const dueInfo = formatInspectionDueStatusVi(inspRecord.dueStatus)
                        return (
                        <div className={styles.stack}>
                          <div className={styles.actionRow} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                            <div className={styles.actionRow}>
                              <Badge
                                label={inspRecord.departureReady ? 'Đạt điều kiện khởi hành' : 'Chưa hoàn tất kiểm tra'}
                                tone={inspRecord.departureReady ? 'success' : 'warning'}
                              />
                              <Badge label={dueInfo.label} tone={dueInfo.tone} />
                              <span style={{ fontSize: '0.875rem', color: 'var(--muted, #506777)' }}>
                                Đạt {inspRecord.items.filter(i => i.passed).length} / {inspRecord.items.length} hạng mục
                                {' · '}Quy định T-3: {formatT3PolicyLabelVi(inspRecord.t3Policy)}
                              </span>
                            </div>
                            {canEditInspection && dirtyInspItems.length > 0 && (
                              <Button
                                type="button"
                                tone="primary"
                                size="compact"
                                autoWidth
                                busy={inspSavingCode === '__batch__'}
                                disabled={inspSavingCode !== null}
                                onClick={() => void handleSaveAllInspectionDrafts()}
                              >
                                Lưu tất cả thay đổi ({dirtyInspItems.length} mục)
                              </Button>
                            )}
                          </div>
                          {inspRecord.items.length === 0 ? (
                            <Empty title="Phiếu kiểm tra chưa có hạng mục nào">
                              {inspRecord.checklistTemplateId === null && canEditInspection
                                ? 'Chưa có mẫu kiểm tra chuẩn áp dụng cho chuyến này. Bạn có thể bổ sung trực tiếp hạng mục kiểm tra bên dưới.'
                                : undefined}
                            </Empty>
                          ) : (
                            <DataTable
                              label="Phiếu kiểm tra tàu trước khởi hành T-3"
                              headers={['Hạng mục kiểm tra', 'Yêu cầu', 'Kết quả', 'Ghi chú minh chứng', 'Thao tác']}
                              compact
                              stickyLastColumn
                            >
                              {inspRecord.items.map(item => {
                                const draft = inspDrafts[item.itemCode] ?? { passed: item.passed, evidenceNote: item.evidenceNote ?? '' }
                                const dirty = draft.passed !== item.passed || draft.evidenceNote.trim() !== (item.evidenceNote ?? '').trim()
                                return (
                                  <tr key={item.id}>
                                    <td>
                                      <strong>{item.label}</strong>
                                      <div style={{ fontSize: '0.75rem', color: 'var(--muted, #506777)' }}>{item.itemCode}</div>
                                    </td>
                                    <td className={styles.nowrap}>
                                      <Badge label={item.mandatory ? 'Bắt buộc' : 'Khuyến nghị'} tone={item.mandatory ? 'warning' : 'neutral'} />
                                    </td>
                                    <td className={styles.nowrap}>
                                      {canEditInspection ? (
                                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                                          <input
                                            type="checkbox"
                                            checked={draft.passed}
                                            disabled={inspSavingCode !== null}
                                            onChange={e => {
                                              const nextPassed = e.target.checked
                                              setInspDrafts(prev => ({
                                                ...prev,
                                                [item.itemCode]: { ...draft, passed: nextPassed },
                                              }))
                                            }}
                                          />
                                          <span>{draft.passed ? 'Đạt' : 'Chưa đạt'}</span>
                                        </label>
                                      ) : (
                                        <Badge label={item.passed ? 'Đạt' : 'Chưa đạt'} tone={item.passed ? 'success' : 'warning'} />
                                      )}
                                    </td>
                                    <td style={{ minWidth: 215 }}>
                                      {canEditInspection ? (
                                        <input
                                          type="text"
                                          maxLength={500}
                                          aria-label={`Ghi chú minh chứng cho ${item.label}`}
                                          value={draft.evidenceNote}
                                          disabled={inspSavingCode !== null}
                                          placeholder="Biên bản, chỉ số đo…"
                                          onChange={e => {
                                            const nextNote = e.target.value
                                            setInspDrafts(prev => ({
                                              ...prev,
                                              [item.itemCode]: { ...draft, evidenceNote: nextNote },
                                            }))
                                          }}
                                        />
                                      ) : (
                                        item.evidenceNote ?? '—'
                                      )}
                                    </td>
                                    <td className={styles.nowrap}>
                                      {canEditInspection ? (
                                        <Button
                                          type="button"
                                          tone={dirty ? 'primary' : 'secondary'}
                                          size="compact"
                                          autoWidth
                                          busy={inspSavingCode === item.itemCode}
                                          disabled={inspSavingCode !== null || !dirty}
                                          onClick={() => void handleSaveInspectionItem(item)}
                                        >
                                          Lưu mục
                                        </Button>
                                      ) : (
                                        <span style={{ fontSize: '0.8125rem', color: 'var(--muted, #506777)' }}>
                                          {item.checkedAt ? formatInstantVietnam(item.checkedAt) : '—'}
                                        </span>
                                      )}
                                    </td>
                                  </tr>
                                )
                              })}
                            </DataTable>
                          )}
                          {inspRecord.checklistTemplateId === null && canEditInspection && (
                            <Panel title="Bổ sung hạng mục kiểm tra (phiếu chưa gắn mẫu chuẩn)">
                              <form className={styles.formStack} onSubmit={handleAddAdHocInspectionItem} noValidate>
                                <div className={styles.formGrid}>
                                  <Field htmlFor="adhoc-insp-code" label="Mã hạng mục *" error={newInspFieldErrors.code}>
                                    <input
                                      id="adhoc-insp-code"
                                      type="text"
                                      maxLength={64}
                                      placeholder="VD: AN-TOAN-CUU-SINH"
                                      value={newInspCode}
                                      onChange={e =>
                                        patchAdHocInsp({
                                          code: e.target.value.toUpperCase(),
                                          errors: newInspFieldErrors.code ? { ...newInspFieldErrors, code: undefined } : newInspFieldErrors,
                                        })
                                      }
                                      disabled={inspSavingCode !== null}
                                    />
                                  </Field>
                                  <Field htmlFor="adhoc-insp-label" label="Tên hạng mục *" error={newInspFieldErrors.label}>
                                    <input
                                      id="adhoc-insp-label"
                                      type="text"
                                      maxLength={255}
                                      placeholder="VD: Kiểm tra áo phao và xuồng cứu sinh"
                                      value={newInspLabel}
                                      onChange={e =>
                                        patchAdHocInsp({
                                          label: e.target.value,
                                          errors: newInspFieldErrors.label ? { ...newInspFieldErrors, label: undefined } : newInspFieldErrors,
                                        })
                                      }
                                      disabled={inspSavingCode !== null}
                                    />
                                  </Field>
                                </div>
                                <Field htmlFor="adhoc-insp-note" label="Ghi chú minh chứng">
                                  <input
                                    id="adhoc-insp-note"
                                    type="text"
                                    maxLength={500}
                                    value={newInspNote}
                                    onChange={e => patchAdHocInsp({ note: e.target.value })}
                                    disabled={inspSavingCode !== null}
                                  />
                                </Field>
                                <div className={styles.actionRow}>
                                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                    <input type="checkbox" checked={newInspMandatory} onChange={e => patchAdHocInsp({ mandatory: e.target.checked })} disabled={inspSavingCode !== null} />
                                    <span>Hạng mục bắt buộc</span>
                                  </label>
                                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                    <input type="checkbox" checked={newInspPassed} onChange={e => patchAdHocInsp({ passed: e.target.checked })} disabled={inspSavingCode !== null} />
                                    <span>Đã đạt kiểm tra</span>
                                  </label>
                                  <Button type="submit" tone="primary" size="compact" autoWidth busy={inspSavingCode === '__new__'} disabled={inspSavingCode !== null}>
                                    Thêm hạng mục
                                  </Button>
                                </div>
                              </form>
                            </Panel>
                          )}
                        </div>
                        )
                      })() : null}
                    </>
                  )}
                </div>
              )
            })()}
          </div>
        </Panel>
        </>
      )}

      {/* Create Ship Modal */}
      {modal === 'create-ship' && (() => {
        const createModelItems = (createModelsPage?.items ?? []).filter(m => m.status === 'ACTIVE')
        const createModelTotal = createModelsPage?.total ?? 0
        const createModelTotalPages = Math.max(1, Math.ceil(createModelTotal / 20))
        return (
        <Modal
          title="Tạo tàu mới"
          description="Tàu mới sẽ tự động gán cho bạn làm Quản lý tàu và tạo sẵn danh sách khu vực từ phiên bản mô hình đã chọn."
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button
                type="submit"
                form="cc-create-ship-form"
                tone="primary"
                autoWidth
                busy={mutating}
                disabled={mutating || !createModelReady}
              >
                {mutating ? 'Đang tạo tàu…' : 'Tạo tàu'}
              </Button>
            </div>
          }
        >
          <form id="cc-create-ship-form" className={`${styles.formStack} ${styles.modalFormScrollPadding}`.trim()} onSubmit={handleCreateShip} noValidate>
            {modalError && <Notice tone="error" title="Không thể tạo tàu">{modalError}</Notice>}

            <fieldset className={styles.modalSection}>
              <legend className={styles.modalSectionTitle}>1. Mô hình tàu</legend>

              <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', flexWrap: 'wrap' }} data-no-dirty>
                <div style={{ flex: '1 1 200px' }}>
                  <Field htmlFor="ship-model-search" label="Tìm mô hình tàu theo tên">
                    <input
                      id="ship-model-search"
                      type="search"
                      placeholder="Nhập tên mô hình để lọc…"
                      value={createModelDraftQuery}
                      onChange={e => setCreateModelDraftQuery(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          setCreateModelPageIndex(0)
                          setCreateModelAppliedQuery(createModelDraftQuery.trim())
                        }
                      }}
                      disabled={mutating}
                    />
                  </Field>
                </div>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  disabled={mutating || createModelsLoading}
                  onClick={() => {
                    setCreateModelPageIndex(0)
                    setCreateModelAppliedQuery(createModelDraftQuery.trim())
                  }}
                >
                  Tìm mô hình
                </Button>
                {(createModelDraftQuery.trim() || createModelAppliedQuery.trim()) && (
                  <Button
                    type="button"
                    tone="text"
                    size="compact"
                    autoWidth
                    disabled={mutating}
                    onClick={() => {
                      setCreateModelDraftQuery('')
                      setCreateModelAppliedQuery('')
                      setCreateModelPageIndex(0)
                    }}
                  >
                    Xóa lọc
                  </Button>
                )}
              </div>

              {createModelsError && (
                <Notice
                  tone="error"
                  title={createModelsForbidden ? 'Không có quyền xem danh sách mô hình' : 'Không thể tải danh sách mô hình'}
                >
                  <p style={{ margin: '0 0 8px' }}>{createModelsError}</p>
                  {!createModelsForbidden && (
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => setCreateModelsReloadTick(t => t + 1)}
                    >
                      Thử tải lại
                    </Button>
                  )}
                </Notice>
              )}

              <div data-field-group>
                <Field
                  htmlFor="ship-model-select"
                  label="Mô hình tàu *"
                  error={createFieldErrors.model}
                  hint={createModelsLoading ? 'Đang tải danh sách mô hình…' : undefined}
                >
                  <select
                    id="ship-model-select"
                    value={selectedCreateModelId}
                    onChange={e => {
                      const nextId = e.target.value
                      setSelectedCreateModelId(nextId)
                      setShipModelVersionId('')
                      setCreateFieldErrors(prev => ({ ...prev, model: undefined, version: undefined, capacity: undefined }))
                      setModalError(null)
                      if (!nextId) {
                        setCreateModelDetailState({
                          modelId: '',
                          settledKey: '',
                          status: 'idle',
                          detail: null,
                          versions: [],
                          error: null,
                        })
                      }
                    }}
                    disabled={mutating || createModelsLoading || Boolean(createModelsError)}
                  >
                    <option value="">Chọn mô hình khả dụng</option>
                    {createModelItems.map(m => {
                      const verLabel = m.version ? ` · v${m.version.version}` : ''
                      const capLabel = m.version?.manifest.capacity != null
                        ? ` · ${m.version.manifest.capacity.toLocaleString('vi-VN')} khách`
                        : ''
                      const assetLabel = m.version?.binaryAssetAvailable ? ' · Có 3D' : ''
                      return (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.code}){verLabel}{capLabel}{assetLabel}
                        </option>
                      )
                    })}
                  </select>
                </Field>
              </div>

              {!createModelsLoading && !createModelsError && createModelTotalPages > 1 && (
                <div className={styles.actionRow}>
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={createModelPageIndex <= 0 || createModelsLoading}
                    onClick={() => setCreateModelPageIndex(p => Math.max(0, p - 1))}
                  >
                    Trang mô hình trước
                  </Button>
                  <span style={{ fontSize: '0.82rem', color: 'var(--muted, #506777)' }}>
                    Trang {createModelPageIndex + 1} / {createModelTotalPages} ({createModelTotal} mô hình)
                  </span>
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={createModelPageIndex + 1 >= createModelTotalPages || createModelsLoading}
                    onClick={() => setCreateModelPageIndex(p => p + 1)}
                  >
                    Trang mô hình sau
                  </Button>
                </div>
              )}

              {!createModelsLoading && !createModelsError && createModelsPage && createModelItems.length === 0 && (
                <Notice tone="info" title="Chưa có mô hình khả dụng">
                  {createModelAppliedQuery
                    ? `Không tìm thấy mô hình đang hoạt động khớp với “${createModelAppliedQuery}”. Thử đổi từ khóa hoặc xóa bộ lọc.`
                    : 'Hiện chưa có mô hình tàu đang hoạt động trong phạm vi của bạn. Vui lòng liên hệ Quản trị hệ thống để cập nhật thư viện mô hình.'}
                </Notice>
              )}

              {selectedCreateModelId && createModelDetailLoading && (
                <Loading label="Đang xác minh phiên bản và sức chứa thiết kế của mô hình…" />
              )}

              {selectedCreateModelId && !createModelDetailLoading && (createModelDetailState.status === 'error' || createModelDetailState.status === 'forbidden') && (
                <Notice
                  tone="error"
                  title={
                    createModelDetailState.status === 'forbidden'
                      ? 'Không có quyền xác minh mô hình'
                      : 'Không thể xác minh chi tiết mô hình'
                  }
                >
                  <p style={{ margin: '0 0 8px' }}>{createModelDetailState.error}</p>
                  {createModelDetailState.status === 'error' && (
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => setCreateModelDetailReloadTick(t => t + 1)}
                    >
                      Thử tải lại chi tiết mô hình
                    </Button>
                  )}
                </Notice>
              )}

              {verifiedCreateDetail && verifiedCreateDetail.status !== 'ACTIVE' && (
                <Notice tone="warning" title="Mô hình đã ngừng sử dụng">
                  Mô hình {verifiedCreateDetail.name} ({verifiedCreateDetail.code}) không còn ở trạng thái hoạt động, không thể dùng để tạo tàu mới.
                </Notice>
              )}

              {verifiedCreateDetail && verifiedCreateDetail.status === 'ACTIVE' && verifiedCreateVersions.length === 0 && (
                <Notice tone="warning" title="Mô hình chưa có phiên bản đang hoạt động">
                  Mô hình {verifiedCreateDetail.name} ({verifiedCreateDetail.code}) hiện chưa có phiên bản thiết kế đủ điều kiện. Vui lòng chọn mô hình khác hoặc liên hệ Quản trị hệ thống.
                </Notice>
              )}

              {verifiedCreateDetail && verifiedCreateDetail.status === 'ACTIVE' && verifiedCreateVersions.length > 0 && (
                <>
                  <div data-field-group>
                    <Field
                      htmlFor="ship-model-version-select"
                      label="Phiên bản mô hình *"
                      error={createFieldErrors.version}
                    >
                      <select
                        id="ship-model-version-select"
                        value={shipModelVersionId}
                        onChange={e => {
                          setShipModelVersionId(e.target.value)
                          setCreateFieldErrors(prev => ({ ...prev, version: undefined, capacity: undefined }))
                        }}
                        disabled={mutating}
                      >
                        {verifiedCreateVersions.map(v => (
                          <option key={v.id} value={v.id}>
                            Phiên bản {v.version}
                            {verifiedCreateDetail.latestVersion?.id === v.id ? ' (Mới nhất)' : ''}
                            {v.standardEligibility ? ` · ${FLEET_STANDARD_ELIGIBILITY_LABELS[v.standardEligibility] ?? 'Đã phân loại'}` : ''}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>

                  {selectedCreateVersion && (
                    <Notice tone="info" title={`Đã xác minh: ${verifiedCreateDetail.name} (${verifiedCreateDetail.code})`}>
                      Phiên bản {selectedCreateVersion.version}
                      {' · '}
                      Sức chứa thiết kế:{' '}
                      <strong>
                        {selectedDesignCapacity !== null
                          ? `${selectedDesignCapacity.toLocaleString('vi-VN')} khách`
                          : 'Chưa xác định'}
                      </strong>
                    </Notice>
                  )}
                </>
              )}
            </fieldset>

            <fieldset className={styles.modalSection}>
              <legend className={styles.modalSectionTitle}>2. Thông tin đăng ký</legend>
              <div className={styles.formGrid}>
                <div data-field-group>
                  <Field htmlFor="ship-code" label="Mã tàu *" error={createFieldErrors.code}>
                    <input
                      id="ship-code"
                      type="text"
                      value={shipCode}
                      onChange={e => {
                        setShipCode(e.target.value)
                        if (createFieldErrors.code) setCreateFieldErrors(prev => ({ ...prev, code: undefined }))
                      }}
                      disabled={mutating}
                    />
                  </Field>
                </div>
                <div data-field-group>
                  <Field htmlFor="ship-name" label="Tên tàu *" error={createFieldErrors.name}>
                    <input
                      id="ship-name"
                      type="text"
                      value={shipName}
                      onChange={e => {
                        setShipName(e.target.value)
                        if (createFieldErrors.name) setCreateFieldErrors(prev => ({ ...prev, name: undefined }))
                      }}
                      disabled={mutating}
                    />
                  </Field>
                </div>
              </div>
              <div className={styles.formGrid}>
                <div data-field-group>
                  <Field
                    htmlFor="ship-reg"
                    label="Số đăng ký tàu *"
                    hint="2–60 ký tự in hoa (A–Z, 0–9, _, ., -), không có khoảng trắng (ví dụ: QN-8688 hoặc IMO-9123456)."
                    error={createFieldErrors.regNo}
                  >
                    <input
                      id="ship-reg"
                      type="text"
                      maxLength={60}
                      placeholder="Ví dụ: QN-8688 hoặc IMO-9123456"
                      value={shipRegNo}
                      onChange={e => {
                        setShipRegNo(e.target.value.toUpperCase())
                        if (createFieldErrors.regNo) setCreateFieldErrors(prev => ({ ...prev, regNo: undefined }))
                      }}
                      disabled={mutating}
                    />
                  </Field>
                </div>
                <div data-field-group>
                  <Field
                    htmlFor="ship-country"
                    label="Quốc gia đăng ký *"
                    hint="Mã quốc gia ISO 2 ký tự (ví dụ: VN)."
                    error={createFieldErrors.regCountry}
                  >
                    <input
                      id="ship-country"
                      type="text"
                      maxLength={2}
                      list="cc-ship-reg-countries"
                      placeholder="VN"
                      value={shipRegCountry}
                      onChange={e => {
                        setShipRegCountry(e.target.value.toUpperCase())
                        if (createFieldErrors.regCountry) setCreateFieldErrors(prev => ({ ...prev, regCountry: undefined }))
                      }}
                      disabled={mutating}
                    />
                    <datalist id="cc-ship-reg-countries">
                      <option value="VN">Việt Nam</option>
                      <option value="SG">Singapore</option>
                      <option value="PA">Panama</option>
                      <option value="BS">Bahamas</option>
                      <option value="MH">Marshall Islands</option>
                    </datalist>
                  </Field>
                </div>
              </div>
            </fieldset>

            <fieldset className={styles.modalSection}>
              <legend className={styles.modalSectionTitle}>3. Thông số khai thác</legend>
              <div data-field-group>
                <Field
                  htmlFor="ship-cap"
                  label="Sức chứa khai thác (khách) *"
                  error={createFieldErrors.capacity}
                  hint={
                    selectedDesignCapacity !== null
                      ? `Số nguyên dương từ 1 đến ${selectedDesignCapacity.toLocaleString('vi-VN')} khách.`
                      : 'Số nguyên dương. Giới hạn tối đa theo thiết kế sẽ hiển thị sau khi chọn mô hình.'
                  }
                >
                  <input
                    id="ship-cap"
                    type="number"
                    min={1}
                    step={1}
                    max={selectedDesignCapacity ?? undefined}
                    value={shipCapacity}
                    onChange={e => {
                      setShipCapacity(e.target.value)
                      if (createFieldErrors.capacity) setCreateFieldErrors(prev => ({ ...prev, capacity: undefined }))
                    }}
                    disabled={mutating}
                  />
                </Field>
              </div>
              <div className={styles.stack} style={{ gap: '10px' }}>
                <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--muted, #506777)' }}>
                  Thông số hành trình (tùy chọn): đơn vị kn là hải lý/giờ (0 &lt; giá trị ≤ 60 kn, tối đa 2 chữ số thập phân). Khi khai báo tốc độ phải nhập nguồn xác minh tương ứng.
                </p>
                <div className={styles.formGrid}>
                  <div data-field-group>
                    <Field htmlFor="ship-max-speed" label="Tốc độ tối đa (kn)" error={createFieldErrors.speed} hint="Hải lý/giờ (kn)">
                      <input id="ship-max-speed" type="number" step="0.01" min="0.01" max="60" placeholder="Chưa cấu hình" value={shipMaxSpeed} onChange={e => setShipMaxSpeed(e.target.value)} disabled={mutating} />
                    </Field>
                  </div>
                  <Field htmlFor="ship-max-speed-source" label="Nguồn xác minh tốc độ tối đa">
                    <input id="ship-max-speed-source" type="text" placeholder="VD: Hồ sơ đăng kiểm VR-2026" value={shipMaxSpeedSource} onChange={e => setShipMaxSpeedSource(e.target.value)} disabled={mutating} />
                  </Field>
                </div>
                <div className={styles.formGrid}>
                  <Field htmlFor="ship-cruising-speed" label="Tốc độ hành trình (kn)" hint="Không vượt quá tốc độ tối đa">
                    <input id="ship-cruising-speed" type="number" step="0.01" min="0.01" max="60" placeholder="Chưa cấu hình" value={shipCruisingSpeed} onChange={e => setShipCruisingSpeed(e.target.value)} disabled={mutating} />
                  </Field>
                  <Field htmlFor="ship-cruising-speed-source" label="Nguồn tốc độ hành trình">
                    <input id="ship-cruising-speed-source" type="text" placeholder="VD: Nhật ký vận hành thực tế" value={shipCruisingSpeedSource} onChange={e => setShipCruisingSpeedSource(e.target.value)} disabled={mutating} />
                  </Field>
                </div>
              </div>
            </fieldset>
          </form>
        </Modal>
        )
      })()}

      {/* Edit Ship Modal */}
      {modal === 'edit-ship' && selectedShip && (() => {
        const editShipDirty =
          shipName.trim() !== selectedShip.name
          || shipCapacity.trim() !== String(selectedShip.operatingCapacity)
          || shipStatus !== selectedShip.status
          || shipMaxSpeed.trim() !== (selectedShip.maxSpeedKnots !== null ? String(selectedShip.maxSpeedKnots) : '')
          || shipMaxSpeedSource.trim() !== (selectedShip.maxSpeedSource ?? '')
          || shipCruisingSpeed.trim() !== (selectedShip.cruisingSpeedKnots !== null ? String(selectedShip.cruisingSpeedKnots) : '')
          || shipCruisingSpeedSource.trim() !== (selectedShip.cruisingSpeedSource ?? '')
        return (
        <Modal
          title="Chỉnh sửa thông tin tàu"
          onClose={closeModal}
          busy={mutating}
          dirty={editShipDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              {staleConflict && (
                <Button
                  type="button"
                  tone="secondary"
                  autoWidth
                  disabled={mutating}
                  onClick={() => {
                    setModal(null)
                    setModalError(null)
                    setStaleConflict(false)
                    setReloadTick(t => t + 1)
                  }}
                >
                  Tải lại bản mới nhất
                </Button>
              )}
              <Button type="submit" form="cc-edit-ship-form" tone="primary" autoWidth busy={mutating} disabled={staleConflict || !editShipDirty}>Lưu thay đổi</Button>
            </div>
          }
        >
          <form id="cc-edit-ship-form" className={styles.formStack} onSubmit={handleEditShip} noValidate>
            {modalError && <Notice tone="error" title="Không thể cập nhật">{modalError}</Notice>}
            <Field htmlFor="edit-ship-name" label="Tên tàu *">
              <input id="edit-ship-name" type="text" maxLength={200} value={shipName} onChange={e => setShipName(e.target.value)} disabled={mutating} />
            </Field>
            <Field
              htmlFor="edit-ship-cap"
              label="Sức chứa khai thác (khách) *"
              hint={
                editShipDesignCap !== null
                  ? `Số nguyên dương tối đa theo thiết kế mô hình: ${editShipDesignCap.toLocaleString('vi-VN')} khách.`
                  : 'Số nguyên dương, không vượt quá sức chứa thiết kế của mô hình.'
              }
            >
              <input
                id="edit-ship-cap"
                type="number"
                min={1}
                step={1}
                max={editShipDesignCap ?? undefined}
                value={shipCapacity}
                onChange={e => setShipCapacity(e.target.value)}
                disabled={mutating}
              />
            </Field>
            <Field htmlFor="edit-ship-status" label="Trạng thái khai thác *">
              <select id="edit-ship-status" value={shipStatus} onChange={e => setShipStatus(e.target.value as 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE')} disabled={mutating}>
                <option value="ACTIVE">Đang khai thác</option>
                <option value="MAINTENANCE">Đang bảo trì</option>
                <option value="INACTIVE">Tạm ngưng</option>
              </select>
            </Field>
            <div className={styles.stack}>
              <strong>Thông số hành trình</strong>
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--muted, #506777)' }}>
                Đơn vị kn là hải lý/giờ. Giữ nguyên nếu không thay đổi tốc độ (tốc độ đã lưu không thể xóa trắng).
              </p>
              <div className={styles.formGrid}>
                <Field htmlFor="edit-ship-max-speed" label="Tốc độ tối đa (kn)" hint="Hải lý/giờ (kn)">
                  <input id="edit-ship-max-speed" type="number" step="0.01" min="0.01" max="60" placeholder="Chưa cấu hình" value={shipMaxSpeed} onChange={e => setShipMaxSpeed(e.target.value)} disabled={mutating} />
                </Field>
                <Field htmlFor="edit-ship-max-speed-source" label="Nguồn xác minh tốc độ tối đa">
                  <input id="edit-ship-max-speed-source" type="text" maxLength={200} placeholder="Chưa cấu hình" value={shipMaxSpeedSource} onChange={e => setShipMaxSpeedSource(e.target.value)} disabled={mutating} />
                </Field>
              </div>
              <div className={styles.formGrid}>
                <Field htmlFor="edit-ship-cruising-speed" label="Tốc độ hành trình (kn)" hint="Không vượt quá tốc độ tối đa">
                  <input id="edit-ship-cruising-speed" type="number" step="0.01" min="0.01" max="60" placeholder="Chưa cấu hình" value={shipCruisingSpeed} onChange={e => setShipCruisingSpeed(e.target.value)} disabled={mutating} />
                </Field>
                <Field htmlFor="edit-ship-cruising-speed-source" label="Nguồn tốc độ hành trình">
                  <input id="edit-ship-cruising-speed-source" type="text" maxLength={200} placeholder="Chưa cấu hình" value={shipCruisingSpeedSource} onChange={e => setShipCruisingSpeedSource(e.target.value)} disabled={mutating} />
                </Field>
              </div>
            </div>
          </form>
        </Modal>
        )
      })()}

      {/* OPS Planning Speed Modal */}
      {modal === 'planning-speed' && selectedShip && isOps && (
        <Modal
          title="Cập nhật tốc độ lập kế hoạch"
          description="Cập nhật tốc độ hành trình dùng để gợi ý giờ đến cho các lịch trình nháp. Không thay đổi các lịch trình đã phê duyệt."
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              {staleConflict && (
                <Button
                  type="button"
                  tone="secondary"
                  autoWidth
                  disabled={mutating}
                  onClick={() => {
                    setModal(null)
                    setModalError(null)
                    setStaleConflict(false)
                    setReloadTick(t => t + 1)
                  }}
                >
                  Tải lại bản mới nhất
                </Button>
              )}
              <Button type="submit" form="cc-planning-speed-form" tone="primary" autoWidth busy={mutating} disabled={staleConflict}>
                Lưu tốc độ lập kế hoạch
              </Button>
            </div>
          }
        >
          <form id="cc-planning-speed-form" className={styles.formStack} onSubmit={handlePatchPlanningSpeed} noValidate>
            {modalError && <Notice tone="error" title="Không thể cập nhật tốc độ lập kế hoạch">{modalError}</Notice>}
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--muted, #506777)' }}>
              Tốc độ tối đa hiện tại: <strong>{selectedShip.maxSpeedKnots !== null ? `${selectedShip.maxSpeedKnots} kn` : 'Chưa cấu hình'}</strong> · Đơn vị kn là hải lý/giờ.
            </p>
            <Field htmlFor="ops-cruising-speed" label="Tốc độ hành trình (kn) *" hint="Lớn hơn 0, tối đa 60 kn, tối đa 2 chữ số thập phân">
              <input id="ops-cruising-speed" type="number" step="0.01" min="0.01" max="60" placeholder="VD: 12" value={planningSpeedKnots} onChange={e => setPlanningSpeedKnots(e.target.value)} disabled={mutating} />
            </Field>
            <Field htmlFor="ops-cruising-speed-source" label="Nguồn tốc độ hành trình *">
              <input id="ops-cruising-speed-source" type="text" placeholder="VD: Nhật ký hành trình Q4/2026" value={planningSpeedSource} onChange={e => setPlanningSpeedSource(e.target.value)} disabled={mutating} />
            </Field>
            <Field htmlFor="ops-cruising-speed-reason" label="Lý do điều chỉnh (tùy chọn)">
              <input id="ops-cruising-speed-reason" type="text" placeholder="VD: Hiệu chỉnh theo điều kiện khai thác thực tế" value={planningSpeedReason} onChange={e => setPlanningSpeedReason(e.target.value)} disabled={mutating} />
            </Field>
          </form>
        </Modal>
      )}

      {/* Create Cabin Modal (U03-04: backed by GET /ships/{id}/model-cabin-candidates) */}
      {modal === 'create-cabin' && (() => {
        const deckScopedCandidates = cabinDeckCode
          ? modelCabinCandidates.filter(mc => mc.deckCode === cabinDeckCode)
          : modelCabinCandidates
        const modelCabinOptions: ReferencePickerOption[] = deckScopedCandidates.map(mc => {
          const isBound = mc.bound || cabins.some(c => c.modelCabinCode && c.modelCabinCode.toUpperCase() === mc.modelCabinCode.toUpperCase())
          const boundCode = mc.boundPhysicalCode
            ?? cabins.find(c => c.modelCabinCode && c.modelCabinCode.toUpperCase() === mc.modelCabinCode.toUpperCase())?.code
          return {
            id: mc.modelCabinCode,
            name: mc.name || mc.modelCabinCode,
            code: mc.modelCabinCode,
            meta: formatDeckCodeOrFallback(mc.deckCode),
            badgeLabel: isBound ? `Đã gắn phòng ${boundCode ?? ''}`.trim() : 'Chưa liên kết',
            badgeTone: isBound ? 'warning' : 'success',
            disabled: isBound,
            disabledReason: isBound ? `Mã mô hình này đã liên kết với phòng ${boundCode ?? 'khác'}.` : undefined,
          }
        })
        const activeCabinTypes = cabinTypes.filter(ct => ct.status === 'ACTIVE')
        const chosenType = activeCabinTypes.find(ct => ct.id === cabinTypeId)
        return (
        <Modal
          title="Khai báo phòng mới trên tàu"
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-create-cabin-form" tone="primary" autoWidth busy={mutating}>Lưu phòng</Button>
            </div>
          }
        >
          <form id="cc-create-cabin-form" className={`${styles.formStack} ${styles.modalFormScrollPadding}`.trim()} onSubmit={handleCreateCabin} noValidate>
            {modalError && <Notice tone="error" title="Không thể thêm phòng">{modalError}</Notice>}
            {candidatesStatus === 'error' && (
              <Notice tone="warning" title="Chưa tải được danh sách phòng trên mô hình">
                {candidatesError} Bạn vẫn có thể khai báo phòng chưa liên kết hoặc nhập mã phòng thiết kế nếu biết.
              </Notice>
            )}
            <Field
              htmlFor="cabin-deck"
              label="Boong tàu *"
              hint={
                cabinModelCode
                  ? 'Đổi boong sẽ xóa liên kết phòng thiết kế không thuộc boong mới.'
                  : undefined
              }
            >
              <select
                id="cabin-deck"
                value={cabinDeckCode}
                onChange={e => {
                  const nextDeck = e.target.value
                  setCabinDeckCode(nextDeck)
                  const matched = modelCabinCandidates.find(m => m.modelCabinCode === cabinModelCode)
                  if (matched && matched.deckCode !== nextDeck) {
                    setCabinModelCode('')
                  }
                }}
                disabled={mutating}
              >
                <option value="">Chọn boong</option>
                {decks.map(d => <option key={d.code} value={d.code}>{formatDeckCodeOrFallback(d.code, d.name)}</option>)}
              </select>
            </Field>
            {modelCabinOptions.length > 0 && (
              <div className={styles.stack} style={{ gap: '6px' }}>
                <ReferencePicker
                  label="Liên kết phòng trên mô hình thiết kế (tùy chọn)"
                  searchPlaceholder="Tìm theo mã phòng thiết kế hoặc boong…"
                  options={modelCabinOptions}
                  value={cabinModelCode}
                  disabled={mutating}
                  onChange={nextCode => {
                    setCabinModelCode(nextCode)
                    const matched = modelCabinCandidates.find(m => m.modelCabinCode === nextCode)
                    if (matched && matched.deckCode) {
                      setCabinDeckCode(matched.deckCode)
                    }
                  }}
                />
                {cabinModelCode && (
                  <Button type="button" tone="text" size="compact" autoWidth onClick={() => setCabinModelCode('')}>
                    Tạo phòng chưa liên kết mô hình
                  </Button>
                )}
              </div>
            )}
            <Field
              htmlFor="cabin-type"
              label="Hạng phòng *"
              hint={chosenType ? `Sức chứa quy định: ${chosenType.minOccupancy}–${chosenType.maxOccupancy} khách / phòng.` : undefined}
            >
              <select id="cabin-type" value={cabinTypeId} onChange={e => setCabinTypeId(e.target.value)} disabled={mutating}>
                <option value="">Chọn hạng phòng đang áp dụng</option>
                {activeCabinTypes.map(ct => <option key={ct.id} value={ct.id}>{ct.name} ({ct.code} · {ct.minOccupancy}–{ct.maxOccupancy} khách)</option>)}
              </select>
            </Field>
            <Field htmlFor="cabin-code" label="Mã phòng vật lý *" hint="Mã kinh doanh riêng trên tàu (khác với mã thiết kế trên mô hình, VD: P-D3-01).">
              <input id="cabin-code" type="text" value={cabinCode} onChange={e => setCabinCode(e.target.value)} disabled={mutating} />
            </Field>
            {modelCabinOptions.length === 0 && (
              <Field htmlFor="cabin-model-code" label="Mã phòng trong mô hình thiết kế (tùy chọn)" hint="Để trống nếu tạo phòng chưa liên kết mô hình.">
                <input id="cabin-model-code" type="text" value={cabinModelCode} onChange={e => setCabinModelCode(e.target.value)} disabled={mutating} />
              </Field>
            )}
          </form>
        </Modal>
        )
      })()}

      {/* Edit Cabin Modal (U03-04: model-cabin-candidates + 3-way unlink PATCH) */}
      {modal === 'edit-cabin' && editCabinTarget && (() => {
        const deckCandidates = modelCabinCandidates.filter(
          mc => !editCabinTarget.deckCode || mc.deckCode === editCabinTarget.deckCode,
        )
        const modelCabinOptions: ReferencePickerOption[] = deckCandidates.map(mc => {
          const isCurrent = Boolean(
            editCabinTarget.modelCabinCode
              && mc.modelCabinCode.toUpperCase() === editCabinTarget.modelCabinCode.toUpperCase(),
          )
          const boundToOther = !isCurrent && (
            (mc.bound && mc.boundShipCabinId !== editCabinTarget.id)
            || cabins.some(c => c.id !== editCabinTarget.id && c.modelCabinCode && c.modelCabinCode.toUpperCase() === mc.modelCabinCode.toUpperCase())
          )
          const otherCode = mc.boundPhysicalCode
            ?? cabins.find(c => c.id !== editCabinTarget.id && c.modelCabinCode && c.modelCabinCode.toUpperCase() === mc.modelCabinCode.toUpperCase())?.code
          return {
            id: mc.modelCabinCode,
            name: mc.name || mc.modelCabinCode,
            code: mc.modelCabinCode,
            meta: formatDeckCodeOrFallback(mc.deckCode),
            badgeLabel: boundToOther ? `Đã gắn phòng ${otherCode ?? 'khác'}` : isCurrent ? 'Đang gắn phòng này' : 'Chưa liên kết',
            badgeTone: boundToOther ? 'warning' : 'success',
            disabled: boundToOther,
            disabledReason: boundToOther ? `Đang liên kết với phòng ${otherCode ?? 'khác'}.` : undefined,
          }
        })
        // Allow active cabin types + keep historical current cabinTypeId if inactive
        const editableTypes = cabinTypes.filter(ct => ct.status === 'ACTIVE' || ct.id === editCabinTarget.cabinTypeId)
        const editCabinDirty =
          cabinTypeId !== editCabinTarget.cabinTypeId
          || editCabinStatus !== editCabinTarget.status
          || cabinModelCode.trim() !== (editCabinTarget.modelCabinCode ?? '').trim()
        return (
        <Modal
          title={`Cập nhật phòng: ${editCabinTarget.code} (${formatDeckCodeOrFallback(editCabinTarget.deckCode)})`}
          onClose={closeModal}
          busy={mutating}
          dirty={editCabinDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-edit-cabin-form" tone="primary" autoWidth busy={mutating} disabled={mutating || !editCabinDirty}>Lưu thay đổi</Button>
            </div>
          }
        >
          <form id="cc-edit-cabin-form" className={`${styles.formStack} ${styles.modalFormScrollPadding}`.trim()} onSubmit={handleEditCabin} noValidate>
            {modalError && <Notice tone="error" title="Không thể cập nhật phòng">{modalError}</Notice>}
            <Field htmlFor="edit-cabin-type" label="Hạng phòng *">
              <select id="edit-cabin-type" value={cabinTypeId} onChange={e => setCabinTypeId(e.target.value)} disabled={mutating}>
                {editableTypes.map(ct => (
                  <option key={ct.id} value={ct.id}>
                    {ct.name} ({ct.code} · {ct.minOccupancy}–{ct.maxOccupancy} khách){ct.status !== 'ACTIVE' ? ' — Ngừng áp dụng (giữ lịch sử)' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Field htmlFor="edit-cabin-status" label="Trạng thái">
              <select id="edit-cabin-status" value={editCabinStatus} onChange={e => setEditCabinStatus(e.target.value)} disabled={mutating}>
                <option value="ACTIVE">Đang sử dụng</option>
                <option value="INACTIVE">Tạm ngưng</option>
                <option value="MAINTENANCE">Đang bảo trì</option>
              </select>
            </Field>
            {modelCabinOptions.length > 0 ? (
              <div className={styles.stack} style={{ gap: '6px' }}>
                <ReferencePicker
                  label="Liên kết phòng trên mô hình thiết kế"
                  searchPlaceholder="Tìm mã phòng thiết kế…"
                  options={modelCabinOptions}
                  value={cabinModelCode}
                  disabled={mutating}
                  onChange={setCabinModelCode}
                />
                {cabinModelCode ? (
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={mutating}
                    onClick={() => setCabinModelCode('')}
                  >
                    Gỡ liên kết phòng mô hình
                  </Button>
                ) : (
                  <p className={styles.listHintNote}>
                    {editCabinTarget.modelCabinCode
                      ? `Đã đánh dấu gỡ liên kết khỏi mã thiết kế ${editCabinTarget.modelCabinCode}. Bấm Lưu thay đổi để xác nhận.`
                      : 'Phòng hiện chưa liên kết với mã phòng thiết kế nào.'}
                  </p>
                )}
              </div>
            ) : (
              <Field htmlFor="edit-cabin-model-code" label="Mã phòng trong mô hình thiết kế" hint="Để trống để gỡ liên kết phòng mô hình.">
                <input id="edit-cabin-model-code" type="text" value={cabinModelCode} onChange={e => setCabinModelCode(e.target.value)} disabled={mutating} />
              </Field>
            )}
          </form>
        </Modal>
        )
      })()}

      {/* Create Maintenance Block Modal (U03-07: clear unrelated target on scope switch + searchable 51+ areas) */}
      {modal === 'create-maintenance' && (() => {
        const maintAreaOptions: ReferencePickerOption[] = allUnfilteredAreas.map(a => ({
          id: a.id,
          name: a.name,
          code: a.code,
          meta: `${formatDeckCodeOrFallback(a.deckCode)} · ${FLEET_AREA_TYPE_LABELS[a.areaType] ?? 'Khu vực khác'}`,
        }))
        return (
        <Modal
          title="Tạo lịch bảo trì"
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-create-maint-form" tone="primary" autoWidth busy={mutating}>Lưu lịch bảo trì</Button>
            </div>
          }
        >
          <form id="cc-create-maint-form" className={`${styles.formStack} ${styles.modalFormScrollPadding}`.trim()} onSubmit={handleCreateMaintenance} noValidate>
            {modalError && (
              <Notice tone="error" title="Không thể tạo lịch bảo trì">
                <p style={{ margin: 0 }}>{modalError}</p>
                {maintBlockers.length > 0 && (
                  <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
                    {maintBlockers.map((bl, idx) => (
                      <li key={`${bl.entityId}-${idx}`}>
                        Chuyến <strong>{bl.entityCode}</strong> ({formatMaintenanceBlockerStatusVi(bl.entityStatus)})
                      </li>
                    ))}
                  </ul>
                )}
              </Notice>
            )}
            <Field htmlFor="maint-scope" label="Phạm vi bảo trì *">
              <select
                id="maint-scope"
                value={maintScope}
                onChange={e => {
                  const next = e.target.value as FleetMaintenanceScope
                  setMaintScope(next)
                  setMaintCabinId('')
                  setMaintAreaId('')
                  setModalError(null)
                  setMaintBlockers([])
                }}
                disabled={mutating}
              >
                <option value="SHIP">Toàn bộ tàu</option>
                <option value="CABIN">Phòng cụ thể</option>
                <option value="AREA">Khu vực trên tàu</option>
              </select>
            </Field>
            {maintScope === 'CABIN' && (
              <Field htmlFor="maint-cabin" label="Chọn phòng *">
                <select id="maint-cabin" value={maintCabinId} onChange={e => setMaintCabinId(e.target.value)} disabled={mutating}>
                  <option value="">Chọn phòng cần bảo trì</option>
                  {cabins.map(c => <option key={c.id} value={c.id}>{c.code} — {formatDeckCodeOrFallback(c.deckCode)} ({cabinTypeById.get(c.cabinTypeId)?.name ?? "Chưa có tên hạng phòng"})</option>)}
                </select>
              </Field>
            )}
            {maintScope === 'AREA' && (
              <ReferencePicker
                label="Chọn khu vực cần bảo trì *"
                searchPlaceholder="Tìm theo tên hoặc mã khu vực…"
                options={maintAreaOptions}
                value={maintAreaId}
                disabled={mutating}
                onChange={setMaintAreaId}
              />
            )}
            <DateTime24Field
              id="maint-start"
              label="Bắt đầu (Giờ Việt Nam UTC+7) *"
              value={maintStartsAt}
              onChange={setMaintStartsAt}
              disabled={mutating}
              required
            />
            <DateTime24Field
              id="maint-end"
              label="Kết thúc (Giờ Việt Nam UTC+7) *"
              hint="Định dạng dd/MM/yyyy và giờ 24h (HH:mm), sau thời điểm bắt đầu."
              value={maintEndsAt}
              onChange={setMaintEndsAt}
              disabled={mutating}
              required
            />
            <Field htmlFor="maint-reason" label="Lý do bảo trì *" hint="Bắt buộc, tối đa 1.000 ký tự.">
              <input id="maint-reason" type="text" maxLength={1000} value={maintReason} onChange={e => setMaintReason(e.target.value)} disabled={mutating} />
            </Field>
          </form>
        </Modal>
        )
      })()}

      {/* Edit Area Modal (U03-05 / A4: unit-neutral operatingCapacity label) */}
      {modal === 'edit-area' && editAreaTarget && (
        <Modal
          title={`Cập nhật khu vực: ${editAreaTarget.name}`}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-edit-area-form" tone="primary" autoWidth busy={mutating} disabled={areaDetailLoading || areaDetailLoadFailed}>Lưu</Button>
            </div>
          }
        >
          <form id="cc-edit-area-form" className={`${styles.formStack} ${styles.modalFormScrollPadding}`.trim()} onSubmit={handleEditArea} noValidate>
            {modalError && <Notice tone="error" title="Không thể cập nhật khu vực">{modalError}</Notice>}
            {areaDetailLoading ? (
              <Loading label="Đang tải cấu hình khu vực hiện tại…" />
            ) : (
              <>
                {editAreaDetail && (
                  <Notice
                    tone={areaStatus === 'INACTIVE' && (editAreaDetail.activeOfferingPlacementCount > 0 || editAreaDetail.activePosCount > 0) ? 'warning' : 'info'}
                    title="Thông số thiết kế & mức sử dụng hiện tại"
                  >
                    Sức chứa thiết kế gốc:{' '}
                    <strong>
                      {editAreaDetail.modelCapacity !== null
                        ? `${editAreaDetail.modelCapacity.toLocaleString('vi-VN')} người`
                        : 'Không giới hạn riêng'}
                    </strong>
                    {' · '}
                    Dịch vụ đang bố trí: <strong>{editAreaDetail.activeOfferingPlacementCount}</strong>
                    {' · '}
                    Thiết bị POS đang đặt: <strong>{editAreaDetail.activePosCount}</strong>.
                    {areaStatus === 'INACTIVE' && (editAreaDetail.activeOfferingPlacementCount > 0 || editAreaDetail.activePosCount > 0)
                      ? ' Lưu ý: Tạm ngưng khu vực sẽ ảnh hưởng tới các dịch vụ và thiết bị POS đang gắn tại đây.'
                      : ''}
                  </Notice>
                )}
                <Field
                  htmlFor="area-cap"
                  label="Sức chứa khu vực (người)"
                  hint={
                    editAreaDetail?.modelCapacity != null
                      ? `Số nguyên dương (tối đa theo thiết kế: ${editAreaDetail.modelCapacity.toLocaleString('vi-VN')} người). Để trống nếu chưa thiết lập riêng.`
                      : 'Số nguyên dương (người). Để trống nếu chưa thiết lập riêng (không nhập 0).'
                  }
                >
                  <input
                    id="area-cap"
                    type="number"
                    min={1}
                    step={1}
                    max={editAreaDetail?.modelCapacity ?? undefined}
                    value={areaCap}
                    onChange={e => setAreaCap(e.target.value)}
                    disabled={mutating || areaDetailLoadFailed}
                  />
                </Field>
                <Field htmlFor="area-status" label="Trạng thái">
                  <select id="area-status" value={areaStatus} onChange={e => setAreaStatus(e.target.value as FleetAreaStatus)} disabled={mutating || areaDetailLoadFailed}>
                    <option value="ACTIVE">Đang hoạt động</option>
                    <option value="INACTIVE">Tạm ngưng</option>
                  </select>
                </Field>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem' }}>
                  <input type="checkbox" checked={areaExclusive} onChange={e => setAreaExclusive(e.target.checked)} disabled={mutating || areaDetailLoadFailed} />
                  Khu vực dùng riêng (chỉ tổ chức 1 hoạt động tại một thời điểm)
                </label>
              </>
            )}
          </form>
        </Modal>
      )}

      {/* Register Device Modal (U03-06 / A6: uses GET /pos-device-types) */}
      {modal === 'register-device' && (
        <Modal
          title="Đăng ký thiết bị trên tàu"
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-register-device-form" disabled={!posTypeByCode.has(devType)} tone="primary" autoWidth busy={mutating}>Đăng ký</Button>
            </div>
          }
        >
          <form id="cc-register-device-form" className={styles.formStack} onSubmit={handleRegisterDevice} noValidate>
            {modalError && <Notice tone="error" title="Không thể đăng ký thiết bị">{modalError}</Notice>}
            <Field htmlFor="dev-code" label="Mã thiết bị *">
              <input id="dev-code" type="text" value={devCode} onChange={e => setDevCode(e.target.value)} disabled={mutating} />
            </Field>
            <Field htmlFor="dev-serial" label="Số sê-ri *">
              <input id="dev-serial" type="text" value={devSerial} onChange={e => setDevSerial(e.target.value)} disabled={mutating} />
            </Field>
            <Field htmlFor="dev-type" label="Loại thiết bị *">
              {posDeviceTypes.length > 0 ? (
                <select id="dev-type" value={devType} onChange={e => setDevType(e.target.value)} disabled={mutating}>
                  <option value="">Chọn loại thiết bị</option>
                  {posDeviceTypes.map(pt => (
                    <option key={pt.code} value={pt.code}>{resolveDeviceTypeLabel(pt.code)}</option>
                  ))}
                </select>
              ) : (
                <div className={styles.stack} style={{ gap: '6px' }}>
                  <select id="dev-type" disabled><option>Chưa có danh mục thiết bị</option></select>
                  <p className={styles.listHintNote}>
                    Chưa tải được danh mục loại thiết bị hoặc danh mục đang trống. Vui lòng thử tải lại danh mục (giữ nguyên thông tin đã nhập) hoặc liên hệ Quản trị hệ thống.
                  </p>
                  <Button type="button" tone="text" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                    Tải lại danh mục
                  </Button>
                </div>
              )}
            </Field>
            <Field htmlFor="dev-model" label="Dòng thiết bị">
              <input id="dev-model" type="text" value={devModel} onChange={e => setDevModel(e.target.value)} disabled={mutating} />
            </Field>
          </form>
        </Modal>
      )}

      {/* Move Device Modal (U03-06: excludes current area + searchable across all 51+ active areas) */}
      {modal === 'move-device' && deviceTarget && (() => {
        const currentAreaId = deviceAreaById[deviceTarget.id] ?? ''
        const moveAreaOptions: ReferencePickerOption[] = allUnfilteredAreas
          .filter(a => a.status === 'ACTIVE' && a.id !== currentAreaId)
          .map(a => ({
            id: a.id,
            name: a.name,
            code: a.code,
            meta: `${formatDeckCodeOrFallback(a.deckCode)} · ${FLEET_AREA_TYPE_LABELS[a.areaType] ?? 'Khu vực khác'}`,
          }))
        return (
        <Modal
          title={`${deviceTarget.currentPlacementId ? 'Chuyển vị trí' : 'Bố trí vị trí'}: ${deviceTarget.code}`}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-move-device-form" tone="primary" autoWidth busy={mutating} disabled={!moveAreaId}>Xác nhận bố trí</Button>
            </div>
          }
        >
          <form id="cc-move-device-form" className={`${styles.formStack} ${styles.modalFormScrollPadding}`.trim()} onSubmit={handleMoveDevice} noValidate>
            {modalError && <Notice tone="error" title="Không thể chuyển vị trí">{modalError}</Notice>}
            {currentAreaId && areaById.get(currentAreaId) && (
              <Notice tone="info" title="Vị trí hiện tại">
                Đang đặt tại <strong>{areaById.get(currentAreaId)!.name}</strong> ({formatDeckCodeOrFallback(areaById.get(currentAreaId)!.deckCode)}). Vị trí hiện tại được loại khỏi danh sách đích.
              </Notice>
            )}
            {deviceTarget.currentPlacementId && (
              <Notice tone="warning" title="Tác động lên phạm vi dịch vụ POS">
                Khi chuyển thiết bị POS sang khu vực khác, hệ thống sẽ tự động gỡ các phạm vi dịch vụ không nằm tại khu vực mới. Sau khi chuyển xong, hãy mở <strong>Phạm vi dịch vụ POS</strong> để chọn lại dịch vụ cho khu vực đích.
              </Notice>
            )}
            <ReferencePicker
              label="Chọn khu vực đích đang hoạt động *"
              searchPlaceholder="Tìm theo tên, mã khu vực hoặc boong…"
              options={moveAreaOptions}
              value={moveAreaId}
              disabled={mutating}
              onChange={setMoveAreaId}
            />
          </form>
        </Modal>
        )
      })()}

      {/* Device Status Modal (U03-06: impact warning on credentials/offline sessions/service scope + block RETIRED restore) */}
      {modal === 'device-status' && deviceTarget && (
        <Modal
          title={`Cập nhật trạng thái thiết bị: ${deviceTarget.code}`}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button
                type="submit"
                form="cc-dev-status-form"
                tone={nextDevStatus === 'RETIRED' ? 'danger' : 'primary'}
                autoWidth
                busy={mutating}
                disabled={nextDevStatus === deviceTarget.status || deviceTarget.status === 'RETIRED'}
              >
                Lưu trạng thái
              </Button>
            </div>
          }
        >
          <form id="cc-dev-status-form" className={styles.formStack} onSubmit={handleDeviceStatus} noValidate>
            {modalError && <Notice tone="error" title="Không thể cập nhật trạng thái">{modalError}</Notice>}
            {nextDevStatus !== 'ACTIVE' && (
              <Notice tone="warning" title="Tác động khi ngừng hoạt động hoặc thu hồi thiết bị">
                {nextDevStatus === 'RETIRED'
                  ? 'Ngừng sử dụng vĩnh viễn (Đã thu hồi) sẽ đóng vị trí hiện tại, thu hồi quyền truy cập thiết bị, đóng phiên ngoại tuyến, xóa phạm vi dịch vụ và KHÔNG thể khôi phục lại.'
                  : 'Tạm ngưng thiết bị sẽ tự động đóng vị trí bố trí hiện tại, thu hồi quyền truy cập thiết bị và đóng các phiên ngoại tuyến đang mở.'}
              </Notice>
            )}
            {nextDevStatus === 'ACTIVE' && (
              <Notice tone="info" title="Kích hoạt lại thiết bị">
                Thiết bị sẽ trở lại trạng thái Đang hoạt động. Sau khi kích hoạt, bạn có thể bố trí vị trí trên tàu nếu cần.
              </Notice>
            )}
            <Field htmlFor="dev-status-select" label="Trạng thái mới *">
              <select id="dev-status-select" value={nextDevStatus} onChange={e => setNextDevStatus(e.target.value as FleetDeviceStatus)} disabled={mutating}>
                <option value="ACTIVE" disabled={deviceTarget.status === 'ACTIVE'}>Đang hoạt động</option>
                <option value="INACTIVE" disabled={deviceTarget.status === 'INACTIVE'}>Tạm ngưng</option>
                <option value="RETIRED">Đã thu hồi (ngừng vĩnh viễn)</option>
              </select>
            </Field>
          </form>
        </Modal>
      )}

      {/* OPS Handoff Modal */}
      {modal === 'handoff' && selectedShip && (() => {
        const activeManager = managerHistory.find(h => h.assignmentStatus === 'ACTIVE') ?? null
        const isSameManagerSelected = Boolean(
          handoffCandidate && activeManager && handoffCandidate.id === activeManager.managerUserId,
        )
        return (
        <Modal
          title={`Bàn giao quản lý tàu: ${selectedShip.name}`}
          wide
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button
                type="submit"
                form="cc-handoff-form"
                tone="primary"
                autoWidth
                busy={mutating}
                disabled={!handoffCandidate || isSameManagerSelected}
              >
                Xác nhận bàn giao
              </Button>
            </div>
          }
        >
          <form id="cc-handoff-form" className={styles.formStack} onSubmit={handleHandoff} noValidate>
            {modalError && <Notice tone="error" title="Không thể bàn giao">{modalError}</Notice>}
            {activeManager && (
              <Notice tone="info" title="Quản lý tàu đang phụ trách hiện tại">
                <strong>{activeManager.managerUsername ?? 'Đang phụ trách'}</strong> (từ {formatInstantVietnam(activeManager.effectiveFrom)}). Hãy chọn một Quản lý tàu khác để bàn giao.
              </Notice>
            )}
            {isSameManagerSelected && (
              <Notice tone="warning" title="Trùng Quản lý tàu hiện tại">
                Tài khoản <strong>{handoffCandidate?.username}</strong> hiện đã là người phụ trách tàu này. Vui lòng chọn Quản lý tàu khác.
              </Notice>
            )}
            {handoffCandidate && !isSameManagerSelected && (
              <Notice tone="info" title="Quản lý tàu tiếp nhận">
                Đã chọn: <strong>{handoffCandidate.username}</strong>
              </Notice>
            )}
            {renderShipManagerPicker?.({
              selectedId: handoffCandidate?.id ?? null,
              onSelect: c => {
                setHandoffCandidate(c)
                if (modalError) setModalError(null)
              },
            })}
            <Field htmlFor="handoff-reason" label="Lý do bàn giao *" hint="Bắt buộc, tối đa 1.000 ký tự.">
              <input id="handoff-reason" type="text" maxLength={1000} value={opsReason} onChange={e => setOpsReason(e.target.value)} disabled={mutating} />
            </Field>
          </form>
        </Modal>
        )
      })()}

      {/* Cancel Maintenance Confirmation Modal (FE-OPS-05) */}
      {modal === 'cancel-maintenance' && cancelMaintTarget && (
        <Modal
          title="Xác nhận hủy lịch bảo trì"
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Giữ lại lịch</Button>
              <Button type="button" tone="danger" autoWidth busy={mutating} onClick={() => void handleCancelMaintenance(cancelMaintTarget)}>
                Xác nhận hủy lịch
              </Button>
            </div>
          }
        >
          <div className={styles.stack}>
            <p style={{ margin: 0 }}>
              Bạn có chắc chắn muốn hủy khung bảo trì từ <strong>{formatInstantVietnam(cancelMaintTarget.startsAt)}</strong> đến{' '}
              <strong>{formatInstantVietnam(cancelMaintTarget.endsAt)}</strong>?
            </p>
            {cancelMaintTarget.reason && (
              <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--muted, #506777)' }}>
                Lý do ban đầu: {cancelMaintTarget.reason}
              </p>
            )}
          </div>
        </Modal>
      )}

      {/* Provision POS Device Credential Modal (D3) */}
      {modal === 'pos-credential' && deviceTarget && (
        <Modal
          title={`Cấp khóa thiết bị POS: ${deviceTarget.code}`}
          description="Cấp khóa xác thực thiết bị POS để quét dịch vụ trên tàu (chỉ hiển thị một lần sau khi tạo)."
          onClose={closeModal}
          busy={mutating}
          protectChanges={!issuedPosCred}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>
                {issuedPosCred ? 'Đóng' : 'Hủy'}
              </Button>
              {!issuedPosCred && (
                <Button type="submit" form="cc-pos-cred-form" tone="primary" autoWidth busy={mutating}>
                  Cấp khóa mới
                </Button>
              )}
            </div>
          }
        >
          {issuedPosCred ? (
            <div className={styles.stack}>
              <Notice tone="warning" title="Lưu khóa ngay — chỉ hiển thị một lần">
                Khóa thiết bị không thể xem lại sau khi đóng hộp thoại. Vui lòng nạp trực tiếp vào thiết bị POS và không chia sẻ qua kênh không an toàn.
              </Notice>
              <Field htmlFor="pos-issued-token" label="Khóa thiết bị POS">
                <input id="pos-issued-token" type="text" readOnly value={issuedPosCred.deviceToken} />
              </Field>
              <div className={styles.actionRow}>
                <Button
                  type="button"
                  tone="primary"
                  size="compact"
                  autoWidth
                  onClick={async () => {
                    setModalError(null)
                    const ok = await copyTextToClipboard(issuedPosCred.deviceToken)
                    if (ok) {
                      setPosTokenCopied(true)
                    } else {
                      setPosTokenCopied(false)
                      setModalError('Trình duyệt chặn sao chép tự động — vui lòng bôi đen khóa trong ô trên để sao chép thủ công (Ctrl+C).')
                    }
                  }}
                >
                  {posTokenCopied ? 'Đã sao chép khóa' : 'Sao chép khóa POS'}
                </Button>
                <span style={{ fontSize: '0.875rem', color: 'var(--muted, #506777)' }}>
                  Hiệu lực đến: <strong>{formatInstantVietnam(issuedPosCred.expiresAt)}</strong>
                </span>
              </div>
              {modalError && <Notice tone="warning" title="Lưu ý sao chép">{modalError}</Notice>}
            </div>
          ) : (
            <form id="cc-pos-cred-form" className={styles.formStack} onSubmit={handleProvisionPosCredential} noValidate>
              {modalError && <Notice tone="error" title="Không thể cấp khóa thiết bị">{modalError}</Notice>}
              <Field htmlFor="pos-ttl-hours" label="Thời hạn hiệu lực (giờ, từ 1 đến 720) *" hint="Mặc định 24 giờ cho một ca hoặc hành trình ngắn.">
                <input
                  id="pos-ttl-hours"
                  type="number"
                  min={1}
                  max={720}
                  step={1}
                  value={posCredTtlHours}
                  onChange={e => setPosCredTtlHours(e.target.value)}
                  disabled={mutating}
                />
              </Field>
            </form>
          )}
        </Modal>
      )}

      {/* Revoke POS Device Credential Modal (D3) */}
      {modal === 'revoke-pos-credential' && deviceTarget && (
        <Modal
          title={`Thu hồi khóa POS: ${deviceTarget.code}`}
          onClose={closeModal}
          busy={mutating}
          protectChanges={false}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="button" tone="danger" autoWidth busy={mutating} onClick={() => void handleRevokePosCredential()}>
                Xác nhận thu hồi khóa
              </Button>
            </div>
          }
        >
          <div className={styles.stack}>
            {modalError && <Notice tone="error" title="Không thể thu hồi khóa">{modalError}</Notice>}
            <Notice tone="warning" title="Thiết bị sẽ bị ngắt quyền quét ngay lập tức">
              Toàn bộ khóa truy cập đang hoạt động của thiết bị <strong>{deviceTarget.code}</strong> sẽ bị thu hồi. Nếu cần dùng lại, bạn phải cấp khóa mới.
            </Notice>
          </div>
        </Modal>
      )}

      {/* POS Device Offering Scope Modal (D3) */}
      {modal === 'pos-scope' && deviceTarget && (
        <Modal
          title={`Phạm vi dịch vụ POS: ${deviceTarget.code}`}
          description="Chọn các dịch vụ trên tàu mà thiết bị POS này được phép quét ghi nhận sử dụng."
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-pos-scope-form" tone="primary" autoWidth busy={mutating} disabled={posScopeLoading}>
                Lưu phạm vi dịch vụ ({posScopeSelectedIds.length})
              </Button>
            </div>
          }
        >
          <form id="cc-pos-scope-form" className={styles.formStack} onSubmit={handleSavePosScope} noValidate>
            {modalError && <Notice tone="error" title="Không thể lưu phạm vi dịch vụ">{modalError}</Notice>}
            {posScopeError && <Notice tone="error" title="Không thể tải dịch vụ trên tàu">{posScopeError}</Notice>}
            {!posScopeLoading && !posScopeError && posScopeRemovedStaleCount > 0 && (
              <Notice tone="warning" title="Đã tự động loại dịch vụ từ khu vực cũ">
                Phát hiện <strong>{posScopeRemovedStaleCount}</strong> dịch vụ trước đây không còn nằm tại khu vực đặt hiện tại của thiết bị POS. Các mục này đã được tự động gỡ khỏi danh sách chọn để tránh lỗi khi lưu; hãy bấm <strong>Lưu phạm vi dịch vụ</strong> để cập nhật.
              </Notice>
            )}
            {!posScopeLoading && !posScopeError && (
              posScopeHydrated ? (
                <Notice tone="info" title="Phạm vi dịch vụ đang áp dụng">
                  Đã tải danh sách hiện tại ({posScopeSelectedIds.length} dịch vụ được phép quét). Khi lưu, thiết bị sẽ áp dụng đúng các mục bạn tích chọn bên dưới.
                </Notice>
              ) : (
                <Notice tone="warning" title="Lưu ý ghi đè toàn bộ phạm vi dịch vụ">
                  Máy chủ hiện chưa trả danh sách dịch vụ đang gán sẵn trên thiết bị POS. Khi lưu, toàn bộ phạm vi dịch vụ của thiết bị sẽ được thay thế bằng đúng các mục bạn tích chọn bên dưới (bỏ chọn tất cả sẽ xóa trắng phạm vi).
                </Notice>
              )
            )}
            {posScopeLoading ? (
              <Loading label="Đang tải danh sách dịch vụ đã bố trí trên tàu…" />
            ) : posScopePlacements.length === 0 ? (
              <Empty title="Chưa có dịch vụ đang hoạt động phù hợp với khu vực đặt máy POS">
                Kiểm tra lại bố trí dịch vụ trên tàu hoặc vị trí đặt thiết bị POS này.
              </Empty>
            ) : (
              <div className={styles.stack} style={{ gap: 8 }}>
                <div className={styles.actionRow}>
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={mutating || posScopeSelectedIds.length === new Set(posScopePlacements.map(p => p.offeringId)).size}
                    onClick={() => setPosScopeSelectedIds([...new Set(posScopePlacements.map(p => p.offeringId))])}
                  >
                    Chọn tất cả
                  </Button>
                  <Button
                    type="button"
                    tone="text"
                    size="compact"
                    autoWidth
                    disabled={mutating || posScopeSelectedIds.length === 0}
                    onClick={() => setPosScopeSelectedIds([])}
                  >
                    Bỏ chọn tất cả
                  </Button>
                </div>
                {posScopePlacements.map(p => {
                  const checked = posScopeSelectedIds.includes(p.offeringId)
                  const areaName = p.shipAreaId ? areaById.get(p.shipAreaId)?.name : null
                  return (
                    <label key={p.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={mutating}
                        onChange={e => {
                          const next = e.target.checked
                          setPosScopeSelectedIds(prev =>
                            next
                              ? (prev.includes(p.offeringId) ? prev : [...prev, p.offeringId])
                              : prev.filter(id => id !== p.offeringId),
                          )
                        }}
                      />
                      <span>
                        <strong>{p.offeringName ?? p.offeringCode ?? 'Dịch vụ trên tàu'}</strong>
                        {areaName ? ` · ${areaName}` : ''}
                      </span>
                    </label>
                  )
                })}
              </div>
            )}
          </form>
        </Modal>
      )}

      {/* Unsaved T-3 inspection drafts guard when switching cruise or tab (R4-P0-05) */}
      {pendingInspDiscard && (
        <Modal
          title="Bỏ thay đổi chưa lưu ở phiếu kiểm tra T-3?"
          onClose={() => setPendingInspDiscard(null)}
          protectChanges={false}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth onClick={() => setPendingInspDiscard(null)}>
                Ở lại tiếp tục chỉnh sửa
              </Button>
              <Button
                type="button"
                tone="danger"
                autoWidth
                onClick={() => {
                  const next = pendingInspDiscard
                  setPendingInspDiscard(null)
                  setInspDrafts({})
                  setInspFeedback(null)
                  setInspError(null)
                  if (next.kind === 'cruise') {
                    setInspSelectedCruiseId(next.cruiseId)
                  } else {
                    setActiveTab(next.tab)
                  }
                }}
              >
                Bỏ thay đổi chưa lưu
              </Button>
            </div>
          }
        >
          <p style={{ margin: 0 }}>
            Bạn đang có <strong>{dirtyInspItems.length} hạng mục kiểm tra T-3</strong> đã chỉnh sửa nhưng chưa bấm lưu. Nếu chuyển ngay lúc này, các thay đổi đó sẽ không được ghi nhận.
          </p>
        </Modal>
      )}

      {/* OPS Model Cutover & Binding History Modal (S2-01) */}
      {modal === 'model-cutover' && selectedShip && isOps && (
        <Modal
          title={`Chuyển đổi phiên bản mô hình: ${selectedShip.name}`}
          description="Kiểm tra lịch sử gắn phiên bản mô hình, chạy thử tính tương thích và áp dụng chuyển đổi phiên bản thiết kế cho tàu."
          wide
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Đóng</Button>
              <Button
                type="button"
                tone="secondary"
                autoWidth
                disabled={mutating || cutoverLoading || !cutoverTargetVersionId}
                onClick={() => void handleDryRunCutover()}
              >
                Chạy thử kiểm tra
              </Button>
              <Button
                type="submit"
                form="cc-model-cutover-form"
                tone="primary"
                autoWidth
                busy={mutating}
                disabled={mutating || !cutoverDryRun?.eligible}
              >
                Áp dụng chuyển đổi
              </Button>
            </div>
          }
        >
          {cutoverLoading ? (
            <Loading label="Đang tải lịch sử gắn mô hình và danh sách mô hình…" />
          ) : (
            <form id="cc-model-cutover-form" className={styles.formStack} onSubmit={handleApplyCutover} noValidate>
              {modalError && <Notice tone="error" title="Không thể thực hiện chuyển đổi">{modalError}</Notice>}

              <div className={styles.stack} style={{ gap: 8 }}>
                <strong>Lịch sử gắn phiên bản mô hình ({cutoverBindings.length})</strong>
                {cutoverBindings.length === 0 ? (
                  <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--muted, #506777)' }}>Chưa có lịch sử chuyển đổi phiên bản.</p>
                ) : (
                  <DataTable label="Lịch sử gắn phiên bản mô hình" headers={['Mô hình', 'Phiên bản', 'Trạng thái', 'Hiệu lực', 'Lý do']} compact>
                    {cutoverBindings.map(b => (
                      <tr key={b.id}>
                        <td className={styles.nowrap}><strong>{formatShipModelCodeVi(b.modelCode)}</strong></td>
                        <td className={styles.nowrap}>v{b.modelVersion}</td>
                        <td className={styles.nowrap}>
                          <Badge
                            label={b.bindingState === 'ACTIVE' ? 'Đang áp dụng' : 'Đã thay thế'}
                            tone={b.bindingState === 'ACTIVE' ? 'success' : 'neutral'}
                          />
                        </td>
                        <td className={styles.nowrap}>
                          {formatInstantVietnam(b.effectiveFrom)} → {b.effectiveTo ? formatInstantVietnam(b.effectiveTo) : 'Hiện tại'}
                        </td>
                        <td>{b.cutoverReason ?? '—'}</td>
                      </tr>
                    ))}
                  </DataTable>
                )}
              </div>

              <div className={styles.formGrid}>
                <Field htmlFor="cutover-model" label="Mô hình đích *">
                  <select
                    id="cutover-model"
                    value={cutoverSelectedModelId}
                    onChange={e => void handleSelectCutoverModel(e.target.value)}
                    disabled={mutating}
                  >
                    <option value="">Chọn mô hình tàu đang hoạt động</option>
                    {cutoverModels.map(m => (
                      <option key={m.id} value={m.id}>{m.name} ({m.code})</option>
                    ))}
                  </select>
                </Field>
                <Field htmlFor="cutover-version" label="Phiên bản đích *">
                  <select
                    id="cutover-version"
                    value={cutoverTargetVersionId}
                    onChange={e => {
                      setCutoverTargetVersionId(e.target.value)
                      setCutoverDryRun(null)
                    }}
                    disabled={mutating || cutoverVersionsLoading || cutoverVersions.length === 0}
                  >
                    <option value="">{cutoverVersionsLoading ? 'Đang tải phiên bản…' : 'Chọn phiên bản'}</option>
                    {cutoverVersions.map(v => (
                      <option key={v.id} value={v.id}>
                        Phiên bản {v.version}
                        {v.manifest.capacity != null ? ` (${v.manifest.capacity} khách)` : ''}
                        {v.standardEligibility ? ` · ${FLEET_STANDARD_ELIGIBILITY_LABELS[v.standardEligibility] ?? 'Đã phân loại'}` : ''}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>

              <div className={styles.formGrid}>
                <Field htmlFor="cutover-cap" label="Sức chứa khai thác sau chuyển đổi (khách)">
                  <input
                    id="cutover-cap"
                    type="number"
                    min={1}
                    step={1}
                    value={cutoverTargetCap}
                    onChange={e => {
                      setCutoverTargetCap(e.target.value)
                      setCutoverDryRun(null)
                    }}
                    disabled={mutating}
                  />
                </Field>
                <Field htmlFor="cutover-reason" label="Lý do chuyển đổi *">
                  <input
                    id="cutover-reason"
                    type="text"
                    maxLength={500}
                    placeholder="VD: Chuẩn hóa sơ đồ phòng sau cải tạo"
                    value={cutoverReason}
                    onChange={e => setCutoverReason(e.target.value)}
                    disabled={mutating}
                  />
                </Field>
              </div>

              {cutoverDryRun && (
                <Notice
                  tone={cutoverDryRun.eligible ? 'success' : 'warning'}
                  title={cutoverDryRun.eligible ? 'Đủ điều kiện chuyển đổi phiên bản mô hình' : `Phát hiện ${cutoverDryRun.blockers.length} điểm chặn trước khi chuyển đổi`}
                >
                  <p style={{ margin: '0 0 6px' }}>
                    Mô hình đích có <strong>{cutoverDryRun.targetModelCabins}</strong> phòng thiết kế và <strong>{cutoverDryRun.targetModelAreas}</strong> khu vực.
                    Sức chứa khai thác: {cutoverDryRun.currentOperatingCapacity} → <strong>{cutoverDryRun.targetOperatingCapacity} khách</strong>.
                  </p>
                  {cutoverDryRun.blockers.length > 0 && (
                    <ul style={{ margin: 0, paddingLeft: 18 }}>
                      {cutoverDryRun.blockers.map((bl, idx) => (
                        <li key={`${bl.code}-${idx}`}>
                          {bl.entityCode ? <strong>{bl.entityCode}: </strong> : null}
                          {sanitizeCutoverBlockerDetail(bl.detail)}
                        </li>
                      ))}
                    </ul>
                  )}
                </Notice>
              )}
            </form>
          )}
        </Modal>
      )}

      {/* OPS Decommission Modal */}
      {modal === 'decommission' && selectedShip && (
        <Modal
          title={`Ngừng khai thác vĩnh viễn: ${selectedShip.name}`}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-decommission-form" tone="danger" autoWidth busy={mutating}>
                Xác nhận ngừng khai thác
              </Button>
            </div>
          }
        >
          <form id="cc-decommission-form" className={styles.formStack} onSubmit={handleDecommission} noValidate>
            {modalError && <Notice tone="error" title="Không thể ngừng khai thác">{modalError}</Notice>}
            <Notice tone="warning" title="Thao tác không thể hoàn tác">
              Tàu sẽ chuyển sang trạng thái ngừng khai thác vĩnh viễn và vẫn lưu giữ toàn bộ lịch sử vận hành.
            </Notice>
            <Field htmlFor="decom-reason" label="Lý do ngừng khai thác *" hint="Bắt buộc, tối đa 1.000 ký tự.">
              <input id="decom-reason" type="text" maxLength={1000} value={opsReason} onChange={e => setOpsReason(e.target.value)} disabled={mutating} />
            </Field>
          </form>
        </Modal>
      )}
    </div>
  )
}
