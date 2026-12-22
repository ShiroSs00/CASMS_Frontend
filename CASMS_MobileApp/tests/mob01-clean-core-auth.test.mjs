import assert from 'node:assert/strict';
import test from 'node:test';

// Helper to craft a base64url-encoded JWT fixture for unit tests ONLY.
function makeJwt(payload) {
  const b64u = (obj) =>
    Buffer.from(JSON.stringify(obj), 'utf8')
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  return `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u(payload)}.fixture-sig`;
}

const PASSENGER_ID = '11111111-1111-4111-8111-111111111111';
const SECOND_ID = '22222222-2222-4222-8222-222222222222';
const SUPPLIER_ID = '33333333-3333-4333-8333-333333333333';

function validToken(sub = PASSENGER_ID, offsetSeconds = 900, iss = 'casms-be01a') {
  const nowSec = Math.floor(Date.now() / 1000);
  return makeJwt({ iss, sub, iat: nowSec, exp: nowSec + offsetSeconds, version: 1 });
}

test('AUTH-T01: accessToken-only login response and Clean Core identity build verified session', async () => {
  const model = await import('../src/features/auth/session-model.ts');
  const token = validToken(PASSENGER_ID, 900);
  const parsedToken = model.parseAccessTokenResponse({ accessToken: token });
  assert.equal(parsedToken, token);

  const identity = model.parseCleanCoreIdentity({
    id: PASSENGER_ID,
    username: 'passenger.demo',
    role: 'PASSENGER',
    supplierId: null,
  });
  assert.deepEqual(identity, {
    id: PASSENGER_ID,
    username: 'passenger.demo',
    role: 'PASSENGER',
    supplierId: null,
  });

  const now = Date.now();
  const session = model.buildVerifiedSession(parsedToken, identity, now, now);
  assert.equal(session.accessToken, token);
  assert.equal(session.user.id, PASSENGER_ID);
  assert.equal(session.user.role, 'PASSENGER');
  assert.deepEqual(session.user.roles, ['PASSENGER']);
  assert.equal(session.user.email, null);
  assert.equal(session.user.effectivePermissions, null);
  assert.ok(session.expiresAt > now);
});

test('AUTH-T02: invalid login response rejected', async () => {
  const model = await import('../src/features/auth/session-model.ts');
  assert.throws(() => model.parseAccessTokenResponse(null));
  assert.throws(() => model.parseAccessTokenResponse({}));
  assert.throws(() => model.parseAccessTokenResponse({ accessToken: '' }));
  assert.throws(() => model.parseAccessTokenResponse({ accessToken: 123 }));
  assert.throws(() => model.parseAccessTokenResponse([]));
});

test('AUTH-T03: missing or malformed JWT rejected', async () => {
  const model = await import('../src/features/auth/session-model.ts');
  assert.throws(() => model.decodeJwtPayload(''));
  assert.throws(() => model.decodeJwtPayload('not-a-jwt'));
  assert.throws(() => model.decodeJwtPayload('a.b'));
  assert.throws(() => model.decodeJwtPayload('a.!!!.c'));
  assert.throws(() => model.decodeJwtPayload('a.e30.c')); // {} missing sub/exp
});

test('AUTH-T04: expired JWT rejected in buildVerifiedSession and readSession', async () => {
  const model = await import('../src/features/auth/session-model.ts');
  const expired = validToken(PASSENGER_ID, -60);
  const identity = { id: PASSENGER_ID, username: 'p1', role: 'PASSENGER', supplierId: null };
  assert.throws(() => model.buildVerifiedSession(expired, identity));

  const stored = JSON.stringify({
    accessToken: expired,
    expiresAt: Date.now() + 60_000, // tampered future expiresAt must NOT override token exp
    signedInAt: Date.now() - 120_000,
    user: identity,
  });
  assert.equal(model.readSession(stored, false), null);
  const includeExpired = model.readSession(stored, true);
  assert.ok(includeExpired);
  assert.ok(includeExpired.expiresAt < Date.now());
});

