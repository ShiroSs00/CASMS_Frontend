import { type ReactNode, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { LottieFeedback } from '@/components/motion/LottieFeedback';
import { useMotionPreference } from '@/components/passenger/useMotionPreference';
import { useThemeTokens } from '@/design-system';
import { posMotionEventTracker } from '@/features/pos-clean-core/pos-operation-gate';

import { MaterialIcon, type MaterialIconName } from './MaterialIcon';

export type StatusBannerTone = 'info' | 'offline' | 'success' | 'warning' | 'error';

/**
 * Unified OceVie inline banner for errors, warnings, confirmations, and offline status.
 * Full Light & Dark Mode semantic token support.
 */
export function StatusBanner({
  tone = 'info',
  title,
  message,
  icon,
  action,
  animatedSuccess = false,
  animatedSync = false,
  eventKey,
}: {
  tone?: StatusBannerTone;
  title?: string;
  message?: string | null;
  icon?: MaterialIconName;
  action?: ReactNode;
  animatedSuccess?: boolean;
  animatedSync?: boolean;
  /** V5.3 R12: Optional monotonic event key so one-shot Lottie never replays on remount/reopen. */
  eventKey?: string | null;
}) {
  const { colors, radii, space } = useThemeTokens();
  const reduced = useMotionPreference();
  const [eligibleForKey] = useState<string | null>(() =>
    tone === 'success' && (animatedSuccess || animatedSync) && eventKey && !reduced
      ? (posMotionEventTracker.hasConsumed(eventKey) ? null : eventKey)
      : null,
  );

  useEffect(() => {
    if (eligibleForKey) {
      posMotionEventTracker.tryConsume(eligibleForKey, reduced);
    }
  }, [eligibleForKey, reduced]);

  if (!title && !message) return null;

  const statusKey = tone === 'offline' ? 'info' : tone;
  const token = colors.status[statusKey];
  const defaultIcon: MaterialIconName =
    tone === 'offline'
      ? 'wifi_off'
      : tone === 'success'
        ? 'check_circle'
        : tone === 'info'
          ? 'notifications'
          : 'error';
  const isAlert = tone === 'error' || tone === 'warning' || tone === 'offline';
  const shouldPlayLottie =
    tone === 'success'
    && (animatedSuccess || animatedSync)
    && !reduced
    && (!eventKey || eligibleForKey === eventKey);

  return (
    <Animated.View
      entering={reduced ? undefined : FadeIn.duration(160)}
      style={[
        styles.container,
        {
          borderRadius: radii.md,
          paddingHorizontal: space.sm,
          gap: space.sm,
          backgroundColor: token.bg,
          borderColor: token.border,
        },
      ]}
      accessibilityRole={isAlert ? 'alert' : undefined}
      accessibilityLiveRegion={isAlert ? 'polite' : undefined}>
      {shouldPlayLottie ? (
        <LottieFeedback kind={animatedSync ? 'sync' : 'success'} size={34} loop={false} />
      ) : (
        <View style={[styles.iconWrap, { backgroundColor: colors.glassHighlight }]}>
          <MaterialIcon name={icon ?? defaultIcon} color={token.fg} size={17} />
        </View>
      )}
      <View style={styles.body}>
        {!!title && <Text style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>}
        {!!message && <Text style={[styles.message, { color: token.fg }]}>{message}</Text>}
        {action ? <View style={styles.action}>{action}</View> : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderCurve: 'continuous',
    borderWidth: 1,
    paddingVertical: 12,
  },
  iconWrap: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
  },
  message: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '500',
  },
  action: {
    marginTop: 6,
    alignSelf: 'flex-start',
  },
});
