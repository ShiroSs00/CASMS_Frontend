import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import {
  Badge,
  Button,
  Empty,
  Loading,
  Notice,
  PageHeader,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  CRUISE_STATUS_LABELS,
  SALE_STATE_LABELS,
  formatCountryLabel,
  formatVnDateTime,
  getCruiseDetail,
  getCruiseItinerary,
  getCruiseReadiness,
  listCruiseAssignments,
  listCruiseCosts,
  listCruiseOfferings,
  listCruisePackages,
  listCruiseReviewHistory,
  listCruiseWindows,
  listRouteLegs,
  listWeatherReferences,
  listWeatherReviews,
  type CruiseCostView,
  type CruiseDetail,
  type CruiseItineraryView,
  type CruiseManagerView,
  type CruiseOfferingView,
  type CruiseReadiness,
  type CruiseReviewEventView,
  type OfferingWindowView,
  type RouteLegView,
  type ServicePackageView,
  type WeatherReferenceView,
  type WeatherReviewView,
} from './planning-api'
import type { PlanningPortOption } from './RouteLegsPage'
import { StudioItineraryTab } from './StudioItineraryTab'
import { StudioResourcesTab, type EligibleCrewTeamOption, type PlanningCandidatePickerRenderer } from './StudioResourcesTab'
import { StudioCommercialTab } from './StudioCommercialTab'
import { StudioReviewTab, type StudioSectionKey } from './StudioReviewTab'
import styles from './PlanningWorkspace.module.css'

export type StudioContextualNavDescriptor = {
  backTo: string
  backLabel: string
  title: string
  subtitle?: string
  activeKey: string
  groups: readonly {
    title: string
    items: readonly { key: string; label: string; badge?: string }[]
  }[]
  onSelect: (key: string) => void
}

const VALID_SECTIONS: readonly StudioSectionKey[] = [
  'overview',
  'ship-time',
  'itinerary',
  'resources',
  'program',
  'packages',
  'pricing-economics',
  'review',
]

function parseSection(raw: string | null, fallback: StudioSectionKey): StudioSectionKey {
  if (raw && (VALID_SECTIONS as readonly string[]).includes(raw)) {
    return raw as StudioSectionKey
  }
  return fallback
}

