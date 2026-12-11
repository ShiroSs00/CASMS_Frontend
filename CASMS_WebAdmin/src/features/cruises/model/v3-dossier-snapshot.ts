export type SnapshotMenuPriceItem = {
  selectionId: string
  assignmentId: string | null
  menuCode: string | null
  menuVersion: number | null
  itemCode: string | null
  displayName: string | null
  portionDescription: string | null
  unitCode: string | null
  supplierName: string | null
  serviceId: string | null
  areaId: string | null
  terminalId: string | null
  currency: string | null
  unitCostVnd: string | number | null
  saleAmountVnd: string | number | null
  taxCode: string | null
  taxIncluded: boolean | null
  plannedQuantity: number | null
  stockLimit: number | null
  menuGoodsIncludedInContract: boolean | null
}

export type SnapshotWorkforceTeam = {
  assignmentId: string
  teamId: string | null
  teamCode: string | null
  teamName: string | null
  teamRevision: number | null
  headcount: number | null
  billableDays: number | null
  pricingUnit: string | null
  quantity: string | number | null
  unitCost: string | number | null
  currency: string | null
  costComponent: string | null
  requirementEvidence: string | null
}

export type SnapshotWorkforceRequirement = {
  requirementCode: string | null
  revision: number | null
  businessVersion: number | null
  minCrew: number | null
  minHousekeeping: number | null
  maxServicePassengers: number | null
  evidence: string | null
  status: string | null
}

export type DecodedV3DossierSnapshot = {
  menuPricesV3: SnapshotMenuPriceItem[]
  workforceTeamsV3: SnapshotWorkforceTeam[]
  workforceRequirementV3: SnapshotWorkforceRequirement | null
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

const asText = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null

const asNumber = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value)
  return null
}

const asDecimal = (value: unknown): string | number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) return value.trim()
  return null
}

const asBool = (value: unknown): boolean | null =>
  typeof value === 'boolean' ? value : null

export function decodeV3DossierSnapshot(snapshot: unknown): DecodedV3DossierSnapshot {
  const root = asRecord(snapshot)

  const rawMenus = Array.isArray(root.menuPricesV3) ? root.menuPricesV3 : []
  const menuPricesV3: SnapshotMenuPriceItem[] = rawMenus.map((entry, idx) => {
    const r = asRecord(entry)
    return {
      selectionId: asText(r.selection_id) ?? `menu-${idx}`,
      assignmentId: asText(r.assignment_id),
      menuCode: asText(r.menu_code),
      menuVersion: asNumber(r.menu_version),
      itemCode: asText(r.item_code),
      displayName: asText(r.display_name),
      portionDescription: asText(r.portion_description),
      unitCode: asText(r.unit_code),
      supplierName: asText(r.supplier_name),
      serviceId: asText(r.service_id),
      areaId: asText(r.area_id),
      terminalId: asText(r.terminal_id),
      currency: asText(r.currency),
      unitCostVnd: asDecimal(r.unit_cost_vnd),
      saleAmountVnd: asDecimal(r.sale_amount_vnd),
      taxCode: asText(r.tax_code),
      taxIncluded: asBool(r.tax_included),
      plannedQuantity: asNumber(r.planned_quantity),
      stockLimit: asNumber(r.stock_limit),
      menuGoodsIncludedInContract: asBool(r.menu_goods_included_in_contract),
    }
  })

  const rawTeams = Array.isArray(root.workforceTeamsV3) ? root.workforceTeamsV3 : []
  const workforceTeamsV3: SnapshotWorkforceTeam[] = rawTeams.map((entry, idx) => {
    const r = asRecord(entry)
    return {
      assignmentId: asText(r.assignment_id) ?? `team-${idx}`,
      teamId: asText(r.team_id),
      teamCode: asText(r.team_code),
      teamName: asText(r.team_name),
      teamRevision: asNumber(r.team_revision),
      headcount: asNumber(r.headcount),
      billableDays: asNumber(r.billable_days),
      pricingUnit: asText(r.pricing_unit),
      quantity: asDecimal(r.quantity),
      unitCost: asDecimal(r.unit_cost),
      currency: asText(r.currency),
      costComponent: asText(r.cost_component),
      requirementEvidence: asText(r.requirement_evidence),
    }
  })

  const rawReq = asRecord(root.workforceRequirementV3)
  const hasReq = Object.keys(rawReq).length > 0
  const workforceRequirementV3: SnapshotWorkforceRequirement | null = hasReq
    ? {
        requirementCode: asText(rawReq.requirementCode ?? rawReq.requirement_code),
        businessVersion: asNumber(rawReq.businessVersion),
        revision: asNumber(rawReq.revision),
        minCrew: asNumber(rawReq.minCrew ?? rawReq.min_crew),
        minHousekeeping: asNumber(rawReq.minHousekeeping ?? rawReq.min_housekeeping),
        maxServicePassengers: asNumber(rawReq.maxServicePassengers ?? rawReq.max_service_passengers),
        evidence: asText(rawReq.evidence),
        status: asText(rawReq.status),
      }
    : null

  return { menuPricesV3, workforceTeamsV3, workforceRequirementV3 }
}
