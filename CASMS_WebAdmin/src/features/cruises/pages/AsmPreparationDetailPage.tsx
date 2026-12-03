import { useState } from 'react'
import { Navigate, useLocation, useParams } from 'react-router'
import { usePageActivation } from '@/shared/lib/usePageActivation'
import { routes } from '@/shared/routing'
import { Button, ButtonLink, Loading, Notice } from '@/shared/ui'
import { AsmCruiseWorkspace } from '../components/AsmCruiseWorkspace'
import type { AsmWorkspaceTab } from '../components/AsmCruiseOverview'
import { CruiseFrame } from '../components/CruiseUI'
import { PlanWorkspace } from '../hooks/PlanWorkspace'
import { useCruiseDetail } from '../hooks/useCruiseDetail'

export function AsmPreparationDetailPage({ tab }: { tab?: AsmWorkspaceTab } = {}) {
  const { cruiseId } = useParams()
  const location = useLocation()
  const segment = location.pathname.split('/').at(-1)
  const resolvedTab = segment === 'program' || segment === 'packages' || segment === 'handoff' ? segment : tab ?? 'overview'
  if (segment === 'locations' && cruiseId) {
    const query = new URLSearchParams(location.search)
    query.set('programKind', 'serving-windows')
    query.set('locations', '1')
    return <Navigate replace to={routes.asm.preparation.program(cruiseId, Object.fromEntries(query.entries()))} />
  }
  return (
    <PlanWorkspace key={cruiseId} id={cruiseId ?? ''}>
      <AsmPreparationDetailContent routeTab={resolvedTab} />
    </PlanWorkspace>
  )
}

function AsmPreparationDetailContent({ routeTab }: { routeTab?: AsmWorkspaceTab }) {
  const { cruiseId } = useParams()
  const { state, refresh } = useCruiseDetail(cruiseId)
  const [checkEpoch, setCheckEpoch] = useState(0)

  const reload = () => {
    setCheckEpoch(value => value + 1)
    return refresh()
  }

  usePageActivation(() => { void reload() }, Boolean(cruiseId), ['STAFFING_', 'CRUISE_'])

  if (state.status === 'loading' && !state.data) {
    return (
      <CruiseFrame>
        <Loading label="Đang tải thông tin chuẩn bị chuyến…" />
      </CruiseFrame>
    )
  }

  if (state.status === 'error' && !state.data) {
    return (
      <CruiseFrame>
        <Notice tone="error" title="Chưa tải được thông tin chuyến khởi hành">
          <p>{state.error}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', marginTop: 'var(--space-3)' }}>
            <Button tone="secondary" size="compact" autoWidth onClick={() => void reload()}>
              Thử lại
            </Button>
            <ButtonLink to={routes.asm.preparation.list()} tone="secondary" size="compact" autoWidth>
              Về danh sách chuẩn bị
            </ButtonLink>
          </div>
        </Notice>
      </CruiseFrame>
    )
  }

  if (!state.data) return null
  return (
    <CruiseFrame>
      {state.status === 'error' && <Notice tone="error" title="Chưa tải lại được thông tin chuyến"><p>{state.error}</p><Button tone="secondary" onClick={() => void reload()}>Thử lại</Button></Notice>}
      <AsmCruiseWorkspace
        detail={state.data}
        checkEpoch={checkEpoch}
        routeTab={routeTab}
        onReload={() => { void reload() }}
      />
    </CruiseFrame>
  )
}
