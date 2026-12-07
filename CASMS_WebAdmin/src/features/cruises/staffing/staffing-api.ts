import { ApiError, apiRequest } from '@/shared/api'
import { crmV3StatusLabel } from '../model/crm-v3-workflow'
import { getV2StaffingStatusLabel, isForbiddenV2StaffingAction } from './v2-workflow'

export type Requirement = { serviceId: string; serviceName: string; required: number; assigned: number }
export type NeedInput = { areaId: string; positionCode: string; requiredCount: number }
export type Need = NeedInput & { needId: string; areaName: string; planRevision: number; assignedUserIds: string[] }
export type ServiceNeed = {
  serviceId: string; serviceName: string; areaId: string; areaName: string
  terminalId: string | null; terminalName: string | null; requiredCount: number; assignedUserIds: string[]
  operationalWindowCount?: number; uncoveredWindowCount?: number
}
export type Placement = { areaId: string; terminalId: string | null }
export type AssignmentOptionBlocker =
  | 'ACTIVITY_AREA_CONFLICT'
  | 'SERVICE_POS_PERMISSION_REQUIRED'
  | 'POS_AREA_LINK_DISABLED'
  | 'AREA_SERVICE_DISABLED'
  | 'AREA_NOT_ACTIVE'
  | 'AREA_POS_NOT_SELECTED'
export type AssignmentOptionAction = 'OPEN_AREA' | 'ASSIGN_AREA_POS' | 'ASSIGN_SERVICE'
export type AssignmentOption = {
  deckId: string
  deckName: string
  areaId: string
  areaName: string
  terminalId: string | null
  terminalName: string | null
  assignable: boolean
  blockers: AssignmentOptionBlocker[]
  availableActions: AssignmentOptionAction[]
}
export type PlacementBlocker = 'SERVICE_INACTIVE' | 'SHIP_MODEL_REQUIRED' | 'DECK_SERVICE_REQUIRED'
  | 'AREA_SERVICE_REQUIRED' | 'SERVICE_AREA_POS_REQUIRED' | 'SERVICE_POS_PERMISSION_REQUIRED'
  | 'ACTIVE_AREA_POS_SELECTION_REQUIRED'
export type SupplyFulfillmentMode = 'SERVICE_ONLY' | 'MENU_ONLY' | 'HYBRID'
export type SupplyAssignmentPlacement = {
  supplyAssignmentId: string
  scheduleId: string
  serviceId: string
  supplierId: string
  supplierName: string
  offeringId: string
  fulfillmentMode: SupplyFulfillmentMode
  assignmentRevision: number
  status: string
  areaId: string | null
  terminalId: string | null
  inheritedStationId: string | null
  inheritedAreaId: string | null
  inheritedTerminalId: string | null
  effectiveAreaId: string | null
  effectiveTerminalId: string | null
  placementValid: boolean
  blockers: string[]
  eligibleOptions: AssignmentOption[]
}
export type ReviewDetails = {
  request: StaffingRequest
  ship: { shipId: string; modelId: string | null; name: string; status: string; cabins: { cabinId: string; number: string; status: string }[] } | null
  areas: { areaId: string; name: string; terminals: Terminal[]; eligibleTerminals: Terminal[]; staffIds: string[] }[]
  terminalOptions: Terminal[]
  plannedServices: { serviceId: string; name: string; eligibleAreaIds: string[]; placements: Placement[];
    eligiblePlacements?: Placement[]; configuredPlacements?: Placement[]; placementBlocker?: PlacementBlocker | null;
    requiredStaffCount?: number;
    canBuyOnboard?: boolean | null;
    requiresPos?: boolean | null;
    assignmentOptions?: AssignmentOption[];
    supplyAssignments?: SupplyAssignmentPlacement[];
    proposal?: { deckName: string; note: string; status: 'PENDING' | 'CONFIRMED' | 'RETURNED' } | null }[]
  activities: { activityId: string; kind: string; name: string; staffIds: string[]; requiredStaffCount?: number }[]
  staff: { userId: string; fullName?: string | null; username?: string | null; role: string }[]
  positionOptions: string[]
  canReturnToAsm?: boolean
  shipPlanReady?: boolean | null
}
export type Terminal = {
  terminalId: string
  name: string
  code?: string | null
  enabled?: boolean | null
  areaId?: string | null
  areaName?: string | null
  deckId?: string | null
  deckName?: string | null
  permissions?: string[] | null
  placementStatus?: string | null
}
export type PosMoveConfirmation = {
  confirmMove: true
  expectedCurrentAreaId: string
}
export type StaffingAction = 'HR_SUBMITTED' | 'SHIP_CONFIRMED' | 'PLANNER_CONFIRMED' | 'OPS_APPROVED'
  | 'RETURNED' | 'SHIP_CHECKED' | 'SEND_TO_HR' | 'HR_RETURN_SHIP' | 'HR_APPROVED'
  | 'HR_RETURN_STAFF' | 'CRM_RETURN_HR' | 'CRM_RETURN_SHIP' | 'OPS_RETURN_CRM' | 'SHIP_RETURN_ASM' | 'SHIP_RETURN_FINANCE'
