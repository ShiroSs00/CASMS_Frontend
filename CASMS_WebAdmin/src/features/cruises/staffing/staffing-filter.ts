import type { Need, ServiceNeed } from './staffing-api'

export type StaffingNeedsView = {
  totalRows: number
  shortfallRowCount: number
  visibleServiceNeeds: ServiceNeed[]
  visibleAreaNeeds: Need[]
  showFilterToolbar: boolean
  allCoveredWhileFiltered: boolean
}

export function resolveStaffingNeedsView(
  serviceNeeds: readonly ServiceNeed[],
  areaNeeds: readonly Need[],
  onlyShortfall: boolean,
): StaffingNeedsView {
  const shortfallServiceNeeds = serviceNeeds.filter(
    item => item.assignedUserIds.length < item.requiredCount || (item.uncoveredWindowCount ?? 0) > 0,
  )
  const shortfallAreaNeeds = areaNeeds.filter(need => need.assignedUserIds.length < need.requiredCount)
  const totalRows = serviceNeeds.length + areaNeeds.length
  const shortfallRowCount = shortfallServiceNeeds.length + shortfallAreaNeeds.length
  return {
    totalRows,
    shortfallRowCount,
    visibleServiceNeeds: onlyShortfall ? shortfallServiceNeeds : [...serviceNeeds],
    visibleAreaNeeds: onlyShortfall ? shortfallAreaNeeds : [...areaNeeds],
    showFilterToolbar: totalRows > 0,
    allCoveredWhileFiltered: onlyShortfall && totalRows > 0 && shortfallRowCount === 0,
  }
}
