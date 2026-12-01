import assert from 'node:assert/strict'
import test from 'node:test'
import { coordinatorDossierSections, decodePreparation } from '../src/features/cruises/api/preparation-api.ts'
import { mainflowApi } from '../src/features/cruises/api/mainflow-api.ts'
import { setApiAccessToken } from '../src/shared/api/client.ts'
import { getSessionAccess, setSessionAccess } from '../src/shared/auth/session-access.ts'
import {
  positionLabels,
  staffingApi,
  staffingCabinStatusLabels,
  staffingMissing,
  staffingShipStatusLabels,
  staffingStatusLabel,
  staffingStageGuidance,
} from '../src/features/cruises/staffing/staffing-api.ts'

test('CRM submits and verifies its groups while Ship and OPS groups remain open', async () => {
  const groups = {
    TECHNICAL_NAUTICAL: 'SHIP_MANAGER',
    HOTEL_CABIN: 'CRUISE_MANAGER',
    ENTERTAINMENT_SHORE: 'CRUISE_MANAGER',
    SAFETY_CREW: 'OPERATIONS_MANAGER',
  }
  const dashboard = {
    cruiseId: 'cruise',
    cruiseRevision: 1,
    canAssignCoordinator: false,
    sections: Object.entries(groups).map(([sectionCode, ownerRole]) => ({
      sectionCode, ownerRole, submitterRole: sectionCode === 'SAFETY_CREW' ? 'CRUISE_MANAGER' : ownerRole, status: 'NOT_STARTED',
      dataReadiness: 'READY', submissionStatus: 'NOT_SUBMITTED', approvalStatus: 'NOT_REVIEWED',
      submittedRevision: null, missingRequiredCheckCodes: [],
      revision: 0, allowedActions: sectionCode !== 'TECHNICAL_NAUTICAL' ? ['SUBMIT'] : [], checkItems: [],
    })),
  }
  const sections = coordinatorDossierSections(decodePreparation(dashboard, 'cruise').sections)
  assert.deepEqual(sections.map(section => section.sectionCode), ['HOTEL_CABIN', 'ENTERTAINMENT_SHORE'])
  assert.ok(sections.every(section => section.allowedActions.includes('SUBMIT')))
  const base = {
    cruiseId: 'cruise', planStatus: 'DRAFT', readyStatus: 'NOT_READY', revision: 1,
    fingerprint: 'plan-fingerprint', allowedActions: ['SUBMIT'], planBlockers: [], readyBlockers: [],
    submittedAt: null, reviewedAt: null, readyAt: null,
    windows: { expectedRevision: 1, bookingOpensAt: null, bookingClosesAt: null, guidanceOpensAt: null, guidanceClosesAt: null },
  }
  const saved = { ...base, revision: 2, planStatus: 'SUBMITTED' }
  const evidence = 'Đã đối chiếu cabin và chương trình'
  const readback = { ...dashboard, sections: dashboard.sections.map(section =>
    section.ownerRole === 'CRUISE_MANAGER' ? { ...section, revision: 1, status: 'SUBMITTED',
      submissionStatus: 'SUBMITTED', approvalStatus: 'PENDING', submittedRevision: 1, evidence } : section) }
  const previousAccess = getSessionAccess()
  const previousFetch = globalThis.fetch
  const permissions = ['CRUISE_READ', 'CRUISE_UPDATE_DRAFT', 'CRUISE_PREPARATION_READ']
  setSessionAccess({ status: 'ready', userId: 'crm', roles: ['CRUISE_MANAGER'], permissions,
    has: permission => permissions.includes(permission), canDo: permission => permissions.includes(permission), can: () => true })
  setApiAccessToken('fixture-token')
  const revisions = { HOTEL_CABIN: 0, ENTERTAINMENT_SHORE: 0 }
  let submittedRevisions
  globalThis.fetch = async (url, options) => {
    if (String(url).endsWith('/submit')) submittedRevisions = JSON.parse(options.body).preparationRevisions
    return Response.json({ success: true, data: String(url).endsWith('/preparation') ? readback : saved })
  }
  try {
    const result = await mainflowApi.action(base, 'submit', '', {
      preparationEvidence: evidence, preparationRevisions: revisions, pendingPreparationCodes: Object.keys(revisions),
    })
    assert.equal(result.planStatus, 'SUBMITTED')
    assert.deepEqual(submittedRevisions, revisions)
  } finally {
    globalThis.fetch = previousFetch
    setApiAccessToken(null)
    setSessionAccess(previousAccess)
  }
})