export type StaffingRequest = {
  id: string; cruiseId: string; cruiseName: string; cruiseCode: string; departure: string; returning: string
  status: string; revision: number; requirements: Requirement[]
  operatingBudgetVnd?: string | null
  returnReason?: string | null
  workflowVersion?: 'LEGACY' | 'V2' | 'V3'
  hrBeforeShip?: boolean
  shipReviewWorkflow?: boolean
  asmProgramWorkflow?: boolean
  activeAreaIds?: string[]
  needs?: Need[]
  serviceNeeds?: ServiceNeed[]
  shipPlanStale?: boolean
  planResetImpact?: { needsToReplaceOnSave: number; assignmentsToClear: number } | null
}
export type WorkPlan = {
  windows: { windowId: string; resourceId: string; definitionId: string; kind: 'SERVICE'|'ONBOARD'|'SHORE';
    name: string; startsAt: string; endsAt: string; userIds: string[]; requiredStaffCount?: number;
    staff?: { userId: string; fullName?: string | null }[] }[]
  serviceAssignments: { userId: string; serviceId: string; serviceName: string; fullName?: string | null; operationalWindowId?: string | null }[]
}
type CandidateStatus = 'AVAILABLE'|'ALREADY_ASSIGNED'|'MISSING_QUALIFICATION'|'SCHEDULE_CONFLICT'
export type Candidate = { userId: string; username: string; fullName?: string | null; status: CandidateStatus }
export const candidateStatusCopy: Record<CandidateStatus,string> = {
  AVAILABLE:'Có thể phân công',
  ALREADY_ASSIGNED:'Đã được phân công',
  MISSING_QUALIFICATION:'Thiếu năng lực cho ca này',
  SCHEDULE_CONFLICT:'Trùng lịch',
}
export type Preparation = {
  scheduleRevision: number; request: StaffingRequest | null; services: { id: string; name: string }[]
  hasOperatingBudget: boolean
  requiresReplanning?: boolean
  departmentProgress?: {department:string;status:string;incompleteCount:number;blockers:string[]}[]
}
const path = '/cruises/staffing-requests'
const planPath = (id: string) => `/cruises/${encodeURIComponent(id)}/staffing-requests`
const staffPath = (cruise: string, user: string) => `/cruise/${encodeURIComponent(cruise)}/staff/${encodeURIComponent(user)}`
const nonNegativeInteger = (value: number) => Number.isSafeInteger(value) && value >= 0
export function decodeSnapshot(value: StaffingRequest, id: string) {
  if (!value || value.id !== id
    || typeof value.cruiseId !== 'string' || !value.cruiseId
    || typeof value.status !== 'string' || !value.status
    || (value.workflowVersion != null && !['LEGACY', 'V2', 'V3'].includes(value.workflowVersion))
    || !nonNegativeInteger(value.revision)
    || (value.shipPlanStale != null && typeof value.shipPlanStale !== 'boolean')
    || (value.planResetImpact && (!nonNegativeInteger(value.planResetImpact.needsToReplaceOnSave)
      || !nonNegativeInteger(value.planResetImpact.assignmentsToClear)))) {
    throw new ApiError('Chưa đọc được phiên bản phương án nhân sự.', 502)
  }
  return value
}
function nonEmptyId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}
function validPlacements(value: Placement[] | undefined) {
  return value === undefined || Array.isArray(value)
    && value.every(pair =>
      pair !== null
      && typeof pair === 'object'
      && nonEmptyId(pair.areaId)
      && (pair.terminalId === null || nonEmptyId(pair.terminalId)),
    )
}
function validAssignmentOptions(value: AssignmentOption[] | undefined) {
  return value === undefined || Array.isArray(value)
    && value.every(option =>
      option !== null
      && typeof option === 'object'
      && nonEmptyId(option.deckId)
      && typeof option.deckName === 'string'
      && nonEmptyId(option.areaId)
      && typeof option.areaName === 'string'
      && (
        (option.terminalId === null && (option.terminalName === null || typeof option.terminalName === 'string'))
        || (nonEmptyId(option.terminalId) && typeof option.terminalName === 'string')
      )
      && typeof option.assignable === 'boolean'
      && Array.isArray(option.blockers)
      && Array.isArray(option.availableActions),
    )
}
function validOptionalBoolean(value: unknown) {
  return value === undefined || value === null || typeof value === 'boolean'
}
function validOptionalString(value: unknown) {
  return value === undefined || value === null || typeof value === 'string'
}
function validOptionalNonEmptyId(value: unknown) {
  return value === undefined || value === null || nonEmptyId(value)
}
function validTerminal(value: Terminal | undefined): boolean {
  return value !== null
    && typeof value === 'object'
    && nonEmptyId(value.terminalId)
    && typeof value.name === 'string'
    && validOptionalString(value.code)
    && validOptionalBoolean(value.enabled)
    && validOptionalNonEmptyId(value.areaId)
    && validOptionalString(value.areaName)
    && validOptionalNonEmptyId(value.deckId)
    && validOptionalString(value.deckName)
    && (value.permissions === undefined || value.permissions === null
      || (Array.isArray(value.permissions) && value.permissions.every(p => typeof p === 'string')))
    && validOptionalString(value.placementStatus)
}
function validTerminals(value: Terminal[] | undefined): boolean {
  return value === undefined || (Array.isArray(value) && value.every(validTerminal))
}
function validSupplyAssignments(value: SupplyAssignmentPlacement[] | undefined): boolean {
  return value === undefined || (Array.isArray(value) && value.every(item =>
    item !== null
    && typeof item === 'object'
    && nonEmptyId(item.supplyAssignmentId)
    && nonEmptyId(item.scheduleId)
    && nonEmptyId(item.serviceId)
    && nonEmptyId(item.supplierId)
    && typeof item.supplierName === 'string'
    && nonEmptyId(item.offeringId)
    && (item.fulfillmentMode === 'SERVICE_ONLY' || item.fulfillmentMode === 'MENU_ONLY' || item.fulfillmentMode === 'HYBRID')
    && nonNegativeInteger(item.assignmentRevision)
    && typeof item.status === 'string'
    && validOptionalNonEmptyId(item.areaId)
    && validOptionalNonEmptyId(item.terminalId)
    && validOptionalNonEmptyId(item.inheritedStationId)
    && validOptionalNonEmptyId(item.inheritedAreaId)
    && validOptionalNonEmptyId(item.inheritedTerminalId)
    && validOptionalNonEmptyId(item.effectiveAreaId)
    && validOptionalNonEmptyId(item.effectiveTerminalId)
    && typeof item.placementValid === 'boolean'
    && Array.isArray(item.blockers)
    && validAssignmentOptions(item.eligibleOptions),
  ))
}
function decodeReview(value: ReviewDetails, id: string) {
  decodeSnapshot(value?.request, id)
  if ((value.shipPlanReady != null && typeof value.shipPlanReady !== 'boolean')
    || !Array.isArray(value.areas)
    || value.areas.some(area => !validTerminals(area?.terminals) || !validTerminals(area?.eligibleTerminals))
    || !validTerminals(value.terminalOptions)
    || !Array.isArray(value.plannedServices)
    || value.plannedServices.some(service => !Array.isArray(service.placements) || !validPlacements(service.placements)
      || !validPlacements(service.eligiblePlacements) || !validPlacements(service.configuredPlacements)
      || !validAssignmentOptions(service.assignmentOptions)
      || !validSupplyAssignments(service.supplyAssignments)
      || !validOptionalBoolean(service.canBuyOnboard)
      || !validOptionalBoolean(service.requiresPos))) {
    throw new ApiError('Chưa đọc được cấu hình khu vực và máy POS.', 502)
  }
  return value
}
export type V3Managers = { financeOfficerId: string; shipManagerId: string; operationsManagerId: string }
export type Dispatch =
  | { workflowVersion: 'V3'; managers: V3Managers; expectedScheduleRevision?: number }
  | { workflowVersion: 'V3'; assignedManagersConfirmed: true; expectedScheduleRevision?: number }

