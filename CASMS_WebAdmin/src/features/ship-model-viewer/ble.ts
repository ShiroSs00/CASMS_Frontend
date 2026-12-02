import { apiRequest } from '@/shared/api'
import type { AssetInfo } from './model'

export type Point = { x: number; y: number; z: number }

export type Anchor = {
  anchorId: string
  shipId: string
  deckId: string
  deviceCode: string
  deviceName: string
  identifier?: string | null
  deviceType: 'BLE_RECEIVER' | 'BLE_BEACON'
  status: 'INACTIVE' | 'ACTIVE' | 'RETIRED' | string
  position: Point
  rotation?: Point | null
  txPowerDbm: number
  pathLossExponent: number
  modelUnitsPerMeter: number
  calibrated: boolean
  modelNodeKey?: string | null
  installedAt?: string | null
  installedBy?: string | null
  lastSeenAt?: string | null
  updatedAt?: string | null
}

export type DeckMapping = { modelDeckId: string; deckId: string }

export type AnchorDraft = {
  deviceName: string
  deviceType: string
  bleIdentifier: string
  deckId: string
  x: number
  y: number
  z: number
  rotationX: number
  rotationY: number
  rotationZ: number
  txPowerDbm: number
  pathLossExponent: number
  modelUnitsPerMeter: number
  modelNodeKey: string
}

export type TrackingPassenger = {
  identityId: string
  bookingPassengerId: string
  fullName: string
  tagName?: string
  status: string
  receiver: Anchor | null
  proximity: {
    status: string
    distanceMeters: number | null
    distanceClamped: boolean
    lastSeen: string | null
    modelUnitsPerMeter: number
    calibrated: boolean
  } | null
}

export type Tracking = {
  shipId: string
  cruiseId: string
  generatedAt: string
  positionKind: string
  passengers: TrackingPassenger[]
}

export type SceneMarker = { id: string; label: string; position: Point; color: string; radius?: number }

export const signalLabels: Record<string, string> = {
  LIVE: 'Có tín hiệu',
  STALE: 'Tín hiệu cũ',
  OFFLINE: 'Mất tín hiệu',
  NO_RECENT_SIGNAL: 'Chưa có tín hiệu gần đây',
}

export function bleStatusLabel(status: string): string {
  switch (status) {
    case 'ACTIVE':
      return 'Đang kích hoạt'
    case 'INACTIVE':
      return 'Chưa kích hoạt'
    case 'RETIRED':
      return 'Ngừng sử dụng'
    default:
      return status
  }
}

export function bleStatusTone(status: string): 'success' | 'warning' | 'neutral' {
  if (status === 'ACTIVE') return 'success'
  if (status === 'INACTIVE') return 'warning'
  return 'neutral'
}

export function bleDeviceTypeLabel(type: string): string {
  if (type === 'BLE_RECEIVER') return 'Bộ thu BLE'
  if (type === 'BLE_BEACON') return 'Bộ phát BLE'
  return type
}

export const bleApi = {
  activeModel: (ship: string, signal: AbortSignal) =>
    apiRequest<AssetInfo>(`/ships/${encodeURIComponent(ship)}/model`, { signal }),
  anchors: (ship: string, signal: AbortSignal) =>
    apiRequest<Anchor[]>(`/ships/${encodeURIComponent(ship)}/ble-anchors`, { signal }),
  mappings: (ship: string, model: string, signal: AbortSignal) =>
    apiRequest<DeckMapping[]>(`/ships/${encodeURIComponent(ship)}/models/${encodeURIComponent(model)}/deck-mappings`, { signal }),
  save: (ship: string, draft: AnchorDraft, id?: string) =>
    apiRequest<Anchor>(`/ships/${encodeURIComponent(ship)}/ble-anchors${id ? `/${encodeURIComponent(id)}` : ''}`, {
      method: id ? 'PATCH' : 'POST',
      body: id ? anchorUpdate(draft) : {
        ...draft,
        deviceName: draft.deviceName.trim(),
        bleIdentifier: draft.bleIdentifier.trim(),
        modelNodeKey: draft.modelNodeKey.trim(),
      },
    }),
  validate: (ship: string, id: string) =>
    apiRequest<void>(`/ships/${encodeURIComponent(ship)}/ble-anchors/${encodeURIComponent(id)}/validate`, { method: 'POST' }),
  action: (ship: string, id: string, action: 'installation-confirmation' | 'activate' | 'deactivate' | 'retire') =>
    apiRequest<Anchor>(`/ships/${encodeURIComponent(ship)}/ble-anchors/${encodeURIComponent(id)}/${action}`, { method: 'POST' }),
  remove: (ship: string, id: string) =>
    apiRequest<void>(`/ships/${encodeURIComponent(ship)}/ble-anchors/${encodeURIComponent(id)}/unused`, { method: 'DELETE' }),
  cruises: async (ship: string, signal: AbortSignal) => {
    const result = await apiRequest<{ content: Array<{ cruiseId: string; cruiseCode: string; cruiseName: string }> }>(
      '/cruise',
      { signal, query: { shipId: ship, status: 'IN_PROGRESS', size: 100 } },
    )
    return result.content
  },
  tracking: async (ship: string, cruise: string, signal: AbortSignal) => {
    const result = await apiRequest<Tracking>(`/cruises/${encodeURIComponent(cruise)}/passenger-tracking`, { signal })
    if (result.shipId !== ship || result.cruiseId !== cruise || result.positionKind !== 'RANGE_ONLY_NO_DIRECTION') {
      throw new Error('Dữ liệu tracking không khớp tàu/chuyến.')
    }
    return result
  },
}

