import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { z } from 'zod';

import { ApiError, getApiUrl } from '@/lib/api';

import { uuid, type ActivityAction, type AttendanceAction } from './pos-api';
import type { SaleScope } from './pos-storage';

const accessibility = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const activityTerminalKey = (terminalId: string) => `ocevie.pos.pending-activity.${terminalId}`;

const scopeFields = {
  backend: z.string().min(1),
  owner: uuid,
  terminalId: uuid,
  areaId: uuid,
  cruiseId: uuid,
  signedInAt: z.number().optional(),
};

const registerPendingSchema = z.object({
  version: z.literal(1),
  kind: z.literal('register'),
  activityId: uuid,
  bookingPassengerId: uuid,
  quantity: z.number().int().positive().max(2147483647),
  createdAt: z.number().int().positive(),
  ...scopeFields,
});

const registrationActionPendingSchema = z.object({
  version: z.literal(1),
  kind: z.literal('registration-action'),
  activityId: uuid,
  registrationId: uuid,
  bookingPassengerId: uuid,
  action: z.enum(['confirm', 'cancel', 'update']),
  expectedQuantity: z.number().int().positive().max(2147483647),
  expectedStatus: z.enum(['PENDING', 'CONFIRMED', 'CANCELLED']),
  createdAt: z.number().int().positive(),
  ...scopeFields,
});

const activityActionPendingSchema = z.object({
  version: z.literal(1),
  kind: z.literal('activity-action'),
  activityId: uuid,
  action: z.enum(['open', 'start', 'complete', 'cancel']),
  expectedStatus: z.enum(['OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']),
  createdAt: z.number().int().positive(),
  ...scopeFields,
});

const attendancePendingSchema = z.object({
  version: z.literal(1),
  kind: z.literal('attendance'),
  activityId: uuid,
  participationId: uuid,
  registrationId: uuid,
  action: z.enum(['check-in', 'checkout', 'complete', 'no-show']),
  expectedStatus: z.enum(['CHECKED_IN', 'IN_PROGRESS', 'COMPLETED', 'NO_SHOW']),
  createdAt: z.number().int().positive(),
  ...scopeFields,
});

const storedActivityPendingSchema = z.discriminatedUnion('kind', [
  registerPendingSchema,
  registrationActionPendingSchema,
  activityActionPendingSchema,
  attendancePendingSchema,
]);

export type PendingPosActivityMutation =
  | {
      kind: 'register';
      activityId: string;
      bookingPassengerId: string;
      quantity: number;
      createdAt: number;
    }
  | {
      kind: 'registration-action';
      activityId: string;
      registrationId: string;
      bookingPassengerId: string;
      action: 'confirm' | 'cancel' | 'update';
      expectedQuantity: number;
      expectedStatus: 'PENDING' | 'CONFIRMED' | 'CANCELLED';
      createdAt: number;
    }
  | {
      kind: 'activity-action';
      activityId: string;
      action: ActivityAction;
      expectedStatus: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
      createdAt: number;
    }
  | {
      kind: 'attendance';
      activityId: string;
      participationId: string;
      registrationId: string;
      action: AttendanceAction;
      expectedStatus: 'CHECKED_IN' | 'IN_PROGRESS' | 'COMPLETED' | 'NO_SHOW';
      createdAt: number;
    };

export type PendingPosActivityRecord =
  | { kind: 'own'; entry: PendingPosActivityMutation; previousSession?: boolean }
  | { kind: 'blocked' }
  | { kind: 'corrupted' };

// Web fallback remains strictly in-memory for the active runtime session.
const webMemoryByTerminal = new Map<string, string>();

let activityJournalQueue: Promise<unknown> = Promise.resolve();
function serializeActivityJournal<T>(work: () => Promise<T>): Promise<T> {
  const next = activityJournalQueue.catch(() => {}).then(work);
  activityJournalQueue = next;
  return next;
}

async function readRaw(terminalId: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    return webMemoryByTerminal.get(terminalId) ?? null;
  }
  return SecureStore.getItemAsync(activityTerminalKey(terminalId));
}

async function writeRaw(terminalId: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    webMemoryByTerminal.set(terminalId, value);
    return;
  }
  await SecureStore.setItemAsync(activityTerminalKey(terminalId), value, accessibility);
}

async function deleteRaw(terminalId: string): Promise<void> {
  if (Platform.OS === 'web') {
    webMemoryByTerminal.delete(terminalId);
    return;
  }
  await SecureStore.deleteItemAsync(activityTerminalKey(terminalId));
}

