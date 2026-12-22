/**
 * Exact Clean Core Passenger DTOs matching:
 * - PassengerWorkspaceDtos.java
 * - PassengerIdentityDtos.java
 * - CruiseDtos.java
 * - BookingDtos.java
 */

export type PassengerProfileView = {
  userId: string;
  username: string;
  normalizedPhone: string | null;
  phoneVerified: boolean;
  fullName: string | null;
  dateOfBirth: string | null;
  nationality: string | null;
  personalEmail: string | null;
  emailVerified: boolean;
  revision: number;
};

export type PassengerProfileUpdateRequest = {
  revision: number;
  fullName: string | null;
  dateOfBirth: string | null;
  nationality: string | null;
  personalEmail: string | null;
};

export type ChangePasswordRequest = {
  currentPassword: string;
  newPassword: string;
};

export type PassengerHomeTripCard = {
  bookingId: string;
  bookingCode: string;
  cruiseId: string;
  cruiseCode: string;
  cruiseTitle: string;
  cruiseStatus: string;
  departureAt: string | null;
  returnAt: string | null;
  shipName: string | null;
  modelVersionId: string | null;
  isParticipant: boolean;
  isBooker: boolean;
  myCabinCode: string | null;
  activeEntitlementCount: number;
  qrEligible: boolean;
  managedCompanionCount: number;
};

export type PassengerHomeView = {
  profile: PassengerProfileView | null;
  currentTrip: PassengerHomeTripCard | null;
  currentTripConflict: boolean;
  nearestUpcomingTrip: PassengerHomeTripCard | null;
  upcomingTripCount: number;
  completedTripCount: number;
  pendingClaimCount: number;
  managedCompanionCount: number;
  totalActiveEntitlementCount: number;
  qrEligibleTripCount: number;
  bookerOnlyBookingCount: number;
};

// Exact match: PassengerIdentityDtos.ManagedCompanionSummary
export type ManagedCompanionSummary = {
  bookingPassengerId: string;
  fullName: string;
  dateOfBirth: string | null;
  nationality: string | null;
  cabinCode: string | null;
  passengerStatus: string;
  checkinStatus: string;
  activeEntitlementCount: number;
};

// Exact match: PassengerIdentityDtos.PersonalEntitlementItem
export type PersonalEntitlementItem = {
  entitlementId: string;
  cruiseOfferingId: string;
  offeringName: string;
  entitlementSource: string;
  status: string;
  validFrom: string | null;
  validTo: string | null;
};

// Exact match: PassengerIdentityDtos.PersonalTripView
export type PersonalTripView = {
  bookingId: string;
  bookingCode: string;
  cruiseId: string;
  cruiseCode: string;
  cruiseTitle: string;
  cruiseStatus: string;
  departureAt: string | null;
  returnAt: string | null;
  shipId: string;
  shipName: string;
  modelVersionId: string | null;
  isBooker: boolean;
  myBookingPassengerId: string | null;
  myCabinCode: string | null;
  myCabinTypeName: string | null;
  myPassengerStatus: string | null;
  myCheckinStatus: string | null;
  linkKind: string | null;
  linkStatus: string | null;
  myEntitlements: PersonalEntitlementItem[];
  managedCompanions: ManagedCompanionSummary[];
};

// Exact match: CruiseDtos.PublicShipSummary
export type PublicShipSummary = {
  shipId: string;
  code: string;
  name: string;
  operatingCapacity: number;
};

// Exact match: CruiseDtos.PublicRegulationView
export type PublicRegulationView = {
  code: string;
  version: number;
  scopeKind: string;
  title: string;
  body: string;
};

export type TripStopSchedule = {
  seq: number;
  portCode: string;
  portName: string;
  countryCode: string | null;
  plannedArrivalAt: string | null;
  plannedDepartureAt: string | null;
  earliestDisembarkAt: string | null;
  allAboardDeadlineAt: string | null;
  actualStatus: string | null;
  actualArrivedAt: string | null;
  actualDepartedAt: string | null;
  estimatedArrivalAt: string | null;
  estimatedDepartureAt: string | null;
  effectiveArrivalAt: string | null;
  effectiveDepartureAt: string | null;
  timingStatus: string | null;
  delayMinutes: number | null;
  publicSafeMessage: string | null;
  estimateUpdatedAt: string | null;
};

export type TripOfferingWindowView = {
  windowId: string;
  seq: number;
  cruisePortId: string | null;
  startsAt: string;
  endsAt: string;
  capacity: number;
};

export type TripEntitlementDetail = {
  entitlementId: string;
  cruiseOfferingId: string;
  benefitCategory: string;
  offeringName: string;
  description: string | null;
  entitlementSource: string;
  status: string;
  validFrom: string | null;
  validTo: string | null;
  locationSummary: string | null;
  deckCode: string | null;
  modelAreaId: string | null;
  usageConditions: string | null;
  entitlementState: string;
  currentlyScheduled: boolean;
  scheduledWindows: TripOfferingWindowView[];
};

export type TripMenuItemView = {
  menuItemId: string;
  displayName: string;
  portionDescription: string | null;
  sortOrder: number;
  enabled: boolean;
};

