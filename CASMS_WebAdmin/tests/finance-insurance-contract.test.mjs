import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { apiPermissionRequirement, hasPermissions } from '../src/shared/auth/permission-policy.ts'
import { businessErrorMessage } from '../src/shared/api/business-errors.ts'
import { resolveAdminNotificationTarget } from '../src/features/notifications/notification-resolver.ts'
import { decodeInsuranceView } from '../src/features/cruises/api/insurance-api.ts'
import {
  evaluateInsuranceConfirmationEligibility,
  INSURANCE_RISK_LABELS,
  reconcileInsuranceConfirmation,
  resolveInsuranceReadState,
  validateCoveragePeriod,
  validateInsuranceDraft,
} from '../src/features/cruises/model/insurance-contract.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const webAdminRoot = path.resolve(__dirname, '..')

const CRUISE_ID = '11111111-1111-4111-8111-111111111111'
const SUPPLIER_ID = '22222222-2222-4222-8222-222222222222'
const SELECTION_ID = '33333333-3333-4333-8333-333333333333'
const SELECTION_ID_2 = '44444444-4444-4444-8444-444444444444'
const VALID_FP = 'a'.repeat(64)
const OTHER_FP = 'b'.repeat(64)

const CRUISE_WINDOW = {
  departureAt: '2026-12-20T08:00:00+07:00',
  returnAt: '2026-12-22T18:00:00+07:00',
}

const VALID_DRAFT = {
  expectedFingerprint: VALID_FP,
  expectedRevision: 0,
  supplierId: SUPPLIER_ID,
  riskLevel: 'MEDIUM',
  assessmentNote: 'Hải trình nội địa 3 ngày, thời tiết ổn định.',
  premiumPerPersonDayVnd: '25000.5000',
  sumInsuredVnd: '500000000',
  validFrom: '2026-12-20T08:00:00+07:00',
  validTo: '2026-12-22T18:00:00+07:00',
  policyReference: 'BH-2026-0001',
  coverageTerms: 'Bảo hiểm tai nạn hành khách và cứu hộ hàng hải.',
  exclusions: '',
}

test('FIN01–FIN03: Decode valid InsuranceView and reject malformed fingerprint or revision', () => {
  const decoded = decodeInsuranceView({
    programFingerprint: VALID_FP,
    selectionId: null,
    current: false,
    revision: 0,
  })
  assert.deepEqual(decoded, {
    programFingerprint: VALID_FP,
    selectionId: null,
    current: false,
    revision: 0,
  })

  const confirmed = decodeInsuranceView({
    programFingerprint: VALID_FP,
    selectionId: SELECTION_ID,
    current: true,
    revision: 1,
  })
  assert.equal(confirmed.selectionId, SELECTION_ID)

  // FIN02: Reject uppercase, short, or non-hex fingerprint
  for (const badFp of ['A'.repeat(64), 'a'.repeat(63), 'g'.repeat(64), '', null]) {
    assert.throws(
      () => decodeInsuranceView({ programFingerprint: badFp, selectionId: null, current: false, revision: 0 }),
      err => err && err.status === 502,
    )
  }

  // FIN03: Reject negative, float, or non-number revision
  for (const badRev of [-1, 1.5, '0', null, Number.NaN]) {
    assert.throws(
      () => decodeInsuranceView({ programFingerprint: VALID_FP, selectionId: null, current: false, revision: badRev }),
      err => err && err.status === 502,
    )
  }
})

