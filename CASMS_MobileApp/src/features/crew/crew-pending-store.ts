import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { z } from 'zod';

import { ApiError } from '@/lib/api';

import {
  crewUuid,
  type CrewAttendanceAction,
  type CrewParticipationStatus,
  type TourGroupPassengerAssignmentStatus,
} from './crew-contracts';

const STORAGE_KEY = 'ocevie.crew.pending.v1';
const STORAGE_OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

const tourStatusSchema = z.enum(['ASSIGNED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED']);
const activityActionSchema = z.enum(['check-in', 'checkout', 'complete', 'no-show']);
const activityStatusSchema = z.enum([
  'REGISTERED',
  'CHECKED_IN',
  'IN_PROGRESS',
  'COMPLETED',
  'NO_SHOW',
  'CANCELLED',
]);

const pendingTourSchema = z.object({
  backend: z.string().min(1),
  owner: crewUuid,
  tourGroupId: crewUuid,
  shoreExcursionId: crewUuid,
  tourGroupPassengerId: crewUuid,
  passengerId: crewUuid,
  action: z.enum(['departure', 'return']),
  expectedStatus: tourStatusSchema,
  createdAt: z.number().int().positive(),
});

const pendingActivitySchema = z.object({
  backend: z.string().min(1),
  owner: crewUuid,
  activityId: crewUuid,
  registrationId: crewUuid,
  participationId: crewUuid,
  bookingPassengerId: crewUuid,
  action: activityActionSchema,
  expectedStatus: activityStatusSchema,
  createdAt: z.number().int().positive(),
});

const persistedEnvelopeSchema = z.object({
  version: z.literal(1),
  tour: z.record(z.string(), pendingTourSchema),
  activity: z.record(z.string(), pendingActivitySchema),
});

export type PendingTourAttendance = {
  backend: string;
  owner: string;
  tourGroupId: string;
  shoreExcursionId: string;
  tourGroupPassengerId: string;
  passengerId: string;
  action: 'departure' | 'return';
  expectedStatus: TourGroupPassengerAssignmentStatus;
  createdAt: number;
};

export type PendingActivityAttendance = {
  backend: string;
  owner: string;
  activityId: string;
  registrationId: string;
  participationId: string;
  bookingPassengerId: string;
  action: CrewAttendanceAction;
  expectedStatus: CrewParticipationStatus;
  createdAt: number;
};

export type CrewJournalHydrationStatus = 'idle' | 'hydrating' | 'ready' | 'failed' | 'corrupted';

type StoreSnapshot = {
  hydratedOwnerKey: string | null;
  hydrationStatus: CrewJournalHydrationStatus;
  corrupted: boolean;
  tour: Record<string, PendingTourAttendance>;
  activity: Record<string, PendingActivityAttendance>;
};

type PersistedEnvelope = z.infer<typeof persistedEnvelopeSchema>;

// Web fallback remains strictly in-memory for the active runtime session, isolated per (backend, owner).
let webEnvelope: PersistedEnvelope = { version: 1, tour: {}, activity: {} };

let state: StoreSnapshot = {
  hydratedOwnerKey: null,
  hydrationStatus: 'idle',
  corrupted: false,
  tour: {},
  activity: {},
};
let activeScopeKey: string | null = null;
let activeHydrationToken = 0;

const listeners = new Set<() => void>();
let storageQueue: Promise<unknown> = Promise.resolve();

function ownerScopeKey(backend: string, owner: string): string {
  return `${backend}:${owner.toLowerCase()}`;
}

function tourEntryKey(backend: string, owner: string, tourGroupPassengerId: string): string {
  return `${ownerScopeKey(backend, owner)}:${tourGroupPassengerId.toLowerCase()}`;
}

function activityEntryKey(backend: string, owner: string, participationId: string): string {
  return `${ownerScopeKey(backend, owner)}:${participationId.toLowerCase()}`;
}

function sameTourEntry(a: PendingTourAttendance, b: PendingTourAttendance): boolean {
  return (
    a.backend === b.backend &&
    a.owner.toLowerCase() === b.owner.toLowerCase() &&
    a.tourGroupId.toLowerCase() === b.tourGroupId.toLowerCase() &&
    a.shoreExcursionId.toLowerCase() === b.shoreExcursionId.toLowerCase() &&
    a.tourGroupPassengerId.toLowerCase() === b.tourGroupPassengerId.toLowerCase() &&
    a.passengerId.toLowerCase() === b.passengerId.toLowerCase() &&
    a.action === b.action &&
    a.expectedStatus === b.expectedStatus &&
    a.createdAt === b.createdAt
  );
}

