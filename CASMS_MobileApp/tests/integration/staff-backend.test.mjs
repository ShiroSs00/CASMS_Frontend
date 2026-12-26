/**
 * Clean Core Operations & POS Device read-only real-backend integration suite.
 * Uses the active Clean Core Operations and POS adapters (zero legacy /staff-pos
 * imports, zero production mutations). Requires explicit QA confirmation env vars.
 */
import assert from 'node:assert/strict';
import { before, test } from 'node:test';

import { loginQa, qaTransport, readQaConfig, verifyQaFixture, verifyQaReadiness } from './qa-environment.mjs';

const url = readQaConfig();
process.env.EXPO_PUBLIC_API_URL = url;

const { api } = await import('../../src/lib/api/index.ts');
const {
  listCruiseManifestPassengers,
  listOperationalCruises,
  resolveOperationalCapabilities,
} = await import('../../src/features/pos-clean-core/operations-api.ts');
const {
  listOperationalShips,
  listShipPosDevices,
} = await import('../../src/features/pos-clean-core/pos-provisioning-api.ts');
const { parseDeviceBootstrapPayload } = await import('../../src/features/pos-clean-core/device-credential-store.ts');
const { isUuid } = await import('../../src/features/auth/session-model.ts');

const staffTransport = qaTransport(url);
let staffRole = '';

before(async () => {
  await verifyQaReadiness(url);
  const me = await loginQa(staffTransport, 'STAFF');
  const loginRes = await staffTransport.request('/auth/login', {
    method: 'POST',
    authenticated: false,
    body: {
      username: process.env.CASMS_MOBILE_QA_STAFF_USERNAME?.trim(),
      password: process.env.CASMS_MOBILE_QA_STAFF_PASSWORD,
    },
  });
  api.setToken(loginRes.accessToken);
  await verifyQaFixture(async () => {
    assert.ok(isUuid(me.id ?? me.userId));
    staffRole = String(me.role ?? me.roles?.[0] ?? '').toUpperCase();
    const caps = resolveOperationalCapabilities(staffRole);
    assert.equal(caps.canAccessWorkspace, true, `Expected operational role, received ${staffRole}`);
  });
});

test('Clean Core Operations Manager / Staff reads assigned cruises and manifest via actual contract', async () => {
  const caps = resolveOperationalCapabilities(staffRole);
  const cruises = await listOperationalCruises();
  assert.ok(Array.isArray(cruises));

  if (caps.canCheckIn && cruises.length > 0) {
    const manifest = await listCruiseManifestPassengers(cruises[0].id);
    assert.ok(Array.isArray(manifest));
  }
});

test('Clean Core POS device provisioning read-only inventory matches ship/device contract', async () => {
  const caps = resolveOperationalCapabilities(staffRole);
  if (!caps.canProvisionDevice) return;

  const ships = await listOperationalShips();
  assert.ok(Array.isArray(ships));
  if (ships.length > 0) {
    const devices = await listShipPosDevices(ships[0].id);
    assert.ok(Array.isArray(devices));
  }
});

test('POS device bootstrap parser enforces strict v1 credential contract independently of human auth', () => {
  assert.throws(() => parseDeviceBootstrapPayload('{}'));
  assert.throws(() => parseDeviceBootstrapPayload('not-json'));
});
