/**
 * P04-03B & P04-04C Pure Booking Selection, Multi-Cabin Allocation & Passenger Validation.
 * Single source of truth for cruiseId, servicePackageId, rooms, totalPassengers, selectionVersion, quote & passengers.
 * Pure module (zero React/DOM imports) for direct Node testability.
 */

import type {
  PublicAvailableCabin,
  PublicCruiseQuoteResponse,
} from '../api/clean-core-public-booking-api.ts'
import type { BookingCreateRequest } from '../api/clean-core-bookings-api.ts'
import type { PassengerProfileView } from '../api/clean-core-passenger-api.ts'

export type SelectedCabinRoom = {
  cruiseCabinId: string
  cabinTypeId: string
  cabinCode: string
  cabinTypeName: string
  minOccupancy: number
  maxOccupancy: number
  approvedRoomPriceVnd: number
  passengerCount: number
  deckCode?: string | null
  deckName?: string | null
}

export type CheckoutPassengerSlot = {
  slotId: string
  cruiseCabinId: string
  fullName: string
  dateOfBirth: string
  nationality: string
  identityDocumentType: string
  identityDocumentNumber: string
  contactPhone: string
}

export type BookingSelectionState = {
  cruiseId: string | null
  servicePackageId: string | null
  totalPassengers: number
  rooms: readonly SelectedCabinRoom[]
  selectionVersion: number
  quote: PublicCruiseQuoteResponse | null
  quoteForVersion: number | null
  passengers: readonly CheckoutPassengerSlot[]
  unassignedPassengers: readonly CheckoutPassengerSlot[]
  bookerIsPassenger: boolean
  bookerContactEmail: string
}

let slotCounter = 1
function nextSlotId(): string {
  const id = `pax-slot-${slotCounter}`
  slotCounter += 1
  return id
}

export function createEmptyBookingSelection(cruiseId: string | null = null): BookingSelectionState {
  return {
    cruiseId,
    servicePackageId: null,
    totalPassengers: 2,
    rooms: [],
    selectionVersion: 1,
    quote: null,
    quoteForVersion: null,
    passengers: [],
    unassignedPassengers: [],
    bookerIsPassenger: false,
    bookerContactEmail: '',
  }
}

export type BookingSelectionAction =
  | { type: 'SET_CRUISE'; cruiseId: string; initialPassengers?: number }
  | { type: 'SET_TOTAL_PASSENGERS'; totalPassengers: number }
  | { type: 'SET_PACKAGE'; servicePackageId: string }
  | { type: 'ADD_CABIN'; cabin: PublicAvailableCabin; passengerCount?: number }
  | { type: 'REMOVE_CABIN'; cruiseCabinId: string }
  | { type: 'SET_ROOM_PASSENGER_COUNT'; cruiseCabinId: string; passengerCount: number }
  | { type: 'APPLY_SUGGESTION'; rooms: readonly SelectedCabinRoom[] }
  | { type: 'RECONCILE_INVENTORY'; availableCabins: readonly PublicAvailableCabin[] }
  | { type: 'SET_QUOTE'; quote: PublicCruiseQuoteResponse; forVersion: number }
  | { type: 'INVALIDATE_QUOTE' }
  | { type: 'SYNC_PASSENGER_SLOTS' }
  | { type: 'UPDATE_PASSENGER'; slotId: string; patch: Partial<Omit<CheckoutPassengerSlot, 'slotId' | 'cruiseCabinId'>> }
  | { type: 'MOVE_PASSENGER_TO_ROOM'; slotId: string; targetCabinId: string }
  | { type: 'SET_BOOKER_IS_PASSENGER'; value: boolean }
  | { type: 'APPLY_PROFILE_TO_PASSENGER'; slotId: string; profile: PassengerProfileView }
  | { type: 'SET_BOOKER_EMAIL'; email: string }
  | { type: 'CLEAR_PRIVATE_DATA' }
  | { type: 'RESET_ALL' }

function makeBlankSlot(cruiseCabinId: string): CheckoutPassengerSlot {
  return {
    slotId: nextSlotId(),
    cruiseCabinId,
    fullName: '',
    dateOfBirth: '',
    nationality: 'VN',
    identityDocumentType: '',
    identityDocumentNumber: '',
    contactPhone: '',
  }
}

/**
 * Synchronizes CheckoutPassengerSlot[] to match exact rooms[].passengerCount
 * while preserving entered PII (pulling from unassignedPassengers when rooms are added back).
 */
