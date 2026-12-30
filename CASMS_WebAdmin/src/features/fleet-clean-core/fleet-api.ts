/**
 * Clean Core P02-A & P02-C Fleet API adapters & strict decoders.
 * Verified against BE FleetApi.java, FleetDtos.java, FleetModels.java, FleetShips.java,
 * FleetDevices.java, FleetLocations.java, CruiseApi.java @ 9d2cbd76 (V25 RBAC-R2).
 *
 * Pure module (zero React/DOM imports) for direct Node testability and P03 reuse.
 */

import { cleanCoreRequest } from '@/shared/api/clean-core-client'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'

export type FleetPage<T> = {
  items: readonly T[]
  total: number
  page: number
  size: number
}

export type FleetAreaType = 'SERVICE' | 'ACTIVITY_SPACE' | 'OTHER'
export type FleetAreaStatus = 'ACTIVE' | 'INACTIVE'
export type FleetShipStatus = 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE' | 'DECOMMISSIONED'
export type FleetDeviceStatus = 'ACTIVE' | 'INACTIVE' | 'RETIRED'

export type FleetModelDeck = {
  code: string
  name: string
  ordinal: number | null
}

export type FleetModelAreaManifest = {
  code: string
  deckCode: string
  name: string
  areaType: FleetAreaType
  capacity: number | null
  parentAreaCode: string | null
}

export type FleetModelCabinManifest = {
  code: string
  deckCode: string
  name: string
}

export type FleetManifestSummary = {
  schemaVersion: number | null
  manufacturer: string | null
  lengthMeters: number | null
  beamMeters: number | null
  grossTonnage: number | null
  capacity: number | null
  assetReference: string | null
  decks: readonly FleetModelDeck[]
  areas: readonly FleetModelAreaManifest[]
  cabins: readonly FleetModelCabinManifest[]
}

export type FleetStandardEligibility =
  | 'STANDARD_APPROVED'
  | 'STANDARD_DRAFT'
  | 'LEGACY_ALLOWED'
  | 'LEGACY_RESTRICTED'

export const FLEET_STANDARD_ELIGIBILITY_LABELS: Readonly<Record<FleetStandardEligibility, string>> = {
  STANDARD_APPROVED: 'Mẫu chuẩn đã duyệt',
  STANDARD_DRAFT: 'Bản nháp mẫu chuẩn',
  LEGACY_ALLOWED: 'Cho phép tạo tàu (tiêu chuẩn cũ)',
  LEGACY_RESTRICTED: 'Phiên bản cũ hạn chế',
}

export type FleetModelVersion = {
  id: string
  modelId: string
  version: number
  manifestSha256: string
  manifest: FleetManifestSummary
  binaryAssetAvailable: boolean
  standardEligibility: FleetStandardEligibility | null
}

export type FleetModel = {
  id: string
  code: string
  name: string
  status: string
  version: FleetModelVersion | null
}

export type FleetModelDetail = {
  id: string
  code: string
  name: string
  status: string
  latestVersion: FleetModelVersion | null
  versionCount: number
}

export type FleetShip = {
  id: string
  code: string
  name: string
  modelVersionId: string
  registrationNumber: string
  registrationCountry: string
  operatingCapacity: number
  status: FleetShipStatus
  revision: number
  decommissionReason: string | null
  maxSpeedKnots: number | null
  maxSpeedSource: string | null
  cruisingSpeedKnots: number | null
  cruisingSpeedSource: string | null
  maxSpeedUpdatedAt?: string | null
  maxSpeedUpdatedBy?: string | null
  cruisingSpeedUpdatedAt?: string | null
  cruisingSpeedUpdatedBy?: string | null
  cruisingSpeedUpdateReason?: string | null
}

export type FleetArea = {
  id: string
  shipId: string
  modelVersionId: string
  modelAreaId: string
  code: string
  deckCode: string
  name: string
  areaType: FleetAreaType
  operatingCapacity: number | null
  status: FleetAreaStatus
  revision: number
}

export type FleetCabinType = {
  id: string
  code: string
  name: string
  minOccupancy: number
  maxOccupancy: number
  status: string
  revision: number
}

export type FleetShipCabin = {
  id: string
  shipId: string
  modelVersionId: string
  deckCode: string
  cabinTypeId: string
  cabinTypeCode: string
  code: string
  modelCabinCode: string | null
  minOccupancy: number
  maxOccupancy: number
  status: string
  revision: number
  affectedDraftCruiseIds: readonly string[]
}

export type FleetMaintenanceScope = 'SHIP' | 'CABIN' | 'AREA'
export type FleetMaintenanceStatus = 'SCHEDULED' | 'CANCELLED'

export type FleetMaintenanceBlock = {
  id: string
  shipId: string
  scopeType: FleetMaintenanceScope
  shipCabinId: string | null
  shipAreaId: string | null
  startsAt: string
  endsAt: string
  reason: string
  status: FleetMaintenanceStatus
  revision: number
  createdBy: string | null
  createdAt: string | null
  cancelledBy: string | null
  cancelledAt: string | null
}

export type FleetAreaDetail = {
  id: string
  shipId: string
  modelVersionId: string
  modelAreaId: string
  code: string
  deckCode: string
  name: string
  areaType: FleetAreaType
  modelCapacity: number | null
  operatingCapacity: number | null
  capacitySpecified: boolean
  exclusiveOccupancy: boolean
  status: FleetAreaStatus
  revision: number
  activeOfferingPlacementCount: number
  activePosCount: number
}

export type FleetBoundArea = {
  shipAreaId: string
  modelAreaId: string
  modelAreaCode: string
  deckCode: string
  name: string
  areaType: FleetAreaType
  modelCapacity: number | null
  operatingCapacity: number | null
  exclusiveOccupancy: boolean
  status: FleetAreaStatus
}

export type FleetBoundCabin = {
  shipCabinId: string
  code: string
  modelCabinCode: string | null
  deckCode: string
  cabinTypeId: string
  cabinTypeCode: string
  minOccupancy: number
  maxOccupancy: number
  status: string
}

export type FleetMappingCompleteness = {
  deckCount: number
  areaCount: number
  modelCabinCount: number
  boundPhysicalCabinCount: number
  totalPhysicalCabinCount: number
  sceneNodeCount: number | null
  binaryAssetAvailable: boolean
}

export type FleetShipModelBinding = {
  shipId: string
  shipCode: string
  modelId: string
  modelCode: string
  modelVersionId: string
  version: number
  binaryAssetAvailable: boolean
  assetUrl: string | null
  coordinateSystem: string | null
  coordinateUnit: string | null
  modelUnitsPerMeter: number | null
  mappingCompleteness: FleetMappingCompleteness
  decks: readonly FleetModelDeck[]
  areas: readonly FleetBoundArea[]
  cabins: readonly FleetBoundCabin[]
}

export type FleetCabinTypeAvailability = {
  cabinTypeId: string
  cabinTypeCode: string
  cabinTypeName: string
  minOccupancy: number
  maxOccupancy: number
  totalCabins: number
  availableCabins: number
  unavailableCabins: number
  availableCapacity: number
}

export type FleetAreaAvailabilitySummary = {
  totalAreas: number
  activeAreas: number
  maintenanceBlockedAreas: number
  totalAreaOperatingCapacity: number
}

export type FleetShipAvailability = {
  shipId: string
  shipCode: string
  shipName: string
  shipStatus: string
  modelVersionId: string
  available: boolean
  unavailabilityReasons: readonly string[]
  modelDesignCapacity: number
  shipOperatingCapacity: number
  availableCabinCapacity: number
  feasibleGuestUpperBound: number
  cabinBreakdown: readonly FleetCabinTypeAvailability[]
  areaSummary: FleetAreaAvailabilitySummary
}

export type FleetModelCabinCandidate = {
  modelCabinCode: string
  name: string
  deckCode: string
  bound: boolean
  boundShipCabinId: string | null
  boundPhysicalCode: string | null
  boundCabinTypeId: string | null
  boundStatus: string | null
}

export type FleetDeviceTypeReference = {
  code: string
  displayName: string
  description: string | null
}

export type FleetDevice = {
  id: string
  shipId: string
  code: string
  serialNumber: string
  deviceType: string
  deviceModel: string | null
  status: FleetDeviceStatus
  revision: number
  currentPlacementId: string | null
}

export type FleetDevicePosition = {
  id: string
  deviceId: string
  shipId: string
  shipAreaId: string
  placedAt: string
  placedBy: string
  releasedAt: string | null
  releasedBy: string | null
}

export type FleetManagerAssignment = {
  id: string
  shipId: string
  managerUserId: string
  managerUsername: string | null
  assignedBy: string
  assignedAt: string
  effectiveFrom: string
  effectiveTo: string | null
  assignmentStatus: string
  reason: string | null
  endedBy: string | null
}

export type FleetPort = {
  id: string
  code: string
  name: string
  countryCode: string
  status?: 'ACTIVE' | 'RETIRED' | string
  pointKind?: 'PORT' | 'ANCHORAGE' | 'WAYPOINT' | string
  shoreAccessConfirmed?: boolean
  hasCoordinates?: boolean
  latitude?: number | null
  longitude?: number | null
}

export type FleetDestination = {
  id: string
  portId: string
  code: string
  name: string
  details: string | null
}

export type FleetOfferingSourceType = 'SHIP_INCLUDED' | 'SUPPLIER'
export type FleetPlacementStatus = 'ACTIVE' | 'RETIRED'

export type FleetOfferingLocation = {
  id: string
  offeringId: string
  offeringName: string | null
  offeringCode: string | null
  offeringSourceType: FleetOfferingSourceType | null
  shipId: string | null
  shipAreaId: string | null
  portId: string | null
  destinationId: string | null
  operatingConditions: string | null
  status: FleetPlacementStatus | null
  operationallyEligible: boolean
  availabilityMode?: FleetAvailabilityMode | null
  availabilityTimezone?: string | null
  availabilityWindows?: readonly FleetDailyAvailabilityWindow[]
  availabilityNotes?: string | null
}

export const FLEET_OFFERING_SOURCE_LABELS: Readonly<Record<FleetOfferingSourceType, string>> = {
  SHIP_INCLUDED: 'Tàu tự cung cấp',
  SUPPLIER: 'Đối tác cung ứng',
}

export const FLEET_PLACEMENT_STATUS_LABELS: Readonly<Record<FleetPlacementStatus, string>> = {
  ACTIVE: 'Đang bố trí',
  RETIRED: 'Đã ngừng bố trí',
}

export const FLEET_AREA_TYPE_LABELS: Readonly<Record<FleetAreaType, string>> = {
  SERVICE: 'Khu vực dịch vụ',
  ACTIVITY_SPACE: 'Khu vực hoạt động',
  OTHER: 'Khu vực khác',
}

export const FLEET_SHIP_STATUS_LABELS: Readonly<Record<FleetShipStatus, string>> = {
  ACTIVE: 'Đang khai thác',
  INACTIVE: 'Tạm ngưng',
  MAINTENANCE: 'Đang bảo trì',
  DECOMMISSIONED: 'Ngừng khai thác vĩnh viễn',
}

export const FLEET_DEVICE_STATUS_LABELS: Readonly<Record<FleetDeviceStatus, string>> = {
  ACTIVE: 'Đang hoạt động',
  INACTIVE: 'Tạm ngưng',
  RETIRED: 'Đã thu hồi',
}

const STRICT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function malformed(code: string, message: string): never {
  throw new CleanCoreApiError({ message, status: 502, kind: 'malformed', code })
}

function reqStr(obj: Record<string, unknown>, key: string, code: string): string {
  const v = obj[key]
  if (typeof v !== 'string' || !v.trim()) malformed(code, 'Dữ liệu phản hồi không đúng định dạng mong đợi.')
  return v.trim()
}