export const staffingApi = {
  inbox: (signal: AbortSignal) => apiRequest<StaffingRequest[]>(path+'/inbox', { signal }),
  pipeline: (signal: AbortSignal) => apiRequest<StaffingRequest[]>(path+'/pipeline', { signal }),
  cruisesWithoutShipManager: (signal: AbortSignal) =>
    apiRequest<Pick<StaffingRequest, 'cruiseId' | 'cruiseName' | 'cruiseCode'>[]>(path+'/ship-manager-needed', { signal }),
  detail: (id: string, signal?: AbortSignal) =>
    apiRequest<StaffingRequest>(path+'/'+encodeURIComponent(id), { signal }).then(value => decodeSnapshot(value, id)),
  workPlan: (id: string, signal: AbortSignal) => apiRequest<WorkPlan>(`/cruise/${encodeURIComponent(id)}/staff/work-plan`, { signal }),
  candidates: (id: string, kind: WorkPlan['windows'][number]['kind'], resourceId: string, signal: AbortSignal) =>
    apiRequest<Candidate[]>(`/cruise/${encodeURIComponent(id)}/staff/candidates?${new URLSearchParams({kind,resourceId})}`, {signal}),
  async preparation(id: string, signal?: AbortSignal) {
    const value = await apiRequest<Preparation>(planPath(id), { signal })
    if (!value || !nonNegativeInteger(value.scheduleRevision) || typeof value.hasOperatingBudget !== 'boolean'
      || !Array.isArray(value.services) || value.request === undefined
      || value.request && (typeof value.request.id !== 'string' || !value.request.id || value.request.cruiseId !== id)) {
      throw new ApiError('Chưa xác minh được yêu cầu chuẩn bị của chuyến.', 502)
    }
    if (value.request) decodeSnapshot(value.request, value.request.id)
    return value
  },
  async send(id: string, dispatch: Dispatch) {
    const current = await staffingApi.preparation(id)
    if (!current.hasOperatingBudget) throw new ApiError('', 422, 'PREPARATION_BUDGET_REQUIRED')
    if (current.request && current.request.status !== 'RETURNED' && current.request.status !== 'CANCELLED') {
      throw new ApiError('', 409, 'STAFFING_OPEN_REQUEST_EXISTS')
    }
    if (!nonNegativeInteger(current.scheduleRevision)) throw new ApiError('', 502, 'STAFFING_SOURCE_REVISION_STALE')
    if (dispatch.expectedScheduleRevision !== undefined && current.scheduleRevision !== dispatch.expectedScheduleRevision) {
      throw new ApiError('Lịch trình chuyến đã thay đổi so với bản bạn vừa xác nhận. Vui lòng tải lại và xác nhận lại trước khi gửi.', 409, 'STAFFING_SOURCE_REVISION_STALE')
    }
    if ('managers' in dispatch
      && (Object.values(dispatch.managers).some(manager => !manager.trim()) || new Set(Object.values(dispatch.managers).map(manager => manager.trim())).size !== 3)) {
      throw new ApiError('Chọn ba người phụ trách khác nhau.', 422, 'STAFFING_ASSIGNED_MANAGER_REQUIRED')
    }
    return apiRequest<StaffingRequest>(planPath(id), {
      method: 'POST', body: {
        scheduleRevision: current.scheduleRevision,
        workflowVersion: 'V3',
        ...('managers' in dispatch ? { managers: dispatch.managers } : {}),
      },
    }).then(value => {
      if (!value || typeof value.id !== 'string' || !value.id || value.cruiseId !== id || value.workflowVersion !== 'V3') {
        throw new ApiError('Chưa đọc được yêu cầu nhân sự vừa khởi tạo.', 502)
      }
      return decodeSnapshot(value, value.id)
    })
  },
  reviewDetails: (id: string, signal?: AbortSignal) =>
    apiRequest<ReviewDetails>(`${path}/${encodeURIComponent(id)}/review-details`, { signal }).then(value => decodeReview(value, id)),
  saveShipPlan: (request: StaffingRequest, activeAreaIds: string[], needs: NeedInput[]) =>
    apiRequest<ReviewDetails>(`${path}/${encodeURIComponent(request.id)}/ship-plan`, {
      method: 'PUT', body: { expectedRevision: request.revision, activeAreaIds, needs: request.workflowVersion === 'V3' ? [] : needs },
    }).then(value => decodeReview(value, request.id)),
  placePos: (request: StaffingRequest, areaId: string, terminalId: string, move?: PosMoveConfirmation) => {
    if (!nonEmptyId(areaId) || !nonEmptyId(terminalId)) {
      return Promise.reject(new ApiError('Khu vực và máy POS không hợp lệ.', 422))
    }
    if (move && (move.confirmMove !== true || !nonEmptyId(move.expectedCurrentAreaId))) {
      return Promise.reject(new ApiError('Thiếu xác nhận vị trí hiện tại của máy POS trước khi di chuyển.', 422))
    }
    return apiRequest<ReviewDetails>(`${path}/${encodeURIComponent(request.id)}/area-pos/${encodeURIComponent(areaId)}`, {
      method: 'PUT',
      body: {
        expectedRevision: request.revision,
        terminalId,
        ...(move ? { confirmMove: true, expectedCurrentAreaId: move.expectedCurrentAreaId } : {}),
      },
    }).then(value => decodeReview(value, request.id))
  },
  detachPos: (request: StaffingRequest, areaId: string, terminalId: string) => {
    if (!nonEmptyId(areaId) || !nonEmptyId(terminalId)) {
      return Promise.reject(new ApiError('Cần xác định khu vực và máy POS hiện tại trước khi tháo máy.', 422))
    }
    return apiRequest<ReviewDetails>(`${path}/${encodeURIComponent(request.id)}/area-pos/${encodeURIComponent(areaId)}`, {
      method: 'PUT',
      body: { expectedRevision: request.revision, terminalId, detach: true },
    }).then(value => decodeReview(value, request.id))
  },
  placeService: (
    request: StaffingRequest,
    serviceId: string,
    areaId: string,
    terminalId: string | null,
    move?: PosMoveConfirmation,
    supplyAssignmentId?: string | null,
  ) => {
    if (!nonEmptyId(areaId)) {
      return Promise.reject(new ApiError('Vui lòng chọn khu vực phục vụ hợp lệ.', 422))
    }
    if (terminalId !== null && !nonEmptyId(terminalId)) {
      return Promise.reject(new ApiError('Mã máy POS không hợp lệ.', 422))
    }
    if (move && (terminalId === null || move.confirmMove !== true || !nonEmptyId(move.expectedCurrentAreaId))) {
      return Promise.reject(new ApiError('Thiếu xác nhận vị trí hiện tại của máy POS trước khi di chuyển.', 422))
    }
    return apiRequest<ReviewDetails>(`${path}/${encodeURIComponent(request.id)}/service-placements/${encodeURIComponent(serviceId)}`, {
      method: 'PUT',
      body: {
        expectedRevision: request.revision,
        areaId,
        terminalId: terminalId === null ? null : terminalId,
        ...(supplyAssignmentId ? { supplyAssignmentId } : {}),
        ...(move ? { confirmMove: true, expectedCurrentAreaId: move.expectedCurrentAreaId } : {}),
      },
    }).then(value => decodeReview(value, request.id))
  },
  assignNeed: (request: StaffingRequest, needId: string, userId: string, assigned: boolean) =>
    apiRequest<StaffingRequest>(`${path}/${encodeURIComponent(request.id)}/needs/${encodeURIComponent(needId)}/assignments/${encodeURIComponent(userId)}`, {
      method: 'PUT', body: { expectedRevision: request.revision, assigned },
    }).then(value => decodeSnapshot(value, request.id)),
  assignServiceNeed: (request: StaffingRequest, serviceId: string, userId: string, assigned: boolean) =>
    apiRequest<StaffingRequest>(`${path}/${encodeURIComponent(request.id)}/service-assignments/${encodeURIComponent(serviceId)}/${encodeURIComponent(userId)}`, {
      method: 'PUT', body: { expectedRevision: request.revision, assigned },
    }).then(value => decodeSnapshot(value, request.id)),
  assignOperationalWindow: (request: StaffingRequest, operationalWindowId: string, userId: string, assigned: boolean) =>
    apiRequest<StaffingRequest>(`${path}/${encodeURIComponent(request.id)}/window-assignments`, {
      method: 'PUT', body: { expectedRevision: request.revision, operationalWindowId, userId, assigned },
    }).then(value => decodeSnapshot(value, request.id)),
  transition: (request: StaffingRequest, action: StaffingAction, comment?: string) => {
    if (isForbiddenV2StaffingAction(request, action)) {
      return Promise.reject(
        new ApiError(
          request.workflowVersion === 'V3' || action === 'SHIP_RETURN_FINANCE' ? 'Thao tác này không khả dụng trong phiên bản quy trình hiện tại.' : 'Trình duyệt và phê duyệt phương án nhân sự luồng V2 được thực hiện trực tiếp trong hồ sơ chuyến khởi hành.',
          409,
          request.workflowVersion === 'V3' || action === 'SHIP_RETURN_FINANCE' ? undefined : 'STAFFING_REVIEW_IN_CRUISE_PLAN',
        ),
      )
    }
    if (action === 'SHIP_RETURN_FINANCE' && !comment?.trim()) {
      return Promise.reject(new ApiError('Nhập lý do trả Tài chính trước khi xác nhận.', 422))
    }
    return apiRequest<StaffingRequest>(`${path}/${encodeURIComponent(request.id)}/${action}`, {
      method: 'POST', body: { expectedRevision: request.revision, comment },
    }).then(value => decodeSnapshot(value, request.id))
  },
  assignService: (cruise: string, user: string, serviceId: string) =>
    apiRequest<void>(staffPath(cruise,user)+'/service', {method:'PUT',body:{serviceId}}),
  unassignService: (cruise: string, user: string) =>
    apiRequest<void>(staffPath(cruise,user)+'/service', {method:'DELETE'}),
  assignShift: (cruise: string, user: string, kind: 'ONBOARD'|'SHORE', occurrence: string) =>
    apiRequest<void>(`${staffPath(cruise,user)}/activity-shifts/${kind}/${encodeURIComponent(occurrence)}`, {method:'PUT'}),
  unassignShift: (cruise: string, user: string, kind: 'ONBOARD'|'SHORE', occurrence: string) =>
    apiRequest<void>(`${staffPath(cruise,user)}/activity-shifts/${kind}/${encodeURIComponent(occurrence)}`, {method:'DELETE'}),
  grantQualification: (user: string, kind: 'ONBOARD'|'SHORE', definitionId: string) =>
    apiRequest<void>(`/staff/${encodeURIComponent(user)}/activity-qualifications/${kind}/${encodeURIComponent(definitionId)}`, {method:'PUT'}),
  revokeQualification: (user: string, kind: 'ONBOARD'|'SHORE', definitionId: string) =>
    apiRequest<void>(`/staff/${encodeURIComponent(user)}/activity-qualifications/${kind}/${encodeURIComponent(definitionId)}`, {method:'DELETE'}),
}