export function syncPassengerSlotsForRooms(
  rooms: readonly SelectedCabinRoom[],
  existingPassengers: readonly CheckoutPassengerSlot[],
  existingUnassigned: readonly CheckoutPassengerSlot[],
): { passengers: CheckoutPassengerSlot[]; unassignedPassengers: CheckoutPassengerSlot[] } {
  const byRoom = new Map<string, CheckoutPassengerSlot[]>()
  const overflow: CheckoutPassengerSlot[] = [...existingUnassigned]

  const validRoomIds = new Set(rooms.map(r => r.cruiseCabinId))
  for (const slot of existingPassengers) {
    if (!validRoomIds.has(slot.cruiseCabinId)) {
      if (hasEnteredData(slot)) overflow.push(slot)
      continue
    }
    const list = byRoom.get(slot.cruiseCabinId) ?? []
    list.push(slot)
    byRoom.set(slot.cruiseCabinId, list)
  }

  const nextPassengers: CheckoutPassengerSlot[] = []
  for (const room of rooms) {
    const current = byRoom.get(room.cruiseCabinId) ?? []
    if (current.length > room.passengerCount) {
      nextPassengers.push(...current.slice(0, room.passengerCount))
      for (const extra of current.slice(room.passengerCount)) {
        if (hasEnteredData(extra)) overflow.push(extra)
      }
    } else {
      nextPassengers.push(...current)
      let need = room.passengerCount - current.length
      while (need > 0) {
        const reused = overflow.shift()
        if (reused) {
          nextPassengers.push({ ...reused, cruiseCabinId: room.cruiseCabinId })
        } else {
          nextPassengers.push(makeBlankSlot(room.cruiseCabinId))
        }
        need -= 1
      }
    }
  }

  return { passengers: nextPassengers, unassignedPassengers: overflow }
}

function hasEnteredData(slot: CheckoutPassengerSlot): boolean {
  return Boolean(
    slot.fullName.trim()
      || slot.dateOfBirth.trim()
      || slot.identityDocumentNumber.trim()
      || slot.contactPhone.trim(),
  )
}

