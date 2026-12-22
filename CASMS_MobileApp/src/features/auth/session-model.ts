export const HUMAN_ROLES = [
  'ADMIN',
  'CRUISE_MANAGER',
  'OPERATIONS_MANAGER',
  'ACTIVITY_SERVICE_MANAGER',
  'SHIP_MANAGER',
  'STAFF_MANAGER',
  'FINANCE_OFFICER',
  'SUPPLIER',
  'PASSENGER',
] as const;

export type HumanRole = (typeof HUMAN_ROLES)[number];

const HUMAN_ROLE_SET = new Set<string>(HUMAN_ROLES);
const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const EXPECTED_ISSUER = 'casms-be01a';

export type AccessTokenDto = {
  accessToken: string;
};

export type CleanCoreIdentity = {
  id: string;
  username: string;
  role: HumanRole;
  supplierId: string | null;
};

export type JwtClaims = {
  iss?: string;
  sub: string;
  iat?: number;
  exp: number;
  version?: number;
};

/**
 * Verified Clean Core session.
 * `roles` is a strictly derived read-only compatibility array containing ONLY `[role]`
 * for existing UI consumers pending MOB-02..MOB-07 migration. Never grants extra authority.
 */
export type Session = {
  accessToken: string;
  expiresAt: number;
  signedInAt: number;
  user: {
    id: string;
    username: string;
    role: HumanRole;
    supplierId: string | null;
    email: null;
    roles: [HumanRole];
    effectivePermissions: null;
  };
};

export function isHumanRole(value: unknown): value is HumanRole {
  return typeof value === 'string' && HUMAN_ROLE_SET.has(value);
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

function decodeBase64Url(segment: string): string {
  if (!segment || !/^[A-Za-z0-9\-_]+$/.test(segment)) {
    throw new Error('Phiên đăng nhập không hợp lệ.');
  }
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padding = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const base64 = normalized + padding;

  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let output = '';
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < base64.length; i++) {
    const char = base64[i];
    if (char === '=') break;
    const value = alphabet.indexOf(char);
    if (value === -1) throw new Error('Phiên đăng nhập không hợp lệ.');
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      output += String.fromCharCode((buffer >> bits) & 0xff);
    }
  }
  // Decode UTF-8 byte sequence safely without relying on Node Buffer or DOM atob.
  const percentEncoded = output
    .split('')
    .map(ch => '%' + ch.charCodeAt(0).toString(16).padStart(2, '0'))
    .join('');
  return decodeURIComponent(percentEncoded);
}

/**
 * Decode JWT payload strictly for local timing and subject consistency checks.
 * NEVER treat decoded claims as verified server authorization.
 */
export function decodeJwtPayload(token: string): JwtClaims {
  if (typeof token !== 'string' || !token) {
    throw new Error('Phiên đăng nhập không hợp lệ.');
  }
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new Error('Phiên đăng nhập không hợp lệ.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeBase64Url(parts[1]));
  } catch {
    throw new Error('Phiên đăng nhập không hợp lệ.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Phiên đăng nhập không hợp lệ.');
  }
  const record = parsed as Record<string, unknown>;
  if (!isUuid(record.sub)) {
    throw new Error('Phiên đăng nhập không hợp lệ.');
  }
  if (typeof record.exp !== 'number' || !Number.isFinite(record.exp) || record.exp <= 0) {
    throw new Error('Phiên đăng nhập không hợp lệ.');
  }
  if (record.iss !== undefined && record.iss !== EXPECTED_ISSUER) {
    throw new Error('Phiên đăng nhập không hợp lệ.');
  }
  if (record.iat !== undefined && (typeof record.iat !== 'number' || !Number.isFinite(record.iat))) {
    throw new Error('Phiên đăng nhập không hợp lệ.');
  }
  if (record.version !== undefined && (typeof record.version !== 'number' || !Number.isInteger(record.version) || record.version < 0)) {
    throw new Error('Phiên đăng nhập không hợp lệ.');
  }
  return {
    iss: typeof record.iss === 'string' ? record.iss : undefined,
    sub: record.sub,
    iat: typeof record.iat === 'number' ? record.iat : undefined,
    exp: record.exp,
    version: typeof record.version === 'number' ? record.version : undefined,
  };
}

