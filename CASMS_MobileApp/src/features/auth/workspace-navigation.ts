import type { Href } from 'expo-router';
import type { HumanRole } from './session-model';

const CLEAN_CORE_ROLE_LABELS: Record<string, string> = {
  PASSENGER: 'Hành khách',
  ADMIN: 'Quản trị hệ thống',
  SHIP_MANAGER: 'Quản lý tàu',
  CRUISE_MANAGER: 'Quản lý chuyến đi',
  OPERATIONS_MANAGER: 'Quản lý vận hành',
  ACTIVITY_SERVICE_MANAGER: 'Quản lý dịch vụ & hoạt động',
  STAFF_MANAGER: 'Quản lý nhân sự',
  FINANCE_OFFICER: 'Kế toán & tài chính',
  SUPPLIER: 'Đối tác cung cấp',
};

export function workspaceRoleLabel(role: string | readonly string[] | undefined | null): string {
  const first = Array.isArray(role) ? role[0] : role;
  if (!first || typeof first !== 'string') return 'Chưa xác định';
  return CLEAN_CORE_ROLE_LABELS[first] ?? first;
}

export type WorkspaceUserLike = {
  role?: HumanRole | string;
  roles: readonly string[];
  effectivePermissions?: readonly string[] | null;
};

export function isPassengerWorkspace(user: WorkspaceUserLike | undefined) {
  if (!user) return false;
  if (user.role !== undefined) return user.role === 'PASSENGER';
  return user.roles.length === 1 && user.roles[0] === 'PASSENGER';
}

/**
 * Clean Core MOB-01 workspace destination:
 * - PASSENGER -> '/home' (foundation gated safely until MOB-02).
 * - All other 8 HumanRoles -> null (no legacy POS/Crew workspace access;
 *   operational attendance moves to MOB-05, POS is device-credential authenticated).
 */
export function workspaceDestination(user: WorkspaceUserLike | undefined): Href | null {
  if (!user) return null;
  if (isPassengerWorkspace(user)) return '/home';
  return null;
}

const passengerRoutes = new Set([
  '/home', '/account', '/itinerary', '/services',
  '/ship-explorer', '/select-voyage', '/passenger-services', '/passenger-activities',
  '/passenger-packages', '/passenger-qr', '/check-in', '/passenger-bookings',
]);
const routesWithBooking = [
  '/check-in', '/passenger-services', '/passenger-activities', '/passenger-packages', '/passenger-qr', '/ship-explorer',
] as const;
const bookingIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const bookingDetailPathPattern = /^\/passenger-bookings\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;

function normalizeBookingIdParam(bookingId: unknown): string | undefined {
  const raw = Array.isArray(bookingId) ? bookingId[0] : bookingId;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return bookingIdPattern.test(trimmed) ? trimmed : undefined;
}

export function passengerPackagesLink(bookingId?: unknown): Href {
  const validBookingId = normalizeBookingIdParam(bookingId);
  return validBookingId
    ? { pathname: '/passenger-packages', params: { bookingId: validBookingId } }
    : '/passenger-packages';
}

export function shipExplorerLink(input?: {
  bookingId?: unknown;
  deckCode?: string | null;
  areaId?: string | null;
}): Href {
  const validBookingId = normalizeBookingIdParam(input?.bookingId);
  const deckCode = typeof input?.deckCode === 'string' && input.deckCode.trim() ? input.deckCode.trim() : undefined;
  const areaId = typeof input?.areaId === 'string' && input.areaId.trim() ? input.areaId.trim() : undefined;
  if (!validBookingId && !deckCode && !areaId) return '/ship-explorer';
  return {
    pathname: '/ship-explorer',
    params: {
      ...(validBookingId ? { bookingId: validBookingId } : {}),
      ...(deckCode ? { deckCode } : {}),
      ...(areaId ? { areaId } : {}),
    },
  };
}

export function workspaceLink(path: unknown, bookingId?: unknown): Href | undefined {
  if (typeof path !== 'string') return;
  const detailMatch = bookingDetailPathPattern.exec(path);
  if (detailMatch) {
    return { pathname: '/passenger-bookings/[bookingId]', params: { bookingId: detailMatch[1] } };
  }
  if (passengerRoutes.has(path)) {
    const route = routesWithBooking.find(value => value === path);
    const validBookingId = normalizeBookingIdParam(bookingId);
    if (route && validBookingId) {
      return { pathname: route, params: { bookingId: validBookingId } };
    }
    return path as Href;
  }
}

export function loginLink(status: string, path: string, bookingId?: unknown): Href {
  const target = workspaceLink(path, bookingId);
  const validBookingId = normalizeBookingIdParam(bookingId);
  return {
    pathname: '/login',
    params: {
      state: status === 'expired' ? 'expired' : 'default',
      ...(target && status === 'anonymous'
        ? {
            returnTo: path,
            ...(routesWithBooking.some(value => value === path) && validBookingId
              ? { bookingId: validBookingId }
              : {}),
          }
        : {}),
    },
  };
}

export function landingLink(user: WorkspaceUserLike | undefined, path?: unknown, bookingId?: unknown): Href | null {
  const destination = workspaceDestination(user);
  const target = workspaceLink(path, bookingId);
  if (
    destination === '/home'
    && target
    && typeof path === 'string'
    && (passengerRoutes.has(path) || bookingDetailPathPattern.test(path))
  ) {
    return target;
  }
  return destination;
}
