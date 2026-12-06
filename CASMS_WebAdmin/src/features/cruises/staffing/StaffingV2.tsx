import { CoordinatorStaffingActions } from './CoordinatorStaffingActions'
import { Icon } from '@/shared/ui'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { journeyTime } from '@/shared/lib/journey-time'
import { Badge, Button, ButtonLink, DataTable, Field, Loading, Modal, Notice, Panel } from '@/shared/ui'
import { cruiseStaffApi } from '../api/cruise-staff-api'
import {
  positionLabels, staffingStatusLabel, staffingApi, staffingCabinStatusLabels, staffingError, staffingMissing, staffingShipStatusLabels, staffingUncoveredWindows,
  type AssignmentOption, type NeedInput, type ReviewDetails, type StaffingAction, type StaffingRequest,
} from './staffing-api'
import styles from './Staffing.module.css'
import {
  assignmentOptionBlockerCopy, assignmentOptionHardBlockers, buildShipReviewSummary, findVerifiedServicePlacement,
  paginateSlice, placementGuidance, placementKey,
  requiresReviewReload, resetImpactCopy, serviceAssignmentOptions, servicePlacementChoices,
} from './ship-review'
import { displayEmployeeIdentityWithSecondary, displayEmployeeName, summarizeOperationalLeadership } from './employee-identity'
import { HrStaffingDetail } from './HrStaffingDetail'
import { isHrWorkflow, resolveHrSyncState, resolveReturnActionGuard } from './hr-staffing-model'
import { resolveStaffingNeedsView } from './staffing-filter'
import { describeReturnImpact } from '../model/preparation-review-model'
import { staffingHrBeforeShip, getV2DossierLink, isV2HistoricalStatus, isV2Workflow, isVoyageServiceConflictError } from './v2-workflow'

function ServiceStaffChoice({request,serviceId,external,used,disabled,inlineError,selectedUserId,onAssign}: {
  request:StaffingRequest;serviceId:string;external:{userId:string;username:string;fullName?:string|null}[];used:Set<string>;disabled:boolean;inlineError?:string;selectedUserId?:string;onAssign:(id:string)=>void
}) {
  const access=useSessionAccess()
  const crew=useReadQuery(`service-staff-choice:${access.userId}:${request.id}:${serviceId}:${request.revision}`,
    useCallback(signal=>staffingApi.candidates(request.cruiseId,'SERVICE',serviceId,signal),[request.cruiseId,serviceId]),
    `service-staff-choice:${access.userId}:${request.id}:${serviceId}:${request.status}`)
  const known=new Set(crew.data?.map(user=>user.userId))
  const choices=[...(crew.data??[]).filter(user=>user.status==='AVAILABLE'),...external.filter(user=>!known.has(user.userId))]
    .filter(user=>!used.has(user.userId))
  const controlledValue = selectedUserId && choices.some(c => c.userId === selectedUserId) ? selectedUserId : ''
  return <Field htmlFor={`hire-svc-${serviceId}`} label="Phân công nhân viên"
    error={inlineError}
    hint={crew.loading?'Đang kiểm tra nhân viên trong chuyến…':crew.error?'Chưa xác minh được nhân viên phù hợp.':choices.length?`${choices.length} nhân viên khả dụng (mỗi nhân viên chỉ phụ trách một dịch vụ trên chuyến)`:'Chưa có thêm nhân viên phù hợp'}>
    <select id={`hire-svc-${serviceId}`} value={controlledValue} disabled={disabled||crew.loading||crew.refreshing||Boolean(crew.error)}
      onChange={event=>{if(event.target.value)onAssign(event.target.value)}}>
      <option value="" disabled>{choices.length?'Chọn nhân viên đủ điều kiện':'Chưa có người phù hợp'}</option>
      {choices.map(user=>{
        const idInfo = displayEmployeeIdentityWithSecondary(user)
        return <option key={user.userId} value={user.userId}>{idInfo.primary}{idInfo.secondary ? ` (${idInfo.secondary})` : ''}</option>
      })}
    </select>
    {crew.error&&<Button tone="text" size="compact" onClick={crew.retry}>Thử lại danh sách nhân viên</Button>}
  </Field>
}

const actions = {
  PENDING_SHIP_REVIEW: { approve: 'SHIP_CHECKED', label: 'Xác nhận và chuyển Nhân sự', back: 'SHIP_RETURN_ASM', backLabel: 'Trả Quản lý dịch vụ và hoạt động bổ sung chương trình' },
  SHIP_REVIEWED: { approve: 'SEND_TO_HR', label: 'Gửi Quản lý nhân sự phân công', back: 'CRM_RETURN_SHIP', backLabel: 'Trả Quản lý tàu' },
  SENT_TO_HR: { approve: 'HR_SUBMITTED', label: 'Gửi Quản lý lịch trình', back: 'HR_RETURN_SHIP', backLabel: 'Yêu cầu bổ sung' },
  HR_SUBMITTED: { approve: 'PLANNER_CONFIRMED', label: 'Xác nhận & gửi Quản lý vận hành duyệt', back: 'CRM_RETURN_HR', backLabel: 'Trả Quản lý nhân sự bổ sung' },
  SHIP_CONFIRMED: { approve: 'PLANNER_CONFIRMED', label: 'Gửi Quản lý vận hành duyệt', back: 'CRM_RETURN_HR', backLabel: 'Trả Quản lý nhân sự bổ sung' },
  PLANNER_CONFIRMED: { approve: 'OPS_APPROVED', label: 'Duyệt phương án nhân sự', back: 'OPS_RETURN_CRM', backLabel: 'Trả Quản lý lịch trình' },
} satisfies Record<string, { approve: StaffingAction; label: string; back: StaffingAction; backLabel: string }>

const stageGuideCopy: Readonly<Record<string, { actor: string; next: string; title: string; detail: string }>> = {
  PENDING_ASM: {
    actor: 'Quản lý dịch vụ',
    next: 'Quản lý tàu',
    title: 'Hoàn thiện chương trình và định biên nhân sự phục vụ',
    detail: 'Quản lý dịch vụ chốt danh sách dịch vụ, hoạt động, tour bờ cùng số lượng nhân viên cần cho từng mục; sau đó chuyển sang Quản lý tàu.',
  },
  PENDING_SHIP_REVIEW: {
    actor: 'Quản lý tàu',
    next: 'Quản lý nhân sự',
    title: 'Mở khu vực phục vụ, gắn thiết bị bán hàng và bố trí dịch vụ',
    detail: 'Thực hiện 3 bước bên dưới: (1) Chọn khu vực mở (có thể thêm vị trí riêng nếu cần) → (2) Gắn thiết bị bán hàng cho khu vực mở → (3) Đặt dịch vụ vào khu vực đã cấu hình, rồi chuyển sang Quản lý nhân sự phân công.',
  },
  SHIP_REVIEWED: {
    actor: 'Quản lý lịch trình',
    next: 'Quản lý nhân sự',
    title: 'Rà soát phương án tàu và chuyển sang Nhân sự phân công',
    detail: 'Kiểm tra lại danh sách khu vực mở, máy POS và định biên dịch vụ trước khi chuyển sang Quản lý nhân sự.',
  },
  SENT_TO_HR: {
    actor: 'Quản lý nhân sự',
    next: 'Quản lý lịch trình',
    title: 'Phân công nhân sự đáp ứng định biên dịch vụ và ca hoạt động',
    detail: 'Phân công đủ nhân viên cho từng dịch vụ, khung giờ vận hành và ca hoạt động/tour bờ, sau đó gửi Quản lý lịch trình rà soát.',
  },
  HR_SUBMITTED: {
    actor: 'Quản lý lịch trình',
    next: 'Hồ sơ chuyến',
    title: 'Rà soát phương án nhân sự và nộp Hồ sơ chuyến',
    detail: 'Đối chiếu nhân viên, vị trí, khung giờ và ca làm. Khi đạt yêu cầu, mở Hồ sơ chuyến và bấm Gửi duyệt để xác nhận đồng bộ nhân sự và trình Quản lý vận hành; hoặc trả Quản lý nhân sự bổ sung.',
  },
  SHIP_CONFIRMED: {
    actor: 'Quản lý lịch trình',
    next: 'Hồ sơ chuyến',
    title: 'Phương án đã xác nhận (trạng thái cũ) — nộp qua Hồ sơ chuyến',
    detail: 'Mở Hồ sơ chuyến để gửi duyệt đồng bộ cho Quản lý vận hành, hoặc trả Quản lý nhân sự bổ sung nếu cần điều chỉnh.',
  },
  PLANNER_CONFIRMED: {
    actor: 'Quản lý vận hành',
    next: 'Duyệt Hồ sơ chuyến',
    title: 'Hồ sơ chuyến và nhân sự đang chờ Quản lý vận hành duyệt đồng bộ',
    detail: 'Luồng V2 phê duyệt hoặc yêu cầu chỉnh sửa trực tiếp trên Hồ sơ chuyến khởi hành (/admin/cruise-plan-reviews), không duyệt nhân sự rời rạc tại đây.',
  },
  OPS_APPROVED: {
    actor: 'Đã phê duyệt',
    next: 'Kiểm tra điều kiện xuất bến',
    title: 'Phương án tàu và nhân sự đã được phê duyệt hoàn tất',
    detail: 'Khu vực mở, máy POS offline và nhân sự phụ trách đã được chốt cho chuyến. Điều kiện xuất bến được kiểm tra riêng.',
  },
}

function staffInitials(label: string) {
  const parts = label.replace(/[_.-]+/g, ' ').trim().split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
  return label.slice(0, 2).toUpperCase()
}

function progressPercent(done: number, total: number) {
  if (total <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)))
}

function knownDemand(value: number | undefined): value is number {
  return value !== undefined && Number.isInteger(value) && value > 0
}

function formatShipStatus(status: string) {
  return staffingShipStatusLabels[status] ?? status
}

function formatCabinStatus(status: string) {
  return staffingCabinStatusLabels[status] ?? status
}

function formatActivityKind(kind: string) {
  if (kind === 'SHORE') return 'Tour tham quan trên bờ'
  if (kind === 'ONBOARD') return 'Hoạt động trên tàu'
  return kind
}

function expectedStatusForAction(action: StaffingAction, currentStatus: string): string | undefined {
  switch (action) {
    case 'SHIP_CHECKED':
    case 'SEND_TO_HR':
    case 'CRM_RETURN_HR':
    case 'RETURNED':
      return 'SENT_TO_HR'
    case 'HR_RETURN_SHIP':
    case 'CRM_RETURN_SHIP':
      return 'PENDING_SHIP_REVIEW'
    case 'SHIP_RETURN_ASM':
      return 'PENDING_ASM'
    case 'OPS_RETURN_CRM':
      return 'SHIP_CONFIRMED'
    case 'HR_SUBMITTED':
    case 'SHIP_CONFIRMED':
    case 'PLANNER_CONFIRMED':
    case 'OPS_APPROVED':
      return action
    default:
      return currentStatus
  }
}

type ServicePlacementDraft = {
  serviceId: string
  deckId: string
  areaId: string
  terminalId: string
  initialDeckId: string
  initialAreaId: string
  initialTerminalId: string
}

