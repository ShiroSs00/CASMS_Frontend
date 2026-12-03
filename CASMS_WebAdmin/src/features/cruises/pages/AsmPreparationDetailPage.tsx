import { useState } from 'react'
import { useParams } from 'react-router'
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
  return (
    <PlanWorkspace key={cruiseId} id={cruiseId ?? ''}>
      <AsmPreparationDetailContent routeTab={tab} />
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

  if (state.status === 'loading') {
    return (
      <CruiseFrame>
        <Loading label="Đang tải thông tin chuẩn bị chuyến…" />
      </CruiseFrame>
    )
  }

  if (state.status === 'error') {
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

  return (
    <CruiseFrame>
      <AsmCruiseWorkspace
        detail={state.data}
        checkEpoch={checkEpoch}
        routeTab={routeTab}
        onReload={() => { void reload() }}
      />
    </CruiseFrame>
  )
}