const errors: Record<string,string> = {
  STAFFING_ACTIVITY_COVERAGE_REQUIRED:'Còn ca hoạt động hoặc tour bờ chưa phân công người đủ điều kiện. Hoàn thiện phân ca trước khi gửi phương án.',
  STAFFING_OPERATIONS_MANAGER_REQUIRED:'Chuyến khởi hành chưa có Quản lý vận hành. Hãy phân công Quản lý vận hành trước khi gửi phương án.',
  PREPARATION_BUDGET_REQUIRED:'Lưu ngân sách vận hành dự kiến trước khi gửi yêu cầu nhân sự.',
  STAFFING_REVISION_CONFLICT:'Yêu cầu đã được cập nhật. Tải lại trước khi gửi.',
  STALE_REVISION:'Yêu cầu đã được cập nhật ở phiên bản mới hơn. Tải lại để đối chiếu trước khi lưu.',
  STAFFING_SOURCE_REVISION_STALE:'Tour đã thay đổi. Tải lại yêu cầu trước khi gửi.',
  STAFFING_OPEN_REQUEST_EXISTS:'Tour đã có yêu cầu nhân sự đang xử lý.',
  STAFFING_CREW_SHORTAGE:'Còn khu vực, dịch vụ hoặc ca hoạt động thiếu người. Kiểm tra phân công trước khi gửi.',
  STAFFING_SHIP_PLAN_INCOMPLETE:'Kiểm tra tàu, POS, vị trí phục vụ và nhu cầu của từng khu vực mở.',
  STAFFING_SHIP_REVIEW_STALE:'Cấu hình phục vụ đã thay đổi. Trả yêu cầu để quản lý tàu kiểm tra lại.',
  STAFFING_SERVICE_POS_PERMISSION_REQUIRED:'Dịch vụ chưa được phép phục vụ tại khu vực và máy POS này.',
  STAFFING_AREA_POS_REQUIRED:'Dịch vụ hoặc khu vực này bắt buộc phải gắn máy POS hợp lệ trước khi lưu bố trí.',
  STAFFING_POS_PLACEMENT_OUT_OF_SCOPE:'Máy POS không còn thuộc phạm vi hoặc không còn đủ quyền tại khu vực này. Tải lại phương án để kiểm tra.',
  STAFFING_SERVICE_PLACEMENT_OUT_OF_SCOPE:'Dịch vụ không còn thuộc phạm vi chương trình trên tàu hoặc đã ngừng hoạt động. Tải lại phương án để kiểm tra.',
  POS_MOVE_CONFIRMATION_REQUIRED:'Máy POS đang được gắn ở khu vực khác. Cần xác nhận di chuyển máy POS trước khi lưu.',
  POS_MOVE_STALE:'Vị trí hiện tại của máy POS đã thay đổi. Tải lại phương án và xác nhận lại trước khi di chuyển.',
  POS_MOVE_CRUISE_CONFLICT:'Máy POS đang được sử dụng cho chuyến khác hoặc phương án đã duyệt nên chưa thể di chuyển.',
  POS_TERMINAL_DISABLED:'Máy POS đang bị tắt trong hồ sơ tàu và không thể sử dụng cho khu vực này.',
  POS_AREA_LINK_DISABLED:'Liên kết giữa máy POS và khu vực này đang bị tắt trong cấu hình tàu.',
  POS_AREA_SERVICE_DISABLED:'Dịch vụ này đang bị tắt tại khu vực đã chọn trong cấu hình tàu.',
  POS_PERMISSION_OUTSIDE_PARENT_SCOPE:'Chính sách vận hành của dịch vụ chưa bật quyền đọc/phục vụ trên máy POS.',
  SERVICE_LOCATION_ASSIGNMENT_REQUIRED:'Không còn bước xác nhận boong riêng lẻ. Hãy phân công boong, khu vực và máy POS thực tế.',
  HANDOFF_MANAGED_BY_STAFFING:'Yêu cầu đã chuyển sang rà soát tàu. Hãy dùng thao tác trả bổ sung ASM ở phần phương án nhân sự để mở lại quyền chỉnh sửa cho ASM.',
  STAFFING_NEED_ASSIGNMENT_INVALID:'Nhân viên chưa đủ điều kiện, đã được bố trí cho vị trí khác hoặc vị trí đã đủ người.',
  STAFFING_WINDOW_NOT_FOUND:'Khung giờ vận hành dịch vụ không tồn tại hoặc không thuộc chuyến khởi hành này.',
  STAFF_WORK_TIME_CONFLICT:'Nhân viên đã có ca trùng giờ. Hãy chọn người khác.',
  STAFF_QUALIFICATION_REQUIRED:'Nhân viên chưa có năng lực đã đăng ký cho ca này.',
  SERVICE_NOT_AVAILABLE_ON_SHIP:'Dịch vụ này hiện không khả dụng trên tàu.',
  STAFFING_READ_FORBIDDEN:'Bạn không có quyền xem yêu cầu nhân sự này hoặc yêu cầu chưa đến bước xử lý của vai trò hiện tại.',
  STAFFING_INBOX_FORBIDDEN:'Tài khoản hiện tại không có quyền truy cập hàng chờ nhân sự.',
  STAFFING_SHIP_SCOPE_FORBIDDEN:'Bạn chưa được phân công làm Quản lý tàu phụ trách chuyến khởi hành này.',
  STAFFING_PLANNER_SCOPE_FORBIDDEN:'Chỉ Quản lý lịch trình phụ trách chuyến mới được thực hiện thao tác này.',
  STAFFING_SELF_APPROVAL:'Không thể tự xác nhận hoặc phê duyệt bước do chính bạn đã gửi ở giai đoạn trước.',
  STAFFING_INVALID_TRANSITION:'Trạng thái yêu cầu đã thay đổi và không còn hợp lệ cho thao tác này. Tải lại để xem trạng thái mới nhất.',
  STAFFING_RETURN_REASON_REQUIRED:'Vui lòng nhập lý do rõ ràng trước khi trả yêu cầu về bước trước.',
  STAFFING_SHIP_CONFIRMATION_REQUIRED:'Phương án cần được Quản lý tàu hiện tại xác nhận sau phân công trước khi chuyển tiếp.',
  STAFFING_REQUEST_NOT_FOUND:'Không tìm thấy yêu cầu nhân sự này.',
  STAFFING_REVIEW_IN_CRUISE_PLAN:'Trình duyệt và phê duyệt nhân sự của luồng V2 được thực hiện trực tiếp trong hồ sơ chuyến khởi hành.',
  STAFF_VOYAGE_SERVICE_CONFLICT:'Nhân viên đã được phân công cho dịch vụ khác trên chuyến này. Mỗi nhân viên phục vụ trên tàu chỉ phụ trách một dịch vụ trong cùng chuyến, kể cả các ca không trùng giờ.',
  STAFFING_HR_SUBMISSION_REQUIRED:'Cần Quản lý nhân sự hoàn tất và gửi phân công trước khi Quản lý lịch trình nộp hồ sơ chuyến.',
  PACKAGE_BENEFIT_UNBOUND:'Còn quyền lợi trong gói du thuyền chưa được liên kết với chương trình chuyến. Mở mục Gói du thuyền và giá bán để liên kết.',
  SHIP_MANAGER_CONFIGURATION_REQUIRED:'Tàu chưa có người quản lý hợp lệ.',
  STAFFING_ASSIGNED_MANAGER_REQUIRED:'Cần xác minh một người ở mỗi vị trí Tài chính, Quản lý tàu và Quản lý vận hành trước khi gửi yêu cầu chuẩn bị.',
  CRUISE_MANAGER_ALREADY_ASSIGNED:'Chuyến đã có nhân sự khác giữ vai trò phụ trách này. Tải lại phân công hiện hành và không ghi đè.',
  CRUISE_STAFFING_ALREADY_DISPATCHED:'Hồ sơ chuẩn bị chuyến đã được bàn giao. Tải lại để đối chiếu yêu cầu hiện hành.',
  STAFFING_WORKFLOW_VERSION_INVALID:'Phiên bản yêu cầu chuẩn bị chưa hợp lệ. Tải lại tiến độ chuyến.',
  STAFFING_V2_CREATION_RETIRED:'Luồng khởi tạo yêu cầu chuẩn bị V2 đã ngừng hỗ trợ. Hãy sử dụng luồng chuẩn bị V3 mới.',
  CRUISE_WORKFORCE_INCOMPLETE:'Phân công đội nhân lực thuê ngoài chưa đáp ứng định biên đã duyệt của chuyến. Hãy kiểm tra lại mục phân công nhân lực.',
  STAFFING_SUPPLY_ASSIGNMENT_REQUIRED:'Dịch vụ có nhiều phân công nhà cung cấp. Vui lòng chọn đích danh từng phân công nguồn cung để bố trí khu vực và máy POS.',
  STAFFING_SUPPLY_ASSIGNMENT_OUT_OF_SCOPE:'Phân công nguồn cung không thuộc chuyến/dịch vụ hiện tại hoặc đã bị hủy. Tải lại phương án để kiểm tra.',
}
export function staffingError(error: unknown) {
  return error instanceof ApiError && error.code && errors[error.code]
    || (error instanceof Error ? error.message : 'Chưa hoàn tất thao tác. Tải lại để kiểm tra.')
}

