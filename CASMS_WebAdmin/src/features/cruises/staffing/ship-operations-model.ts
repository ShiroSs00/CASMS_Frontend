import type { CruiseWorkTask } from '../components/CruiseWorkHandoff'
import {
  staffingNeedsReview,
  staffingStatusLabel,
  staffingReadiness,
  type StaffingReadiness,
  type StaffingRequest,
} from './staffing-api'

export type ServiceLocationInboxItem = {
  cruiseId: string
  name: string
  code: string
  pending: number
  shipId?: string | null
  shipName?: string | null
  departureAt?: string | null
  returnAt?: string | null
}

export type ShipOperationBucket = 'ACTIONABLE' | 'NEEDS_REVIEW' | 'TRACKING'

export type ShipOperationCruise = {
  cruiseId: string
  cruiseCode: string
  cruiseName: string
  shipName: string | null
  departureAt: string | null
  returnAt: string | null
  handoffTask: CruiseWorkTask | null
  managedByStaffingReview: boolean
  pendingServiceLocations: number
  staffingRequests: StaffingRequest[]
  primaryStaffing: StaffingRequest | null
  hasActionableStaffing: boolean
  hasActionableLocations: boolean
  hasActionableHandoff: boolean
  isActionable: boolean
  needsReview: boolean
  bucket: ShipOperationBucket
  missingHeadcount: number | null
  uncoveredWindows: number | null
  staffingReadiness: StaffingReadiness
  actionLabels: string[]
  statusLabel: string
  statusTone: 'neutral' | 'info' | 'warning' | 'success' | 'error'
}

export function isShipManagerActionableStaffing(request: StaffingRequest): boolean {
  if (request.workflowVersion === 'V3' && request.status === 'PENDING_SHIP_REVIEW') return true
  return false
}

function pickPrimaryStaffing(requests: StaffingRequest[]): StaffingRequest | null {
  if (!requests.length) return null
  const activeV3 = requests.find(request => request.workflowVersion === 'V3' && !['CANCELLED', 'RETURNED'].includes(request.status))
  if (activeV3) return activeV3
  const actionable = requests.find(isShipManagerActionableStaffing)
  if (actionable) return actionable
  const nonCancelled = requests.filter(r => r.status !== 'CANCELLED')
  const pool = nonCancelled.length ? nonCancelled : requests
  return [...pool].sort((a, b) => b.revision - a.revision)[0] ?? null
}

function parseTimestamp(value: string | null | undefined): number | null {
  if (!value) return null
  const ts = Date.parse(value)
  return Number.isFinite(ts) ? ts : null
}

function compareDepartures(a: string | null, b: string | null, nowMs: number): number {
  const ta = parseTimestamp(a)
  const tb = parseTimestamp(b)
  if (ta === null && tb === null) return 0
  if (ta === null) return 1
  if (tb === null) return -1
  const aUpcoming = ta >= nowMs
  const bUpcoming = tb >= nowMs
  if (aUpcoming && !bUpcoming) return -1
  if (!aUpcoming && bUpcoming) return 1
  // Upcoming: soonest first; Overdue: most recent first
  return aUpcoming ? ta - tb : tb - ta
}

