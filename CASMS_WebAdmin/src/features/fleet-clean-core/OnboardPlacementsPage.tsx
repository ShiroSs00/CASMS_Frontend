import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  Badge,
  Button,
  DataTable,
  Empty,
  EntityIdentity,
  Field,
  HrPagination,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { formatDeckCodeOrFallback } from '@/shared/lib/clean-core-labels'
import {
  FLEET_AREA_TYPE_LABELS,
  FLEET_DEVICE_STATUS_LABELS,
  FLEET_OFFERING_SOURCE_LABELS,
  FLEET_PLACEMENT_STATUS_LABELS,
  formatPosDeviceTypeVi,
  deleteShipOfferingPlacement,
  getDevicePlacement,
  getPosDeviceOfferingScope,
  getShipOfferingPlacementDetail,
  listAllAuthorizedShips,
  listAllFleetPages,
  listAllShipAreas,
  listPosDeviceTypes,
  listShipDevices,
  listShipOfferingPlacementCandidates,
  listShipOfferingPlacements,
  patchShipOfferingPlacement,
  placeOfferingOnboard,
  retireShipOfferingPlacement,
  setPosDeviceOfferingScope,
  type FleetArea,
  type FleetAvailabilityMode,
  type FleetDailyAvailabilityWindow,
  type FleetDevice,
  type FleetDeviceTypeReference,
  type FleetOfferingLocation,
  type FleetOfferingPlacementCandidate,
  type FleetOfferingPlacementDetail,
  type FleetPage,
  type FleetPlacementStatusFilter,
  type FleetShip,
} from './fleet-api'
import {
  formatPlacementAvailabilitySummaryVi,
  reconcilePosScopeSelection,
  validatePlacementAvailabilityWindows,
} from './fleet-stage2-helpers'
import styles from './FleetWorkspace.module.css'

type DraftWindowRow = {
  key: string
  startTime: string
  endTime: string
}

let placementWindowSeq = 0
function nextWindowKey(): string {
  placementWindowSeq += 1
  return `pw-${placementWindowSeq}`
}

function toDraftWindowRows(windows?: readonly FleetDailyAvailabilityWindow[] | null): DraftWindowRow[] {
  if (windows && windows.length > 0) {
    return windows.map(w => ({ key: nextWindowKey(), startTime: w.startTime, endTime: w.endTime }))
  }
  return [{ key: nextWindowKey(), startTime: '08:00', endTime: '21:00' }]
}

function sameWindowList(
  drafts: readonly DraftWindowRow[],
  saved?: readonly FleetDailyAvailabilityWindow[] | null,
): boolean {
  const baseline = saved ?? []
  if (drafts.length !== baseline.length) return false
  return drafts.every(
    (d, idx) => d.startTime.trim() === baseline[idx].startTime && d.endTime.trim() === baseline[idx].endTime,
  )
}

const PLACEMENTS_PAGE_SIZE = 20
const CANDIDATES_PAGE_SIZE = 20

export type PlaceableOfferingOption = {
  id: string
  code: string
  name: string
  kind: 'SERVICE' | 'ACTIVITY'
  locationType: 'ONBOARD' | 'ONSHORE'
  status: string
}

export type OnboardOfferingsLoadResult = {
  items: readonly PlaceableOfferingOption[]
  partialFailures: number
}

function isOfferingsLoadResult(
  value: OnboardOfferingsLoadResult | readonly PlaceableOfferingOption[],
): value is OnboardOfferingsLoadResult {
  return !Array.isArray(value) && typeof value === 'object' && value !== null && 'items' in value
}