export function bookingSelectionReducer(
  state: BookingSelectionState,
  action: BookingSelectionAction,
): BookingSelectionState {
  switch (action.type) {
    case 'SET_CRUISE': {
      if (state.cruiseId === action.cruiseId) return state
      const fresh = createEmptyBookingSelection(action.cruiseId)
      if (action.initialPassengers && Number.isInteger(action.initialPassengers) && action.initialPassengers >= 1) {
        fresh.totalPassengers = action.initialPassengers
      }
      return fresh
    }

    case 'SET_TOTAL_PASSENGERS': {
      const nextCount = Math.max(1, Math.floor(action.totalPassengers))
      if (nextCount === state.totalPassengers) return state
      return {
        ...state,
        totalPassengers: nextCount,
        selectionVersion: state.selectionVersion + 1,
        quote: null,
        quoteForVersion: null,
      }
    }

    case 'SET_PACKAGE': {
      if (state.servicePackageId === action.servicePackageId) return state
      return {
        ...state,
        servicePackageId: action.servicePackageId,
        selectionVersion: state.selectionVersion + 1,
        quote: null,
        quoteForVersion: null,
      }
    }

    case 'ADD_CABIN': {
      const { cabin } = action
      if (!cabin.available) return state
      if (state.rooms.some(r => r.cruiseCabinId === cabin.cruiseCabinId)) return state

      const assignedSoFar = state.rooms.reduce((sum, r) => sum + r.passengerCount, 0)
      const remaining = Math.max(0, state.totalPassengers - assignedSoFar)
      const defaultPax = action.passengerCount !== undefined
        ? Math.min(cabin.maxOccupancy, Math.max(cabin.minOccupancy, Math.floor(action.passengerCount)))
        : Math.min(cabin.maxOccupancy, Math.max(cabin.minOccupancy, remaining || cabin.minOccupancy))

      const nextRooms: SelectedCabinRoom[] = [
        ...state.rooms,
        {
          cruiseCabinId: cabin.cruiseCabinId,
          cabinTypeId: cabin.cabinTypeId,
          cabinCode: cabin.cabinCode,
          cabinTypeName: cabin.cabinTypeName,
          minOccupancy: cabin.minOccupancy,
          maxOccupancy: cabin.maxOccupancy,
          approvedRoomPriceVnd: cabin.approvedRoomPriceVnd,
          passengerCount: defaultPax,
          ...(cabin.deckCode !== undefined ? { deckCode: cabin.deckCode } : {}),
          ...(cabin.deckName !== undefined ? { deckName: cabin.deckName } : {}),
        },
      ]
      const synced = syncPassengerSlotsForRooms(nextRooms, state.passengers, state.unassignedPassengers)
      return {
        ...state,
        rooms: nextRooms,
        passengers: synced.passengers,
        unassignedPassengers: synced.unassignedPassengers,
        selectionVersion: state.selectionVersion + 1,
        quote: null,
        quoteForVersion: null,
      }
    }

    case 'REMOVE_CABIN': {
      const nextRooms = state.rooms.filter(r => r.cruiseCabinId !== action.cruiseCabinId)
      if (nextRooms.length === state.rooms.length) return state
      const synced = syncPassengerSlotsForRooms(nextRooms, state.passengers, state.unassignedPassengers)
      return {
        ...state,
        rooms: nextRooms,
        passengers: synced.passengers,
        unassignedPassengers: synced.unassignedPassengers,
        selectionVersion: state.selectionVersion + 1,
        quote: null,
        quoteForVersion: null,
      }
    }

    case 'SET_ROOM_PASSENGER_COUNT': {
      const target = state.rooms.find(r => r.cruiseCabinId === action.cruiseCabinId)
      if (!target) return state
      const clamped = Math.min(target.maxOccupancy, Math.max(target.minOccupancy, Math.floor(action.passengerCount)))
      if (clamped === target.passengerCount) return state
      const nextRooms = state.rooms.map(r =>
        r.cruiseCabinId === action.cruiseCabinId ? { ...r, passengerCount: clamped } : r,
      )
      const synced = syncPassengerSlotsForRooms(nextRooms, state.passengers, state.unassignedPassengers)
      return {
        ...state,
        rooms: nextRooms,
        passengers: synced.passengers,
        unassignedPassengers: synced.unassignedPassengers,
        selectionVersion: state.selectionVersion + 1,
        quote: null,
        quoteForVersion: null,
      }
    }

    case 'APPLY_SUGGESTION': {
      const synced = syncPassengerSlotsForRooms(action.rooms, state.passengers, state.unassignedPassengers)
      return {
        ...state,
        rooms: [...action.rooms],
        passengers: synced.passengers,
        unassignedPassengers: synced.unassignedPassengers,
        selectionVersion: state.selectionVersion + 1,
        quote: null,
        quoteForVersion: null,
      }
    }

    case 'RECONCILE_INVENTORY': {
      const map = new Map(action.availableCabins.filter(c => c.available).map(c => [c.cruiseCabinId, c]))
      let changed = false
      const kept: SelectedCabinRoom[] = []
      for (const room of state.rooms) {
        const fresh = map.get(room.cruiseCabinId)
        if (!fresh) {
          changed = true
          continue
        }
        const nextPax = Math.min(fresh.maxOccupancy, Math.max(fresh.minOccupancy, room.passengerCount))
        if (
          fresh.approvedRoomPriceVnd !== room.approvedRoomPriceVnd
          || fresh.minOccupancy !== room.minOccupancy
          || fresh.maxOccupancy !== room.maxOccupancy
          || nextPax !== room.passengerCount
        ) {
          changed = true
        }
        kept.push({
          ...room,
          minOccupancy: fresh.minOccupancy,
          maxOccupancy: fresh.maxOccupancy,
          approvedRoomPriceVnd: fresh.approvedRoomPriceVnd,
          passengerCount: nextPax,
          ...(fresh.deckCode !== undefined ? { deckCode: fresh.deckCode } : {}),
          ...(fresh.deckName !== undefined ? { deckName: fresh.deckName } : {}),
        })
      }
      if (!changed) return state
      const synced = syncPassengerSlotsForRooms(kept, state.passengers, state.unassignedPassengers)
      return {
        ...state,
        rooms: kept,
        passengers: synced.passengers,
        unassignedPassengers: synced.unassignedPassengers,
        selectionVersion: state.selectionVersion + 1,
        quote: null,
        quoteForVersion: null,
      }
    }

    case 'SET_QUOTE': {
      if (action.forVersion !== state.selectionVersion) {
        // Stale out-of-order response MUST be discarded
        return state
      }
      return {
        ...state,
        quote: action.quote,
        quoteForVersion: action.forVersion,
      }
    }

    case 'INVALIDATE_QUOTE':
      return {
        ...state,
        quote: null,
        quoteForVersion: null,
      }

    case 'SYNC_PASSENGER_SLOTS': {
      const synced = syncPassengerSlotsForRooms(state.rooms, state.passengers, state.unassignedPassengers)
      return {
        ...state,
        passengers: synced.passengers,
        unassignedPassengers: synced.unassignedPassengers,
      }
    }

    case 'UPDATE_PASSENGER': {
      return {
        ...state,
        passengers: state.passengers.map(p =>
          p.slotId === action.slotId ? { ...p, ...action.patch } : p,
        ),
      }
    }

    case 'MOVE_PASSENGER_TO_ROOM': {
      const moving = state.passengers.find(p => p.slotId === action.slotId)
      if (!moving || moving.cruiseCabinId === action.targetCabinId) return state
      const sourceRoom = state.rooms.find(r => r.cruiseCabinId === moving.cruiseCabinId)
      const targetRoom = state.rooms.find(r => r.cruiseCabinId === action.targetCabinId)
      if (!sourceRoom || !targetRoom) return state

      const sourceCount = state.passengers.filter(p => p.cruiseCabinId === sourceRoom.cruiseCabinId).length
      const targetCount = state.passengers.filter(p => p.cruiseCabinId === targetRoom.cruiseCabinId).length
      if (sourceCount - 1 < sourceRoom.minOccupancy || targetCount + 1 > targetRoom.maxOccupancy) {
        return state
      }

      const nextPassengers = state.passengers.map(p =>
        p.slotId === action.slotId ? { ...p, cruiseCabinId: action.targetCabinId } : p,
      )
      const nextRooms = state.rooms.map(r => {
        if (r.cruiseCabinId === sourceRoom.cruiseCabinId) return { ...r, passengerCount: sourceCount - 1 }
        if (r.cruiseCabinId === targetRoom.cruiseCabinId) return { ...r, passengerCount: targetCount + 1 }
        return r
      })
      return {
        ...state,
        rooms: nextRooms,
        passengers: nextPassengers,
        selectionVersion: state.selectionVersion + 1,
        quote: null,
        quoteForVersion: null,
      }
    }

    case 'SET_BOOKER_IS_PASSENGER':
      return { ...state, bookerIsPassenger: action.value }

    case 'APPLY_PROFILE_TO_PASSENGER': {
      // R2-03: Fill only empty fields from profile; never overwrite data the customer already typed.
      return {
        ...state,
        passengers: state.passengers.map(p => {
          if (p.slotId !== action.slotId) return p
          return {
            ...p,
            fullName: p.fullName.trim() ? p.fullName : (action.profile.fullName ?? p.fullName),
            dateOfBirth: p.dateOfBirth.trim() ? p.dateOfBirth : (action.profile.dateOfBirth ?? p.dateOfBirth),
            nationality: p.nationality.trim() && p.nationality !== 'VN'
              ? p.nationality
              : (action.profile.nationality ?? p.nationality),
            contactPhone: p.contactPhone.trim() ? p.contactPhone : (action.profile.normalizedPhone ?? p.contactPhone),
          }
        }),
        bookerContactEmail: state.bookerContactEmail.trim()
          ? state.bookerContactEmail
          : (action.profile.personalEmail ?? ''),
      }
    }

    case 'SET_BOOKER_EMAIL':
      return { ...state, bookerContactEmail: action.email }

    case 'CLEAR_PRIVATE_DATA':
      return {
        ...state,
        passengers: [],
        unassignedPassengers: [],
        bookerIsPassenger: false,
        bookerContactEmail: '',
      }

    case 'RESET_ALL':
      return createEmptyBookingSelection(null)
  }
}