function toDomainEntry(
  saved: z.infer<typeof storedActivityPendingSchema>,
): PendingPosActivityMutation {
  if (saved.kind === 'register') {
    return {
      kind: 'register',
      activityId: saved.activityId,
      bookingPassengerId: saved.bookingPassengerId,
      quantity: saved.quantity,
      createdAt: saved.createdAt,
    };
  }
  if (saved.kind === 'registration-action') {
    return {
      kind: 'registration-action',
      activityId: saved.activityId,
      registrationId: saved.registrationId,
      bookingPassengerId: saved.bookingPassengerId,
      action: saved.action,
      expectedQuantity: saved.expectedQuantity,
      expectedStatus: saved.expectedStatus,
      createdAt: saved.createdAt,
    };
  }
  if (saved.kind === 'activity-action') {
    return {
      kind: 'activity-action',
      activityId: saved.activityId,
      action: saved.action,
      expectedStatus: saved.expectedStatus,
      createdAt: saved.createdAt,
    };
  }
  return {
    kind: 'attendance',
    activityId: saved.activityId,
    participationId: saved.participationId,
    registrationId: saved.registrationId,
    action: saved.action,
    expectedStatus: saved.expectedStatus,
    createdAt: saved.createdAt,
  };
}

export async function readPendingPosActivity(
  scope: SaleScope,
  backend = getApiUrl(),
): Promise<PendingPosActivityRecord | null> {
  const raw = await readRaw(scope.terminalId);
  if (!raw) return null;
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    return { kind: 'corrupted' };
  }
  const parsed = storedActivityPendingSchema.safeParse(parsedJson);
  if (!parsed.success) return { kind: 'corrupted' };
  const saved = parsed.data;
  if (
    saved.backend !== backend ||
    saved.owner.toLowerCase() !== scope.owner.toLowerCase() ||
    saved.terminalId.toLowerCase() !== scope.terminalId.toLowerCase() ||
    saved.areaId.toLowerCase() !== scope.areaId.toLowerCase() ||
    saved.cruiseId.toLowerCase() !== scope.cruiseId.toLowerCase()
  ) {
    return { kind: 'blocked' };
  }
  return {
    kind: 'own',
    entry: toDomainEntry(saved),
    ...(scope.signedInAt !== undefined && saved.signedInAt !== scope.signedInAt
      ? { previousSession: true }
      : {}),
  };
}

export function savePendingPosActivity(
  scope: SaleScope,
  entry: PendingPosActivityMutation,
): Promise<void> {
  const backend = getApiUrl();
  return serializeActivityJournal(async () => {
    const current = await readPendingPosActivity(scope, backend);
    if (current) {
      throw new ApiError(
        'Đang có thao tác hoạt động khác chờ đối soát trên thiết bị này.',
        409,
        'POS_ACTIVITY_BUSY',
      );
    }
    const payload = storedActivityPendingSchema.parse({
      version: 1,
      ...entry,
      ...scope,
      backend,
    });
    await writeRaw(scope.terminalId, JSON.stringify(payload));
  });
}

function samePendingPosActivity(
  a: PendingPosActivityMutation,
  b: PendingPosActivityMutation,
): boolean {
  if (a.kind !== b.kind) return false;
  if (a.activityId.toLowerCase() !== b.activityId.toLowerCase() || a.createdAt !== b.createdAt) {
    return false;
  }
  if (a.kind === 'register' && b.kind === 'register') {
    return (
      a.bookingPassengerId.toLowerCase() === b.bookingPassengerId.toLowerCase() &&
      a.quantity === b.quantity
    );
  }
  if (a.kind === 'registration-action' && b.kind === 'registration-action') {
    return (
      a.registrationId.toLowerCase() === b.registrationId.toLowerCase() &&
      a.bookingPassengerId.toLowerCase() === b.bookingPassengerId.toLowerCase() &&
      a.action === b.action &&
      a.expectedQuantity === b.expectedQuantity &&
      a.expectedStatus === b.expectedStatus
    );
  }
  if (a.kind === 'activity-action' && b.kind === 'activity-action') {
    return a.action === b.action && a.expectedStatus === b.expectedStatus;
  }
  if (a.kind === 'attendance' && b.kind === 'attendance') {
    return (
      a.participationId.toLowerCase() === b.participationId.toLowerCase() &&
      a.registrationId.toLowerCase() === b.registrationId.toLowerCase() &&
      a.action === b.action &&
      a.expectedStatus === b.expectedStatus
    );
  }
  return false;
}

export function clearPendingPosActivity(
  scope: SaleScope,
  expectedEntry: PendingPosActivityMutation,
): Promise<void> {
  const backend = getApiUrl();
  return serializeActivityJournal(async () => {
    const current = await readPendingPosActivity(scope, backend);
    if (!current) return;
    if (current.kind !== 'own' || !samePendingPosActivity(current.entry, expectedEntry)) {
      throw new ApiError('Hồ sơ hoạt động chờ đối soát đã thay đổi.', 409, 'POS_ACTIVITY_BUSY');
    }
    await deleteRaw(scope.terminalId);
  });
}