export function OnboardPlacementsPage({
  canPlace = false,
  loadOnboardOfferings,
}: {
  canPlace?: boolean
  loadOnboardOfferings?: (signal: AbortSignal) => Promise<OnboardOfferingsLoadResult | readonly PlaceableOfferingOption[]>
}) {
  const [shipsTick, setShipsTick] = useState(0)
  const [shipsState, setShipsState] = useState<{ tick: number; items: readonly FleetShip[]; error: string | null }>({
    tick: -1,
    items: [],
    error: null,
  })
  const ships = shipsState.items
  const shipsLoading = shipsState.tick !== shipsTick
  const shipsError = shipsState.tick === shipsTick ? shipsState.error : null

  const [selectedShipId, setSelectedShipId] = useState('')
  const [statusFilter, setStatusFilter] = useState<FleetPlacementStatusFilter>('ACTIVE')
  const [placementsPageIdx, setPlacementsPageIdx] = useState(0)
  const [reloadTick, setReloadTick] = useState(0)

  const shipDataReqKey = selectedShipId
    ? `${selectedShipId}|${statusFilter}|${placementsPageIdx}|${reloadTick}`
    : ''
  const [shipDataState, setShipDataState] = useState<{
    key: string
    shipId: string
    areas: readonly FleetArea[]
    placementsPage: FleetPage<FleetOfferingLocation> | null
    error: string | null
  }>({
    key: '',
    shipId: '',
    areas: [],
    placementsPage: null,
    error: null,
  })
  const placementsLoading = Boolean(shipDataReqKey && shipDataState.key !== shipDataReqKey)
  const areas = shipDataState.key === shipDataReqKey ? shipDataState.areas : []
  const placementsPage = shipDataState.key === shipDataReqKey ? shipDataState.placementsPage : null
  const loadedShipId = shipDataState.key === shipDataReqKey && !shipDataState.error ? shipDataState.shipId : null
  const placementsError = shipDataState.key === shipDataReqKey ? shipDataState.error : null

  const [offeringsTick, setOfferingsTick] = useState(0)
  const [offeringsState, setOfferingsState] = useState<{
    tick: number
    items: readonly PlaceableOfferingOption[]
    partialFailures: number
    error: string | null
  }>({
    tick: -1,
    items: [],
    partialFailures: 0,
    error: null,
  })
  const offerings = offeringsState.items
  const offeringsPartialFailures = offeringsState.tick === offeringsTick ? offeringsState.partialFailures : 0
  const offeringsError = offeringsState.tick === offeringsTick ? offeringsState.error : null

  const [feedback, setFeedback] = useState<string | null>(null)
  const [detailFetchError, setDetailFetchError] = useState<string | null>(null)

  const [openModal, setOpenModal] = useState(false)
  const [selectedAreaId, setSelectedAreaId] = useState('')
  const [selectedOfferingId, setSelectedOfferingId] = useState('')
  const [offeringSearch, setOfferingSearch] = useState('')
  const [appliedCandQ, setAppliedCandQ] = useState('')
  const [candPageIdx, setCandPageIdx] = useState(0)
  const [candTick, setCandTick] = useState(0)
  const [candState, setCandState] = useState<{
    key: string
    page: FleetPage<FleetOfferingPlacementCandidate> | null
    error: string | null
  }>({
    key: '',
    page: null,
    error: null,
  })
  const [conditions, setConditions] = useState('')
  const [availMode, setAvailMode] = useState<FleetAvailabilityMode>('UNCONFIGURED')
  const [availWindows, setAvailWindows] = useState<DraftWindowRow[]>(() => toDraftWindowRows())
  const [availNotes, setAvailNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [formErrorCode, setFormErrorCode] = useState<string | null>(null)

  const [detailPlacement, setDetailPlacement] = useState<FleetOfferingPlacementDetail | null>(null)
  const [detailMode, setDetailMode] = useState<'view' | 'edit' | 'confirm-retire' | 'confirm-delete'>('view')
  const [editConditions, setEditConditions] = useState('')
  const [editAvailMode, setEditAvailMode] = useState<FleetAvailabilityMode>('UNCONFIGURED')
  const [editAvailWindows, setEditAvailWindows] = useState<DraftWindowRow[]>(() => toDraftWindowRows())
  const [editAvailNotes, setEditAvailNotes] = useState('')
  const [confirmDiscardEdit, setConfirmDiscardEdit] = useState(false)
  const [detailBusy, setDetailBusy] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

  // POS devices & offering scope state for ASM
  const [posDeviceTypes, setPosDeviceTypes] = useState<readonly FleetDeviceTypeReference[]>([])
  const [posDevicesState, setPosDevicesState] = useState<{
    key: string
    items: readonly FleetDevice[]
    areaByDeviceId: Readonly<Record<string, string>>
    error: string | null
  }>({ key: '', items: [], areaByDeviceId: {}, error: null })
  const [posScopeDevice, setPosScopeDevice] = useState<FleetDevice | null>(null)
  const [posScopeAreaId, setPosScopeAreaId] = useState<string | null>(null)
  const [posScopePlacements, setPosScopePlacements] = useState<readonly FleetOfferingLocation[]>([])
  const [posScopeSelectedIds, setPosScopeSelectedIds] = useState<readonly string[]>([])
  const [posScopeLoading, setPosScopeLoading] = useState(false)
  const [posScopeHydrated, setPosScopeHydrated] = useState(false)
  const [posScopeRemovedStaleCount, setPosScopeRemovedStaleCount] = useState(0)
  const [posScopeSaving, setPosScopeSaving] = useState(false)
  const [posScopeError, setPosScopeError] = useState<string | null>(null)
  const [posScopeReloadTick, setPosScopeReloadTick] = useState(0)

  const shipDataSeqRef = useRef(0)
  const detailReqSeqRef = useRef(0)
  const detailAbortRef = useRef<AbortController | null>(null)
  const posScopeSeqRef = useRef(0)
  const posScopeAbortRef = useRef<AbortController | null>(null)

  function closePosScopeModal() {
    if (posScopeSaving) return
    posScopeAbortRef.current?.abort()
    posScopeAbortRef.current = null
    posScopeSeqRef.current += 1
    setPosScopeLoading(false)
    setPosScopeRemovedStaleCount(0)
    setPosScopeDevice(null)
  }

  useEffect(() => {
    const seqRef = detailReqSeqRef
    const scopeSeqRef = posScopeSeqRef
    return () => {
      detailAbortRef.current?.abort()
      seqRef.current += 1
      posScopeAbortRef.current?.abort()
      scopeSeqRef.current += 1
    }
  }, [selectedShipId])

  // Load ALL authorized ships (so ship #63+ is always reachable — Task 03.2)
  useEffect(() => {
    const controller = new AbortController()
    listAllAuthorizedShips({ signal: controller.signal })
      .then(allShips => {
        if (controller.signal.aborted) return
        setShipsState({ tick: shipsTick, items: allShips, error: null })
        const firstActive = allShips.find(s => s.status === 'ACTIVE') ?? allShips[0]
        if (firstActive) setSelectedShipId(prev => prev || firstActive.id)
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setShipsState(prev => ({
          tick: shipsTick,
          items: prev.items,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách tàu.',
        }))
      })
    return () => controller.abort()
  }, [shipsTick])

  // Load placeable onboard offerings with partial-failure awareness (Task 05.3)
  useEffect(() => {
    if (!loadOnboardOfferings) return
    const controller = new AbortController()
    loadOnboardOfferings(controller.signal)
      .then(res => {
        if (controller.signal.aborted) return
        if (isOfferingsLoadResult(res)) {
          setOfferingsState({ tick: offeringsTick, items: res.items, partialFailures: res.partialFailures, error: null })
        } else {
          setOfferingsState({ tick: offeringsTick, items: res, partialFailures: 0, error: null })
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setOfferingsState({
          tick: offeringsTick,
          items: [],
          partialFailures: 0,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh mục dịch vụ để bố trí.',
        })
      })
    return () => controller.abort()
  }, [loadOnboardOfferings, offeringsTick])

  // Load areas & paginated placements for selected ship with strict race & stale protection (Task 06.3)
  useEffect(() => {
    if (!selectedShipId || !shipDataReqKey) {
      return
    }
    const controller = new AbortController()
    const seq = ++shipDataSeqRef.current
    const targetShipId = selectedShipId

    Promise.all([
      listAllShipAreas({ shipId: targetShipId, signal: controller.signal }),
      listShipOfferingPlacements({
        shipId: targetShipId,
        status: statusFilter,
        page: placementsPageIdx,
        size: PLACEMENTS_PAGE_SIZE,
        signal: controller.signal,
      }),
    ])
      .then(([allAreas, pRes]) => {
        if (controller.signal.aborted || seq !== shipDataSeqRef.current) return
        setShipDataState({
          key: shipDataReqKey,
          shipId: targetShipId,
          areas: allAreas,
          placementsPage: pRes,
          error: null,
        })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== shipDataSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setShipDataState({
          key: shipDataReqKey,
          shipId: '',
          areas: [],
          placementsPage: null,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải dữ liệu bố trí dịch vụ.',
        })
      })
    return () => controller.abort()
  }, [selectedShipId, statusFilter, placementsPageIdx, shipDataReqKey])

  async function openPlacementDetail(placementId: string) {
    if (!selectedShipId || loadedShipId !== selectedShipId || detailBusy) return
    detailAbortRef.current?.abort()
    const controller = new AbortController()
    detailAbortRef.current = controller
    const seq = ++detailReqSeqRef.current
    const targetShipId = selectedShipId
    setDetailBusy(true)
    setDetailError(null)
    setDetailFetchError(null)
    try {
      const detail = await getShipOfferingPlacementDetail({
        shipId: targetShipId,
        placementId,
        signal: controller.signal,
      })
      if (controller.signal.aborted || seq !== detailReqSeqRef.current) return
      setDetailPlacement(detail)
      setDetailMode('view')
      setEditConditions(detail.operatingConditions ?? '')
      setEditAvailMode(
        detail.availabilityMode === 'FULL_VOYAGE' || detail.availabilityMode === 'FIXED_DAILY_WINDOWS'
          ? detail.availabilityMode
          : 'UNCONFIGURED',
      )
      setEditAvailWindows(toDraftWindowRows(detail.availabilityWindows))
      setEditAvailNotes(detail.availabilityNotes ?? '')
      setConfirmDiscardEdit(false)
    } catch (err) {
      if (controller.signal.aborted || seq !== detailReqSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      setDetailFetchError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải chi tiết vị trí bố trí.')
    } finally {
      if (seq === detailReqSeqRef.current) setDetailBusy(false)
    }
  }

  async function handleUpdatePlacement(e: FormEvent) {
    e.preventDefault()
    if (!selectedShipId || loadedShipId !== selectedShipId || !detailPlacement || detailBusy) return
    const windowValidation = validatePlacementAvailabilityWindows(editAvailMode, editAvailWindows)
    if (!windowValidation.valid) {
      setDetailError(windowValidation.error)
      return
    }
    setDetailBusy(true)
    setDetailError(null)
    try {
      const updated = await patchShipOfferingPlacement({
        shipId: selectedShipId,
        placementId: detailPlacement.id,
        operatingConditions: editConditions,
        revision: detailPlacement.revision,
        availabilityMode: editAvailMode,
        availabilityTimezone: 'Asia/Ho_Chi_Minh',
        availabilityWindows: windowValidation.windows,
        availabilityNotes: editAvailNotes.trim() || null,
      })
      setDetailPlacement(updated)
      setEditConditions(updated.operatingConditions ?? '')
      setEditAvailMode(
        updated.availabilityMode === 'FULL_VOYAGE' || updated.availabilityMode === 'FIXED_DAILY_WINDOWS'
          ? updated.availabilityMode
          : 'UNCONFIGURED',
      )
      setEditAvailWindows(toDraftWindowRows(updated.availabilityWindows))
      setEditAvailNotes(updated.availabilityNotes ?? '')
      setConfirmDiscardEdit(false)
      setDetailMode('view')
      setFeedback('Đã cập nhật điều kiện cung ứng và lịch hoạt động của vị trí bố trí.')
      setReloadTick(t => t + 1)
    } catch (err) {
      setDetailError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật điều kiện cung ứng.')
    } finally {
      setDetailBusy(false)
    }
  }

  async function handleRetirePlacement() {
    if (!selectedShipId || loadedShipId !== selectedShipId || !detailPlacement || detailBusy) return
    setDetailBusy(true)
    setDetailError(null)
    try {
      const retired = await retireShipOfferingPlacement({
        shipId: selectedShipId,
        placementId: detailPlacement.id,
        revision: detailPlacement.revision,
      })
      setDetailPlacement(retired)
      setDetailMode('view')
      setFeedback('Đã ngừng bố trí vị trí dịch vụ (lịch sử cung ứng vẫn được bảo toàn).')
      setReloadTick(t => t + 1)
    } catch (err) {
      setDetailError(err instanceof CleanCoreApiError ? err.message : 'Không thể ngừng sử dụng vị trí bố trí.')
    } finally {
      setDetailBusy(false)
    }
  }

  async function handleDeletePlacement() {
    if (!selectedShipId || loadedShipId !== selectedShipId || !detailPlacement || detailBusy) return
    setDetailBusy(true)
    setDetailError(null)
    try {
      await deleteShipOfferingPlacement({ shipId: selectedShipId, placementId: detailPlacement.id })
      setDetailPlacement(null)
      setFeedback('Đã xóa vĩnh viễn vị trí bố trí chưa phát sinh ràng buộc.')
      setReloadTick(t => t + 1)
    } catch (err) {
      setDetailError(err instanceof CleanCoreApiError ? err.message : 'Không thể xóa vị trí bố trí (đang có chuyến hoặc POS tham chiếu).')
    } finally {
      setDetailBusy(false)
    }
  }

  const selectedShip = ships.find(s => s.id === selectedShipId) ?? null
  const shipDataReady = Boolean(!shipsLoading && selectedShip && loadedShipId === selectedShip.id && !placementsLoading && !placementsError)
  const placements = shipDataReady && placementsPage ? placementsPage.items : []
  const areaById = new Map(areas.map(a => [a.id, a]))

  const posReqKey = canPlace && selectedShipId ? `${selectedShipId}|${reloadTick}|${posScopeReloadTick}` : ''
  const posDevicesLoading = Boolean(posReqKey && posDevicesState.key !== posReqKey)
  const posDevices = posReqKey && posDevicesState.key === posReqKey ? posDevicesState.items : []
  const posDeviceAreaById = posReqKey && posDevicesState.key === posReqKey ? posDevicesState.areaByDeviceId : {}
  const posDevicesError = posReqKey && posDevicesState.key === posReqKey ? posDevicesState.error : null
  const posTypeByCode = new Map(posDeviceTypes.map(pt => [pt.code, pt.displayName]))

  useEffect(() => {
    if (!canPlace) return
    const controller = new AbortController()
    listPosDeviceTypes({ signal: controller.signal })
      .then(list => {
        if (!controller.signal.aborted) setPosDeviceTypes(list)
      })
      .catch(() => {
        // Non-blocking reference lookup
      })
    return () => controller.abort()
  }, [canPlace])

  useEffect(() => {
    if (!posReqKey || !selectedShipId) return
    const controller = new AbortController()
    const targetShipId = selectedShipId
    listAllFleetPages(
      (page, size, signal) => listShipDevices({ shipId: targetShipId, page, size, signal }),
      { pageSize: 50, maxPages: 20, signal: controller.signal, codePrefix: 'ASM_POS_DEVICES', entityLabel: 'thiết bị POS' },
    )
      .then(async allDevices => {
        if (controller.signal.aborted) return
        const areaMap: Record<string, string> = {}
        const placed = allDevices.filter(d => Boolean(d.currentPlacementId))
        await Promise.all(
          placed.map(async d => {
            try {
              const p = await getDevicePlacement({
                shipId: targetShipId,
                placementId: d.currentPlacementId!,
                signal: controller.signal,
              })
              areaMap[d.id] = p.shipAreaId
            } catch {
              // Non-blocking lookup
            }
          }),
        )
        if (!controller.signal.aborted) {
          setPosDevicesState({ key: posReqKey, items: allDevices, areaByDeviceId: areaMap, error: null })
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setPosDevicesState({
          key: posReqKey,
          items: [],
          areaByDeviceId: {},
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách thiết bị POS trên tàu.',
        })
      })
    return () => controller.abort()
  }, [posReqKey, selectedShipId])

  async function openPosScopeModal(dev: FleetDevice) {
    if (!selectedShip) return
    posScopeAbortRef.current?.abort()
    const controller = new AbortController()
    posScopeAbortRef.current = controller
    const seq = ++posScopeSeqRef.current
    const shipId = selectedShip.id
    setPosScopeDevice(dev)
    setPosScopeAreaId(posDeviceAreaById[dev.id] ?? null)
    setPosScopePlacements([])
    setPosScopeSelectedIds([])
    setPosScopeHydrated(false)
    setPosScopeRemovedStaleCount(0)
    setPosScopeError(null)
    setPosScopeLoading(true)
    try {
      let placedAreaId: string | null = posDeviceAreaById[dev.id] ?? null
      if (!placedAreaId && dev.currentPlacementId) {
        const placement = await getDevicePlacement({
          shipId,
          placementId: dev.currentPlacementId,
          signal: controller.signal,
        })
        if (controller.signal.aborted || seq !== posScopeSeqRef.current) return
        placedAreaId = placement.shipAreaId
      }
      setPosScopeAreaId(placedAreaId)
      let scopeSupported = true
      const [scopeResult, collected] = await Promise.all([
        getPosDeviceOfferingScope({ shipId, deviceId: dev.id, signal: controller.signal }).catch(err => {
          if (err instanceof CleanCoreApiError && (err.status === 404 || err.status === 405)) {
            scopeSupported = false
            return { deviceId: dev.id, shipId, offeringIds: [] as readonly string[] }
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
      if (controller.signal.aborted || seq !== posScopeSeqRef.current) return
      const eligibleRaw = collected.filter(p =>
        p.status === 'ACTIVE' && (!placedAreaId || p.shipAreaId === placedAreaId),
      )
      const reconciled = reconcilePosScopeSelection(eligibleRaw, scopeResult.offeringIds)
      setPosScopePlacements(reconciled.uniquePlacements)
      setPosScopeSelectedIds(reconciled.validSelectedIds)
      setPosScopeRemovedStaleCount(reconciled.removedStaleCount)
      setPosScopeHydrated(scopeSupported)
    } catch (err) {
      if (controller.signal.aborted || seq !== posScopeSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      setPosScopeError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách dịch vụ bố trí cho thiết bị POS.')
    } finally {
      if (seq === posScopeSeqRef.current) setPosScopeLoading(false)
    }
  }

  async function handleSavePosScope(e: FormEvent) {
    e.preventDefault()
    if (posScopeSaving || !selectedShip || !posScopeDevice) return
    setPosScopeSaving(true)
    setPosScopeError(null)
    try {
      const saved = await setPosDeviceOfferingScope({
        shipId: selectedShip.id,
        deviceId: posScopeDevice.id,
        offeringIds: posScopeSelectedIds,
      })
      setFeedback(`Đã cập nhật phạm vi dịch vụ cho thiết bị POS ${posScopeDevice.code} (${saved.offeringIds.length} dịch vụ được phép quét).`)
      setPosScopeDevice(null)
    } catch (err) {
      setPosScopeError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu phạm vi dịch vụ cho thiết bị POS.')
    } finally {
      setPosScopeSaving(false)
    }
  }
  const legacyOfferingById = new Map<string, { name: string; code: string }>(
    offerings.map(o => [o.id, { name: o.name, code: o.code }] as const),
  )

  const chosenArea = areaById.get(selectedAreaId) ?? null
  const canQueryCandidates = Boolean(
    openModal
    && canPlace
    && selectedShip
    && selectedShip.status === 'ACTIVE'
    && shipDataReady
    && chosenArea
    && chosenArea.status === 'ACTIVE'
    && chosenArea.modelVersionId === selectedShip.modelVersionId,
  )
  const candReqKey = canQueryCandidates && selectedShip && chosenArea
    ? `ASM|${selectedShip.id}|${selectedShip.modelVersionId}|${chosenArea.id}|${appliedCandQ}|${candPageIdx}|${candTick}`
    : ''
  const candLoading = Boolean(candReqKey && candState.key !== candReqKey)
  const candPage = candReqKey && candState.key === candReqKey ? candState.page : null
  const candError = candReqKey && candState.key === candReqKey ? candState.error : null
  const candSeqRef = useRef(0)

  // Live debounced search for placement compatible offerings
  useEffect(() => {
    if (!selectedAreaId) return
    const trimmed = offeringSearch.trim()
    if (trimmed === appliedCandQ) return
    const timer = window.setTimeout(() => {
      setAppliedCandQ(trimmed)
      setCandPageIdx(0)
      setSelectedOfferingId('')
    }, 300)
    return () => window.clearTimeout(timer)
  }, [offeringSearch, appliedCandQ, selectedAreaId])

  // BE04: Load server-paginated placement candidates ONLY when modal is open with valid active ship + active area
  useEffect(() => {
    if (!candReqKey || !selectedShip || !chosenArea) return
    const controller = new AbortController()
    const seq = ++candSeqRef.current
    listShipOfferingPlacementCandidates({
      shipId: selectedShip.id,
      modelVersionId: selectedShip.modelVersionId,
      shipAreaId: chosenArea.id,
      q: appliedCandQ || undefined,
      page: candPageIdx,
      size: CANDIDATES_PAGE_SIZE,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted || seq !== candSeqRef.current) return
        setCandState({ key: candReqKey, page: res, error: null })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== candSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        let msg = 'Không thể tải danh mục dịch vụ tương thích cho khu vực này.'
        if (err instanceof CleanCoreApiError) {
          if (err.status === 403) msg = 'Bạn không có quyền truy cập danh mục dịch vụ bố trí.'
          else if (err.status === 422 || err.code === 'ACTIVITY_AREA_MODEL_MISMATCH') {
            // Clearing the area invalidates candReqKey. Keep the recovery action at form level.
            setFormErrorCode('ACTIVITY_AREA_MODEL_MISMATCH')
            setFormError('Khu vực hoặc phiên bản mô hình tàu không còn khớp. Vui lòng tải lại danh sách khu vực.')
            setSelectedAreaId('')
            setSelectedOfferingId('')
            setCandState({ key: '', page: null, error: null })
            return
          } else if (err.status === 404) {
            msg = 'Không tìm thấy tàu hoặc khu vực đã chọn.'
          } else {
            msg = err.message
          }
        }
        setCandState({ key: candReqKey, page: null, error: msg })
      })
    return () => controller.abort()
  }, [candReqKey, selectedShip, chosenArea, appliedCandQ, candPageIdx])

  const candidateItems = candPage?.items ?? []
  const selectedCandidateValid = Boolean(
    selectedOfferingId
    && candPage
    && !candLoading
    && !candError
    && candidateItems.some(c => c.id === selectedOfferingId),
  )

  async function handlePlace(e: FormEvent) {
    e.preventDefault()
    if (savingRef.current || !selectedShip || !shipDataReady || !selectedAreaId || !selectedCandidateValid) {
      if (!savingRef.current && formErrorCode !== 'ACTIVITY_AREA_MODEL_MISMATCH') {
        setFormError('Vui lòng chọn khu vực đang hoạt động và dịch vụ/hoạt động tương thích hợp lệ.')
      }
      return
    }
    const windowValidation = validatePlacementAvailabilityWindows(availMode, availWindows)
    if (!windowValidation.valid) {
      setFormError(windowValidation.error)
      return
    }
    savingRef.current = true
    setSaving(true)
    setFormError(null)
    setFormErrorCode(null)
    try {
      const created = await placeOfferingOnboard({
        shipId: selectedShip.id,
        offeringId: selectedOfferingId,
        modelVersionId: selectedShip.modelVersionId,
        shipAreaId: selectedAreaId,
        operatingConditions: conditions,
        availabilityMode: availMode,
        availabilityTimezone: 'Asia/Ho_Chi_Minh',
        availabilityWindows: availMode === 'FIXED_DAILY_WINDOWS' ? windowValidation.windows : undefined,
        availabilityNotes: availNotes.trim() || undefined,
      })
      if (!created.operationallyEligible) {
        setFeedback('Đã lưu bố trí. Dịch vụ chưa đủ điều kiện vận hành.')
      } else {
        setFeedback('Đã bố trí dịch vụ/hoạt động vào khu vực trên tàu thành công.')
      }
      setOpenModal(false)
      setReloadTick(t => t + 1)
    } catch (err) {
      if (err instanceof CleanCoreApiError) {
        setFormErrorCode(err.code ?? String(err.status))
        if (err.code === 'ACTIVITY_AREA_MODEL_MISMATCH' || (err.status === 422 && !err.code)) {
          setFormErrorCode('ACTIVITY_AREA_MODEL_MISMATCH')
          setSelectedAreaId('')
          setSelectedOfferingId('')
          setFormError('Khu vực hoặc phiên bản mô hình tàu đã thay đổi. Vui lòng tải lại danh sách khu vực trước khi chọn lại.')
        } else if (err.kind === 'malformed') {
          setFormError('Đã gửi yêu cầu bố trí nhưng chưa thể xác minh dữ liệu trả về. Vui lòng tải lại danh sách để kiểm tra trước khi thử lại.')
          setReloadTick(t => t + 1)
        } else if (err.code) {
          setFormError(err.message)
        } else if (err.status === 409) {
          setFormError('Không thể hoàn tất bố trí do xung đột trạng thái dữ liệu (dịch vụ đã ngừng hoạt động, tàu chưa sẵn sàng hoặc đã tồn tại bố trí). Vui lòng tải lại kiểm tra.')
        } else {
          setFormError(err.message)
        }
      } else {
        setFormError('Không thể bố trí dịch vụ lên tàu.')
      }
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return (
    <div className={styles.stack}>
      <PageHeader
        title="Bố trí dịch vụ lên tàu"
        description="Gắn dịch vụ và hoạt động trên tàu vào khu vực tương thích theo boong và sức chứa khai thác."
        actions={
          canPlace && selectedShip && selectedShip.status === 'ACTIVE' ? (
            <Button
              type="button"
              tone="primary"
              autoWidth
              disabled={!shipDataReady}
              onClick={() => {
                setSelectedAreaId(areas.find(a => a.status === 'ACTIVE' && a.areaType !== 'OTHER')?.id ?? '')
                setSelectedOfferingId('')
                setOfferingSearch('')
                setConditions('')
                setAvailMode('UNCONFIGURED')
                setAvailWindows(toDraftWindowRows())
                setAvailNotes('')
                setFormError(null)
                setFormErrorCode(null)
                setAppliedCandQ('')
                setCandPageIdx(0)
                setCandTick(t => t + 1)
                setOpenModal(true)
              }}
            >
              Bố trí dịch vụ
            </Button>
          ) : undefined
        }
      />

      {feedback && <Notice tone="success" title="Đã cập nhật">{feedback}</Notice>}
      {detailFetchError && <Notice tone="error" title="Không thể xem chi tiết">{detailFetchError}</Notice>}

      {shipsError && (
        <Notice tone="error" title="Không thể tải danh sách tàu">
          <div>{shipsError}</div>
          <div style={{ marginTop: 8 }}>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setShipsTick(t => t + 1)}>
              Thử lại
            </Button>
          </div>
        </Notice>
      )}

      {offeringsError ? (
        <Notice tone="error" title="Không thể tải danh mục dịch vụ để bố trí">
          <div>{offeringsError}</div>
          <div style={{ marginTop: 8 }}>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setOfferingsTick(t => t + 1)}>
              Tải lại
            </Button>
          </div>
        </Notice>
      ) : offeringsPartialFailures > 0 ? (
        <Notice tone="warning" title="Chưa tải được đầy đủ dịch vụ của một số đối tác.">
          <div>Một số nguồn dịch vụ đối tác phản hồi lỗi tạm thời. Bạn có thể tải lại để đảm bảo danh sách đầy đủ.</div>
          <div style={{ marginTop: 8 }}>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setOfferingsTick(t => t + 1)}>
              Tải lại
            </Button>
          </div>
        </Notice>
      ) : null}

      <Panel title={`Chọn tàu đang khai thác${ships.length > 0 ? ` (${ships.length} tàu)` : ''}`}>
        <div className={styles.formStack}>
          <div className={styles.formGrid}>
            <Field
              htmlFor="placement-ship-select"
              label="Tàu"
              hint={
                selectedShip
                  ? `Đang chọn: ${selectedShip.name} (${selectedShip.code}) — Sức chứa ${selectedShip.operatingCapacity} khách`
                  : 'Chọn tàu để xem và bố trí dịch vụ trên tàu.'
              }
            >
              <select
                id="placement-ship-select"
                value={selectedShipId}
                disabled={shipsLoading}
                onChange={e => {
                  const nextId = e.target.value
                  setOpenModal(false)
                  setPosScopeDevice(null)
                  setSelectedShipId(nextId)
                  setPlacementsPageIdx(0)
                  setDetailPlacement(null)
                }}
              >
                <option value="">Chọn tàu</option>
                {ships.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.code}) — Sức chứa {s.operatingCapacity} khách
                  </option>
                ))}
              </select>
            </Field>
            <Field htmlFor="placement-status-filter" label="Trạng thái bố trí">
              <select
                id="placement-status-filter"
                value={statusFilter}
                disabled={!selectedShipId}
                onChange={e => {
                  setStatusFilter(e.target.value as FleetPlacementStatusFilter)
                  setPlacementsPageIdx(0)
                }}
              >
                <option value="ACTIVE">Đang bố trí</option>
                <option value="RETIRED">Đã ngừng bố trí</option>
                <option value="ALL">Tất cả</option>
              </select>
            </Field>
          </div>

          {!selectedShipId ? (
            <Empty title="Chọn một tàu để xem danh sách bố trí dịch vụ trên tàu." />
          ) : placementsError ? (
            <Notice tone="error" title="Không thể tải dữ liệu bố trí dịch vụ">
              <div>{placementsError}</div>
              <div style={{ marginTop: 8 }}>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                  Thử lại
                </Button>
              </div>
            </Notice>
          ) : placementsLoading || !shipDataReady ? (
            <Loading label="Đang tải danh sách bố trí dịch vụ…" />
          ) : placements.length === 0 ? (
            <Empty title="Không có vị trí bố trí dịch vụ nào phù hợp bộ lọc." />
          ) : (
            <>
              <div className={styles.desktopTable}>
                <DataTable
                  label="Danh sách bố trí dịch vụ trên tàu"
                  headers={['Dịch vụ / Hoạt động', 'Khu vực trên tàu', 'Lịch giờ & điều kiện vận hành', 'Trạng thái & đủ điều kiện', '']}
                  compact
                  stickyLastColumn
                >
                  {placements.map(p => {
                    const area = p.shipAreaId ? areaById.get(p.shipAreaId) : null
                    const legacyOff = legacyOfferingById.get(p.offeringId)
                    const displayName = p.offeringName ?? legacyOff?.name ?? 'Dịch vụ trên tàu (chưa có tên)'
                    const displayCode = p.offeringCode ?? legacyOff?.code ?? null
                    const sourceLabel = p.offeringSourceType
                      ? (FLEET_OFFERING_SOURCE_LABELS[p.offeringSourceType] ?? 'Chưa xác định')
                      : 'Chưa xác định'
                    const metaLine = displayCode ? `${displayCode} · ${sourceLabel}` : sourceLabel
                    const placementStatusLabel = p.status
                      ? (FLEET_PLACEMENT_STATUS_LABELS[p.status] ?? 'Chưa rõ trạng thái')
                      : 'Chưa rõ trạng thái'
                    const placementStatusTone = p.status === 'ACTIVE' ? 'success' : 'neutral'
                    const availSummary = formatPlacementAvailabilitySummaryVi(p)
                    return (
                      <tr key={p.id}>
                        <td className={styles.wrapCodeCell}>
                          <EntityIdentity name={displayName} code={metaLine} />
                        </td>
                        <td className={styles.wrapCodeCell}>
                          {area ? (
                            <EntityIdentity name={area.name} code={`${formatDeckCodeOrFallback(area.deckCode)} · ${FLEET_AREA_TYPE_LABELS[area.areaType] ?? 'Khu vực khác'}`} />
                          ) : '—'}
                        </td>
                        <td style={{ maxWidth: 240 }}>
                          <div style={{ fontWeight: 500, color: availSummary.configured ? 'var(--fg, #0b2a4a)' : 'var(--muted, #506777)' }}>
                            {availSummary.label}
                          </div>
                          {p.operatingConditions && (
                            <div className={styles.listHintNote} style={{ marginTop: 2 }}>{p.operatingConditions}</div>
                          )}
                        </td>
                        <td className={styles.nowrap}>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                            <Badge label={placementStatusLabel} tone={placementStatusTone} />
                            <Badge
                              label={p.operationallyEligible ? 'Đủ điều kiện' : 'Chưa đủ điều kiện'}
                              tone={p.operationallyEligible ? 'success' : 'warning'}
                            />
                          </div>
                        </td>
                        <td className={styles.nowrap}>
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            disabled={detailBusy || !shipDataReady}
                            onClick={() => void openPlacementDetail(p.id)}
                          >
                            Chi tiết
                          </Button>
                        </td>
                      </tr>
                    )
                  })}
                </DataTable>
              </div>

              <div className={styles.mobileList} aria-label="Danh sách bố trí dịch vụ trên tàu">
                {placements.map(p => {
                  const area = p.shipAreaId ? areaById.get(p.shipAreaId) : null
                  const legacyOff = legacyOfferingById.get(p.offeringId)
                  const displayName = p.offeringName ?? legacyOff?.name ?? 'Dịch vụ trên tàu (chưa có tên)'
                  const displayCode = p.offeringCode ?? legacyOff?.code ?? undefined
                  const sourceLabel = p.offeringSourceType
                    ? (FLEET_OFFERING_SOURCE_LABELS[p.offeringSourceType] ?? 'Chưa xác định')
                    : 'Chưa xác định'
                  const placementStatusLabel = p.status
                    ? (FLEET_PLACEMENT_STATUS_LABELS[p.status] ?? 'Chưa rõ trạng thái')
                    : 'Chưa rõ trạng thái'
                  const placementStatusTone = p.status === 'ACTIVE' ? 'success' : 'neutral'
                  const availSummary = formatPlacementAvailabilitySummaryVi(p)
                  return (
                    <article key={p.id} className={styles.mobileCard}>
                      <div className={styles.mobileCardTop}>
                        <EntityIdentity name={displayName} code={displayCode} />
                        <Badge label={placementStatusLabel} tone={placementStatusTone} />
                      </div>
                      <div className={styles.mobileCardMeta}>
                        <span>{sourceLabel}</span>
                        <span>{area ? `${area.name} · ${formatDeckCodeOrFallback(area.deckCode)}` : '—'}</span>
                        <span>Giờ phục vụ: <strong>{availSummary.label}</strong></span>
                        <Badge
                          label={p.operationallyEligible ? 'Đủ điều kiện' : 'Chưa đủ điều kiện'}
                          tone={p.operationallyEligible ? 'success' : 'warning'}
                        />
                        {p.operatingConditions && <span>{p.operatingConditions}</span>}
                      </div>
                      <div className={styles.mobileCardActions}>
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          disabled={detailBusy || !shipDataReady}
                          onClick={() => void openPlacementDetail(p.id)}
                        >
                          Chi tiết
                        </Button>
                      </div>
                    </article>
                  )
                })}
              </div>
              {placementsPage && (
                <HrPagination
                  page={placementsPageIdx + 1}
                  pageSize={PLACEMENTS_PAGE_SIZE}
                  totalItems={placementsPage.total}
                  itemLabel="vị trí bố trí"
                  ariaLabel="Phân trang danh sách bố trí dịch vụ"
                  onPageChange={next1Based => setPlacementsPageIdx(Math.max(0, next1Based - 1))}
                />
              )}
            </>
          )}
        </div>
      </Panel>

      {canPlace && selectedShip && (
        <Panel
          title={`Phạm vi dịch vụ thiết bị POS trên tàu (${posDevices.length})`}
          subtitle="Cấu hình danh sách dịch vụ trên tàu mà từng thiết bị POS được phép quét ghi nhận tại khu vực hiện đặt máy."
        >
          {posDevicesError ? (
            <Notice tone="error" title="Không thể tải danh sách thiết bị POS">
              <div>{posDevicesError}</div>
              <div style={{ marginTop: 8 }}>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setPosScopeReloadTick(t => t + 1)}>
                  Thử lại
                </Button>
              </div>
            </Notice>
          ) : posDevicesLoading ? (
            <Loading label="Đang tải danh sách thiết bị POS trên tàu…" />
          ) : posDevices.length === 0 ? (
            <Empty title="Tàu chưa có thiết bị POS nào được đăng ký." />
          ) : (
            <>
              <div className={styles.desktopTable}>
                <DataTable
                  label="Danh sách thiết bị POS và cấu hình phạm vi dịch vụ"
                  headers={['Thiết bị POS', 'Loại thiết bị', 'Khu vực đặt máy', 'Trạng thái', '']}
                  compact
                  stickyLastColumn
                >
                  {posDevices.map(dev => {
                    const areaId = posDeviceAreaById[dev.id]
                    const area = areaId ? areaById.get(areaId) : null
                    const typeLabel = formatPosDeviceTypeVi(dev.deviceType, posTypeByCode.get(dev.deviceType))
                    return (
                      <tr key={dev.id}>
                        <td className={styles.wrapCodeCell}>
                          <EntityIdentity name={dev.code} code={dev.serialNumber} />
                        </td>
                        <td style={{ minWidth: 145 }}>{dev.deviceModel ? `${typeLabel} · ${dev.deviceModel}` : typeLabel}</td>
                        <td className={styles.wrapCodeCell}>
                          {area ? `${area.name} (${formatDeckCodeOrFallback(area.deckCode)})` : dev.currentPlacementId ? 'Đang gắn khu vực' : 'Chưa gắn khu vực'}
                        </td>
                        <td className={styles.nowrap}>
                          <Badge
                            label={FLEET_DEVICE_STATUS_LABELS[dev.status] ?? 'Đang cập nhật'}
                            tone={dev.status === 'ACTIVE' ? 'success' : dev.status === 'INACTIVE' ? 'warning' : 'neutral'}
                          />
                        </td>
                        <td className={styles.nowrap}>
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            disabled={selectedShip.status === 'DECOMMISSIONED' || dev.status !== 'ACTIVE'}
                            onClick={() => void openPosScopeModal(dev)}
                          >
                            Phạm vi dịch vụ
                          </Button>
                        </td>
                      </tr>
                    )
                  })}
                </DataTable>
              </div>
              <div className={styles.mobileList} aria-label="Danh sách thiết bị POS trên tàu">
                {posDevices.map(dev => {
                  const areaId = posDeviceAreaById[dev.id]
                  const area = areaId ? areaById.get(areaId) : null
                  const typeLabel = formatPosDeviceTypeVi(dev.deviceType, posTypeByCode.get(dev.deviceType))
                  return (
                    <article key={dev.id} className={styles.mobileCard}>
                      <div className={styles.mobileCardTop}>
                        <EntityIdentity name={dev.code} code={dev.serialNumber} />
                        <Badge
                          label={FLEET_DEVICE_STATUS_LABELS[dev.status] ?? 'Đang cập nhật'}
                          tone={dev.status === 'ACTIVE' ? 'success' : dev.status === 'INACTIVE' ? 'warning' : 'neutral'}
                        />
                      </div>
                      <div className={styles.mobileCardMeta}>
                        <span>{dev.deviceModel ? `${typeLabel} · ${dev.deviceModel}` : typeLabel}</span>
                        <span>{area ? `${area.name} (${formatDeckCodeOrFallback(area.deckCode)})` : dev.currentPlacementId ? 'Đang gắn khu vực' : 'Chưa gắn khu vực'}</span>
                      </div>
                      <div className={styles.mobileCardActions}>
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          disabled={selectedShip.status === 'DECOMMISSIONED' || dev.status !== 'ACTIVE'}
                          onClick={() => void openPosScopeModal(dev)}
                        >
                          Phạm vi dịch vụ
                        </Button>
                      </div>
                    </article>
                  )
                })}
              </div>
            </>
          )}
        </Panel>
      )}

      {posScopeDevice && selectedShip && (
        <Modal
          title={`Phạm vi dịch vụ POS: ${posScopeDevice.code}`}
          description={
            posScopeAreaId && areaById.get(posScopeAreaId)
              ? `Khu vực đặt máy: ${areaById.get(posScopeAreaId)!.name} (${formatDeckCodeOrFallback(areaById.get(posScopeAreaId)!.deckCode)}). Chỉ dịch vụ trên tàu đang bố trí tại khu vực này được phép gán.`
              : 'Thiết bị chưa gắn vào khu vực cố định — có thể chọn từ các dịch vụ trên tàu đang bố trí.'
          }
          onClose={closePosScopeModal}
          busy={posScopeSaving}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={posScopeSaving} onClick={closePosScopeModal}>
                Hủy
              </Button>
              <Button type="submit" form="cc-asm-pos-scope-form" tone="primary" autoWidth busy={posScopeSaving} disabled={posScopeLoading}>
                Lưu phạm vi ({posScopeSelectedIds.length})
              </Button>
            </div>
          }
        >
          <form id="cc-asm-pos-scope-form" className={styles.formStack} onSubmit={handleSavePosScope} noValidate>
            {posScopeError && <Notice tone="error" title="Không thể xử lý phạm vi dịch vụ">{posScopeError}</Notice>}
            {!posScopeLoading && !posScopeError && posScopeRemovedStaleCount > 0 && (
              <Notice tone="warning" title="Đã tự động loại dịch vụ từ khu vực cũ">
                Phát hiện <strong>{posScopeRemovedStaleCount}</strong> dịch vụ trước đây không còn thuộc khu vực đặt hiện tại của thiết bị POS. Các mục này đã được tự động gỡ để tránh lỗi khi lưu; hãy bấm <strong>Lưu phạm vi</strong> để cập nhật.
              </Notice>
            )}
            {!posScopeLoading && !posScopeError && (
              posScopeHydrated ? (
                <Notice tone="info" title="Phạm vi dịch vụ hiện tại">
                  Đang chọn <strong>{posScopeSelectedIds.length}</strong> dịch vụ cho thiết bị <strong>{posScopeDevice.code}</strong>. Tích chọn lại để cập nhật.
                </Notice>
              ) : (
                <Notice tone="warning" title="Lưu ý ghi đè toàn bộ phạm vi dịch vụ">
                  Máy chủ hiện chưa trả danh sách dịch vụ đang gán sẵn trên thiết bị POS. Khi lưu, phạm vi dịch vụ của thiết bị sẽ được thay thế bằng đúng các mục bạn tích chọn bên dưới.
                </Notice>
              )
            )}
            {posScopeLoading ? (
              <Loading label="Đang tải danh sách dịch vụ phù hợp với khu vực đặt thiết bị POS…" />
            ) : posScopePlacements.length === 0 ? (
              <Empty title="Chưa có dịch vụ đang hoạt động phù hợp với khu vực đặt thiết bị POS này.">
                Hãy bố trí dịch vụ vào đúng khu vực đặt máy POS trước khi gán phạm vi.
              </Empty>
            ) : (
              <div className={styles.stack} style={{ gap: 8 }}>
                <div className={styles.actionRow} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className={styles.listHintNote}>
                    Đã chọn {posScopeSelectedIds.length} / {posScopePlacements.length} dịch vụ khả dụng
                  </span>
                  <div className={styles.actionRow}>
                    <Button
                      type="button"
                      tone="text"
                      size="compact"
                      autoWidth
                      disabled={posScopeSaving}
                      onClick={() => setPosScopeSelectedIds(posScopePlacements.map(p => p.offeringId))}
                    >
                      Chọn tất cả
                    </Button>
                    <Button
                      type="button"
                      tone="text"
                      size="compact"
                      autoWidth
                      disabled={posScopeSaving || posScopeSelectedIds.length === 0}
                      onClick={() => setPosScopeSelectedIds([])}
                    >
                      Bỏ chọn tất cả
                    </Button>
                  </div>
                </div>
                {posScopePlacements.map(p => {
                  const checked = posScopeSelectedIds.includes(p.offeringId)
                  const area = p.shipAreaId ? areaById.get(p.shipAreaId) : null
                  return (
                    <label key={p.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={posScopeSaving}
                        onChange={e => {
                          const nextChecked = e.target.checked
                          setPosScopeSelectedIds(prev =>
                            nextChecked
                              ? [...new Set([...prev, p.offeringId])]
                              : prev.filter(id => id !== p.offeringId),
                          )
                        }}
                      />
                      <span>
                        <strong>{p.offeringName ?? p.offeringCode ?? 'Dịch vụ trên tàu'}</strong>
                        {p.offeringCode ? ` (${p.offeringCode})` : ''}
                        {area ? ` — ${area.name}` : ''}
                      </span>
                    </label>
                  )
                })}
              </div>
            )}
          </form>
        </Modal>
      )}

      {openModal && selectedShip && loadedShipId === selectedShip.id && (
        <Modal
          title={`Bố trí dịch vụ lên tàu ${selectedShip.name}`}
          onClose={() => { if (!saving) setOpenModal(false) }}
          busy={saving}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={saving} onClick={() => setOpenModal(false)}>Hủy</Button>
              <Button type="submit" form="cc-place-offering-form" tone="primary" autoWidth busy={saving} disabled={!selectedCandidateValid}>
                Xác nhận bố trí
              </Button>
            </div>
          }
        >
          <form id="cc-place-offering-form" className={styles.formStack} onSubmit={handlePlace} noValidate>
            {formError && (
              <Notice tone="error" title="Không thể bố trí">
                <div>{formError}</div>
                {formErrorCode === 'ACTIVITY_AREA_MODEL_MISMATCH' && (
                  <div className={styles.inlineActions}>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => {
                      setFormError(null)
                      setFormErrorCode(null)
                      setAppliedCandQ('')
                      setOfferingSearch('')
                      setCandPageIdx(0)
                      setCandTick(t => t + 1)
                      setShipsTick(t => t + 1)
                      setReloadTick(t => t + 1)
                    }}>
                      Tải lại danh sách khu vực
                    </Button>
                  </div>
                )}
              </Notice>
            )}
            <Field htmlFor="place-area" label="Khu vực trên tàu *">
              <select
                id="place-area"
                value={selectedAreaId}
                onChange={e => {
                  setFormError(null)
                  setFormErrorCode(null)
                  setCandTick(t => t + 1)
                  setSelectedAreaId(e.target.value)
                  setSelectedOfferingId('')
                  setOfferingSearch('')
                  setAppliedCandQ('')
                  setCandPageIdx(0)
                }}
                disabled={saving}
              >
                <option value="">Chọn khu vực đang hoạt động</option>
                {areas.filter(a => a.status === 'ACTIVE' && a.areaType !== 'OTHER').map(a => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.code}) — {formatDeckCodeOrFallback(a.deckCode)} · {FLEET_AREA_TYPE_LABELS[a.areaType] ?? 'Khu vực khác'}
                  </option>
                ))}
              </select>
            </Field>
            {selectedAreaId && (
              <>
                <div className={styles.actionRow} style={{ alignItems: 'flex-end' }}>
                  <div style={{ flex: 1 }}>
                    <Field htmlFor="place-offering-search" label="Tìm dịch vụ / hoạt động phù hợp">
                      <input
                        id="place-offering-search"
                        type="search"
                        maxLength={100}
                        placeholder="Nhập tên hoặc mã dịch vụ…"
                        value={offeringSearch}
                        onChange={e => setOfferingSearch(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            setAppliedCandQ(offeringSearch.trim())
                            setCandPageIdx(0)
                            setSelectedOfferingId('')
                          }
                        }}
                        disabled={saving}
                      />
                    </Field>
                  </div>
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={saving || candLoading}
                    onClick={() => {
                      setAppliedCandQ(offeringSearch.trim())
                      setCandPageIdx(0)
                      setSelectedOfferingId('')
                    }}
                  >
                    Tìm
                  </Button>
                  {(offeringSearch || appliedCandQ) && (
                    <Button
                      type="button"
                      tone="text"
                      size="compact"
                      autoWidth
                      disabled={saving || candLoading}
                      onClick={() => {
                        setOfferingSearch('')
                        setAppliedCandQ('')
                        setCandPageIdx(0)
                        setSelectedOfferingId('')
                      }}
                    >
                      Đặt lại
                    </Button>
                  )}
                </div>

                {candError ? (
                  <Notice tone="error" title="Không thể tải dịch vụ tương thích">
                    <div>{candError}</div>
                    <div className={styles.inlineActions}>
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setCandTick(t => t + 1)}>
                        Thử lại
                      </Button>
                    </div>
                  </Notice>
                ) : candLoading ? (
                  <Loading label="Đang tải dịch vụ tương thích cho khu vực đã chọn…" />
                ) : candidateItems.length === 0 ? (
                  <Empty title={appliedCandQ ? 'Không tìm thấy dịch vụ hoặc hoạt động phù hợp với từ khóa.' : 'Không có dịch vụ hoặc hoạt động tương thích với khu vực này.'} />
                ) : (
                  <>
                    <Field htmlFor="place-offering" label={`Dịch vụ / hoạt động tương thích * (${candPage?.total ?? candidateItems.length})`}>
                      <select id="place-offering" value={selectedOfferingId} onChange={e => setSelectedOfferingId(e.target.value)} disabled={saving}>
                        <option value="">Chọn dịch vụ hoặc hoạt động trên tàu</option>
                        {candidateItems.map(o => {
                          const src = o.sourceType === 'SHIP_INCLUDED' ? 'Nội bộ trên tàu' : (o.supplierName ?? 'Đối tác')
                          const cap = o.capacity !== null ? ` · Sức chứa ${o.capacity}` : ''
                          const draftTag = o.status === 'DRAFT' ? ' — Bản nháp · Chưa thể vận hành' : ''
                          return (
                            <option key={o.id} value={o.id}>
                              {o.name} ({o.code}) · {src}{cap}{draftTag}
                            </option>
                          )
                        })}
                      </select>
                    </Field>
                    {candPage && candPage.total > CANDIDATES_PAGE_SIZE && (
                      <HrPagination
                        page={candPageIdx + 1}
                        pageSize={CANDIDATES_PAGE_SIZE}
                        totalItems={candPage.total}
                        itemLabel="dịch vụ tương thích"
                        ariaLabel="Phân trang dịch vụ tương thích"
                        onPageChange={next1Based => {
                          setCandPageIdx(Math.max(0, next1Based - 1))
                          setSelectedOfferingId('')
                        }}
                      />
                    )}
                  </>
                )}
              </>
            )}
            <Field htmlFor="place-cond" label="Điều kiện vận hành (tùy chọn)">
              <input id="place-cond" type="text" maxLength={2000} value={conditions} onChange={e => setConditions(e.target.value)} disabled={saving} />
            </Field>
            <Field htmlFor="place-avail-mode" label="Chế độ giờ phục vụ (múi giờ Việt Nam)">
              <select id="place-avail-mode" value={availMode} onChange={e => setAvailMode(e.target.value as FleetAvailabilityMode)} disabled={saving}>
                <option value="UNCONFIGURED">Chưa cấu hình khung giờ</option>
                <option value="FULL_VOYAGE">Phục vụ xuyên suốt chuyến</option>
                <option value="FIXED_DAILY_WINDOWS">Khung giờ cố định hàng ngày</option>
              </select>
            </Field>
            {availMode === 'FIXED_DAILY_WINDOWS' && (
              <div className={styles.stack} style={{ gap: 8 }}>
                <div className={styles.actionRow} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className={styles.listHintNote}>
                    Khung giờ phục vụ hàng ngày theo định dạng 24h HH:mm (giờ Việt Nam), không chồng lấn.
                  </span>
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={saving}
                    onClick={() => setAvailWindows(prev => [...prev, { key: nextWindowKey(), startTime: '18:00', endTime: '22:00' }])}
                  >
                    + Thêm khung giờ
                  </Button>
                </div>
                {availWindows.map((win, idx) => (
                  <div key={win.key} className={styles.formGrid} style={{ alignItems: 'end' }}>
                    <Field htmlFor={`place-avail-start-${idx}`} label={`Khung #${idx + 1} · Giờ mở cửa (24h HH:mm)`}>
                      <input
                        id={`place-avail-start-${idx}`}
                        type="text"
                        inputMode="numeric"
                        maxLength={5}
                        placeholder="08:00"
                        value={win.startTime}
                        onChange={e => setAvailWindows(prev => prev.map(w => (w.key === win.key ? { ...w, startTime: e.target.value } : w)))}
                        disabled={saving}
                      />
                    </Field>
                    <Field htmlFor={`place-avail-end-${idx}`} label={`Khung #${idx + 1} · Giờ đóng cửa (24h HH:mm)`}>
                      <input
                        id={`place-avail-end-${idx}`}
                        type="text"
                        inputMode="numeric"
                        maxLength={5}
                        placeholder="21:00"
                        value={win.endTime}
                        onChange={e => setAvailWindows(prev => prev.map(w => (w.key === win.key ? { ...w, endTime: e.target.value } : w)))}
                        disabled={saving}
                      />
                    </Field>
                    {availWindows.length > 1 && (
                      <div className={styles.actionRow} style={{ justifyContent: 'flex-start' }}>
                        <Button
                          type="button"
                          tone="text"
                          size="compact"
                          autoWidth
                          disabled={saving}
                          onClick={() => setAvailWindows(prev => prev.filter(w => w.key !== win.key))}
                        >
                          Xóa khung
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            <Field htmlFor="place-avail-notes" label="Ghi chú lịch phục vụ (tùy chọn)">
              <input id="place-avail-notes" type="text" maxLength={500} value={availNotes} onChange={e => setAvailNotes(e.target.value)} disabled={saving} />
            </Field>
          </form>
        </Modal>
      )}

      {detailPlacement && detailPlacement.shipId === selectedShipId && (() => {
        const detailArea = detailPlacement.shipAreaId ? areaById.get(detailPlacement.shipAreaId) : null
        const legacyOff = legacyOfferingById.get(detailPlacement.offeringId)
        const detailName = detailPlacement.offeringName ?? legacyOff?.name ?? 'Dịch vụ trên tàu (chưa có tên)'
        const detailCode = detailPlacement.offeringCode ?? legacyOff?.code ?? null
        const detailSourceLabel = detailPlacement.offeringSourceType
          ? (FLEET_OFFERING_SOURCE_LABELS[detailPlacement.offeringSourceType] ?? 'Chưa xác định')
          : 'Chưa xác định'
        const hasRefs = detailPlacement.affectedCruiseIds.length > 0 || detailPlacement.affectedPosCount > 0
        const canModify = canPlace && detailPlacement.status === 'ACTIVE' && Number.isSafeInteger(detailPlacement.revision)
        const savedAvailMode: FleetAvailabilityMode =
          detailPlacement.availabilityMode === 'FULL_VOYAGE' || detailPlacement.availabilityMode === 'FIXED_DAILY_WINDOWS'
            ? detailPlacement.availabilityMode
            : 'UNCONFIGURED'
        const editDirty =
          detailMode === 'edit'
          && (
            editConditions.trim() !== (detailPlacement.operatingConditions ?? '').trim()
            || editAvailMode !== savedAvailMode
            || editAvailNotes.trim() !== (detailPlacement.availabilityNotes ?? '').trim()
            || (editAvailMode === 'FIXED_DAILY_WINDOWS' && !sameWindowList(editAvailWindows, detailPlacement.availabilityWindows))
          )

        function resetEditDraftsToSaved() {
          if (!detailPlacement) return
          setEditConditions(detailPlacement.operatingConditions ?? '')
          setEditAvailMode(savedAvailMode)
          setEditAvailWindows(toDraftWindowRows(detailPlacement.availabilityWindows))
          setEditAvailNotes(detailPlacement.availabilityNotes ?? '')
          setConfirmDiscardEdit(false)
          setDetailError(null)
          setDetailMode('view')
        }

        return (
          <Modal
            title={
              detailMode === 'edit'
                ? 'Chỉnh sửa điều kiện vị trí bố trí'
                : detailMode === 'confirm-retire'
                  ? 'Xác nhận ngừng sử dụng vị trí bố trí'
                  : detailMode === 'confirm-delete'
                    ? 'Xác nhận xóa vĩnh viễn vị trí bố trí'
                    : 'Chi tiết vị trí bố trí dịch vụ'
            }
            onClose={() => { if (!detailBusy) { setConfirmDiscardEdit(false); setDetailPlacement(null) } }}
            busy={detailBusy}
            protectChanges={detailMode === 'edit'}
            dirty={editDirty}
            footer={
              <div className={styles.modalFooter}>
                {detailMode === 'view' && (
                  <>
                    <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={detailBusy} onClick={() => setDetailPlacement(null)}>Đóng</Button>
                    {canModify && (
                      <>
                        <Button type="button" tone="secondary" autoWidth disabled={detailBusy} onClick={() => { setDetailError(null); setDetailMode('confirm-retire') }}>
                          Ngừng sử dụng
                        </Button>
                        <Button
                          type="button"
                          tone="danger"
                          autoWidth
                          disabled={detailBusy || hasRefs}
                          onClick={() => { setDetailError(null); setDetailMode('confirm-delete') }}
                        >
                          Xóa vị trí
                        </Button>
                        <Button type="button" tone="primary" autoWidth disabled={detailBusy} onClick={() => { setDetailError(null); setConfirmDiscardEdit(false); setDetailMode('edit') }}>
                          Chỉnh sửa điều kiện
                        </Button>
                      </>
                    )}
                  </>
                )}
                {detailMode === 'edit' && (
                  <>
                    <Button
                      type="button"
                      tone="secondary"
                      autoWidth
                      disabled={detailBusy}
                      onClick={() => {
                        if (editDirty && !confirmDiscardEdit) {
                          setConfirmDiscardEdit(true)
                          return
                        }
                        resetEditDraftsToSaved()
                      }}
                    >
                      {confirmDiscardEdit ? 'Xác nhận bỏ thay đổi' : 'Hủy chỉnh sửa'}
                    </Button>
                    <Button type="submit" form="cc-placement-edit-form" tone="primary" autoWidth busy={detailBusy} disabled={detailBusy || !editDirty}>
                      Lưu điều kiện
                    </Button>
                  </>
                )}
                {detailMode === 'confirm-retire' && (
                  <>
                    <Button type="button" tone="secondary" autoWidth disabled={detailBusy} onClick={() => setDetailMode('view')}>
                      Quay lại
                    </Button>
                    <Button type="button" tone="primary" autoWidth busy={detailBusy} onClick={() => void handleRetirePlacement()}>
                      Xác nhận ngừng sử dụng
                    </Button>
                  </>
                )}
                {detailMode === 'confirm-delete' && (
                  <>
                    <Button type="button" tone="secondary" autoWidth disabled={detailBusy} onClick={() => setDetailMode('view')}>
                      Quay lại
                    </Button>
                    <Button type="button" tone="danger" autoWidth busy={detailBusy} onClick={() => void handleDeletePlacement()}>
                      Xác nhận xóa vĩnh viễn
                    </Button>
                  </>
                )}
              </div>
            }
          >
            <div className={styles.stack}>
              {detailError && <Notice tone="error" title="Thao tác chưa hoàn tất">{detailError}</Notice>}

              <div style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border-default, #d5e0e4)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--muted, #506777)' }}>Dịch vụ / hoạt động</div>
                  <strong>{detailCode ? `${detailName} (${detailCode})` : detailName}</strong>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--muted, #506777)' }}>Nguồn cung ứng</div>
                  <strong>{detailSourceLabel}</strong>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--muted, #506777)' }}>Tàu vận hành</div>
                  <strong>{selectedShip ? `${selectedShip.name} (${selectedShip.code})` : '—'}</strong>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--muted, #506777)' }}>Khu vực & boong</div>
                  <strong>{detailArea ? `${detailArea.name} · ${formatDeckCodeOrFallback(detailArea.deckCode)}` : '—'}</strong>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--muted, #506777)' }}>Trạng thái bố trí & khả năng vận hành</div>
                  <div className={styles.actionRow} style={{ marginTop: 2 }}>
                    <Badge
                      label={FLEET_PLACEMENT_STATUS_LABELS[detailPlacement.status] ?? 'Đang cập nhật'}
                      tone={detailPlacement.status === 'ACTIVE' ? 'success' : 'neutral'}
                    />
                    <Badge
                      label={detailPlacement.operationallyEligible ? 'Đủ điều kiện' : 'Chưa đủ điều kiện'}
                      tone={detailPlacement.operationallyEligible ? 'success' : 'warning'}
                    />
                  </div>
                </div>
              </div>

              <Notice tone={hasRefs ? 'warning' : 'info'} title="Ảnh hưởng hiện tại">
                Chuyến tham chiếu: <strong>{detailPlacement.affectedCruiseIds.length}</strong> · Khung giờ bị ảnh hưởng: <strong>{detailPlacement.affectedWindowCount}</strong> · Thiết bị POS gắn khu vực: <strong>{detailPlacement.affectedPosCount}</strong>.
              </Notice>

              {detailMode === 'view' && (
                <div className={styles.stack} style={{ gap: 8 }}>
                  <div style={{ padding: 12, borderRadius: 8, background: 'var(--surface-subtle, #f4f6f8)' }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--muted, #506777)', marginBottom: 4 }}>
                      Điều kiện cung ứng / vận hành hiện tại
                    </div>
                    <div>{detailPlacement.operatingConditions?.trim() || 'Chưa khai báo điều kiện vận hành bổ sung.'}</div>
                  </div>
                  <div style={{ padding: 12, borderRadius: 8, background: 'var(--surface-subtle, #f4f6f8)' }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--muted, #506777)', marginBottom: 4 }}>
                      Lịch giờ phục vụ trên tàu (giờ Việt Nam)
                    </div>
                    <div>
                      <strong>
                        {detailPlacement.availabilityMode === 'FULL_VOYAGE'
                          ? 'Phục vụ xuyên suốt chuyến'
                          : detailPlacement.availabilityMode === 'FIXED_DAILY_WINDOWS'
                            ? `Khung giờ cố định hàng ngày (${detailPlacement.availabilityWindows?.map(w => `${w.startTime}–${w.endTime}`).join(', ') || 'Chưa ghi nhận khung giờ'})`
                            : 'Chưa cấu hình khung giờ phục vụ'}
                      </strong>
                      {detailPlacement.availabilityNotes?.trim() ? (
                        <div className={styles.metaText} style={{ marginTop: 4 }}>{detailPlacement.availabilityNotes.trim()}</div>
                      ) : null}
                    </div>
                  </div>
                </div>
              )}

              {detailMode === 'edit' && (
                <form id="cc-placement-edit-form" className={styles.formStack} onSubmit={handleUpdatePlacement} noValidate>
                  {confirmDiscardEdit && editDirty && (
                    <Notice tone="warning" title="Bạn có thay đổi chưa lưu">
                      Bấm <strong>Xác nhận bỏ thay đổi</strong> lần nữa để hủy toàn bộ nội dung vừa chỉnh sửa và quay lại chế độ xem.
                    </Notice>
                  )}
                  <Field
                    htmlFor="edit-place-cond"
                    label="Điều kiện cung ứng / vận hành"
                    hint="Ghi chú vận hành ngắn gọn cho khu vực bố trí này."
                  >
                    <textarea
                      id="edit-place-cond"
                      rows={3}
                      value={editConditions}
                      onChange={e => { setEditConditions(e.target.value); if (confirmDiscardEdit) setConfirmDiscardEdit(false) }}
                      disabled={detailBusy}
                    />
                  </Field>
                  <Field htmlFor="edit-place-avail-mode" label="Chế độ giờ phục vụ (múi giờ Việt Nam)">
                    <select
                      id="edit-place-avail-mode"
                      value={editAvailMode}
                      onChange={e => {
                        const nextMode = e.target.value as FleetAvailabilityMode
                        setEditAvailMode(nextMode)
                        if (nextMode === 'FIXED_DAILY_WINDOWS' && editAvailWindows.length === 0) {
                          setEditAvailWindows(toDraftWindowRows())
                        }
                        if (confirmDiscardEdit) setConfirmDiscardEdit(false)
                      }}
                      disabled={detailBusy}
                    >
                      <option value="UNCONFIGURED">Chưa cấu hình khung giờ</option>
                      <option value="FULL_VOYAGE">Phục vụ xuyên suốt chuyến</option>
                      <option value="FIXED_DAILY_WINDOWS">Khung giờ cố định hàng ngày</option>
                    </select>
                  </Field>
                  {editAvailMode === 'FIXED_DAILY_WINDOWS' && (
                    <div className={styles.stack} style={{ gap: 8 }}>
                      <div className={styles.actionRow} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className={styles.listHintNote}>
                          Hỗ trợ nhiều khung giờ hàng ngày theo định dạng 24h HH:mm (giờ Việt Nam), không chồng lấn.
                        </span>
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          disabled={detailBusy}
                          onClick={() => {
                            setEditAvailWindows(prev => [...prev, { key: nextWindowKey(), startTime: '18:00', endTime: '22:00' }])
                            if (confirmDiscardEdit) setConfirmDiscardEdit(false)
                          }}
                        >
                          + Thêm khung giờ
                        </Button>
                      </div>
                      {editAvailWindows.map((win, idx) => (
                        <div key={win.key} className={styles.formGrid} style={{ alignItems: 'end' }}>
                          <Field htmlFor={`edit-place-avail-start-${idx}`} label={`Khung #${idx + 1} · Giờ mở cửa (24h HH:mm)`}>
                            <input
                              id={`edit-place-avail-start-${idx}`}
                              type="text"
                              inputMode="numeric"
                              maxLength={5}
                              placeholder="08:00"
                              value={win.startTime}
                              onChange={e => {
                                setEditAvailWindows(prev => prev.map(w => (w.key === win.key ? { ...w, startTime: e.target.value } : w)))
                                if (confirmDiscardEdit) setConfirmDiscardEdit(false)
                              }}
                              disabled={detailBusy}
                            />
                          </Field>
                          <Field htmlFor={`edit-place-avail-end-${idx}`} label={`Khung #${idx + 1} · Giờ đóng cửa (24h HH:mm)`}>
                            <input
                              id={`edit-place-avail-end-${idx}`}
                              type="text"
                              inputMode="numeric"
                              maxLength={5}
                              placeholder="21:00"
                              value={win.endTime}
                              onChange={e => {
                                setEditAvailWindows(prev => prev.map(w => (w.key === win.key ? { ...w, endTime: e.target.value } : w)))
                                if (confirmDiscardEdit) setConfirmDiscardEdit(false)
                              }}
                              disabled={detailBusy}
                            />
                          </Field>
                          {editAvailWindows.length > 1 && (
                            <div className={styles.actionRow} style={{ justifyContent: 'flex-start' }}>
                              <Button
                                type="button"
                                tone="text"
                                size="compact"
                                autoWidth
                                disabled={detailBusy}
                                onClick={() => {
                                  setEditAvailWindows(prev => prev.filter(w => w.key !== win.key))
                                  if (confirmDiscardEdit) setConfirmDiscardEdit(false)
                                }}
                              >
                                Xóa khung
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  <Field htmlFor="edit-place-avail-notes" label="Ghi chú lịch phục vụ (tùy chọn)">
                    <input
                      id="edit-place-avail-notes"
                      type="text"
                      maxLength={500}
                      value={editAvailNotes}
                      onChange={e => { setEditAvailNotes(e.target.value); if (confirmDiscardEdit) setConfirmDiscardEdit(false) }}
                      disabled={detailBusy}
                    />
                  </Field>
                </form>
              )}

              {detailMode === 'confirm-retire' && (
                <Notice tone="warning" title="Lưu ý khi ngừng sử dụng">
                  Vị trí bố trí sẽ chuyển sang trạng thái <strong>Đã ngừng bố trí</strong>. Lịch sử các chuyến đã lập vẫn được bảo toàn, và bạn có thể bố trí dịch vụ mới vào khu vực này.
                </Notice>
              )}

              {detailMode === 'confirm-delete' && (
                <Notice tone="error" title="Xóa vĩnh viễn vị trí chưa sử dụng">
                  Thao tác này sẽ xóa hoàn toàn vị trí bố trí khỏi hệ thống vì chưa có chuyến hay thiết bị POS nào tham chiếu. Không thể hoàn tác sau khi xóa.
                </Notice>
              )}
            </div>
          </Modal>
        )
      })()}
    </div>
  )
}
