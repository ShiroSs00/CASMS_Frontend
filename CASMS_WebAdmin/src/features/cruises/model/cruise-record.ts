export const CRUISE_TYPES = ['ONE_DAY', 'MULTI_DAYS'] as const
export const CRUISE_STATUSES = [
  'DRAFT',
  'PUBLISHED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
] as const
export const SHIP_STATUSES = ['DRAFT', 'READY', 'IN_SERVICE', 'MAINTENANCE', 'SUSPENDED', 'RETIRED'] as const

export type CruiseType = (typeof CRUISE_TYPES)[number]
export type CruiseStatus = (typeof CRUISE_STATUSES)[number]
export type ShipStatus = (typeof SHIP_STATUSES)[number]

export type PassengerScaleImpact = {
  previousExpectedPassengerCount: number | null
  currentExpectedPassengerCount: number | null
  changed: boolean
  workforceRequirementStatus: string
  workforceRequirementCode: string | null
  workforceRequirementMaxPassengers: number | null
  selectedWorkforceTeamCount: number
  selectedTeamsStillEligible: boolean
  workforceBlockers: string[]
  invalidatedPreparationSections: string[]
  reviewRequiredAreas: string[]
  blockers: string[]
}

export type CruiseRecord = {
  expectedPassengerCount?: number | null
  passengerScaleImpact?: PassengerScaleImpact | null
  itineraryMode?: 'FIXED' | 'CUSTOM'
  plannedScope?: 'DOMESTIC' | 'INTERNATIONAL'

  revision?: number | null
  cruiseId: string
  cruiseCode: string
  cruiseName: string
  shipId: string | null
  cruiseType: CruiseType
  departureDatetime: string
  returnDatetime: string
  bookingOpensAt?: string | null
  bookingClosesAt?: string | null
  departurePortId: string
  returnPortId: string
  status: CruiseStatus
  createdAt: string
  updatedAt: string
  sourceTripId?: string | null
  sourceTripCode?: string | null
  sourceVersionId?: string | null
  sourceVersionNumber?: number | null
  saleStopped?: boolean | null
  stoppedAt?: string | null
  stoppedByUsername?: string | null
  stopReason?: string | null
  stopEvidence?: string | null
  stopScope?: string | null
  stopEventIdentity?: string | null
  openedForSaleAt?: string | null
}

export type CruiseDraft = Omit<
  CruiseRecord,
  'cruiseId' | 'status' | 'createdAt' | 'updatedAt' | 'shipId' | 'cruiseType' | 'sourceTripId' | 'sourceTripCode' | 'sourceVersionNumber'
> & { cruiseType: CruiseType | ''; shipId?: string | null; expectedSourceVersionRevision?: number | null; creationPayloadVersion?:2|3 }

export type ShipRecord = {
  shipId: string
  shipCode: string
  shipName: string
  status: ShipStatus
  totalCapacity: number
  totalDecks: number
  commissionDate: string | null
  createdAt: string
  updatedAt: string
}

export type PortRecord = {
  portId: string
  portCode: string | null
  portName: string
  countryCode: string
  timeZoneId: string
  status: 'ACTIVE' | 'INACTIVE' | 'UNKNOWN'
}
