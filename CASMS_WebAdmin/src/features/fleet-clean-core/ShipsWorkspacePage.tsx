import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router'
import {
  Badge,
  Button,
  DataTable,
  Empty,
  EntityIdentity,
  Field,
  ListFilters,
  ListFooter,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
  ReferencePicker,
  type ReferencePickerOption,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  cancelShipMaintenanceBlock,
  createShip,
  createShipCabin,
  createShipMaintenanceBlock,
  decommissionShip,
  FLEET_AREA_TYPE_LABELS,
  FLEET_DEVICE_STATUS_LABELS,
  FLEET_SHIP_STATUS_LABELS,
  getDevicePlacement,
  getShip,
  getShipModelBinding,
  listCabinTypes,
  listDevicePlacementHistory,
  listShipAreas,
  listShipCabins,
  listShipDecks,
  listShipDevices,
  listShipMaintenanceBlocks,
  listShipManagerHistory,
  listShipModels,
  listShips,
  moveShipDevice,
  patchShip,
  patchShipArea,
  patchShipCabin,
  patchShipDeviceStatus,
  patchShipPlanningSpeed,
  reassignShipManager,
  registerShipDevice,
  validateShipSpeedInput,
  type FleetArea,
  type FleetAreaStatus,
  type FleetCabinType,
  type FleetDevice,
  type FleetDevicePosition,
  type FleetDeviceStatus,
  type FleetMaintenanceBlock,
  type FleetMaintenanceScope,
  type FleetManagerAssignment,
  type FleetModel,
  type FleetModelDeck,
  type FleetPage,
  type FleetShip,
  type FleetShipCabin,
  type FleetShipModelBinding,
} from './fleet-api'
import type { ModelViewerRenderer } from './ShipModelsPage'
import styles from './FleetWorkspace.module.css'

type ShipTab = 'overview' | 'cabins' | 'areas' | 'devices' | 'maintenance'

export type CandidatePickerRenderer = (props: {
  selectedId: string | null
  onSelect: (candidate: { id: string; username: string }) => void
}) => ReactNode

function shipStatusTone(status: FleetShip['status']): 'success' | 'warning' | 'neutral' {
  if (status === 'ACTIVE') return 'success'
  if (status === 'MAINTENANCE') return 'warning'
  return 'neutral'
}

function formatDeviceTypeLabel(deviceType: string): string {
  switch (deviceType) {
    case 'HANDHELD_POS': return 'Máy POS cầm tay'
    case 'FIXED_POS': return 'Máy POS cố định'
    case 'TABLET_POS': return 'Máy tính bảng POS'
    case 'KIOSK': return 'Kiosk tự phục vụ'
    default: return deviceType
  }
}