test('FIN04–FIN09: Risk level, assessment note, money bounds (0 premium valid, negative invalid, sum > 0), and 15.4 decimal precision', () => {
  assert.deepEqual(INSURANCE_RISK_LABELS, { LOW: 'Thấp', MEDIUM: 'Trung bình', HIGH: 'Cao' })
  assert.deepEqual(validateInsuranceDraft(VALID_DRAFT, CRUISE_WINDOW), {})

  // FIN04: Invalid risk level
  assert.ok(validateInsuranceDraft({ ...VALID_DRAFT, riskLevel: 'CRITICAL' }).riskLevel)

  // FIN05: Blank or > 2000 chars assessment note
  assert.ok(validateInsuranceDraft({ ...VALID_DRAFT, assessmentNote: '   ' }).assessmentNote)
  assert.ok(validateInsuranceDraft({ ...VALID_DRAFT, assessmentNote: 'x'.repeat(2001) }).assessmentNote)

  // FIN06: Premium = 0 is valid
  assert.equal(validateInsuranceDraft({ ...VALID_DRAFT, premiumPerPersonDayVnd: '0' }, CRUISE_WINDOW).premiumPerPersonDayVnd, undefined)
  assert.equal(validateInsuranceDraft({ ...VALID_DRAFT, premiumPerPersonDayVnd: '0.0000' }, CRUISE_WINDOW).premiumPerPersonDayVnd, undefined)

  // FIN07: Negative premium invalid
  assert.ok(validateInsuranceDraft({ ...VALID_DRAFT, premiumPerPersonDayVnd: '-1' }).premiumPerPersonDayVnd)

  // FIN08: Sum insured must be > 0
  assert.ok(validateInsuranceDraft({ ...VALID_DRAFT, sumInsuredVnd: '0' }).sumInsuredVnd)
  assert.ok(validateInsuranceDraft({ ...VALID_DRAFT, sumInsuredVnd: '0.0000' }).sumInsuredVnd)
  assert.ok(validateInsuranceDraft({ ...VALID_DRAFT, sumInsuredVnd: '-100' }).sumInsuredVnd)

  // FIN09: Decimal precision max 15 integer digits + 4 fraction digits
  assert.equal(
    validateInsuranceDraft({ ...VALID_DRAFT, sumInsuredVnd: '999999999999999.9999' }, CRUISE_WINDOW).sumInsuredVnd,
    undefined,
  )
  assert.ok(validateInsuranceDraft({ ...VALID_DRAFT, sumInsuredVnd: '1000000000000000' }).sumInsuredVnd)
  assert.ok(validateInsuranceDraft({ ...VALID_DRAFT, premiumPerPersonDayVnd: '10.12345' }).premiumPerPersonDayVnd)
})

test('FIN10–FIN16: ISO-8601 offset, cruise coverage window bounds, policy reference, coverage terms, and empty exclusions', () => {
  // FIN10: Missing offset rejected
  assert.ok(validateCoveragePeriod('2026-12-20T08:00:00', '2026-12-22T18:00:00+07:00', CRUISE_WINDOW).validFrom)
  assert.ok(validateCoveragePeriod('2026-12-20T08:00:00+07:00', '2026-12-22T18:00:00', CRUISE_WINDOW).validTo)

  // FIN11: validFrom <= departureAt
  assert.deepEqual(validateCoveragePeriod('2026-12-20T07:59:59+07:00', '2026-12-22T18:00:00+07:00', CRUISE_WINDOW), {})
  assert.ok(validateCoveragePeriod('2026-12-20T08:00:01+07:00', '2026-12-22T18:00:00+07:00', CRUISE_WINDOW).validFrom)

  // FIN12: validTo >= returnAt
  assert.deepEqual(validateCoveragePeriod('2026-12-20T08:00:00+07:00', '2026-12-22T18:00:01+07:00', CRUISE_WINDOW), {})
  assert.ok(validateCoveragePeriod('2026-12-20T08:00:00+07:00', '2026-12-22T17:59:59+07:00', CRUISE_WINDOW).validTo)

  // FIN13: validTo > validFrom
  assert.ok(validateCoveragePeriod('2026-12-20T08:00:00+07:00', '2026-12-20T08:00:00+07:00').validTo)

  // FIN14–FIN16: policyReference, coverageTerms, empty exclusions valid
  assert.ok(validateInsuranceDraft({ ...VALID_DRAFT, policyReference: '   ' }).policyReference)
  assert.ok(validateInsuranceDraft({ ...VALID_DRAFT, policyReference: 'p'.repeat(2001) }).policyReference)
  assert.ok(validateInsuranceDraft({ ...VALID_DRAFT, coverageTerms: '' }).coverageTerms)
  assert.ok(validateInsuranceDraft({ ...VALID_DRAFT, coverageTerms: 'c'.repeat(20001) }).coverageTerms)
  assert.equal(validateInsuranceDraft({ ...VALID_DRAFT, exclusions: '' }, CRUISE_WINDOW).exclusions, undefined)
  assert.ok(validateInsuranceDraft({ ...VALID_DRAFT, exclusions: 'e'.repeat(20001) }).exclusions)
})