export type SelectionValidationResult = {
  valid: boolean
  assignedCount: number
  unassignedCount: number
  overflowCount: number
  message: string | null
}

export function validateSelectionForQuote(
  state: Pick<BookingSelectionState, 'servicePackageId' | 'rooms' | 'totalPassengers'>,
  remainingPassengerCapacity: number,
): SelectionValidationResult {
  const assignedCount = state.rooms.reduce((sum, r) => sum + r.passengerCount, 0)
  const unassignedCount = Math.max(0, state.totalPassengers - assignedCount)
  const overflowCount = Math.max(0, assignedCount - state.totalPassengers)

  if (!state.servicePackageId) {
    return {
      valid: false,
      assignedCount,
      unassignedCount,
      overflowCount,
      message: 'Vui lòng chọn một gói dịch vụ chung áp dụng cho toàn bộ đoàn.',
    }
  }
  if (!Number.isInteger(state.totalPassengers) || state.totalPassengers < 1) {
    return {
      valid: false,
      assignedCount,
      unassignedCount,
      overflowCount,
      message: 'Số lượng hành khách phải từ 1 trở lên.',
    }
  }
  if (state.totalPassengers > remainingPassengerCapacity) {
    return {
      valid: false,
      assignedCount,
      unassignedCount,
      overflowCount,
      message: `Chuyến hiện còn tối đa ${remainingPassengerCapacity} chỗ hành khách.`,
    }
  }
  if (state.rooms.length === 0) {
    return {
      valid: false,
      assignedCount,
      unassignedCount,
      overflowCount,
      message: 'Vui lòng chọn ít nhất một phòng cụ thể.',
    }
  }
  const seen = new Set<string>()
  for (const room of state.rooms) {
    if (seen.has(room.cruiseCabinId)) {
      return {
        valid: false,
        assignedCount,
        unassignedCount,
        overflowCount,
        message: `Phòng ${room.cabinCode} bị chọn trùng lặp.`,
      }
    }
    seen.add(room.cruiseCabinId)
    if (
      !Number.isInteger(room.passengerCount)
      || room.passengerCount < room.minOccupancy
      || room.passengerCount > room.maxOccupancy
    ) {
      return {
        valid: false,
        assignedCount,
        unassignedCount,
        overflowCount,
        message: `Phòng ${room.cabinCode} nhận từ ${room.minOccupancy} đến ${room.maxOccupancy} hành khách.`,
      }
    }
  }
  if (unassignedCount > 0) {
    return {
      valid: false,
      assignedCount,
      unassignedCount,
      overflowCount,
      message: `Đã xếp ${assignedCount}/${state.totalPassengers} khách · Còn ${unassignedCount} khách cần phòng.`,
    }
  }
  if (overflowCount > 0) {
    return {
      valid: false,
      assignedCount,
      unassignedCount,
      overflowCount,
      message: `Số khách đã phân bổ (${assignedCount}) đang vượt tổng số khách của nhóm (${state.totalPassengers}).`,
    }
  }
  return {
    valid: true,
    assignedCount,
    unassignedCount: 0,
    overflowCount: 0,
    message: null,
  }
}