test('AUTH-T05: invalid JWT subject rejected', async () => {
  const model = await import('../src/features/auth/session-model.ts');
  const token = makeJwt({ iss: 'casms-be01a', sub: 'not-a-uuid', exp: Math.floor(Date.now() / 1000) + 900 });
  assert.throws(() => model.decodeJwtPayload(token));
});

test('AUTH-T06: Identity.id mismatch with JWT sub rejected', async () => {
  const model = await import('../src/features/auth/session-model.ts');
  const token = validToken(PASSENGER_ID, 900);
  const wrongIdentity = { id: SECOND_ID, username: 'other', role: 'PASSENGER', supplierId: null };
  assert.throws(() => model.buildVerifiedSession(token, wrongIdentity));
});

test('AUTH-T07: unknown or legacy HumanRole rejected', async () => {
  const model = await import('../src/features/auth/session-model.ts');
  assert.throws(() => model.parseCleanCoreIdentity({ id: PASSENGER_ID, username: 'u', role: 'ONBOARD_STAFF', supplierId: null }));
  assert.throws(() => model.parseCleanCoreIdentity({ id: PASSENGER_ID, username: 'u', role: 'POS', supplierId: null }));
  assert.throws(() => model.parseCleanCoreIdentity({ id: PASSENGER_ID, username: 'u', role: 'SUPER_ADMIN', supplierId: null }));
});

test('AUTH-T08 & AUTH-T09: PASSENGER allowed; all other 8 HumanRoles blocked from legacy POS/Crew workspaces', async () => {
  const model = await import('../src/features/auth/session-model.ts');
  const nav = await import('../src/features/auth/workspace-navigation.ts');

  const passenger = { role: 'PASSENGER', roles: ['PASSENGER'], effectivePermissions: null };
  assert.equal(nav.isPassengerWorkspace(passenger), true);
  assert.equal(nav.workspaceDestination(passenger), '/home');

  for (const role of model.HUMAN_ROLES.filter(r => r !== 'PASSENGER')) {
    const user = { role, roles: [role], effectivePermissions: ['POS_ACCESS'] };
    assert.equal(nav.isPassengerWorkspace(user), false, `${role} must not enter passenger workspace`);
    assert.equal(nav.workspaceDestination(user), null, `${role} must not enter legacy POS/Crew workspace`);
  }

  // Legacy role strings must not grant access either.
  assert.equal(nav.workspaceDestination({ role: 'POS', roles: ['POS'] }), null);
  assert.equal(nav.workspaceDestination({ role: 'ONBOARD_STAFF', roles: ['ONBOARD_STAFF'] }), null);
});

test('AUTH-T10..T14: API client maps 401, 403, 429, 5xx, network failure and timeout distinctly', async () => {
  const { createApiClient, ApiError, resolveApiUrl } = await import('../src/lib/api/api-client.ts');

  assert.equal(resolveApiUrl('https://fcraft.io.vn'), 'https://fcraft.io.vn/api');
  assert.equal(resolveApiUrl('https://fcraft.io.vn/api/'), 'https://fcraft.io.vn/api');
  assert.throws(() => resolveApiUrl('http://fcraft.io.vn', true));

  const statusClient = (status, body = { status, error: 'Error' }) =>
    createApiClient({
      baseUrl: () => 'https://qa.example/api',
      fetch: async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
    });

  await assert.rejects(
    () => statusClient(401).request('/auth/login', { method: 'POST', authenticated: false }),
    (err) => err instanceof ApiError && err.status === 401,
  );
  await assert.rejects(
    () => statusClient(403).request('/auth/me'),
    (err) => err instanceof ApiError && err.status === 403,
  );
  await assert.rejects(
    () => statusClient(429).request('/auth/forgot-password', { method: 'POST', authenticated: false }),
    (err) => err instanceof ApiError && err.status === 429,
  );
  await assert.rejects(
    () => statusClient(503).request('/auth/me'),
    (err) => err instanceof ApiError && err.status === 503,
  );

  // Network error
  const netClient = createApiClient({
    baseUrl: () => 'https://qa.example/api',
    fetch: async () => { throw new TypeError('Network down'); },
  });
  await assert.rejects(
    () => netClient.request('/auth/me'),
    (err) => err instanceof ApiError && err.status === 0,
  );

  // Timeout
  const slowClient = createApiClient({
    baseUrl: () => 'https://qa.example/api',
    timeoutMs: 25,
    fetch: (_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    }),
  });
  await assert.rejects(
    () => slowClient.request('/auth/me'),
    (err) => err instanceof ApiError && err.status === 0 && err.message.includes('quá thời gian'),
  );
});

