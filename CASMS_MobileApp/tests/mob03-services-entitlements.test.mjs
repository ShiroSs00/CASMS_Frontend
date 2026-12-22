import assert from 'node:assert/strict';
import test from 'node:test';
import './register-typescript.mjs';

const model = await import('../src/features/passenger-clean-core/passenger-services-model.ts');

const OFFERING_A = '11111111-1111-4111-8111-111111111111';
const OFFERING_B = '22222222-2222-4222-8222-222222222222';
const BOOKING_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BOOKING_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

test('MOB03-G0.4: validateTripDetailMatch rejects cross-trip payload', () => {
  const detail = { bookingId: BOOKING_1, cruiseTitle: 'Ha Long' };
  assert.equal(model.validateTripDetailMatch(detail, BOOKING_1), detail);
  assert.equal(model.validateTripDetailMatch(detail, BOOKING_2), null);
  assert.equal(model.validateTripDetailMatch(undefined, BOOKING_1), null);
});

test('MOB03-G0.8: resolveNextStop uses actual Backend RECORDED/NOT_RECORDED & actualDepartedAt', () => {
  const stops = [
    { seq: 1, portName: 'Ha Long', actualStatus: 'RECORDED', actualArrivedAt: '2026-12-22T01:00:00Z', actualDepartedAt: '2026-12-22T03:00:00Z' },
    { seq: 2, portName: 'Ti Top', actualStatus: 'NOT_RECORDED', actualArrivedAt: null, actualDepartedAt: null },
  ];
  const resolved = model.resolveNextStop(stops);
  assert.equal(resolved.kind, 'next-pending');
  assert.equal(resolved.stop?.portName, 'Ti Top');
  assert.equal(model.resolveNextStop([]).stop, null);
  assert.equal(model.resolveNextStop([stops[0]]).stop, null);
});

test('MOB03-G0.8: formatVietnamDateTime uses Asia/Ho_Chi_Minh timezone and handles null', () => {
  assert.equal(model.formatVietnamDateTime(null), 'Chưa cập nhật');
  const formatted = model.formatVietnamDateTime('2026-12-22T03:00:00Z');
  assert.match(formatted, /10:00/);
  assert.match(formatted, /22\/12\/2026/);
});

test('MOB03-F03: classifyEntitlement distinguishes active, upcoming, expired, revoked, and scheduled', () => {
  const now = Date.parse('2026-12-22T12:00:00Z');
  const base = {
    entitlementId: 'e1',
    cruiseOfferingId: OFFERING_A,
    benefitCategory: 'ONBOARD_SERVICE',
    offeringName: 'Buffet',
    description: null,
    entitlementSource: 'PACKAGE',
    status: 'ACTIVE',
    validFrom: '2026-12-22T00:00:00Z',
    validTo: '2026-12-23T00:00:00Z',
    locationSummary: null,
    deckCode: null,
    modelAreaId: null,
    usageConditions: null,
    entitlementState: 'ACTIVE',
    currentlyScheduled: false,
    scheduledWindows: [],
  };

  assert.equal(model.classifyEntitlement(base, now).key, 'ACTIVE_NOW');
  assert.equal(model.classifyEntitlement({ ...base, validFrom: '2026-12-25T00:00:00Z', validTo: '2026-12-26T00:00:00Z' }, now).key, 'UPCOMING');
  assert.equal(model.classifyEntitlement({ ...base, validFrom: '2026-12-20T00:00:00Z', validTo: '2026-12-21T00:00:00Z' }, now).key, 'EXPIRED');
  assert.equal(model.classifyEntitlement({ ...base, status: 'REVOKED' }, now).key, 'REVOKED_OR_INACTIVE');
  assert.equal(model.classifyEntitlement({ ...base, status: 'PENDING', entitlementState: 'INFO', currentlyScheduled: true }, now).key, 'SCHEDULED_INFO');
});

test('MOB03-F04: menusForOffering joins strictly by cruiseOfferingId and labels CURRENT_INFORMATIONAL', () => {
  const menus = [
    { menuId: 'm1', cruiseOfferingId: OFFERING_A, offeringName: 'Same Name', menuName: 'Dinner', version: 2, locationSummary: null, menuProvenance: 'CURRENT_INFORMATIONAL', items: [] },
    { menuId: 'm2', cruiseOfferingId: OFFERING_B, offeringName: 'Same Name', menuName: 'Lunch', version: 1, locationSummary: null, menuProvenance: 'APPROVED_SNAPSHOT', items: [] },
  ];
  const joined = model.menusForOffering(menus, OFFERING_A);
  assert.equal(joined.length, 1);
  assert.equal(joined[0].menuId, 'm1');
  assert.match(model.menuProvenanceLabel('CURRENT_INFORMATIONAL'), /tham khảo hiện tại/);
});

test('MOB03-F02/F05: grouping and filtering use exact Backend benefitCategory values', () => {
  const items = [
    { entitlementId: '1', benefitCategory: 'ONBOARD_SERVICE', status: 'ACTIVE', entitlementState: 'HAS_ENTITLEMENT', currentlyScheduled: true },
    { entitlementId: '2', benefitCategory: 'ONBOARD_ACTIVITY', status: 'ACTIVE', entitlementState: 'HAS_ENTITLEMENT', currentlyScheduled: false },
    { entitlementId: '3', benefitCategory: 'SHORE_ACTIVITY', status: 'PENDING', entitlementState: 'HAS_ENTITLEMENT', currentlyScheduled: true },
    { entitlementId: '4', benefitCategory: 'SHIP_INCLUDED', status: 'ACTIVE', entitlementState: 'HAS_ENTITLEMENT', currentlyScheduled: false },
  ];
  assert.equal(model.groupEntitlementKey(items[0]), 'ONBOARD_SERVICE');
  assert.equal(model.groupEntitlementKey(items[1]), 'ONBOARD_ACTIVITY');
  assert.equal(model.groupEntitlementKey(items[2]), 'SHORE_ACTIVITY');
  assert.equal(model.groupEntitlementKey(items[3]), 'SHIP_INCLUDED');
  assert.equal(model.filterEntitlements(items, 'ACTIVITY').length, 2);
  assert.equal(model.filterEntitlements(items, 'SERVICE').length, 2);
  assert.equal(model.filterEntitlements(items, 'SCHEDULED').length, 2);
});

test('MOB03-F07: all 9 Backend syncCompleteness states map to explicit Vietnamese copy', () => {
  const states = [
    'NOT_STARTED',
    'IN_PROGRESS_SYNC_INCOMPLETE',
    'COMPLETED_VOYAGE',
    'COMPLETED_NO_RECORDED_EVENTS',
    'SYNCHRONIZED_AND_CLOSED',
    'UNDER_RECONCILIATION',
    'COMPLETED_AWAITING_POS_SYNC',
    'COMPLETED_SYNC_STATUS_UNKNOWN',
    'NO_RECORDED_EVENTS_SYNC_UNKNOWN',
  ];
  for (const state of states) {
    const label = model.syncCompletenessLabel(state);
    assert.ok(label && label !== state, `missing Vietnamese label for ${state}`);
  }
});
