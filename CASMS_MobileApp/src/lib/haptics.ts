import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

function canUseHaptics(): boolean {
  return Platform.OS === 'ios' || Platform.OS === 'android';
}

/** Explicit mode, filter, or tab selection. Never call on scroll, typing, or polling. */
export function hapticSelection(): void {
  if (!canUseHaptics()) return;
  void Haptics.selectionAsync().catch(() => {});
}

/** QR or NFC recognition feedback (distinct from authoritative issuance/sale confirmation). */
export function hapticRecognition(): void {
  if (!canUseHaptics()) return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

/** Authoritatively confirmed attendance, check-in, sale, or operational mutation. */
export function hapticSuccess(): void {
  if (!canUseHaptics()) return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

/** Recoverable warning or pending-state block. */
export function hapticWarning(): void {
  if (!canUseHaptics()) return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
}

/** Confirmed failure or rejected operation. */
export function hapticFailure(): void {
  if (!canUseHaptics()) return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
}