function optStr(obj: Record<string, unknown>, key: string): string | null {
  const v = obj[key]
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

function reqUuid(obj: Record<string, unknown>, key: string, code: string): string {
  const v = reqStr(obj, key, code)
  if (!STRICT_UUID.test(v)) malformed(code, 'Mã định danh trả về không hợp lệ.')
  return v
}

function optUuid(obj: Record<string, unknown>, key: string, code: string): string | null {
  const v = obj[key]
  if (v === null || v === undefined) return null
  if (typeof v !== 'string' || !STRICT_UUID.test(v)) malformed(code, 'Mã định danh liên kết không hợp lệ.')
  return v
}

function reqNum(obj: Record<string, unknown>, key: string, code: string): number {
  const v = obj[key]
  if (typeof v !== 'number' || !Number.isFinite(v)) malformed(code, 'Giá trị số trả về không hợp lệ.')
  return v
}

function optNum(obj: Record<string, unknown>, key: string): number | null {
  const v = obj[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function decodePage<T>(raw: unknown, itemDecoder: (item: unknown) => T, code: string): FleetPage<T> {
  if (!isRecord(raw) || !Array.isArray(raw.items)) malformed(code, 'Danh sách dữ liệu trả về không đúng cấu trúc.')
  return {
    items: raw.items.map(itemDecoder),
    total: reqNum(raw, 'total', `${code}_TOTAL`),
    page: reqNum(raw, 'page', `${code}_PAGE`),
    size: reqNum(raw, 'size', `${code}_SIZE`),
  }
}

export function decodeManifestSummary(raw: unknown): FleetManifestSummary {
  if (!isRecord(raw)) {
    return {
      schemaVersion: null,
      manufacturer: null,
      lengthMeters: null,
      beamMeters: null,
      grossTonnage: null,
      capacity: null,
      assetReference: null,
      decks: [],
      areas: [],
      cabins: [],
    }
  }
  const decks: FleetModelDeck[] = Array.isArray(raw.decks)
    ? raw.decks.filter(isRecord).map(d => ({
        code: typeof d.code === 'string' ? d.code : '',
        name: typeof d.name === 'string' ? d.name : '',
        ordinal: optNum(d, 'ordinal'),
      }))
    : []
  const areas: FleetModelAreaManifest[] = Array.isArray(raw.areas)
    ? raw.areas.filter(isRecord).map(a => ({
        code: typeof a.code === 'string' ? a.code : '',
        deckCode: typeof a.deckCode === 'string' ? a.deckCode : '',
        name: typeof a.name === 'string' ? a.name : '',
        areaType: (a.areaType === 'SERVICE' || a.areaType === 'ACTIVITY_SPACE' ? a.areaType : 'OTHER') as FleetAreaType,
        capacity: optNum(a, 'capacity'),
        parentAreaCode: optStr(a, 'parentAreaCode'),
      }))
    : []
  const cabins: FleetModelCabinManifest[] = Array.isArray(raw.cabins)
    ? raw.cabins.filter(isRecord).map(c => ({
        code: typeof c.code === 'string' ? c.code : '',
        deckCode: typeof c.deckCode === 'string' ? c.deckCode : '',
        name: typeof c.name === 'string' ? c.name : '',
      }))
    : []
  return {
    schemaVersion: optNum(raw, 'schemaVersion'),
    manufacturer: optStr(raw, 'manufacturer'),
    lengthMeters: optNum(raw, 'lengthMeters'),
    beamMeters: optNum(raw, 'beamMeters'),
    grossTonnage: optNum(raw, 'grossTonnage'),
    capacity: optNum(raw, 'capacity'),
    assetReference: optStr(raw, 'assetReference'),
    decks,
    areas,
    cabins,
  }
}

const VALID_STANDARD_ELIGIBILITIES = new Set<string>([
  'STANDARD_APPROVED',
  'STANDARD_DRAFT',
  'LEGACY_ALLOWED',
  'LEGACY_RESTRICTED',
])

export function decodeModelVersion(raw: unknown): FleetModelVersion {
  if (!isRecord(raw)) malformed('INVALID_MODEL_VERSION', 'Dữ liệu phiên bản mô hình không hợp lệ.')
  const rawElig = optStr(raw, 'standardEligibility')
  const standardEligibility = rawElig && VALID_STANDARD_ELIGIBILITIES.has(rawElig)
    ? (rawElig as FleetStandardEligibility)
    : null
  return {
    id: reqUuid(raw, 'id', 'INVALID_MODEL_VERSION_ID'),
    modelId: reqUuid(raw, 'modelId', 'INVALID_MODEL_ID'),
    version: reqNum(raw, 'version', 'INVALID_MODEL_VERSION_NUM'),
    manifestSha256: optStr(raw, 'manifestSha256') ?? '',
    manifest: decodeManifestSummary(raw.manifest),
    binaryAssetAvailable: Boolean(raw.binaryAssetAvailable),
    standardEligibility,
  }
}

export function decodeModel(raw: unknown): FleetModel {
  if (!isRecord(raw)) malformed('INVALID_MODEL', 'Dữ liệu mô hình tàu không hợp lệ.')
  const id = reqUuid(raw, 'id', 'INVALID_MODEL_ID')
  const version = raw.version ? decodeModelVersion(raw.version) : null
  if (version && version.modelId !== id) {
    malformed('MODEL_VERSION_MISMATCH', 'Phiên bản mô hình không khớp với mã định danh mô hình.')
  }
  return {
    id,
    code: reqStr(raw, 'code', 'INVALID_MODEL_CODE'),
    name: reqStr(raw, 'name', 'INVALID_MODEL_NAME'),
    status: reqStr(raw, 'status', 'INVALID_MODEL_STATUS'),
    version,
  }
}

export function decodeModelDetail(raw: unknown): FleetModelDetail {
  if (!isRecord(raw)) malformed('INVALID_MODEL_DETAIL', 'Dữ liệu chi tiết mô hình tàu không hợp lệ.')
  const id = reqUuid(raw, 'id', 'INVALID_MODEL_ID')
  const latestVersion = raw.latestVersion ? decodeModelVersion(raw.latestVersion) : null
  if (latestVersion && latestVersion.modelId !== id) {
    malformed('MODEL_VERSION_MISMATCH', 'Phiên bản hiện hành không khớp với mô hình đang xem.')
  }
  const rawCount = raw.versionCount
  const versionCount =
    typeof rawCount === 'number' && Number.isInteger(rawCount) && rawCount >= 0
      ? rawCount
      : latestVersion
        ? 1
        : 0
  return {
    id,
    code: reqStr(raw, 'code', 'INVALID_MODEL_CODE'),
    name: reqStr(raw, 'name', 'INVALID_MODEL_NAME'),
    status: reqStr(raw, 'status', 'INVALID_MODEL_STATUS'),
    latestVersion,
    versionCount,
  }
}

export function decodeShip(raw: unknown): FleetShip {
  if (!isRecord(raw)) malformed('INVALID_SHIP', 'Dữ liệu tàu không hợp lệ.')
  const status = reqStr(raw, 'status', 'INVALID_SHIP_STATUS') as FleetShipStatus
  return {
    id: reqUuid(raw, 'id', 'INVALID_SHIP_ID'),
    code: reqStr(raw, 'code', 'INVALID_SHIP_CODE'),
    name: reqStr(raw, 'name', 'INVALID_SHIP_NAME'),
    modelVersionId: reqUuid(raw, 'modelVersionId', 'INVALID_SHIP_MODEL_VERSION_ID'),
    registrationNumber: reqStr(raw, 'registrationNumber', 'INVALID_SHIP_REG_NO'),
    registrationCountry: reqStr(raw, 'registrationCountry', 'INVALID_SHIP_REG_COUNTRY'),
    operatingCapacity: reqNum(raw, 'operatingCapacity', 'INVALID_SHIP_CAPACITY'),
    status,
    revision: reqNum(raw, 'revision', 'INVALID_SHIP_REVISION'),
    decommissionReason: optStr(raw, 'decommissionReason'),
    maxSpeedKnots: optNum(raw, 'maxSpeedKnots'),
    maxSpeedSource: optStr(raw, 'maxSpeedSource'),
    cruisingSpeedKnots: optNum(raw, 'cruisingSpeedKnots'),
    cruisingSpeedSource: optStr(raw, 'cruisingSpeedSource'),
    maxSpeedUpdatedAt: optStr(raw, 'maxSpeedVerifiedAt') ?? optStr(raw, 'maxSpeedUpdatedAt'),
    maxSpeedUpdatedBy: optStr(raw, 'maxSpeedUpdatedBy'),
    cruisingSpeedUpdatedAt: optStr(raw, 'cruisingSpeedVerifiedAt') ?? optStr(raw, 'cruisingSpeedUpdatedAt'),
    cruisingSpeedUpdatedBy: optStr(raw, 'cruisingSpeedUpdatedBy'),
    cruisingSpeedUpdateReason: optStr(raw, 'cruisingSpeedUpdateReason'),
  }
}

export function decodeArea(raw: unknown): FleetArea {
  if (!isRecord(raw)) malformed('INVALID_AREA', 'Dữ liệu khu vực trên tàu không hợp lệ.')
  return {
    id: reqUuid(raw, 'id', 'INVALID_AREA_ID'),
    shipId: reqUuid(raw, 'shipId', 'INVALID_AREA_SHIP_ID'),
    modelVersionId: reqUuid(raw, 'modelVersionId', 'INVALID_AREA_MV_ID'),
    modelAreaId: reqUuid(raw, 'modelAreaId', 'INVALID_AREA_MA_ID'),
    code: reqStr(raw, 'code', 'INVALID_AREA_CODE'),
    deckCode: reqStr(raw, 'deckCode', 'INVALID_AREA_DECK'),
    name: reqStr(raw, 'name', 'INVALID_AREA_NAME'),
    areaType: reqStr(raw, 'areaType', 'INVALID_AREA_TYPE') as FleetAreaType,
    operatingCapacity: optNum(raw, 'operatingCapacity'),
    status: reqStr(raw, 'status', 'INVALID_AREA_STATUS') as FleetAreaStatus,
    revision: reqNum(raw, 'revision', 'INVALID_AREA_REVISION'),
  }
}

export function decodeCabinType(raw: unknown): FleetCabinType {
  if (!isRecord(raw)) malformed('INVALID_CABIN_TYPE', 'Dữ liệu hạng phòng không hợp lệ.')
  return {
    id: reqUuid(raw, 'id', 'INVALID_CABIN_TYPE_ID'),
    code: reqStr(raw, 'code', 'INVALID_CABIN_TYPE_CODE'),
    name: reqStr(raw, 'name', 'INVALID_CABIN_TYPE_NAME'),
    minOccupancy: reqNum(raw, 'minOccupancy', 'INVALID_CABIN_MIN'),
    maxOccupancy: reqNum(raw, 'maxOccupancy', 'INVALID_CABIN_MAX'),
    status: reqStr(raw, 'status', 'INVALID_CABIN_TYPE_STATUS'),
    revision: reqNum(raw, 'revision', 'INVALID_CABIN_TYPE_REV'),
  }
}

export function decodeShipCabin(raw: unknown): FleetShipCabin {
  if (!isRecord(raw)) malformed('INVALID_SHIP_CABIN', 'Dữ liệu phòng trên tàu không hợp lệ.')
  const affectedRaw = Array.isArray(raw.affectedDraftCruiseIds) ? raw.affectedDraftCruiseIds : []
  return {
    id: reqUuid(raw, 'id', 'INVALID_SHIP_CABIN_ID'),
    shipId: reqUuid(raw, 'shipId', 'INVALID_SHIP_CABIN_SHIP_ID'),
    modelVersionId: reqUuid(raw, 'modelVersionId', 'INVALID_SHIP_CABIN_MV_ID'),
    deckCode: reqStr(raw, 'deckCode', 'INVALID_SHIP_CABIN_DECK'),
    cabinTypeId: reqUuid(raw, 'cabinTypeId', 'INVALID_SHIP_CABIN_TYPE_ID'),
    cabinTypeCode: reqStr(raw, 'cabinTypeCode', 'INVALID_SHIP_CABIN_TYPE_CODE'),
    code: reqStr(raw, 'code', 'INVALID_SHIP_CABIN_CODE'),
    modelCabinCode: optStr(raw, 'modelCabinCode'),
    minOccupancy: reqNum(raw, 'minOccupancy', 'INVALID_SHIP_CABIN_MIN'),
    maxOccupancy: reqNum(raw, 'maxOccupancy', 'INVALID_SHIP_CABIN_MAX'),
    status: reqStr(raw, 'status', 'INVALID_SHIP_CABIN_STATUS'),
    revision: reqNum(raw, 'revision', 'INVALID_SHIP_CABIN_REV'),
    affectedDraftCruiseIds: affectedRaw.filter((x): x is string => typeof x === 'string'),
  }
}

export function decodeAreaDetail(raw: unknown): FleetAreaDetail {
  if (!isRecord(raw)) malformed('INVALID_AREA_DETAIL', 'Chi tiết khu vực không hợp lệ.')
  return {
    id: reqUuid(raw, 'id', 'INVALID_AREA_ID'),
    shipId: reqUuid(raw, 'shipId', 'INVALID_AREA_SHIP_ID'),
    modelVersionId: reqUuid(raw, 'modelVersionId', 'INVALID_AREA_MV_ID'),
    modelAreaId: reqUuid(raw, 'modelAreaId', 'INVALID_AREA_MODEL_AREA_ID'),
    code: reqStr(raw, 'code', 'INVALID_AREA_CODE'),
    deckCode: reqStr(raw, 'deckCode', 'INVALID_AREA_DECK'),
    name: reqStr(raw, 'name', 'INVALID_AREA_NAME'),
    areaType: reqStr(raw, 'areaType', 'INVALID_AREA_TYPE') as FleetAreaType,
    modelCapacity: optNum(raw, 'modelCapacity'),
    operatingCapacity: optNum(raw, 'operatingCapacity'),
    capacitySpecified: Boolean(raw.capacitySpecified),
    exclusiveOccupancy: Boolean(raw.exclusiveOccupancy),
    status: reqStr(raw, 'status', 'INVALID_AREA_STATUS') as FleetAreaStatus,
    revision: reqNum(raw, 'revision', 'INVALID_AREA_REV'),
    activeOfferingPlacementCount: optNum(raw, 'activeOfferingPlacementCount') ?? 0,
    activePosCount: optNum(raw, 'activePosCount') ?? 0,
  }
}

export function decodeMaintenanceBlock(raw: unknown): FleetMaintenanceBlock {
  if (!isRecord(raw)) malformed('INVALID_MAINTENANCE_BLOCK', 'Dữ liệu lịch bảo trì không hợp lệ.')
  return {
    id: reqUuid(raw, 'id', 'INVALID_MAINT_ID'),
    shipId: reqUuid(raw, 'shipId', 'INVALID_MAINT_SHIP_ID'),
    scopeType: reqStr(raw, 'scopeType', 'INVALID_MAINT_SCOPE') as FleetMaintenanceScope,
    shipCabinId: optUuid(raw, 'shipCabinId', 'INVALID_MAINT_CABIN_ID'),
    shipAreaId: optUuid(raw, 'shipAreaId', 'INVALID_MAINT_AREA_ID'),
    startsAt: reqStr(raw, 'startsAt', 'INVALID_MAINT_START'),
    endsAt: reqStr(raw, 'endsAt', 'INVALID_MAINT_END'),
    reason: optStr(raw, 'reason') ?? '',
    status: reqStr(raw, 'status', 'INVALID_MAINT_STATUS') as FleetMaintenanceStatus,
    revision: reqNum(raw, 'revision', 'INVALID_MAINT_REV'),
    createdBy: optUuid(raw, 'createdBy', 'INVALID_MAINT_CREATED_BY'),
    createdAt: optStr(raw, 'createdAt'),
    cancelledBy: optUuid(raw, 'cancelledBy', 'INVALID_MAINT_CANCELLED_BY'),
    cancelledAt: optStr(raw, 'cancelledAt'),
  }
}

export function decodeShipModelBinding(raw: unknown): FleetShipModelBinding {
  if (!isRecord(raw)) malformed('INVALID_MODEL_BINDING', 'Dữ liệu liên kết mô hình tàu không hợp lệ.')
  const mc = isRecord(raw.mappingCompleteness) ? raw.mappingCompleteness : {}
  const decks = Array.isArray(raw.decks)
    ? raw.decks.filter(isRecord).map(d => ({
        code: typeof d.code === 'string' ? d.code : '',
        name: typeof d.name === 'string' ? d.name : '',
        ordinal: optNum(d, 'ordinal'),
      }))
    : []
  const areas = Array.isArray(raw.areas)
    ? raw.areas.filter(isRecord).map(a => ({
        shipAreaId: typeof a.shipAreaId === 'string' ? a.shipAreaId : '',
        modelAreaId: typeof a.modelAreaId === 'string' ? a.modelAreaId : '',
        modelAreaCode: typeof a.modelAreaCode === 'string' ? a.modelAreaCode : '',
        deckCode: typeof a.deckCode === 'string' ? a.deckCode : '',
        name: typeof a.name === 'string' ? a.name : '',
        areaType: (typeof a.areaType === 'string' ? a.areaType : 'OTHER') as FleetAreaType,
        modelCapacity: optNum(a, 'modelCapacity'),
        operatingCapacity: optNum(a, 'operatingCapacity'),
        exclusiveOccupancy: Boolean(a.exclusiveOccupancy),
        status: (typeof a.status === 'string' ? a.status : 'ACTIVE') as FleetAreaStatus,
      }))
    : []
  const cabins = Array.isArray(raw.cabins)
    ? raw.cabins.filter(isRecord).map(c => ({
        shipCabinId: typeof c.shipCabinId === 'string' ? c.shipCabinId : '',
        code: typeof c.code === 'string' ? c.code : '',
        modelCabinCode: optStr(c, 'modelCabinCode'),
        deckCode: typeof c.deckCode === 'string' ? c.deckCode : '',
        cabinTypeId: typeof c.cabinTypeId === 'string' ? c.cabinTypeId : '',
        cabinTypeCode: typeof c.cabinTypeCode === 'string' ? c.cabinTypeCode : '',
        minOccupancy: optNum(c, 'minOccupancy') ?? 1,
        maxOccupancy: optNum(c, 'maxOccupancy') ?? 1,
        status: typeof c.status === 'string' ? c.status : 'ACTIVE',
      }))
    : []
  return {
    shipId: reqUuid(raw, 'shipId', 'INVALID_BINDING_SHIP_ID'),
    shipCode: reqStr(raw, 'shipCode', 'INVALID_BINDING_SHIP_CODE'),
    modelId: reqUuid(raw, 'modelId', 'INVALID_BINDING_MODEL_ID'),
    modelCode: reqStr(raw, 'modelCode', 'INVALID_BINDING_MODEL_CODE'),
    modelVersionId: reqUuid(raw, 'modelVersionId', 'INVALID_BINDING_MV_ID'),
    version: optNum(raw, 'version') ?? 1,
    binaryAssetAvailable: Boolean(raw.binaryAssetAvailable),
    assetUrl: optStr(raw, 'assetUrl'),
    coordinateSystem: optStr(raw, 'coordinateSystem'),
    coordinateUnit: optStr(raw, 'coordinateUnit'),
    modelUnitsPerMeter: optNum(raw, 'modelUnitsPerMeter'),
    mappingCompleteness: {
      deckCount: optNum(mc, 'deckCount') ?? decks.length,
      areaCount: optNum(mc, 'areaCount') ?? areas.length,
      modelCabinCount: optNum(mc, 'modelCabinCount') ?? 0,
      boundPhysicalCabinCount: optNum(mc, 'boundPhysicalCabinCount') ?? 0,
      totalPhysicalCabinCount: optNum(mc, 'totalPhysicalCabinCount') ?? cabins.length,
      sceneNodeCount: optNum(mc, 'sceneNodeCount'),
      binaryAssetAvailable: Boolean(mc.binaryAssetAvailable ?? raw.binaryAssetAvailable),
    },
    decks,
    areas,
    cabins,
  }
}

export function decodeShipAvailability(raw: unknown): FleetShipAvailability {
  if (!isRecord(raw)) malformed('INVALID_SHIP_AVAILABILITY', 'Dữ liệu khả dụng tàu không hợp lệ.')
  const reasons = Array.isArray(raw.unavailabilityReasons)
    ? raw.unavailabilityReasons.filter((x): x is string => typeof x === 'string')
    : []
  const cabinBreakdown = Array.isArray(raw.cabinBreakdown)
    ? raw.cabinBreakdown.filter(isRecord).map(c => ({
        cabinTypeId: reqUuid(c, 'cabinTypeId', 'INVALID_AVAIL_CT_ID'),
        cabinTypeCode: reqStr(c, 'cabinTypeCode', 'INVALID_AVAIL_CT_CODE'),
        cabinTypeName: reqStr(c, 'cabinTypeName', 'INVALID_AVAIL_CT_NAME'),
        minOccupancy: reqNum(c, 'minOccupancy', 'INVALID_AVAIL_CT_MIN'),
        maxOccupancy: reqNum(c, 'maxOccupancy', 'INVALID_AVAIL_CT_MAX'),
        totalCabins: reqNum(c, 'totalCabins', 'INVALID_AVAIL_CT_TOTAL'),
        availableCabins: reqNum(c, 'availableCabins', 'INVALID_AVAIL_CT_AVAIL'),
        unavailableCabins: reqNum(c, 'unavailableCabins', 'INVALID_AVAIL_CT_UNAVAIL'),
        availableCapacity: reqNum(c, 'availableCapacity', 'INVALID_AVAIL_CT_CAP'),
      }))
    : []
  const as = isRecord(raw.areaSummary) ? raw.areaSummary : {}
  return {
    shipId: reqUuid(raw, 'shipId', 'INVALID_AVAIL_SHIP_ID'),
    shipCode: reqStr(raw, 'shipCode', 'INVALID_AVAIL_SHIP_CODE'),
    shipName: reqStr(raw, 'shipName', 'INVALID_AVAIL_SHIP_NAME'),
    shipStatus: reqStr(raw, 'shipStatus', 'INVALID_AVAIL_SHIP_STATUS'),
    modelVersionId: reqUuid(raw, 'modelVersionId', 'INVALID_AVAIL_MV_ID'),
    available: Boolean(raw.available),
    unavailabilityReasons: reasons,
    modelDesignCapacity: optNum(raw, 'modelDesignCapacity') ?? 0,
    shipOperatingCapacity: optNum(raw, 'shipOperatingCapacity') ?? 0,
    availableCabinCapacity: optNum(raw, 'availableCabinCapacity') ?? 0,
    feasibleGuestUpperBound: optNum(raw, 'feasibleGuestUpperBound') ?? 0,
    cabinBreakdown,
    areaSummary: {
      totalAreas: optNum(as, 'totalAreas') ?? 0,
      activeAreas: optNum(as, 'activeAreas') ?? 0,
      maintenanceBlockedAreas: optNum(as, 'maintenanceBlockedAreas') ?? 0,
      totalAreaOperatingCapacity: optNum(as, 'totalAreaOperatingCapacity') ?? 0,
    },
  }
}

export function decodeDevice(raw: unknown): FleetDevice {
  if (!isRecord(raw)) malformed('INVALID_DEVICE', 'Dữ liệu thiết bị không hợp lệ.')
  return {
    id: reqUuid(raw, 'id', 'INVALID_DEVICE_ID'),
    shipId: reqUuid(raw, 'shipId', 'INVALID_DEVICE_SHIP_ID'),
    code: reqStr(raw, 'code', 'INVALID_DEVICE_CODE'),
    serialNumber: reqStr(raw, 'serialNumber', 'INVALID_DEVICE_SERIAL'),
    deviceType: reqStr(raw, 'deviceType', 'INVALID_DEVICE_TYPE'),
    deviceModel: optStr(raw, 'deviceModel'),
    status: reqStr(raw, 'status', 'INVALID_DEVICE_STATUS') as FleetDeviceStatus,
    revision: reqNum(raw, 'revision', 'INVALID_DEVICE_REV'),
    currentPlacementId: optUuid(raw, 'currentPlacementId', 'INVALID_DEVICE_PLACEMENT_ID'),
  }
}

export function decodeDevicePosition(raw: unknown): FleetDevicePosition {
  if (!isRecord(raw)) malformed('INVALID_POSITION', 'Dữ liệu vị trí thiết bị không hợp lệ.')
  return {
    id: reqUuid(raw, 'id', 'INVALID_POSITION_ID'),
    deviceId: reqUuid(raw, 'deviceId', 'INVALID_POSITION_DEVICE_ID'),
    shipId: reqUuid(raw, 'shipId', 'INVALID_POSITION_SHIP_ID'),
    shipAreaId: reqUuid(raw, 'shipAreaId', 'INVALID_POSITION_AREA_ID'),
    placedAt: reqStr(raw, 'placedAt', 'INVALID_POSITION_PLACED_AT'),
    placedBy: reqUuid(raw, 'placedBy', 'INVALID_POSITION_PLACED_BY'),
    releasedAt: optStr(raw, 'releasedAt'),
    releasedBy: optUuid(raw, 'releasedBy', 'INVALID_POSITION_RELEASED_BY'),
  }
}

export function decodeManagerAssignment(raw: unknown): FleetManagerAssignment {
  if (!isRecord(raw)) malformed('INVALID_ASSIGNMENT', 'Dữ liệu lịch sử phụ trách tàu không hợp lệ.')
  return {
    id: reqUuid(raw, 'id', 'INVALID_ASSIGNMENT_ID'),
    shipId: reqUuid(raw, 'shipId', 'INVALID_ASSIGNMENT_SHIP_ID'),
    managerUserId: reqUuid(raw, 'managerUserId', 'INVALID_ASSIGNMENT_MANAGER_ID'),
    managerUsername: optStr(raw, 'managerUsername') ?? optStr(raw, 'username'),
    assignedBy: reqUuid(raw, 'assignedBy', 'INVALID_ASSIGNMENT_BY'),
    assignedAt: reqStr(raw, 'assignedAt', 'INVALID_ASSIGNMENT_AT'),
    effectiveFrom: reqStr(raw, 'effectiveFrom', 'INVALID_ASSIGNMENT_FROM'),
    effectiveTo: optStr(raw, 'effectiveTo'),
    assignmentStatus: reqStr(raw, 'assignmentStatus', 'INVALID_ASSIGNMENT_STATUS'),
    reason: optStr(raw, 'reason'),
    endedBy: optUuid(raw, 'endedBy', 'INVALID_ASSIGNMENT_ENDED_BY'),
  }
}

export function decodePort(raw: unknown): FleetPort {
  if (!isRecord(raw)) malformed('INVALID_PORT', 'Dữ liệu cảng không hợp lệ.')
  const status = optStr(raw, 'status')
  const pointKind = optStr(raw, 'pointKind')
  const latitude = optNum(raw, 'latitude')
  const longitude = optNum(raw, 'longitude')
  const hasCoordinates =
    typeof raw.hasCoordinates === 'boolean'
      ? raw.hasCoordinates
      : latitude !== null && longitude !== null
        ? true
        : undefined
  return {
    id: reqUuid(raw, 'id', 'INVALID_PORT_ID'),
    code: reqStr(raw, 'code', 'INVALID_PORT_CODE'),
    name: reqStr(raw, 'name', 'INVALID_PORT_NAME'),
    countryCode: reqStr(raw, 'countryCode', 'INVALID_PORT_COUNTRY'),
    ...(status ? { status } : {}),
    ...(pointKind ? { pointKind } : {}),
    ...(typeof raw.shoreAccessConfirmed === 'boolean' ? { shoreAccessConfirmed: raw.shoreAccessConfirmed } : {}),
    ...(typeof hasCoordinates === 'boolean' ? { hasCoordinates } : {}),
    ...(raw.latitude !== undefined ? { latitude } : {}),
    ...(raw.longitude !== undefined ? { longitude } : {}),
  }
}

export function decodeDestination(raw: unknown): FleetDestination {
  if (!isRecord(raw)) malformed('INVALID_DESTINATION', 'Dữ liệu điểm đến không hợp lệ.')
  return {
    id: reqUuid(raw, 'id', 'INVALID_DESTINATION_ID'),
    portId: reqUuid(raw, 'portId', 'INVALID_DESTINATION_PORT_ID'),
    code: reqStr(raw, 'code', 'INVALID_DESTINATION_CODE'),
    name: reqStr(raw, 'name', 'INVALID_DESTINATION_NAME'),
    details: optStr(raw, 'details'),
  }
}

function decodeOptionalStrictStr(
  obj: Record<string, unknown>,
  key: string,
  code: string,
): string | null {
  const v = obj[key]
  if (v === null || v === undefined) return null
  if (typeof v !== 'string') malformed(code, 'Dữ liệu văn bản không đúng định dạng.')
  const trimmed = v.trim()
  return trimmed.length > 0 ? trimmed : null
}

function decodeOptionalOfferingSourceType(
  obj: Record<string, unknown>,
): FleetOfferingSourceType | null {
  const v = obj.offeringSourceType
  if (v === null || v === undefined) return null
  if (v === 'SHIP_INCLUDED' || v === 'SUPPLIER') return v
  malformed('INVALID_PLACEMENT_SOURCE_TYPE', 'Nguồn cung ứng của vị trí bố trí không hợp lệ.')
}

function decodeOptionalPlacementStatus(
  obj: Record<string, unknown>,
): FleetPlacementStatus | null {
  const v = obj.status
  if (v === null || v === undefined) return null
  if (v === 'ACTIVE' || v === 'RETIRED') return v
  malformed('INVALID_PLACEMENT_STATUS', 'Trạng thái vị trí bố trí không hợp lệ.')
}

export function decodeOfferingLocation(raw: unknown): FleetOfferingLocation {
  if (!isRecord(raw)) malformed('INVALID_LOCATION', 'Dữ liệu bố trí dịch vụ không hợp lệ.')
  if (typeof raw.operationallyEligible !== 'boolean') {
    malformed('INVALID_PLACEMENT_ELIGIBILITY', 'Trạng thái khả dụng vận hành của vị trí bố trí không hợp lệ.')
  }
  const rawAvailMode = optStr(raw, 'availabilityMode')
  const availabilityMode: FleetAvailabilityMode | null =
    rawAvailMode === 'UNCONFIGURED' || rawAvailMode === 'FULL_VOYAGE' || rawAvailMode === 'FIXED_DAILY_WINDOWS'
      ? rawAvailMode
      : null
  const rawAvailWindows = Array.isArray(raw.availabilityWindows)
    ? raw.availabilityWindows
        .filter((w): w is Record<string, unknown> => isRecord(w) && typeof w.startTime === 'string' && typeof w.endTime === 'string')
        .map(w => ({ startTime: String(w.startTime), endTime: String(w.endTime) }))
    : undefined
  return {
    id: reqUuid(raw, 'id', 'INVALID_LOCATION_ID'),
    offeringId: reqUuid(raw, 'offeringId', 'INVALID_LOCATION_OFFERING_ID'),
    offeringName: decodeOptionalStrictStr(raw, 'offeringName', 'INVALID_PLACEMENT_OFFERING_NAME'),
    offeringCode: decodeOptionalStrictStr(raw, 'offeringCode', 'INVALID_PLACEMENT_OFFERING_CODE'),
    offeringSourceType: decodeOptionalOfferingSourceType(raw),
    shipId: optUuid(raw, 'shipId', 'INVALID_LOCATION_SHIP_ID'),
    shipAreaId: optUuid(raw, 'shipAreaId', 'INVALID_LOCATION_AREA_ID'),
    portId: optUuid(raw, 'portId', 'INVALID_LOCATION_PORT_ID'),
    destinationId: optUuid(raw, 'destinationId', 'INVALID_LOCATION_DEST_ID'),
    operatingConditions: optStr(raw, 'operatingConditions'),
    status: decodeOptionalPlacementStatus(raw),
    operationallyEligible: raw.operationallyEligible,
    ...(availabilityMode !== null ? { availabilityMode } : {}),
    ...(optStr(raw, 'availabilityTimezone') !== null ? { availabilityTimezone: optStr(raw, 'availabilityTimezone') } : {}),
    ...(rawAvailWindows !== undefined ? { availabilityWindows: rawAvailWindows } : {}),
    ...(optStr(raw, 'availabilityNotes') !== null ? { availabilityNotes: optStr(raw, 'availabilityNotes') } : {}),
  }
}

// --- A1: Ship Models & Versions ---

export function listShipModels(params: { q?: string; page?: number; size?: number; signal?: AbortSignal; fetchImpl?: typeof fetch } = {}) {
  const query: Record<string, string | number | undefined> = { page: params.page ?? 0, size: params.size ?? 20 }
  if (params.q?.trim()) query.q = params.q.trim()
  return cleanCoreRequest({
    method: 'GET',
    path: '/ship-models',
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => decodePage(raw, decodeModel, 'INVALID_MODEL_PAGE'),
    fetchImpl: params.fetchImpl,
  })
}

export function getShipModelDetail(params: { modelId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ship-models/${params.modelId}`,
    auth: 'required',
    signal: params.signal,
    decode: raw => decodeModelDetail(raw),
    fetchImpl: params.fetchImpl,
  })
}

const VERCEL_PROXY_SAFE_UPLOAD_BYTES = 4 * 1024 * 1024

function resolveDirectModelUploadOrigin(file: File | Blob, fetchImpl?: typeof fetch): string | undefined {
  if (fetchImpl) return undefined
  if (file.size <= VERCEL_PROXY_SAFE_UPLOAD_BYTES) return undefined
  if (typeof window === 'undefined') return undefined
  // Vercel rewrite proxy caps request payloads around 4.5 MB; bypass proxy via CORS-approved origin for >4 MB 3D ZIP bundles.
  if (window.location.origin === 'https://adminocevie.vercel.app') {
    return 'https://fcraft.io.vn'
  }
  return undefined
}

export function importShipModelBundle(params: { code: string; name: string; file: File | Blob; fileName?: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  const form = new FormData()
  form.append('code', params.code.trim())
  form.append('name', params.name.trim())
  form.append('file', params.file, params.fileName ?? (params.file instanceof File ? params.file.name : 'model-bundle.zip'))
  return cleanCoreRequest({
    method: 'POST',
    path: '/ship-models/import-bundle',
    auth: 'required',
    body: form,
    directUploadOrigin: resolveDirectModelUploadOrigin(params.file, params.fetchImpl),
    timeoutMs: 180000,
    signal: params.signal,
    decode: raw => decodeModel(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function listModelVersions(params: { modelId: string; page?: number; size?: number; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ship-models/${params.modelId}/versions`,
    auth: 'required',
    query: { page: params.page ?? 0, size: params.size ?? 20 },
    signal: params.signal,
    decode: raw => decodePage(raw, decodeModelVersion, 'INVALID_MODEL_VERSION_PAGE'),
    fetchImpl: params.fetchImpl,
  })
}

export function getModelVersion(params: { modelId: string; versionId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ship-models/${params.modelId}/versions/${params.versionId}`,
    auth: 'required',
    signal: params.signal,
    decode: raw => decodeModelVersion(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function importModelVersionBundle(params: { modelId: string; file: File | Blob; fileName?: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  const form = new FormData()
  form.append('file', params.file, params.fileName ?? (params.file instanceof File ? params.file.name : 'version-bundle.zip'))
  return cleanCoreRequest({
    method: 'POST',
    path: `/ship-models/${params.modelId}/versions/import-bundle`,
    auth: 'required',
    body: form,
    directUploadOrigin: resolveDirectModelUploadOrigin(params.file, params.fetchImpl),
    timeoutMs: 180000,
    signal: params.signal,
    decode: raw => decodeModelVersion(raw),
    fetchImpl: params.fetchImpl,
  })
}

// --- A2: Ships, Decks, Areas, Cabin Types, Cabins ---

export function listShips(params: { q?: string; page?: number; size?: number; signal?: AbortSignal; fetchImpl?: typeof fetch } = {}) {
  const query: Record<string, string | number | undefined> = { page: params.page ?? 0, size: params.size ?? 20 }
  if (params.q?.trim()) query.q = params.q.trim()
  return cleanCoreRequest({
    method: 'GET',
    path: '/ships',
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => decodePage(raw, decodeShip, 'INVALID_SHIP_PAGE'),
    fetchImpl: params.fetchImpl,
  })
}

export function getShip(params: { shipId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ships/${params.shipId}`,
    auth: 'required',
    signal: params.signal,
    decode: raw => decodeShip(raw),
    fetchImpl: params.fetchImpl,
  })
}

/**
 * RBAC-R2 self-assignment: NEVER send managerUserId; server assigns actor automatically.
 */
export type ShipSpeedValidationResult = {
  valid: boolean
  error: string | null
  maxSpeedKnots: number | null
  cruisingSpeedKnots: number | null
}

function parseSpeedKnots(raw: string | number | null | undefined, label: string): { value: number | null; error: string | null } {
  if (raw === null || raw === undefined) return { value: null, error: null }
  const text = typeof raw === 'number' ? String(raw) : raw.trim()
  if (!text) return { value: null, error: null }
  const normalized = text.replace(',', '.')
  const num = Number(normalized)
  if (!Number.isFinite(num) || num <= 0 || num > 60) {
    return { value: null, error: `${label} phải lớn hơn 0 và không vượt quá 60 kn.` }
  }
  // At most 2 significant decimal digits (e.g. 12.50 is 12.5 -> ok; 12.345 -> rejected)
  const scaled = Math.round(num * 100)
  if (Math.abs(num * 100 - scaled) > 1e-6) {
    return { value: null, error: `${label} chỉ cho phép tối đa 2 chữ số thập phân có nghĩa.` }
  }
  return { value: scaled / 100, error: null }
}

export function validateShipSpeedInput(input: {
  maxSpeedRaw?: string | number | null
  maxSpeedSource?: string | null
  cruisingSpeedRaw?: string | number | null
  cruisingSpeedSource?: string | null
  requireMaxSource?: boolean
  requireCruisingSource?: boolean
  effectiveMaxSpeedKnots?: number | null
}): ShipSpeedValidationResult {
  const maxParsed = parseSpeedKnots(input.maxSpeedRaw, 'Tốc độ tối đa (kn)')
  if (maxParsed.error) {
    return { valid: false, error: maxParsed.error, maxSpeedKnots: null, cruisingSpeedKnots: null }
  }
  const cruiseParsed = parseSpeedKnots(input.cruisingSpeedRaw, 'Tốc độ hành trình (kn)')
  if (cruiseParsed.error) {
    return { valid: false, error: cruiseParsed.error, maxSpeedKnots: maxParsed.value, cruisingSpeedKnots: null }
  }

  const maxLimit = maxParsed.value ?? input.effectiveMaxSpeedKnots ?? null
  if (cruiseParsed.value !== null && maxLimit !== null && cruiseParsed.value > maxLimit) {
    return {
      valid: false,
      error: `Tốc độ hành trình (${cruiseParsed.value} kn) không được vượt quá tốc độ tối đa (${maxLimit} kn).`,
      maxSpeedKnots: maxParsed.value,
      cruisingSpeedKnots: cruiseParsed.value,
    }
  }

  if ((maxParsed.value !== null && (input.requireMaxSource ?? true)) && !(input.maxSpeedSource?.trim())) {
    return {
      valid: false,
      error: 'Vui lòng nhập Nguồn xác minh tốc độ tối đa khi khai báo hoặc thay đổi tốc độ tối đa.',
      maxSpeedKnots: maxParsed.value,
      cruisingSpeedKnots: cruiseParsed.value,
    }
  }

  if ((cruiseParsed.value !== null && (input.requireCruisingSource ?? true)) && !(input.cruisingSpeedSource?.trim())) {
    return {
      valid: false,
      error: 'Vui lòng nhập Nguồn tốc độ hành trình khi khai báo hoặc thay đổi tốc độ hành trình.',
      maxSpeedKnots: maxParsed.value,
      cruisingSpeedKnots: cruiseParsed.value,
    }
  }

  return {
    valid: true,
    error: null,
    maxSpeedKnots: maxParsed.value,
    cruisingSpeedKnots: cruiseParsed.value,
  }
}

export function createShip(params: {
  code: string
  name: string
  modelVersionId: string
  registrationNumber: string
  registrationCountry: string
  operatingCapacity: number
  maxSpeedKnots?: number | null
  maxSpeedSource?: string | null
  cruisingSpeedKnots?: number | null
  cruisingSpeedSource?: string | null
  reason?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: '/ships',
    auth: 'required',
    body: {
      code: params.code.trim(),
      name: params.name.trim(),
      modelVersionId: params.modelVersionId,
      registrationNumber: params.registrationNumber.trim(),
      registrationCountry: params.registrationCountry.trim().toUpperCase(),
      operatingCapacity: params.operatingCapacity,
      ...(params.maxSpeedKnots !== undefined && params.maxSpeedKnots !== null ? { maxSpeedKnots: params.maxSpeedKnots } : {}),
      ...(params.maxSpeedSource?.trim() ? { maxSpeedSource: params.maxSpeedSource.trim() } : {}),
      ...(params.cruisingSpeedKnots !== undefined && params.cruisingSpeedKnots !== null ? { cruisingSpeedKnots: params.cruisingSpeedKnots } : {}),
      ...(params.cruisingSpeedSource?.trim() ? { cruisingSpeedSource: params.cruisingSpeedSource.trim() } : {}),
      ...(params.reason?.trim() ? { reason: params.reason.trim() } : {}),
    },
    signal: params.signal,
    decode: raw => decodeShip(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function patchShip(params: {
  shipId: string
  name: string
  operatingCapacity: number
  status: 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE'
  revision: number
  maxSpeedKnots?: number
  maxSpeedSource?: string
  cruisingSpeedKnots?: number
  cruisingSpeedSource?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/ships/${params.shipId}`,
    auth: 'required',
    body: {
      name: params.name.trim(),
      operatingCapacity: params.operatingCapacity,
      status: params.status,
      revision: params.revision,
      ...(params.maxSpeedKnots !== undefined ? { maxSpeedKnots: params.maxSpeedKnots } : {}),
      ...(params.maxSpeedSource !== undefined ? { maxSpeedSource: params.maxSpeedSource.trim() } : {}),
      ...(params.cruisingSpeedKnots !== undefined ? { cruisingSpeedKnots: params.cruisingSpeedKnots } : {}),
      ...(params.cruisingSpeedSource !== undefined ? { cruisingSpeedSource: params.cruisingSpeedSource.trim() } : {}),
    },
    signal: params.signal,
    decode: raw => decodeShip(raw),
    fetchImpl: params.fetchImpl,
  })
}

/**
 * SC-FE-R1 Operations Manager planning speed update:
 * PATCH /api/ships/{id}/planning-speed — sends ONLY revision, cruisingSpeedKnots, cruisingSpeedSource, optional reason.
 */
export function patchShipPlanningSpeed(params: {
  shipId: string
  revision: number
  cruisingSpeedKnots: number
  cruisingSpeedSource: string
  reason?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const check = validateShipSpeedInput({
    cruisingSpeedRaw: params.cruisingSpeedKnots,
    cruisingSpeedSource: params.cruisingSpeedSource,
    requireCruisingSource: true,
  })
  if (!check.valid || check.cruisingSpeedKnots === null) {
    throw new CleanCoreApiError({
      message: check.error ?? 'Tốc độ hành trình và nguồn xác minh không hợp lệ.',
      status: 400,
      kind: 'config',
      code: 'INVALID_PLANNING_SPEED',
    })
  }
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/ships/${params.shipId}/planning-speed`,
    auth: 'required',
    body: {
      revision: params.revision,
      cruisingSpeedKnots: check.cruisingSpeedKnots,
      cruisingSpeedSource: params.cruisingSpeedSource.trim(),
      ...(params.reason?.trim() ? { reason: params.reason.trim() } : {}),
    },
    signal: params.signal,
    decode: raw => decodeShip(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function listShipDecks(params: { shipId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ships/${params.shipId}/decks`,
    auth: 'required',
    signal: params.signal,
    decode: raw => {
      if (!Array.isArray(raw)) malformed('INVALID_DECKS', 'Danh sách boong tàu không hợp lệ.')
      return raw.filter(isRecord).map(d => ({
        code: typeof d.code === 'string' ? d.code : '',
        name: typeof d.name === 'string' ? d.name : '',
        ordinal: optNum(d, 'ordinal'),
      })) as readonly FleetModelDeck[]
    },
    fetchImpl: params.fetchImpl,
  })
}

export function listShipAreas(params: { shipId: string; q?: string; page?: number; size?: number; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  const query: Record<string, string | number | undefined> = { page: params.page ?? 0, size: params.size ?? 50 }
  if (params.q?.trim()) query.q = params.q.trim()
  return cleanCoreRequest({
    method: 'GET',
    path: `/ships/${params.shipId}/areas`,
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => decodePage(raw, decodeArea, 'INVALID_AREA_PAGE'),
    fetchImpl: params.fetchImpl,
  })
}

export function getShipAreaDetail(params: { shipId: string; areaId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ships/${params.shipId}/areas/${params.areaId}`,
    auth: 'required',
    signal: params.signal,
    decode: raw => decodeAreaDetail(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function patchShipArea(params: {
  shipId: string
  areaId: string
  operatingCapacity: number | null
  status: FleetAreaStatus
  revision: number
  exclusiveOccupancy?: boolean
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/ships/${params.shipId}/areas/${params.areaId}`,
    auth: 'required',
    body: {
      operatingCapacity: params.operatingCapacity,
      status: params.status,
      revision: params.revision,
      ...(params.exclusiveOccupancy !== undefined ? { exclusiveOccupancy: params.exclusiveOccupancy } : {}),
    },
    signal: params.signal,
    decode: raw => decodeArea(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function listCabinTypes(params: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}) {
  return cleanCoreRequest({
    method: 'GET',
    path: '/cabin-types',
    auth: 'required',
    signal: params.signal,
    decode: raw => {
      if (!Array.isArray(raw)) malformed('INVALID_CABIN_TYPE_LIST', 'Danh mục hạng phòng không hợp lệ.')
      return raw.map(decodeCabinType) as readonly FleetCabinType[]
    },
    fetchImpl: params.fetchImpl,
  })
}

export function createCabinType(params: {
  code: string
  name: string
  minOccupancy: number
  maxOccupancy: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: '/cabin-types',
    auth: 'required',
    body: {
      code: params.code.trim().toUpperCase(),
      name: params.name.trim(),
      minOccupancy: params.minOccupancy,
      maxOccupancy: params.maxOccupancy,
    },
    signal: params.signal,
    decode: raw => decodeCabinType(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function patchCabinType(params: {
  cabinTypeId: string
  name: string
  status: string
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/cabin-types/${params.cabinTypeId}`,
    auth: 'required',
    body: {
      name: params.name.trim(),
      status: params.status,
      revision: params.revision,
    },
    signal: params.signal,
    decode: raw => decodeCabinType(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function listShipCabins(params: { shipId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ships/${params.shipId}/cabins`,
    auth: 'required',
    signal: params.signal,
    decode: raw => {
      if (!Array.isArray(raw)) malformed('INVALID_SHIP_CABIN_LIST', 'Danh sách phòng trên tàu không hợp lệ.')
      return raw.map(decodeShipCabin) as readonly FleetShipCabin[]
    },
    fetchImpl: params.fetchImpl,
  })
}

export function createShipCabin(params: {
  shipId: string
  cabinTypeId: string
  deckCode: string
  code: string
  modelCabinCode?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/ships/${params.shipId}/cabins`,
    auth: 'required',
    body: {
      cabinTypeId: params.cabinTypeId,
      deckCode: params.deckCode.trim(),
      code: params.code.trim(),
      ...(params.modelCabinCode?.trim() ? { modelCabinCode: params.modelCabinCode.trim() } : {}),
    },
    signal: params.signal,
    decode: raw => decodeShipCabin(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function patchShipCabin(params: {
  shipId: string
  cabinId: string
  cabinTypeId?: string
  status?: string
  /**
   * 3-way BE contract (CruisePlanningService.java L161-163):
   * - undefined: omit field (keep existing model_cabin_code)
   * - '': send empty string (explicitly unlink model_cabin_code -> null in DB)
   * - non-empty string: bind/change to that model cabin code
   */
  modelCabinCode?: string
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const body: Record<string, unknown> = { revision: params.revision }
  if (params.cabinTypeId) body.cabinTypeId = params.cabinTypeId
  if (params.status) body.status = params.status
  if (params.modelCabinCode !== undefined) {
    body.modelCabinCode = params.modelCabinCode.trim()
  }
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/ships/${params.shipId}/cabins/${params.cabinId}`,
    auth: 'required',
    body,
    signal: params.signal,
    decode: raw => decodeShipCabin(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function listModelCabinCandidates(params: {
  shipId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ships/${params.shipId}/model-cabin-candidates`,
    auth: 'required',
    signal: params.signal,
    decode: raw => {
      if (!Array.isArray(raw)) malformed('INVALID_MODEL_CABIN_CANDIDATES', 'Danh sách phòng trên mô hình không hợp lệ.')
      return raw.filter(isRecord).map(r => ({
        modelCabinCode: reqStr(r, 'modelCabinCode', 'INVALID_MODEL_CABIN_CANDIDATES'),
        name: typeof r.name === 'string' ? r.name : '',
        deckCode: reqStr(r, 'deckCode', 'INVALID_MODEL_CABIN_CANDIDATES'),
        bound: Boolean(r.bound),
        boundShipCabinId: optStr(r, 'boundShipCabinId'),
        boundPhysicalCode: optStr(r, 'boundPhysicalCode'),
        boundCabinTypeId: optStr(r, 'boundCabinTypeId'),
        boundStatus: optStr(r, 'boundStatus'),
      })) as readonly FleetModelCabinCandidate[]
    },
    fetchImpl: params.fetchImpl,
  })
}

export function listPosDeviceTypes(params: {
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  return cleanCoreRequest({
    method: 'GET',
    path: '/pos-device-types',
    auth: 'required',
    signal: params.signal,
    decode: raw => {
      if (!Array.isArray(raw)) malformed('INVALID_POS_DEVICE_TYPES', 'Danh mục loại thiết bị POS không hợp lệ.')
      return raw.filter(isRecord).map(r => ({
        code: reqStr(r, 'code', 'INVALID_POS_DEVICE_TYPES'),
        displayName: reqStr(r, 'displayName', 'INVALID_POS_DEVICE_TYPES'),
        description: optStr(r, 'description'),
      })) as readonly FleetDeviceTypeReference[]
    },
    fetchImpl: params.fetchImpl,
  })
}

const SIMULATED_SPEED_SOURCES: Record<string, string> = {
  SIMULATED: 'Ước tính mô phỏng (chưa chứng nhận)',
  SIMULATED_DEFAULT: 'Ước tính mô phỏng mặc định (chưa chứng nhận)',
  DEMO_ESTIMATE: 'Ước tính thử nghiệm (chưa chứng nhận)',
  ESTIMATED: 'Ước tính vận hành (chưa chứng nhận)',
  SYSTEM_ESTIMATE: 'Ước tính hệ thống (chưa chứng nhận)',
}

export function formatPosDeviceTypeVi(deviceType: string, fallbackDisplayName?: string | null): string {
  switch ((deviceType ?? '').trim().toUpperCase()) {
    case 'HANDHELD_POS': return 'Máy POS cầm tay'
    case 'FIXED_POS': return 'Máy POS cố định'
    case 'COUNTER_POS': return 'Máy POS quầy dịch vụ'
    case 'TABLET': return 'Máy tính bảng'
    case 'TABLET_POS': return 'Máy tính bảng POS'
    case 'KIOSK': return 'Kiosk tự phục vụ'
    case 'KIOSK_POS': return 'Kiosk tự phục vụ / check-in'
    default: {
      const fb = fallbackDisplayName?.trim()
      if (fb) {
        if (/^tablet\s*pos$/i.test(fb)) return 'Máy tính bảng POS'
        if (/^handheld\s*pos$/i.test(fb)) return 'Máy POS cầm tay'
        if (/^fixed\s*pos$/i.test(fb)) return 'Máy POS cố định'
        if (/^counter\s*pos$/i.test(fb)) return 'Máy POS quầy dịch vụ'
        if (/^kiosk\s*pos$/i.test(fb)) return 'Kiosk tự phục vụ / check-in'
        return fb
      }
      return 'Thiết bị POS'
    }
  }
}

/**
 * Formats internal UPPER_SNAKE_CASE model codes (e.g. BHAYA_SOUL) into readable titles
 * while preserving alphanumeric fleet/hull identifiers (e.g. OCV-01, M-2026).
 */
export function formatShipModelCodeVi(modelCode: string | null | undefined): string {
  if (!modelCode || !modelCode.trim()) return 'Chưa gắn mô hình'
  const trimmed = modelCode.trim()
  if (/^[A-Z]+(?:_[A-Z]+)+$/.test(trimmed)) {
    return trimmed
      .split('_')
      .map(part => part.charAt(0) + part.slice(1).toLowerCase())
      .join(' ')
  }
  return trimmed
}

export function formatShipSpeedSourceLabel(source: string | null | undefined): string {
  if (!source || !source.trim()) return 'Chưa cấu hình'
  const trimmed = source.trim()
  const normalized = trimmed.toUpperCase().replace(/[\s-]+/g, '_')
  if (/^DEMO_ESTIMATE\b/i.test(trimmed)) {
    return /standard conditions/i.test(trimmed)
      ? 'Ước tính trong điều kiện tiêu chuẩn (chưa chứng nhận)'
      : SIMULATED_SPEED_SOURCES.DEMO_ESTIMATE
  }
  if (/engineering\s+reference\s+assumption|not\s+certified/i.test(trimmed)) {
    return 'Thông số kỹ thuật tham chiếu (chưa chứng nhận đăng kiểm)'
  }
  if (/scenario\s+standard\s+sea\s+state|standard\s+sea\s+state/i.test(trimmed)) {
    return 'Điều kiện mặt biển tiêu chuẩn theo kịch bản'
  }
  if (/giả định phòng lab|phòng lab|không phải số liệu chứng nhận|synthetic/i.test(trimmed)) {
    return 'Thông số tham chiếu vận hành (chưa gắn hồ sơ đăng kiểm)'
  }
  return SIMULATED_SPEED_SOURCES[normalized] ?? trimmed
}

// --- V26/V28 Model Binding, Maintenance Blocks & Ship Availability ---

export function getShipModelBinding(params: { shipId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ships/${params.shipId}/model-binding`,
    auth: 'required',
    signal: params.signal,
    decode: raw => decodeShipModelBinding(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function listShipMaintenanceBlocks(params: {
  shipId: string
  status?: FleetMaintenanceStatus
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const query: Record<string, string | undefined> = {}
  if (params.status) query.status = params.status
  return cleanCoreRequest({
    method: 'GET',
    path: `/ships/${params.shipId}/maintenance-blocks`,
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => {
      if (!Array.isArray(raw)) malformed('INVALID_MAINTENANCE_LIST', 'Danh sách lịch bảo trì không hợp lệ.')
      return raw.map(decodeMaintenanceBlock) as readonly FleetMaintenanceBlock[]
    },
    fetchImpl: params.fetchImpl,
  })
}

export function createShipMaintenanceBlock(params: {
  shipId: string
  scopeType: FleetMaintenanceScope
  shipCabinId?: string | null
  shipAreaId?: string | null
  startsAt: string
  endsAt: string
  reason: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/ships/${params.shipId}/maintenance-blocks`,
    auth: 'required',
    body: {
      scopeType: params.scopeType,
      shipCabinId: params.scopeType === 'CABIN' ? params.shipCabinId ?? null : null,
      shipAreaId: params.scopeType === 'AREA' ? params.shipAreaId ?? null : null,
      startsAt: params.startsAt,
      endsAt: params.endsAt,
      reason: params.reason.trim(),
    },
    signal: params.signal,
    decode: raw => decodeMaintenanceBlock(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function cancelShipMaintenanceBlock(params: {
  shipId: string
  blockId: string
  revision?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/ships/${params.shipId}/maintenance-blocks/${params.blockId}/cancel`,
    auth: 'required',
    ...(params.revision !== undefined ? { body: { revision: params.revision } } : {}),
    signal: params.signal,
    decode: raw => decodeMaintenanceBlock(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function listShipsAvailability(params: {
  departureAt: string
  returnAt: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: '/ships/availability',
    auth: 'required',
    query: { departureAt: params.departureAt, returnAt: params.returnAt },
    signal: params.signal,
    decode: raw => {
      if (!Array.isArray(raw)) malformed('INVALID_SHIPS_AVAIL_LIST', 'Danh sách khả dụng tàu không hợp lệ.')
      return raw.map(decodeShipAvailability) as readonly FleetShipAvailability[]
    },
    fetchImpl: params.fetchImpl,
  })
}

export function getShipAvailability(params: {
  shipId: string
  departureAt: string
  returnAt: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ships/${params.shipId}/availability`,
    auth: 'required',
    query: { departureAt: params.departureAt, returnAt: params.returnAt },
    signal: params.signal,
    decode: raw => decodeShipAvailability(raw),
    fetchImpl: params.fetchImpl,
  })
}

// --- A3: POS Devices, Placements, Manager Handoff, Decommission ---

export function listShipDevices(params: { shipId: string; q?: string; page?: number; size?: number; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  const query: Record<string, string | number | undefined> = { page: params.page ?? 0, size: params.size ?? 50 }
  if (params.q?.trim()) query.q = params.q.trim()
  return cleanCoreRequest({
    method: 'GET',
    path: `/ships/${params.shipId}/pos-devices`,
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => decodePage(raw, decodeDevice, 'INVALID_DEVICE_PAGE'),
    fetchImpl: params.fetchImpl,
  })
}

export function registerShipDevice(params: {
  shipId: string
  code: string
  serialNumber: string
  deviceType: string
  deviceModel?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/ships/${params.shipId}/pos-devices`,
    auth: 'required',
    body: {
      code: params.code.trim(),
      serialNumber: params.serialNumber.trim(),
      deviceType: params.deviceType.trim(),
      ...(params.deviceModel?.trim() ? { deviceModel: params.deviceModel.trim() } : {}),
    },
    signal: params.signal,
    decode: raw => decodeDevice(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function patchShipDeviceStatus(params: {
  shipId: string
  deviceId: string
  status: FleetDeviceStatus
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/ships/${params.shipId}/pos-devices/${params.deviceId}`,
    auth: 'required',
    body: { status: params.status, revision: params.revision },
    signal: params.signal,
    decode: raw => decodeDevice(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function getDevicePlacement(params: { shipId: string; placementId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ships/${params.shipId}/pos-placements/${params.placementId}`,
    auth: 'required',
    signal: params.signal,
    decode: raw => decodeDevicePosition(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function listDevicePlacementHistory(params: { shipId: string; deviceId: string; page?: number; size?: number; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ships/${params.shipId}/pos-devices/${params.deviceId}/placements`,
    auth: 'required',
    query: { page: params.page ?? 0, size: params.size ?? 20 },
    signal: params.signal,
    decode: raw => decodePage(raw, decodeDevicePosition, 'INVALID_POSITION_PAGE'),
    fetchImpl: params.fetchImpl,
  })
}

export function moveShipDevice(params: {
  shipId: string
  deviceId: string
  shipAreaId: string
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/ships/${params.shipId}/pos-devices/${params.deviceId}/placements`,
    auth: 'required',
    body: { shipAreaId: params.shipAreaId, revision: params.revision },
    signal: params.signal,
    decode: raw => decodeDevicePosition(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function listShipManagerHistory(params: { shipId: string; page?: number; size?: number; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ships/${params.shipId}/manager/history`,
    auth: 'required',
    query: { page: params.page ?? 0, size: params.size ?? 20 },
    signal: params.signal,
    decode: raw => decodePage(raw, decodeManagerAssignment, 'INVALID_ASSIGNMENT_PAGE'),
    fetchImpl: params.fetchImpl,
  })
}

export function reassignShipManager(params: {
  shipId: string
  managerUserId: string
  reason: string
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/ships/${params.shipId}/manager/reassign`,
    auth: 'required',
    body: {
      managerUserId: params.managerUserId,
      reason: params.reason.trim(),
      revision: params.revision,
    },
    signal: params.signal,
    decode: raw => decodeShip(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function decommissionShip(params: {
  shipId: string
  reason: string
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/ships/${params.shipId}/decommission`,
    auth: 'required',
    body: { reason: params.reason.trim(), revision: params.revision },
    signal: params.signal,
    decode: raw => decodeShip(raw),
    fetchImpl: params.fetchImpl,
  })
}

// --- C1: Ports & Destinations ---

export function listPorts(params: {
  q?: string
  status?: 'ACTIVE' | 'RETIRED' | ''
  page?: number
  size?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  const query: Record<string, string | number | undefined> = { page: params.page ?? 0, size: params.size ?? 50 }
  if (params.q?.trim()) query.q = params.q.trim()
  if (params.status === 'ACTIVE' || params.status === 'RETIRED') query.status = params.status
  return cleanCoreRequest({
    method: 'GET',
    path: '/ports',
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => decodePage(raw, decodePort, 'INVALID_PORT_PAGE'),
    fetchImpl: params.fetchImpl,
  })
}

export async function listAllAuthorizedPorts(params: {
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}): Promise<readonly FleetPort[]> {
  const PAGE_SIZE = 50
  const MAX_PAGES = 10
  const collected: FleetPort[] = []
  const seenIds = new Set<string>()
  let expectedTotal: number | null = null

  for (let page = 0; page < MAX_PAGES; page += 1) {
    if (params.signal?.aborted) {
      throw new CleanCoreApiError({ message: 'Đã hủy tải danh mục cảng.', status: 0, kind: 'abort', code: 'ABORTED' })
    }
    const res = await listPorts({ page, size: PAGE_SIZE, signal: params.signal, fetchImpl: params.fetchImpl })
    if (expectedTotal === null) {
      expectedTotal = res.total
    } else if (res.total !== expectedTotal) {
      throw new CleanCoreApiError({
        message: 'Danh mục cảng vừa thay đổi trong khi tải. Vui lòng thử tải lại.',
        status: 502,
        kind: 'malformed',
        code: 'PORT_CATALOG_TOTAL_DRIFT',
      })
    }
    if (page > 0 && res.items.length === 0 && collected.length < expectedTotal) {
      throw new CleanCoreApiError({
        message: 'Thiếu dữ liệu trang danh mục cảng. Vui lòng thử tải lại.',
        status: 502,
        kind: 'malformed',
        code: 'PORT_CATALOG_INCOMPLETE',
      })
    }
    for (const item of res.items) {
      if (seenIds.has(item.id)) {
        throw new CleanCoreApiError({
          message: 'Phát hiện mã cảng bị trùng giữa các trang danh mục.',
          status: 502,
          kind: 'malformed',
          code: 'PORT_CATALOG_DUPLICATE_ID',
        })
      }
      seenIds.add(item.id)
      collected.push(item)
    }
    if (collected.length >= expectedTotal || res.items.length < PAGE_SIZE) {
      break
    }
  }
  return collected
}

export function createPort(params: { code: string; name: string; countryCode: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'POST',
    path: '/ports',
    auth: 'required',
    body: {
      code: params.code.trim().toUpperCase(),
      name: params.name.trim(),
      countryCode: params.countryCode.trim().toUpperCase(),
    },
    signal: params.signal,
    decode: raw => decodePort(raw),
    fetchImpl: params.fetchImpl,
  })
}

export function listPortDestinations(params: { portId: string; q?: string; page?: number; size?: number; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  const query: Record<string, string | number | undefined> = { page: params.page ?? 0, size: params.size ?? 50 }
  if (params.q?.trim()) query.q = params.q.trim()
  return cleanCoreRequest({
    method: 'GET',
    path: `/ports/${params.portId}/destinations`,
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => decodePage(raw, decodeDestination, 'INVALID_DESTINATION_PAGE'),
    fetchImpl: params.fetchImpl,
  })
}

export async function listAllFleetPages<T extends { id: string }>(
  fetchPage: (page: number, size: number, signal?: AbortSignal) => Promise<FleetPage<T>>,
  options: {
    pageSize?: number
    maxPages?: number
    signal?: AbortSignal
    codePrefix: string
    entityLabel: string
  },
): Promise<readonly T[]> {
  let effectiveSize = Math.min(100, Math.max(1, options.pageSize ?? 50))
  const maxPages = Math.max(1, options.maxPages ?? 20)
  const collected: T[] = []
  const seenIds = new Set<string>()
  let expectedTotal: number | null = null

  for (let page = 0; page < maxPages; page += 1) {
    if (options.signal?.aborted) {
      throw new CleanCoreApiError({
        message: `Đã hủy tải danh sách ${options.entityLabel}.`,
        status: 0,
        kind: 'abort',
        code: 'ABORTED',
      })
    }
    const res = await fetchPage(page, effectiveSize, options.signal)
    if (!Number.isInteger(res.total) || res.total < 0) {
      throw new CleanCoreApiError({
        message: `Tổng số bản ghi ${options.entityLabel} trả về không hợp lệ.`,
        status: 502,
        kind: 'malformed',
        code: `${options.codePrefix}_INVALID_TOTAL`,
      })
    }
    if (res.page !== page) {
      throw new CleanCoreApiError({
        message: `Trang dữ liệu ${options.entityLabel} không khớp yêu cầu.`,
        status: 502,
        kind: 'malformed',
        code: `${options.codePrefix}_PAGE_MISMATCH`,
      })
    }
    if (expectedTotal === null) {
      expectedTotal = res.total
      if (expectedTotal === 0) {
        if (res.items.length > 0) {
          throw new CleanCoreApiError({
            message: `Dữ liệu ${options.entityLabel} không nhất quán với tổng số bản ghi.`,
            status: 502,
            kind: 'malformed',
            code: `${options.codePrefix}_TOTAL_MISMATCH`,
          })
        }
        return []
      }
      if (Number.isInteger(res.size) && res.size >= 1 && res.size <= 100 && res.size !== effectiveSize) {
        effectiveSize = res.size
      }
    } else if (res.total !== expectedTotal) {
      throw new CleanCoreApiError({
        message: `Danh sách ${options.entityLabel} vừa thay đổi trong khi tải. Vui lòng thử tải lại.`,
        status: 502,
        kind: 'malformed',
        code: `${options.codePrefix}_TOTAL_DRIFT`,
      })
    }
    if (res.items.length === 0 && collected.length < expectedTotal) {
      throw new CleanCoreApiError({
        message: `Thiếu dữ liệu trang ${options.entityLabel} (nhận 0/${expectedTotal} bản ghi). Vui lòng thử tải lại.`,
        status: 502,
        kind: 'malformed',
        code: `${options.codePrefix}_INCOMPLETE`,
      })
    }
    let addedOnPage = 0
    for (const item of res.items) {
      if (seenIds.has(item.id)) {
        throw new CleanCoreApiError({
          message: `Phát hiện bản ghi ${options.entityLabel} trùng lặp giữa các trang.`,
          status: 502,
          kind: 'malformed',
          code: `${options.codePrefix}_DUPLICATE_ID`,
        })
      }
      seenIds.add(item.id)
      collected.push(item)
      addedOnPage += 1
    }
    if (collected.length >= expectedTotal) {
      return collected
    }
    if (addedOnPage === 0) {
      throw new CleanCoreApiError({
        message: `Không thể tiếp tục tải danh sách ${options.entityLabel}. Vui lòng thử lại.`,
        status: 502,
        kind: 'malformed',
        code: `${options.codePrefix}_NO_PROGRESS`,
      })
    }
    if (res.items.length < effectiveSize && collected.length < expectedTotal) {
      if (Number.isInteger(res.size) && res.size >= 1 && res.items.length === res.size) {
        effectiveSize = res.size
      } else {
        throw new CleanCoreApiError({
          message: `Dữ liệu ${options.entityLabel} trả về chưa đầy đủ (${collected.length}/${expectedTotal}). Vui lòng thử tải lại.`,
          status: 502,
          kind: 'malformed',
          code: `${options.codePrefix}_INCOMPLETE`,
        })
      }
    }
  }
  if (expectedTotal !== null && collected.length < expectedTotal) {
    throw new CleanCoreApiError({
      message: `Danh sách ${options.entityLabel} có ${expectedTotal} bản ghi, vượt quá giới hạn tải tự động. Vui lòng dùng tìm kiếm.`,
      status: 502,
      kind: 'malformed',
      code: `${options.codePrefix}_EXCEEDS_MAX_PAGES`,
    })
  }
  return collected
}

export function listAllAuthorizedDestinations(params: {
  portId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<readonly FleetDestination[]> {
  return listAllFleetPages(
    (page, size, signal) => listPortDestinations({ portId: params.portId, page, size, signal, fetchImpl: params.fetchImpl }),
    { pageSize: 50, maxPages: 20, signal: params.signal, codePrefix: 'DESTINATION_CATALOG', entityLabel: 'điểm đến' },
  )
}

export function listAllAuthorizedShips(params: {
  q?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}): Promise<readonly FleetShip[]> {
  return listAllFleetPages(
    (page, size, signal) => listShips({ q: params.q, page, size, signal, fetchImpl: params.fetchImpl }),
    { pageSize: 50, maxPages: 20, signal: params.signal, codePrefix: 'SHIP_CATALOG', entityLabel: 'tàu' },
  )
}

export function listAllShipAreas(params: {
  shipId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<readonly FleetArea[]> {
  return listAllFleetPages(
    (page, size, signal) => listShipAreas({ shipId: params.shipId, page, size, signal, fetchImpl: params.fetchImpl }),
    { pageSize: 50, maxPages: 20, signal: params.signal, codePrefix: 'AREA_CATALOG', entityLabel: 'khu vực trên tàu' },
  )
}

export function createPortDestination(params: {
  portId: string
  code: string
  name: string
  details?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/ports/${params.portId}/destinations`,
    auth: 'required',
    body: {
      code: params.code.trim().toUpperCase(),
      name: params.name.trim(),
      ...(params.details?.trim() ? { details: params.details.trim() } : {}),
    },
    signal: params.signal,
    decode: raw => decodeDestination(raw),
    fetchImpl: params.fetchImpl,
  })
}

// --- C2: Onboard Offering Placements (V29/V37 Lifecycle: 02A) ---

export type FleetPlacementStatusFilter = 'ACTIVE' | 'RETIRED' | 'ALL'

export type FleetOfferingPlacementDetail = FleetOfferingLocation & {
  status: FleetPlacementStatus
  revision: number
  affectedCruiseIds: readonly string[]
  affectedWindowCount: number
  affectedPosCount: number
}

export function decodeOfferingPlacementDetail(raw: unknown): FleetOfferingPlacementDetail {
  const base = decodeOfferingLocation(raw)
  if (!isRecord(raw)) malformed('INVALID_PLACEMENT_DETAIL', 'Dữ liệu chi tiết bố trí dịch vụ không hợp lệ.')
  if (base.status !== 'ACTIVE' && base.status !== 'RETIRED') {
    malformed('INVALID_PLACEMENT_DETAIL_STATUS', 'Thiếu hoặc sai trạng thái chi tiết vị trí bố trí.')
  }
  const rawRev = raw.revision
  if (typeof rawRev !== 'number' || !Number.isSafeInteger(rawRev) || rawRev < 0) {
    malformed('INVALID_PLACEMENT_DETAIL_REVISION', 'Phiên bản đồng bộ của vị trí bố trí không hợp lệ.')
  }
  const rawWin = raw.affectedWindowCount
  const rawPos = raw.affectedPosCount
  const affectedWindowCount = rawWin === undefined || rawWin === null ? 0 : rawWin
  const affectedPosCount = rawPos === undefined || rawPos === null ? 0 : rawPos
  if (
    typeof affectedWindowCount !== 'number' || !Number.isSafeInteger(affectedWindowCount) || affectedWindowCount < 0
    || typeof affectedPosCount !== 'number' || !Number.isSafeInteger(affectedPosCount) || affectedPosCount < 0
  ) {
    malformed('INVALID_PLACEMENT_DETAIL_COUNTS', 'Số liệu ảnh hưởng của vị trí bố trí không hợp lệ.')
  }
  const cruiseIds = Array.isArray(raw.affectedCruiseIds)
    ? raw.affectedCruiseIds.filter((v): v is string => typeof v === 'string')
    : []
  return {
    ...base,
    status: base.status,
    revision: rawRev,
    affectedCruiseIds: cruiseIds,
    affectedWindowCount,
    affectedPosCount,
  }
}

export function listShipOfferingPlacements(params: {
  shipId: string
  status?: FleetPlacementStatusFilter
  page?: number
  size?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const query: Record<string, string | number | undefined> = { page: params.page ?? 0, size: params.size ?? 50 }
  if (params.status) query.status = params.status
  return cleanCoreRequest({
    method: 'GET',
    path: `/ships/${params.shipId}/offering-placements`,
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => decodePage(raw, decodeOfferingLocation, 'INVALID_PLACEMENT_PAGE'),
    fetchImpl: params.fetchImpl,
  })
}

export function getShipOfferingPlacementDetail(params: {
  shipId: string
  placementId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ships/${params.shipId}/offering-placements/${params.placementId}`,
    auth: 'required',
    signal: params.signal,
    decode: decodeOfferingPlacementDetail,
    fetchImpl: params.fetchImpl,
  })
}

export type FleetAvailabilityMode = 'UNCONFIGURED' | 'FULL_VOYAGE' | 'FIXED_DAILY_WINDOWS'

export type FleetDailyAvailabilityWindow = {
  startTime: string
  endTime: string
}

export function patchShipOfferingPlacement(params: {
  shipId: string
  placementId: string
  operatingConditions: string | null
  revision: number
  availabilityMode?: FleetAvailabilityMode
  availabilityTimezone?: string
  availabilityWindows?: readonly FleetDailyAvailabilityWindow[]
  availabilityNotes?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/ships/${params.shipId}/offering-placements/${params.placementId}`,
    auth: 'required',
    body: {
      // BE FleetLocations treats null as "preserve existing value"; send "" to explicitly clear.
      operatingConditions: params.operatingConditions === null ? '' : params.operatingConditions.trim(),
      revision: params.revision,
      ...(params.availabilityMode ? { availabilityMode: params.availabilityMode } : {}),
      ...(params.availabilityTimezone ? { availabilityTimezone: params.availabilityTimezone } : {}),
      ...(params.availabilityWindows ? { availabilityWindows: params.availabilityWindows } : {}),
      ...(params.availabilityNotes !== undefined ? { availabilityNotes: params.availabilityNotes ?? '' } : {}),
    },
    signal: params.signal,
    decode: decodeOfferingPlacementDetail,
    fetchImpl: params.fetchImpl,
  })
}

export function retireShipOfferingPlacement(params: {
  shipId: string
  placementId: string
  revision: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/ships/${params.shipId}/offering-placements/${params.placementId}/retire`,
    auth: 'required',
    body: { revision: params.revision },
    signal: params.signal,
    decode: decodeOfferingPlacementDetail,
    fetchImpl: params.fetchImpl,
  })
}

export function deleteShipOfferingPlacement(params: {
  shipId: string
  placementId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'DELETE',
    path: `/ships/${params.shipId}/offering-placements/${params.placementId}`,
    auth: 'required',
    signal: params.signal,
    decode: () => undefined,
    fetchImpl: params.fetchImpl,
  })
}

export type FleetOfferingPlacementCandidate = {
  id: string
  code: string
  name: string
  kind: 'SERVICE' | 'ACTIVITY'
  locationType: 'ONBOARD'
  status: 'DRAFT' | 'ACTIVE'
  capacity: number | null
  sourceType: 'SHIP_INCLUDED' | 'SUPPLIER'
  supplierId: string | null
  supplierName: string | null
}

export function decodeOfferingPlacementCandidate(raw: unknown): FleetOfferingPlacementCandidate {
  if (!isRecord(raw)) malformed('INVALID_PLACEMENT_CANDIDATE', 'Dữ liệu dịch vụ ứng viên không hợp lệ.')
  const id = reqUuid(raw, 'id', 'INVALID_PLACEMENT_CANDIDATE_ID')
  const code = reqStr(raw, 'code', 'INVALID_PLACEMENT_CANDIDATE_CODE')
  const name = reqStr(raw, 'name', 'INVALID_PLACEMENT_CANDIDATE_NAME')
  const kind = reqStr(raw, 'kind', 'INVALID_PLACEMENT_CANDIDATE_KIND')
  if (kind !== 'SERVICE' && kind !== 'ACTIVITY') {
    malformed('INVALID_PLACEMENT_CANDIDATE_KIND', 'Loại dịch vụ ứng viên không hợp lệ.')
  }
  const locationType = reqStr(raw, 'locationType', 'INVALID_PLACEMENT_CANDIDATE_LOCATION')
  if (locationType !== 'ONBOARD') {
    malformed('INVALID_PLACEMENT_CANDIDATE_LOCATION', 'Ứng viên bố trí trên tàu phải có phạm vi ONBOARD.')
  }
  const status = reqStr(raw, 'status', 'INVALID_PLACEMENT_CANDIDATE_STATUS')
  if (status !== 'DRAFT' && status !== 'ACTIVE') {
    malformed('INVALID_PLACEMENT_CANDIDATE_STATUS', 'Trạng thái dịch vụ ứng viên không hợp lệ để bố trí.')
  }
  const rawCap = raw.capacity
  let capacity: number | null = null
  if (rawCap !== null && rawCap !== undefined) {
    if (typeof rawCap !== 'number' || !Number.isSafeInteger(rawCap) || rawCap < 1) {
      malformed('INVALID_PLACEMENT_CANDIDATE_CAPACITY', 'Sức chứa dịch vụ ứng viên không hợp lệ.')
    }
    capacity = rawCap
  }
  const sourceType = reqStr(raw, 'sourceType', 'INVALID_PLACEMENT_CANDIDATE_SOURCE')
  if (sourceType !== 'SHIP_INCLUDED' && sourceType !== 'SUPPLIER') {
    malformed('INVALID_PLACEMENT_CANDIDATE_SOURCE', 'Nguồn cung ứng của dịch vụ ứng viên không hợp lệ.')
  }
  const supplierId = optUuid(raw, 'supplierId', 'INVALID_PLACEMENT_CANDIDATE_SUPPLIER_ID')
  const supplierName = optStr(raw, 'supplierName')
  if (sourceType === 'SHIP_INCLUDED') {
    if (supplierId !== null || supplierName !== null) {
      malformed('INVALID_PLACEMENT_CANDIDATE_SOURCE_MISMATCH', 'Dịch vụ nội bộ trên tàu không được gắn thông tin đối tác.')
    }
  } else {
    if (!supplierId || !supplierName) {
      malformed('INVALID_PLACEMENT_CANDIDATE_SUPPLIER_MISSING', 'Dịch vụ đối tác thiếu thông tin đối tác cung ứng.')
    }
  }
  return {
    id,
    code,
    name,
    kind,
    locationType,
    status,
    capacity,
    sourceType,
    supplierId,
    supplierName,
  }
}

export function listShipOfferingPlacementCandidates(params: {
  shipId: string
  modelVersionId: string
  shipAreaId: string
  q?: string
  page?: number
  size?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const page = params.page ?? 0
  const size = params.size ?? 20
  if (!Number.isInteger(page) || page < 0) {
    malformed('INVALID_CANDIDATE_PAGE', 'Số trang yêu cầu không hợp lệ.')
  }
  if (!Number.isInteger(size) || size < 1 || size > 100) {
    malformed('INVALID_CANDIDATE_SIZE', 'Kích thước trang phải nằm trong khoảng 1–100.')
  }
  const trimmedQ = params.q?.trim() ?? ''
  if (trimmedQ.length > 100) {
    malformed('INVALID_CANDIDATE_QUERY', 'Từ khóa tìm kiếm không vượt quá 100 ký tự.')
  }
  const query: Record<string, string | number | undefined> = {
    modelVersionId: params.modelVersionId,
    shipAreaId: params.shipAreaId,
    page,
    size,
  }
  if (trimmedQ) query.q = trimmedQ

  return cleanCoreRequest({
    method: 'GET',
    path: `/ships/${params.shipId}/offering-placement-candidates`,
    auth: 'required',
    query,
    signal: params.signal,
    decode: raw => {
      const decoded = decodePage(raw, decodeOfferingPlacementCandidate, 'INVALID_PLACEMENT_CANDIDATE_PAGE')
      const seen = new Set<string>()
      for (const item of decoded.items) {
        if (seen.has(item.id)) {
          malformed('DUPLICATE_PLACEMENT_CANDIDATE_ID', 'Phát hiện dịch vụ ứng viên trùng lặp trong danh sách.')
        }
        seen.add(item.id)
      }
      return decoded
    },
    fetchImpl: params.fetchImpl,
  })
}

export function placeOfferingOnboard(params: {
  shipId: string
  offeringId: string
  modelVersionId: string
  shipAreaId: string
  operatingConditions?: string
  availabilityMode?: FleetAvailabilityMode
  availabilityTimezone?: string
  availabilityWindows?: readonly FleetDailyAvailabilityWindow[]
  availabilityNotes?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/ships/${params.shipId}/offering-placements`,
    auth: 'required',
    body: {
      offeringId: params.offeringId,
      modelVersionId: params.modelVersionId,
      shipAreaId: params.shipAreaId,
      ...(params.operatingConditions?.trim() ? { operatingConditions: params.operatingConditions.trim() } : {}),
      ...(params.availabilityMode ? { availabilityMode: params.availabilityMode } : {}),
      ...(params.availabilityTimezone ? { availabilityTimezone: params.availabilityTimezone } : {}),
      ...(params.availabilityWindows && params.availabilityWindows.length > 0 ? { availabilityWindows: params.availabilityWindows } : {}),
      ...(params.availabilityNotes?.trim() ? { availabilityNotes: params.availabilityNotes.trim() } : {}),
    },
    signal: params.signal,
    decode: raw => decodeOfferingLocation(raw),
    fetchImpl: params.fetchImpl,
  })
}

export type PosDeviceCredentialView = {
  credentialId: string
  deviceId: string
  shipId: string
  deviceToken: string
  expiresAt: string
  status: string
}

export function provisionPosDeviceCredential(params: {
  shipId: string
  deviceId: string
  ttlHours?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const ttl = params.ttlHours ?? 24
  if (!Number.isInteger(ttl) || ttl < 1 || ttl > 720) {
    malformed('INVALID_POS_TTL_HOURS', 'Thời hạn hiệu lực khóa POS phải là số nguyên từ 1 đến 720 giờ.')
  }
  return cleanCoreRequest({
    method: 'POST',
    path: `/ships/${params.shipId}/pos-devices/${params.deviceId}/credentials`,
    auth: 'required',
    body: { ttlHours: ttl },
    signal: params.signal,
    decode: (raw): PosDeviceCredentialView => {
      if (!isRecord(raw) || typeof raw.deviceToken !== 'string' || !raw.deviceToken.trim()) {
        malformed('INVALID_POS_CREDENTIAL', 'Phản hồi cấp khóa thiết bị POS không hợp lệ.')
      }
      return {
        credentialId: reqUuid(raw, 'credentialId', 'INVALID_POS_CREDENTIAL'),
        deviceId: reqUuid(raw, 'deviceId', 'INVALID_POS_CREDENTIAL'),
        shipId: reqUuid(raw, 'shipId', 'INVALID_POS_CREDENTIAL'),
        deviceToken: raw.deviceToken.trim(),
        expiresAt: reqStr(raw, 'expiresAt', 'INVALID_POS_CREDENTIAL'),
        status: reqStr(raw, 'status', 'INVALID_POS_CREDENTIAL'),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export function revokePosDeviceCredential(params: {
  shipId: string
  deviceId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/ships/${params.shipId}/pos-devices/${params.deviceId}/credentials/revoke`,
    auth: 'required',
    signal: params.signal,
    decode: (_raw, status) => {
      if (status !== 204) {
        malformed('INVALID_POS_REVOKE_STATUS', 'Phản hồi thu hồi khóa thiết bị POS không hợp lệ.')
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export type PosDeviceOfferingScopeView = {
  deviceId: string
  shipId: string
  offeringIds: readonly string[]
}

function decodePosDeviceOfferingScope(raw: unknown): PosDeviceOfferingScopeView {
  if (!isRecord(raw) || !Array.isArray(raw.offeringIds)) {
    malformed('INVALID_POS_SCOPE', 'Phản hồi phạm vi dịch vụ thiết bị POS không hợp lệ.')
  }
  return {
    deviceId: reqUuid(raw, 'deviceId', 'INVALID_POS_SCOPE'),
    shipId: reqUuid(raw, 'shipId', 'INVALID_POS_SCOPE'),
    offeringIds: raw.offeringIds.filter((id): id is string => typeof id === 'string'),
  }
}

export function getPosDeviceOfferingScope(params: {
  shipId: string
  deviceId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ships/${params.shipId}/pos-devices/${params.deviceId}/offering-scope`,
    auth: 'required',
    signal: params.signal,
    decode: decodePosDeviceOfferingScope,
    fetchImpl: params.fetchImpl,
  })
}

export function setPosDeviceOfferingScope(params: {
  shipId: string
  deviceId: string
  offeringIds: readonly string[]
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PUT',
    path: `/ships/${params.shipId}/pos-devices/${params.deviceId}/offering-scope`,
    auth: 'required',
    body: { offeringIds: [...new Set(params.offeringIds)] },
    signal: params.signal,
    decode: decodePosDeviceOfferingScope,
    fetchImpl: params.fetchImpl,
  })
}

export type FleetPortDetail = {
  id: string
  code: string
  name: string
  countryCode: string
  pointKind: 'PORT' | 'ANCHORAGE' | 'WAYPOINT' | string
  shoreAccessConfirmed: boolean
  latitude: number | null
  longitude: number | null
  status: 'ACTIVE' | 'RETIRED' | string
  sourceReference: string | null
  confirmedByExternal: string | null
  confirmedAt: string | null
  revision: number
}

function decodePortDetail(raw: unknown): FleetPortDetail {
  if (!isRecord(raw)) malformed('INVALID_PORT_DETAIL', 'Thông tin chi tiết cảng không hợp lệ.')
  const lat = typeof raw.latitude === 'number' && Number.isFinite(raw.latitude) ? raw.latitude : null
  const lng = typeof raw.longitude === 'number' && Number.isFinite(raw.longitude) ? raw.longitude : null
  return {
    id: reqUuid(raw, 'id', 'INVALID_PORT_DETAIL'),
    code: reqStr(raw, 'code', 'INVALID_PORT_DETAIL'),
    name: reqStr(raw, 'name', 'INVALID_PORT_DETAIL'),
    countryCode: reqStr(raw, 'countryCode', 'INVALID_PORT_DETAIL'),
    pointKind: optStr(raw, 'pointKind') ?? 'PORT',
    shoreAccessConfirmed: Boolean(raw.shoreAccessConfirmed),
    latitude: lat,
    longitude: lng,
    status: optStr(raw, 'status') ?? 'ACTIVE',
    sourceReference: optStr(raw, 'sourceReference'),
    confirmedByExternal: optStr(raw, 'confirmedByExternal'),
    confirmedAt: optStr(raw, 'confirmedAt'),
    revision: typeof raw.revision === 'number' && Number.isSafeInteger(raw.revision) ? raw.revision : 0,
  }
}

export function getPortDetail(params: { portId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ports/${params.portId}`,
    auth: 'required',
    signal: params.signal,
    decode: decodePortDetail,
    fetchImpl: params.fetchImpl,
  })
}

export function patchPort(params: {
  portId: string
  name?: string
  pointKind?: 'PORT' | 'ANCHORAGE' | 'WAYPOINT'
  shoreAccessConfirmed?: boolean
  latitude?: number | null
  longitude?: number | null
  status?: 'ACTIVE' | 'RETIRED'
  sourceReference?: string | null
  revision?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PATCH',
    path: `/ports/${params.portId}`,
    auth: 'required',
    body: {
      ...(params.name !== undefined ? { name: params.name.trim() } : {}),
      ...(params.pointKind !== undefined ? { pointKind: params.pointKind } : {}),
      ...(params.shoreAccessConfirmed !== undefined ? { shoreAccessConfirmed: params.shoreAccessConfirmed } : {}),
      ...(params.latitude !== undefined ? { latitude: params.latitude } : {}),
      ...(params.longitude !== undefined ? { longitude: params.longitude } : {}),
      ...(params.status !== undefined ? { status: params.status } : {}),
      ...(params.sourceReference !== undefined ? { sourceReference: params.sourceReference?.trim() || null } : {}),
      ...(params.revision !== undefined ? { revision: params.revision } : {}),
    },
    signal: params.signal,
    decode: decodePortDetail,
    fetchImpl: params.fetchImpl,
  })
}

export function retireShipModel(params: { modelId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/ship-models/${params.modelId}/retire`,
    auth: 'required',
    signal: params.signal,
    decode: decodeModel,
    fetchImpl: params.fetchImpl,
  })
}

export type ModelCabinProfileView = {
  id: string
  modelVersionId: string
  deckCode: string
  modelCabinCode: string
  defaultCabinTypeId: string
  defaultCabinTypeCode: string
  defaultCabinTypeName: string
  displayRoomLabel: string
  marketedAreaM2: number | null
  physicalBays: number
  approvedMinOccupancy: number | null
  approvedMaxOccupancy: number | null
  approvalStatus: 'PENDING_APPROVAL' | 'APPROVED' | 'RETIRED' | string
  provenance: string | null
  revision: number
  allowedCabinTypeIds: readonly string[]
}

function decodeModelCabinProfile(raw: unknown): ModelCabinProfileView {
  if (!isRecord(raw)) malformed('INVALID_CABIN_PROFILE', 'Hồ sơ phòng trên mô hình không hợp lệ.')
  return {
    id: reqUuid(raw, 'id', 'INVALID_CABIN_PROFILE'),
    modelVersionId: reqUuid(raw, 'modelVersionId', 'INVALID_CABIN_PROFILE'),
    deckCode: reqStr(raw, 'deckCode', 'INVALID_CABIN_PROFILE'),
    modelCabinCode: reqStr(raw, 'modelCabinCode', 'INVALID_CABIN_PROFILE'),
    defaultCabinTypeId: reqUuid(raw, 'defaultCabinTypeId', 'INVALID_CABIN_PROFILE'),
    defaultCabinTypeCode: optStr(raw, 'defaultCabinTypeCode') ?? '',
    defaultCabinTypeName: optStr(raw, 'defaultCabinTypeName') ?? '',
    displayRoomLabel: reqStr(raw, 'displayRoomLabel', 'INVALID_CABIN_PROFILE'),
    marketedAreaM2: typeof raw.marketedAreaM2 === 'number' ? raw.marketedAreaM2 : null,
    physicalBays: typeof raw.physicalBays === 'number' ? raw.physicalBays : 1,
    approvedMinOccupancy: typeof raw.approvedMinOccupancy === 'number' ? raw.approvedMinOccupancy : null,
    approvedMaxOccupancy: typeof raw.approvedMaxOccupancy === 'number' ? raw.approvedMaxOccupancy : null,
    approvalStatus: optStr(raw, 'approvalStatus') ?? 'PENDING_APPROVAL',
    provenance: optStr(raw, 'provenance'),
    revision: typeof raw.revision === 'number' ? raw.revision : 0,
    allowedCabinTypeIds: Array.isArray(raw.allowedCabinTypeIds)
      ? raw.allowedCabinTypeIds.filter((x): x is string => typeof x === 'string')
      : [],
  }
}

export function listModelVersionCabinProfiles(params: {
  modelId: string
  versionId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ship-models/${params.modelId}/versions/${params.versionId}/cabin-profiles`,
    auth: 'required',
    signal: params.signal,
    decode: raw => {
      if (!Array.isArray(raw)) malformed('INVALID_CABIN_PROFILE_LIST', 'Danh sách hồ sơ phòng mô hình không hợp lệ.')
      return raw.map(decodeModelCabinProfile)
    },
    fetchImpl: params.fetchImpl,
  })
}

export function upsertModelVersionCabinProfiles(params: {
  modelId: string
  versionId: string
  profiles: readonly {
    deckCode: string
    modelCabinCode: string
    defaultCabinTypeId: string
    displayRoomLabel: string
    marketedAreaM2?: number | null
    physicalBays?: number
    approvedMinOccupancy?: number | null
    approvedMaxOccupancy?: number | null
    approvalStatus?: 'PENDING_APPROVAL' | 'APPROVED' | 'RETIRED'
    provenance?: string | null
    allowedCabinTypeIds?: readonly string[]
  }[]
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'PUT',
    path: `/ship-models/${params.modelId}/versions/${params.versionId}/cabin-profiles`,
    auth: 'required',
    body: { profiles: params.profiles },
    signal: params.signal,
    decode: raw => {
      if (!Array.isArray(raw)) malformed('INVALID_CABIN_PROFILE_LIST', 'Phản hồi lưu hồ sơ phòng mô hình không hợp lệ.')
      return raw.map(decodeModelCabinProfile)
    },
    fetchImpl: params.fetchImpl,
  })
}

export type StandardEligibilityView = {
  modelId: string
  modelVersionId: string
  standardEligibility: 'STANDARD_APPROVED' | 'STANDARD_DRAFT' | 'LEGACY_RESTRICTED' | string
  deckCount: number
  areaCount: number
  cabinCount: number
  approvedProfileCount: number
}

export function updateModelVersionStandardEligibility(params: {
  modelId: string
  versionId: string
  standardEligibility: 'STANDARD_APPROVED' | 'STANDARD_DRAFT' | 'LEGACY_RESTRICTED'
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/ship-models/${params.modelId}/versions/${params.versionId}/standard-eligibility`,
    auth: 'required',
    body: { standardEligibility: params.standardEligibility },
    signal: params.signal,
    decode: (raw): StandardEligibilityView => {
      if (!isRecord(raw)) malformed('INVALID_ELIGIBILITY', 'Phản hồi trạng thái chuẩn hóa mô hình không hợp lệ.')
      return {
        modelId: reqUuid(raw, 'modelId', 'INVALID_ELIGIBILITY'),
        modelVersionId: reqUuid(raw, 'modelVersionId', 'INVALID_ELIGIBILITY'),
        standardEligibility: reqStr(raw, 'standardEligibility', 'INVALID_ELIGIBILITY'),
        deckCount: typeof raw.deckCount === 'number' ? raw.deckCount : 0,
        areaCount: typeof raw.areaCount === 'number' ? raw.areaCount : 0,
        cabinCount: typeof raw.cabinCount === 'number' ? raw.cabinCount : 0,
        approvedProfileCount: typeof raw.approvedProfileCount === 'number' ? raw.approvedProfileCount : 0,
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export type ShipModelBindingHistoryEntry = {
  id: string
  shipId: string
  modelVersionId: string
  modelCode: string
  modelVersion: number
  bindingState: string
  effectiveFrom: string
  effectiveTo: string | null
  cutoverReason: string | null
  revision: number
}

export function listShipModelBindings(params: { shipId: string; signal?: AbortSignal; fetchImpl?: typeof fetch }) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/ships/${params.shipId}/model-bindings`,
    auth: 'required',
    signal: params.signal,
    decode: (raw): readonly ShipModelBindingHistoryEntry[] => {
      if (!Array.isArray(raw)) malformed('INVALID_BINDING_HISTORY', 'Lịch sử gắn phiên bản mô hình không hợp lệ.')
      return raw.map(item => {
        if (!isRecord(item)) malformed('INVALID_BINDING_HISTORY', 'Mục lịch sử gắn phiên bản mô hình không hợp lệ.')
        return {
          id: reqUuid(item, 'id', 'INVALID_BINDING_HISTORY'),
          shipId: reqUuid(item, 'shipId', 'INVALID_BINDING_HISTORY'),
          modelVersionId: reqUuid(item, 'modelVersionId', 'INVALID_BINDING_HISTORY'),
          modelCode: reqStr(item, 'modelCode', 'INVALID_BINDING_HISTORY'),
          modelVersion: typeof item.modelVersion === 'number' ? item.modelVersion : 0,
          bindingState: reqStr(item, 'bindingState', 'INVALID_BINDING_HISTORY'),
          effectiveFrom: reqStr(item, 'effectiveFrom', 'INVALID_BINDING_HISTORY'),
          effectiveTo: optStr(item, 'effectiveTo'),
          cutoverReason: optStr(item, 'cutoverReason'),
          revision: typeof item.revision === 'number' ? item.revision : 0,
        }
      })
    },
    fetchImpl: params.fetchImpl,
  })
}

export type ShipModelCutoverDryRun = {
  shipId: string
  shipCode: string
  shipRevision: number
  currentModelVersionId: string
  targetModelVersionId: string
  currentOperatingCapacity: number
  targetOperatingCapacity: number
  targetModelCabins: number
  targetModelAreas: number
  eligible: boolean
  blockers: readonly { code: string; entityType: string; entityId: string | null; entityCode: string | null; detail: string }[]
  planHash: string
}

export function dryRunShipModelCutover(params: {
  shipId: string
  targetModelVersionId: string
  targetOperatingCapacity?: number | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/ships/${params.shipId}/model-cutover/dry-run`,
    auth: 'required',
    body: {
      targetModelVersionId: params.targetModelVersionId,
      ...(params.targetOperatingCapacity != null ? { targetOperatingCapacity: params.targetOperatingCapacity } : {}),
    },
    signal: params.signal,
    decode: (raw): ShipModelCutoverDryRun => {
      if (!isRecord(raw)) malformed('INVALID_CUTOVER_DRY_RUN', 'Kết quả chạy thử chuyển đổi mô hình không hợp lệ.')
      const blockers = Array.isArray(raw.blockers)
        ? raw.blockers.filter(isRecord).map(b => ({
            code: optStr(b, 'code') ?? 'BLOCKER',
            entityType: optStr(b, 'entityType') ?? '',
            entityId: optStr(b, 'entityId'),
            entityCode: optStr(b, 'entityCode'),
            detail: optStr(b, 'detail') ?? '',
          }))
        : []
      return {
        shipId: reqUuid(raw, 'shipId', 'INVALID_CUTOVER_DRY_RUN'),
        shipCode: reqStr(raw, 'shipCode', 'INVALID_CUTOVER_DRY_RUN'),
        shipRevision: typeof raw.shipRevision === 'number' ? raw.shipRevision : 0,
        currentModelVersionId: reqUuid(raw, 'currentModelVersionId', 'INVALID_CUTOVER_DRY_RUN'),
        targetModelVersionId: reqUuid(raw, 'targetModelVersionId', 'INVALID_CUTOVER_DRY_RUN'),
        currentOperatingCapacity: typeof raw.currentOperatingCapacity === 'number' ? raw.currentOperatingCapacity : 0,
        targetOperatingCapacity: typeof raw.targetOperatingCapacity === 'number' ? raw.targetOperatingCapacity : 0,
        targetModelCabins: typeof raw.targetModelCabins === 'number' ? raw.targetModelCabins : 0,
        targetModelAreas: typeof raw.targetModelAreas === 'number' ? raw.targetModelAreas : 0,
        eligible: Boolean(raw.eligible),
        blockers,
        planHash: reqStr(raw, 'planHash', 'INVALID_CUTOVER_DRY_RUN'),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export function applyShipModelCutover(params: {
  shipId: string
  targetModelVersionId: string
  targetOperatingCapacity?: number | null
  revision: number
  planHash: string
  reason: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/ships/${params.shipId}/model-cutover/apply`,
    auth: 'required',
    body: {
      targetModelVersionId: params.targetModelVersionId,
      ...(params.targetOperatingCapacity != null ? { targetOperatingCapacity: params.targetOperatingCapacity } : {}),
      revision: params.revision,
      planHash: params.planHash,
      confirmation: 'APPLY_SHIP_MODEL_CUTOVER',
      reason: params.reason.trim(),
    },
    signal: params.signal,
    decode: raw => {
      if (!isRecord(raw)) malformed('INVALID_CUTOVER_RESULT', 'Kết quả chuyển đổi mô hình không hợp lệ.')
      return {
        shipId: reqUuid(raw, 'shipId', 'INVALID_CUTOVER_RESULT'),
        shipCode: reqStr(raw, 'shipCode', 'INVALID_CUTOVER_RESULT'),
        newRevision: typeof raw.newRevision === 'number' ? raw.newRevision : 0,
        materializedCabins: typeof raw.materializedCabins === 'number' ? raw.materializedCabins : 0,
        materializedAreas: typeof raw.materializedAreas === 'number' ? raw.materializedAreas : 0,
      }
    },
    fetchImpl: params.fetchImpl,
  })
}