export function CruiseStudioPage({
  actorMode,
  loadPorts,
  loadCrewTeamOptions,
  renderAsmPicker,
  onContextualNavChange,
}: {
  actorMode: 'cm' | 'asm' | 'ops'
  loadPorts: (signal?: AbortSignal) => Promise<readonly PlanningPortOption[]>
  loadCrewTeamOptions?: (signal?: AbortSignal) => Promise<readonly EligibleCrewTeamOption[]>
  renderAsmPicker?: PlanningCandidatePickerRenderer
  onContextualNavChange?: (nav: StudioContextualNavDescriptor | null) => void
}) {
  const { cruiseId } = useParams<{ cruiseId: string }>()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const basePath = actorMode === 'cm' ? '/cm/cruises' : actorMode === 'asm' ? '/asm/cruises' : '/ops/cruises'
  const listLabel =
    actorMode === 'cm'
      ? 'Chuyến du thuyền'
      : actorMode === 'asm'
        ? 'Chuyến được phân công'
        : 'Phê duyệt kế hoạch'

  const defaultSection: StudioSectionKey = actorMode === 'ops' ? 'review' : actorMode === 'asm' ? 'program' : 'itinerary'
  const section = parseSection(searchParams.get('section'), defaultSection)
  const programStopId = searchParams.get('stopId')

  const [reloadTick, setReloadTick] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [cruise, setCruise] = useState<CruiseDetail | null>(null)
  const [itinerary, setItinerary] = useState<CruiseItineraryView | null>(null)
  const [assignments, setAssignments] = useState<readonly CruiseManagerView[]>([])
  const [offerings, setOfferings] = useState<readonly CruiseOfferingView[]>([])
  const [windows, setWindows] = useState<readonly OfferingWindowView[]>([])
  const [packages, setPackages] = useState<readonly ServicePackageView[]>([])
  const [costs, setCosts] = useState<readonly CruiseCostView[]>([])
  const [readiness, setReadiness] = useState<CruiseReadiness | null>(null)
  const [reviewHistory, setReviewHistory] = useState<readonly CruiseReviewEventView[]>([])
  const [weatherRefs, setWeatherRefs] = useState<readonly WeatherReferenceView[]>([])
  const [weatherReviews, setWeatherReviews] = useState<readonly WeatherReviewView[]>([])
  const [ports, setPorts] = useState<readonly PlanningPortOption[]>([])
  const [routeLegs, setRouteLegs] = useState<readonly RouteLegView[]>([])
  const [crewTeamOptions, setCrewTeamOptions] = useState<readonly EligibleCrewTeamOption[]>([])

  function selectSection(next: StudioSectionKey, stopId?: string) {
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('section', next)
    if (stopId) nextParams.set('stopId', stopId)
    else if (next !== 'program') nextParams.delete('stopId')
    setSearchParams(nextParams)
  }

  useEffect(() => {
    if (!cruiseId) return
    const controller = new AbortController()
    const signal = controller.signal
    Promise.all([
      getCruiseDetail({ cruiseId, signal }),
      getCruiseItinerary({ cruiseId, signal }).catch(() => null),
      listCruiseAssignments({ cruiseId, signal }).catch(() => [] as readonly CruiseManagerView[]),
      listCruiseOfferings({ cruiseId, signal }).catch(() => [] as readonly CruiseOfferingView[]),
      listCruiseWindows({ cruiseId, signal }).catch(() => [] as readonly OfferingWindowView[]),
      listCruisePackages({ cruiseId, signal }).catch(() => [] as readonly ServicePackageView[]),
      listCruiseCosts({ cruiseId, signal }).catch(() => [] as readonly CruiseCostView[]),
      getCruiseReadiness({ cruiseId, signal }).catch(() => null),
      listCruiseReviewHistory({ cruiseId, signal }).catch(() => [] as readonly CruiseReviewEventView[]),
      listWeatherReferences({ cruiseId, signal }).catch(() => [] as readonly WeatherReferenceView[]),
      listWeatherReviews({ cruiseId, signal }).catch(() => [] as readonly WeatherReviewView[]),
      loadPorts(signal).catch(() => [] as readonly PlanningPortOption[]),
      listRouteLegs({ status: 'ACTIVE', signal }).catch(() => [] as readonly RouteLegView[]),
      loadCrewTeamOptions ? loadCrewTeamOptions(signal).catch(() => [] as readonly EligibleCrewTeamOption[]) : Promise.resolve([]),
    ])
      .then(([detail, itin, asgn, offs, wins, pkgs, costList, ready, hist, wxRefs, wxRevs, portList, legs, teamOpts]) => {
        if (signal.aborted) return
        setCruise(detail)
        setItinerary(itin)
        setAssignments(asgn)
        setOfferings(offs)
        setWindows(wins)
        setPackages(pkgs.length > 0 ? pkgs : detail.packages)
        setCosts(costList)
        setReadiness(ready)
        setReviewHistory(hist)
        setWeatherRefs(wxRefs)
        setWeatherReviews(wxRevs)
        setPorts(portList)
        setRouteLegs(legs)
        setCrewTeamOptions(teamOpts)
        setError(null)
        setLoading(false)
      })
      .catch(err => {
        if (signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải hồ sơ kế hoạch chuyến du thuyền.')
        setLoading(false)
      })
    return () => controller.abort()
  }, [cruiseId, loadPorts, loadCrewTeamOptions, reloadTick])

  // Sub-prompt A: Register 8-section contextual sidebar inside single CleanCoreShell sidebar
  useEffect(() => {
    if (!onContextualNavChange) return
    if (!cruise) {
      onContextualNavChange(null)
      return
    }
    const stopCount = itinerary?.stops.length ?? cruise.ports.length
    const blockerCount = readiness?.blockers.length ?? 0
    onContextualNavChange({
      backTo: basePath,
      backLabel: listLabel,
      title: cruise.title,
      subtitle: `${cruise.code} · ${CRUISE_STATUS_LABELS[cruise.status]}`,
      activeKey: section,
      groups: [
        {
          title: 'Hồ sơ chuyến',
          items: [
            { key: 'overview', label: 'Tổng quan' },
            { key: 'ship-time', label: 'Tàu và thời gian' },
            { key: 'itinerary', label: 'Hải trình', badge: String(stopCount) },
          ],
        },
        {
          title: 'Nguồn lực & sản phẩm',
          items: [
            { key: 'resources', label: 'Nguồn lực', badge: String(cruise.teams.length) },
            { key: 'program', label: 'Chương trình', badge: String(offerings.length) },
            { key: 'packages', label: 'Gói nghỉ dưỡng', badge: String(packages.length) },
            { key: 'pricing-economics', label: 'Giá và dự toán' },
          ],
        },
        {
          title: 'Phê duyệt',
          items: [
            { key: 'review', label: 'Rà soát kế hoạch', badge: blockerCount > 0 ? String(blockerCount) : undefined },
          ],
        },
      ],
      onSelect: key => {
        const next = parseSection(key, defaultSection)
        const nextParams = new URLSearchParams(searchParams)
        nextParams.set('section', next)
        if (next !== 'program') nextParams.delete('stopId')
        setSearchParams(nextParams)
      },
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cruise, itinerary?.stops.length, offerings.length, packages.length, readiness?.blockers.length, section, basePath, listLabel, onContextualNavChange])

  useEffect(() => {
    return () => {
      onContextualNavChange?.(null)
    }
  }, [onContextualNavChange])

  async function handleMutated(message: string) {
    setFeedback(message)
    setReloadTick(t => t + 1)
  }

  if (loading && !cruise) {
    return (
      <div className={styles.stack}>
        <PageHeader title="Không gian lập kế hoạch chuyến" breadcrumbItems={[{ label: listLabel, to: basePath }]} />
        <Panel><Loading label="Đang tải hồ sơ chuyến du thuyền…" /></Panel>
      </div>
    )
  }

  if (!cruise) {
    return (
      <div className={styles.stack}>
        <PageHeader title="Không tìm thấy chuyến du thuyền" breadcrumbItems={[{ label: listLabel, to: basePath }]} />
        {error && <Notice tone="error" title="Không thể mở hồ sơ">{error}</Notice>}
        <Panel>
          <Empty title="Hồ sơ chuyến không tồn tại hoặc nằm ngoài phạm vi phân công">
            <div style={{ marginTop: 12 }}>
              <Button type="button" tone="secondary" autoWidth onClick={() => navigate(basePath)}>
                Quay lại danh sách
              </Button>
            </div>
          </Empty>
        </Panel>
      </div>
    )
  }

  const isDraft = cruise.status === 'DRAFT'
  const canEditItineraryAndTeams = actorMode === 'cm' && isDraft
  const canEditCommercial = (actorMode === 'cm' || actorMode === 'asm') && isDraft

  const sectionLabels: Record<StudioSectionKey, string> = {
    overview: 'Tổng quan chuyến du thuyền',
    'ship-time': 'Tàu và thời gian khai thác',
    itinerary: 'Hải trình & điểm dừng',
    resources: 'Nguồn lực & thời tiết',
    program: 'Chương trình dịch vụ & hoạt động',
    packages: 'Gói nghỉ dưỡng',
    'pricing-economics': 'Bảng giá & dự toán hiệu quả',
    review: 'Rà soát & phê duyệt kế hoạch',
  }

  return (
    <div className={styles.stack}>
      <PageHeader
        title={sectionLabels[section]}
        breadcrumbItems={[
          { label: listLabel, to: basePath },
          { label: cruise.code, to: `${basePath}/${cruise.id}?section=overview` },
        ]}
        meta={
          <div className={styles.actionRow}>
            <Badge
              label={CRUISE_STATUS_LABELS[cruise.status]}
              tone={cruise.status === 'APPROVED' ? 'success' : cruise.status === 'PENDING_APPROVAL' ? 'warning' : 'neutral'}
            />
            <Badge label={SALE_STATE_LABELS[cruise.saleState]} tone={cruise.saleState === 'OPEN' ? 'success' : 'neutral'} />
          </div>
        }
      />

      {/* Compact Studio Meta Bar (revision as subtle metadata, zero horizontal tab bar) */}
      <div className={styles.studioMetaBar}>
        <div className={styles.studioMetaGroup}>
          <span><strong>Khởi hành:</strong> {formatVnDateTime(cruise.departureAt)} → {formatVnDateTime(cruise.returnAt)}</span>
          <span><strong>Sức chứa khai thác:</strong> {cruise.effectiveMaxPassengers || cruise.maxPassengers} khách</span>
          {readiness && (
            <span>
              <strong>Rà soát:</strong>{' '}
              {readiness.blockers.length === 0 ? 'Không còn điểm chặn' : `${readiness.blockers.length} điểm chặn`}
            </span>
          )}
        </div>
        <span className={styles.studioMetaRevision}>Bản đồng bộ #{cruise.revision}</span>
      </div>

      {cruise.latestReviewEvent?.decision === 'REJECTED' && cruise.latestReviewEvent.reason && cruise.status === 'DRAFT' && section !== 'review' && (
        <Notice tone="warning" title="Kế hoạch vừa được Quản lý vận hành trả lại để chỉnh sửa">
          Lý do: {cruise.latestReviewEvent.reason}
        </Notice>
      )}

      {feedback && <Notice tone="success" title="Đã cập nhật">{feedback}</Notice>}
      {error && <Notice tone="error" title="Có lỗi xảy ra">{error}</Notice>}

      {section === 'overview' && (
        <Panel title="Tổng quan hồ sơ chuyến du thuyền">
          <div className={styles.stack}>
            <div className={styles.kpiGrid}>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Hải trình</span>
                <span className={styles.kpiValue}>{itinerary?.stops.length ?? cruise.ports.length} điểm dừng</span>
                <Button type="button" tone="text" size="compact" autoWidth onClick={() => selectSection('itinerary')}>Mở hải trình →</Button>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Chương trình dịch vụ</span>
                <span className={styles.kpiValue}>{offerings.length} dịch vụ · {windows.length} khung giờ</span>
                <Button type="button" tone="text" size="compact" autoWidth onClick={() => selectSection('program')}>Mở chương trình →</Button>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Gói nghỉ dưỡng</span>
                <span className={styles.kpiValue}>{packages.length} gói</span>
                <Button type="button" tone="text" size="compact" autoWidth onClick={() => selectSection('packages')}>Mở gói nghỉ dưỡng →</Button>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Rà soát & phê duyệt</span>
                <span className={styles.kpiValue}>
                  {readiness?.blockers.length === 0 ? 'Đạt điều kiện' : `${readiness?.blockers.length ?? 0} điểm chặn`}
                </span>
                <Button type="button" tone="text" size="compact" autoWidth onClick={() => selectSection('review')}>Mở rà soát →</Button>
              </div>
            </div>
          </div>
        </Panel>
      )}

      {section === 'ship-time' && (
        <Panel title="Tàu vận hành & khung thời gian (cố định khi khởi tạo bản nháp)">
          <div className={styles.stack}>
            <div className={styles.kpiGrid}>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Mã & tên chuyến</span>
                <span className={styles.kpiValue}>{cruise.code} · {cruise.title}</span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Thời gian mở → đóng bán</span>
                <span className={styles.kpiValue}>
                  {formatVnDateTime(cruise.saleOpenAt)} → {formatVnDateTime(cruise.saleCloseAt)}
                </span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Phạm vi quốc gia</span>
                <span className={styles.kpiValue}>{formatCountryLabel(cruise.scopeCountry)}</span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Trạng thái bản chụp duyệt</span>
                <span className={styles.kpiValue}>{cruise.approvedAt ? `Đã khóa lúc ${formatVnDateTime(cruise.approvedAt)}` : 'Chưa phê duyệt'}</span>
              </div>
            </div>
            <p className={styles.metaText} style={{ margin: 0 }}>
              Tàu vận hành, khung chuyến và tiêu đề chuyến được cố định khi khởi tạo bản nháp để đảm bảo toàn vẹn phiên bản lịch trình và danh sách phòng bán.
            </p>
          </div>
        </Panel>
      )}

      {section === 'itinerary' && (
        <StudioItineraryTab
          cruise={cruise}
          itinerary={itinerary}
          windows={windows}
          ports={ports}
          routeLegs={routeLegs}
          canEdit={canEditItineraryAndTeams}
          canPlanActivities={canEditCommercial}
          onPlanStopActivities={stopId => selectSection('program', stopId)}
          onMutated={handleMutated}
        />
      )}

      {(section === 'resources' || section === 'program') && (
        <StudioResourcesTab
          mode={section}
          initialStopId={programStopId}
          cruise={cruise}
          itinerary={itinerary}
          assignments={assignments}
          offerings={offerings}
          windows={windows}
          weatherRefs={weatherRefs}
          weatherReviews={weatherReviews}
          crewTeamOptions={crewTeamOptions}
          canEditTeamsAndAssign={canEditItineraryAndTeams}
          canEditCommercial={canEditCommercial}
          renderAsmPicker={renderAsmPicker}
          onMutated={handleMutated}
        />
      )}

      {(section === 'packages' || section === 'pricing-economics') && (
        <StudioCommercialTab
          mode={section}
          cruise={cruise}
          offerings={offerings}
          packages={packages}
          costs={costs}
          canEditPackages={canEditCommercial}
          canEditPricingAndCosts={canEditItineraryAndTeams}
          onMutated={handleMutated}
        />
      )}

      {section === 'review' && (
        <StudioReviewTab
          cruise={cruise}
          readiness={readiness}
          reviewHistory={reviewHistory}
          actorMode={actorMode}
          onNavigateSection={next => selectSection(next)}
          onMutated={handleMutated}
        />
      )}
    </div>
  )
}