test('FIN17–FIN23/FIN28: Eligibility enforces Finance role/scope, supplier source, program context, stale guards, and double submit', () => {
  const base = {
    hasFinanceRole: true,
    assignedToCruise: true,
    workflowReadyForFinance: true,
    programContextAvailable: true,
    supplierSourceAvailable: true,
    supplierEligible: true,
    fingerprintCurrent: true,
    revisionCurrent: true,
    mutationPending: false,
    draftErrors: {},
  }
  assert.equal(evaluateInsuranceConfirmationEligibility(base).eligible, true)
  assert.equal(evaluateInsuranceConfirmationEligibility({ ...base, supplierEligible: false }).eligible, false) // FIN17
  assert.equal(evaluateInsuranceConfirmationEligibility({ ...base, supplierSourceAvailable: false }).eligible, false) // FIN18
  assert.equal(evaluateInsuranceConfirmationEligibility({ ...base, assignedToCruise: false }).eligible, false) // FIN19
  assert.equal(evaluateInsuranceConfirmationEligibility({ ...base, programContextAvailable: false }).eligible, false) // FIN20
  assert.equal(evaluateInsuranceConfirmationEligibility({ ...base, fingerprintCurrent: false }).eligible, false) // FIN21
  assert.equal(evaluateInsuranceConfirmationEligibility({ ...base, revisionCurrent: false }).eligible, false) // FIN22
  assert.equal(evaluateInsuranceConfirmationEligibility({ ...base, mutationPending: true }).eligible, false) // FIN23
  assert.equal(evaluateInsuranceConfirmationEligibility({ ...base, workflowReadyForFinance: false }).eligible, false) // FIN28

  // API permission mapping matches BE @PreAuthorize("hasRole('FINANCE_OFFICER')")
  const getRule = apiPermissionRequirement(`/cruise-plans/${CRUISE_ID}/insurance`, 'GET')
  const putRule = apiPermissionRequirement(`/cruise-plans/${CRUISE_ID}/insurance/baseline`, 'PUT')
  assert.ok(getRule && putRule)
  const finAccess = { status: 'ready', roles: ['FINANCE_OFFICER'], permissions: ['PAYMENT_READ'] }
  const crmAccess = { status: 'ready', roles: ['CRUISE_MANAGER'], permissions: ['CRUISE_PREPARATION_SUBMIT'] }
  assert.equal(hasPermissions(finAccess, getRule), true)
  assert.equal(hasPermissions(finAccess, putRule), true)
  assert.equal(hasPermissions(crmAccess, getRule), false)
  assert.equal(hasPermissions(crmAccess, putRule), false)

  // Error mappings for all 4 insurance BE codes
  for (const code of [
    'INSURANCE_PROGRAM_STALE',
    'INSURANCE_PROGRAM_NOT_READY',
    'INSURANCE_COVERAGE_INVALID',
    'INSURANCE_FINANCE_SCOPE_FORBIDDEN',
  ]) {
    assert.notEqual(businessErrorMessage(code, ''), 'Không thể hoàn tất thao tác. Vui lòng tải lại và thử lại.')
  }
})

test('FIN24–FIN27: Metadata-only readback never claims full detail or Ship handoff; timeout reconciliation is honest; no second transition', () => {
  const before = { programFingerprint: VALID_FP, selectionId: null, current: false, revision: 0 }
  const afterConfirmed = { programFingerprint: VALID_FP, selectionId: SELECTION_ID, current: true, revision: 1 }
  const afterStale = { programFingerprint: OTHER_FP, selectionId: SELECTION_ID_2, current: false, revision: 1 }

  // FIN25 & FIN27: Read state explicitly states metadata-only and does not prove Ship handoff
  const state = resolveInsuranceReadState(afterConfirmed)
  assert.equal(state.status, 'CONFIRMED_METADATA_CURRENT')
  assert.equal(state.hasFullDetailReadback, false)
  assert.equal(state.provesShipHandoff, false)

  // FIN24: Timeout reconciliation distinguishes confirmed_metadata_only vs unchanged vs stale_or_changed
  assert.equal(reconcileInsuranceConfirmation(before, afterConfirmed).kind, 'confirmed_metadata_only')
  assert.equal(reconcileInsuranceConfirmation(before, before).kind, 'unchanged')
  assert.equal(reconcileInsuranceConfirmation(before, afterStale).kind, 'stale_or_changed')

  // FIN26: insurance-api.ts calls only PUT /insurance/baseline and never invokes a second staffing transition
  const apiSource = fs.readFileSync(
    path.join(webAdminRoot, 'src/features/cruises/api/insurance-api.ts'),
    'utf8',
  )
  assert.equal(apiSource.includes('/staffing-requests'), false)
  assert.equal(apiSource.includes('staffingApi'), false)
})

test('FIN29: Notification without cruiseId never fabricates Finance insurance deep link', () => {
  const target = resolveAdminNotificationTarget(
    {
      notificationId: '55555555-5555-4555-8555-555555555555',
      bookingPassengerId: null,
      notificationType: 'STAFFING_WORKFLOW',
      title: 'Xác nhận bảo hiểm chuyến',
      content: 'Chương trình đã hoàn tất ASM và chờ xác nhận bảo hiểm.',
      createdAt: '2026-12-06T08:00:00Z',
      readAt: null,
    },
    ['FINANCE_OFFICER'],
    {
      status: 'ready',
      roles: ['FINANCE_OFFICER'],
      permissions: ['PAYMENT_READ', 'BOOKING_READ'],
      has: p => ['PAYMENT_READ', 'BOOKING_READ'].includes(p),
      canDo: p => ['PAYMENT_READ', 'BOOKING_READ'].includes(p),
    },
  )
  assert.equal(target, null)
})
