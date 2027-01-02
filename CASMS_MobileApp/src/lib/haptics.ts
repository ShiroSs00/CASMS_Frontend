import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

const MIN_HAPTIC_GAP_MS = 50;
let lastHapticAtMs = 0;

function canUseHaptics(): boolean {
  return Platform.OS === 'ios' || Platform.OS === 'android';
}

function runSafeHaptic(trigger: () => Promise<void>): void {
  if (!canUseHaptics()) return;
  const now = Date.now();
  if (now - lastHapticAtMs < MIN_HAPTIC_GAP_MS) return;
  lastHapticAtMs = now;
  try {
    void trigger().catch(() => {});
  } catch {
    // Never allow a native haptic error to interfere with business flows or state transitions.
  }
}

/** Explicit mode, filter, or tab selection. Never call on scroll, typing, or polling. */
export function hapticSelection(): void {
  runSafeHaptic(() => Haptics.selectionAsync());
}

/** QR scan recognition or local-only offline save (distinct from authoritative server confirmation). */
export function hapticRecognition(): void {
  runSafeHaptic(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
}

/** Authoritatively confirmed attendance, check-in, sale, reversal, or sync completion. */
export function hapticSuccess(): void {
  runSafeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
}

/** Recoverable warning (e.g. expired catalog, validation block, or offline constraint). */
export function hapticWarning(): void {
  runSafeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
}

/** Authoritative failure or destructive block. */
export function hapticError(): void {
  runSafeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
}