test('AUTH-T25 & AUTH-T34: stale 401 does not trigger logout and public calls omit bearer token; no X-POS-Session on /auth/*', async () => {
  const { createApiClient } = await import('../src/lib/api/api-client.ts');
  let unauthorizedCount = 0;
  let seenAuthHeader = 'UNSET';
  let releaseOld;
  const oldResponse = new Promise(resolve => { releaseOld = resolve; });

  const client = createApiClient({
    baseUrl: () => 'https://qa.example/api',
    fetch: async (url, init) => {
      if (String(url).endsWith('/auth/login')) {
        seenAuthHeader = init?.headers?.Authorization;
        return new Response(JSON.stringify({ accessToken: validToken() }), { status: 200 });
      }
      return oldResponse;
    },
  });
  client.onUnauthorized(() => { unauthorizedCount++; });
  client.setToken('old-token');
  const stalePromise = client.request('/auth/me');

  // Switch account token before old 401 resolves.
  client.setToken('new-token');
  await client.request('/auth/login', { method: 'POST', authenticated: false });
  assert.equal(seenAuthHeader, undefined);

  releaseOld(new Response(JSON.stringify({ status: 401 }), { status: 401 }));
  await assert.rejects(() => stalePromise);
  assert.equal(unauthorizedCount, 0);

  // Reject X-POS-Session on /auth/*
  await assert.rejects(() => client.request('/auth/me', { posSession: 'legacy-session' }));
});

test('AUTH-T29: protected deep-link isolation blocks non-passenger routes', async () => {
  const nav = await import('../src/features/auth/workspace-navigation.ts');
  assert.equal(nav.workspaceLink('/staff-pos'), undefined);
  assert.equal(nav.workspaceLink('/crew'), undefined);
  assert.equal(nav.workspaceLink('/home'), '/home');
  const supplier = { role: 'SUPPLIER', roles: ['SUPPLIER'], effectivePermissions: null };
  assert.equal(nav.landingLink(supplier, '/home'), null);
  assert.equal(nav.landingLink(supplier, '/staff-pos'), null);
});

test('AUTH-T31..T33: password recovery contracts accept generic response and 204 reset', async () => {
  const recovery = await import('../src/features/auth/password-recovery.ts');
  const parsed = recovery.parseRecoveryResponse({
    accepted: true,
    message: 'Nếu số điện thoại tồn tại, yêu cầu đã được tiếp nhận.',
  });
  assert.equal(parsed.accepted, true);
  assert.match(parsed.message, /Nếu số điện thoại/);

  assert.throws(() => recovery.parseRecoveryResponse({ ok: true }));
  assert.equal(recovery.validatePhone(''), 'Vui lòng nhập số điện thoại.');
  assert.equal(recovery.validatePhone('0901234567'), undefined);
  assert.equal(recovery.validateResetPassword('123456', 'StrongPass1', 'Different').confirmPassword, 'Mật khẩu xác nhận không khớp.');
  assert.equal(recovery.validateResetPassword('123456', 'StrongPass1', 'StrongPass1').confirmPassword, undefined);
});

test('AUTH-T22 & AUTH-T34: outgoingRevocation does not invoke /auth/logout', async () => {
  const { outgoingRevocation } = await import('../src/features/auth/session-revocation.ts');
  const revoke = outgoingRevocation('https://qa.example/api', 'tok');
  const result = await revoke();
  assert.equal(result, 'not-requested');
});

test('AUTH-T01 supplier identity preserves supplierId UUID', async () => {
  const model = await import('../src/features/auth/session-model.ts');
  const identity = model.parseCleanCoreIdentity({
    id: SECOND_ID,
    username: 'supplier.demo',
    role: 'SUPPLIER',
    supplierId: SUPPLIER_ID,
  });
  assert.equal(identity.supplierId, SUPPLIER_ID);
});