function sameActivityEntry(a: PendingActivityAttendance, b: PendingActivityAttendance): boolean {
  return (
    a.backend === b.backend &&
    a.owner.toLowerCase() === b.owner.toLowerCase() &&
    a.activityId.toLowerCase() === b.activityId.toLowerCase() &&
    a.registrationId.toLowerCase() === b.registrationId.toLowerCase() &&
    a.participationId.toLowerCase() === b.participationId.toLowerCase() &&
    a.bookingPassengerId.toLowerCase() === b.bookingPassengerId.toLowerCase() &&
    a.action === b.action &&
    a.expectedStatus === b.expectedStatus &&
    a.createdAt === b.createdAt
  );
}

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): StoreSnapshot {
  return state;
}

function serializeStorage<T>(work: () => Promise<T>): Promise<T> {
  const next = storageQueue.catch(() => {}).then(work);
  storageQueue = next;
  return next;
}

async function readEnvelope(): Promise<
  | { kind: 'ok'; data: PersistedEnvelope }
  | { kind: 'empty' }
  | { kind: 'corrupted' }
  | { kind: 'failed' }
> {
  if (Platform.OS === 'web') {
    const hasEntries =
      Object.keys(webEnvelope.tour).length > 0 || Object.keys(webEnvelope.activity).length > 0;
    return hasEntries ? { kind: 'ok', data: webEnvelope } : { kind: 'empty' };
  }
  let raw: string | null;
  try {
    raw = await SecureStore.getItemAsync(STORAGE_KEY);
  } catch {
    return { kind: 'failed' };
  }
  if (!raw) return { kind: 'empty' };
  try {
    const parsed = persistedEnvelopeSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return { kind: 'corrupted' };
    return { kind: 'ok', data: parsed.data };
  } catch {
    return { kind: 'corrupted' };
  }
}

async function writeEnvelope(data: PersistedEnvelope): Promise<void> {
  const validated = persistedEnvelopeSchema.parse(data);
  if (Platform.OS === 'web') {
    webEnvelope = validated;
    return;
  }
  const hasEntries =
    Object.keys(validated.tour).length > 0 || Object.keys(validated.activity).length > 0;
  if (!hasEntries) {
    await SecureStore.deleteItemAsync(STORAGE_KEY);
    return;
  }
  await SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(validated), STORAGE_OPTIONS);
}

function filterEnvelopeForOwner(
  data: PersistedEnvelope,
  backend: string,
  owner: string,
): {
  tour: Record<string, PendingTourAttendance>;
  activity: Record<string, PendingActivityAttendance>;
} {
  const targetOwner = owner.toLowerCase();
  const tour: Record<string, PendingTourAttendance> = {};
  for (const [k, v] of Object.entries(data.tour)) {
    if (v.backend === backend && v.owner.toLowerCase() === targetOwner) {
      tour[k] = v;
    }
  }
  const activity: Record<string, PendingActivityAttendance> = {};
  for (const [k, v] of Object.entries(data.activity)) {
    if (v.backend === backend && v.owner.toLowerCase() === targetOwner) {
      activity[k] = v;
    }
  }
  return { tour, activity };
}

/**
 * Hydrate persisted Crew attendance recovery journals for the verified (backend, owner) scope.
 * Stale hydration callbacks cannot publish into a replacement employee scope.
 * On web, storage remains memory-only for the active runtime session.
 */
export function hydrateCrewPendingStore(backend: string, owner: string): Promise<void> {
  const scope = ownerScopeKey(backend, owner);
  activeScopeKey = scope;
  const token = ++activeHydrationToken;
  state = {
    hydratedOwnerKey: null,
    hydrationStatus: 'hydrating',
    corrupted: false,
    tour: {},
    activity: {},
  };
  emit();

  return serializeStorage(async () => {
    const read = await readEnvelope();
    if (token !== activeHydrationToken || activeScopeKey !== scope) {
      return;
    }
    if (read.kind === 'failed') {
      state = {
        hydratedOwnerKey: scope,
        hydrationStatus: 'failed',
        corrupted: true,
        tour: {},
        activity: {},
      };
      emit();
      return;
    }
    if (read.kind === 'corrupted') {
      state = {
        hydratedOwnerKey: scope,
        hydrationStatus: 'corrupted',
        corrupted: true,
        tour: {},
        activity: {},
      };
      emit();
      return;
    }
    if (read.kind === 'empty') {
      state = {
        hydratedOwnerKey: scope,
        hydrationStatus: 'ready',
        corrupted: false,
        tour: {},
        activity: {},
      };
      emit();
      return;
    }
    const scoped = filterEnvelopeForOwner(read.data, backend, owner);
    state = {
      hydratedOwnerKey: scope,
      hydrationStatus: 'ready',
      corrupted: false,
      tour: scoped.tour,
      activity: scoped.activity,
    };
    emit();
  });
}

/**
 * Clear in-memory protected view when Crew workspace unmounts or switches user,
 * WITHOUT deleting unresolved durable journals stored in native SecureStore (or web runtime store).
 */
