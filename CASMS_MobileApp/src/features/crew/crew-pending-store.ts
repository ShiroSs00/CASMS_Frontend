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

type StoreSnapshot = {
  hydratedOwnerKey: string | null;
  corrupted: boolean;
  tour: Record<string, PendingTourAttendance>;
  activity: Record<string, PendingActivityAttendance>;
};

let state: StoreSnapshot = {
  hydratedOwnerKey: null,
  corrupted: false,
  tour: {},
  activity: {},
};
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

type PersistedEnvelope = z.infer<typeof persistedEnvelopeSchema>;

async function readDurableEnvelope(): Promise<
  | { kind: 'ok'; data: PersistedEnvelope }
  | { kind: 'empty' }
  | { kind: 'corrupted' }
> {
  if (Platform.OS === 'web') return { kind: 'empty' };
  const raw = await SecureStore.getItemAsync(STORAGE_KEY);
  if (!raw) return { kind: 'empty' };
  try {
    const parsed = persistedEnvelopeSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return { kind: 'corrupted' };
    return { kind: 'ok', data: parsed.data };
  } catch {
    return { kind: 'corrupted' };
  }
}

async function writeDurableEnvelope(data: PersistedEnvelope): Promise<void> {
  if (Platform.OS === 'web') return;
  const hasEntries = Object.keys(data.tour).length > 0 || Object.keys(data.activity).length > 0;
  if (!hasEntries) {
    await SecureStore.deleteItemAsync(STORAGE_KEY);
    return;
  }
  const validated = persistedEnvelopeSchema.parse(data);
  await SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(validated), STORAGE_OPTIONS);
}

function filterEnvelopeForOwner(
  data: PersistedEnvelope,
  backend: string,
  owner: string,
): { tour: Record<string, PendingTourAttendance>; activity: Record<string, PendingActivityAttendance> } {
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
 * On web, storage remains memory-only for the active runtime session.
 */
export function hydrateCrewPendingStore(backend: string, owner: string): Promise<void> {
  const scope = ownerScopeKey(backend, owner);
  return serializeStorage(async () => {
    if (Platform.OS === 'web') {
      state = { ...state, hydratedOwnerKey: scope, corrupted: false };
      emit();
      return;
    }
    const read = await readDurableEnvelope();
    if (read.kind === 'corrupted') {
      state = { hydratedOwnerKey: scope, corrupted: true, tour: {}, activity: {} };
      emit();
      return;
    }
    if (read.kind === 'empty') {
      state = { hydratedOwnerKey: scope, corrupted: false, tour: {}, activity: {} };
      emit();
      return;
    }
    const scoped = filterEnvelopeForOwner(read.data, backend, owner);
    state = {
      hydratedOwnerKey: scope,
      corrupted: false,
      tour: scoped.tour,
      activity: scoped.activity,
    };
    emit();
  });
}

/**
 * Clear in-memory protected view when Crew workspace unmounts or switches user,
 * WITHOUT deleting unresolved durable journals stored in native SecureStore.
 */
export function clearCrewPendingMemory(): void {
  if (
    state.hydratedOwnerKey === null &&
    !state.corrupted &&
    Object.keys(state.tour).length === 0 &&
    Object.keys(state.activity).length === 0
  ) {
    return;
  }
  state = { hydratedOwnerKey: null, corrupted: false, tour: {}, activity: {} };
  emit();
}

export function setPendingTourAttendance(entry: PendingTourAttendance): Promise<void> {
  const validated = pendingTourSchema.parse(entry);
  const key = tourEntryKey(validated.backend, validated.owner, validated.tourGroupPassengerId);
  return serializeStorage(async () => {
    if (Platform.OS !== 'web') {
      const read = await readDurableEnvelope();
      if (read.kind === 'corrupted') {
        state = { ...state, corrupted: true };
        emit();
        throw new ApiError(
          'Hồ sơ chờ đối soát trên thiết bị bị lỗi định dạng. Vui lòng liên hệ quản lý trước khi thao tác tiếp.',
          409,
          'CREW_JOURNAL_CORRUPTED',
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
      await writeDurableEnvelope(nextEnvelope);
    }
    state = {
      ...state,
      corrupted: false,
      tour: { ...state.tour, [key]: validated },
    };
    emit();
  });
}

export function clearPendingTourAttendance(
  backend: string,
  owner: string,
  tourGroupPassengerId: string,
): Promise<void> {
  const key = tourEntryKey(backend, owner, tourGroupPassengerId);
  return serializeStorage(async () => {
    if (Platform.OS !== 'web') {
      const read = await readDurableEnvelope();
      if (read.kind === 'ok' && read.data.tour[key]) {
        const nextTour = { ...read.data.tour };
        delete nextTour[key];
        await writeDurableEnvelope({
          version: 1,
          tour: nextTour,
          activity: { ...read.data.activity },
        });
      }
    }
    if (state.tour[key]) {
      const nextTour = { ...state.tour };
      delete nextTour[key];
      state = { ...state, tour: nextTour };
      emit();
    }
  });
}

export function setPendingActivityAttendance(entry: PendingActivityAttendance): Promise<void> {
  const validated = pendingActivitySchema.parse(entry);
  const key = activityEntryKey(validated.backend, validated.owner, validated.participationId);
  return serializeStorage(async () => {
    if (Platform.OS !== 'web') {
      const read = await readDurableEnvelope();
      if (read.kind === 'corrupted') {
        state = { ...state, corrupted: true };
        emit();
        throw new ApiError(
          'Hồ sơ chờ đối soát trên thiết bị bị lỗi định dạng. Vui lòng liên hệ quản lý trước khi thao tác tiếp.',
          409,
          'CREW_JOURNAL_CORRUPTED',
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
      await writeDurableEnvelope(nextEnvelope);
    }
    state = {
      ...state,
      corrupted: false,
      activity: { ...state.activity, [key]: validated },
    };
    emit();
  });
}

export function clearPendingActivityAttendance(
  backend: string,
  owner: string,
  participationId: string,
): Promise<void> {
  const key = activityEntryKey(backend, owner, participationId);
  return serializeStorage(async () => {
    if (Platform.OS !== 'web') {
      const read = await readDurableEnvelope();
      if (read.kind === 'ok' && read.data.activity[key]) {
        const nextActivity = { ...read.data.activity };
        delete nextActivity[key];
        await writeDurableEnvelope({
          version: 1,
          tour: { ...read.data.tour },
          activity: nextActivity,
        });
      }
    }
    if (state.activity[key]) {
      const nextActivity = { ...state.activity };
      delete nextActivity[key];
      state = { ...state, activity: nextActivity };
      emit();
    }
  });
}

export function useCrewPendingCorrupted(): boolean {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return snapshot.corrupted;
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
