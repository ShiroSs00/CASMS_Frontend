/**
 * P04 Clean Core Passenger Profile, Personal Trips, Claim Verification, Ship Map & Passenger QR API adapter.
 * Verified against BE PassengerIdentityApi/Dtos, PassengerWorkspaceApi/Dtos, TripOperationsApi/TripOpsDtos @ 32eaa1f5.
 * Pure module (zero React/DOM imports) for direct Node testability.
 */

import {
  canonicalRevision,
  cleanCoreBinaryRequest,
  cleanCoreRequest,
  type CleanCoreBinaryAssetResult,
} from '../../../shared/api/clean-core-client.ts'
import { CleanCoreApiError } from '../../../shared/api/clean-core-errors.ts'
import type { PublicProgramWindow, PublicRegulationView, PublicShipSummary } from './clean-core-public-booking-api.ts'

export type PersonalTripPhase = 'UPCOMING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'

export const PERSONAL_TRIP_PHASE_LABELS: Readonly<Record<PersonalTripPhase, string>> = {
  UPCOMING: 'Sắp khởi hành',
  IN_PROGRESS: 'Đang diễn ra',
  COMPLETED: 'Đã hoàn thành',
  CANCELLED: 'Đã hủy',
}

export type PassengerProfileView = {
  userId: string
  username: string
  normalizedPhone: string | null
  phoneVerified: boolean
  fullName: string | null
  dateOfBirth: string | null
  nationality: string | null
  personalEmail: string | null
  emailVerified: boolean
  revision: number
}

export type PassengerProfileUpdateInput = {
  revision: number
  fullName?: string | null
  dateOfBirth?: string | null
  nationality?: string | null
  personalEmail?: string | null
}

export type PassengerHomeTripCard = {
  bookingId: string
  bookingCode: string
  cruiseId: string
  cruiseCode: string
  cruiseTitle: string
  cruiseStatus: string
  departureAt: string
  returnAt: string
  shipName: string
  modelVersionId: string | null
  isParticipant: boolean
  isBooker: boolean
  myCabinCode: string | null
  activeEntitlementCount: number | null
  qrEligible: boolean
  managedCompanionCount: number | null
}

export type PassengerHomeView = {
  profile: PassengerProfileView | null
  currentTrip: PassengerHomeTripCard | null
  currentTripConflict: boolean
  nearestUpcomingTrip: PassengerHomeTripCard | null
  upcomingTripCount: number | null
  completedTripCount: number | null
  pendingClaimCount: number | null
  managedCompanionCount: number | null
  totalActiveEntitlementCount: number | null
  qrEligibleTripCount: number | null
  bookerOnlyBookingCount: number | null
}

export type ManagedCompanionSummary = {
  bookingPassengerId: string
  fullName: string
  dateOfBirth: string | null
  nationality: string | null
  cabinCode: string | null
  passengerStatus: string
  checkinStatus: string
  activeEntitlementCount: number
}

export type PersonalEntitlementItem = {
  entitlementId: string
  cruiseOfferingId: string
  offeringName: string
  entitlementSource: string
  status: string
  validFrom: string | null
  validTo: string | null
}

export type PersonalTripView = {
  bookingId: string
  bookingCode: string
  cruiseId: string
  cruiseCode: string
  cruiseTitle: string
  cruiseStatus: string
  departureAt: string
  returnAt: string
  shipId: string
  shipName: string
  modelVersionId: string | null
  isBooker: boolean
  myBookingPassengerId: string | null
  myCabinCode: string | null
  myCabinTypeName: string | null
  myPassengerStatus: string | null
  myCheckinStatus: string | null
  linkKind: string | null
  linkStatus: string | null
  myEntitlements: readonly PersonalEntitlementItem[]
  managedCompanions: readonly ManagedCompanionSummary[]
}

export type TripStopSchedule = {
  seq: number
  portCode: string
  portName: string | null
  countryCode: string
  plannedArrivalAt: string | null
  plannedDepartureAt: string | null
  earliestDisembarkAt: string | null
  allAboardDeadlineAt: string | null
  actualStatus: string | null
  actualArrivedAt: string | null
  actualDepartedAt: string | null
  estimatedArrivalAt: string | null
  estimatedDepartureAt: string | null
  effectiveArrivalAt: string | null
  effectiveDepartureAt: string | null
  timingStatus: string | null
  delayMinutes: number | null
  publicSafeMessage: string | null
  estimateUpdatedAt: string | null
}

export type TripEntitlementDetail = {
  entitlementId: string
  cruiseOfferingId: string
  benefitCategory: string
  offeringName: string
  description: string | null
  entitlementSource: string
  status: string
  validFrom: string | null
  validTo: string | null
  locationSummary: string | null
  deckCode: string | null
  modelAreaId: string | null
  usageConditions: string | null
  entitlementState: string | null
  currentlyScheduled: boolean
  scheduledWindows: readonly PublicProgramWindow[]
}

export type TripMenuItemView = {
  menuItemId: string
  displayName: string
  portionDescription: string | null
  sortOrder: number
  enabled: boolean
}

export type TripServiceMenuView = {
  menuId: string
  cruiseOfferingId: string
  offeringName: string
  menuName: string
  version: number
  locationSummary: string | null
  menuProvenance: string | null
  items: readonly TripMenuItemView[]
}

export type TravelCompanionView = {
  bookingPassengerId: string
  displayName: string
  managedCompanion: boolean
  self: boolean
}

export type PersonalUsageEventView = {
  usageEventId: string
  cruiseOfferingId: string
  offeringName: string
  occurredAt: string
  receivedAt: string | null
  syncStatus: string
  locationSummary: string | null
}

export type PersonalAttendanceView = {
  attendanceId: string
  cruiseOfferingId: string
  offeringName: string
  offeringWindowId: string | null
  locationContext: string | null
  attendanceStatus: string
  occurredAt: string
}