export const staffingStatus: Record<string,string> = {
  PENDING_ASM:'Chờ Quản lý dịch vụ hoàn tất chương trình', PENDING_SHIP_REVIEW:'Chờ Quản lý tàu chuẩn bị',
  SHIP_REVIEWED:'Chờ Quản lý lịch trình chuyển Quản lý nhân sự', HR_APPROVED:'Chờ Quản lý vận hành duyệt',
  SENT_TO_HR:'Chờ Quản lý nhân sự phân công', HR_SUBMITTED:'Chờ Quản lý tàu xác nhận',
  SHIP_CONFIRMED:'Chờ Quản lý lịch trình xác nhận', PLANNER_CONFIRMED:'Chờ Quản lý vận hành duyệt',
  OPS_APPROVED:'Đã duyệt phương án nhân sự', RETURNED:'Đã trả lại', CANCELLED:'Đã hủy',
}

export function staffingStatusLabel(request: StaffingRequest) {
  if (request.workflowVersion === 'V3') return crmV3StatusLabel(request.status)
  const v2Label = getV2StaffingStatusLabel(request)
  if (v2Label) return v2Label
  if (request.workflowVersion !== 'V2' && request.shipReviewWorkflow && request.status === 'SHIP_CONFIRMED') return 'Chờ Quản lý nhân sự duyệt'
  return staffingStatus[request.status] ?? 'Trạng thái chưa xác định'
}