/**
 * Proposes a feasible multi-cabin allocation for totalPassengers respecting each cabin's min/max occupancy.
 * Never guarantees availability; must only be applied after explicit customer confirmation.
 */
export function suggestCabinAllocation(
  availableCabins: readonly PublicAvailableCabin[],
  totalPassengers: number,
  remainingPassengerCapacity: number,
): SelectedCabinRoom[] | null {
  if (!Number.isInteger(totalPassengers) || totalPassengers < 1 || totalPassengers > remainingPassengerCapacity) {
    return null
  }
  const pool = availableCabins
    .filter(c => c.available && c.minOccupancy >= 1 && c.maxOccupancy >= c.minOccupancy)
    .sort((a, b) => a.approvedRoomPriceVnd - b.approvedRoomPriceVnd || a.cabinCode.localeCompare(b.cabinCode))

  if (pool.length === 0) return null

  // Bounded DFS/backtracking to find a valid exact split (prefers fewest rooms / lowest price)
  const chosen: SelectedCabinRoom[] = []
  let steps = 0
  const MAX_STEPS = 4000

  function backtrack(index: number, remaining: number): boolean {
    if (remaining === 0) return true
    if (index >= pool.length || steps > MAX_STEPS) return false
    steps += 1

    const cabin = pool[index]
    const maxTry = Math.min(cabin.maxOccupancy, remaining)
    for (let pax = maxTry; pax >= cabin.minOccupancy; pax -= 1) {
      chosen.push({
        cruiseCabinId: cabin.cruiseCabinId,
        cabinTypeId: cabin.cabinTypeId,
        cabinCode: cabin.cabinCode,
        cabinTypeName: cabin.cabinTypeName,
        minOccupancy: cabin.minOccupancy,
        maxOccupancy: cabin.maxOccupancy,
        approvedRoomPriceVnd: cabin.approvedRoomPriceVnd,
        passengerCount: pax,
        ...(cabin.deckCode !== undefined ? { deckCode: cabin.deckCode } : {}),
        ...(cabin.deckName !== undefined ? { deckName: cabin.deckName } : {}),
      })
      if (backtrack(index + 1, remaining - pax)) return true
      chosen.pop()
    }
    return backtrack(index + 1, remaining)
  }

  return backtrack(0, totalPassengers) ? [...chosen] : null
}

export type PassengerFieldErrors = {
  fullName?: string
  dateOfBirth?: string
  nationality?: string
  identityDocumentType?: string
  identityDocumentNumber?: string
  contactPhone?: string
}