export function ShipsWorkspacePage({
  mode,
  renderViewer,
  renderShipManagerPicker,
}: {
  mode: 'ship-manager' | 'ops'
  renderViewer?: ModelViewerRenderer
  renderShipManagerPicker?: CandidatePickerRenderer
}) {
  const isShipManager = mode === 'ship-manager'
  const isOps = mode === 'ops'
  const basePath = isShipManager ? '/ship/fleet' : '/ops/fleet'
  const { shipId: routeShipId } = useParams<{ shipId?: string }>()
  const navigate = useNavigate()

  // List state
  const [draftQuery, setDraftQuery] = useState('')
  const [appliedQuery, setAppliedQuery] = useState('')
  const [page, setPage] = useState(0)
  const [reloadTick, setReloadTick] = useState(0)
  const listKey = `${appliedQuery}|${page}|${reloadTick}`

  const [shipsPage, setShipsPage] = useState<FleetPage<FleetShip> | null>(null)
  const [settledKey, setSettledKey] = useState('')
  const [listError, setListError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null)

  // Selected ship workspace state
  const [selectedShip, setSelectedShip] = useState<FleetShip | null>(null)
  const [activeTab, setActiveTab] = useState<ShipTab>('overview')
  const [decks, setDecks] = useState<readonly FleetModelDeck[]>([])
  const [areas, setAreas] = useState<readonly FleetArea[]>([])
  const [cabins, setCabins] = useState<readonly FleetShipCabin[]>([])
  const [cabinTypes, setCabinTypes] = useState<readonly FleetCabinType[]>([])
  const [devices, setDevices] = useState<readonly FleetDevice[]>([])
  const [deviceAreaById, setDeviceAreaById] = useState<Record<string, string>>({})
  const [maintenanceBlocks, setMaintenanceBlocks] = useState<readonly FleetMaintenanceBlock[]>([])
  const [modelBinding, setModelBinding] = useState<FleetShipModelBinding | null>(null)
  const [managerHistory, setManagerHistory] = useState<readonly FleetManagerAssignment[]>([])
  const [availableModels, setAvailableModels] = useState<readonly FleetModel[]>([])
  const [selectedNode, setSelectedNode] = useState('')
  const [detailError, setDetailError] = useState<string | null>(null)

  // Device placement detail/history
  const [deviceHistoryTarget, setDeviceHistoryTarget] = useState<FleetDevice | null>(null)
  const [currentPosition, setCurrentPosition] = useState<FleetDevicePosition | null>(null)
  const [deviceHistory, setDeviceHistory] = useState<readonly FleetDevicePosition[]>([])

  // Modals
  const [modal, setModal] = useState<
    | 'create-ship'
    | 'edit-ship'
    | 'planning-speed'
    | 'create-cabin'
    | 'edit-cabin'
    | 'edit-area'
    | 'create-maintenance'
    | 'register-device'
    | 'move-device'
    | 'device-status'
    | 'handoff'
    | 'decommission'
    | null
  >(null)
  const [mutating, setMutating] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)
  const [staleConflict, setStaleConflict] = useState(false)

  // Create ship form (omits managerUserId — server self-assigns)
  const [shipCode, setShipCode] = useState('')
  const [shipName, setShipName] = useState('')
  const [shipModelVersionId, setShipModelVersionId] = useState('')
  const [shipRegNo, setShipRegNo] = useState('')
  const [shipRegCountry, setShipRegCountry] = useState('VN')
  const [shipCapacity, setShipCapacity] = useState('60')
  const [shipStatus, setShipStatus] = useState<'ACTIVE' | 'INACTIVE' | 'MAINTENANCE'>('ACTIVE')
  const [shipMaxSpeed, setShipMaxSpeed] = useState('')
  const [shipMaxSpeedSource, setShipMaxSpeedSource] = useState('')
  const [shipCruisingSpeed, setShipCruisingSpeed] = useState('')
  const [shipCruisingSpeedSource, setShipCruisingSpeedSource] = useState('')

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
  const [areaCap, setAreaCap] = useState('')
  const [areaStatus, setAreaStatus] = useState<FleetAreaStatus>('ACTIVE')
  const [areaExclusive, setAreaExclusive] = useState(false)

  // Maintenance block form
  const [maintScope, setMaintScope] = useState<FleetMaintenanceScope>('SHIP')
  const [maintCabinId, setMaintCabinId] = useState('')
  const [maintAreaId, setMaintAreaId] = useState('')
  const [maintStartsAt, setMaintStartsAt] = useState('')
  const [maintEndsAt, setMaintEndsAt] = useState('')
  const [maintReason, setMaintReason] = useState('')

  // Device forms
  const [deviceTarget, setDeviceTarget] = useState<FleetDevice | null>(null)
  const [devCode, setDevCode] = useState('')
  const [devSerial, setDevSerial] = useState('')
  const [devType, setDevType] = useState('HANDHELD_POS')
  const [devModel, setDevModel] = useState('')
  const [moveAreaId, setMoveAreaId] = useState('')
  const [nextDevStatus, setNextDevStatus] = useState<FleetDeviceStatus>('ACTIVE')

  // OPS handoff / decommission forms
  const [handoffCandidate, setHandoffCandidate] = useState<{ id: string; username: string } | null>(null)
  const [opsReason, setOpsReason] = useState('')

  const loading = settledKey !== listKey

  useEffect(() => {
    if (routeShipId) return
    const controller = new AbortController()
    listShips({ q: appliedQuery, page, size: 20, signal: controller.signal })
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
  }, [routeShipId, appliedQuery, page, listKey])

  // Load models for ship creation & 3D modelId lookup
  useEffect(() => {
    const controller = new AbortController()
    listShipModels({ page: 0, size: 50, signal: controller.signal })
      .then(res => {
        if (!controller.signal.aborted) setAvailableModels(res.items)
      })
      .catch(() => {
        // Non-blocking: model list may be empty or restricted
      })
    return () => controller.abort()
  }, [])

  // Load detail resources ONLY when on dedicated /fleet/:shipId detail route
  useEffect(() => {
    if (!routeShipId) {
      return
    }
    const controller = new AbortController()
    Promise.all([
      getShip({ shipId: routeShipId, signal: controller.signal }),
      listShipDecks({ shipId: routeShipId, signal: controller.signal }),
      listShipAreas({ shipId: routeShipId, signal: controller.signal }),
      listShipCabins({ shipId: routeShipId, signal: controller.signal }),
      listCabinTypes({ signal: controller.signal }),
      listShipDevices({ shipId: routeShipId, signal: controller.signal }),
      isOps ? listShipManagerHistory({ shipId: routeShipId, signal: controller.signal }) : Promise.resolve({ items: [], total: 0, page: 0, size: 20 }),
      listShipMaintenanceBlocks({ shipId: routeShipId, signal: controller.signal }).catch(() => [] as readonly FleetMaintenanceBlock[]),
      getShipModelBinding({ shipId: routeShipId, signal: controller.signal }).catch(() => null),
    ])
      .then(([ship, d, a, c, ct, dev, hist, maint, binding]) => {
        if (!controller.signal.aborted) {
          setSelectedShip(ship)
          setDecks(d)
          setAreas(a.items)
          setCabins(c)
          setCabinTypes(ct)
          setDevices(dev.items)
          setManagerHistory(hist.items)
          setMaintenanceBlocks(maint)
          setModelBinding(binding)
          setDetailError(null)
          // Resolve current area name/deck for placed POS devices
          const placed = dev.items.filter(item => Boolean(item.currentPlacementId))
          if (placed.length > 0) {
            Promise.all(
              placed.map(item =>
                getDevicePlacement({ shipId: routeShipId, placementId: item.currentPlacementId!, signal: controller.signal })
                  .then(pos => [item.id, pos.shipAreaId] as const)
                  .catch(() => null),
              ),
            ).then(entries => {
              if (!controller.signal.aborted) {
                const map: Record<string, string> = {}
                for (const entry of entries) {
                  if (entry) map[entry[0]] = entry[1]
                }
                setDeviceAreaById(map)
              }
            })
          } else {
            setDeviceAreaById({})
          }
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setDetailError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải chi tiết tàu.')
      })
    return () => controller.abort()
  }, [routeShipId, isOps, reloadTick])

  // Load device current position & history when inspecting a device
  useEffect(() => {
    if (!selectedShip || !deviceHistoryTarget) return
    const controller = new AbortController()
    Promise.all([
      deviceHistoryTarget.currentPlacementId
        ? getDevicePlacement({ shipId: selectedShip.id, placementId: deviceHistoryTarget.currentPlacementId, signal: controller.signal })
        : Promise.resolve(null),
      listDevicePlacementHistory({ shipId: selectedShip.id, deviceId: deviceHistoryTarget.id, signal: controller.signal }),
    ])
      .then(([pos, hist]) => {
        if (!controller.signal.aborted) {
          setCurrentPosition(pos)
          setDeviceHistory(hist.items)
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setCurrentPosition(null)
          setDeviceHistory([])
        }
      })
    return () => controller.abort()
  }, [selectedShip, deviceHistoryTarget, reloadTick])

  const matchedModel = selectedShip
    ? availableModels.find(m => m.version?.id === selectedShip.modelVersionId) ?? null
    : null

  const areaById = new Map(areas.map(a => [a.id, a]))

  function closeModal() {
    if (!mutating) {
      setModal(null)
      setModalError(null)
      setStaleConflict(false)
    }
  }

  function invalidateDraftPreview(shipId: string) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('casms:draft-preview-invalidate', { detail: { shipId } }))
    }
  }

  async function handleCreateShip(e: FormEvent) {
    e.preventDefault()
    if (mutating) return
    const cap = Number(shipCapacity)
    if (!shipCode.trim() || !shipName.trim() || !shipModelVersionId || !shipRegNo.trim() || !Number.isInteger(cap) || cap < 1) {
      setModalError('Vui lòng nhập đầy đủ mã tàu, tên tàu, mô hình, số đăng ký và sức chứa khai thác hợp lệ.')
      return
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
      setModalError(speedCheck.error)
      return
    }
    setMutating(true)
    setModalError(null)
    setStaleConflict(false)
    try {
      const created = await createShip({
        code: shipCode,
        name: shipName,
        modelVersionId: shipModelVersionId,
        registrationNumber: shipRegNo,
        registrationCountry: shipRegCountry || 'VN',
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
      setFeedback({ title: 'Đã tạo tàu mới', message: `Tàu ${created.name} (${created.code}) đã được gán cho bạn quản lý và sinh tự động danh sách khu vực từ mô hình.` })
      setModal(null)
      navigate(`${basePath}/${created.id}`)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo tàu mới.')
    } finally {
      setMutating(false)
    }
  }

  async function handleEditShip(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedShip) return
    const cap = Number(shipCapacity)
    if (!shipName.trim() || !Number.isInteger(cap) || cap < 1) {
      setModalError('Vui lòng nhập tên tàu và sức chứa khai thác hợp lệ.')
      return
    }

    const prevMaxStr = selectedShip.maxSpeedKnots !== null ? String(selectedShip.maxSpeedKnots) : ''
    const prevMaxSrc = selectedShip.maxSpeedSource ?? ''
    const prevCruiseStr = selectedShip.cruisingSpeedKnots !== null ? String(selectedShip.cruisingSpeedKnots) : ''
    const prevCruiseSrc = selectedShip.cruisingSpeedSource ?? ''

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
      if (err instanceof CleanCoreApiError && err.status === 409) {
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
      setFeedback({ title: 'Đã khai báo phòng mới', message: `Phòng ${created.code} (${created.cabinTypeCode}) đã được thêm trên boong ${created.deckCode}.` })
      setModal(null)
      setReloadTick(t => t + 1)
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
      const updated = await patchShipCabin({
        shipId: selectedShip.id,
        cabinId: editCabinTarget.id,
        cabinTypeId,
        status: editCabinStatus,
        modelCabinCode: cabinModelCode.trim() || null,
        revision: editCabinTarget.revision,
      })
      const affectedNote = updated.affectedDraftCruiseIds.length > 0
        ? ` (${updated.affectedDraftCruiseIds.length} chuyến nháp đang tham chiếu cần rà soát lại.)`
        : ''
      setFeedback({ title: 'Đã cập nhật phòng', message: `Phòng ${updated.code} đã được cập nhật.${affectedNote}` })
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật phòng.')
    } finally {
      setMutating(false)
    }
  }

  async function handleCreateMaintenance(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedShip) return
    if (!maintStartsAt || !maintEndsAt || !maintReason.trim()) {
      setModalError('Vui lòng nhập đầy đủ thời gian bắt đầu, kết thúc và lý do bảo trì.')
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
    try {
      await createShipMaintenanceBlock({
        shipId: selectedShip.id,
        scopeType: maintScope,
        shipCabinId: maintScope === 'CABIN' ? maintCabinId : null,
        shipAreaId: maintScope === 'AREA' ? maintAreaId : null,
        startsAt: new Date(maintStartsAt).toISOString(),
        endsAt: new Date(maintEndsAt).toISOString(),
        reason: maintReason,
      })
      setFeedback({ title: 'Đã tạo lịch bảo trì', message: 'Khung thời gian bảo trì đã được ghi nhận vào kế hoạch khả dụng của tàu.' })
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo lịch bảo trì.')
    } finally {
      setMutating(false)
    }
  }

  async function handleCancelMaintenance(block: FleetMaintenanceBlock) {
    if (mutating || !selectedShip) return
    setMutating(true)
    try {
      await cancelShipMaintenanceBlock({ shipId: selectedShip.id, blockId: block.id })
      setFeedback({ title: 'Đã hủy lịch bảo trì', message: 'Lịch bảo trì đã chuyển sang trạng thái Đã hủy.' })
      setReloadTick(t => t + 1)
    } catch (err) {
      setDetailError(err instanceof CleanCoreApiError ? err.message : 'Không thể hủy lịch bảo trì.')
    } finally {
      setMutating(false)
    }
  }

  async function handleEditArea(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedShip || !editAreaTarget) return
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
      setFeedback({ title: 'Đã cập nhật khu vực', message: `Khu vực ${updated.name} đã được cập nhật.` })
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật khu vực.')
    } finally {
      setMutating(false)
    }
  }

  async function handleRegisterDevice(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedShip) return
    if (!devCode.trim() || !devSerial.trim() || !devType.trim()) {
      setModalError('Vui lòng nhập đầy đủ mã thiết bị, số serial và loại thiết bị.')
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
      setFeedback({ title: 'Đã đăng ký thiết bị', message: `Thiết bị ${created.code} đã được thêm vào tàu.` })
      setModal(null)
      setReloadTick(t => t + 1)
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
      await moveShipDevice({
        shipId: selectedShip.id,
        deviceId: deviceTarget.id,
        shipAreaId: moveAreaId,
        revision: deviceTarget.revision,
      })
      setFeedback({ title: 'Đã bố trí thiết bị', message: `Thiết bị ${deviceTarget.code} đã được chuyển vị trí thành công.` })
      setModal(null)
      setReloadTick(t => t + 1)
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
      setFeedback({ title: 'Đã đổi trạng thái thiết bị', message: `Thiết bị ${deviceTarget.code} đã chuyển sang ${FLEET_DEVICE_STATUS_LABELS[nextDevStatus]}.` })
      setModal(null)
      setReloadTick(t => t + 1)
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

  return (
    <div className={styles.stack}>
      {!isDetailView && (
        <>
          <PageHeader
            title={isShipManager ? 'Tàu của tôi' : 'Đội tàu'}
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
                    setShipModelVersionId(availableModels.find(m => m.version)?.version?.id ?? '')
                    setShipRegNo('')
                    setShipRegCountry('VN')
                    setShipCapacity('60')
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

          <Panel title={isShipManager ? 'Danh sách tàu được giao' : 'Danh sách đội tàu'}>
            <ListFilters
              label="Tìm tàu"
              onSubmit={e => {
                e.preventDefault()
                setPage(0)
                setAppliedQuery(draftQuery)
              }}
              actions={
                <Button type="submit" tone="secondary" autoWidth>
                  Tìm kiếm
                </Button>
              }
            >
              <Field htmlFor="ships-search" label="Tìm theo tên hoặc mã tàu">
                <input
                  id="ships-search"
                  type="search"
                  placeholder="Nhập tên hoặc mã tàu…"
                  value={draftQuery}
                  onChange={e => setDraftQuery(e.target.value)}
                />
              </Field>
            </ListFilters>

            {listError && <Notice tone="error" title="Không thể tải danh sách tàu">{listError}</Notice>}
            {loading && !shipsPage && <Loading label="Đang tải danh sách tàu…" />}
            {!loading && !listError && shipsPage && shipsPage.items.length === 0 && (
              <Empty title={isShipManager ? 'Bạn chưa quản lý tàu nào' : 'Chưa có tàu nào trong hệ thống'} />
            )}

            {shipsPage && shipsPage.items.length > 0 && (
              <>
                <DataTable
                  label="Danh sách tàu"
                  headers={['Tàu', 'Số đăng ký', 'Sức chứa khai thác', 'Trạng thái', '']}
                  numericColumns={[2]}
                >
                  {shipsPage.items.map(ship => (
                    <tr key={ship.id}>
                      <td>
                        <EntityIdentity name={ship.name} code={ship.code} />
                      </td>
                      <td className={styles.nowrap}>
                        {ship.registrationNumber} ({ship.registrationCountry === 'VN' ? 'Việt Nam' : ship.registrationCountry})
                      </td>
                      <td className={styles.numericCell}>{ship.operatingCapacity} khách</td>
                      <td className={styles.nowrap}>
                        <Badge label={FLEET_SHIP_STATUS_LABELS[ship.status] ?? ship.status} tone={shipStatusTone(ship.status)} />
                      </td>
                      <td>
                        <div className={styles.actionRow}>
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            onClick={() => {
                              setSelectedShip(ship)
                              setDeviceHistoryTarget(null)
                              setSelectedNode('')
                              navigate(`${basePath}/${ship.id}`)
                            }}
                          >
                            Mở tàu
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </DataTable>

                <ListFooter summary={`Hiển thị ${shipsPage.items.length} / ${total} tàu`}>
                  <div className={styles.actionRow}>
                    <Button type="button" tone="secondary" size="compact" autoWidth disabled={page <= 0 || loading} onClick={() => setPage(p => Math.max(0, p - 1))}>
                      Trang trước
                    </Button>
                    <span style={{ fontSize: '0.875rem', color: 'var(--muted, #506777)' }}>
                      Trang {page + 1} / {totalPages}
                    </span>
                    <Button type="button" tone="secondary" size="compact" autoWidth disabled={page + 1 >= totalPages || loading} onClick={() => setPage(p => p + 1)}>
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
          <Notice tone="error" title="Không thể tải thông tin tàu">{detailError}</Notice>
          <div style={{ marginTop: '12px' }}>
            <Button type="button" tone="secondary" autoWidth onClick={() => navigate(basePath)}>
              Quay lại danh sách
            </Button>
          </div>
        </Panel>
      )}

      {isDetailView && activeShip && (
        <>
          <PageHeader
            variant="detail"
            title={`${activeShip.name} (${activeShip.code})`}
            description={`Số đăng ký: ${activeShip.registrationNumber} (${activeShip.registrationCountry === 'VN' ? 'Việt Nam' : activeShip.registrationCountry}) · Sức chứa khai thác tàu: ${activeShip.operatingCapacity} khách${matchedModel?.version?.manifest?.capacity ? ` · Thiết kế mô hình: ${matchedModel.version.manifest.capacity} khách` : ''}`}
            breadcrumbItems={[{ label: isShipManager ? 'Tàu của tôi' : 'Đội tàu', to: basePath }]}
            meta={
              <Badge label={FLEET_SHIP_STATUS_LABELS[activeShip.status] ?? activeShip.status} tone={shipStatusTone(activeShip.status)} />
            }
            actions={
              <div className={styles.actionRow}>
                <Button type="button" tone="text" size="compact" autoWidth onClick={() => navigate(basePath)}>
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
                      Cập nhật tốc độ lập kế hoạch
                    </Button>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setHandoffCandidate(null)
                        setOpsReason('')
                        setModalError(null)
                        setModal('handoff')
                      }}
                    >
                      Bàn giao quản lý tàu
                    </Button>
                    <Button
                      type="button"
                      tone="danger"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setOpsReason('')
                        setModalError(null)
                        setModal('decommission')
                      }}
                    >
                      Ngừng khai thác
                    </Button>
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
            {detailError && <Notice tone="error" title="Không thể tải chi tiết tàu">{detailError}</Notice>}

            <div className={styles.tabBar} role="tablist" aria-label="Cấu hình tàu">
              {([
                ['overview', 'Tổng quan'],
                ['cabins', `Cabin (${cabins.length})`],
                ['areas', `Khu vực (${areas.length})`],
                ['devices', `Thiết bị (${devices.length})`],
                ['maintenance', `Bảo trì (${maintenanceBlocks.filter(m => m.status === 'SCHEDULED').length})`],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === key}
                  className={`${styles.tabButton} ${activeTab === key ? styles.tabButtonActive : ''}`.trim()}
                  onClick={() => setActiveTab(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            {activeTab === 'overview' && (
              <div className={styles.stack}>
                <div className={styles.viewerSplit}>
                  <div>
                    {(modelBinding?.binaryAssetAvailable || matchedModel?.version?.binaryAssetAvailable) && renderViewer ? (
                      renderViewer({
                        modelId: modelBinding?.modelId ?? matchedModel!.id,
                        versionId: modelBinding?.modelVersionId ?? matchedModel!.version!.id,
                        selectedNode,
                        onPick: setSelectedNode,
                        selectionLabel: selectedNode || undefined,
                        selectionContext: selectedNode ? 'Đối tượng đang chọn trên tàu' : undefined,
                      })
                    ) : (
                      <Notice tone="info" title="Chưa có tệp mô hình 3D hiển thị">
                        Bạn vẫn có thể xem và cấu hình đầy đủ danh sách cabin, khu vực, thiết bị và lịch bảo trì của tàu này ở các thẻ tương ứng.
                      </Notice>
                    )}
                    {modelBinding && (
                      <p style={{ margin: '10px 0 0', fontSize: '0.82rem', color: 'var(--muted, #506777)' }}>
                        Liên kết mô hình {modelBinding.modelCode} (phiên bản {modelBinding.version}):{' '}
                        {modelBinding.mappingCompleteness.boundPhysicalCabinCount}/{modelBinding.mappingCompleteness.totalPhysicalCabinCount} phòng đã gắn mã mô hình ·{' '}
                        {modelBinding.mappingCompleteness.areaCount} khu vực.
                      </p>
                    )}
                  </div>
                  <div className={styles.stack}>
                    <strong>Boong tàu ({decks.length})</strong>
                    {decks.length === 0 ? (
                      <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--muted, #506777)' }}>Chưa có dữ liệu boong.</p>
                    ) : (
                      <ul className={styles.inspectorList}>
                        {decks.map(d => (
                          <li key={d.code}>
                            <button
                              type="button"
                              className={`${styles.inspectorBtn} ${selectedNode === d.code ? styles.inspectorBtnActive : ''}`.trim()}
                              onClick={() => setSelectedNode(d.code)}
                            >
                              <span>{d.name}</span>
                              <span>Boong {d.code}</span>
                            </button>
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
                  >
                    <tr>
                      <td>Tốc độ tối đa (kn)</td>
                      <td className={styles.numericCell}>
                        {activeShip.maxSpeedKnots !== null ? `${activeShip.maxSpeedKnots} kn` : 'Chưa cấu hình'}
                      </td>
                      <td>
                        {activeShip.maxSpeedSource ?? 'Chưa cấu hình'}
                        {activeShip.maxSpeedUpdatedAt ? ` · Cập nhật ${new Date(activeShip.maxSpeedUpdatedAt).toLocaleString('vi-VN')}` : ''}
                      </td>
                    </tr>
                    <tr>
                      <td>Tốc độ hành trình (kn)</td>
                      <td className={styles.numericCell}>
                        {activeShip.cruisingSpeedKnots !== null ? `${activeShip.cruisingSpeedKnots} kn` : 'Chưa cấu hình'}
                      </td>
                      <td>
                        {activeShip.cruisingSpeedSource ?? 'Chưa cấu hình'}
                        {activeShip.cruisingSpeedUpdatedAt ? ` · Cập nhật ${new Date(activeShip.cruisingSpeedUpdatedAt).toLocaleString('vi-VN')}` : ''}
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
                      <DataTable label="Lịch sử phụ trách tàu" headers={['Trạng thái', 'Hiệu lực từ', 'Hiệu lực đến', 'Lý do']}>
                        {managerHistory.map(h => (
                          <tr key={h.id}>
                            <td className={styles.nowrap}>
                              <Badge label={h.assignmentStatus === 'ACTIVE' ? 'Đang phụ trách' : 'Đã bàn giao'} tone={h.assignmentStatus === 'ACTIVE' ? 'success' : 'neutral'} />
                            </td>
                            <td className={styles.nowrap}>{new Date(h.effectiveFrom).toLocaleString('vi-VN')}</td>
                            <td className={styles.nowrap}>{h.effectiveTo ? new Date(h.effectiveTo).toLocaleString('vi-VN') : 'Hiện tại'}</td>
                            <td>{h.reason ?? '—'}</td>
                          </tr>
                        ))}
                      </DataTable>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'cabins' && (
              <div className={styles.stack}>
                <div className={styles.actionRow}>
                  {isShipManager && selectedShip && selectedShip.status !== 'DECOMMISSIONED' && (
                    <Button
                      type="button"
                      tone="primary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setCabinCode('')
                        setCabinDeckCode(decks[0]?.code ?? '')
                        setCabinTypeId(cabinTypes[0]?.id ?? '')
                        setModalError(null)
                        setModal('create-cabin')
                      }}
                    >
                      Thêm phòng
                    </Button>
                  )}
                </div>
                {cabins.length === 0 ? (
                  <Empty title="Chưa khai báo phòng nào cho tàu này">
                    <p style={{ margin: '8px 0 0' }}>
                      Tạo tàu tự động sinh khu vực nhưng không tự tạo phòng bán. Hãy khai báo từng phòng theo boong và hạng phòng đã xác nhận.
                    </p>
                  </Empty>
                ) : (
                  <DataTable label="Danh sách phòng trên tàu" headers={['Mã phòng', 'Boong', 'Hạng phòng', 'Mã mô hình', 'Số khách', 'Trạng thái', '']}>
                    {cabins.map(c => (
                      <tr key={c.id}>
                        <td className={styles.nowrap}><strong>{c.code}</strong></td>
                        <td className={styles.nowrap}>{c.deckCode}</td>
                        <td className={styles.nowrap}>{c.cabinTypeCode}</td>
                        <td className={styles.nowrap}>{c.modelCabinCode ?? '—'}</td>
                        <td className={styles.nowrap}>{c.minOccupancy}–{c.maxOccupancy} khách</td>
                        <td className={styles.nowrap}>
                          <Badge
                            label={c.status === 'ACTIVE' ? 'Đang sử dụng' : c.status === 'MAINTENANCE' ? 'Đang bảo trì' : 'Tạm ngưng'}
                            tone={c.status === 'ACTIVE' ? 'success' : c.status === 'MAINTENANCE' ? 'warning' : 'neutral'}
                          />
                        </td>
                        <td>
                          {isShipManager && selectedShip && selectedShip.status !== 'DECOMMISSIONED' && (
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
                          )}
                        </td>
                      </tr>
                    ))}
                  </DataTable>
                )}
              </div>
            )}

            {activeTab === 'areas' && (
              <div className={styles.stack}>
                {areas.length === 0 ? (
                  <Empty title="Chưa có khu vực nào trên tàu" />
                ) : (
                  <DataTable
                    label="Danh sách khu vực trên tàu"
                    headers={['Khu vực', 'Boong', 'Phân loại', 'Sức chứa khai thác', 'Trạng thái', '']}
                    numericColumns={[3]}
                  >
                    {areas.map(area => (
                      <tr key={area.id}>
                        <td className={styles.nowrap}>
                          <EntityIdentity name={area.name} code={area.code} />
                        </td>
                        <td className={styles.nowrap}>{area.deckCode}</td>
                        <td className={styles.nowrap}>{FLEET_AREA_TYPE_LABELS[area.areaType]}</td>
                        <td className={styles.numericCell}>
                          {area.operatingCapacity !== null ? `${area.operatingCapacity} khách` : 'Chưa giới hạn'}
                        </td>
                        <td className={styles.nowrap}>
                          <Badge label={area.status === 'ACTIVE' ? 'Đang hoạt động' : 'Tạm ngưng'} tone={area.status === 'ACTIVE' ? 'success' : 'neutral'} />
                        </td>
                        <td>
                          {isShipManager && selectedShip && selectedShip.status !== 'DECOMMISSIONED' && (
                            <div className={styles.actionRow}>
                              <Button
                                type="button"
                                tone="secondary"
                                size="compact"
                                autoWidth
                                onClick={() => {
                                  setEditAreaTarget(area)
                                  setAreaCap(area.operatingCapacity !== null ? String(area.operatingCapacity) : '')
                                  setAreaStatus(area.status)
                                  setModalError(null)
                                  setModal('edit-area')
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
                )}
              </div>
            )}

            {activeTab === 'devices' && (
              <div className={styles.stack}>
                <div className={styles.actionRow}>
                  {isShipManager && selectedShip && selectedShip.status !== 'DECOMMISSIONED' && (
                    <Button
                      type="button"
                      tone="primary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setDevCode('')
                        setDevSerial('')
                        setDevType('HANDHELD_POS')
                        setDevModel('')
                        setModalError(null)
                        setModal('register-device')
                      }}
                    >
                      Đăng ký thiết bị
                    </Button>
                  )}
                </div>

                {devices.length === 0 ? (
                  <Empty title="Chưa có thiết bị nào được đăng ký trên tàu này" />
                ) : (
                  <DataTable label="Thiết bị trên tàu" headers={['Thiết bị', 'Số serial', 'Loại / Model', 'Trạng thái', 'Vị trí', '']}>
                    {devices.map(dev => (
                      <tr key={dev.id}>
                        <td className={styles.nowrap}><strong>{dev.code}</strong></td>
                        <td className={styles.nowrap}>{dev.serialNumber}</td>
                        <td>{formatDeviceTypeLabel(dev.deviceType)}{dev.deviceModel ? ` · ${dev.deviceModel}` : ''}</td>
                        <td className={styles.nowrap}>
                          <Badge label={FLEET_DEVICE_STATUS_LABELS[dev.status]} tone={dev.status === 'ACTIVE' ? 'success' : 'neutral'} />
                        </td>
                        <td className={styles.nowrap}>
                          {dev.currentPlacementId
                            ? (() => {
                                const resolvedArea = deviceAreaById[dev.id] ? areaById.get(deviceAreaById[dev.id]) : null
                                return resolvedArea ? `${resolvedArea.name} (Boong ${resolvedArea.deckCode})` : 'Đã bố trí'
                              })()
                            : 'Chưa bố trí'}
                        </td>
                        <td>
                          <div className={styles.actionRow}>
                            <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setDeviceHistoryTarget(dev)}>
                              Vị trí & lịch sử
                            </Button>
                            {isShipManager && dev.status === 'ACTIVE' && (
                              <Button
                                type="button"
                                tone="secondary"
                                size="compact"
                                autoWidth
                                onClick={() => {
                                  setDeviceTarget(dev)
                                  setMoveAreaId(areas.find(a => a.status === 'ACTIVE')?.id ?? '')
                                  setModalError(null)
                                  setModal('move-device')
                                }}
                              >
                                Bố trí / Chuyển vị trí
                              </Button>
                            )}
                            {isShipManager && dev.status !== 'RETIRED' && (
                              <Button
                                type="button"
                                tone="text"
                                size="compact"
                                autoWidth
                                onClick={() => {
                                  setDeviceTarget(dev)
                                  setNextDevStatus(dev.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE')
                                  setModalError(null)
                                  setModal('device-status')
                                }}
                              >
                                Đổi trạng thái
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </DataTable>
                )}

                {deviceHistoryTarget && (
                  <Panel title={`Vị trí & lịch sử thiết bị: ${deviceHistoryTarget.code}`}>
                    <div className={styles.stack}>
                      <p style={{ margin: 0, fontSize: '0.875rem' }}>
                        <strong>Vị trí hiện tại: </strong>
                        {currentPosition
                          ? `${areaById.get(currentPosition.shipAreaId)?.name ?? 'Khu vực trên tàu'} (đặt lúc ${new Date(currentPosition.placedAt).toLocaleString('vi-VN')})`
                          : 'Hiện chưa bố trí tại khu vực nào.'}
                      </p>
                      {deviceHistory.length > 0 && (
                        <DataTable label="Lịch sử vị trí thiết bị" headers={['Khu vực', 'Thời điểm bố trí', 'Thời điểm gỡ']}>
                          {deviceHistory.map(pos => (
                            <tr key={pos.id}>
                              <td>{areaById.get(pos.shipAreaId)?.name ?? pos.shipAreaId.slice(0, 8)}</td>
                              <td className={styles.nowrap}>{new Date(pos.placedAt).toLocaleString('vi-VN')}</td>
                              <td className={styles.nowrap}>{pos.releasedAt ? new Date(pos.releasedAt).toLocaleString('vi-VN') : 'Đang đặt'}</td>
                            </tr>
                          ))}
                        </DataTable>
                      )}
                    </div>
                  </Panel>
                )}
              </div>
            )}

            {activeTab === 'maintenance' && (
              <div className={styles.stack}>
                <div className={styles.actionRow}>
                  {(isShipManager || isOps) && selectedShip && selectedShip.status !== 'DECOMMISSIONED' && (
                    <Button
                      type="button"
                      tone="primary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setMaintScope('SHIP')
                        setMaintCabinId(cabins[0]?.id ?? '')
                        setMaintAreaId(areas[0]?.id ?? '')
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
                {maintenanceBlocks.length === 0 ? (
                  <Empty title="Chưa có lịch bảo trì nào được đăng ký cho tàu này" />
                ) : (
                  <DataTable label="Lịch bảo trì tàu, phòng và khu vực" headers={['Phạm vi', 'Đối tượng', 'Thời gian', 'Lý do', 'Trạng thái', '']}>
                    {maintenanceBlocks.map(b => {
                      const targetLabel =
                        b.scopeType === 'SHIP'
                          ? selectedShip?.name ?? 'Toàn bộ tàu'
                          : b.scopeType === 'CABIN'
                            ? cabins.find(c => c.id === b.shipCabinId)?.code ?? 'Phòng trên tàu'
                            : areas.find(a => a.id === b.shipAreaId)?.name ?? 'Khu vực trên tàu'
                      return (
                        <tr key={b.id}>
                          <td className={styles.nowrap}>
                            {b.scopeType === 'SHIP' ? 'Toàn tàu' : b.scopeType === 'CABIN' ? 'Phòng' : 'Khu vực'}
                          </td>
                          <td className={styles.nowrap}><strong>{targetLabel}</strong></td>
                          <td className={styles.nowrap}>
                            {new Date(b.startsAt).toLocaleString('vi-VN')} → {new Date(b.endsAt).toLocaleString('vi-VN')}
                          </td>
                          <td>{b.reason || '—'}</td>
                          <td className={styles.nowrap}>
                            <Badge
                              label={b.status === 'SCHEDULED' ? 'Đã lên lịch' : 'Đã hủy'}
                              tone={b.status === 'SCHEDULED' ? 'warning' : 'neutral'}
                            />
                          </td>
                          <td>
                            {(isShipManager || isOps) && b.status === 'SCHEDULED' && (
                              <Button type="button" tone="secondary" size="compact" autoWidth disabled={mutating} onClick={() => void handleCancelMaintenance(b)}>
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
          </div>
        </Panel>
        </>
      )}

      {/* Create Ship Modal */}
      {modal === 'create-ship' && (
        <Modal
          title="Tạo tàu mới"
          description="Tàu mới sẽ tự động gán cho bạn làm Quản lý tàu và tạo sẵn danh sách khu vực từ phiên bản mô hình đã chọn."
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-create-ship-form" tone="primary" autoWidth busy={mutating}>
                {mutating ? 'Đang tạo tàu…' : 'Tạo tàu'}
              </Button>
            </div>
          }
        >
          <form id="cc-create-ship-form" className={styles.formStack} onSubmit={handleCreateShip} noValidate>
            {modalError && <Notice tone="error" title="Không thể tạo tàu">{modalError}</Notice>}
            <Field htmlFor="ship-model-select" label="Mô hình tàu *">
              <select id="ship-model-select" value={shipModelVersionId} onChange={e => setShipModelVersionId(e.target.value)} disabled={mutating}>
                <option value="">Chọn mô hình khả dụng</option>
                {availableModels.filter(m => m.version).map(m => (
                  <option key={m.version!.id} value={m.version!.id}>
                    {m.name} ({m.code}) — Phiên bản {m.version!.version}
                    {m.version!.manifest.capacity ? ` · Thiết kế ${m.version!.manifest.capacity} khách` : ''}
                  </option>
                ))}
              </select>
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="ship-code" label="Mã tàu *">
                <input id="ship-code" type="text" value={shipCode} onChange={e => setShipCode(e.target.value)} disabled={mutating} />
              </Field>
              <Field htmlFor="ship-name" label="Tên tàu *">
                <input id="ship-name" type="text" value={shipName} onChange={e => setShipName(e.target.value)} disabled={mutating} />
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="ship-reg" label="Số đăng ký tàu *">
                <input id="ship-reg" type="text" value={shipRegNo} onChange={e => setShipRegNo(e.target.value)} disabled={mutating} />
              </Field>
              <Field htmlFor="ship-country" label="Quốc gia đăng ký *">
                <input id="ship-country" type="text" value={shipRegCountry} onChange={e => setShipRegCountry(e.target.value)} disabled={mutating} />
              </Field>
            </div>
            <Field htmlFor="ship-cap" label="Sức chứa khai thác (khách) *">
              <input id="ship-cap" type="number" min={1} value={shipCapacity} onChange={e => setShipCapacity(e.target.value)} disabled={mutating} />
            </Field>
            <div className={styles.stack}>
              <strong>Thông số hành trình (tùy chọn)</strong>
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--muted, #506777)' }}>
                Đơn vị kn là hải lý/giờ (0 &lt; giá trị ≤ 60 kn, tối đa 2 chữ số thập phân). Khi khai báo tốc độ phải nhập nguồn xác minh tương ứng.
              </p>
              <div className={styles.formGrid}>
                <Field htmlFor="ship-max-speed" label="Tốc độ tối đa (kn)" hint="Hải lý/giờ (kn)">
                  <input id="ship-max-speed" type="number" step="0.01" min="0.01" max="60" placeholder="Chưa cấu hình" value={shipMaxSpeed} onChange={e => setShipMaxSpeed(e.target.value)} disabled={mutating} />
                </Field>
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
          </form>
        </Modal>
      )}

      {/* Edit Ship Modal */}
      {modal === 'edit-ship' && selectedShip && (
        <Modal
          title="Chỉnh sửa thông tin tàu"
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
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
              <Button type="submit" form="cc-edit-ship-form" tone="primary" autoWidth busy={mutating} disabled={staleConflict}>Lưu thay đổi</Button>
            </div>
          }
        >
          <form id="cc-edit-ship-form" className={styles.formStack} onSubmit={handleEditShip} noValidate>
            {modalError && <Notice tone="error" title="Không thể cập nhật">{modalError}</Notice>}
            <Field htmlFor="edit-ship-name" label="Tên tàu *">
              <input id="edit-ship-name" type="text" value={shipName} onChange={e => setShipName(e.target.value)} disabled={mutating} />
            </Field>
            <Field htmlFor="edit-ship-cap" label="Sức chứa khai thác (khách) *">
              <input id="edit-ship-cap" type="number" min={1} value={shipCapacity} onChange={e => setShipCapacity(e.target.value)} disabled={mutating} />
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
                Đơn vị kn là hải lý/giờ. Bỏ trống hoặc giữ nguyên nếu không thay đổi tốc độ.
              </p>
              <div className={styles.formGrid}>
                <Field htmlFor="edit-ship-max-speed" label="Tốc độ tối đa (kn)" hint="Hải lý/giờ (kn)">
                  <input id="edit-ship-max-speed" type="number" step="0.01" min="0.01" max="60" placeholder="Chưa cấu hình" value={shipMaxSpeed} onChange={e => setShipMaxSpeed(e.target.value)} disabled={mutating} />
                </Field>
                <Field htmlFor="edit-ship-max-speed-source" label="Nguồn xác minh tốc độ tối đa">
                  <input id="edit-ship-max-speed-source" type="text" placeholder="Chưa cấu hình" value={shipMaxSpeedSource} onChange={e => setShipMaxSpeedSource(e.target.value)} disabled={mutating} />
                </Field>
              </div>
              <div className={styles.formGrid}>
                <Field htmlFor="edit-ship-cruising-speed" label="Tốc độ hành trình (kn)" hint="Không vượt quá tốc độ tối đa">
                  <input id="edit-ship-cruising-speed" type="number" step="0.01" min="0.01" max="60" placeholder="Chưa cấu hình" value={shipCruisingSpeed} onChange={e => setShipCruisingSpeed(e.target.value)} disabled={mutating} />
                </Field>
                <Field htmlFor="edit-ship-cruising-speed-source" label="Nguồn tốc độ hành trình">
                  <input id="edit-ship-cruising-speed-source" type="text" placeholder="Chưa cấu hình" value={shipCruisingSpeedSource} onChange={e => setShipCruisingSpeedSource(e.target.value)} disabled={mutating} />
                </Field>
              </div>
            </div>
          </form>
        </Modal>
      )}

      {/* OPS Planning Speed Modal */}
      {modal === 'planning-speed' && selectedShip && isOps && (
        <Modal
          title="Cập nhật tốc độ lập kế hoạch"
          description="Cập nhật tốc độ hành trình dùng để gợi ý giờ đến cho các lịch trình nháp. Không thay đổi các lịch trình đã phê duyệt."
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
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

      {/* Create Cabin Modal (SC-FE01C: Model-assisted cabin selection) */}
      {modal === 'create-cabin' && (() => {
        const manifestCabins = matchedModel?.version?.manifest?.cabins ?? []
        const modelCabinOptions: ReferencePickerOption[] = manifestCabins.map(mc => {
          const boundBy = cabins.find(c => c.modelCabinCode && c.modelCabinCode.toUpperCase() === mc.code.toUpperCase())
          return {
            id: mc.code,
            name: mc.name || mc.code,
            code: mc.code,
            meta: `Boong ${mc.deckCode}`,
            badgeLabel: boundBy ? `Đã gắn phòng ${boundBy.code}` : 'Chưa liên kết',
            badgeTone: boundBy ? 'warning' : 'success',
            disabled: Boolean(boundBy),
            disabledReason: boundBy ? `Mã mô hình này đã liên kết với phòng ${boundBy.code}.` : undefined,
          }
        })
        const chosenType = cabinTypes.find(ct => ct.id === cabinTypeId)
        return (
        <Modal
          title="Khai báo phòng mới trên tàu"
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-create-cabin-form" tone="primary" autoWidth busy={mutating}>Lưu phòng</Button>
            </div>
          }
        >
          <form id="cc-create-cabin-form" className={styles.formStack} onSubmit={handleCreateCabin} noValidate>
            {modalError && <Notice tone="error" title="Không thể thêm phòng">{modalError}</Notice>}
            {modelCabinOptions.length > 0 && (
              <ReferencePicker
                label="Chọn phòng từ mô hình 3D (gợi ý tự động boong & mã phòng)"
                searchPlaceholder="Tìm theo mã phòng mô hình hoặc boong…"
                options={modelCabinOptions}
                value={cabinModelCode}
                disabled={mutating}
                onChange={nextCode => {
                  setCabinModelCode(nextCode)
                  const matched = manifestCabins.find(m => m.code === nextCode)
                  if (matched) {
                    if (matched.deckCode) setCabinDeckCode(matched.deckCode)
                    if (!cabinCode.trim()) setCabinCode(matched.code)
                  }
                }}
              />
            )}
            <Field
              htmlFor="cabin-deck"
              label="Boong tàu *"
              hint={
                cabinModelCode && manifestCabins.some(m => m.code === cabinModelCode)
                  ? 'Boong được đồng bộ theo phòng mô hình 3D đã chọn (đổi boong sẽ bỏ liên kết mô hình cũ để tránh lệch boong).'
                  : undefined
              }
            >
              <select
                id="cabin-deck"
                value={cabinDeckCode}
                onChange={e => {
                  const nextDeck = e.target.value
                  setCabinDeckCode(nextDeck)
                  const matched = manifestCabins.find(m => m.code === cabinModelCode)
                  if (matched && matched.deckCode && matched.deckCode !== nextDeck) {
                    setCabinModelCode('')
                  }
                }}
                disabled={mutating}
              >
                {decks.map(d => <option key={d.code} value={d.code}>{d.name} ({d.code})</option>)}
              </select>
            </Field>
            <Field
              htmlFor="cabin-type"
              label="Hạng phòng *"
              hint={chosenType ? `Sức chứa quy định: ${chosenType.minOccupancy}–${chosenType.maxOccupancy} khách / phòng.` : undefined}
            >
              <select id="cabin-type" value={cabinTypeId} onChange={e => setCabinTypeId(e.target.value)} disabled={mutating}>
                {cabinTypes.map(ct => <option key={ct.id} value={ct.id}>{ct.name} ({ct.minOccupancy}–{ct.maxOccupancy} khách)</option>)}
              </select>
            </Field>
            <Field htmlFor="cabin-code" label="Mã phòng vật lý *" hint="Mã kinh doanh dùng khi mở bán và vận hành (VD: D1-101).">
              <input id="cabin-code" type="text" value={cabinCode} onChange={e => setCabinCode(e.target.value)} disabled={mutating} />
            </Field>
            {modelCabinOptions.length === 0 && (
              <Field htmlFor="cabin-model-code" label="Mã phòng trong mô hình 3D (tùy chọn)" hint="Khớp với mã phòng khai báo trong hồ sơ kỹ thuật mô hình.">
                <input id="cabin-model-code" type="text" value={cabinModelCode} onChange={e => setCabinModelCode(e.target.value)} disabled={mutating} />
              </Field>
            )}
          </form>
        </Modal>
        )
      })()}

      {/* Edit Cabin Modal (SC-FE01C: Model-assisted binding update) */}
      {modal === 'edit-cabin' && editCabinTarget && (() => {
        const manifestCabins = (matchedModel?.version?.manifest?.cabins ?? []).filter(
          mc => !editCabinTarget.deckCode || mc.deckCode === editCabinTarget.deckCode,
        )
        const modelCabinOptions: ReferencePickerOption[] = manifestCabins.map(mc => {
          const boundBy = cabins.find(
            c => c.id !== editCabinTarget.id && c.modelCabinCode && c.modelCabinCode.toUpperCase() === mc.code.toUpperCase(),
          )
          return {
            id: mc.code,
            name: mc.name || mc.code,
            code: mc.code,
            meta: `Boong ${mc.deckCode}`,
            badgeLabel: boundBy ? `Đã gắn phòng ${boundBy.code}` : mc.code === editCabinTarget.modelCabinCode ? 'Đang gắn phòng này' : 'Chưa liên kết',
            badgeTone: boundBy ? 'warning' : 'success',
            disabled: Boolean(boundBy),
            disabledReason: boundBy ? `Đang liên kết với phòng ${boundBy.code}.` : undefined,
          }
        })
        return (
        <Modal
          title={`Cập nhật phòng: ${editCabinTarget.code}`}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-edit-cabin-form" tone="primary" autoWidth busy={mutating}>Lưu thay đổi</Button>
            </div>
          }
        >
          <form id="cc-edit-cabin-form" className={styles.formStack} onSubmit={handleEditCabin} noValidate>
            {modalError && <Notice tone="error" title="Không thể cập nhật phòng">{modalError}</Notice>}
            <Field htmlFor="edit-cabin-type" label="Hạng phòng *">
              <select id="edit-cabin-type" value={cabinTypeId} onChange={e => setCabinTypeId(e.target.value)} disabled={mutating}>
                {cabinTypes.map(ct => <option key={ct.id} value={ct.id}>{ct.name} ({ct.minOccupancy}–{ct.maxOccupancy} khách)</option>)}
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
              <ReferencePicker
                label="Liên kết phòng trong mô hình 3D"
                searchPlaceholder="Tìm mã phòng mô hình…"
                options={modelCabinOptions}
                value={cabinModelCode}
                disabled={mutating}
                onChange={setCabinModelCode}
              />
            ) : (
              <Field htmlFor="edit-cabin-model-code" label="Mã phòng trong mô hình 3D">
                <input id="edit-cabin-model-code" type="text" value={cabinModelCode} onChange={e => setCabinModelCode(e.target.value)} disabled={mutating} />
              </Field>
            )}
          </form>
        </Modal>
        )
      })()}

      {/* Create Maintenance Block Modal */}
      {modal === 'create-maintenance' && (
        <Modal
          title="Tạo lịch bảo trì"
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-create-maint-form" tone="primary" autoWidth busy={mutating}>Lưu lịch bảo trì</Button>
            </div>
          }
        >
          <form id="cc-create-maint-form" className={styles.formStack} onSubmit={handleCreateMaintenance} noValidate>
            {modalError && <Notice tone="error" title="Không thể tạo lịch bảo trì">{modalError}</Notice>}
            <Field htmlFor="maint-scope" label="Phạm vi bảo trì *">
              <select id="maint-scope" value={maintScope} onChange={e => setMaintScope(e.target.value as FleetMaintenanceScope)} disabled={mutating}>
                <option value="SHIP">Toàn bộ tàu</option>
                <option value="CABIN">Phòng cụ thể</option>
                <option value="AREA">Khu vực trên tàu</option>
              </select>
            </Field>
            {maintScope === 'CABIN' && (
              <Field htmlFor="maint-cabin" label="Chọn phòng *">
                <select id="maint-cabin" value={maintCabinId} onChange={e => setMaintCabinId(e.target.value)} disabled={mutating}>
                  {cabins.map(c => <option key={c.id} value={c.id}>{c.code} ({c.cabinTypeCode})</option>)}
                </select>
              </Field>
            )}
            {maintScope === 'AREA' && (
              <Field htmlFor="maint-area" label="Chọn khu vực *">
                <select id="maint-area" value={maintAreaId} onChange={e => setMaintAreaId(e.target.value)} disabled={mutating}>
                  {areas.map(a => <option key={a.id} value={a.id}>{a.name} (Boong {a.deckCode})</option>)}
                </select>
              </Field>
            )}
            <div className={styles.formGrid}>
              <Field htmlFor="maint-start" label="Bắt đầu *">
                <input id="maint-start" type="datetime-local" value={maintStartsAt} onChange={e => setMaintStartsAt(e.target.value)} disabled={mutating} />
              </Field>
              <Field htmlFor="maint-end" label="Kết thúc *">
                <input id="maint-end" type="datetime-local" value={maintEndsAt} onChange={e => setMaintEndsAt(e.target.value)} disabled={mutating} />
              </Field>
            </div>
            <Field htmlFor="maint-reason" label="Lý do bảo trì *">
              <input id="maint-reason" type="text" value={maintReason} onChange={e => setMaintReason(e.target.value)} disabled={mutating} />
            </Field>
          </form>
        </Modal>
      )}

      {/* Edit Area Modal */}
      {modal === 'edit-area' && editAreaTarget && (
        <Modal
          title={`Cập nhật khu vực: ${editAreaTarget.name}`}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-edit-area-form" tone="primary" autoWidth busy={mutating}>Lưu</Button>
            </div>
          }
        >
          <form id="cc-edit-area-form" className={styles.formStack} onSubmit={handleEditArea} noValidate>
            {modalError && <Notice tone="error" title="Không thể cập nhật khu vực">{modalError}</Notice>}
            <Field htmlFor="area-cap" label="Sức chứa khai thác (khách)" hint="Để trống nếu không giới hạn riêng.">
              <input id="area-cap" type="number" min={1} value={areaCap} onChange={e => setAreaCap(e.target.value)} disabled={mutating} />
            </Field>
            <Field htmlFor="area-status" label="Trạng thái">
              <select id="area-status" value={areaStatus} onChange={e => setAreaStatus(e.target.value as FleetAreaStatus)} disabled={mutating}>
                <option value="ACTIVE">Đang hoạt động</option>
                <option value="INACTIVE">Tạm ngưng</option>
              </select>
            </Field>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem' }}>
              <input type="checkbox" checked={areaExclusive} onChange={e => setAreaExclusive(e.target.checked)} disabled={mutating} />
              Khu vực dùng riêng (chỉ tổ chức 1 hoạt động tại một thời điểm)
            </label>
          </form>
        </Modal>
      )}

      {/* Register Device Modal */}
      {modal === 'register-device' && (
        <Modal
          title="Đăng ký thiết bị trên tàu"
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-register-device-form" tone="primary" autoWidth busy={mutating}>Đăng ký</Button>
            </div>
          }
        >
          <form id="cc-register-device-form" className={styles.formStack} onSubmit={handleRegisterDevice} noValidate>
            {modalError && <Notice tone="error" title="Không thể đăng ký thiết bị">{modalError}</Notice>}
            <Field htmlFor="dev-code" label="Mã thiết bị *">
              <input id="dev-code" type="text" value={devCode} onChange={e => setDevCode(e.target.value)} disabled={mutating} />
            </Field>
            <Field htmlFor="dev-serial" label="Số serial *">
              <input id="dev-serial" type="text" value={devSerial} onChange={e => setDevSerial(e.target.value)} disabled={mutating} />
            </Field>
            <Field htmlFor="dev-type" label="Loại thiết bị *">
              <input id="dev-type" type="text" value={devType} onChange={e => setDevType(e.target.value)} disabled={mutating} />
            </Field>
            <Field htmlFor="dev-model" label="Dòng thiết bị">
              <input id="dev-model" type="text" value={devModel} onChange={e => setDevModel(e.target.value)} disabled={mutating} />
            </Field>
          </form>
        </Modal>
      )}

      {/* Move Device Modal */}
      {modal === 'move-device' && deviceTarget && (
        <Modal
          title={`Bố trí / Chuyển vị trí: ${deviceTarget.code}`}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-move-device-form" tone="primary" autoWidth busy={mutating}>Xác nhận bố trí</Button>
            </div>
          }
        >
          <form id="cc-move-device-form" className={styles.formStack} onSubmit={handleMoveDevice} noValidate>
            {modalError && <Notice tone="error" title="Không thể chuyển vị trí">{modalError}</Notice>}
            <Field htmlFor="move-area" label="Chọn khu vực trên tàu *">
              <select id="move-area" value={moveAreaId} onChange={e => setMoveAreaId(e.target.value)} disabled={mutating}>
                <option value="">Chọn khu vực đang hoạt động</option>
                {areas.filter(a => a.status === 'ACTIVE').map(a => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.code}) — Boong {a.deckCode}
                  </option>
                ))}
              </select>
            </Field>
          </form>
        </Modal>
      )}

      {/* Device Status Modal */}
      {modal === 'device-status' && deviceTarget && (
        <Modal
          title={`Cập nhật trạng thái thiết bị: ${deviceTarget.code}`}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-dev-status-form" tone="primary" autoWidth busy={mutating}>Lưu trạng thái</Button>
            </div>
          }
        >
          <form id="cc-dev-status-form" className={styles.formStack} onSubmit={handleDeviceStatus} noValidate>
            {modalError && <Notice tone="error" title="Không thể cập nhật trạng thái">{modalError}</Notice>}
            <Notice tone="warning" title="Lưu ý">
              Tạm ngưng hoặc thu hồi thiết bị sẽ tự động đóng vị trí bố trí hiện tại. Trạng thái Đã thu hồi không thể hoàn tác.
            </Notice>
            <Field htmlFor="dev-status-select" label="Trạng thái mới *">
              <select id="dev-status-select" value={nextDevStatus} onChange={e => setNextDevStatus(e.target.value as FleetDeviceStatus)} disabled={mutating}>
                <option value="ACTIVE">Đang hoạt động</option>
                <option value="INACTIVE">Tạm ngưng</option>
                <option value="RETIRED">Đã thu hồi</option>
              </select>
            </Field>
          </form>
        </Modal>
      )}

      {/* OPS Handoff Modal */}
      {modal === 'handoff' && selectedShip && (
        <Modal
          title={`Bàn giao quản lý tàu: ${selectedShip.name}`}
          wide
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-handoff-form" tone="primary" autoWidth busy={mutating} disabled={!handoffCandidate}>
                Xác nhận bàn giao
              </Button>
            </div>
          }
        >
          <form id="cc-handoff-form" className={styles.formStack} onSubmit={handleHandoff} noValidate>
            {modalError && <Notice tone="error" title="Không thể bàn giao">{modalError}</Notice>}
            {handoffCandidate && (
              <Notice tone="info" title="Quản lý tàu tiếp nhận">
                Đã chọn: <strong>{handoffCandidate.username}</strong>
              </Notice>
            )}
            {renderShipManagerPicker?.({
              selectedId: handoffCandidate?.id ?? null,
              onSelect: c => setHandoffCandidate(c),
            })}
            <Field htmlFor="handoff-reason" label="Lý do bàn giao *">
              <input id="handoff-reason" type="text" value={opsReason} onChange={e => setOpsReason(e.target.value)} disabled={mutating} />
            </Field>
          </form>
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
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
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
            <Field htmlFor="decom-reason" label="Lý do ngừng khai thác *">
              <input id="decom-reason" type="text" value={opsReason} onChange={e => setOpsReason(e.target.value)} disabled={mutating} />
            </Field>
          </form>
        </Modal>
      )}
    </div>
  )
}