export function staffingStageGuidance(request: StaffingRequest) {
  if (request.workflowVersion === 'V3') return crmV3StatusLabel(request.status)
  switch (request.status) {
    case 'PENDING_ASM':
      return 'Bước 1/4 · Chờ Quản lý dịch vụ chốt chương trình & định biên nhân sự phục vụ.'
    case 'PENDING_SHIP_REVIEW':
      return 'Bước 2/4 · Chờ Quản lý tàu mở khu vực, bố trí quầy bán hàng và dịch vụ, rồi chuyển Quản lý nhân sự.'
    case 'SHIP_REVIEWED':
      return 'Bước 2/4 · Quản lý tàu đã xác nhận phương án, chờ chuyển sang Quản lý nhân sự phân công.'
    case 'SENT_TO_HR':
      return 'Bước 3/4 · Đang chờ Quản lý nhân sự phân công đủ nhân viên cho dịch vụ, khung giờ vận hành và ca hoạt động.'
    case 'HR_SUBMITTED':
      return request.workflowVersion === 'V2'
        ? 'Quản lý nhân sự đã gửi phương án, chờ Quản lý lịch trình rà soát trước khi trình Quản lý vận hành.'
        : 'Quản lý nhân sự đã gửi phương án, chờ Quản lý tàu xác nhận sau phân công.'
    case 'SHIP_CONFIRMED':
      return request.workflowVersion !== 'V2' && request.shipReviewWorkflow
        ? 'Quản lý tàu đã xác nhận phương án, chờ Quản lý nhân sự xét duyệt.'
        : 'Quản lý tàu đã xác nhận sau phân công, chờ Quản lý lịch trình rà soát và trình duyệt.'
    case 'PLANNER_CONFIRMED':
    case 'HR_APPROVED':
      return 'Bước 4/4 · Đã trình Quản lý vận hành phê duyệt phương án nhân sự.'
    case 'OPS_APPROVED':
      return staffingNeedsReview(request)
        ? 'Phương án đã phê duyệt nhưng phát hiện cấu hình lỗi thời hoặc thiếu nhân sự / khung giờ — cần rà soát lại.'
        : 'Hoàn tất · Phương án tàu và nhân sự đã được Quản lý vận hành phê duyệt.'
    case 'RETURNED':
      return 'Đã trả bổ sung · Chờ bộ phận liên quan cập nhật lại.'
    default:
      return 'Đang xử lý trong quy trình chuẩn bị chuyến.'
  }
}