export function clearCrewPendingMemory(): void {
  activeHydrationToken += 1;
  activeScopeKey = null;
  if (
    state.hydratedOwnerKey === null &&
    state.hydrationStatus === 'idle' &&
    !state.corrupted &&
    Object.keys(state.tour).length === 0 &&
    Object.keys(state.activity).length === 0
  ) {
    return;
  }
  state = {
    hydratedOwnerKey: null,
    hydrationStatus: 'idle',
    corrupted: false,
    tour: {},
    activity: {},
  };
  emit();
}

export function setPendingTourAttendance(entry: PendingTourAttendance): Promise<void> {
  const validated = pendingTourSchema.parse(entry);
  const scope = ownerScopeKey(validated.backend, validated.owner);
  const key = tourEntryKey(validated.backend, validated.owner, validated.tourGroupPassengerId);
  return serializeStorage(async () => {
    const read = await readEnvelope();
    if (read.kind === 'failed' || read.kind === 'corrupted') {
      if (activeScopeKey === scope) {
        state = {
          ...state,
          hydratedOwnerKey: scope,
          hydrationStatus: read.kind,
          corrupted: true,
        };
        emit();
      }
      throw new ApiError(
        read.kind === 'failed'
          ? 'Không thể đọc hồ sơ chờ đối soát trên thiết bị. Vui lòng thử lại hoặc liên hệ quản lý.'
          : 'Hồ sơ chờ đối soát trên thiết bị bị lỗi định dạng. Vui lòng liên hệ quản lý trước khi thao tác tiếp.',
        409,
        read.kind === 'failed' ? 'CREW_JOURNAL_UNAVAILABLE' : 'CREW_JOURNAL_CORRUPTED',
      );
    }

    if (read.kind === 'ok' && read.data.tour[key]) {
      if (activeScopeKey === scope) {
        const scoped = filterEnvelopeForOwner(read.data, validated.backend, validated.owner);
        state = {
          hydratedOwnerKey: scope,
          hydrationStatus: 'ready',
          corrupted: false,
          tour: scoped.tour,
          activity: scoped.activity,
        };
        emit();
      }
      throw new ApiError(
        'Hồ sơ hành khách này đang có thao tác chờ đối soát. Hãy đối soát trạng thái trước khi thao tác tiếp.',
        409,
        'CREW_JOURNAL_EXISTS',
      );
    }

    const nextEnvelope: PersistedEnvelope =
      read.kind === 'ok'
        ? {
            version: 1,
            tour: { ...read.data.tour, [key]: validated },
            activity: { ...read.data.activity },
          }
        : { version: 1, tour: { [key]: validated }, activity: {} };

    try {
      await writeEnvelope(nextEnvelope);
    } catch {
      throw new ApiError(
        'Không lưu được hồ sơ chờ đối soát trên thiết bị. Chưa gửi thao tác điểm danh.',
        409,
        'CREW_JOURNAL_WRITE_FAILED',
      );
    }

    if (activeScopeKey === scope) {
      state = {
        ...state,
        hydratedOwnerKey: scope,
        hydrationStatus: 'ready',
        corrupted: false,
        tour: { ...state.tour, [key]: validated },
      };
      emit();
    }
  });
}

export function clearPendingTourAttendance(expected: PendingTourAttendance): Promise<void> {
  const scope = ownerScopeKey(expected.backend, expected.owner);
  const key = tourEntryKey(expected.backend, expected.owner, expected.tourGroupPassengerId);
  return serializeStorage(async () => {
    const read = await readEnvelope();
    if (read.kind !== 'ok') return;
    const existing = read.data.tour[key];
    if (!existing || !sameTourEntry(existing, expected)) return;

    const nextTour = { ...read.data.tour };
    delete nextTour[key];
    await writeEnvelope({
      version: 1,
      tour: nextTour,
      activity: { ...read.data.activity },
    });

    if (activeScopeKey === scope && state.tour[key] && sameTourEntry(state.tour[key], expected)) {
      const nextStateTour = { ...state.tour };
      delete nextStateTour[key];
      state = { ...state, tour: nextStateTour };
      emit();
    }
  });
}

