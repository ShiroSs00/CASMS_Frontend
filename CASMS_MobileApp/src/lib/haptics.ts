import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

function canUseHaptics(): boolean {
  return Platform.OS === 'ios' || Platform.OS === 'android';
}

function runSafeHaptic(trigger: () => Promise<void>): void {
  if (!canUseHaptics()) return;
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

/** QR or NFC recognition feedback (distinct from authoritative issuance/sale confirmation). */
export function hapticRecognition(): void {
  runSafeHaptic(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
}

/** Authoritatively confirmed attendance, check-in, sale, or operational mutation. */
export function hapticSuccess(): void {
  runSafeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
}

/** Recoverable warning or pending-state block. */
export function hapticWarning(): void {
  runSafeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
}

/** Confirmed failure or rejected operation. */
export function hapticFailure(): void {
  runSafeHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
}