function codePointLength(value: string): number {
  return Array.from(value).length
}

export function isValidRealCalendarDate(isoDate: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim())
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return false
  const d = new Date(Date.UTC(year, month - 1, day))
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day
}

export function todayIctIsoDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const y = parts.find(p => p.type === 'year')?.value ?? '2026'
  const m = parts.find(p => p.type === 'month')?.value ?? '01'
  const d = parts.find(p => p.type === 'day')?.value ?? '01'
  return `${y}-${m}-${d}`
}

export function normalizePassengerContactPhone(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (trimmed.length < 8 || trimmed.length > 40 || !/^[0-9+\s().-]+$/.test(trimmed)) {
    return null
  }
  const compact = trimmed.replace(/[\s().-]/g, '')
  if (/^0[35789]\d{8}$/.test(compact)) {
    return `+84${compact.slice(1)}`
  }
  if (/^84[35789]\d{8}$/.test(compact)) {
    return `+${compact}`
  }
  if (/^\+[1-9]\d{7,14}$/.test(compact)) {
    return compact
  }
  if (/^00[1-9]\d{7,14}$/.test(compact)) {
    return `+${compact.slice(2)}`
  }
  return null
}

export function validatePassengerSlot(
  slot: Pick<
    CheckoutPassengerSlot,
    'fullName' | 'dateOfBirth' | 'nationality' | 'identityDocumentType' | 'identityDocumentNumber' | 'contactPhone'
  >,
  todayIso: string = todayIctIsoDate(),
): PassengerFieldErrors {
  const errors: PassengerFieldErrors = {}
  const fullName = slot.fullName.trim()
  if (!fullName) {
    errors.fullName = 'Vui lòng nhập họ và tên hành khách.'
  } else if (codePointLength(fullName) > 200) {
    errors.fullName = 'Họ và tên không vượt quá 200 ký tự.'
  }

  const dob = slot.dateOfBirth.trim()
  if (!dob) {
    errors.dateOfBirth = 'Vui lòng nhập ngày sinh theo định dạng dd/MM/yyyy.'
  } else if (dob.startsWith('PARTIAL:') || dob.startsWith('INVALID:') || !isValidRealCalendarDate(dob)) {
    errors.dateOfBirth = 'Ngày sinh chưa hợp lệ. Vui lòng nhập đúng định dạng dd/MM/yyyy.'
  } else if (dob > todayIso) {
    errors.dateOfBirth = 'Ngày sinh không được ở tương lai.'
  }

  const nat = slot.nationality.trim().toUpperCase()
  if (!nat) {
    errors.nationality = 'Vui lòng nhập mã quốc tịch (2 chữ cái, ví dụ VN).'
  } else if (!/^[A-Z]{2}$/.test(nat)) {
    errors.nationality = 'Mã quốc tịch phải gồm đúng 2 chữ cái in hoa theo chuẩn ISO (ví dụ VN, US, JP).'
  }

  const docType = (slot.identityDocumentType ?? '').trim()
  if (docType && codePointLength(docType) > 32) {
    errors.identityDocumentType = 'Loại giấy tờ không vượt quá 32 ký tự.'
  }
  const docNum = (slot.identityDocumentNumber ?? '').trim()
  if (docNum && codePointLength(docNum) > 80) {
    errors.identityDocumentNumber = 'Số giấy tờ không vượt quá 80 ký tự.'
  }
  if (docType && !docNum) {
    errors.identityDocumentNumber = 'Vui lòng nhập số giấy tờ tương ứng với loại giấy tờ đã chọn.'
  } else if (docNum && !docType) {
    errors.identityDocumentType = 'Vui lòng chọn loại giấy tờ tương ứng với số giấy tờ đã nhập.'
  }
  const phone = (slot.contactPhone ?? '').trim()
  if (phone) {
    if (codePointLength(phone) > 40) {
      errors.contactPhone = 'Số điện thoại không vượt quá 40 ký tự.'
    } else if (!normalizePassengerContactPhone(phone)) {
      errors.contactPhone = 'Số điện thoại chưa đúng định dạng (di động VN 10 số bắt đầu 03/05/07/08/09 hoặc mã quốc tế +...).'
    }
  }
  return errors
}

export type CheckoutValidationResult = {
  valid: boolean
  bookerEmailError?: string
  passengerErrors: Record<string, PassengerFieldErrors>
  summaryError?: string
}