function StaffingV2Editor({ presentation = 'full', request, onChanged, onCompleted, onBack, coordinator = false, hrWorkspace = false, readOnly = false, unavailable = false, requestRefreshing = false, requestError, onRetryRequest, refreshKey = 0, initialServiceId, activitySection, detailExpanded = false, onToggleExpand }: {
  presentation?: 'full' | 'coordination'; request: StaffingRequest; onChanged: () => void; onCompleted: () => void; onBack?: () => void; coordinator?: boolean; hrWorkspace?: boolean; readOnly?: boolean; unavailable?: boolean; requestRefreshing?: boolean; requestError?: unknown; onRetryRequest?: () => void; refreshKey?: number; initialServiceId?: string; activitySection?: ReactNode; detailExpanded?: boolean; onToggleExpand?: () => void
}) {
  const access = useSessionAccess()
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])
  const details = useReadQuery(`staffing-review:${access.userId}:${request.id}:${request.revision}:${refreshKey}`,
    useCallback(async signal => {
      const result = await staffingApi.reviewDetails(request.id, signal)
      if (hrWorkspace && (result.request.cruiseId !== request.cruiseId || result.request.workflowVersion !== request.workflowVersion || !isHrWorkflow(result.request))) {
        throw new ApiError('Phương án không còn thuộc phạm vi HR của chuyến.', 403)
      }
      return result
    }, [request.id, request.cruiseId, request.workflowVersion, hrWorkspace]), `staffing-review:${access.userId}:${request.id}`)
  const [latest, setLatest] = useState<{ key: number; data: ReviewDetails }>()
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [error, setError] = useState('')
  const [recoveryNotice, setRecoveryNotice] = useState<{ tone: 'success' | 'info' | 'warning'; title: string; detail: string }>()
  const [posAreaPage, setPosAreaPage] = useState(1)
  const [servicePage, setServicePage] = useState(1)
  const [serviceQuery, setServiceQuery] = useState('')
  const [onlyUnplacedServices, setOnlyUnplacedServices] = useState(false)
  const [stale, setStale] = useState(false)
  const [reason, setReason] = useState('')
  const [returning, setReturning] = useState(false)
  const [onlyShortfall, setOnlyShortfall] = useState(false)
  const [placementDraft, setPlacementDraft] = useState<ServicePlacementDraft | null>(null)
  const [dismissedInitialServiceId, setDismissedInitialServiceId] = useState('')
  const [placementStepError, setPlacementStepError] = useState('')
  const [placementForbidden, setPlacementForbidden] = useState(false)
  const [confirmation, setConfirmation] = useState<{
    title?: string
    receivingRole?: string
    reasonPreview?: string
    message: string
    revision: number
    run: () => void
  }>()
  const [draft, setDraft] = useState<{ areas: string[]; needs: (Omit<NeedInput, 'requiredCount'> & { count: string })[] }>()
  const [rowConflictErrors, setRowConflictErrors] = useState<Record<string, { userId: string; message: string }>>({})
  const state = latest && latest.key === refreshKey && latest.data.request.revision > (details.data?.request.revision ?? 0)
    ? latest.data
    : details.data
  const activeRequest = state?.request ?? request
  const hrDetailVerified = !hrWorkspace || Boolean(details.data && isHrWorkflow(details.data.request)
    && details.data.request.id === request.id && details.data.request.cruiseId === request.cruiseId)
  const isV2 = isV2Workflow(activeRequest)
  const stage = activeRequest.status
  const ship = !hrWorkspace && !readOnly && !coordinator && stage === 'PENDING_SHIP_REVIEW'
    && access.roles.includes('SHIP_MANAGER') && access.has('CRUISE_PREPARATION_READ')
  const shipConfirmation = !hrWorkspace && !readOnly && !coordinator && !isV2 && stage === 'HR_SUBMITTED'
    && access.roles.includes('SHIP_MANAGER') && access.has('CRUISE_PREPARATION_READ')
  const hr = !readOnly && !coordinator && stage === 'SENT_TO_HR' && hrDetailVerified
    && access.roles.includes('HR_MANAGER') && access.canDo('CRUISE_STAFF_ASSIGN')
  const crm = !readOnly && coordinator && access.roles.includes('CRUISE_MANAGER') && access.canDo('CRUISE_PREPARATION_SUBMIT')
  const ops = !hrWorkspace && !readOnly && !coordinator && !isV2 && stage === 'PLANNER_CONFIRMED'
    && access.roles.includes('OPERATIONS_MANAGER') && access.has('CRUISE_VALIDATE')
  const canReadCruiseStaff = access.canDo('CRUISE_STAFF_READ')
  const isHrStaffViewer = !coordinator && access.roles.includes('HR_MANAGER')
  const options = useReadQuery(
    `staffing-need-candidates:${access.userId}:${request.cruiseId}:${request.id}:${request.revision}:${hr}:${refreshKey}`,
    useCallback(signal => hr ? cruiseStaffApi.options(request.cruiseId, signal) : Promise.resolve(null), [request.cruiseId, hr]),
    `staffing-need-candidates:${access.userId}:${request.cruiseId}:${request.id}:${hr}`,
  )
  const cruiseStaffQuery = useReadQuery(
    `cruise-staff-list:${access.userId}:${request.cruiseId}:${request.id}:${request.revision}:${isHrStaffViewer}:${canReadCruiseStaff}:${refreshKey}`,
    useCallback(
      signal => (isHrStaffViewer && canReadCruiseStaff && hrDetailVerified ? cruiseStaffApi.list(request.cruiseId, signal) : Promise.resolve(null)),
      [request.cruiseId, isHrStaffViewer, canReadCruiseStaff, hrDetailVerified],
    ),
    `cruise-staff-list:${access.userId}:${request.cruiseId}:${request.id}:${isHrStaffViewer}:${canReadCruiseStaff}`,
  )
  const workPlanQuery = useReadQuery(
    `staffing-work-plan:${access.userId}:${request.cruiseId}:${request.id}:${request.revision}:${refreshKey}`,
    useCallback(signal => hrDetailVerified ? staffingApi.workPlan(request.cruiseId, signal) : Promise.resolve(null), [request.cruiseId, hrDetailVerified]),
    `staffing-work-plan:${access.userId}:${request.cruiseId}:${request.id}`,
  )
  const hrRevisionMismatch = hrWorkspace && (details.stale || details.data?.request.revision !== request.revision)
  const hrSourcesStale = hrWorkspace && (hrRevisionMismatch || options.stale || workPlanQuery.stale)
  const serviceWindows = (workPlanQuery.data?.windows ?? []).filter(w => w.kind === 'SERVICE')
  const dayFmt = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' })
  const timeFmt = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh', hourCycle: 'h23' })
  const byDay = new Map<string, typeof serviceWindows>()
  const sortedWindows = [...serviceWindows].sort((a, b) => (Date.parse(a.startsAt) || 0) - (Date.parse(b.startsAt) || 0))
  for (const win of sortedWindows) {
    const dayKey = Number.isFinite(Date.parse(win.startsAt)) ? dayFmt.format(new Date(win.startsAt)) : 'Chưa xác định ngày'
    const bucket = byDay.get(dayKey) ?? []
    bucket.push(win)
    byDay.set(dayKey, bucket)
  }
  const dayEntries = [...byDay.entries()]


  const buildInitialPlacementDraft = useCallback((
    reviewState: ReviewDetails,
    service: ReviewDetails['plannedServices'][number],
  ): ServicePlacementDraft => {
    const verified = findVerifiedServicePlacement(reviewState, service)
    const opts = serviceAssignmentOptions(reviewState, service)
    const matchedOpt = verified
      ? opts.find(o => o.areaId === verified.placement.areaId && o.terminalId === verified.placement.terminalId)
      : undefined
    const initialDeckId = matchedOpt?.deckId ?? ''
    const initialAreaId = verified?.placement.areaId ?? ''
    const initialTerminalId = verified?.placement.terminalId ?? ''
    return {
      serviceId: service.serviceId,
      deckId: initialDeckId,
      areaId: initialAreaId,
      terminalId: initialTerminalId,
      initialDeckId,
      initialAreaId,
      initialTerminalId,
    }
  }, [])

  const openPlacementEditor = useCallback((reviewState: ReviewDetails, service: ReviewDetails['plannedServices'][number]) => {
    setPlacementStepError('')
    setPlacementForbidden(false)
    setPlacementDraft(buildInitialPlacementDraft(reviewState, service))
  }, [buildInitialPlacementDraft])

  const effectivePlacementDraft: ServicePlacementDraft | null = placementDraft
    ?? (initialServiceId && dismissedInitialServiceId !== initialServiceId && state && ship
      ? (() => {
          const target = state.plannedServices.find(item => item.serviceId === initialServiceId)
          return target ? buildInitialPlacementDraft(state, target) : null
        })()
      : null)

  function closePlacementEditor() {
    const closingId = effectivePlacementDraft?.serviceId
    if (initialServiceId) setDismissedInitialServiceId(initialServiceId)
    setPlacementDraft(null)
    setPlacementStepError('')
    setPlacementForbidden(false)
    if (closingId) {
      queueMicrotask(() => {
        document.getElementById(`assign-service-${closingId}`)?.focus()
      })
    }
  }

  async function savePlacementDraft(
    service: ReviewDetails['plannedServices'][number],
    option: AssignmentOption,
  ) {
    if (!state || lock.current || busy || stale || readOnly || unavailable || placementForbidden) return
    if (assignmentOptionHardBlockers(option).length > 0) return
    lock.current = true
    setBusy(true)
    setPlacementStepError('')
    setError('')
    setRecoveryNotice(undefined)
    let workingState = state
    const completedSteps: string[] = []
    try {
      if (option.availableActions.includes('OPEN_AREA')) {
        const nextAreas = Array.from(new Set([...(workingState.request.activeAreaIds ?? []), option.areaId]))
        const existingNeeds = (workingState.request.needs ?? []).map(n => ({
          areaId: n.areaId,
          positionCode: n.positionCode,
          requiredCount: n.requiredCount,
        }))
        workingState = await staffingApi.saveShipPlan(workingState.request, nextAreas, existingNeeds)
        setLatest({ key: refreshKey, data: workingState })
        completedSteps.push(`Đã mở khu vực "${option.areaName}"`)
      }
      if ((option.availableActions.includes('OPEN_AREA') || option.availableActions.includes('ASSIGN_AREA_POS')) && option.terminalId !== null) {
        workingState = await staffingApi.placePos(workingState.request, option.areaId, option.terminalId)
        setLatest({ key: refreshKey, data: workingState })
        completedSteps.push(`Đã gắn máy POS "${option.terminalName ?? ''}"`)
      }
      workingState = await staffingApi.placeService(workingState.request, service.serviceId, option.areaId, option.terminalId)
      setLatest({ key: refreshKey, data: workingState })
      const savedServiceId = service.serviceId
      if (initialServiceId) setDismissedInitialServiceId(initialServiceId)
      setPlacementDraft(null)
      setPlacementStepError('')
      setPlacementForbidden(false)
      details.retry()
      onChanged()
      queueMicrotask(() => {
        document.getElementById(`assign-service-${savedServiceId}`)?.focus()
      })
    } catch (cause) {
      const prefix = completedSteps.length > 0
        ? `Đã hoàn tất: ${completedSteps.join(' → ')}. Bước tiếp theo chưa thành công: `
        : ''
      if (mutationOutcomeUnknown(cause)) {
        try {
          const reloaded = await staffingApi.reviewDetails(workingState.request.id, new AbortController().signal)
          setLatest({ key: refreshKey, data: reloaded })
          const updatedSvc = reloaded.plannedServices.find(item => item.serviceId === service.serviceId)
          const verified = updatedSvc ? findVerifiedServicePlacement(reloaded, updatedSvc) : null
          if (verified && verified.placement.areaId === option.areaId && verified.placement.terminalId === option.terminalId) {
            setPlacementDraft(null)
            setPlacementStepError('')
            setRecoveryNotice({
              tone: 'success',
              title: 'Máy chủ đã ghi nhận phân công vị trí',
              detail: `Dịch vụ "${service.name}" đã được bố trí tại ${verified.deckName ? `${verified.deckName} · ` : ''}${verified.areaName}${verified.terminalName ? ` · ${verified.terminalName}` : ' · Không sử dụng máy POS'}.`,
            })
            details.retry()
            onChanged()
            return
          }
          setPlacementStepError(`${prefix}Kết nối gián đoạn — đã đối chiếu với máy chủ và chưa thấy phân công mới được lưu. Hãy kiểm tra bản nháp rồi thử lại.`)
          details.retry()
          return
        } catch {
          setPlacementStepError(`${prefix}Kết nối gián đoạn — chưa xác minh được kết quả trên máy chủ. Hãy tải lại trước khi thử lại.`)
          setStale(true)
          details.retry()
          return
        }
      }
      if (cause instanceof ApiError && cause.status === 403) {
        setPlacementForbidden(true)
        setPlacementStepError(`${prefix}${staffingError(cause)}`)
        return
      }
      if (cause instanceof ApiError && (cause.status === 409 || requiresReviewReload(cause.code))) {
        setPlacementStepError(`${prefix}${staffingError(cause)} Bản nháp được giữ nguyên; hãy tải lại dữ liệu mới nhất để đối chiếu trước khi lưu lại.`)
        setLatest(undefined)
        setStale(true)
        details.retry()
        return
      }
      setPlacementStepError(`${prefix}${staffingError(cause)}`)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function mutate(
    change: () => Promise<ReviewDetails | StaffingRequest>,
    finish = false,
    intent?: { action?: StaffingAction; expectedStatus?: string; returnReason?: string; rowKey?: string; rowUserId?: string; rethrow?: boolean },
  ): Promise<{ ok: true } | { ok: false; message: string }> {
    if (lock.current) {
      return { ok: false, message: 'Đang thực hiện thao tác trước đó. Vui lòng chờ hoàn tất.' }
    }
    if (readOnly || (hrWorkspace && (!hr || hrRevisionMismatch || (!intent?.action && hrSourcesStale)))) {
      return { ok: false, message: 'Cần xác minh lại phiên bản phương án và giữ đúng phạm vi HR trước khi thao tác.' }
    }
    if (stale) {
      return { ok: false, message: 'Dữ liệu phương án đã thay đổi. Hãy tải lại phiên bản mới trước khi thao tác.' }
    }
    if (requestError || details.error) {
      return { ok: false, message: 'Chưa cập nhật được dữ liệu phương án hiện hành. Hãy thử tải lại.' }
    }
    if (requestRefreshing || details.refreshing || unavailable) {
      return { ok: false, message: 'Đang cập nhật dữ liệu phương án mới nhất. Vui lòng thử lại sau giây lát.' }
    }
    const beforeStatus = state?.request.status ?? request.status
    const beforeRevision = state?.request.revision ?? request.revision
    const targetRequestId = state?.request.id ?? request.id
    lock.current = true
    setBusy(true)
    setError('')
    setRecoveryNotice(undefined)
    if (intent?.rowKey) {
      setRowConflictErrors(prev => {
        if (!prev[intent.rowKey!]) return prev
        const next = { ...prev }
        delete next[intent.rowKey!]
        return next
      })
    }
    try {
      const result = await change()
      if (hrWorkspace) {
        const snapshot = 'request' in result ? result.request : result
        if (snapshot.id !== request.id || snapshot.cruiseId !== request.cruiseId
          || snapshot.workflowVersion !== request.workflowVersion || snapshot.revision <= beforeRevision) {
          throw new ApiError('Chưa đối chiếu được phương án sau khi cập nhật.', 502)
        }
      }
      const isReturn = Boolean(intent?.action && (intent.action.includes('_RETURN_') || intent.action === 'RETURNED'))
      if ('request' in result) {
        setLatest({ key: refreshKey, data: result })
      } else if (isReturn) {
        // OQ-12 Option B: Never optimistically retain old assignments after return;
        // reload authoritative canonical state from BE (preserving clearSyncedAssignmentsOnReturn).
        setReturning(false)
        setReason('')
        setDraft(undefined)
        try {
          const canonical = await staffingApi.reviewDetails(targetRequestId, new AbortController().signal)
          setLatest({ key: refreshKey, data: canonical })
        } catch {
          setLatest(undefined)
        }
        details.retry()
        options.retry()
        workPlanQuery.retry()
      } else if (hrWorkspace) {
        setLatest(undefined)
        details.retry()
        options.retry()
        cruiseStaffQuery.retry()
        workPlanQuery.retry()
      } else if (!finish && state) {
        setLatest({ key: refreshKey, data: { ...state, request: result } })
        details.retry()
        options.retry()
        workPlanQuery.retry()
      }
      if (finish) onCompleted()
      else onChanged()
      return { ok: true }
    } catch (cause) {
      if (intent?.rethrow) {
        setError(staffingError(cause))
        if (cause instanceof ApiError && requiresReviewReload(cause.code)) {
          setLatest(undefined)
          setStale(true)
          details.retry()
        }
        throw new Error(staffingError(cause), { cause })
      }
      if (mutationOutcomeUnknown(cause)) {
        const controller = new AbortController()
        try {
          const reloaded = await staffingApi.reviewDetails(targetRequestId, controller.signal)
          const nextReq = reloaded.request
          const matchedStatus = Boolean(intent?.expectedStatus && nextReq.status === intent.expectedStatus)
          const matchedReason = !intent?.returnReason || (nextReq.returnReason ?? '').trim() === intent.returnReason.trim()
          if (matchedStatus && nextReq.revision > beforeRevision && matchedReason) {
            setLatest({ key: refreshKey, data: reloaded })
            setReturning(false)
            setReason('')
            setDraft(undefined)
            setStale(false)
            setError('')
            setRecoveryNotice({
              tone: 'success',
              title: 'Máy chủ đã ghi nhận thao tác trước đó',
              detail: `Kết nối bị gián đoạn sau khi gửi, nhưng phương án đã được chuyển sang trạng thái "${staffingStatusLabel(nextReq)}" (Bản #${nextReq.revision}). Không cần gửi lại.`,
            })
            onChanged()
            return { ok: true }
          }
          if (nextReq.revision === beforeRevision && nextReq.status === beforeStatus) {
            setLatest({ key: refreshKey, data: reloaded })
            setStale(false)
            setError('')
            const msg = 'Kết nối gián đoạn — đã đối chiếu với máy chủ và xác nhận chưa ghi nhận thay đổi.'
            setRecoveryNotice({
              tone: 'warning',
              title: 'Kết nối gián đoạn — chưa ghi nhận thay đổi',
              detail: 'Hệ thống đã đối chiếu với máy chủ và xác nhận yêu cầu vẫn ở trạng thái cũ. Bạn có thể kiểm tra lại và thử gửi lại.',
            })
            return { ok: false, message: msg }
          }
          setLatest({ key: refreshKey, data: reloaded })
          setReturning(false)
          setDraft(undefined)
          setStale(false)
          setError('')
          setRecoveryNotice({
            tone: 'info',
            title: 'Đã đồng bộ trạng thái mới nhất từ máy chủ',
            detail: `Phương án hiện ở trạng thái "${staffingStatusLabel(nextReq)}" (Bản #${nextReq.revision}).`,
          })
          onChanged()
          return { ok: false, message: `Phương án đã chuyển sang trạng thái "${staffingStatusLabel(nextReq)}".` }
        } catch (recoveryError) {
          if (recoveryError instanceof ApiError && recoveryError.status === 403 && intent?.expectedStatus === 'PENDING_ASM') {
            setReturning(false)
            setReason('')
            setDraft(undefined)
            setStale(false)
            setError('')
            onCompleted()
            return { ok: true }
          }
          const msg = staffingError(cause)
          setError(msg)
          setLatest(undefined)
          setStale(true)
          details.retry()
          return { ok: false, message: msg }
        }
      }
      const msg = staffingError(cause)
      if (intent?.rowKey && intent.rowUserId && isVoyageServiceConflictError(cause)) {
        setRowConflictErrors(prev => ({
          ...prev,
          [intent.rowKey!]: { userId: intent.rowUserId!, message: msg },
        }))
        return { ok: false, message: msg }
      }
      setError(msg)
      if (cause instanceof ApiError && (requiresReviewReload(cause.code) || hrWorkspace && [401, 403, 409].includes(cause.status))) {
        setLatest(undefined)
        setStale(true)
        details.retry()
        if (hrWorkspace) {
          options.retry()
          cruiseStaffQuery.retry()
          workPlanQuery.retry()
          onChanged()
        }
      }
      if (cause instanceof ApiError && cause.code === 'HANDOFF_TOUR_LOCKED') {
        setReturning(false)
        details.retry()
      }
      return { ok: false, message: msg }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  if (!state && !stale) {
    if (details.loading) return <Loading label="Đang tải phương án…" />
    return <Notice title="Chưa tải được phương án" tone="error">
      {staffingError(details.error)} <Button tone="text" onClick={details.retry}>Thử lại</Button>
    </Notice>
  }
  if (!state) return <Notice title="Cần tải lại phương án" tone="warning">
    <p>{error}</p>
    {details.loading ? <Loading label="Đang tải phương án mới…" /> :
      <Button tone="secondary" onClick={details.retry}>Tải lại phương án</Button>}
  </Notice>
  const current = state.request
  const legacyShip = ship && current.workflowVersion !== 'V2'
  const editingPlacement = ship && (!legacyShip || current.asmProgramWorkflow)
  const v2DossierLink = current.workflowVersion === 'V2'
    ? (crm
        ? getV2DossierLink(current, 'CRM')
        : (access.roles.includes('OPERATIONS_MANAGER') && !coordinator)
          ? getV2DossierLink(current, 'OPS')
          : null)
    : null
  const v2HistoricalState = !staffingHrBeforeShip(current) && current.workflowVersion === 'V2' && isV2HistoricalStatus(current.status)
  const action = readOnly
    ? undefined
    : legacyShip
      ? { approve: 'SHIP_CHECKED' as const, label: 'Xác nhận phương án tàu', back: undefined, backLabel: '' }
      : crm && (current.shipPlanStale || current.status === 'OPS_APPROVED')
        ? { approve: undefined, label: '', back: 'CRM_RETURN_SHIP' as const, backLabel: 'Trả Quản lý tàu kiểm tra lại' }
        : current.workflowVersion === 'V2'
          ? ship
            ? actions.PENDING_SHIP_REVIEW
            : hr
              ? actions.SENT_TO_HR
              : crm && (stage === 'HR_SUBMITTED' || stage === 'SHIP_CONFIRMED')
                ? { approve: undefined, label: '', back: 'CRM_RETURN_HR' as const, backLabel: 'Trả Quản lý nhân sự bổ sung' }
                : crm && stage === 'SHIP_REVIEWED'
                  ? { approve: undefined, label: '', back: 'CRM_RETURN_SHIP' as const, backLabel: 'Trả Quản lý tàu kiểm tra lại' }
                  : undefined
          : ship || shipConfirmation || hr || ops || crm && (stage === 'SHIP_REVIEWED' || stage === 'HR_SUBMITTED' || stage === 'SHIP_CONFIRMED')
            ? actions[current.status as keyof typeof actions]
            : undefined
  const selected = current.activeAreaIds ?? []
  const needs = current.needs ?? []
  const serviceNeeds = current.serviceNeeds ?? []
  const activeAreas = state.areas.filter(area => legacyShip || selected.includes(area.areaId))
  const shipSummary = buildShipReviewSummary(state)
  const ready = shipSummary.ready
  const canAssignNeeds = hr && !current.shipPlanStale
  const placementNotApplicable = current.workflowVersion === 'V2' && ready
    && activeAreas.length === 0 && state.plannedServices.length === 0
  const hasAreaPlanning = state.areas.length > 0 || state.plannedServices.length > 0
    || selected.length > 0 || needs.length > 0
  const working = draft ?? {
    areas: selected,
    needs: needs.map(need => ({ areaId: need.areaId, positionCode: need.positionCode, count: String(need.requiredCount) })),
  }
  const invalid = working.needs.some(need => !/^\d+$/.test(need.count) || Number(need.count) < 1 || Number(need.count) > 2147483647)
  const disabled = busy || stale || readOnly || unavailable || details.loading || details.refreshing || Boolean(details.error) || options.refreshing || Boolean(options.error) || current.revision < request.revision
  const activePlacementService = effectivePlacementDraft
    ? state.plannedServices.find(item => item.serviceId === effectivePlacementDraft.serviceId) ?? null
    : null
  const placementAllOptions = activePlacementService ? serviceAssignmentOptions(state, activePlacementService) : []
  const placementDeckOptions = Array.from(
    new Map(placementAllOptions.map(opt => [opt.deckId, { deckId: opt.deckId, deckName: opt.deckName }])).values(),
  )
  const placementAreaOptions = effectivePlacementDraft?.deckId
    ? Array.from(
        new Map(
          placementAllOptions
            .filter(opt => opt.deckId === effectivePlacementDraft.deckId)
            .map(opt => [opt.areaId, { areaId: opt.areaId, areaName: opt.areaName }]),
        ).values(),
      )
    : []
  const placementTerminalOptions = effectivePlacementDraft?.deckId && effectivePlacementDraft.areaId
    ? placementAllOptions.filter(opt => opt.deckId === effectivePlacementDraft.deckId && opt.areaId === effectivePlacementDraft.areaId)
    : []
  const placementSelectedOption = effectivePlacementDraft
    ? placementTerminalOptions.find(opt => opt.terminalId === effectivePlacementDraft.terminalId) ?? null
    : null
  const placementHardBlockers = placementSelectedOption ? assignmentOptionHardBlockers(placementSelectedOption) : []
  const placementIsDirty = Boolean(
    effectivePlacementDraft && (
      effectivePlacementDraft.deckId !== effectivePlacementDraft.initialDeckId
      || effectivePlacementDraft.areaId !== effectivePlacementDraft.initialAreaId
      || effectivePlacementDraft.terminalId !== effectivePlacementDraft.initialTerminalId
    ),
  )
  const placementWillOpenArea = Boolean(placementSelectedOption?.availableActions.includes('OPEN_AREA'))
  const placementWillAssignPos = Boolean(
    placementSelectedOption && (placementWillOpenArea || placementSelectedOption.availableActions.includes('ASSIGN_AREA_POS')),
  )
  const placementDiffersFromProposal = Boolean(
    placementSelectedOption && activePlacementService?.proposal?.deckName
    && placementSelectedOption.deckName !== activePlacementService.proposal.deckName,
  )
  function confirmImpact(action: 'save' | StaffingAction, run: () => void) {
    const message = resetImpactCopy(current, action)
    if (message) setConfirmation({ message, revision: current.revision, run })
    else run()
  }
  function confirmReturnAction(returnAction: StaffingAction, reasonText: string, run: () => void) {
    const impact = describeReturnImpact(current, returnAction)
    setConfirmation({
      title: 'Xác nhận trả phương án nhân sự',
      receivingRole: impact.receivingRole,
      reasonPreview: reasonText,
      message: impact.impactSummary,
      revision: current.revision,
      run,
    })
  }
  const name = (id: string) => {
    const member = state.staff.find(staff => staff.userId === id)
      ?? options.data?.users.find(user => user.userId === id)
    return member ? displayEmployeeName(member) : id
  }
  const leadership = summarizeOperationalLeadership(state.staff)

  const totalCabins = state.ship?.cabins.length ?? 0
  const availableCabins = state.ship?.cabins.filter(cabin => cabin.status === 'AVAILABLE').length ?? 0
  const posCoveredCount = shipSummary.posCoveredAreas
  const servicesCoveredCount = shipSummary.placedServices
  const pagedActiveAreas = paginateSlice(activeAreas, posAreaPage, 10)
  const normalizedServiceQuery = serviceQuery.trim().toLowerCase()
  const filteredPlannedServices = state.plannedServices.filter(service => {
    const candidates = servicePlacementChoices(state, service)
    const isPlaced = service.placements.some(item => current.workflowVersion === 'V2'
      ? candidates.some(candidate => placementKey(candidate) === placementKey(item))
      : activeAreas.some(area => area.areaId === item.areaId))
    if (onlyUnplacedServices && isPlaced) return false
    if (!normalizedServiceQuery) return true
    const haystack = `${service.name} ${service.proposal?.deckName ?? ''} ${service.proposal?.note ?? ''}`.toLowerCase()
    return haystack.includes(normalizedServiceQuery)
  })
  const pagedPlannedServices = paginateSlice(filteredPlannedServices, servicePage, 10)
  const unknownServiceDemand = serviceNeeds.length === 0
    && state.plannedServices.some(item => !knownDemand(item.requiredStaffCount))
  const unknownActivityDemand = state.activities.some(item => !knownDemand(item.requiredStaffCount))
  const totalServiceRequired = serviceNeeds.length > 0
    ? serviceNeeds.reduce((sum, item) => sum + item.requiredCount, 0)
    : state.plannedServices.reduce((sum, item) => sum + (knownDemand(item.requiredStaffCount) ? item.requiredStaffCount : 0), 0)
  const totalServiceAssigned = serviceNeeds.reduce((sum, item) => sum + item.assignedUserIds.length, 0)
  const totalAreaRequired = needs.reduce((sum, need) => sum + need.requiredCount, 0)
  const totalAreaAssigned = needs.reduce((sum, need) => sum + need.assignedUserIds.length, 0)
  const totalRequired = totalServiceRequired + totalAreaRequired
  const noStaffingDemand = current.workflowVersion === 'V2' && !unknownServiceDemand && totalRequired === 0 && state.activities.length === 0
  const totalAssigned = totalServiceAssigned + totalAreaAssigned
  const missingStaffCount = staffingMissing(current)
  const uncoveredWindowCount = staffingUncoveredWindows(current)
  const totalOperationalWindows = serviceNeeds.reduce((sum, item) => sum + (item.operationalWindowCount ?? 0), 0)
  const activitiesCoveredCount = state.activities.filter(activity => knownDemand(activity.requiredStaffCount)
    && activity.staffIds.length >= activity.requiredStaffCount).length
  const missingActivitiesCount = Math.max(0, state.activities.length - activitiesCoveredCount)
  const draftHeadcount = working.needs.reduce((sum, item) => sum + (/^\d+$/.test(item.count) ? Number(item.count) : 0), 0)
  const approvedHasShortage = current.status === 'OPS_APPROVED'
    && (current.shipPlanStale || missingStaffCount > 0 || uncoveredWindowCount > 0 || missingActivitiesCount > 0)

  const baseStageGuide = stageGuideCopy[current.status]
  const stageGuide = current.workflowVersion !== 'V2' && current.status === 'HR_SUBMITTED'
    ? {
      actor: 'Quản lý tàu',
      next: 'Quản lý lịch trình',
      title: 'Kiểm tra phương án nhân sự sau phân công',
      detail: 'Đối chiếu nhân viên, vị trí và ca làm với nhu cầu hoạt động trước khi chuyển Quản lý lịch trình.',
    }
    : approvedHasShortage
      ? {
        actor: 'Đã phê duyệt · Cần rà soát lại',
        next: 'Rà soát thiếu hụt / cấu hình',
        title: 'Phương án đã phê duyệt nhưng chưa đáp ứng đầy đủ',
        detail: 'Trạng thái phê duyệt là Đã phê duyệt, nhưng dữ liệu hiện tại còn cấu hình lỗi thời hoặc thiếu nhân sự / khung giờ vận hành.',
      }
      : baseStageGuide

  const shipProgramContent = (
    <div className={styles.section}>
      {!!state.ship?.cabins.length && (
        <details className={styles.details}>
          <summary>Xem tình trạng cabin ({availableCabins}/{totalCabins} sẵn sàng)</summary>
          <ul className={styles.cabinGrid}>
            {state.ship.cabins.map(cabin => (
              <li key={cabin.cabinId} className={styles.cabinItem}>
                <strong>Cabin {cabin.number}</strong>
                <Badge
                  label={formatCabinStatus(cabin.status)}
                  tone={cabin.status === 'AVAILABLE' ? 'success' : 'warning'}
                />
              </li>
            ))}
          </ul>
        </details>
      )}
      {placementNotApplicable && <p className={styles.subtle}>Không áp dụng cấu hình khu vực phục vụ và POS cho chuyến này.</p>}

      {ship && !legacyShip && hasAreaPlanning && (
        <fieldset disabled={disabled} className={styles.fieldsetBox}>
          <legend>Mở khu vực phục vụ</legend>
          <div className={styles.stepSectionHead}>
            <div className={styles.stepSectionTitleGroup}>
              <strong>Chọn khu vực phục vụ mở cho chuyến</strong>
            </div>
            <Badge
              label={draft ? 'Có thay đổi chưa lưu' : activeAreas.length > 0 ? `Đã lưu ${activeAreas.length} khu vực mở` : 'Chưa chọn khu vực'}
              tone={draft ? 'warning' : activeAreas.length > 0 ? 'success' : 'neutral'}
            />
          </div>
          <p className={styles.statusNote}>
            Tick chọn các khu vực sẽ hoạt động để gắn máy POS và bố trí dịch vụ của Quản lý dịch vụ. Định biên nhân viên phục vụ dịch vụ lấy trực tiếp từ Quản lý dịch vụ; chỉ cần bổ sung thêm vị trí riêng (nếu khu vực không có dịch vụ hoặc cần thêm vị trí đặc thù).
            {working.areas.length > 0 && ` Đang chọn ${working.areas.length} khu vực mở${draftHeadcount > 0 ? ` · Vị trí bổ sung riêng: ${draftHeadcount} người` : ''}.`}
          </p>
          <div className={styles.areaGrid}>
            {state.areas.length === 0 && (
              <Notice tone="warning" title="Tàu chưa có khu vực dịch vụ hoặc máy POS offline">
                Tàu này chưa được gắn dịch vụ vào khu vực 3D hoặc chưa đăng ký máy POS offline. Quản trị hệ thống cần vào Hồ sơ tàu → Khu vực dịch vụ để cấu hình trước khi Quản lý tàu mở khu vực.
              </Notice>
            )}
            {state.areas.map(area => {
              const checked = working.areas.includes(area.areaId)
              const areaNeeds = working.needs.filter(need => need.areaId === area.areaId)
              return (
                <div key={area.areaId} className={`${styles.areaCard} ${checked ? styles.areaCardActive : ''}`.trim()}>
                  <div className={styles.areaCheckRow}>
                    <label className={styles.areaCheckLabel}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={event => setDraft({
                          areas: event.target.checked
                            ? [...working.areas, area.areaId]
                            : working.areas.filter(id => id !== area.areaId),
                          needs: working.needs.filter(need => need.areaId !== area.areaId),
                        })}
                      />
                      <span>{area.name}</span>
                    </label>
                    <div className={styles.rowMeta}>
                      <Badge
                        label={area.eligibleTerminals.length ? `${area.eligibleTerminals.length} máy POS hợp lệ` : 'Chưa có POS hợp lệ'}
                        tone={area.eligibleTerminals.length ? 'info' : 'warning'}
                      />
                      {checked && areaNeeds.length > 0 && (
                        <Badge
                          label={`+${areaNeeds.reduce((s, n) => s + Number(n.count || 0), 0)} vị trí bổ sung`}
                          tone="success"
                        />
                      )}
                    </div>
                  </div>
                  {checked && (
                    <details className={styles.details} open={areaNeeds.length > 0}>
                      <summary>Nhu cầu nhân sự bổ sung riêng tại khu vực này (tùy chọn)</summary>
                      <div className={styles.positionGrid}>
                        {state.positionOptions.map(position => {
                          const id = `staffing-${area.areaId}-${position}`
                          const count = working.needs.find(need => need.areaId === area.areaId && need.positionCode === position)?.count ?? ''
                          const invalidCount = count !== '' && (!/^\d+$/.test(count) || Number(count) < 1 || Number(count) > 2147483647)
                          return (
                            <Field
                              key={id}
                              htmlFor={id}
                              label={positionLabels[position] ?? position}
                              error={invalidCount ? 'Nhập số nguyên dương từ 1 trở lên.' : undefined}
                            >
                              <input
                                id={id}
                                type="number"
                                min={1}
                                max={2147483647}
                                step={1}
                                placeholder="Để trống nếu không cần"
                                value={count}
                                onChange={event => {
                                  const next = working.needs.filter(need => need.areaId !== area.areaId || need.positionCode !== position)
                                  if (event.target.value) next.push({ areaId: area.areaId, positionCode: position, count: event.target.value })
                                  setDraft({ ...working, needs: next })
                                }}
                              />
                            </Field>
                          )
                        })}
                      </div>
                    </details>
                  )}
                </div>
              )
            })}
          </div>
          <div className={styles.actions}>
            <Button
              autoWidth
              disabled={disabled || invalid || !draft}
              onClick={() => confirmImpact('save', () => void mutate(async () => {
                const updated = await staffingApi.saveShipPlan(
                  current,
                  working.areas,
                  working.needs.map(({ areaId, positionCode, count }) => ({
                    areaId,
                    positionCode,
                    requiredCount: Number(count),
                  })),
                )
                setDraft(undefined)
                return updated
              }))}
            >
              Lưu khu vực mở
            </Button>
            {draft && (
              <Button tone="secondary" autoWidth disabled={disabled} onClick={() => setDraft(undefined)}>
                Hủy thay đổi chưa lưu
              </Button>
            )}
          </div>
        </fieldset>
      )}

      {activeAreas.length > 0 && (
        <div className={styles.subSection}>
          <div className={styles.stepSectionHead}>
            <div className={styles.stepSectionTitleGroup}>
              <h3>{editingPlacement ? 'Gán máy POS cố định cho từng khu vực mở' : 'Khu vực mở và máy POS phục vụ'}</h3>
            </div>
            <Badge
              label={`${posCoveredCount}/${activeAreas.length} khu vực đã gắn POS`}
              tone={posCoveredCount === activeAreas.length ? 'success' : 'warning'}
            />
          </div>
          <p className={styles.statusNote}>
            Máy POS được lắp đặt cố định theo tàu và tái sử dụng cho nhiều chuyến ({shipSummary.reusablePosAreas}/{activeAreas.length} khu vực mở đã có POS cố định đủ điều kiện). Chọn POS tại đây chỉ xác nhận phạm vi sử dụng cho chuyến hiện tại, không di dời thiết bị vật lý.
          </p>
          <ul className={styles.rows}>
            {pagedActiveAreas.items.map(area => {
              const hasPos = area.terminals.length > 0
              const posChoices = legacyShip ? state.terminalOptions : area.eligibleTerminals
              const areaNeedsSummary = needs
                .filter(need => need.areaId === area.areaId)
                .map(need => `${positionLabels[need.positionCode] ?? need.positionCode}: ${need.requiredCount} người`)
                .join(' · ')
              return (
                <li className={styles.row} key={area.areaId}>
                  <div className={styles.rowMain}>
                    <strong>{area.name}</strong>
                    {areaNeedsSummary && <small className={styles.subtle}>{areaNeedsSummary}</small>}
                  </div>
                  <div className={styles.rowMeta}>
                    <Badge
                      label={
                        hasPos
                          ? `Tái sử dụng POS: ${area.terminals.map(t => t.name).join(', ')}`
                          : posChoices.length > 0
                            ? `Có ${posChoices.length} POS cố định sẵn sàng`
                            : 'Thiếu POS cấu hình trên tàu'
                      }
                      tone={hasPos ? 'success' : posChoices.length > 0 ? 'info' : 'warning'}
                    />
                    {editingPlacement && (
                      <div className={styles.rowControl}>
                        <Field htmlFor={`pos-${area.areaId}`} label="Máy POS">
                          <select
                            id={`pos-${area.areaId}`}
                            disabled={disabled || Boolean(draft) || posChoices.length === 0}
                            value={area.terminals.find(terminal => posChoices.some(choice => choice.terminalId === terminal.terminalId))?.terminalId ?? ''}
                            onChange={event => {
                              const terminal = event.target.value
                              if (posChoices.some(choice => choice.terminalId === terminal)) {
                                void mutate(() => staffingApi.placePos(current, area.areaId, terminal))
                              }
                            }}
                          >
                            <option value="" disabled>
                              {legacyShip || area.eligibleTerminals.length ? 'Chọn máy POS cố định' : 'Chưa có máy POS hợp lệ'}
                            </option>
                            {posChoices.map(terminal => (
                              <option key={terminal.terminalId} value={terminal.terminalId}>{terminal.name}</option>
                            ))}
                          </select>
                        </Field>
                      </div>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          {pagedActiveAreas.totalPages > 1 && (
            <div className={styles.inboxToolbar} role="navigation" aria-label="Phân trang khu vực mở và POS">
              <span className={styles.subtle}>
                Hiển thị {pagedActiveAreas.startIndex}–{pagedActiveAreas.endIndex} / {pagedActiveAreas.totalItems} khu vực
              </span>
              <div className={styles.inboxTabs}>
                <Button size="compact" autoWidth tone="secondary" disabled={pagedActiveAreas.page <= 1} onClick={() => setPosAreaPage(pagedActiveAreas.page - 1)}>
                  Trước
                </Button>
                <span className={styles.subtle}>Trang {pagedActiveAreas.page}/{pagedActiveAreas.totalPages}</span>
                <Button size="compact" autoWidth tone="secondary" disabled={pagedActiveAreas.page >= pagedActiveAreas.totalPages} onClick={() => setPosAreaPage(pagedActiveAreas.page + 1)}>
                  Sau
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {state.plannedServices.length > 0 && (
        <div className={styles.subSection}>
          <div className={styles.stepSectionHead}>
            <div className={styles.stepSectionTitleGroup}>
              <h3>{editingPlacement ? 'Bố trí dịch vụ trên tàu vào khu vực đã có POS' : 'Dịch vụ trên tàu'}</h3>
            </div>
            <Badge
              label={`${servicesCoveredCount}/${state.plannedServices.length} dịch vụ đã bố trí`}
              tone={servicesCoveredCount === state.plannedServices.length ? 'success' : 'warning'}
            />
          </div>
          {editingPlacement && (
            <p className={styles.statusNote}>
              Gợi ý boong từ Quản lý dịch vụ và hoạt động chỉ mang tính tham khảo. Quản lý tàu chọn boong, khu vực phục vụ và máy POS thực tế cho từng dịch vụ rồi bấm “Lưu phân công”.
            </p>
          )}
          {state.plannedServices.length > 5 && (
            <div className={styles.inboxToolbar}>
              <Field htmlFor="ship-service-search" label="Tìm dịch vụ / boong đề xuất">
                <input
                  id="ship-service-search"
                  type="search"
                  placeholder="Nhập tên dịch vụ hoặc boong…"
                  value={serviceQuery}
                  onChange={event => {
                    setServiceQuery(event.target.value)
                    setServicePage(1)
                  }}
                />
              </Field>
              <div className={styles.inboxTabs} role="group" aria-label="Lọc dịch vụ theo tình trạng bố trí">
                <Button
                  size="compact"
                  autoWidth
                  tone={!onlyUnplacedServices ? 'primary' : 'secondary'}
                  onClick={() => {
                    setOnlyUnplacedServices(false)
                    setServicePage(1)
                  }}
                >
                  Tất cả ({state.plannedServices.length})
                </Button>
                <Button
                  size="compact"
                  autoWidth
                  tone={onlyUnplacedServices ? 'primary' : 'secondary'}
                  onClick={() => {
                    setOnlyUnplacedServices(true)
                    setServicePage(1)
                  }}
                >
                  Chưa bố trí ({shipSummary.missingServices})
                </Button>
              </div>
            </div>
          )}
          <ul className={styles.rows}>
            {pagedPlannedServices.items.map(service => {
              const proposal = service.proposal && (
                <div className={styles.rowMeta}>
                  <small className={styles.subtle}>
                    Boong gợi ý (Tham khảo từ ASM): <strong>{service.proposal.deckName}</strong>{service.proposal.note ? ` · ${service.proposal.note}` : ''}
                  </small>
                </div>
              )
              const verifiedPlacement = findVerifiedServicePlacement(state, service)
              const actualSummary = verifiedPlacement
                ? `${verifiedPlacement.deckName ? `${verifiedPlacement.deckName} · ` : ''}${verifiedPlacement.areaName}${verifiedPlacement.terminalName ? ` · ${verifiedPlacement.terminalName}` : ' · Không sử dụng máy POS'}`
                : null
              const differsFromProposal = Boolean(
                verifiedPlacement?.deckName && service.proposal?.deckName
                && verifiedPlacement.deckName !== service.proposal.deckName,
              )
              const serviceOptions = serviceAssignmentOptions(state, service)
              const hasAnyOption = serviceOptions.length > 0 || servicePlacementChoices(state, service).length > 0
              const blocker = service.placementBlocker && placementGuidance[service.placementBlocker]
              if (!editingPlacement) {
                return (
                  <li key={service.serviceId} className={styles.row}>
                    <div className={styles.rowMain}>
                      <div className={styles.rowMeta}>
                        <strong>{service.name}</strong>
                        <span>{knownDemand(service.requiredStaffCount) ? `Cần ${service.requiredStaffCount} nhân viên` : 'Chưa có nhu cầu nhân sự'}</span>
                      </div>
                      {proposal}
                      {actualSummary && (
                        <small className={styles.subtle}>
                          Vị trí thực tế: <strong>{actualSummary}</strong>
                          {differsFromProposal ? ' (Khác boong gợi ý)' : ''}
                        </small>
                      )}
                      {!actualSummary && blocker && <small className={styles.subtle}>{blocker}</small>}
                    </div>
                    <Badge
                      label={actualSummary ? 'Đã phân công' : 'Chưa có phân công hợp lệ'}
                      tone={actualSummary ? 'success' : 'warning'}
                    />
                  </li>
                )
              }
              return (
                <li
                  key={service.serviceId}
                  className={`${styles.row} ${effectivePlacementDraft?.serviceId === service.serviceId ? styles.rowActive : ''}`}
                  data-service-id={service.serviceId}
                >
                  <div className={styles.rowMain}>
                    <div className={styles.rowMeta}>
                      <strong>{service.name}</strong>
                      <span>{knownDemand(service.requiredStaffCount) ? `Cần ${service.requiredStaffCount} nhân viên` : 'Chưa có nhu cầu nhân sự'}</span>
                      <Badge
                        label={actualSummary ? 'Đã phân công' : 'Chưa có phân công hợp lệ'}
                        tone={actualSummary ? 'success' : 'warning'}
                      />
                    </div>
                    {proposal}
                    {actualSummary ? (
                      <small className={styles.subtle}>
                        Vị trí &amp; POS thực tế: <strong>{actualSummary}</strong>
                        {differsFromProposal ? ` · Khác boong gợi ý (${service.proposal?.deckName})` : ''}
                      </small>
                    ) : !hasAnyOption ? (
                      <small className={styles.subtle}>
                        {blocker ?? 'Chưa có khu vực phục vụ và máy POS khả dụng trên tàu.'}
                      </small>
                    ) : null}
                  </div>
                  <div className={styles.rowControl}>
                    <Button
                      id={`assign-service-${service.serviceId}`}
                      size="compact"
                      tone={actualSummary ? 'secondary' : 'primary'}
                      autoWidth
                      disabled={disabled || Boolean(draft) || !hasAnyOption}
                      onClick={() => openPlacementEditor(state, service)}
                    >
                      {actualSummary ? 'Đổi vị trí' : 'Phân công vị trí'}
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
          {pagedPlannedServices.totalItems === 0 && (
            <p className={styles.statusNote}>Không có dịch vụ phù hợp với bộ lọc hiện tại.</p>
          )}
          {pagedPlannedServices.totalPages > 1 && (
            <div className={styles.inboxToolbar} role="navigation" aria-label="Phân trang dịch vụ trên tàu">
              <span className={styles.subtle}>
                Hiển thị {pagedPlannedServices.startIndex}–{pagedPlannedServices.endIndex} / {pagedPlannedServices.totalItems} dịch vụ
              </span>
              <div className={styles.inboxTabs}>
                <Button size="compact" autoWidth tone="secondary" disabled={pagedPlannedServices.page <= 1} onClick={() => setServicePage(pagedPlannedServices.page - 1)}>
                  Trước
                </Button>
                <span className={styles.subtle}>Trang {pagedPlannedServices.page}/{pagedPlannedServices.totalPages}</span>
                <Button size="compact" autoWidth tone="secondary" disabled={pagedPlannedServices.page >= pagedPlannedServices.totalPages} onClick={() => setServicePage(pagedPlannedServices.page + 1)}>
                  Sau
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )

  const areaNeedStaffIds = new Set(needs.flatMap(item => item.assignedUserIds))
  const usedStaffAcrossPlan = new Set([
    ...serviceNeeds.flatMap(item => item.assignedUserIds),
    ...needs.flatMap(item => item.assignedUserIds),
  ])

  const needsView = resolveStaffingNeedsView(serviceNeeds, needs, onlyShortfall)
  const visibleServiceNeeds = needsView.visibleServiceNeeds
  const visibleAreaNeeds = needsView.visibleAreaNeeds

  const staffingAssignmentPanel = !ship && (
    <Panel title={hr ? 'Phân công nhân sự phục vụ' : 'Nhân sự phục vụ'}>
      <div className={styles.section}>
        {options.error && (
          <Notice title="Chưa tải được nhân viên" tone="error">
            <Button tone="text" onClick={options.retry}>Thử lại</Button>
          </Notice>
        )}
        {!serviceNeeds.length && !needs.length && <p className={styles.statusNote}>Chuyến này chưa có nhu cầu nhân sự tại dịch vụ hoặc khu vực.</p>}

        {needsView.showFilterToolbar && (
          <div className={styles.inboxToolbar}>
            <div className={styles.inboxTabs} role="group" aria-label="Lọc theo tình trạng nhân sự">
              <Button size="compact" autoWidth tone={!onlyShortfall ? 'primary' : 'secondary'} onClick={() => setOnlyShortfall(false)}>
                Tất cả ({needsView.totalRows})
              </Button>
              <Button size="compact" autoWidth tone={onlyShortfall ? 'primary' : 'secondary'} onClick={() => setOnlyShortfall(true)}>
                Còn thiếu ({needsView.shortfallRowCount})
              </Button>
            </div>
            <span className={styles.subtle}>
              Đã phân công <strong>{totalAssigned}/{totalRequired}</strong> nhân sự
            </span>
          </div>
        )}

        {needsView.allCoveredWhileFiltered && (
          <div className={styles.statusNote} role="status">
            <span>Tất cả vị trí dịch vụ và khu vực đã đủ nhân sự.</span>{' '}
            <Button tone="text" size="compact" autoWidth onClick={() => setOnlyShortfall(false)}>
              Xem tất cả ({needsView.totalRows})
            </Button>
          </div>
        )}

        {visibleServiceNeeds.length > 0 && (
          <ul className={styles.rows}>
            {visibleServiceNeeds.map(item => {
              const assigned = item.assignedUserIds
              const assignedSet = new Set(assigned)
              const gap = Math.max(0, item.requiredCount - assigned.length)
              const totalWindows = item.operationalWindowCount ?? 0
              const uncoveredWindows = item.uncoveredWindowCount ?? 0
              const fullyCovered = gap === 0 && uncoveredWindows === 0
              // Flexible staffing: allow an employee assigned to another non-overlapping service
              // to remain selectable; exclude only staff already assigned to this service or an area need.
              const candidates = (options.data?.users ?? []).filter(user =>
                user.allowedRoles.includes('ONBOARD_STAFF')
                && !assignedSet.has(user.userId)
                && !areaNeedStaffIds.has(user.userId)
                && (state.staff.find(staff => staff.userId === user.userId)?.role ?? 'ONBOARD_STAFF') === 'ONBOARD_STAFF',
              )
              return (
                <li className={styles.row} key={item.serviceId}>
                  <div className={styles.rowMain}>
                    <div className={styles.rowMeta}>
                      <strong>{item.serviceName}</strong>
                      <span className={styles.subtle}>
                        {item.areaName}{item.terminalName ? ` · ${item.terminalName}` : ''}
                      </span>
                    </div>
                    <div className={styles.rowMeta}>
                      <span className={styles.subtle}>
                        {assigned.length}/{item.requiredCount} nhân sự
                        {totalWindows > 0 ? ` · ${totalWindows - uncoveredWindows}/${totalWindows} khung giờ đạt` : ''}
                      </span>
                      <Badge
                        label={
                          fullyCovered
                            ? 'Đủ người'
                            : gap > 0
                              ? `Thiếu ${gap}`
                              : `Thiếu ${uncoveredWindows} khung giờ`
                        }
                        tone={fullyCovered ? 'success' : 'warning'}
                      />
                    </div>
                    <div className={styles.needProgressWrap} aria-hidden="true">
                      <div className={styles.progressTrack}>
                        <div
                          className={`${styles.progressFill} ${fullyCovered ? styles.progressFillSuccess : styles.progressFillWarn}`}
                          style={{ width: `${progressPercent(assigned.length, item.requiredCount)}%` }}
                        />
                      </div>
                    </div>
                    {assigned.length > 0 && (
                      <div className={styles.assignedList}>
                        {assigned.map(userId => {
                          const displayName = name(userId)
                          return (
                            <div className={styles.assignedChip} key={userId}>
                              <span className={styles.staffAvatar} aria-hidden="true">{staffInitials(displayName)}</span>
                              <span>{displayName}</span>
                              {canAssignNeeds && (
                                <Button
                                  size="compact"
                                  tone="text"
                                  autoWidth
                                  title="Gỡ nhân viên khỏi dịch vụ và khu vực POS tương ứng."
                                  disabled={disabled}
                                  onClick={() => void mutate(() => staffingApi.assignServiceNeed(current, item.serviceId, userId, false))}
                                >
                                  Gỡ
                                </Button>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                  {canAssignNeeds && assigned.length < item.requiredCount && (
                    <div className={styles.rowControl}>
                      <ServiceStaffChoice
                        request={current}
                        serviceId={item.serviceId}
                        external={candidates}
                        used={new Set(item.assignedUserIds)}
                        disabled={disabled || options.loading}
                        inlineError={rowConflictErrors[`svc:${item.serviceId}`]?.message}
                        selectedUserId={rowConflictErrors[`svc:${item.serviceId}`]?.userId}
                        onAssign={userId => void mutate(
                          () => staffingApi.assignServiceNeed(current, item.serviceId, userId, true),
                          false,
                          { rowKey: `svc:${item.serviceId}`, rowUserId: userId },
                        )}
                      />
                      {candidates.length === 0 && access.canDo('USER_CREATE') && (
                        <ButtonLink to="/hr/employees" tone="secondary" size="compact" autoWidth>
                          Bổ sung nhân viên mới →
                        </ButtonLink>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}

        {visibleAreaNeeds.length > 0 && (
          <div className={styles.subSection}>
            {visibleServiceNeeds.length > 0 && (
              <div className={styles.sectionHeadingRow}>
                <h3>Vị trí bổ sung tại khu vực</h3>
              </div>
            )}
            <ul className={styles.rows}>
              {visibleAreaNeeds.map(need => {
                const assigned = need.assignedUserIds
                const gap = Math.max(0, need.requiredCount - assigned.length)
                const candidates = (options.data?.users ?? []).filter(user => user.allowedRoles.includes(need.positionCode)
                  && !usedStaffAcrossPlan.has(user.userId) && (state.staff.find(staff => staff.userId === user.userId)?.role ?? need.positionCode) === need.positionCode)
                return (
                  <li className={styles.row} key={need.needId}>
                    <div className={styles.rowMain}>
                      <strong>{need.areaName} · {positionLabels[need.positionCode] ?? need.positionCode}</strong>
                      <div className={styles.rowMeta}>
                        <span className={styles.subtle}>{assigned.length}/{need.requiredCount} đã phân công</span>
                        <Badge
                          label={gap === 0 ? 'Đủ người' : `Thiếu ${gap}`}
                          tone={gap === 0 ? 'success' : 'warning'}
                        />
                      </div>
                      <div className={styles.needProgressWrap} aria-hidden="true">
                        <div className={styles.progressTrack}>
                          <div
                            className={`${styles.progressFill} ${gap === 0 ? styles.progressFillSuccess : styles.progressFillWarn}`}
                            style={{ width: `${progressPercent(assigned.length, need.requiredCount)}%` }}
                          />
                        </div>
                      </div>
                      {assigned.length > 0 && (
                        <div className={styles.assignedList}>
                          {assigned.map(userId => {
                            const displayName = name(userId)
                            return (
                              <div className={styles.assignedChip} key={userId}>
                                <span className={styles.staffAvatar} aria-hidden="true">{staffInitials(displayName)}</span>
                                <span>{displayName}</span>
                                {canAssignNeeds && (
                                  <Button
                                    size="compact"
                                    tone="text"
                                    autoWidth
                                    title="Chỉ gỡ khỏi nhu cầu khu vực này; nhân sự vẫn thuộc danh sách thành viên chuyến."
                                    disabled={disabled}
                                    onClick={() => void mutate(() => staffingApi.assignNeed(current, need.needId, userId, false))}
                                  >
                                    Gỡ
                                  </Button>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                    {canAssignNeeds && assigned.length < need.requiredCount && (
                      <div className={styles.rowControl}>
                        <Field
                          htmlFor={`hire-${need.needId}`}
                          label="Phân công nhân viên"
                          hint={candidates.length ? `${candidates.length} nhân viên khả dụng` : 'Chưa có thêm nhân viên phù hợp'}
                        >
                          <select
                            id={`hire-${need.needId}`}
                            value=""
                            disabled={disabled || options.loading}
                            onChange={event => {
                              const userId = event.target.value
                              if (userId) void mutate(() => staffingApi.assignNeed(current, need.needId, userId, true))
                            }}
                          >
                            <option value="" disabled>{candidates.length ? 'Chọn nhân viên đủ điều kiện' : 'Chưa có người phù hợp'}</option>
                            {candidates.map(user => {
                              const info = displayEmployeeIdentityWithSecondary(user)
                              return (
                                <option key={user.userId} value={user.userId}>
                                  {info.primary}{info.secondary ? ` (${info.secondary})` : ''}
                                </option>
                              )
                            })}
                          </select>
                        </Field>
                        {candidates.length === 0 && access.canDo('USER_CREATE') && (
                          <ButtonLink to="/hr/employees" tone="secondary" size="compact" autoWidth>
                            Bổ sung nhân viên mới →
                          </ButtonLink>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        {!!state.activities.length && !(hr && activitySection) && (
          <div className={styles.subSection}>
            <div className={styles.sectionHeadingRow}>
              <h3>Ca hoạt động trên tàu và tour tham quan trên bờ</h3>
              <span className={styles.subtle}>{activitiesCoveredCount}/{state.activities.length} ca đã đủ người phụ trách</span>
            </div>
            <ul className={styles.rows}>
              {state.activities.map(activity => {
                const required = activity.requiredStaffCount
                const covered = knownDemand(required) && activity.staffIds.length >= required
                return (
                  <li key={activity.activityId} className={styles.row}>
                    <div className={styles.rowMain}>
                      <strong>{activity.name}</strong>
                      <small className={styles.subtle}>
                        {formatActivityKind(activity.kind)} · {activity.staffIds.length > 0 ? `Phụ trách: ${activity.staffIds.map(name).join(', ')}` : 'Chưa phân ca'}
                      </small>
                    </div>
                    {knownDemand(required) ? (
                      <Badge
                        label={`${activity.staffIds.length}/${required} nhân sự`}
                        tone={covered ? 'success' : 'warning'}
                      />
                    ) : (
                      <span className={styles.subtle}>Chưa có nhu cầu · Đã phân {activity.staffIds.length} người</span>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  )

  const isHrRoleView = !coordinator && access.roles.includes('HR_MANAGER') && !ship && !ops
  const canAssignCruiseStaff = access.roles.includes('HR_MANAGER') && access.canDo('CRUISE_STAFF_ASSIGN')
  const canRemoveCruiseStaff = access.roles.includes('HR_MANAGER') && access.canDo('CRUISE_STAFF_REMOVE')
  const hrSyncState = resolveHrSyncState({
    busy,
    stale,
    revisionBehind: current.revision < request.revision || hrRevisionMismatch,
    requestRefreshing,
    requestError,
    detailsLoading: details.loading,
    detailsRefreshing: details.refreshing,
    detailsError: details.error,
  })
  const hrReadOnly = readOnly || !hr
  const returnGuard = resolveReturnActionGuard({
    canReturnWorkflow: hr,
    readOnly: hrReadOnly,
    syncState: hrSyncState,
  })
  const hrMutationDisabled = hrReadOnly || hrSyncState.kind !== 'ready' || hrSourcesStale
  const retryHrSync = () => {
    setLatest(undefined)
    setStale(false)
    setError('')
    onRetryRequest?.()
    details.retry()
    options.retry()
    cruiseStaffQuery.retry()
    workPlanQuery.retry()
  }

  async function mutateCruiseStaff(
    mode: 'assign' | 'remove',
    operation: () => Promise<unknown>,
  ): Promise<void> {
    if (lock.current) {
      throw new Error('Đang thực hiện thao tác trước đó. Vui lòng chờ hoàn tất.')
    }
    if (hrReadOnly) {
      throw new Error('Phương án hiện ở chế độ chỉ đọc.')
    }
    if (mode === 'assign' && !canAssignCruiseStaff) {
      throw new Error('Bạn không có quyền phân công nhân sự cho chuyến khởi hành này.')
    }
    if (mode === 'remove' && !canRemoveCruiseStaff) {
      throw new Error('Bạn không có quyền gỡ nhân sự khỏi chuyến khởi hành này.')
    }
    if (hrSyncState.kind !== 'ready' || hrSourcesStale || (hrWorkspace && canReadCruiseStaff && cruiseStaffQuery.stale)) {
      throw new Error(
        'message' in hrSyncState
          ? hrSyncState.message
          : 'Đang cập nhật dữ liệu phương án mới nhất. Vui lòng thử lại sau giây lát.',
      )
    }
    lock.current = true
    setBusy(true)
    setError('')
    setRecoveryNotice(undefined)
    try {
      await operation()
      if (!mountedRef.current) return
      details.retry()
      options.retry()
      cruiseStaffQuery.retry()
      workPlanQuery.retry()
      onChanged()
    } catch (cause) {
      if (mountedRef.current && mutationOutcomeUnknown(cause)) {
        details.retry()
        options.retry()
        cruiseStaffQuery.retry()
        workPlanQuery.retry()
        onChanged()
        throw new Error(
          'Chưa xác nhận được kết quả từ máy chủ. Hệ thống đang tải lại để đối chiếu trước khi thao tác lại.',
          { cause },
        )
      }
      throw new Error(staffingError(cause), { cause })
    } finally {
      lock.current = false
      if (mountedRef.current) setBusy(false)
    }
  }

  async function verifyHrAssignment(
    result: StaffingRequest,
    matches: (snapshot: StaffingRequest, signal: AbortSignal) => boolean | Promise<boolean>,
  ) {
    if (result?.id !== request.id || result.cruiseId !== request.cruiseId || result.workflowVersion !== request.workflowVersion) {
      throw new ApiError('Phương án trả về không khớp yêu cầu phân công.', 502)
    }
    const signal = new AbortController().signal
    const snapshot = await staffingApi.detail(request.id, signal).catch(() => { throw new ApiError('Chưa đọc lại được kết quả phân công.', 502) })
    if (snapshot.cruiseId !== request.cruiseId
      || snapshot.workflowVersion !== request.workflowVersion || snapshot.revision < result.revision
      || !(await matches(snapshot, signal))) throw new ApiError('Chưa xác minh được kết quả phân công.', 502)
    return snapshot
  }

  if (isHrRoleView) {
    return (
      <HrStaffingDetail
        details={state}
        cruiseStaffList={cruiseStaffQuery.data}
        readOnly={hrReadOnly}
        detailExpanded={detailExpanded}
        onToggleExpand={onToggleExpand}
        syncState={hrSyncState}
        onRetrySync={retryHrSync}
        workPlan={workPlanQuery.data}
        workPlanLoading={workPlanQuery.loading}
        workPlanError={workPlanQuery.error}
        onRetryWorkPlan={workPlanQuery.retry}
        options={options.data}
        optionsLoading={options.loading}
        optionsError={options.error}
        onRetryOptions={options.retry}
        canAssignNeeds={canAssignNeeds && !hrReadOnly}
        canAssignCruiseStaff={canAssignCruiseStaff && (!hrWorkspace || !cruiseStaffQuery.stale)}
        canRemoveCruiseStaff={canRemoveCruiseStaff && !hrReadOnly && (!hrWorkspace || !cruiseStaffQuery.stale)}
        disabled={hrMutationDisabled}
        returnDisabled={returnGuard.disabled}
        returnDisabledReason={returnGuard.reason}
        returnRetryable={returnGuard.retryable}
        busy={busy}
        stale={stale}
        error={error}
        recoveryNotice={recoveryNotice}
        onBack={onBack}
        onChangedAll={() => {
          details.retry()
          options.retry()
          cruiseStaffQuery.retry()
          workPlanQuery.retry()
          onChanged()
        }}
        onAssignServiceNeed={async (serviceId, userId, assigned) => {
          const res = await mutate(async () => {
            const result = await staffingApi.assignServiceNeed(current, serviceId, userId, assigned)
            return hrWorkspace ? verifyHrAssignment(result, snapshot =>
              snapshot.serviceNeeds?.find(need => need.serviceId === serviceId)?.assignedUserIds.includes(userId) === assigned) : result
          }, false, { rowKey: `svc:${serviceId}`, rowUserId: userId })
          if (!res.ok) throw new Error(res.message)
        }}
        onAssignAreaNeed={async (needId, userId, assigned) => {
          const res = await mutate(async () => {
            const result = await staffingApi.assignNeed(current, needId, userId, assigned)
            return hrWorkspace ? verifyHrAssignment(result, snapshot =>
              snapshot.needs?.find(need => need.needId === needId)?.assignedUserIds.includes(userId) === assigned) : result
          })
          if (!res.ok) throw new Error(res.message)
        }}
        onAssignWindow={async (windowId, userId, assigned) => {
          const res = await mutate(async () => {
            const updated = await staffingApi.assignOperationalWindow(current, windowId, userId, assigned)
            if (hrWorkspace) return verifyHrAssignment(updated, async (_, signal) => {
              const plan = await staffingApi.workPlan(current.cruiseId, signal).catch(() => { throw new ApiError('Chưa đọc lại được lịch làm việc.', 502) })
              return plan.windows.find(window => window.windowId === windowId)?.userIds.includes(userId) === assigned
            })
            workPlanQuery.retry()
            return updated
          }, false, { rowKey: `win:${windowId}`, rowUserId: userId })
          if (!res.ok) throw new Error(res.message)
        }}
        onAssignOperationsManager={async userId => {
          await mutateCruiseStaff('assign', () =>
            cruiseStaffApi.assign(current.cruiseId, {
              userId,
              roleInCruise: 'OPERATIONS_MANAGER',
              notes: '',
            }),
          )
        }}
        onAssignCaptain={async userId => {
          await mutateCruiseStaff('assign', () =>
            cruiseStaffApi.assign(current.cruiseId, {
              userId,
              roleInCruise: 'CAPTAIN',
              notes: '',
            }),
          )
        }}
        onRemoveCaptain={async (assignmentId, userId, reasonText) => {
          await mutateCruiseStaff('remove', () =>
            cruiseStaffApi.remove(current.cruiseId, assignmentId, userId, reasonText),
          )
        }}
        onSubmitToPlanner={() => {
          void mutate(() => staffingApi.transition(current, 'HR_SUBMITTED'), true, {
            action: 'HR_SUBMITTED',
            expectedStatus: expectedStatusForAction('HR_SUBMITTED', current.status),
          })
        }}
        onReturnToShip={async trimmedReason => {
          const res = await mutate(() => staffingApi.transition(current, 'HR_RETURN_SHIP', trimmedReason), true, {
            action: 'HR_RETURN_SHIP',
            expectedStatus: expectedStatusForAction('HR_RETURN_SHIP', current.status),
            returnReason: trimmedReason,
          })
          if (!res.ok) throw new Error(res.message)
        }}
        onReloadStale={() => {
          setReturning(false)
          retryHrSync()
        }}
      />
    )
  }

  return (
    <div className={styles.stack}>
      {presentation !== 'coordination' && <>
      {current.workflowVersion === 'V2' && stageGuide && (
        <div className={styles.stageGuideBanner} role="region" aria-label="Trạng thái bước hiện tại">
          <div className={styles.stageGuideMain}>
            <div className={styles.rowMeta}>
              <Badge label={staffingStatusLabel(current)} tone={current.status === 'OPS_APPROVED' ? (approvedHasShortage ? 'warning' : 'success') : 'info'} />
              {(current.shipPlanStale || approvedHasShortage) && (
                <Badge label="Cần rà soát" tone="warning" />
              )}
              {!hr && <span className={styles.subtle}>Bản #{current.revision}</span>}
            </div>
            <p className={styles.stageGuideTitle}>{stageGuide.title}</p>
            <p className={styles.stageGuideText}>{stageGuide.detail}</p>
          </div>
          <div className={styles.stageRoutePill}>
            <span>{stageGuide.actor}</span>
            <span className={styles.stageRouteArrow} aria-hidden="true">→</span>
            <span>{stageGuide.next}</span>
          </div>
        </div>
      )}
      {current.workflowVersion === 'V2' && current.returnReason && (
        <Notice tone="warning" title="Yêu cầu bổ sung từ bước trước">{current.returnReason}</Notice>
      )}
      {current.shipPlanStale && (
        <Notice tone="warning" title="Cấu hình tàu hoặc dịch vụ đã thay đổi — phương án cần rà soát lại">
          Phương án tàu hiện không còn khớp với cấu hình mới nhất. Cần trả về Quản lý tàu kiểm tra lại trước khi chuyển tiếp hoặc vận hành.
        </Notice>
      )}
      {approvedHasShortage && !current.shipPlanStale && (
        <Notice tone="warning" title="Phương án đã phê duyệt nhưng còn thiếu nhân sự / khung giờ">
          Trạng thái phê duyệt: <strong>Đã phê duyệt</strong> · Tình trạng đáp ứng hiện tại:{' '}
          {[
            missingStaffCount > 0 ? `thiếu ${missingStaffCount} lượt nhân sự` : null,
            uncoveredWindowCount > 0 ? `${uncoveredWindowCount} khung giờ vận hành chưa đủ người` : null,
            missingActivitiesCount > 0 ? `${missingActivitiesCount} ca hoạt động chưa đủ người` : null,
          ].filter(Boolean).join(', ')}. Cần rà soát lại trước khi vận hành.
        </Notice>
      )}

      <div className={styles.summaryStrip} role="region" aria-label="Tổng quan phương án tàu và nhân sự">
        <div className={styles.summaryCell}>
          <span className={styles.summaryLabel}>Tàu & buồng phòng</span>
          <div className={styles.summaryValueRow}>
            <strong className={styles.summaryValue}>{state.ship ? state.ship.name : 'Chuyến chưa có tàu'}</strong>
            {state.ship && (
              <Badge
                label={formatShipStatus(state.ship.status)}
                tone={state.ship.status === 'READY' || state.ship.status === 'IN_SERVICE' ? 'success' : 'warning'}
              />
            )}
          </div>
          {totalCabins > 0 && (
            <div className={styles.progressTrack} aria-hidden="true">
              <div
                className={`${styles.progressFill} ${availableCabins === totalCabins ? styles.progressFillSuccess : ''}`}
                style={{ width: `${progressPercent(availableCabins, totalCabins)}%` }}
              />
            </div>
          )}
          <span className={styles.summarySub}>
            {state.ship ? `${availableCabins}/${totalCabins} cabin sẵn sàng phục vụ` : 'Cần gán tàu trước khi kiểm tra'}
          </span>
          {state.staff.find(member => member.role === 'SHIP_MANAGER') && <span className={styles.summarySub}>
            Quản lý tàu: {displayEmployeeName(state.staff.find(member => member.role === 'SHIP_MANAGER'))}
          </span>}
          {current.workflowVersion === 'V2' && state.ship && <span className={styles.summarySub}>
            {state.ship.modelId ? 'Có mô hình tàu sẵn sàng đang áp dụng' : 'Chưa có mô hình tàu sẵn sàng'}
          </span>}
        </div>

        <div className={styles.summaryCell}>
          <span className={styles.summaryLabel}>Khu vực mở, POS & dịch vụ</span>
          <div className={styles.summaryValueRow}>
            {!placementNotApplicable && <strong className={styles.summaryValue}>
              {activeAreas.length}/{state.areas.length} khu vực mở
            </strong>}
            <Badge
              label={
                placementNotApplicable ? 'Không áp dụng' :
                current.workflowVersion === 'V2' ? (ready ? 'Phương án đáp ứng' : 'Cần kiểm tra phương án') :
                activeAreas.length === 0
                  ? 'Chưa chọn khu vực'
                  : posCoveredCount === activeAreas.length && servicesCoveredCount === state.plannedServices.length
                    ? 'Đủ POS & dịch vụ'
                    : 'Cần hoàn tất POS/dịch vụ'
              }
              tone={
                placementNotApplicable ? 'neutral' :
                (current.workflowVersion === 'V2' ? ready :
                  activeAreas.length > 0 && posCoveredCount === activeAreas.length && servicesCoveredCount === state.plannedServices.length)
                  ? 'success'
                  : 'warning'
              }
            />
          </div>
          {!placementNotApplicable && (activeAreas.length + state.plannedServices.length) > 0 && (
            <div className={styles.progressTrack} aria-hidden="true">
              <div
                className={`${styles.progressFill} ${posCoveredCount === activeAreas.length && servicesCoveredCount === state.plannedServices.length ? styles.progressFillSuccess : styles.progressFillWarn}`}
                style={{ width: `${progressPercent(posCoveredCount + servicesCoveredCount, activeAreas.length + state.plannedServices.length)}%` }}
              />
            </div>
          )}
          {!placementNotApplicable && <span className={styles.summarySub}>
            {posCoveredCount}/{activeAreas.length} khu vực đã gắn POS · {servicesCoveredCount}/{state.plannedServices.length} dịch vụ trên tàu đã bố trí
          </span>}
        </div>

        <div className={styles.summaryCell}>
          <span className={styles.summaryLabel}>Định biên & phân công nhân sự</span>
          <div className={styles.summaryValueRow}>
            {!noStaffingDemand && !unknownServiceDemand && <strong className={styles.summaryValue}>
              {[
                ...serviceNeeds.filter(need => need.assignedUserIds.length >= need.requiredCount && (need.uncoveredWindowCount ?? 0) === 0),
                ...needs.filter(need => need.assignedUserIds.length >= need.requiredCount),
              ].length}/{serviceNeeds.length+needs.length} nhóm nhu cầu đủ phân công
            </strong>}
            <Badge
              label={
                unknownServiceDemand || unknownActivityDemand ? 'Chưa xác định đủ nhu cầu' :
                noStaffingDemand ? (placementNotApplicable ? 'Không cần bố trí nhân sự' : 'Chưa có nhu cầu hoặc ca để phân công') :
                unknownServiceDemand || unknownActivityDemand || totalRequired === 0 && state.activities.length === 0
                  ? 'Chưa định biên'
                  : missingStaffCount === 0 && missingActivitiesCount === 0
                    ? 'Đủ định biên & ca'
                    : missingStaffCount > 0 && missingActivitiesCount > 0
                      ? `Thiếu ${missingStaffCount} định biên · ${missingActivitiesCount} ca`
                      : missingStaffCount > 0
                        ? `Thiếu ${missingStaffCount} định biên khu vực`
                        : `Thiếu ${missingActivitiesCount} ca hoạt động/tour bờ`
              }
              tone={
                totalRequired === 0 && state.activities.length === 0
                  ? 'neutral'
                  : missingStaffCount === 0 && missingActivitiesCount === 0
                    ? 'success'
                    : 'warning'
              }
            />
          </div>
          {!noStaffingDemand && !unknownServiceDemand && totalRequired > 0 && (
            <div className={styles.progressTrack} aria-hidden="true">
              <div
                className={`${styles.progressFill} ${missingStaffCount === 0 && missingActivitiesCount === 0 ? styles.progressFillSuccess : styles.progressFillWarn}`}
                style={{ width: `${progressPercent(totalAssigned, totalRequired)}%` }}
              />
            </div>
          )}
          {!noStaffingDemand && <span className={styles.summarySub}>
            {[
              serviceNeeds.length > 0 ? `${serviceNeeds.length} dịch vụ trên tàu` : null,
              needs.length > 0 ? `${needs.length} vị trí bổ sung tại khu vực` : null,
              state.activities.length > 0 ? `${activitiesCoveredCount}/${state.activities.length} ca hoạt động/tour bờ` : null,
            ].filter(Boolean).join(' · ') || 'Chưa có định biên dịch vụ'}
          </span>}
        </div>
      </div>

      {current.shipPlanStale && (
        <Notice title="Phương án tàu đã thay đổi" tone="warning">
          Các phân công cũ không được tính vào nhu cầu hiện tại. Cần trả Quản lý tàu kiểm tra lại trước khi chuyển tiếp.
        </Notice>
      )}

      {hr ? (
        <>
          <Panel title="Lãnh đạo vận hành chuyến">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px' }}>
              <section aria-label="Quản lý vận hành chuyến" style={{ border: '1px solid var(--border-subtle, #D5E0E4)', borderRadius: '8px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                  <strong>Quản lý vận hành</strong>
                  <Badge
                    tone={leadership.hasOperationsManager ? 'success' : 'warning'}
                    label={leadership.hasOperationsManager ? 'Đã phân công' : 'Bắt buộc trước khi gửi'}
                  />
                </div>
                {leadership.hasOperationsManager ? (
                  <ul style={{ margin: 0, paddingLeft: '18px' }}>
                    {leadership.operationsManagers.map(member => {
                      const info = displayEmployeeIdentityWithSecondary(member)
                      return (
                        <li key={member.userId}>
                          <strong>{info.primary}</strong>
                          {info.secondary ? ` (${info.secondary})` : ''}
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className={styles.subtle} style={{ margin: 0 }}>
                    Chưa phân công Quản lý vận hành cho chuyến này. Cần phân công trước khi chuyển bước (không khóa việc soạn phân công nhân sự bên dưới).
                  </p>
                )}
              </section>

              <section aria-label="Thuyền trưởng (tách biệt với Quản lý vận hành)" style={{ border: '1px solid var(--border-subtle, #D5E0E4)', borderRadius: '8px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                  <strong>Thuyền trưởng</strong>
                  <Badge
                    tone={leadership.hasCaptain ? 'info' : 'neutral'}
                    label={leadership.hasCaptain ? 'Đã phân công riêng' : 'Vai trò tách biệt'}
                  />
                </div>
                {leadership.hasCaptain ? (
                  <ul style={{ margin: 0, paddingLeft: '18px' }}>
                    {leadership.captains.map(member => {
                      const info = displayEmployeeIdentityWithSecondary(member)
                      return (
                        <li key={member.userId}>
                          <strong>{info.primary}</strong>
                          {info.secondary ? ` (${info.secondary})` : ''}
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className={styles.subtle} style={{ margin: 0 }}>
                    Thuyền trưởng tách biệt hoàn toàn với Quản lý vận hành; gán Thuyền trưởng không thay thế yêu cầu bắt buộc về Quản lý vận hành.
                  </p>
                )}
              </section>
            </div>
          </Panel>
          <div className={styles.hrPlanning}>
          {(() => {
            const areaMap = new Map<string, { id: string; name: string; required: number; assigned: number }>()
            for (const svc of serviceNeeds) {
              const key = svc.areaId
              const entry = areaMap.get(key) ?? { id: key, name: svc.areaName, required: 0, assigned: 0 }
              entry.required += 1
              entry.assigned += svc.assignedUserIds.length >= svc.requiredCount ? 1 : 0
              areaMap.set(key, entry)
            }
            for (const need of needs) {
              const key = need.areaId
              const entry = areaMap.get(key) ?? { id: key, name: need.areaName, required: 0, assigned: 0 }
              entry.required += 1
              entry.assigned += need.assignedUserIds.length >= need.requiredCount ? 1 : 0
              areaMap.set(key, entry)
            }
            const areaRows = [...areaMap.values()]
            if (!areaRows.length) return null
            return (
              <section className={styles.hrNeeds} aria-label="Nhu cầu nhân sự theo khu vực">
                <h3>Nhu cầu theo khu vực</h3>
                <DataTable label="Nhóm nhu cầu theo khu vực" headers={['Khu vực', 'Nhóm nhu cầu', 'Nhóm đủ phân công', 'Tình trạng']}>
                  {areaRows.map(row => {
                    const rowGap = Math.max(0, row.required - row.assigned)
                    return (
                      <tr key={row.id}>
                        <th scope="row">{row.name}</th>
                        <td>{row.required}</td>
                        <td>{row.assigned}</td>
                        <td>
                          <Badge
                            label={rowGap === 0 ? 'Đủ phân công theo nhóm' : `${rowGap} nhóm chưa đủ`}
                            tone={rowGap === 0 ? 'success' : 'warning'}
                          />
                        </td>
                      </tr>
                    )
                  })}
                </DataTable>
              </section>
            )
          })()}
          <div className={styles.hrAssignments}>{staffingAssignmentPanel}</div>
          </div>
          {serviceWindows.length > 0 && (
            <Panel title="Khung giờ vận hành dịch vụ">
              <p className={styles.subtle} style={{ marginTop: 0 }}>
                Phân công nhân viên phục vụ trên tàu cho từng khung giờ vận hành (giờ 24h).
              </p>
                  <div className={styles.section}>
                    {dayEntries.map(([dayLabel, windowsInDay]) => (
                      <div key={dayLabel} className={styles.section}>
                        {dayEntries.length > 1 && (
                          <div className={styles.sectionHeadingRow}>
                            <h3>Ngày {dayLabel}</h3>
                            <span className={styles.subtle}>{windowsInDay.length} khung giờ</span>
                          </div>
                        )}
                        <DataTable
                          label={`Khung giờ vận hành ngày ${dayLabel}`}
                          headers={['Dịch vụ', 'Ngày & khung giờ (24h)', 'Nhu cầu', 'Nhân viên đã phân công', 'Thao tác']}
                        >
                          {windowsInDay.map(win => {
                            const reqCount = win.requiredStaffCount ?? 1
                            const assignedIds = win.userIds ?? []
                            const covered = assignedIds.length >= reqCount
                            const externalStaff = (options.data?.users ?? []).filter(
                              u => u.allowedRoles.includes('ONBOARD_STAFF') && !assignedIds.includes(u.userId),
                            )
                            const startValid = Number.isFinite(Date.parse(win.startsAt))
                            const endValid = Number.isFinite(Date.parse(win.endsAt))
                            const timeRange = startValid && endValid
                              ? `${dayLabel} · ${timeFmt.format(new Date(win.startsAt))} – ${timeFmt.format(new Date(win.endsAt))}`
                              : `${journeyTime(win.startsAt)} – ${journeyTime(win.endsAt)}`
                          const winRowKey = `win:${win.windowId}`
                          const winRowErr = rowConflictErrors[winRowKey]
                          const selectedWinUser = winRowErr?.userId && externalStaff.some(u => u.userId === winRowErr.userId)
                            ? winRowErr.userId
                            : ''
                            return (
                              <tr key={win.windowId}>
                                <th scope="row">{win.name}</th>
                                <td style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{timeRange}</td>
                                <td>
                                  <Badge
                                    tone={covered ? 'success' : 'warning'}
                                    label={`${assignedIds.length}/${reqCount} người`}
                                  />
                                </td>
                                <td>
                                  {assignedIds.length === 0 ? (
                                    <span className={styles.subtle}>Chưa phân công</span>
                                  ) : (
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                      {assignedIds.map(uid => {
                                        const label = win.staff?.find(s => s.userId === uid)?.fullName || name(uid)
                                        return (
                                          <span key={uid} className={styles.assignedChip}>
                                            <span>{label}</span>
                                            {canAssignNeeds && (
                                              <Button
                                                tone="text"
                                                size="compact"
                                                autoWidth
                                                disabled={disabled}
                                                onClick={() => void mutate(async () => {
                                                  const updated = await staffingApi.assignOperationalWindow(current, win.windowId, uid, false)
                                                  workPlanQuery.retry()
                                                  return updated
                                                })}
                                              >
                                                Gỡ
                                              </Button>
                                            )}
                                          </span>
                                        )
                                      })}
                                    </div>
                                  )}
                                </td>
                                <td>
                        {canAssignNeeds && (
                            <div className={styles.inlineRowControl}>
                              <select
                                aria-label={`Phân công nhân viên cho ${win.name}`}
                                aria-invalid={winRowErr ? true : undefined}
                                value={selectedWinUser}
                                disabled={disabled}
                                onChange={event => {
                                  const picked = event.target.value
                                  if (!picked) return
                                  void mutate(async () => {
                                    const updated = await staffingApi.assignOperationalWindow(current, win.windowId, picked, true)
                                    workPlanQuery.retry()
                                    return updated
                                  }, false, { rowKey: winRowKey, rowUserId: picked })
                                }}
                              >
                                <option value="" disabled>Chọn nhân viên…</option>
                                {externalStaff.map(user => {
                                  const info = displayEmployeeIdentityWithSecondary(user)
                                  return (
                                    <option key={user.userId} value={user.userId}>
                                      {info.primary}{info.secondary ? ` (${info.secondary})` : ''}
                                    </option>
                                  )
                                })}
                              </select>
                              {winRowErr && <span className={styles.queueGap} role="alert">{winRowErr.message}</span>}
                            </div>
                        )}
                                </td>
                              </tr>
                            )
                          })}
                        </DataTable>
                      </div>
                    ))}
                  </div>
            </Panel>
          )}
          {!stale && !current.shipPlanStale && activitySection}
          <details className={styles.details}>
            <summary>Xem cấu hình tàu, khu vực mở và dịch vụ</summary>
            <div className={styles.detailsBody}>{shipProgramContent}</div>
          </details>
        </>
      ) : (
        <>
          <Panel title="Lãnh đạo vận hành chuyến">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px' }}>
              <section aria-label="Quản lý vận hành chuyến" style={{ border: '1px solid var(--border-soft, #D5E0E4)', borderRadius: '8px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                  <strong>Quản lý vận hành</strong>
                  <Badge
                    tone={leadership.hasOperationsManager ? 'success' : 'warning'}
                    label={leadership.hasOperationsManager ? 'Đã phân công' : 'Chưa có (bắt buộc)'}
                  />
                </div>
                {leadership.hasOperationsManager ? (
                  <ul style={{ margin: 0, paddingLeft: '18px' }}>
                    {leadership.operationsManagers.map(member => {
                      const info = displayEmployeeIdentityWithSecondary(member)
                      return (
                        <li key={member.userId}>
                          <strong>{info.primary}</strong>
                          {info.secondary ? ` (${info.secondary})` : ''}
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className={styles.subtle} style={{ margin: 0 }}>Chưa phân công Quản lý vận hành cho chuyến này.</p>
                )}
              </section>
              <section aria-label="Thuyền trưởng (tách biệt với Quản lý vận hành)" style={{ border: '1px solid var(--border-soft, #D5E0E4)', borderRadius: '8px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                  <strong>Thuyền trưởng</strong>
                  <Badge
                    tone={leadership.hasCaptain ? 'info' : 'neutral'}
                    label={leadership.hasCaptain ? 'Đã phân công riêng' : 'Vai trò tách biệt'}
                  />
                </div>
                {leadership.hasCaptain ? (
                  <ul style={{ margin: 0, paddingLeft: '18px' }}>
                    {leadership.captains.map(member => {
                      const info = displayEmployeeIdentityWithSecondary(member)
                      return (
                        <li key={member.userId}>
                          <strong>{info.primary}</strong>
                          {info.secondary ? ` (${info.secondary})` : ''}
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className={styles.subtle} style={{ margin: 0 }}>Vai trò tách biệt, không thay thế yêu cầu bắt buộc về Quản lý vận hành.</p>
                )}
              </section>
            </div>
          </Panel>
          <Panel title="Tàu và chương trình phục vụ">{shipProgramContent}</Panel>
          {staffingAssignmentPanel}
          {!stale && !current.shipPlanStale && activitySection}
        </>
      )}

      {recoveryNotice && (
        <Notice title={recoveryNotice.title} tone={recoveryNotice.tone}>{recoveryNotice.detail}</Notice>
      )}
      {error && <Notice title="Chưa lưu được thay đổi" tone="error">{error}</Notice>}
      {stale && (
        <Notice title="Yêu cầu đã thay đổi" tone="warning">
          Bản nhập của bạn vẫn ở đây. Kiểm tra dữ liệu mới trước khi lưu lại.
          <Button
            tone="text"
            disabled={details.loading || Boolean(details.error)}
            onClick={() => {
              if (draft && (!ship || draft.areas.some(id => !state.areas.some(area => area.areaId === id))
                || draft.needs.some(need => !state.positionOptions.includes(need.positionCode)))) setDraft(undefined)
              setReturning(false)
              setLatest(undefined)
              setStale(false)
              setError('')
            }}
          >
            Dùng phiên bản mới
          </Button>
        </Notice>
      )}

      {v2HistoricalState && (
        <Notice tone="info" title="Trạng thái lịch sử trước khi chuẩn hóa luồng V2">
          {current.status === 'SHIP_REVIEWED'
            ? 'Phương án này đang ở trạng thái trung gian cũ (SHIP_REVIEWED). Luồng V2 không còn thao tác chuyển HR độc lập; Quản lý lịch trình có thể trả Quản lý tàu kiểm tra lại để đồng bộ sang luồng V2.'
            : 'Phương án này đang ở trạng thái xác nhận cũ (SHIP_CONFIRMED). Mở Hồ sơ chuyến để nộp duyệt đồng bộ cho Quản lý vận hành hoặc trả Quản lý nhân sự bổ sung.'}
        </Notice>
      )}
      {!action && v2DossierLink && (
        <Notice tone="info" title="Xét duyệt nhân sự luồng V2 nằm trong Hồ sơ chuyến khởi hành">
          <p>{v2DossierLink.description}</p>
          <div className={styles.actions}>
            <ButtonLink to={v2DossierLink.to} tone="primary" size="compact" autoWidth>
              {v2DossierLink.label}
            </ButtonLink>
          </div>
        </Notice>
      )}
      </>}
      {presentation === 'coordination' && <>
        {error && <Notice title="Chưa hoàn tất thao tác phối hợp" tone="error">{error}<Button tone="secondary" onClick={details.retry}>Tải lại phương án</Button></Notice>}
        {recoveryNotice && <Notice title={recoveryNotice.title} tone={recoveryNotice.tone}>{recoveryNotice.detail}</Notice>}
        {(stale || details.error) && <Notice title="Cần xác minh phương án mới nhất" tone="warning"><Button onClick={details.retry}>Tải lại</Button></Notice>}
      </>}
      {action && (
        <div className={styles.handoffCard} role="region" aria-label="Xác nhận và chuyển bước xét duyệt">
          <div className={styles.handoffCardHeader}>
            <h3 className={styles.handoffCardTitle}>
              {returning ? 'Trả phương án về bộ phận trước' : 'Xác nhận & chuyển bước tiếp theo'}
            </h3>
            {stageGuide && !returning && (
              <div className={styles.stageRoutePill}>
                <span>{stageGuide.actor}</span>
                <span className={styles.stageRouteArrow} aria-hidden="true">→</span>
                <span>{stageGuide.next}</span>
              </div>
            )}
          </div>
          {!returning && (ship || hr) && (
            <ul className={styles.readinessChecklist} aria-label="Điều kiện hoàn tất bước hiện tại">
              {ship && !legacyShip && (
                <>
                  <li className={styles.readinessItem}>
                    <span className={state.ship && state.ship.modelId ? styles.readinessIconOk : styles.readinessIconPending} aria-hidden="true">
                      <Icon name={state.ship && state.ship.modelId ? 'check' : 'clock'} size={14}/>
                    </span>
                    <span>{state.ship && state.ship.modelId ? 'Tàu & mô hình 3D sẵn sàng' : 'Chưa có tàu hoặc mô hình 3D sẵn sàng'}</span>
                  </li>
                  <li className={styles.readinessItem}>
                    <span className={!draft && activeAreas.length > 0 ? styles.readinessIconOk : styles.readinessIconPending} aria-hidden="true">
                      <Icon name={!draft && activeAreas.length > 0 ? 'check' : 'clock'} size={14}/>
                    </span>
                    <span>{draft ? 'Cần lưu thay đổi ở Bước 1 trước' : `Đã lưu ${activeAreas.length} khu vực mở · Tổng định biên: ${totalRequired} người`}</span>
                  </li>
                  <li className={styles.readinessItem}>
                    <span className={posCoveredCount === activeAreas.length && activeAreas.length > 0 ? styles.readinessIconOk : styles.readinessIconPending} aria-hidden="true">
                      <Icon name={posCoveredCount === activeAreas.length && activeAreas.length > 0 ? 'check' : 'clock'} size={14}/>
                    </span>
                    <span>Gắn máy POS offline: {posCoveredCount}/{activeAreas.length} khu vực</span>
                  </li>
                  {state.plannedServices.length > 0 && (
                    <li className={styles.readinessItem}>
                      <span className={servicesCoveredCount === state.plannedServices.length ? styles.readinessIconOk : styles.readinessIconPending} aria-hidden="true">
                        <Icon name={servicesCoveredCount === state.plannedServices.length ? 'check' : 'clock'} size={14}/>
                      </span>
                      <span>Bố trí dịch vụ vào khu vực có POS: {servicesCoveredCount}/{state.plannedServices.length} dịch vụ</span>
                    </li>
                  )}
                </>
              )}
              {hr && (
                <>
                  <li className={styles.readinessItem}>
                    <span className={leadership.hasOperationsManager ? styles.readinessIconOk : styles.readinessIconPending} aria-hidden="true">
                      <Icon name={leadership.hasOperationsManager ? 'check' : 'clock'} size={14}/>
                    </span>
                    <span>
                      {leadership.hasOperationsManager
                        ? 'Đã phân công Quản lý vận hành cho chuyến'
                        : 'Thiếu Quản lý vận hành cho chuyến (bắt buộc và tách biệt với Thuyền trưởng)'}
                    </span>
                  </li>
                  <li className={styles.readinessItem}>
                    <span className={missingStaffCount === 0 ? styles.readinessIconOk : styles.readinessIconPending} aria-hidden="true">
                      <Icon name={missingStaffCount === 0 ? 'check' : 'clock'} size={14}/>
                    </span>
                    <span>
                      {missingStaffCount === 0
                        ? `Đủ định biên dịch vụ & khu vực (${totalAssigned}/${totalRequired} nhân sự)`
                        : `Còn thiếu ${missingStaffCount} nhân sự theo định biên dịch vụ & khu vực`}
                    </span>
                  </li>
                  {totalOperationalWindows > 0 && (
                    <li className={styles.readinessItem}>
                      <span className={uncoveredWindowCount === 0 ? styles.readinessIconOk : styles.readinessIconPending} aria-hidden="true">
                        <Icon name={uncoveredWindowCount === 0 ? 'check' : 'clock'} size={14}/>
                      </span>
                      <span>
                        {uncoveredWindowCount === 0
                          ? `Đủ nhân sự theo khung giờ vận hành (${totalOperationalWindows} khung giờ)`
                          : `Còn ${uncoveredWindowCount}/${totalOperationalWindows} khung giờ vận hành chưa đủ nhân sự`}
                      </span>
                    </li>
                  )}
                  {state.activities.length > 0 && (
                    <li className={styles.readinessItem}>
                      <span className={missingActivitiesCount === 0 ? styles.readinessIconOk : styles.readinessIconPending} aria-hidden="true">
                        <Icon name={missingActivitiesCount === 0 ? 'check' : 'clock'} size={14}/>
                      </span>
                      <span>
                        {unknownActivityDemand ? 'Cần bổ sung nhu cầu của từng ca hoạt động / tour bờ' : missingActivitiesCount === 0
                          ? `Đủ nhân sự phụ trách ca (${activitiesCoveredCount}/${state.activities.length} ca)`
                          : `Còn thiếu ${missingActivitiesCount} ca hoạt động / tour bờ`}
                      </span>
                    </li>
                  )}
                </>
              )}
            </ul>
          )}
          {Boolean(draft) && (
            <p className={styles.blockerHint}>
              Lưu hoặc hủy thay đổi ở mục &ldquo;Bước 1: Mở khu vực phục vụ&rdquo; trước khi xác nhận phương án tàu.
            </p>
          )}
          {!draft && ship && !legacyShip && !ready && (
            <p className={styles.blockerHint}>
              {shipSummary.blockers.length
                ? `Trước khi xác nhận phương án tàu, cần ${shipSummary.blockers.join(', ')}.`
                : 'Máy chủ chưa xác nhận phương án sẵn sàng. Kiểm tra cấu hình tàu và khu vực của các hoạt động trong chương trình.'}
            </p>
          )}
          {hr && missingStaffCount > 0 && (
            <p className={styles.blockerHint}>
              Còn {missingStaffCount} lượt phân công theo định biên dịch vụ/khu vực. Hãy phân công đủ người trước khi gửi, hoặc bấm &ldquo;{action.backLabel}&rdquo; để báo thiếu / trả lại kiểm tra.
            </p>
          )}
          {hr && uncoveredWindowCount > 0 && (
            <p className={styles.blockerHint}>
              Còn {uncoveredWindowCount} khung giờ vận hành dịch vụ chưa đủ nhân sự. Hoàn thiện phân công theo khung giờ trước khi gửi.
            </p>
          )}
          {hr && unknownActivityDemand && (
            <p className={styles.blockerHint}>
              Chưa xác định nhu cầu của một số ca hoạt động / tour bờ. Kiểm tra chương trình trước khi gửi phương án.
            </p>
          )}
          {hr && !unknownActivityDemand && missingActivitiesCount > 0 && (
            <p className={styles.blockerHint}>
              Còn {missingActivitiesCount} ca hoạt động trên tàu / tour bờ chưa được phân ca. Hãy phân ca ở mục bên trên trước khi gửi phương án.
            </p>
          )}
          {action.back === 'SHIP_RETURN_ASM' && state.canReturnToAsm === false && (
            <Notice tone="warning" title="Chương trình đang khóa">
              Nhờ Quản lý lịch trình rút hồ sơ đang chờ duyệt hoặc Quản lý vận hành yêu cầu bổ sung kế hoạch để Quản lý dịch vụ chỉnh sửa.
            </Notice>
          )}
          {returning && (
            <>
              {action.back && ['SHIP_RETURN_ASM', 'HR_RETURN_SHIP', 'CRM_RETURN_SHIP'].includes(action.back) && (
                <Notice tone="warning" title="Lưu ý phạm vi ảnh hưởng khi trả phương án">
                  {resetImpactCopy(current, action.back) || 'Trả phương án về sẽ xóa toàn bộ phân bổ nhân sự theo nhu cầu của chuyến này.'}{' '}
                  Nhân sự vẫn giữ tư cách thành viên chuyến và ca hoạt động riêng (nếu có); Quản lý nhân sự sẽ cần phân bổ lại sau khi phương án mới được gửi sang.
                </Notice>
              )}
              <Field
                htmlFor="staffing-v2-return"
                label="Lý do trả yêu cầu"
                hint="Ghi rõ khu vực, vị trí, số người thiếu hoặc nội dung cần bộ phận trước kiểm tra lại."
              >
                <textarea
                  id="staffing-v2-return"
                  value={reason}
                  onChange={event => setReason(event.target.value)}
                  disabled={disabled}
                />
              </Field>
            </>
          )}
          <div className={styles.actions}>
            {!returning && v2DossierLink && (
              <ButtonLink to={v2DossierLink.to} tone="primary" autoWidth>
                {v2DossierLink.label}
              </ButtonLink>
            )}
            {action.approve && !returning && (
              <Button
                disabled={
                  disabled
                  || details.loading
                  || Boolean(draft)
                  || current.shipPlanStale
                  || (ship && !ready)
                  || (hr && (unknownServiceDemand || unknownActivityDemand || missingStaffCount > 0 || uncoveredWindowCount > 0 || missingActivitiesCount > 0))
                }
                busy={busy}
                onClick={() => {
                  const next = action.approve
                  if (next) {
                    void mutate(() => staffingApi.transition(current, next), true, {
                      action: next,
                      expectedStatus: expectedStatusForAction(next, current.status),
                    })
                  }
                }}
              >
                {action.label}
              </Button>
            )}
            {action.back && (
              <Button
                tone={returning ? 'primary' : 'secondary'}
                busy={returning && busy}
                disabled={disabled || (action.back === 'SHIP_RETURN_ASM' && state.canReturnToAsm === false) || (returning && !reason.trim())}
                onClick={() => {
                  const previous = action.back
                  if (returning && previous) {
                    const trimmed = reason.trim()
                    confirmReturnAction(previous, trimmed, () => void mutate(
                      () => staffingApi.transition(current, previous, trimmed),
                      true,
                      {
                        action: previous,
                        expectedStatus: expectedStatusForAction(previous, current.status),
                        returnReason: trimmed,
                      },
                    ))
                  } else setReturning(true)
                }}
              >
                {action.backLabel}
              </Button>
            )}
            {returning && (
              <Button
                tone="secondary"
                autoWidth
                disabled={disabled}
                onClick={() => {
                  setReturning(false)
                  setReason('')
                }}
              >
                Hủy
              </Button>
            )}
          </div>
        </div>
      )}
      {effectivePlacementDraft && activePlacementService && (
        <Modal
          variant="drawer"
          title={`Phân công vị trí — ${activePlacementService.name}`}
          busy={busy}
          dirty={placementIsDirty}
          onClose={() => { if (!busy) closePlacementEditor() }}
          footer={
            <>
              <Button tone="secondary" disabled={busy} onClick={closePlacementEditor}>
                Hủy
              </Button>
              <Button
                busy={busy}
                disabled={disabled || placementForbidden || !placementSelectedOption || placementHardBlockers.length > 0}
                onClick={() => { if (placementSelectedOption) void savePlacementDraft(activePlacementService, placementSelectedOption) }}
              >
                Lưu phân công
              </Button>
            </>
          }
        >
          <div className={styles.placementDrawerBody}>
            <p className={styles.subtle}>
              Phạm vi chuyến: <strong>{current.cruiseCode} · {current.cruiseName}</strong>
              {state.ship?.name ? ` · ${state.ship.name}` : ''}
            </p>

            {activePlacementService.proposal && (
              <div className={styles.placementProposalCard}>
                <span className={styles.stageGuideEyebrow}>Tham khảo từ ASM</span>
                <p>
                  Boong gợi ý: <strong>{activePlacementService.proposal.deckName}</strong>
                </p>
                {activePlacementService.proposal.note && (
                  <p className={styles.subtle}>{activePlacementService.proposal.note}</p>
                )}
                <small className={styles.subtle}>
                  Gợi ý này chỉ để tham khảo; Quản lý tàu có thể chọn bất kỳ boong, khu vực phục vụ và máy POS hợp lệ nào trên tàu.
                </small>
              </div>
            )}

            {placementAllOptions.length === 0 ? (
              <Notice tone="warning" title="Chưa có lựa chọn phân công khả dụng">
                <p>{(activePlacementService.placementBlocker && placementGuidance[activePlacementService.placementBlocker]) ?? 'Kiểm tra mô hình 3D, khu vực phục vụ và máy POS đang bật của tàu.'}</p>
              </Notice>
            ) : (
              <div className={styles.form}>
                <Field
                  htmlFor="placement-deck"
                  label="1. Boong thực tế *"
                  hint="Đổi boong sẽ xóa lựa chọn khu vực và máy POS không còn phù hợp."
                >
                  <select
                    id="placement-deck"
                    disabled={busy || placementForbidden}
                    value={effectivePlacementDraft.deckId}
                    onChange={event => {
                      const nextDeckId = event.target.value
                      setPlacementStepError('')
                      setPlacementDraft({
                        ...effectivePlacementDraft,
                        deckId: nextDeckId,
                        areaId: '',
                        terminalId: '',
                      })
                    }}
                  >
                    <option value="">Chọn boong phục vụ</option>
                    {placementDeckOptions.map(deck => (
                      <option key={deck.deckId} value={deck.deckId}>{deck.deckName}</option>
                    ))}
                  </select>
                </Field>

                <Field
                  htmlFor="placement-area"
                  label="2. Khu vực phục vụ *"
                  hint={effectivePlacementDraft.deckId ? `${placementAreaOptions.length} khu vực phục vụ trên boong đã chọn.` : 'Chọn boong trước để lọc khu vực.'}
                >
                  <select
                    id="placement-area"
                    disabled={busy || placementForbidden || !effectivePlacementDraft.deckId}
                    value={effectivePlacementDraft.areaId}
                    onChange={event => {
                      const nextAreaId = event.target.value
                      setPlacementStepError('')
                      setPlacementDraft({
                        ...effectivePlacementDraft,
                        areaId: nextAreaId,
                        terminalId: '',
                      })
                    }}
                  >
                    <option value="">Chọn khu vực phục vụ</option>
                    {placementAreaOptions.map(area => (
                      <option key={area.areaId} value={area.areaId}>{area.areaName}</option>
                    ))}
                  </select>
                </Field>

                <Field
                  htmlFor="placement-terminal"
                  label="3. Máy POS phục vụ *"
                  hint={effectivePlacementDraft.areaId ? 'Chỉ máy POS đang bật và đủ quyền dịch vụ mới có thể lưu phân công.' : 'Chọn khu vực trước để chọn máy POS.'}
                >
                  <select
                    id="placement-terminal"
                    disabled={busy || placementForbidden || !effectivePlacementDraft.areaId}
                    value={effectivePlacementDraft.terminalId}
                    onChange={event => {
                      const nextTerminalId = event.target.value
                      setPlacementStepError('')
                      setPlacementDraft({
                        ...effectivePlacementDraft,
                        terminalId: nextTerminalId,
                      })
                    }}
                  >
                    <option value="">Chọn máy POS</option>
                    {placementTerminalOptions.map(opt => {
                      const optHard = assignmentOptionHardBlockers(opt)
                      const suffix = optHard.length > 0
                        ? ' (Không khả dụng)'
                        : opt.assignable
                          ? ' (Sẵn sàng)'
                          : ' (Cần kích hoạt khi lưu)'
                      return (
                        <option key={placementKey(opt)} value={opt.terminalId ?? ''}>
                          {opt.terminalName ?? 'Không sử dụng máy POS'}{suffix}
                        </option>
                      )
                    })}
                  </select>
                </Field>
              </div>
            )}

            {placementSelectedOption && placementHardBlockers.length > 0 && (
              <Notice tone="error" title="Không thể lưu với lựa chọn hiện tại">
                <ul className={styles.placementBlockerList}>
                  {placementHardBlockers.map(code => (
                    <li key={code}>{assignmentOptionBlockerCopy[code]}</li>
                  ))}
                </ul>
              </Notice>
            )}

            {placementSelectedOption && placementHardBlockers.length === 0 && (
              <div className={styles.placementSummaryCard} aria-label="Tóm tắt phân công dự kiến">
                <strong>Tóm tắt phân công sẽ lưu</strong>
                <dl className={styles.placementSummaryGrid}>
                  <div><dt>Dịch vụ</dt><dd>{activePlacementService.name}</dd></div>
                  <div>
                    <dt>Boong thực tế</dt>
                    <dd>
                      {placementSelectedOption.deckName}
                      {placementDiffersFromProposal ? ` (Khác boong gợi ý: ${activePlacementService.proposal?.deckName})` : ''}
                    </dd>
                  </div>
                  <div><dt>Khu vực</dt><dd>{placementSelectedOption.areaName}</dd></div>
                  <div><dt>Máy POS</dt><dd>{placementSelectedOption.terminalName ?? 'Không sử dụng máy POS'}</dd></div>
                </dl>
                {placementWillOpenArea ? (
                  <Notice tone="info" title="Lưu theo trình tự 3 bước">
                    <p>
                      Hệ thống sẽ lần lượt: (1) Mở khu vực “{placementSelectedOption.areaName}” trong phương án tàu → (2) Gắn máy POS “{placementSelectedOption.terminalName}” cho khu vực → (3) Lưu phân công dịch vụ “{activePlacementService.name}”.
                    </p>
                  </Notice>
                ) : placementWillAssignPos ? (
                  <Notice tone="info" title="Lưu theo trình tự 2 bước">
                    <p>
                      Hệ thống sẽ lần lượt: (1) Gắn máy POS “{placementSelectedOption.terminalName}” cho khu vực “{placementSelectedOption.areaName}” → (2) Lưu phân công dịch vụ “{activePlacementService.name}”.
                    </p>
                  </Notice>
                ) : null}
              </div>
            )}

            {placementStepError && (
              <Notice tone="error" title="Chưa lưu được phân công vị trí">
                <p>{placementStepError}</p>
                {stale && (
                  <Button
                    tone="secondary"
                    size="compact"
                    autoWidth
                    onClick={() => {
                      setStale(false)
                      details.retry()
                    }}
                  >
                    Tải lại phiên bản mới nhất
                  </Button>
                )}
              </Notice>
            )}
          </div>
        </Modal>
      )}
      {confirmation && (
        <Modal
          busy={busy}
          title={confirmation.title ?? 'Xác nhận thay đổi phương án nhân sự'}
          onClose={() => { if (!busy) setConfirmation(undefined) }}
          footer={<>
            <Button tone="secondary" disabled={busy} onClick={() => setConfirmation(undefined)}>Quay lại</Button>
            <Button busy={busy} disabled={disabled || busy || confirmation.revision !== current.revision} onClick={() => {
              setConfirmation(undefined)
              confirmation.run()
            }}>Tiếp tục</Button>
          </>}
        >
          {confirmation.receivingRole && (
            <p><strong>Bộ phận tiếp nhận:</strong> {confirmation.receivingRole}</p>
          )}
          <p>{confirmation.message}</p>
          {confirmation.reasonPreview && (
            <p><strong>Lý do trả yêu cầu:</strong> {confirmation.reasonPreview}</p>
          )}
          <p className={styles.subtle}>Phiên bản đối chiếu: Bản #{confirmation.revision}</p>
        </Modal>
      )}
    </div>
  )
}

export function StaffingV2(props: Parameters<typeof StaffingV2Editor>[0]) {
 if(props.coordinator&&props.presentation==='coordination')return <CoordinatorStaffingActions request={props.request} disabled={Boolean(props.readOnly||props.unavailable||props.requestRefreshing||props.requestError)} onChanged={props.onCompleted}/>
 if(props.request.workflowVersion==='V3')return <Notice title="Phương án vận hành tàu V3" tone="info">
  <ButtonLink tone="secondary" autoWidth to={`/ship-management/staffing-reviews?cruiseId=${encodeURIComponent(props.request.cruiseId)}&requestId=${encodeURIComponent(props.request.id)}`}>Mở phương án vận hành tàu</ButtonLink>
 </Notice>
 return <StaffingV2Editor {...props}/>
}
