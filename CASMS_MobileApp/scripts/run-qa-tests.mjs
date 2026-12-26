import { spawnSync } from 'node:child_process';
import { readQaConfig } from '../tests/integration/qa-environment.mjs';

const isPreflight = process.argv.includes('--preflight');

async function runPreflight() {
  const { installQaNodeHarness } = await import('../tests/integration/qa-environment.mjs');
  installQaNodeHarness();
  process.env.EXPO_PUBLIC_API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://fcraft.io.vn/api';

  const passengerApi = await import('../src/features/passenger-clean-core/passenger-clean-core-api.ts');
  const shipMapApi = await import('../src/features/passenger-clean-core/passenger-ship-map-api.ts');
  const opsApi = await import('../src/features/pos-clean-core/operations-api.ts');
  const posProvApi = await import('../src/features/pos-clean-core/pos-provisioning-api.ts');
  const devStore = await import('../src/features/pos-clean-core/device-credential-store.ts');
  const sessionStore = await import('../src/features/auth/session-store.ts');
  const sessionModel = await import('../src/features/auth/session-model.ts');

  const required = [
    ['passenger-clean-core-api.listMyBookings', passengerApi.listMyBookings],
    ['passenger-clean-core-api.getPassengerHome', passengerApi.getPassengerHome],
    ['passenger-clean-core-api.getPassengerProfile', passengerApi.getPassengerProfile],
    ['passenger-clean-core-api.listPassengerTrips', passengerApi.listPassengerTrips],
    ['passenger-clean-core-api.getPassengerTripDetail', passengerApi.getPassengerTripDetail],
    ['passenger-ship-map-api.getPassengerShipMap', shipMapApi.getPassengerShipMap],
    ['operations-api.listOperationalCruises', opsApi.listOperationalCruises],
    ['operations-api.listCruiseManifestPassengers', opsApi.listCruiseManifestPassengers],
    ['operations-api.resolveOperationalCapabilities', opsApi.resolveOperationalCapabilities],
    ['pos-provisioning-api.listOperationalShips', posProvApi.listOperationalShips],
    ['pos-provisioning-api.listShipPosDevices', posProvApi.listShipPosDevices],
    ['device-credential-store.parseDeviceBootstrapPayload', devStore.parseDeviceBootstrapPayload],
    ['session-store.authActions.login', sessionStore.authActions?.login],
    ['session-store.useAuth', sessionStore.useAuth],
    ['session-model.isUuid', sessionModel.isUuid],
  ];
  const missing = required.filter(([, fn]) => typeof fn !== 'function').map(([name]) => name);
  if (missing.length > 0) {
    console.error(`QA_PREFLIGHT_FAILED: Missing exports: ${missing.join(', ')}`);
    return 1;
  }
  console.log(`QA_PREFLIGHT_PASSED: Verified ${required.length} Clean Core QA adapter exports and Node harness wiring.`);
  return 0;
}

function runLiveQa() {
  try { readQaConfig(); } catch (error) {
    console.error(error.message);
    return 2;
  }
  const result = spawnSync(
    process.execPath,
    ['--import', './tests/register-typescript.mjs', '--test', '--test-concurrency=1', 'tests/integration/*.test.mjs'],
    { stdio: 'inherit' },
  );
  if (result.error) console.error('BLOCKED_BY_ENVIRONMENT: Không thể khởi động Node test runner.');
  return result.status ?? 1;
}

if (process.env.__CASMS_QA_PREFLIGHT_RUN === '1') {
  process.exitCode = await runPreflight();
} else if (isPreflight) {
  const result = spawnSync(
    process.execPath,
    ['--import', './tests/register-typescript.mjs', './scripts/run-qa-tests.mjs', '--preflight'],
    { stdio: 'inherit', env: { ...process.env, __CASMS_QA_PREFLIGHT_RUN: '1' } },
  );
  process.exitCode = result.status ?? 1;
} else {
  process.exitCode = runLiveQa();
}

export { runPreflight };
