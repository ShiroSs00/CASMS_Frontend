import type { CabinProposal } from '../api/crm-v3-api'
import type { PlanView } from '../api/mainflow-api'

/**
 * Internal FE classification for guarding retired legacy commercial writes
 * (fare packages, package intents, legacy pricing policy). Never sent to Backend.
 *
 * Backend `CruisePlanPackageSelectionService.rejectLegacyFareOnV3` and
 * `CruisePricingPolicyService.savePricingPolicy` reject legacy writes when:
 * - ANY StaffingRequest with workflow_version = 'V3' exists for the cruise, OR
 * - ANY CruiseRoomPriceProposal exists for the cruise.
 */
export type V3CommercialClassification = 'V3_CONFIRMED' | 'LEGACY_CONFIRMED' | 'UNKNOWN'

export function hasSavedRoomPriceProposal(
  proposals: readonly Pick<CabinProposal, 'revision' | 'enteredRoomAmountVnd'>[] | null | undefined,
): boolean {
  if (!proposals) return false
  return proposals.some(row => row.revision > 0 || row.enteredRoomAmountVnd != null)
}

export function hasSnapshotRoomPriceProposal(snapshot: unknown): boolean {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return false
  const list = (snapshot as Record<string, unknown>).roomPriceProposals
  return Array.isArray(list) && list.length > 0
}

export function classifyV3CommercialMode(input: {
  plan: Pick<PlanView, 'staffingApproval' | 'submittedSnapshot'> | null | undefined
  planLoading?: boolean
  planError?: unknown
  planStale?: boolean
  roomProposals: readonly Pick<CabinProposal, 'revision' | 'enteredRoomAmountVnd'>[] | null | undefined
  roomProposalsLoading?: boolean
  roomProposalsError?: unknown
  roomProposalsStale?: boolean
}): V3CommercialClassification {
  if (input.plan?.staffingApproval?.workflowVersion === 'V3') return 'V3_CONFIRMED'
  if (hasSavedRoomPriceProposal(input.roomProposals)) return 'V3_CONFIRMED'
  if (hasSnapshotRoomPriceProposal(input.plan?.submittedSnapshot)) return 'V3_CONFIRMED'

  if (!input.plan || input.planLoading || input.planError || input.planStale) return 'UNKNOWN'
  if (
    input.roomProposals == null
    || input.roomProposalsLoading
    || input.roomProposalsError
    || input.roomProposalsStale
  ) {
    return 'UNKNOWN'
  }

  return 'LEGACY_CONFIRMED'
}

export function allowLegacyCommercialWrite(classification: V3CommercialClassification): boolean {
  return classification === 'LEGACY_CONFIRMED'
}
