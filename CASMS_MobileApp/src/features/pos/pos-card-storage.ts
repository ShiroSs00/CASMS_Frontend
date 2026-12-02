import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { z } from 'zod';

const cardIssueKey = 'ocevie.pos.pending-card-issue.v1';
const accessibility = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

const pendingCardIssueSchema = z.object({
  scopeKey: z.string().min(1),
  code: z.string().min(1),
  bookingPassengerId: z.string().min(1),
  passengerName: z.string().min(1),
  cardIdentifier: z.string().min(1),
  createdAt: z.number(),
});

export type PendingCardIssue = z.infer<typeof pendingCardIssueSchema>;

let memoryFallback: PendingCardIssue | null = null;
let writeQueue: Promise<void> = Promise.resolve();

function enqueue(work: () => Promise<void>): Promise<void> {
  writeQueue = writeQueue.catch(() => {}).then(work);
  return writeQueue;
}

function parsePending(raw: string | null): PendingCardIssue | null {
  if (!raw) return null;
  try {
    const parsed = pendingCardIssueSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function savePendingCardIssue(entry: PendingCardIssue): Promise<void> {
  return enqueue(async () => {
    memoryFallback = entry;
    if (Platform.OS === 'web') return;
    await SecureStore.setItemAsync(cardIssueKey, JSON.stringify(entry), accessibility);
  });
}

export async function readPendingCardIssue(scopeKey: string): Promise<PendingCardIssue | null> {
  await writeQueue.catch(() => {});
  if (Platform.OS === 'web') {
    return memoryFallback?.scopeKey === scopeKey ? memoryFallback : null;
  }
  const raw = await SecureStore.getItemAsync(cardIssueKey);
  const parsed = parsePending(raw);
  if (parsed && parsed.scopeKey === scopeKey) {
    memoryFallback = parsed;
    return parsed;
  }
  return null;
}

export function clearPendingCardIssue(scopeKey: string): Promise<void> {
  return enqueue(async () => {
    if (memoryFallback?.scopeKey === scopeKey) {
      memoryFallback = null;
    }
    if (Platform.OS === 'web') return;
    const raw = await SecureStore.getItemAsync(cardIssueKey);
    const parsed = parsePending(raw);
    if (!parsed || parsed.scopeKey === scopeKey) {
      await SecureStore.deleteItemAsync(cardIssueKey);
    }
  });
}