export function staffingMissing(request: StaffingRequest) {
  if (request.workflowVersion === 'V3') return 0
  if (request.workflowVersion === 'V2') {
    const serviceGap = (request.serviceNeeds ?? []).reduce((sum, item) => sum + Math.max(0, item.requiredCount - item.assignedUserIds.length), 0)
    const areaGap = (request.needs ?? []).reduce((sum, need) => sum + Math.max(0, need.requiredCount - need.assignedUserIds.length), 0)
    return serviceGap + areaGap
  }
  return request.requirements.reduce((sum, item) => sum + Math.max(0, item.required - item.assigned), 0)
}

export function staffingUncoveredWindows(request: StaffingRequest) {
  if (request.workflowVersion !== 'V2') return 0
  return (request.serviceNeeds ?? []).reduce((sum, item) => sum + Math.max(0, item.uncoveredWindowCount ?? 0), 0)
}

export function staffingNeedsReview(request: StaffingRequest) {
  if (request.shipPlanStale) return true
  if (request.workflowVersion === 'V3') return false
  if (request.status === 'OPS_APPROVED') {
    return staffingMissing(request) > 0 || staffingUncoveredWindows(request) > 0
  }
  return false
}

export const positionLabels: Record<string, string> = {
  ONBOARD_STAFF: 'Nhân viên phục vụ trên tàu',
  SHIP_MANAGER: 'Quản lý tàu',
  FINANCE_OFFICER: 'Nhân viên tài chính',
}

export const staffingShipStatusLabels: Record<string, string> = {
  DRAFT: 'Đang thiết lập',
  READY: 'Sẵn sàng hoạt động',
  IN_SERVICE: 'Đang hoạt động',
  MAINTENANCE: 'Bảo trì',
  SUSPENDED: 'Tạm đình chỉ',
  RETIRED: 'Ngừng hoạt động',
}

export const staffingCabinStatusLabels: Record<string, string> = {
  AVAILABLE: 'Sẵn sàng',
  OCCUPIED: 'Đang có khách',
  MAINTENANCE: 'Bảo trì',
  OUT_OF_SERVICE: 'Ngừng phục vụ',
}