export function validateCheckoutForm(
  state: BookingSelectionState,
  todayIso: string = todayIctIsoDate(),
): CheckoutValidationResult {
  const passengerErrors: Record<string, PassengerFieldErrors> = {}
  let valid = true

  let bookerEmailError: string | undefined
  if (state.bookerContactEmail.trim()) {
    const email = state.bookerContactEmail.trim()
    if (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email) || email.length > 254) {
      bookerEmailError = 'Email liên hệ chưa đúng định dạng.'
      valid = false
    }
  }

  if (!state.cruiseId || !state.servicePackageId || state.rooms.length === 0) {
    return {
      valid: false,
      bookerEmailError,
      passengerErrors,
      summaryError: 'Thiếu thông tin chuyến, gói dịch vụ hoặc phòng đã chọn.',
    }
  }

  if (state.unassignedPassengers.length > 0) {
    return {
      valid: false,
      bookerEmailError,
      passengerErrors,
      summaryError: `Còn ${state.unassignedPassengers.length} hành khách chưa được xếp vào phòng (có thể phòng trước đó vừa hết chỗ). Vui lòng quay lại chọn thêm phòng hoặc điều chỉnh số khách trước khi tiếp tục.`,
    }
  }

  for (const room of state.rooms) {
    const roomPax = state.passengers.filter(p => p.cruiseCabinId === room.cruiseCabinId)
    if (roomPax.length !== room.passengerCount) {
      return {
        valid: false,
        bookerEmailError,
        passengerErrors,
        summaryError: `Số phiếu hành khách ở phòng ${room.cabinCode} chưa khớp số người đã chọn.`,
      }
    }
  }

  const phoneSlots = new Map<string, string[]>()
  for (const slot of state.passengers) {
    const errs = validatePassengerSlot(slot, todayIso)
    if (
      errs.fullName
      || errs.dateOfBirth
      || errs.nationality
      || errs.identityDocumentType
      || errs.identityDocumentNumber
      || errs.contactPhone
    ) {
      passengerErrors[slot.slotId] = errs
      valid = false
    }
    if (!errs.contactPhone) {
      const normalized = normalizePassengerContactPhone(slot.contactPhone)
      if (normalized) {
        const list = phoneSlots.get(normalized) ?? []
        list.push(slot.slotId)
        phoneSlots.set(normalized, list)
      }
    }
  }

  for (const collidingIds of phoneSlots.values()) {
    if (collidingIds.length < 2) continue
    valid = false
    for (const slotId of collidingIds) {
      passengerErrors[slotId] = {
        ...passengerErrors[slotId],
        contactPhone:
          'Số điện thoại này đang trùng với hành khách khác trong cùng đơn. Mỗi hành khách cần dùng số riêng (trẻ em dưới 18 tuổi có thể để trống để người đặt quản lý trực tiếp).',
      }
    }
  }

  return { valid, bookerEmailError, passengerErrors }
}

export type SubmittedBookingRoomSnapshot = {
  cruiseCabinId: string
  cabinCode: string
  passengerSlotIds: readonly string[]
}

export type SubmittedBookingSnapshot = {
  rooms: readonly SubmittedBookingRoomSnapshot[]
}

export function buildBookingCreateSubmissionFromState(state: BookingSelectionState): {
  requestBody: BookingCreateRequest
  snapshot: SubmittedBookingSnapshot
} | null {
  if (!state.cruiseId || !state.servicePackageId || state.rooms.length === 0) return null
  const snapshotRooms: SubmittedBookingRoomSnapshot[] = []
  const requestRooms = state.rooms.map(room => {
    const roomSlots = state.passengers.filter(p => p.cruiseCabinId === room.cruiseCabinId)
    snapshotRooms.push({
      cruiseCabinId: room.cruiseCabinId,
      cabinCode: room.cabinCode,
      passengerSlotIds: roomSlots.map(s => s.slotId),
    })
    return {
      cruiseCabinId: room.cruiseCabinId,
      passengers: roomSlots.map(p => ({
        fullName: p.fullName.trim(),
        dateOfBirth: p.dateOfBirth.trim(),
        nationality: p.nationality.trim().toUpperCase(),
        identityDocumentType: p.identityDocumentType.trim() || null,
        identityDocumentNumber: p.identityDocumentNumber.trim() || null,
        contactPhone: p.contactPhone.trim() || null,
      })),
    }
  })
  return {
    requestBody: {
      cruiseId: state.cruiseId,
      servicePackageId: state.servicePackageId,
      rooms: requestRooms,
      bookerContactEmail: state.bookerContactEmail.trim() || null,
    },
    snapshot: { rooms: snapshotRooms },
  }
}