test('staffing V2 sends area, assignment and handoff commands with the current revision', async () => {
  const fetchBefore = globalThis.fetch
  const calls = []
  const request = { id: 'request-1', revision: 8, workflowVersion: 'V2' }
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), method: options.method, body: options.body ? JSON.parse(options.body) : null })
    const snapshot = { ...request, revision: request.revision + 1 }
    const data = options.method === 'GET'
      ? { scheduleRevision: 15, hasOperatingBudget: true, request: null }
      : String(url).endsWith('/ship-plan') ? { request: snapshot, plannedServices: [] } : snapshot
    return Response.json({ success: true, data })
  }
  try {
    const need = { areaId: 'area-1', positionCode: 'ONBOARD_STAFF', requiredCount: 2 }
    await staffingApi.send('cruise-1')
    await staffingApi.saveShipPlan(request, ['area-1'], [need])
    await staffingApi.assignNeed(request, 'need-1', 'user-1', true)
    await staffingApi.transition(request, 'SEND_TO_HR')
    await staffingApi.transition(request, 'OPS_RETURN_CRM', 'Thiếu căn cứ phân công')

    const root = '/api/cruises/staffing-requests/request-1'
    assert.deepEqual(calls, [
      { url: '/api/cruises/cruise-1/staffing-requests', method: 'GET', body: null },
      { url: '/api/cruises/cruise-1/staffing-requests', method: 'POST', body: { scheduleRevision: 15, requirements: [] } },
      { url: root + '/ship-plan', method: 'PUT', body: { expectedRevision: 8, activeAreaIds: ['area-1'], needs: [need] } },
      { url: root + '/needs/need-1/assignments/user-1', method: 'PUT', body: { expectedRevision: 8, assigned: true } },
      { url: root + '/SEND_TO_HR', method: 'POST', body: { expectedRevision: 8 } },
      { url: root + '/OPS_RETURN_CRM', method: 'POST', body: { expectedRevision: 8, comment: 'Thiếu căn cứ phân công' } },
    ])
  } finally {
    globalThis.fetch = fetchBefore
  }
})

test('V2 preserves post-HR Ship confirmation and uses area demand counts', () => {
  const legacy = {
    status: 'HR_SUBMITTED', workflowVersion: 'LEGACY', requirements: [{ required: 4, assigned: 1 }],
  }
  const v2 = { ...legacy, workflowVersion: 'V2', needs: [{ requiredCount: 2, assignedUserIds: ['user-1'] }] }
  assert.equal(staffingStatusLabel(legacy), 'Chờ Quản lý tàu xác nhận')
  assert.equal(staffingStatusLabel(v2), 'Chờ Quản lý tàu xác nhận sau phân công')
  assert.equal(staffingStatusLabel({ ...v2, shipReviewWorkflow: true, status: 'SHIP_CONFIRMED' }), 'Chờ Quản lý lịch trình xác nhận')
  assert.match(staffingStageGuidance({ ...v2, shipReviewWorkflow: true, status: 'SHIP_CONFIRMED' }), /Quản lý lịch trình/)
  assert.match(staffingStageGuidance({ ...legacy, shipReviewWorkflow: true, status: 'SHIP_CONFIRMED' }), /Quản lý nhân sự/)
  assert.equal(staffingMissing(legacy), 3)
  assert.equal(staffingMissing(v2), 1)
  assert.equal(staffingShipStatusLabels.READY, 'Sẵn sàng hoạt động')
  assert.equal(staffingCabinStatusLabels.AVAILABLE, 'Sẵn sàng')
  assert.equal(positionLabels.ONBOARD_STAFF, 'Nhân viên phục vụ trên tàu')
})