export function setPendingActivityAttendance(entry: PendingActivityAttendance): Promise<void> {
  const validated = pendingActivitySchema.parse(entry);
  const scope = ownerScopeKey(validated.backend, validated.owner);
  const key = activityEntryKey(validated.backend, validated.owner, validated.participationId);
  return serializeStorage(async () => {
    const read = await readEnvelope();
    if (read.kind === 'failed' || read.kind === 'corrupted') {
      if (activeScopeKey === scope) {
        state = {
          ...state,
          hydratedOwnerKey: scope,
          hydrationStatus: read.kind,
          corrupted: true,
        };
        emit();
      }
      throw new ApiError(
        read.kind === 'failed'
          ? 'Không thể đọc hồ sơ chờ đối soát trên thiết bị. Vui lòng thử lại hoặc liên hệ quản lý.'
          : 'Hồ sơ chờ đối soát trên thiết bị bị lỗi định dạng. Vui lòng liên hệ quản lý trước khi thao tác tiếp.',
        409,
        read.kind === 'failed' ? 'CREW_JOURNAL_UNAVAILABLE' : 'CREW_JOURNAL_CORRUPTED',
      );
    }

    if (read.kind === 'ok' && read.data.activity[key]) {
      if (activeScopeKey === scope) {
        const scoped = filterEnvelopeForOwner(read.data, validated.backend, validated.owner);
        state = {
          hydratedOwnerKey: scope,
          hydrationStatus: 'ready',
          corrupted: false,
          tour: scoped.tour,
          activity: scoped.activity,
        };
        emit();
      }
      throw new ApiError(
        'Lượt tham gia này đang có thao tác chờ đối soát. Hãy đối soát trạng thái trước khi thao tác tiếp.',
        409,
        'CREW_JOURNAL_EXISTS',
      );
    }

    const nextEnvelope: PersistedEnvelope =
      read.kind === 'ok'
        ? {
            version: 1,
            tour: { ...read.data.tour },
            activity: { ...read.data.activity, [key]: validated },
          }
        : { version: 1, tour: {}, activity: { [key]: validated } };

    try {
      await writeEnvelope(nextEnvelope);
    } catch {
      throw new ApiError(
        'Không lưu được hồ sơ chờ đối soát trên thiết bị. Chưa gửi thao tác điểm danh.',
        409,
        'CREW_JOURNAL_WRITE_FAILED',
      );
    }

    if (activeScopeKey === scope) {
      state = {
        ...state,
        hydratedOwnerKey: scope,
        hydrationStatus: 'ready',
        corrupted: false,
        activity: { ...state.activity, [key]: validated },
      };
      emit();
    }
  });
}

export function clearPendingActivityAttendance(expected: PendingActivityAttendance): Promise<void> {
  const scope = ownerScopeKey(expected.backend, expected.owner);
  const key = activityEntryKey(expected.backend, expected.owner, expected.participationId);
  return serializeStorage(async () => {
    const read = await readEnvelope();
    if (read.kind !== 'ok') return;
    const existing = read.data.activity[key];
    if (!existing || !sameActivityEntry(existing, expected)) return;

    const nextActivity = { ...read.data.activity };
    delete nextActivity[key];
    await writeEnvelope({
      version: 1,
      tour: { ...read.data.tour },
      activity: nextActivity,
    });

    if (
      activeScopeKey === scope &&
      state.activity[key] &&
      sameActivityEntry(state.activity[key], expected)
    ) {
      const nextStateActivity = { ...state.activity };
      delete nextStateActivity[key];
      state = { ...state, activity: nextStateActivity };
      emit();
    }
  });
}

export function useCrewPendingHydration(backend: string, owner: string): {
  ready: boolean;
  blocked: boolean;
  status: CrewJournalHydrationStatus;
} {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const expected = ownerScopeKey(backend, owner);
  const matched = snapshot.hydratedOwnerKey === expected;
  const blocked = matched && (snapshot.hydrationStatus === 'corrupted' || snapshot.hydrationStatus === 'failed');
  const ready = matched && snapshot.hydrationStatus === 'ready' && !snapshot.corrupted;
  return { ready, blocked, status: matched ? snapshot.hydrationStatus : 'hydrating' };
}

export function usePendingTourAttendanceMap(
  backend: string,
  owner: string,
  tourGroupId: string,
) {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const result: Record<string, PendingTourAttendance> = {};
  const targetOwner = owner.toLowerCase();
  const targetGroup = tourGroupId.toLowerCase();
  for (const entry of Object.values(snapshot.tour)) {
    if (
      entry.backend === backend &&
      entry.owner.toLowerCase() === targetOwner &&
      entry.tourGroupId.toLowerCase() === targetGroup
    ) {
      result[entry.tourGroupPassengerId] = entry;
    }
  }
  return result;
}

export function usePendingActivityAttendanceMap(
  backend: string,
  owner: string,
  activityId: string,
) {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const result: Record<string, PendingActivityAttendance> = {};
  const targetOwner = owner.toLowerCase();
  const targetActivity = activityId.toLowerCase();
  for (const entry of Object.values(snapshot.activity)) {
    if (
      entry.backend === backend &&
      entry.owner.toLowerCase() === targetOwner &&
      entry.activityId.toLowerCase() === targetActivity
    ) {
      result[entry.participationId] = entry;
    }
  }
  return result;
}
