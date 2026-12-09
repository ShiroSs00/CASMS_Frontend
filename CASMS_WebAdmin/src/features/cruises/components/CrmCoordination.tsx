import { useSearchParams } from 'react-router'
import { useCallback } from 'react'
import { apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Button, Notice } from '@/shared/ui'
import type { CruiseRecord } from '../model/cruise-record'
import type { PlanView } from '../api/mainflow-api'
import type { OperatingBudget } from '../api/preparation-api'
import { resolveSourceState } from '../model/preparation-review-model'
import { staffingApi } from '../staffing/staffing-api'
import { CrmPassengerScalePanel } from './CrmPassengerScalePanel'
import { CrmV3Preparation } from './CrmV3Preparation'
import { CrmV3SupplySummary } from './CrmV3SupplySummary'
import type { SharedQuery } from './CrmEconomics'
import type { SupplyCosts } from '../api/crm-v3-api'
import type { Work } from './CruiseWorkHandoff'

type Read<T> = { data: T | null; loading: boolean; refreshing?: boolean; error: Error | null; retry: () => void }

export function CrmCoordination({
  cruiseId,
  cruise,
  shipCapacity = null,
  bookingHasData = null,
  refreshKey,
  editable,
  plan,
  providedSupplyCosts,
  onChanged,
  onBudget,
  onResults,
  onDossier,
}: {
  cruiseId: string
  cruise?: CruiseRecord | null
  shipCapacity?: number | null
  bookingHasData?: boolean | null
  refreshKey: string
  editable: boolean
  budget: Read<OperatingBudget>
  plan: Read<PlanView>
  providedSupplyCosts?: SharedQuery<SupplyCosts>
  onChanged: () => void
  onBudget: () => void
  onResults: () => void
  onDossier: () => void
}) {
  const access = useSessionAccess()
  const [params, setParams] = useSearchParams()
  const allowed = access.has('CRUISE_PREPARATION_READ') || access.has('CRUISE_PREPARATION_SUBMIT')
  const canReadSupply = access.has('CRUISE_PREPARATION_SUBMIT')
  const staffing = useReadQuery(
    `crm-staffing:${cruiseId}:${refreshKey}:${allowed}`,
    useCallback(signal => (allowed ? staffingApi.preparation(cruiseId, signal) : Promise.resolve(null)), [cruiseId, allowed]),
    `crm-staffing:${cruiseId}`,
  )
  const work = useReadQuery(
    `crm-handoffs:${cruiseId}:${refreshKey}:${allowed}`,
    useCallback(
      signal => (allowed ? apiRequest<Work>(`/cruise-work/${encodeURIComponent(cruiseId)}`, { signal }) : Promise.resolve(null)),
      [cruiseId, allowed],
    ),
    `crm-handoffs:${cruiseId}`,
  )
  const staffSource = allowed
    ? resolveSourceState({ ...staffing, hasData: Boolean(staffing.data), isEmpty: !staffing.data?.request })
    : 'denied'
  const workSource = allowed
    ? resolveSourceState({ ...work, hasData: Boolean(work.data), isEmpty: work.data?.tasks.length === 0 })
    : 'denied'
  const current = staffing.data?.request
  const linkedRequest = params.get('requestId')
  const requestMatches = !linkedRequest || current?.id === linkedRequest
  const write = editable && requestMatches && access.canDo('CRUISE_PREPARATION_SUBMIT')
  const reload = () => {
    staffing.retry()
    work.retry()
    onChanged()
  }

  return (
    <>
      {linkedRequest && !requestMatches && (staffSource === 'ready' || staffSource === 'empty') && (
        <Notice title="Yêu cầu trong liên kết không còn là yêu cầu hiện hành" tone="warning">
          <Button
            tone="secondary"
            onClick={() => {
              const next = new URLSearchParams(params)
              next.delete('requestId')
              setParams(next, { preventScrollReset: true })
            }}
          >
            Xem yêu cầu hiện hành
          </Button>
        </Notice>
      )}
      {cruise && (
        <CrmPassengerScalePanel
          key={`${access.userId ?? 'anon'}:${cruise.cruiseId}`}
          cruise={cruise}
          shipCapacity={shipCapacity}
          bookingHasData={bookingHasData}
          planStatus={plan.data?.planStatus}
          editable={editable}
          onChanged={reload}
        />
      )}
      <CrmV3Preparation
        cruiseId={cruiseId}
        refreshKey={refreshKey}
        preparation={staffing.data}
        source={staffSource}
        work={work.data}
        workSource={workSource}
        canDispatch={write}
        planStatus={plan.data?.planStatus}
        onReload={reload}
        onBudget={onBudget}
        onResults={onResults}
        onDossier={onDossier}
      />
      {canReadSupply && (
        <CrmV3SupplySummary
          cruiseId={cruiseId}
          refreshKey={refreshKey}
          providedCosts={providedSupplyCosts}
        />
      )}
    </>
  )
}