export function anchorUpdate(draft: AnchorDraft) {
  const { deviceType, ...fields } = draft
  void deviceType
  return {
    ...fields,
    deviceName: fields.deviceName.trim(),
    bleIdentifier: fields.bleIdentifier.trim(),
    modelNodeKey: fields.modelNodeKey.trim(),
  }
}

export const ADVANCED_ANCHOR_FIELDS = new Set([
  'rotationX',
  'rotationY',
  'rotationZ',
  'txPowerDbm',
  'pathLossExponent',
  'modelUnitsPerMeter',
])

export function validateAnchor(draft: AnchorDraft): Record<string, string> {
  const errors: Record<string, string> = {}
  const name = draft.deviceName.trim()
  const bleId = draft.bleIdentifier.trim()
  const nodeKey = draft.modelNodeKey.trim()

  if (!name) errors.deviceName = 'Nhập tên thiết bị.'
  else if (name.length > 120) errors.deviceName = 'Tên thiết bị tối đa 120 ký tự.'

  if (!['BLE_RECEIVER', 'BLE_BEACON'].includes(draft.deviceType)) {
    errors.deviceType = 'Chọn loại thiết bị hợp lệ.'
  }

  if (!bleId) errors.bleIdentifier = 'Nhập định danh BLE.'
  else if (bleId.length > 150) errors.bleIdentifier = 'Định danh BLE tối đa 150 ký tự.'

  if (!draft.deckId) errors.deckId = 'Chọn boong lắp đặt.'

  if (nodeKey.length > 200) errors.modelNodeKey = 'Node tham chiếu tối đa 200 ký tự.'

  for (const key of ['x', 'y', 'z'] as const) {
    if (!Number.isFinite(draft[key]) || Math.abs(draft[key]) > 1000) {
      errors[key] = 'Tọa độ phải là số hữu hạn trong khoảng -1000 đến 1000.'
    }
  }
  for (const key of ['rotationX', 'rotationY', 'rotationZ'] as const) {
    if (!Number.isFinite(draft[key]) || Math.abs(draft[key]) > 1000) {
      errors[key] = 'Góc xoay phải là số hữu hạn trong khoảng -1000 đến 1000.'
    }
  }
  if (!Number.isFinite(draft.txPowerDbm) || draft.txPowerDbm < -100 || draft.txPowerDbm > -20) {
    errors.txPowerDbm = 'Tx power phải từ -100 đến -20 dBm.'
  }
  if (!Number.isFinite(draft.pathLossExponent) || draft.pathLossExponent < 1 || draft.pathLossExponent > 5) {
    errors.pathLossExponent = 'Hệ số suy hao phải từ 1 đến 5.'
  }
  if (!Number.isFinite(draft.modelUnitsPerMeter) || draft.modelUnitsPerMeter < 0.1 || draft.modelUnitsPerMeter > 10) {
    errors.modelUnitsPerMeter = 'Tỷ lệ model / mét phải từ 0,1 đến 10.'
  }
  return errors
}

export function liveRegion(passenger: TrackingPassenger, now = Date.now()): SceneMarker | null {
  const { receiver, proximity } = passenger
  if (
    passenger.status !== 'LIVE'
    || !receiver
    || !proximity
    || proximity.distanceMeters == null
    || !Number.isFinite(proximity.distanceMeters)
    || proximity.distanceMeters <= 0
    || !proximity.lastSeen
    || now - Date.parse(proximity.lastSeen) > 5000
    || Date.parse(proximity.lastSeen) > now + 2000
    || !Number.isFinite(proximity.modelUnitsPerMeter)
    || proximity.modelUnitsPerMeter <= 0
    || Object.values(receiver.position).some(v => !Number.isFinite(v))
  ) {
    return null
  }
  return {
    id: passenger.identityId,
    label: `≈ ${passenger.fullName}`,
    position: receiver.position,
    color: '#af6d17',
    radius: proximity.distanceMeters * proximity.modelUnitsPerMeter,
  }
}
