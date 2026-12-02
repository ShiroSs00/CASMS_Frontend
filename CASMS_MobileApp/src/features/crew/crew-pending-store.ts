import { useSyncExternalStore } from 'react';

import type { CrewAttendanceAction, CrewParticipationStatus, TourGroupPassengerAssignmentStatus } from './crew-contracts';

export type PendingTourAttendance = {
  scopeKey: string;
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
  scopeKey: string;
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
  tour: Record<string, PendingTourAttendance>;
  activity: Record<string, PendingActivityAttendance>;
};

let state: StoreSnapshot = { tour: {}, activity: {} };
const listeners = new Set<() => void>();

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

export function setPendingTourAttendance(entry: PendingTourAttendance) {
  const key = `${entry.scopeKey}:${entry.tourGroupPassengerId}`;
  state = {
    ...state,
    tour: { ...state.tour, [key]: entry },
  };
  emit();
}

export function clearPendingTourAttendance(scopeKey: string, tourGroupPassengerId: string) {
  const key = `${scopeKey}:${tourGroupPassengerId}`;
  if (!state.tour[key]) return;
  const nextTour = { ...state.tour };
  delete nextTour[key];
  state = { ...state, tour: nextTour };
  emit();
}

export function setPendingActivityAttendance(entry: PendingActivityAttendance) {
  const key = `${entry.scopeKey}:${entry.participationId}`;
  state = {
    ...state,
    activity: { ...state.activity, [key]: entry },
  };
  emit();
}

export function clearPendingActivityAttendance(scopeKey: string, participationId: string) {
  const key = `${scopeKey}:${participationId}`;
  if (!state.activity[key]) return;
  const nextActivity = { ...state.activity };
  delete nextActivity[key];
  state = { ...state, activity: nextActivity };
  emit();
}

export function clearCrewPendingForScope(scopeKey: string) {
  const prefix = `${scopeKey}:`;
  let changed = false;
  const nextTour: Record<string, PendingTourAttendance> = {};
  for (const [k, v] of Object.entries(state.tour)) {
    if (k.startsWith(prefix)) changed = true;
    else nextTour[k] = v;
  }
  const nextActivity: Record<string, PendingActivityAttendance> = {};
  for (const [k, v] of Object.entries(state.activity)) {
    if (k.startsWith(prefix)) changed = true;
    else nextActivity[k] = v;
  }
  if (changed) {
    state = { tour: nextTour, activity: nextActivity };
    emit();
  }
}

export function usePendingTourAttendanceMap(scopeKey: string, tourGroupId: string) {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const result: Record<string, PendingTourAttendance> = {};
  const prefix = `${scopeKey}:`;
  for (const [key, entry] of Object.entries(snapshot.tour)) {
    if (key.startsWith(prefix) && entry.tourGroupId === tourGroupId) {
      result[entry.tourGroupPassengerId] = entry;
    }
  }
  return result;
}

export function usePendingActivityAttendanceMap(scopeKey: string, activityId: string) {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const result: Record<string, PendingActivityAttendance> = {};
  const prefix = `${scopeKey}:`;
  for (const [key, entry] of Object.entries(snapshot.activity)) {
    if (key.startsWith(prefix) && entry.activityId === activityId) {
      result[entry.participationId] = entry;
    }
  }
  return result;
}
