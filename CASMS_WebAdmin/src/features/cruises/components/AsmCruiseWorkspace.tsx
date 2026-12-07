import { useCallback, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { SHIP_TIME_ZONE, zonedInput } from '@/shared/lib/journey-time'
import { routes } from '@/shared/routing'
import { Badge, ButtonLink, PageHeader, Tabs } from '@/shared/ui'
import { DepartureCruisePackages } from '@/domain/cruise-package'
import type { CruiseDetailView } from '../model/cruise-view'
import { cruiseStatusLabels } from '../model/cruise-view'
import { CruisePrograms } from './CruisePrograms'
import { DeparturePackageManager } from './DeparturePackageManager'
import { AsmCruiseOverview, type AsmWorkspaceTab } from './AsmCruiseOverview'
import { AsmCruiseHandoff } from './AsmCruiseHandoff'
import { AsmMenuWorkspace } from './AsmMenuWorkspace'
import { AsmServiceBundleWorkspace } from './AsmServiceBundleWorkspace'
import { ServiceLocationRequests } from './ServiceLocationRequests'
import type { AsmTaskLink } from '../model/asm-v3-program'
import type { CruiseWorkTask } from './CruiseWorkHandoff'
import styles from './AsmCruiseWorkspace.module.css'

const taskStatusLabels: Record<CruiseWorkTask['status'], string> = {
  PENDING: 'Chờ tiếp nhận',
  IN_PROGRESS: 'Đang chuẩn bị',
  COMPLETED: 'Đã bàn giao',
  RETURNED: 'Cần bổ sung',
}

const taskStatusTones: Record<CruiseWorkTask['status'], 'neutral' | 'warning' | 'success'> = {
  PENDING: 'neutral',
  IN_PROGRESS: 'warning',
  COMPLETED: 'success',
  RETURNED: 'warning',
}

function safeAsmReturnUrl(value: string | null, fallback: string): string {
  if (!value) return fallback
  try {
    const url = new URL(value, 'https://ocevie.invalid')
    if (url.origin !== 'https://ocevie.invalid') return fallback
    if (
      url.pathname === '/asm/preparation'
      || url.pathname === '/asm/programs'
      || url.pathname.startsWith('/asm/programs/')
    ) {
      return url.pathname + url.search
    }
    if (url.pathname === '/admin/preparation-requests') {
      return `/asm/preparation${url.search}`
    }
    if (url.pathname === '/admin/program-operations') {
      const cid = url.searchParams.get('cruiseId')
      if (cid) {
        const next = new URLSearchParams(url.searchParams)
        next.delete('cruiseId')
        return routes.asm.programs.detail(cid, Object.fromEntries(next.entries()))
      }
      return `/asm/programs${url.search}`
    }
    return fallback
  } catch {
    return fallback
  }
}

function formatHeaderDates(startIso: string, endIso: string): string {
  if (!startIso || !Number.isFinite(Date.parse(startIso))) return 'Chưa có lịch'
  const s = zonedInput(startIso, SHIP_TIME_ZONE).slice(0, 10)
  const [sy, sm, sd] = s.split('-')
  if (!endIso || !Number.isFinite(Date.parse(endIso))) return `${sd}/${sm}/${sy}`
  const e = zonedInput(endIso, SHIP_TIME_ZONE).slice(0, 10)
  const [ey, em, ed] = e.split('-')
  if (sy === ey && sm === em && sd === ed) return `${sd}/${sm}/${sy}`
  if (sy === ey && sm === em) return `${sd}–${ed}/${sm}/${sy}`
  return `${sd}/${sm}/${sy} – ${ed}/${em}/${ey}`
}

export function AsmCruiseWorkspace({
  detail,
  checkEpoch,
  routeTab,
  onReload,
}: {
  detail: CruiseDetailView
  checkEpoch: number
  routeTab?: AsmWorkspaceTab
  onReload: () => void
}) {
  const access = useSessionAccess()
  const location = useLocation()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const cruise = detail.cruise
  const isCanonicalAsmRoute = location.pathname.startsWith('/asm/preparation/')

  const inboxQuery = useReadQuery(
    `cruise-work-inbox:${access.userId}:${checkEpoch}`,
    useCallback(signal => apiRequest<CruiseWorkTask[]>('/cruise-work/inbox', { signal }), []),
    `cruise-work-inbox:${access.userId}`,
  )
  const programContextQuery = useReadQuery(
    `asm-program-context:${access.userId}:${cruise.cruiseId}:${checkEpoch}`,
    useCallback(
      signal => apiRequest<{ workflowVersion?: string | null; unifiedPackageReview?: boolean }>(`/cruise-work/${encodeURIComponent(cruise.cruiseId)}/program-context`, { signal }),
      [cruise.cruiseId],
    ),
  )

  const asmTask = (inboxQuery.data ?? []).find(
    item => item.cruiseId === cruise.cruiseId && item.group === 'ASM',
  ) ?? null
  const isV3Cruise = programContextQuery.data?.workflowVersion === 'V3'
    || (programContextQuery.data?.workflowVersion == null && programContextQuery.data?.unifiedPackageReview !== true && Boolean(asmTask))

  const hasHandoff = Boolean(asmTask)
  const taskFresh = !inboxQuery.stale
  const rawTab = routeTab ?? params.get('asmTab')
  const hasProgramDeepLink = Boolean(params.get('programKind') || params.get('openCreate') === '1')
  const hasOfferDeepLink = Boolean(params.get('offerId'))

  const activeTab: AsmWorkspaceTab = (() => {
    if (rawTab === 'overview' || rawTab === 'packages' || rawTab === 'program' || rawTab === 'locations') {
      return rawTab
    }
    if (rawTab === 'handoff' && hasHandoff) {
      return 'handoff'
    }
    if (hasOfferDeepLink) return 'packages'
    if (hasProgramDeepLink) return 'program'
    if (hasHandoff) return 'overview'
    return params.get('work') === 'program' ? 'program' : 'overview'
  })()

  const setTab = (next: AsmWorkspaceTab, extra?: AsmTaskLink) => {
    const query = new URLSearchParams(params)
    query.delete('openCreate')
    query.delete('work')
    for (const key of ['offerId', 'programKind', 'programAction', 'occurrenceId', 'programCheck', 'resourceId', 'resourceKind', 'locations', 'coverage'] as const) {
      const value = extra?.[key]
      if (value) query.set(key, value)
      else query.delete(key)
    }

    if (isCanonicalAsmRoute) {
      query.delete('asmTab')
      const q = Object.fromEntries(query.entries())
      const nextUrl =
        next === 'program'
          ? routes.asm.preparation.program(cruise.cruiseId, q)
          : next === 'locations'
            ? routes.asm.preparation.locations(cruise.cruiseId, q)
            : next === 'packages'
              ? routes.asm.preparation.packages(cruise.cruiseId, q)
              : next === 'handoff'
                ? routes.asm.preparation.handoff(cruise.cruiseId, q)
                : routes.asm.preparation.detail(cruise.cruiseId, q)
      navigate(nextUrl, { preventScrollReset: true, state: { cruiseCode: cruise.cruiseCode } })
      return
    }

    query.set('asmTab', next)
    setParams(query, { preventScrollReset: true })
  }

  const initialProgramKind = (() => {
    const raw = params.get('programKind')
    return raw === 'activities' || raw === 'excursions' || raw === 'serving-windows' ? raw : undefined
  })()
  const autoOpenProgramCreate = params.get('openCreate') === '1'

  const shipName = asmTask?.shipName ?? detail.ship?.shipName ?? (detail.supplementaryLoading ? 'Đang tải tàu…' : 'Chưa gán tàu')
  const backTo = safeAsmReturnUrl(params.get('returnTo'), routes.asm.preparation.list())
  const dateRangeText = formatHeaderDates(cruise.departureDatetime, cruise.returnDatetime)

  const readOnlyReason = (() => {
    if (asmTask?.status === 'COMPLETED') return 'Chỉ xem · Đã bàn giao'
    if (cruise.status === 'COMPLETED') return 'Chỉ xem · Chuyến đã kết thúc'
    if (cruise.status === 'CANCELLED') return 'Chỉ xem · Chuyến đã hủy'
    if (cruise.status === 'IN_PROGRESS') return 'Chỉ xem · Chuyến đang vận hành'
    if (asmTask?.status === 'PENDING') return 'Chờ tiếp nhận yêu cầu'
    return null
  })()

  const tabItems: { key: AsmWorkspaceTab; label: string; disabled?: boolean }[] = [
    { key: 'overview', label: 'Tổng quan' },
    { key: 'program', label: 'Chương trình' },
    { key: 'packages', label: 'Gói và giá' },
    { key: 'handoff', label: 'Bàn giao', disabled: !hasHandoff },
  ]

  const [visited, setVisited] = useState<AsmWorkspaceTab[]>([activeTab])
  if (!visited.includes(activeTab)) setVisited([...visited, activeTab])

  const refreshWorkspace = () => {
    inboxQuery.retry()
    onReload()
  }

  return (
    <div className={styles.workspace}>
      <PageHeader
        title={cruise.cruiseName}
        breadcrumbItems={[
          { label: 'Chuẩn bị chuyến', to: backTo },
          { label: cruise.cruiseCode, to: routes.asm.preparation.detail(cruise.cruiseId) },
        ]}
        actions={
          <>
            {asmTask ? (
              <Badge label={taskStatusLabels[asmTask.status]} tone={taskStatusTones[asmTask.status]} />
            ) : (
              <Badge label={cruiseStatusLabels[cruise.status]} tone="info" />
            )}
            <ButtonLink to={backTo} tone="secondary" size="compact">
              Quay lại
            </ButtonLink>
          </>
        }
      />

      <div className={styles.headerMeta} aria-label="Thông tin chung của chuyến">
        <span><strong>{shipName}</strong></span>
        <span className={styles.headerMetaSep} aria-hidden="true">·</span>
        <span>{dateRangeText}</span>
        {readOnlyReason && (
          <>
            <span className={styles.headerMetaSep} aria-hidden="true">·</span>
            <span className={styles.readOnlyTag}>{readOnlyReason}</span>
          </>
        )}
      </div>

      <Tabs
        id="asm-work"
        label="Công việc chuẩn bị chuyến"
        value={activeTab}
        onChange={next => setTab(next)}
        items={tabItems}
      />

      <section
        id={`asm-work-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`asm-work-tab-${activeTab}`}
      >
        {activeTab === 'overview' && (
          <AsmCruiseOverview
            detail={detail}
            task={asmTask}
            taskLoading={inboxQuery.loading || inboxQuery.refreshing}
            taskError={inboxQuery.error}
            onRetryTask={inboxQuery.retry}
            onChanged={refreshWorkspace}
          />
        )}

        {visited.includes('packages') && (
          <div hidden={activeTab !== 'packages'} className={styles.tabPanel}>
            {isV3Cruise ? (
              <AsmServiceBundleWorkspace
                cruiseId={cruise.cruiseId}
                active={activeTab === 'packages'}
                editable={taskFresh && cruise.status === 'DRAFT' && asmTask?.status === 'IN_PROGRESS' && asmTask.canRespond === true}
                onChanged={refreshWorkspace}
              />
            ) : (
              <DepartureCruisePackages
                key={cruise.cruiseId}
                shipName={detail.ship?.shipName}
                cruiseId={cruise.cruiseId}
                cruiseStatus={cruise.status}
                initialOfferId={params.get('offerId') ?? undefined}
                isAsmWorkspace
                asmActive={activeTab === 'packages'}
                asmCoverage={params.get('coverage') === '1'}
                asmTourId={params.get('resourceKind') === 'SHORE' ? params.get('resourceId') ?? undefined : undefined}
                onChanged={refreshWorkspace}
                renderAssignment={onChanged => <DeparturePackageManager cruiseId={cruise.cruiseId} onChanged={onChanged} />}
              />
            )}
          </div>
        )}

        {visited.includes('program') && (
          <div hidden={activeTab !== 'program'} className={styles.tabPanel}>
            <CruisePrograms
              key={cruise.cruiseId}
              cruiseId={cruise.cruiseId}
              departure={cruise.departureDatetime}
              arrival={cruise.returnDatetime}
              itineraryMode={cruise.itineraryMode}
              initialKind={initialProgramKind}
              autoOpenCreate={autoOpenProgramCreate}
              programWork
              asmActive={activeTab === 'program'}
              asmCanReadSupply={asmTask?.status === 'IN_PROGRESS' || asmTask?.status === 'COMPLETED'}
              asmCanWriteSupply={taskFresh && cruise.status === 'DRAFT' && asmTask?.status === 'IN_PROGRESS' && asmTask.canRespond === true}
              onChanged={refreshWorkspace}
            />
            <AsmMenuWorkspace
              cruiseId={cruise.cruiseId}
              active={activeTab === 'program'}
              canRead={asmTask?.status === 'IN_PROGRESS' || asmTask?.status === 'COMPLETED'}
              editable={taskFresh && cruise.status === 'DRAFT' && asmTask?.status === 'IN_PROGRESS' && asmTask.canRespond === true}
              onChanged={refreshWorkspace}
            />
          </div>
        )}

        {activeTab === 'locations' && (
          <div className={styles.tabPanel}>
            <ServiceLocationRequests
              cruiseId={cruise.cruiseId}
              unavailable={!(taskFresh && cruise.status === 'DRAFT' && asmTask?.status === 'IN_PROGRESS' && asmTask.canRespond === true)}
              onChanged={refreshWorkspace}
            />
          </div>
        )}


        {visited.includes('handoff') && asmTask && (
          <div hidden={activeTab !== 'handoff'}>
          <AsmCruiseHandoff
            key={`${access.userId}:${cruise.cruiseId}`}
            cruiseId={cruise.cruiseId}
            task={asmTask}
            taskFresh={taskFresh}
            active={activeTab === 'handoff'}
            onNavigateTab={(next, extra) => setTab(next, extra)}
            onChanged={refreshWorkspace}
          /></div>
        )}
      </section>
    </div>
  )
}
