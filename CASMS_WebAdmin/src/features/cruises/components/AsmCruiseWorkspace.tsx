import { useCallback } from 'react'
import { useSearchParams } from 'react-router'
import { apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { SHIP_TIME_ZONE, zonedInput } from '@/shared/lib/journey-time'
import { Badge, ButtonLink, PageHeader, Tabs } from '@/shared/ui'
import { DepartureCruisePackages } from '@/domain/cruise-package'
import type { CruiseDetailView } from '../model/cruise-view'
import { cruiseStatusLabels } from '../model/cruise-view'
import { CruisePrograms } from './CruisePrograms'
import { DeparturePackageManager } from './DeparturePackageManager'
import { ServiceLocationRequests } from './ServiceLocationRequests'
import { AsmCruiseOverview, type AsmWorkspaceTab } from './AsmCruiseOverview'
import { AsmCruiseHandoff } from './AsmCruiseHandoff'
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
    if (['/admin/preparation-requests', '/admin/cruises', '/admin/program-operations'].includes(url.pathname)) {
      return url.pathname + url.search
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
  onReload,
}: {
  detail: CruiseDetailView
  checkEpoch: number
  onReload: () => void
}) {
  const access = useSessionAccess()
  const [params, setParams] = useSearchParams()
  const cruise = detail.cruise

  const inboxQuery = useReadQuery(
    `cruise-work-inbox:${access.userId}:${checkEpoch}`,
    useCallback(signal => apiRequest<CruiseWorkTask[]>('/cruise-work/inbox', { signal }), []),
  )

  const asmTask = (inboxQuery.data ?? []).find(
    item => item.cruiseId === cruise.cruiseId && item.group === 'ASM',
  ) ?? null

  const hasHandoff = Boolean(asmTask)
  const rawTab = params.get('asmTab')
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
    return params.get('work') === 'program' ? 'program' : 'packages'
  })()

  const setTab = (next: AsmWorkspaceTab, extra?: { offerId?: string }) => {
    const query = new URLSearchParams(params)
    query.set('asmTab', next)
    query.delete('openCreate')
    if (extra?.offerId) query.set('offerId', extra.offerId)
    else query.delete('offerId')
    setParams(query, { preventScrollReset: true })
  }

  const initialProgramKind = (() => {
    const raw = params.get('programKind')
    return raw === 'activities' || raw === 'excursions' || raw === 'serving-windows' ? raw : undefined
  })()
  const autoOpenProgramCreate = params.get('openCreate') === '1'

  const shipName = asmTask?.shipName ?? detail.ship?.shipName ?? (detail.supplementaryLoading ? 'Đang tải tàu…' : 'Chưa gán tàu')
  const backTo = safeAsmReturnUrl(params.get('returnTo'), '/admin/preparation-requests')
  const dateRangeText = formatHeaderDates(cruise.departureDatetime, cruise.returnDatetime)

  const readOnlyReason = (() => {
    if (asmTask?.status === 'COMPLETED') return 'Chỉ xem · Đã bàn giao'
    if (cruise.status === 'COMPLETED') return 'Chỉ xem · Chuyến đã kết thúc'
    if (cruise.status === 'CANCELLED') return 'Chỉ xem · Chuyến đã hủy'
    if (cruise.status === 'IN_PROGRESS') return 'Chỉ xem · Chuyến đang vận hành'
    if (asmTask?.status === 'PENDING') return 'Chờ tiếp nhận yêu cầu'
    return null
  })()

  const tabItems: { key: AsmWorkspaceTab; label: string }[] = [
    { key: 'overview', label: 'Tổng quan' },
    { key: 'packages', label: 'Gói và giá' },
    { key: 'program', label: 'Chương trình' },
    { key: 'locations', label: 'Đề nghị bố trí' },
    ...(hasHandoff ? [{ key: 'handoff' as const, label: 'Bàn giao' }] : []),
  ]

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
          { label: cruise.cruiseCode, to: `/admin/cruises/${cruise.cruiseId}` },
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
            taskLoading={inboxQuery.loading}
            taskError={inboxQuery.error}
            onRetryTask={inboxQuery.retry}
            onChanged={refreshWorkspace}
          />
        )}

        {activeTab === 'packages' && (
          <DepartureCruisePackages
            key={cruise.cruiseId}
            shipName={detail.ship?.shipName}
            cruiseId={cruise.cruiseId}
            cruiseStatus={cruise.status}
            initialOfferId={params.get('offerId') ?? undefined}
            isAsmWorkspace
            onChanged={refreshWorkspace}
            renderAssignment={onChanged => <DeparturePackageManager cruiseId={cruise.cruiseId} onChanged={onChanged} />}
          />
        )}

        {activeTab === 'program' && (
          <CruisePrograms
            key={`${cruise.cruiseId}:${checkEpoch}`}
            cruiseId={cruise.cruiseId}
            departure={cruise.departureDatetime}
            arrival={cruise.returnDatetime}
            itineraryMode={cruise.itineraryMode}
            initialKind={initialProgramKind}
            autoOpenCreate={autoOpenProgramCreate}
            programWork
            onChanged={refreshWorkspace}
          />
        )}

        {activeTab === 'locations' && (
          <ServiceLocationRequests
            key={`${cruise.cruiseId}:${checkEpoch}`}
            cruiseId={cruise.cruiseId}
            onChanged={refreshWorkspace}
          />
        )}

        {activeTab === 'handoff' && asmTask && (
          <AsmCruiseHandoff
            cruiseId={cruise.cruiseId}
            task={asmTask}
            onNavigateTab={(next, extra) => setTab(next, extra)}
            onChanged={refreshWorkspace}
          />
        )}
      </section>
    </div>
  )
}