export function buildBookingCreateRequestFromState(state: BookingSelectionState): BookingCreateRequest | null {
  return buildBookingCreateSubmissionFromState(state)?.requestBody ?? null
}

export type PassengerDtoFieldName =
  | 'fullName'
  | 'dateOfBirth'
  | 'nationality'
  | 'identityDocumentType'
  | 'identityDocumentNumber'
  | 'contactPhone'

export type ResolvedBookingFieldTarget =
  | { kind: 'booker_email'; targetId: 'cc-booker-email' }
  | {
      kind: 'passenger_field'
      cruiseCabinId: string
      cabinCode: string
      slotId: string
      passengerIndexInRoom: number
      fieldName: PassengerDtoFieldName
      targetId: string
    }
  | {
      kind: 'room'
      cruiseCabinId: string
      cabinCode: string
      roomIndex: number
    }
  | { kind: 'form_level' }

const PASSENGER_FIELD_INPUT_SUFFIX: Record<PassengerDtoFieldName, string> = {
  fullName: 'name',
  dateOfBirth: 'dob',
  nationality: 'nat',
  identityDocumentType: 'doc-type',
  identityDocumentNumber: 'doc-num',
  contactPhone: 'phone',
}

const PASSENGER_FIELD_REGEX = /^rooms\[(\d+)\]\.passengers\[(\d+)\]\.(fullName|dateOfBirth|nationality|identityDocumentType|identityDocumentNumber|contactPhone)$/
const PASSENGER_OBJECT_REGEX = /^rooms\[(\d+)\]\.passengers\[(\d+)\]$/
const ROOM_FIELD_REGEX = /^rooms\[(\d+)\](?:\.(cruiseCabinId|passengerCount|passengers))?$/

/**
 * Safely maps a BE BookingRuleViolation `field` string (e.g. `rooms[0].passengers[1].dateOfBirth`)
 * to stable DOM target IDs using the EXACT submitted snapshot (never UI card index, never raw selector interpolation).
 */
export function resolveBookingApiFieldTarget(
  field: string | undefined,
  snapshot: SubmittedBookingSnapshot | null,
): ResolvedBookingFieldTarget {
  if (!field || typeof field !== 'string') return { kind: 'form_level' }
  const trimmed = field.trim()
  if (!trimmed) return { kind: 'form_level' }

  if (trimmed === 'bookerContactEmail') {
    return { kind: 'booker_email', targetId: 'cc-booker-email' }
  }

  if (!snapshot) return { kind: 'form_level' }

  const paxFieldMatch = PASSENGER_FIELD_REGEX.exec(trimmed)
  if (paxFieldMatch) {
    const roomIdx = Number(paxFieldMatch[1])
    const paxIdx = Number(paxFieldMatch[2])
    const fieldName = paxFieldMatch[3] as PassengerDtoFieldName
    const room = snapshot.rooms[roomIdx]
    const slotId = room?.passengerSlotIds[paxIdx]
    if (!room || !slotId) return { kind: 'form_level' }
    return {
      kind: 'passenger_field',
      cruiseCabinId: room.cruiseCabinId,
      cabinCode: room.cabinCode,
      slotId,
      passengerIndexInRoom: paxIdx,
      fieldName,
      targetId: `${slotId}-${PASSENGER_FIELD_INPUT_SUFFIX[fieldName]}`,
    }
  }

  const paxObjMatch = PASSENGER_OBJECT_REGEX.exec(trimmed)
  if (paxObjMatch) {
    const roomIdx = Number(paxObjMatch[1])
    const paxIdx = Number(paxObjMatch[2])
    const room = snapshot.rooms[roomIdx]
    const slotId = room?.passengerSlotIds[paxIdx]
    if (!room || !slotId) return { kind: 'form_level' }
    return {
      kind: 'passenger_field',
      cruiseCabinId: room.cruiseCabinId,
      cabinCode: room.cabinCode,
      slotId,
      passengerIndexInRoom: paxIdx,
      fieldName: 'fullName',
      targetId: `${slotId}-name`,
    }
  }

  const roomMatch = ROOM_FIELD_REGEX.exec(trimmed)
  if (roomMatch) {
    const roomIdx = Number(roomMatch[1])
    const room = snapshot.rooms[roomIdx]
    if (!room) return { kind: 'form_level' }
    return {
      kind: 'room',
      cruiseCabinId: room.cruiseCabinId,
      cabinCode: room.cabinCode,
      roomIndex: roomIdx,
    }
  }

  return { kind: 'form_level' }
}