export type PersonalUsageHistorySummary = {
  validUsageCount: number
  attendanceCount: number
  syncCompleteness: string | null
  lastSyncedAt: string | null
  usageEvents: readonly PersonalUsageEventView[]
  attendanceEvents: readonly PersonalAttendanceView[]
}

export type QrWorkspaceMetadata = {
  qrIssuanceEligible: boolean
  activeCredentialStatus: string | null
  activeCredentialExpiresAt: string | null
  allowedActions: readonly string[]
}

export type TripCacheMetadata = {
  cruiseId: string
  shipId: string
  modelVersionId: string | null
  manifestSha256: string | null
  assetSha256: string | null
  assetAvailability: string | null
  generatedAt: string | null
}

export type PersonalTripDetailView = {
  bookingId: string
  bookingCode: string
  cruiseId: string
  cruiseCode: string
  cruiseTitle: string
  cruiseStatus: string
  departureAt: string
  returnAt: string
  actualStartAt: string | null
  actualCompletionAt: string | null
  durationDays: number
  scopeCountry: string
  shipSummary: PublicShipSummary | null
  isBooker: boolean
  isParticipant: boolean
  myBookingPassengerId: string | null
  myFullName: string | null
  myPassengerStatus: string | null
  myCheckinStatus: string | null
  myCabinCode: string | null
  myCabinTypeName: string | null
  myDeckCode: string | null
  packageName: string | null
  qrMetadata: QrWorkspaceMetadata | null
  itinerary: readonly TripStopSchedule[]
  entitlements: readonly TripEntitlementDetail[]
  menus: readonly TripServiceMenuView[]
  regulations: readonly PublicRegulationView[]
  travelCompanions: readonly TravelCompanionView[]
  managedCompanions: readonly ManagedCompanionSummary[]
  usageHistory: PersonalUsageHistorySummary | null
  shipMapAvailable: boolean
  assetAvailability: string | null
  cacheMetadata: TripCacheMetadata | null
}

export type ShipMapAreaView = {
  modelAreaId: string
  physicalAreaId: string | null
  areaCode: string
  displayName: string
  areaType: string
  deckCode: string
  capacity: number | null
}

export type ShipMapDeckView = {
  deckCode: string
  ordinal: number
  displayName: string
  areas: readonly ShipMapAreaView[]
}

export type ShipMapCabinMarker = {
  bookingPassengerId: string
  label: string
  cabinCode: string
  modelCabinCode?: string | null
  cabinTypeName: string
  deckCode: string
  managedCompanion: boolean
}

export type ShipMapOnboardServiceMarker = {
  cruiseOfferingId: string
  benefitCategory: string
  offeringName: string
  deckCode: string | null
  physicalAreaId: string | null
  modelAreaId: string | null
  locationSummary: string | null
  hasEntitlement: boolean
  entitlementSource: string | null
  scheduledWindows: readonly PublicProgramWindow[]
}

export type ShipMapShoreActivityView = {
  cruiseOfferingId: string
  offeringName: string
  locationSummary: string | null
  hasEntitlement: boolean
  scheduledWindows: readonly PublicProgramWindow[]
}

export type ShipMapView = {
  bookingId: string
  cruiseId: string
  shipId: string
  shipModelId: string | null
  modelVersionId: string | null
  shipCode: string
  shipName: string
  manifestSha256: string | null
  assetAvailability: string | null
  assetSha256: string | null
  assetByteLength: number | null
  assetEndpointPath: string | null
  decks: readonly ShipMapDeckView[]
  cabinMarkers: readonly ShipMapCabinMarker[]
  onboardServices: readonly ShipMapOnboardServiceMarker[]
  shoreActivities: readonly ShipMapShoreActivityView[]
  cacheMetadata: TripCacheMetadata | null
}

export type ClaimRequestResponse = {
  challengeId: string
  destinationMasked: string
  expiresAt: string
  bookingPassengerId?: string | null
}

export type ClaimVerifyResponse = {
  bookingPassengerId: string
  bookingId: string
  linkKind: string
  linkStatus: string
  verifiedAt: string
}

export type QrIssueResponse = {
  credentialId: string
  cruiseId: string
  bookingPassengerId: string
  qrToken: string
  expiresAt: string
  status: string
}

const STRICT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function str(o: Record<string, unknown>, key: string, fallback = ''): string {
  const v = o[key]
  return typeof v === 'string' ? v : fallback
}