export function parseAccessTokenResponse(dto: unknown): string {
  if (!dto || typeof dto !== 'object' || Array.isArray(dto)) {
    throw new Error('Phản hồi đăng nhập không hợp lệ.');
  }
  const record = dto as Record<string, unknown>;
  if (typeof record.accessToken !== 'string' || !record.accessToken.trim()) {
    throw new Error('Phản hồi đăng nhập không hợp lệ.');
  }
  return record.accessToken;
}

export function parseCleanCoreIdentity(dto: unknown): CleanCoreIdentity {
  if (!dto || typeof dto !== 'object' || Array.isArray(dto)) {
    throw new Error('Thông tin tài khoản từ máy chủ không hợp lệ.');
  }
  const record = dto as Record<string, unknown>;
  if (!isUuid(record.id)) {
    throw new Error('Thông tin tài khoản từ máy chủ không hợp lệ.');
  }
  if (typeof record.username !== 'string' || !record.username.trim()) {
    throw new Error('Thông tin tài khoản từ máy chủ không hợp lệ.');
  }
  if (!isHumanRole(record.role)) {
    throw new Error('Vai trò tài khoản không được hỗ trợ.');
  }
  const supplierId = record.supplierId === undefined || record.supplierId === null
    ? null
    : isUuid(record.supplierId)
      ? record.supplierId
      : (() => { throw new Error('Thông tin tài khoản từ máy chủ không hợp lệ.'); })();

  return {
    id: record.id,
    username: record.username,
    role: record.role,
    supplierId,
  };
}

export function buildVerifiedSession(
  accessToken: string,
  identity: CleanCoreIdentity,
  now = Date.now(),
  signedInAt = now,
): Session {
  const claims = decodeJwtPayload(accessToken);
  if (claims.sub.toLowerCase() !== identity.id.toLowerCase()) {
    throw new Error('Phiên đăng nhập không khớp với tài khoản đã xác minh.');
  }
  const expiresAt = claims.exp * 1000;
  if (!Number.isFinite(expiresAt) || expiresAt <= now) {
    throw new Error('Phiên đăng nhập đã hết hạn.');
  }
  return {
    accessToken,
    expiresAt,
    signedInAt,
    user: {
      id: identity.id,
      username: identity.username,
      role: identity.role,
      supplierId: identity.supplierId,
      email: null,
      roles: [identity.role],
      effectivePermissions: null,
    },
  };
}

export function readSession(raw: string | null, includeExpired = false): Session | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.accessToken !== 'string' || !record.accessToken) return null;
  if (typeof record.expiresAt !== 'number' || !Number.isFinite(record.expiresAt)) return null;
  if (!record.user || typeof record.user !== 'object' || Array.isArray(record.user)) return null;

  let claims: JwtClaims;
  let identity: CleanCoreIdentity;
  try {
    claims = decodeJwtPayload(record.accessToken);
    identity = parseCleanCoreIdentity(record.user);
  } catch {
    return null;
  }
  if (claims.sub.toLowerCase() !== identity.id.toLowerCase()) return null;

  // Always trust the token's own exp claim as the upper bound.
  const tokenExpiresAt = claims.exp * 1000;
  const expiresAt = Math.min(record.expiresAt, tokenExpiresAt);
  const signedInAt = typeof record.signedInAt === 'number' && Number.isFinite(record.signedInAt)
    ? record.signedInAt
    : expiresAt;

  if (!includeExpired && expiresAt <= Date.now()) return null;

  return {
    accessToken: record.accessToken,
    expiresAt,
    signedInAt,
    user: {
      id: identity.id,
      username: identity.username,
      role: identity.role,
      supplierId: identity.supplierId,
      email: null,
      roles: [identity.role],
      effectivePermissions: null,
    },
  };
}

export function readPermissions(value: unknown): string[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || !value.every(item => typeof item === 'string')) {
    throw new Error('Danh sách quyền không hợp lệ.');
  }
  return [...new Set(value)];
}