export function aggregateShipOperations(input: {
  handoffTasks: CruiseWorkTask[]
  serviceLocations: ServiceLocationInboxItem[]
  staffingInbox: StaffingRequest[]
  staffingPipeline: StaffingRequest[]
  nowMs?: number
}): ShipOperationCruise[] {
  const nowMs = input.nowMs ?? Date.now()

  type MutableEntry = {
    cruiseId: string
    cruiseCode: string
    cruiseName: string
    shipName: string | null
    departureAt: string | null
    returnAt: string | null
    handoffTask: CruiseWorkTask | null
    pendingServiceLocations: number
    staffingById: Map<string, StaffingRequest>
  }

  const byCruise = new Map<string, MutableEntry>()

  function ensure(
    cruiseId: string,
    defaults: {
      cruiseCode?: string | null
      cruiseName?: string | null
      shipName?: string | null
      departureAt?: string | null
      returnAt?: string | null
    },
  ): MutableEntry {
    const existing = byCruise.get(cruiseId)
    if (existing) {
      if (!existing.cruiseCode && defaults.cruiseCode) existing.cruiseCode = defaults.cruiseCode
      if (!existing.cruiseName && defaults.cruiseName) existing.cruiseName = defaults.cruiseName
      if (!existing.shipName && defaults.shipName) existing.shipName = defaults.shipName
      if (!existing.departureAt && defaults.departureAt) existing.departureAt = defaults.departureAt
      if (!existing.returnAt && defaults.returnAt) existing.returnAt = defaults.returnAt
      return existing
    }
    const created: MutableEntry = {
      cruiseId,
      cruiseCode: defaults.cruiseCode ?? '',
      cruiseName: defaults.cruiseName ?? 'Chuyến khởi hành',
      shipName: defaults.shipName ?? null,
      departureAt: defaults.departureAt ?? null,
      returnAt: defaults.returnAt ?? null,
      handoffTask: null,
      pendingServiceLocations: 0,
      staffingById: new Map(),
    }
    byCruise.set(cruiseId, created)
    return created
  }

  // 1. Staffing inbox & pipeline (keep every distinct requestId per cruiseId)
  for (const req of [...input.staffingInbox, ...input.staffingPipeline]) {
    if (!req.cruiseId) continue
    // Ship Manager does not act on PENDING_ASM unless another source references this cruise
    const entry = ensure(req.cruiseId, {
      cruiseCode: req.cruiseCode,
      cruiseName: req.cruiseName,
      departureAt: req.departure,
      returnAt: req.returning,
    })
    const prev = entry.staffingById.get(req.id)
    if (!prev || req.revision >= prev.revision) {
      entry.staffingById.set(req.id, req)
    }
  }

  // 2. Service location inbox
  for (const item of input.serviceLocations) {
    if (!item.cruiseId) continue
    const entry = ensure(item.cruiseId, {
      cruiseCode: item.code,
      cruiseName: item.name,
      shipName: item.shipName ?? null,
      departureAt: item.departureAt ?? null,
      returnAt: item.returnAt ?? null,
    })
    entry.pendingServiceLocations = Math.max(entry.pendingServiceLocations, item.pending ?? 0)
  }

  // 3. Cruise work handoff inbox (only SHIP group tasks)
  for (const task of input.handoffTasks) {
    if (!task.cruiseId || task.group !== 'SHIP') continue
    const entry = ensure(task.cruiseId, {
      cruiseCode: task.cruiseCode,
      cruiseName: task.cruiseName,
      shipName: task.shipName,
      departureAt: task.departureAt,
      returnAt: task.returnAt,
    })
    if (!entry.handoffTask || task.revision >= entry.handoffTask.revision) {
      entry.handoffTask = task
    }
  }

  const shipInboxIds = new Set(input.staffingInbox.filter(row => row.status === 'PENDING_SHIP_REVIEW').map(row => row.id))
  const rows: ShipOperationCruise[] = []
  for (const entry of byCruise.values()) {
    const staffingRequests = [...entry.staffingById.values()].sort((a, b) => b.revision - a.revision)
    const primaryStaffing = pickPrimaryStaffing(staffingRequests)

    // Hide pure PENDING_ASM entries with no pending service locations and no handoff task
    if (
      primaryStaffing?.status === 'PENDING_ASM'
      && entry.pendingServiceLocations === 0
      && !entry.handoffTask
    ) {
      continue
    }

    const managedByStaffingReview = Boolean(
      primaryStaffing && ((primaryStaffing.workflowVersion === 'V2' && primaryStaffing.status !== 'CANCELLED') ||
        (primaryStaffing.workflowVersion === 'V3' && !['CANCELLED', 'RETURNED'].includes(primaryStaffing.status))),
    )
    const hasActionableStaffing = primaryStaffing?.workflowVersion === 'V3'
      ? primaryStaffing.status === 'PENDING_SHIP_REVIEW' && shipInboxIds.has(primaryStaffing.id)
      : staffingRequests.some(isShipManagerActionableStaffing)
    const hasActionableLocations = entry.pendingServiceLocations > 0
    const hasActionableHandoff = Boolean(
      entry.handoffTask
      && !managedByStaffingReview
      && entry.handoffTask.status !== 'COMPLETED',
    )
    const isActionable = hasActionableStaffing || hasActionableLocations || hasActionableHandoff
    const readiness = staffingReadiness(primaryStaffing)
    const needsReview = Boolean(primaryStaffing && staffingNeedsReview(primaryStaffing))

    const bucket: ShipOperationBucket = isActionable
      ? 'ACTIONABLE'
      : needsReview
        ? 'NEEDS_REVIEW'
        : 'TRACKING'

    const actionLabels: string[] = []
    if (hasActionableStaffing) {
      actionLabels.push(
        primaryStaffing?.workflowVersion === 'V3' ? 'Kiểm tra phương án vận hành tàu' : primaryStaffing?.status === 'PENDING_SHIP_REVIEW'
          ? 'Mở khu vực, POS & dịch vụ'
          : 'Xác nhận nhân sự sau phân công',
      )
    }
    if (hasActionableLocations) {
      actionLabels.push(`${entry.pendingServiceLocations} dịch vụ cần bố trí`)
    }
    if (hasActionableHandoff) {
      actionLabels.push('Xác nhận tàu độc lập')
    }
    if (needsReview && !isActionable) {
      actionLabels.push('Phương án cần rà soát lại')
    }

    let statusLabel = 'Đang theo dõi'
    let statusTone: ShipOperationCruise['statusTone'] = 'neutral'
    if (primaryStaffing) {
      statusLabel = staffingStatusLabel(primaryStaffing)
      if (needsReview) {
        statusTone = 'warning'
      } else if (primaryStaffing.status === 'OPS_APPROVED') {
        // Approval is a server lifecycle fact, not proof of current workforce readiness.
        statusTone = 'info'
      } else if (hasActionableStaffing || primaryStaffing.status === 'RETURNED') {
        statusTone = 'warning'
      } else {
        statusTone = 'info'
      }
    } else if (hasActionableLocations) {
      statusLabel = 'Dịch vụ cần bố trí'
      statusTone = 'warning'
    } else if (entry.handoffTask) {
      statusLabel = entry.handoffTask.status === 'COMPLETED' ? 'Đã xác nhận tàu' : 'Chờ xác nhận tàu'
      statusTone = entry.handoffTask.status === 'COMPLETED' ? 'success' : 'warning'
    }

    rows.push({
      cruiseId: entry.cruiseId,
      cruiseCode: entry.cruiseCode,
      cruiseName: entry.cruiseName,
      shipName: entry.shipName,
      departureAt: entry.departureAt,
      returnAt: entry.returnAt,
      handoffTask: entry.handoffTask,
      managedByStaffingReview,
      pendingServiceLocations: entry.pendingServiceLocations,
      staffingRequests,
      primaryStaffing,
      hasActionableStaffing,
      hasActionableLocations,
      hasActionableHandoff,
      isActionable,
      needsReview,
      bucket,
      missingHeadcount: null,
      uncoveredWindows: null,
      staffingReadiness: readiness,
      actionLabels,
      statusLabel,
      statusTone,
    })
  }

  const bucketRank: Record<ShipOperationBucket, number> = {
    ACTIONABLE: 0,
    NEEDS_REVIEW: 1,
    TRACKING: 2,
  }

  rows.sort((a, b) => {
    const rankDiff = bucketRank[a.bucket] - bucketRank[b.bucket]
    if (rankDiff !== 0) return rankDiff
    const depDiff = compareDepartures(a.departureAt, b.departureAt, nowMs)
    if (depDiff !== 0) return depDiff
    return a.cruiseCode.localeCompare(b.cruiseCode, 'vi', { numeric: true })
  })

  return rows
}
