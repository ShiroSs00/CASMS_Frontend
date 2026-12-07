import type { ItineraryDayRole } from '@/domain/itinerary-day'
/** Java DTO contract: com.casms.trip.dto; reconciled against local Backend source. */
export type EntryLocation = { referenceShipId?: string | null; referenceShipName?: string | null; category?: string | null; categoryName?: string | null; categoryIcon?: string | null; deckId?: string | null; deckNumber?: number | null; deckName?: string | null; cabinId?: string | null; cabinNumber?: string | null; roomName?: string | null; locationType?: string | null; displayLocation?: string | null }
export type EntryDisplayField = 'referenceShipId' | 'referenceShipName' | 'categoryName' | 'categoryIcon' | 'deckNumber' | 'deckName' | 'cabinNumber' | 'roomName' | 'locationType' | 'displayLocation' | 'destinationName'
export type EntryResponseOnlyField =
  | 'entryId'
  | 'dayId'
  | 'stopId'
  | 'sourceActivityTitle'
  | 'sourceExcursionTitle'
  | 'supplierId'
  | 'supplierName'
  | 'serviceName'
  | EntryDisplayField
export type StopResponseOnlyField =
  | 'stopId'
  | 'portCode'
  | 'portName'
  | 'destinationName'
  | 'countryCode'
  | 'domesticRegion'
  | 'timeZoneId'
  | 'historicalPortFactsCaptured'
export type CurrentDay = { dayId?: string; dayNumber: number; dayRole?: ItineraryDayRole; departurePortId?: string | null; departurePortName?: string | null; plannedDepartureTime?: string | null; dayType: 'SEA_DAY' | 'PORT_DAY' | null; shipTimeZoneId: string; title: string | null; description: string | null }
export type DestinationVisit = {visitId?:string;clientKey:string;destinationId:string;destinationName?:string|null;sequence:number}
export type CurrentStop = { visits?:DestinationVisit[]; historicalPortFactsCaptured?:boolean; stopId?: string; clientKey: string; portId: string; portCode?: string | null; destinationId?: string | null; destinationName?:string|null; portName?: string; countryCode?:string; domesticRegion?:string | null; timeZoneId?: string; stopOrder: number; arrivalDayNumber: number; plannedArrivalTime: string | null; departureDayNumber: number; plannedDepartureTime: string | null; callType: 'NORMAL' | 'LATE_NIGHT' | 'OVERNIGHT'; arrivalMethod: 'BERTH' | 'TENDER'; allAboardDayNumber: number | null; allAboardTime: string | null; isEmbarkation: boolean; isDisembarkation: boolean; disembarkationDayNumber?:number|null; disembarkationStartTime?:string|null; disembarkationMinutes?:number|null }
export type CurrentEntry = EntryLocation & { entryId?: string; dayId?: string | null; stopId?: string | null; clientKey: string; dayNumber: number; kind: 'ONBOARD_ACTIVITY' | 'SHORE_EXCURSION' | 'SERVING_WINDOW'; stopClientKey: string | null; serviceId: string | null; serviceName?: string | null; sourceActivityId?: string | null; sourceActivityTitle?: string | null; sourceExcursionId?: string | null; sourceExcursionTitle?: string | null; supplierId?: string | null; supplierName?: string | null; seriesClientKey?: string | null; destinationId?: string | null; destinationName?:string|null; title: string; startDayNumber: number; plannedStartTime: string; endDayNumber: number; plannedEndTime: string; timeZoneId: string; locationText: string | null; meetingPoint: string | null; notes: string | null }
export type VersionSummary = { versionId: string; versionNumber: number; revision: number; status: 'DRAFT' | 'IN_REVIEW' | 'PUBLISHED' | 'CANCELLED'; creatorId?: string | null; creatorName?:string|null; submitterId?: string | null; submitterName?:string|null; submittedAt?:string|null; rejectionReason?: string | null }
export type CurrentVersion = VersionSummary & { tripId: string; tripCode?:string|null; publishedBy?:string|null;publishedByName?:string|null;publishedAt?:string|null;sourceVersionId?:string|null;createdAt?:string|null;updatedAt?:string|null; days: CurrentDay[]; stops: CurrentStop[]; entries: CurrentEntry[] }
export type CurrentTrip = { earliestDeparture?: string | null; latestDeparture?: string | null; tripId: string; tripCode: string; name: string; description?: string | null; durationDays: number; durationNights: number; tripType: 'ROUND_TRIP' | 'ONE_WAY' | null; durationGroup?: 'SHORT' | 'LONG'; domesticRegions?: string[] | null; countryCodes?: string[] | null; plannedScope?: string | null; status: 'DRAFT' | 'READY' | 'ARCHIVED'; revision: number; structuralLockedAt?: string | null; createdByUserId?: string | null; latestVersionNumber?: number; latestVersionStatus?: VersionSummary['status']; updatedAt?: string; versions?: VersionSummary[] }
export type CurrentSaveEntry = Omit<CurrentEntry, EntryResponseOnlyField | 'dayNumber' | 'title' | 'startDayNumber' | 'endDayNumber' | 'plannedEndTime' | 'locationText' | 'meetingPoint' | 'notes'> & {
  dayNumber?: number
  title?: string
  startDayNumber?: number
  endDayNumber?: number
  plannedEndTime?: string
  locationText?: string | null
  meetingPoint?: string | null
  notes?: string | null
}
export type CurrentSaveStop = Omit<CurrentStop, StopResponseOnlyField>
export type CurrentSaveContent = { expectedRevision: number; days: Omit<CurrentDay, 'dayId' | 'departurePortName'>[]; stops: CurrentSaveStop[]; entries: CurrentSaveEntry[] }