function optStr(o: Record<string, unknown>, key: string): string | null {
  const v = o[key]
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

function num(o: Record<string, unknown>, key: string, fallback = 0): number {
  const v = o[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function optNum(o: Record<string, unknown>, key: string): number | null {
  const v = o[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function decodeWindow(raw: unknown): PublicProgramWindow | null {
  if (!isRecord(raw)) return null
  return {
    windowId: str(raw, 'windowId'),
    seq: num(raw, 'seq', 0),
    cruisePortId: optStr(raw, 'cruisePortId'),
    startsAt: str(raw, 'startsAt'),
    endsAt: str(raw, 'endsAt'),
    capacity: num(raw, 'capacity', 0),
  }
}

export function decodePassengerProfile(raw: unknown): PassengerProfileView {
  if (!isRecord(raw) || typeof raw.userId !== 'string' || !STRICT_UUID.test(raw.userId)) {
    throw new CleanCoreApiError({
      message: 'Dữ liệu hồ sơ hành khách không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_PASSENGER_PROFILE',
    })
  }
  return {
    userId: raw.userId,
    username: str(raw, 'username'),
    normalizedPhone: optStr(raw, 'normalizedPhone'),
    phoneVerified: raw.phoneVerified === true,
    fullName: optStr(raw, 'fullName'),
    dateOfBirth: optStr(raw, 'dateOfBirth'),
    nationality: optStr(raw, 'nationality'),
    personalEmail: optStr(raw, 'personalEmail'),
    emailVerified: raw.emailVerified === true,
    revision: num(raw, 'revision', 0),
  }
}

function optSafeInt(o: Record<string, unknown>, key: string): number | null {
  const v = o[key]
  if (v === null || v === undefined) return null
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) {
    throw new CleanCoreApiError({
      message: 'Dữ liệu số đếm hành khách không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_PASSENGER_COUNT',
    })
  }
  return v
}

function reqStrictBool(o: Record<string, unknown>, key: string, code: string): boolean {
  const v = o[key]
  if (typeof v !== 'boolean') {
    throw new CleanCoreApiError({
      message: 'Dữ liệu trạng thái hành khách không hợp lệ.',
      status: 502,
      kind: 'malformed',
      code,
    })
  }
  return v
}

function decodeHomeTripCard(raw: unknown): PassengerHomeTripCard | null {
  if (raw === null || raw === undefined) return null
  if (!isRecord(raw) || typeof raw.bookingId !== 'string' || !STRICT_UUID.test(raw.bookingId)) {
    throw new CleanCoreApiError({
      message: 'Thẻ chuyến đi tổng quan không đúng định dạng.',
      status: 502,
      kind: 'malformed',
      code: 'INVALID_PASSENGER_HOME_CARD',
    })
  }
  return {
    bookingId: raw.bookingId,
    bookingCode: str(raw, 'bookingCode'),
    cruiseId: str(raw, 'cruiseId'),
    cruiseCode: str(raw, 'cruiseCode'),
    cruiseTitle: str(raw, 'cruiseTitle'),
    cruiseStatus: str(raw, 'cruiseStatus'),
    departureAt: str(raw, 'departureAt'),
    returnAt: str(raw, 'returnAt'),
    shipName: str(raw, 'shipName'),
    modelVersionId: optStr(raw, 'modelVersionId'),
    isParticipant: reqStrictBool(raw, 'isParticipant', 'INVALID_HOME_IS_PARTICIPANT'),
    isBooker: reqStrictBool(raw, 'isBooker', 'INVALID_HOME_IS_BOOKER'),
    myCabinCode: optStr(raw, 'myCabinCode'),
    activeEntitlementCount: optSafeInt(raw, 'activeEntitlementCount'),
    qrEligible: reqStrictBool(raw, 'qrEligible', 'INVALID_HOME_QR_ELIGIBLE'),
    managedCompanionCount: optSafeInt(raw, 'managedCompanionCount'),
  }
}

function decodeManagedCompanion(raw: unknown): ManagedCompanionSummary | null {
  if (!isRecord(raw)) return null
  return {
    bookingPassengerId: str(raw, 'bookingPassengerId'),
    fullName: str(raw, 'fullName'),
    dateOfBirth: optStr(raw, 'dateOfBirth'),
    nationality: optStr(raw, 'nationality'),
    cabinCode: optStr(raw, 'cabinCode'),
    passengerStatus: str(raw, 'passengerStatus'),
    checkinStatus: str(raw, 'checkinStatus'),
    activeEntitlementCount: num(raw, 'activeEntitlementCount', 0),
  }
}

function decodeCacheMetadata(raw: unknown): TripCacheMetadata | null {
  if (!isRecord(raw)) return null
  return {
    cruiseId: str(raw, 'cruiseId'),
    shipId: str(raw, 'shipId'),
    modelVersionId: optStr(raw, 'modelVersionId'),
    manifestSha256: optStr(raw, 'manifestSha256'),
    assetSha256: optStr(raw, 'assetSha256'),
    assetAvailability: optStr(raw, 'assetAvailability'),
    generatedAt: optStr(raw, 'generatedAt'),
  }
}

export function getPassengerHome(params: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}) {
  return cleanCoreRequest({
    method: 'GET',
    path: '/passenger/me/home',
    auth: 'required',
    signal: params.signal,
    decode: (raw): PassengerHomeView => {
      if (!isRecord(raw)) {
        throw new CleanCoreApiError({
          message: 'Không thể đọc dữ liệu tổng quan hành khách.',
          status: 502,
          kind: 'malformed',
          code: 'INVALID_PASSENGER_HOME',
        })
      }
      return {
        profile: isRecord(raw.profile) ? decodePassengerProfile(raw.profile) : null,
        currentTrip: decodeHomeTripCard(raw.currentTrip),
        currentTripConflict: reqStrictBool(raw, 'currentTripConflict', 'INVALID_HOME_TRIP_CONFLICT'),
        nearestUpcomingTrip: decodeHomeTripCard(raw.nearestUpcomingTrip),
        upcomingTripCount: optSafeInt(raw, 'upcomingTripCount'),
        completedTripCount: optSafeInt(raw, 'completedTripCount'),
        pendingClaimCount: optSafeInt(raw, 'pendingClaimCount'),
        managedCompanionCount: optSafeInt(raw, 'managedCompanionCount'),
        totalActiveEntitlementCount: optSafeInt(raw, 'totalActiveEntitlementCount'),
        qrEligibleTripCount: optSafeInt(raw, 'qrEligibleTripCount'),
        bookerOnlyBookingCount: optSafeInt(raw, 'bookerOnlyBookingCount'),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export function getPassengerProfile(params: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {}) {
  return cleanCoreRequest({
    method: 'GET',
    path: '/passenger/me/profile',
    auth: 'required',
    context: 'profile',
    signal: params.signal,
    decode: decodePassengerProfile,
    fetchImpl: params.fetchImpl,
  })
}

export function updatePassengerProfile(params: {
  body: PassengerProfileUpdateInput
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const rev = canonicalRevision(params.body.revision)
  const payload: Record<string, unknown> = { revision: rev }
  if (params.body.fullName !== undefined) payload.fullName = params.body.fullName?.trim() || null
  if (params.body.dateOfBirth !== undefined) payload.dateOfBirth = params.body.dateOfBirth?.trim() || null
  if (params.body.nationality !== undefined) payload.nationality = params.body.nationality?.trim().toUpperCase() || null
  if (params.body.personalEmail !== undefined) payload.personalEmail = params.body.personalEmail?.trim() || null

  return cleanCoreRequest({
    method: 'PATCH',
    path: '/passenger/me/profile',
    auth: 'required',
    context: 'profile',
    body: payload,
    signal: params.signal,
    decode: decodePassengerProfile,
    fetchImpl: params.fetchImpl,
  })
}

export function listMyPersonalTrips(params: {
  phase?: PersonalTripPhase
  from?: string
  to?: string
  q?: string
  page?: number
  size?: number
  signal?: AbortSignal
  fetchImpl?: typeof fetch
} = {}) {
  const query: Record<string, string | number | undefined> = {}
  if (params.phase) query.phase = params.phase
  if (params.from?.trim()) query.from = params.from.trim()
  if (params.to?.trim()) query.to = params.to.trim()
  if (params.q?.trim()) query.q = params.q.trim()
  if (params.page !== undefined && Number.isInteger(params.page) && params.page >= 0) query.page = params.page
  if (params.size !== undefined && Number.isInteger(params.size) && params.size >= 1 && params.size <= 100) query.size = params.size

  return cleanCoreRequest({
    method: 'GET',
    path: '/passenger/me/trips',
    auth: 'required',
    query,
    signal: params.signal,
    decode: (raw): readonly PersonalTripView[] => {
      if (!Array.isArray(raw)) {
        throw new CleanCoreApiError({
          message: 'Danh sách chuyến đi cá nhân không đúng định dạng.',
          status: 502,
          kind: 'malformed',
          code: 'INVALID_PERSONAL_TRIPS',
        })
      }
      return raw.filter(isRecord).map(t => ({
        bookingId: str(t, 'bookingId'),
        bookingCode: str(t, 'bookingCode'),
        cruiseId: str(t, 'cruiseId'),
        cruiseCode: str(t, 'cruiseCode'),
        cruiseTitle: str(t, 'cruiseTitle'),
        cruiseStatus: str(t, 'cruiseStatus'),
        departureAt: str(t, 'departureAt'),
        returnAt: str(t, 'returnAt'),
        shipId: str(t, 'shipId'),
        shipName: str(t, 'shipName'),
        modelVersionId: optStr(t, 'modelVersionId'),
        isBooker: t.isBooker === true,
        myBookingPassengerId: optStr(t, 'myBookingPassengerId'),
        myCabinCode: optStr(t, 'myCabinCode'),
        myCabinTypeName: optStr(t, 'myCabinTypeName'),
        myPassengerStatus: optStr(t, 'myPassengerStatus'),
        myCheckinStatus: optStr(t, 'myCheckinStatus'),
        linkKind: optStr(t, 'linkKind'),
        linkStatus: optStr(t, 'linkStatus'),
        myEntitlements: Array.isArray(t.myEntitlements)
          ? t.myEntitlements.filter(isRecord).map(e => ({
              entitlementId: str(e, 'entitlementId'),
              cruiseOfferingId: str(e, 'cruiseOfferingId'),
              offeringName: str(e, 'offeringName'),
              entitlementSource: str(e, 'entitlementSource'),
              status: str(e, 'status'),
              validFrom: optStr(e, 'validFrom'),
              validTo: optStr(e, 'validTo'),
            }))
          : [],
        managedCompanions: Array.isArray(t.managedCompanions)
          ? t.managedCompanions.map(decodeManagedCompanion).filter((c): c is ManagedCompanionSummary => c !== null)
          : [],
      }))
    },
    fetchImpl: params.fetchImpl,
  })
}

export function getPersonalTripDetail(params: {
  bookingId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/passenger/me/trips/${params.bookingId}`,
    auth: 'required',
    signal: params.signal,
    decode: (raw): PersonalTripDetailView => {
      if (!isRecord(raw) || typeof raw.bookingId !== 'string') {
        throw new CleanCoreApiError({
          message: 'Dữ liệu chi tiết chuyến đi cá nhân không hợp lệ.',
          status: 502,
          kind: 'malformed',
          code: 'INVALID_PERSONAL_TRIP_DETAIL',
        })
      }
      const shipSummary: PublicShipSummary | null = isRecord(raw.shipSummary)
        ? {
            shipId: str(raw.shipSummary, 'shipId'),
            code: str(raw.shipSummary, 'code'),
            name: str(raw.shipSummary, 'name'),
            operatingCapacity: num(raw.shipSummary, 'operatingCapacity', 0),
          }
        : null

      const qrMetadata: QrWorkspaceMetadata | null = isRecord(raw.qrMetadata)
        ? {
            qrIssuanceEligible: raw.qrMetadata.qrIssuanceEligible === true,
            activeCredentialStatus: optStr(raw.qrMetadata, 'activeCredentialStatus'),
            activeCredentialExpiresAt: optStr(raw.qrMetadata, 'activeCredentialExpiresAt'),
            allowedActions: Array.isArray(raw.qrMetadata.allowedActions)
              ? raw.qrMetadata.allowedActions.filter((a): a is string => typeof a === 'string')
              : [],
          }
        : null

      const itinerary: TripStopSchedule[] = Array.isArray(raw.itinerary)
        ? raw.itinerary.filter(isRecord).map(s => ({
            seq: num(s, 'seq', 0),
            portCode: str(s, 'portCode'),
            portName: optStr(s, 'portName'),
            countryCode: str(s, 'countryCode', 'VN'),
            plannedArrivalAt: optStr(s, 'plannedArrivalAt'),
            plannedDepartureAt: optStr(s, 'plannedDepartureAt'),
            earliestDisembarkAt: optStr(s, 'earliestDisembarkAt'),
            allAboardDeadlineAt: optStr(s, 'allAboardDeadlineAt'),
            actualStatus: optStr(s, 'actualStatus'),
            actualArrivedAt: optStr(s, 'actualArrivedAt'),
            actualDepartedAt: optStr(s, 'actualDepartedAt'),
            estimatedArrivalAt: optStr(s, 'estimatedArrivalAt'),
            estimatedDepartureAt: optStr(s, 'estimatedDepartureAt'),
            effectiveArrivalAt: optStr(s, 'effectiveArrivalAt'),
            effectiveDepartureAt: optStr(s, 'effectiveDepartureAt'),
            timingStatus: optStr(s, 'timingStatus'),
            delayMinutes: optNum(s, 'delayMinutes'),
            publicSafeMessage: optStr(s, 'publicSafeMessage'),
            estimateUpdatedAt: optStr(s, 'estimateUpdatedAt'),
          }))
        : []

      const entitlements: TripEntitlementDetail[] = Array.isArray(raw.entitlements)
        ? raw.entitlements.filter(isRecord).map(e => ({
            entitlementId: str(e, 'entitlementId'),
            cruiseOfferingId: str(e, 'cruiseOfferingId'),
            benefitCategory: str(e, 'benefitCategory'),
            offeringName: str(e, 'offeringName'),
            description: optStr(e, 'description'),
            entitlementSource: str(e, 'entitlementSource'),
            status: str(e, 'status'),
            validFrom: optStr(e, 'validFrom'),
            validTo: optStr(e, 'validTo'),
            locationSummary: optStr(e, 'locationSummary'),
            deckCode: optStr(e, 'deckCode'),
            modelAreaId: optStr(e, 'modelAreaId'),
            usageConditions: optStr(e, 'usageConditions'),
            entitlementState: optStr(e, 'entitlementState'),
            currentlyScheduled: e.currentlyScheduled === true,
            scheduledWindows: Array.isArray(e.scheduledWindows)
              ? e.scheduledWindows.map(decodeWindow).filter((w): w is PublicProgramWindow => w !== null)
              : [],
          }))
        : []

      const menus: TripServiceMenuView[] = Array.isArray(raw.menus)
        ? raw.menus.filter(isRecord).map(m => ({
            menuId: str(m, 'menuId'),
            cruiseOfferingId: str(m, 'cruiseOfferingId'),
            offeringName: str(m, 'offeringName'),
            menuName: str(m, 'menuName'),
            version: num(m, 'version', 1),
            locationSummary: optStr(m, 'locationSummary'),
            menuProvenance: optStr(m, 'menuProvenance'),
            items: Array.isArray(m.items)
              ? m.items.filter(isRecord).map(i => ({
                  menuItemId: str(i, 'menuItemId'),
                  displayName: str(i, 'displayName'),
                  portionDescription: optStr(i, 'portionDescription'),
                  sortOrder: num(i, 'sortOrder', 0),
                  enabled: i.enabled === true,
                }))
              : [],
          }))
        : []

      const regulations: PublicRegulationView[] = Array.isArray(raw.regulations)
        ? raw.regulations.filter(isRecord).map(r => ({
            code: str(r, 'code'),
            version: num(r, 'version', 1),
            scopeKind: str(r, 'scopeKind'),
            title: str(r, 'title'),
            body: str(r, 'body'),
          }))
        : []

      const travelCompanions: TravelCompanionView[] = Array.isArray(raw.travelCompanions)
        ? raw.travelCompanions.filter(isRecord).map(c => ({
            bookingPassengerId: str(c, 'bookingPassengerId'),
            displayName: str(c, 'displayName'),
            managedCompanion: c.managedCompanion === true,
            self: c.self === true,
          }))
        : []

      const managedCompanions = Array.isArray(raw.managedCompanions)
        ? raw.managedCompanions.map(decodeManagedCompanion).filter((c): c is ManagedCompanionSummary => c !== null)
        : []

      const usageHistory: PersonalUsageHistorySummary | null = isRecord(raw.usageHistory)
        ? {
            validUsageCount: num(raw.usageHistory, 'validUsageCount', 0),
            attendanceCount: num(raw.usageHistory, 'attendanceCount', 0),
            syncCompleteness: optStr(raw.usageHistory, 'syncCompleteness'),
            lastSyncedAt: optStr(raw.usageHistory, 'lastSyncedAt'),
            usageEvents: Array.isArray(raw.usageHistory.usageEvents)
              ? raw.usageHistory.usageEvents.filter(isRecord).map(u => ({
                  usageEventId: str(u, 'usageEventId'),
                  cruiseOfferingId: str(u, 'cruiseOfferingId'),
                  offeringName: str(u, 'offeringName'),
                  occurredAt: str(u, 'occurredAt'),
                  receivedAt: optStr(u, 'receivedAt'),
                  syncStatus: str(u, 'syncStatus'),
                  locationSummary: optStr(u, 'locationSummary'),
                }))
              : [],
            attendanceEvents: Array.isArray(raw.usageHistory.attendanceEvents)
              ? raw.usageHistory.attendanceEvents.filter(isRecord).map(a => ({
                  attendanceId: str(a, 'attendanceId'),
                  cruiseOfferingId: str(a, 'cruiseOfferingId'),
                  offeringName: str(a, 'offeringName'),
                  offeringWindowId: optStr(a, 'offeringWindowId'),
                  locationContext: optStr(a, 'locationContext'),
                  attendanceStatus: str(a, 'attendanceStatus'),
                  occurredAt: str(a, 'occurredAt'),
                }))
              : [],
          }
        : null

      return {
        bookingId: raw.bookingId,
        bookingCode: str(raw, 'bookingCode'),
        cruiseId: str(raw, 'cruiseId'),
        cruiseCode: str(raw, 'cruiseCode'),
        cruiseTitle: str(raw, 'cruiseTitle'),
        cruiseStatus: str(raw, 'cruiseStatus'),
        departureAt: str(raw, 'departureAt'),
        returnAt: str(raw, 'returnAt'),
        actualStartAt: optStr(raw, 'actualStartAt'),
        actualCompletionAt: optStr(raw, 'actualCompletionAt'),
        durationDays: num(raw, 'durationDays', 1),
        scopeCountry: str(raw, 'scopeCountry', 'VN'),
        shipSummary,
        isBooker: raw.isBooker === true,
        isParticipant: raw.isParticipant === true,
        myBookingPassengerId: optStr(raw, 'myBookingPassengerId'),
        myFullName: optStr(raw, 'myFullName'),
        myPassengerStatus: optStr(raw, 'myPassengerStatus'),
        myCheckinStatus: optStr(raw, 'myCheckinStatus'),
        myCabinCode: optStr(raw, 'myCabinCode'),
        myCabinTypeName: optStr(raw, 'myCabinTypeName'),
        myDeckCode: optStr(raw, 'myDeckCode'),
        packageName: optStr(raw, 'packageName'),
        qrMetadata,
        itinerary,
        entitlements,
        menus,
        regulations,
        travelCompanions,
        managedCompanions,
        usageHistory,
        shipMapAvailable: raw.shipMapAvailable === true,
        assetAvailability: optStr(raw, 'assetAvailability'),
        cacheMetadata: decodeCacheMetadata(raw.cacheMetadata),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export function requestPassengerClaim(params: {
  bookingCode: string
  bookingPassengerId?: string | null
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  const body: Record<string, string> = {
    bookingCode: params.bookingCode.trim(),
  }
  if (params.bookingPassengerId?.trim()) {
    body.bookingPassengerId = params.bookingPassengerId.trim()
  }
  return cleanCoreRequest({
    method: 'POST',
    path: '/passenger/me/claims/request',
    auth: 'required',
    context: 'claim',
    body,
    signal: params.signal,
    decode: (raw): ClaimRequestResponse => {
      if (!isRecord(raw) || typeof raw.challengeId !== 'string' || !STRICT_UUID.test(raw.challengeId)
        || typeof raw.destinationMasked !== 'string' || !raw.destinationMasked.trim()
        || typeof raw.expiresAt !== 'string' || !Number.isFinite(Date.parse(raw.expiresAt))
        || (raw.bookingPassengerId != null && (typeof raw.bookingPassengerId !== 'string'
          || !STRICT_UUID.test(raw.bookingPassengerId)
          || (params.bookingPassengerId?.trim() && raw.bookingPassengerId !== params.bookingPassengerId.trim())))) {
        throw new CleanCoreApiError({
          message: 'Phản hồi yêu cầu liên kết chuyến không hợp lệ.',
          status: 502,
          kind: 'malformed',
          code: 'INVALID_CLAIM_REQUEST_RESPONSE',
        })
      }
      return {
        challengeId: raw.challengeId,
        destinationMasked: raw.destinationMasked,
        expiresAt: raw.expiresAt,
        bookingPassengerId: optStr(raw, 'bookingPassengerId') ?? (params.bookingPassengerId?.trim() || null),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export function verifyPassengerClaim(params: {
  bookingPassengerId: string
  otpCode: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: '/passenger/me/claims/verify',
    auth: 'required',
    context: 'claim',
    body: {
      bookingPassengerId: params.bookingPassengerId.trim(),
      otpCode: params.otpCode.trim(),
    },
    signal: params.signal,
    decode: (raw): ClaimVerifyResponse => {
      if (!isRecord(raw) || raw.bookingPassengerId !== params.bookingPassengerId.trim()
        || !STRICT_UUID.test(raw.bookingPassengerId) || typeof raw.bookingId !== 'string' || !STRICT_UUID.test(raw.bookingId)
        || (raw.linkStatus !== 'ACTIVE' && raw.linkStatus !== 'VERIFIED')) {
        throw new CleanCoreApiError({
          message: 'Phản hồi xác minh liên kết chuyến không hợp lệ.',
          status: 502,
          kind: 'malformed',
          code: 'INVALID_CLAIM_VERIFY_RESPONSE',
        })
      }
      return {
        bookingPassengerId: raw.bookingPassengerId,
        bookingId: str(raw, 'bookingId'),
        linkKind: str(raw, 'linkKind'),
        linkStatus: str(raw, 'linkStatus'),
        verifiedAt: str(raw, 'verifiedAt'),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export function getPersonalTripShipMap(params: {
  bookingId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'GET',
    path: `/passenger/me/trips/${params.bookingId}/ship-map`,
    auth: 'required',
    signal: params.signal,
    decode: (raw): ShipMapView => {
      if (!isRecord(raw) || typeof raw.bookingId !== 'string') {
        throw new CleanCoreApiError({
          message: 'Dữ liệu sơ đồ tàu không hợp lệ.',
          status: 502,
          kind: 'malformed',
          code: 'INVALID_SHIP_MAP',
        })
      }
      const decks: ShipMapDeckView[] = Array.isArray(raw.decks)
        ? raw.decks.filter(isRecord).map(d => ({
            deckCode: str(d, 'deckCode'),
            ordinal: num(d, 'ordinal', 0),
            displayName: str(d, 'displayName'),
            areas: Array.isArray(d.areas)
              ? d.areas.filter(isRecord).map(a => ({
                  modelAreaId: str(a, 'modelAreaId'),
                  physicalAreaId: optStr(a, 'physicalAreaId'),
                  areaCode: str(a, 'areaCode'),
                  displayName: str(a, 'displayName'),
                  areaType: str(a, 'areaType'),
                  deckCode: str(a, 'deckCode'),
                  capacity: optNum(a, 'capacity'),
                }))
              : [],
          }))
        : []

      const cabinMarkers: ShipMapCabinMarker[] = Array.isArray(raw.cabinMarkers)
        ? raw.cabinMarkers.filter(isRecord).map(m => ({
            bookingPassengerId: str(m, 'bookingPassengerId'),
            label: str(m, 'label'),
            cabinCode: str(m, 'cabinCode'),
            modelCabinCode: optStr(m, 'modelCabinCode'),
            cabinTypeName: str(m, 'cabinTypeName'),
            deckCode: str(m, 'deckCode'),
            managedCompanion: m.managedCompanion === true,
          }))
        : []

      const onboardServices: ShipMapOnboardServiceMarker[] = Array.isArray(raw.onboardServices)
        ? raw.onboardServices.filter(isRecord).map(s => ({
            cruiseOfferingId: str(s, 'cruiseOfferingId'),
            benefitCategory: str(s, 'benefitCategory'),
            offeringName: str(s, 'offeringName'),
            deckCode: optStr(s, 'deckCode'),
            physicalAreaId: optStr(s, 'physicalAreaId'),
            modelAreaId: optStr(s, 'modelAreaId'),
            locationSummary: optStr(s, 'locationSummary'),
            hasEntitlement: s.hasEntitlement === true,
            entitlementSource: optStr(s, 'entitlementSource'),
            scheduledWindows: Array.isArray(s.scheduledWindows)
              ? s.scheduledWindows.map(decodeWindow).filter((w): w is PublicProgramWindow => w !== null)
              : [],
          }))
        : []

      const shoreActivities: ShipMapShoreActivityView[] = Array.isArray(raw.shoreActivities)
        ? raw.shoreActivities.filter(isRecord).map(s => ({
            cruiseOfferingId: str(s, 'cruiseOfferingId'),
            offeringName: str(s, 'offeringName'),
            locationSummary: optStr(s, 'locationSummary'),
            hasEntitlement: s.hasEntitlement === true,
            scheduledWindows: Array.isArray(s.scheduledWindows)
              ? s.scheduledWindows.map(decodeWindow).filter((w): w is PublicProgramWindow => w !== null)
              : [],
          }))
        : []

      return {
        bookingId: raw.bookingId,
        cruiseId: str(raw, 'cruiseId'),
        shipId: str(raw, 'shipId'),
        shipModelId: optStr(raw, 'shipModelId'),
        modelVersionId: optStr(raw, 'modelVersionId'),
        shipCode: str(raw, 'shipCode'),
        shipName: str(raw, 'shipName'),
        manifestSha256: optStr(raw, 'manifestSha256'),
        assetAvailability: optStr(raw, 'assetAvailability'),
        assetSha256: optStr(raw, 'assetSha256'),
        assetByteLength: optNum(raw, 'assetByteLength'),
        assetEndpointPath: optStr(raw, 'assetEndpointPath'),
        decks,
        cabinMarkers,
        onboardServices,
        shoreActivities,
        cacheMetadata: decodeCacheMetadata(raw.cacheMetadata),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export function fetchPersonalTripShipMapAsset(params: {
  bookingId: string
  signal?: AbortSignal
  timeoutMs?: number
  stallTimeoutMs?: number
  onProgress?: (loaded: number, total: number | null) => void
  fetchImpl?: typeof fetch
}): Promise<CleanCoreBinaryAssetResult> {
  return cleanCoreBinaryRequest({
    path: `/passenger/me/trips/${params.bookingId}/ship-map/asset`,
    signal: params.signal,
    timeoutMs: params.timeoutMs,
    stallTimeoutMs: params.stallTimeoutMs,
    onProgress: params.onProgress,
    fetchImpl: params.fetchImpl,
  })
}

/**
 * Issues an opaque passenger boarding/service QR credential.
 * Must ONLY be called after an explicit user click, NEVER on mount or reload.
 * Never logs, persists, copies to clipboard, or sends qrToken to external QR services.
 */
export function issuePassengerQr(params: {
  bookingId: string
  passengerId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/bookings/${params.bookingId}/passengers/${params.passengerId}/qr`,
    auth: 'required',
    context: 'qr',
    signal: params.signal,
    decode: (raw, status): QrIssueResponse => {
      if (status !== 201 || !isRecord(raw) || typeof raw.qrToken !== 'string' || !raw.qrToken.trim()) {
        throw new CleanCoreApiError({
          message: 'Không thể cấp mã QR hành khách lúc này.',
          status: status === 201 ? 502 : status,
          kind: 'malformed',
          code: 'INVALID_QR_ISSUE_RESPONSE',
        })
      }
      return {
        credentialId: str(raw, 'credentialId'),
        cruiseId: str(raw, 'cruiseId'),
        bookingPassengerId: str(raw, 'bookingPassengerId'),
        qrToken: raw.qrToken,
        expiresAt: str(raw, 'expiresAt'),
        status: str(raw, 'status'),
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

export function revokePassengerQr(params: {
  bookingId: string
  passengerId: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}) {
  return cleanCoreRequest({
    method: 'POST',
    path: `/bookings/${params.bookingId}/passengers/${params.passengerId}/qr/revoke`,
    auth: 'required',
    context: 'qr',
    signal: params.signal,
    decode: (_raw, status): void => {
      if (status !== 204) {
        throw new CleanCoreApiError({
          message: 'Phản hồi thu hồi mã QR không hợp lệ.',
          status,
          kind: 'malformed',
          code: 'INVALID_QR_REVOKE_STATUS',
        })
      }
    },
    fetchImpl: params.fetchImpl,
  })
}

const ACTIVE_QR_VOYAGE_STATUSES = new Set(['APPROVED', 'IN_PROGRESS'])

/**
 * Approved local QR encoder availability flag.
 * Powered by pure zero-dependency ISO/IEC 18004 SVG renderer in lib/local-qr-svg.ts (memory-only, zero external calls).
 */
export const LOCAL_QR_ENCODER_AVAILABLE = true

/**
 * Evaluates whether a passenger is eligible to issue/rotate a personal QR from PersonalTripDetailView.
 * Enforces active operational voyage (APPROVED / IN_PROGRESS), participant link, and consistent BE metadata.
 * Never grants personal QR to proxy bookers or unlinked companions, and never infers from seeing companions.
 */
export function evaluatePassengerQrEligibility(trip: PersonalTripDetailView): {
  canIssueByBackend: boolean
  canRenderScannableQr: boolean
  isConflict: boolean
  reason: string
} {
  if (!trip.isParticipant || !trip.myBookingPassengerId) {
    return {
      canIssueByBackend: false,
      canRenderScannableQr: false,
      isConflict: false,
      reason: 'Chỉ hành khách tham gia chuyến đi đã liên kết tài khoản mới có mã QR cá nhân.',
    }
  }
  if (!ACTIVE_QR_VOYAGE_STATUSES.has(trip.cruiseStatus)) {
    return {
      canIssueByBackend: false,
      canRenderScannableQr: false,
      isConflict: false,
      reason: 'Chuyến đi đã kết thúc, đã hủy hoặc chưa ở trạng thái vận hành nên không thể cấp mã QR hành khách.',
    }
  }
  const meta = trip.qrMetadata
  if (!meta) {
    return {
      canIssueByBackend: false,
      canRenderScannableQr: false,
      isConflict: false,
      reason: 'Chưa có thông tin đủ điều kiện cấp mã QR cho chuyến này.',
    }
  }
  const allowsIssueOrRotate = meta.allowedActions.includes('ISSUE_QR') || meta.allowedActions.includes('ROTATE_QR')
  if (meta.qrIssuanceEligible !== allowsIssueOrRotate) {
    return {
      canIssueByBackend: false,
      canRenderScannableQr: false,
      isConflict: true,
      reason: 'Trạng thái cấp mã QR chưa đồng nhất. Vui lòng tải lại trang để kiểm tra lại.',
    }
  }
  if (!meta.qrIssuanceEligible) {
    return {
      canIssueByBackend: false,
      canRenderScannableQr: false,
      isConflict: false,
      reason: 'Chuyến đi hiện chưa mở cấp mã QR hành khách.',
    }
  }
  return {
    canIssueByBackend: true,
    canRenderScannableQr: LOCAL_QR_ENCODER_AVAILABLE,
    isConflict: false,
    reason: LOCAL_QR_ENCODER_AVAILABLE
      ? 'Hành khách đủ điều kiện hiển thị mã lên tàu.'
      : 'Hành khách đủ điều kiện lên tàu. Tính năng hiển thị mã QR trực tuyến hiện tạm bảo trì — vui lòng xuất trình giấy tờ tùy thân cùng mã đặt chỗ tại quầy làm thủ tục.',
  }
}

/**
 * Evaluates whether the booker (on /my-bookings/:bookingId) may manage a specific passenger's QR credential.
 * Strictly requires: booking CONFIRMED + PAID, cruise APPROVED/IN_PROGRESS, BE ISSUE_QR permission, and passenger CONFIRMED.
 * Separate from personal trip QR; never transfers booker ISSUE_QR into personal passenger privileges.
 */
export function evaluateBookerPassengerQrEligibility(
  booking: {
    bookingStatus: string
    paymentStatus: string
    cruiseStatus: string
    qrIssuanceAvailable: boolean
    allowedActions: readonly string[]
  },
  passenger: { passengerStatus: string },
): {
  canManageByBackend: boolean
  canRenderScannableQr: boolean
  reason: string
} {
  if (booking.bookingStatus !== 'CONFIRMED' || booking.paymentStatus !== 'PAID') {
    return {
      canManageByBackend: false,
      canRenderScannableQr: false,
      reason: 'Chỉ quản lý mã lên tàu khi đơn đã xác nhận và thanh toán đầy đủ.',
    }
  }
  if (!ACTIVE_QR_VOYAGE_STATUSES.has(booking.cruiseStatus)) {
    return {
      canManageByBackend: false,
      canRenderScannableQr: false,
      reason: 'Chuyến đi đã kết thúc, đã hủy hoặc chưa ở trạng thái vận hành nên không cấp mã QR.',
    }
  }
  if (!booking.qrIssuanceAvailable || !booking.allowedActions.includes('ISSUE_QR')) {
    return {
      canManageByBackend: false,
      canRenderScannableQr: false,
      reason: 'Đơn đặt chỗ hiện chưa được máy chủ mở quyền quản lý mã lên tàu.',
    }
  }
  if (passenger.passengerStatus !== 'CONFIRMED') {
    return {
      canManageByBackend: false,
      canRenderScannableQr: false,
      reason: 'Hành khách chưa ở trạng thái đã xác nhận nên chưa đủ điều kiện cấp mã.',
    }
  }
  return {
    canManageByBackend: true,
    canRenderScannableQr: LOCAL_QR_ENCODER_AVAILABLE,
    reason: LOCAL_QR_ENCODER_AVAILABLE
      ? 'Hành khách đủ điều kiện cấp mã lên tàu.'
      : 'Hành khách đã đủ điều kiện lên tàu. Tính năng tạo mã QR trực tuyến hiện tạm bảo trì — hành khách có thể làm thủ tục bằng mã đặt chỗ tại bến cảng.',
  }
}