export type TripServiceMenuView = {
  menuId: string;
  cruiseOfferingId: string;
  offeringName: string;
  menuName: string;
  version: number;
  locationSummary: string | null;
  menuProvenance: string;
  items: TripMenuItemView[];
};

export type TravelCompanionView = {
  bookingPassengerId: string;
  displayName: string;
  managedCompanion: boolean;
  self: boolean;
};

export type PersonalUsageEventView = {
  usageEventId: string;
  cruiseOfferingId: string;
  offeringName: string;
  occurredAt: string;
  receivedAt: string | null;
  syncStatus: string;
  locationSummary: string | null;
};

export type PersonalAttendanceView = {
  attendanceId: string;
  cruiseOfferingId: string;
  offeringName: string;
  offeringWindowId: string | null;
  locationContext: string | null;
  attendanceStatus: string;
  occurredAt: string;
};

export type SyncCompleteness =
  | 'NOT_STARTED'
  | 'IN_PROGRESS_SYNC_INCOMPLETE'
  | 'COMPLETED_VOYAGE'
  | 'COMPLETED_NO_RECORDED_EVENTS'
  | 'SYNCHRONIZED_AND_CLOSED'
  | 'UNDER_RECONCILIATION'
  | 'COMPLETED_AWAITING_POS_SYNC'
  | 'COMPLETED_SYNC_STATUS_UNKNOWN'
  | 'NO_RECORDED_EVENTS_SYNC_UNKNOWN';

export type PersonalUsageHistorySummary = {
  validUsageCount: number;
  attendanceCount: number;
  syncCompleteness: SyncCompleteness | string;
  lastSyncedAt: string | null;
  usageEvents: PersonalUsageEventView[];
  attendanceEvents: PersonalAttendanceView[];
};

export type QrWorkspaceMetadata = {
  qrIssuanceEligible: boolean;
  activeCredentialStatus: string | null;
  activeCredentialExpiresAt: string | null;
  allowedActions: string[];
};

export type TripCacheMetadata = {
  cruiseId: string;
  shipId: string;
  modelVersionId: string | null;
  manifestSha256: string | null;
  assetSha256: string | null;
  assetAvailability: string | null;
  generatedAt: string;
};

// Exact match: PassengerWorkspaceDtos.PersonalTripDetailView
export type PersonalTripDetailView = {
  bookingId: string;
  bookingCode: string;
  cruiseId: string;
  cruiseCode: string;
  cruiseTitle: string;
  cruiseStatus: string;
  departureAt: string | null;
  returnAt: string | null;
  actualStartAt: string | null;
  actualCompletionAt: string | null;
  durationDays: number;
  scopeCountry: string | null;
  shipSummary: PublicShipSummary | null;
  isBooker: boolean;
  isParticipant: boolean;
  myBookingPassengerId: string | null;
  myFullName: string | null;
  myPassengerStatus: string | null;
  myCheckinStatus: string | null;
  myCabinCode: string | null;
  myCabinTypeName: string | null;
  myDeckCode: string | null;
  packageName: string | null;
  qrMetadata: QrWorkspaceMetadata | null;
  itinerary: TripStopSchedule[];
  entitlements: TripEntitlementDetail[];
  menus: TripServiceMenuView[];
  regulations: PublicRegulationView[];
  travelCompanions: TravelCompanionView[];
  managedCompanions: ManagedCompanionSummary[];
  usageHistory: PersonalUsageHistorySummary | null;
  shipMapAvailable: boolean;
  assetAvailability: string | null;
  cacheMetadata: TripCacheMetadata | null;
};

export type BookingRoomView = {
  id: string;
  cruiseCabinId: string;
  cabinTypeId: string;
  cabinCode: string | null;
  cabinTypeName: string | null;
  minOccupancy: number;
  maxOccupancy: number;
  roomPriceSnapshotVnd: number;
  allocationStatus: string;
};

export type BookingPassengerView = {
  id: string;
  bookingRoomId: string;
  fullName: string;
  dateOfBirth: string | null;
  nationality: string | null;
  passengerStatus: string;
  checkinStatus: string;
};

export type BookingDetail = {
  id: string;
  bookingCode: string;
  cruiseId: string;
  bookerUserId: string;
  servicePackageId: string | null;
  packageCode: string | null;
  packageName: string | null;
  bookingStatus: string;
  paymentStatus: string;
  passengerCount: number;
  roomTotalVnd: number;
  packageUnitPriceVnd: number;
  packageTotalVnd: number;
  totalAmountVnd: number;
  currency: string;
  holdExpiresAt: string | null;
  paymentReference: string | null;
  createdAt: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  revision: number;
  rooms: BookingRoomView[];
  passengers: BookingPassengerView[];
  cruiseCode: string | null;
  cruiseTitle: string | null;
  cruiseStatus: string | null;
  departureAt: string | null;
  returnAt: string | null;
  shipName: string | null;
  paidAmountVnd: number;
  activeEntitlementCount: number;
  qrIssuanceAvailable: boolean;
  allowedActions: string[];
};
