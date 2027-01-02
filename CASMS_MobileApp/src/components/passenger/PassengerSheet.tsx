import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { motion, projectVelocity, rubberbandOffset } from '@/constants/motion';
import { overlays } from '@/constants/ocevie';
import { useThemeTokens } from '@/design-system';
import { useAuth } from '@/features/auth/session-store';
import { useSelectedTrip } from '@/features/passenger-clean-core/passenger-trip-store';
import { usePosDeviceStore } from '@/features/pos-clean-core/device-credential-store';
import { hapticRecognition } from '@/lib/haptics';

import { MaterialIcon } from './MaterialIcon';
import { startSheetTransition } from './sheet-presence';
import { useMotionPreference } from './useMotionPreference';

/**
 * Reanimated 4 + Gesture Handler bottom sheet with momentum projection,
 * upward rubber-band resistance, velocity-handed spring settle, and safe scope isolation.
 */
export function PassengerSheet({
  visible,
  title,
  children,
  onClose,
  dismissible = true,
  expanded = false,
  contentKey,
}: {
  visible: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
  dismissible?: boolean;
  expanded?: boolean;
  contentKey?: string;
}) {
  const insets = useSafeAreaInsets();
  const { colors, elevation } = useThemeTokens();
  const { height: windowHeight } = useWindowDimensions();
  const sheetTravel = Math.max(320, Math.round(windowHeight * 0.65));
  const reduced = useMotionPreference();
  const sessionEpoch = useAuth(state => state.session?.signedInAt ?? 0);
  const selectionSeq = useSelectedTrip(state => state.selectionSeq);
  const posCredId = usePosDeviceStore(state => state.credential?.credentialId ?? '');
  const posCredGen = usePosDeviceStore(state => state.credential?.generation ?? 0);
  const scopeKey = `${sessionEpoch}:${selectionSeq}:${posCredId}:${posCredGen}`;
  const closingRef = useRef(false);

  const translateY = useSharedValue(visible ? 0 : sheetTravel);
  const dragStartY = useSharedValue(0);
  const panEpoch = useSharedValue(0);
  const gestureEpoch = useSharedValue(0);
  const canDismissSV = useSharedValue(visible && dismissible);
  const isVisibleSV = useSharedValue(visible);
  const closingSV = useSharedValue(false);
  const [mounted, setMounted] = useState(visible);
  const [snapshot, setSnapshot] = useState<{ title: string; children: ReactNode; contentKey?: string; scopeKey: string }>({
    title,
    children,
    contentKey,
    scopeKey,
  });

  useLayoutEffect(() => {
    canDismissSV.set(visible && dismissible);
    isVisibleSV.set(visible);
  }, [canDismissSV, dismissible, isVisibleSV, visible]);

  useEffect(() => {
    closingRef.current = false;
    closingSV.set(false);
    panEpoch.set(panEpoch.get() + 1);
  }, [visible, contentKey, scopeKey, closingSV, panEpoch]);

  // Drop any retained exit snapshot immediately if the authenticated session or Active Voyage changed.
  if (snapshot.scopeKey !== scopeKey) {
    setSnapshot({ title: visible ? title : '', children: visible ? children : null, contentKey: visible ? contentKey : undefined, scopeKey });
    if (!visible && mounted) setMounted(false);
  } else if (visible && (!mounted || snapshot.title !== title || snapshot.contentKey !== contentKey)) {
    if (!mounted) setMounted(true);
    setSnapshot({ title, children, contentKey, scopeKey });
  }

  useLayoutEffect(() => {
    if (!mounted && !visible) return;
    const duration = reduced ? 0 : visible ? motion.sheetIn : motion.sheetOut;
    const curve = visible ? motion.easeSheet : motion.easeIn;
    const targetY = visible ? 0 : sheetTravel;
    return startSheetTransition(
      visible,
      complete => {
        if (duration === 0) {
          cancelAnimation(translateY);
          translateY.set(targetY);
          complete(true);
          return () => {};
        }
        translateY.set(
          withTiming(
            targetY,
            { duration, easing: Easing.bezier(curve[0], curve[1], curve[2], curve[3]) },
            finished => {
              scheduleOnRN(complete, Boolean(finished));
            },
          ),
        );
        return () => {
          cancelAnimation(translateY);
        };
      },
      () => setMounted(false),
    );
  }, [visible, mounted, reduced, sheetTravel, translateY]);

  const displayed = visible ? { title, children, contentKey } : snapshot;

  const close = useCallback(() => {
    if (!visible || !dismissible || closingRef.current) return;
    closingRef.current = true;
    closingSV.set(true);
    onClose();
  }, [closingSV, dismissible, onClose, visible]);

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(dismissible && visible)
        .activeOffsetY([-10, 10])
        .onStart(() => {
          cancelAnimation(translateY);
          dragStartY.set(translateY.get());
          gestureEpoch.set(panEpoch.get());
        })
        .onUpdate(e => {
          const next = dragStartY.get() + e.translationY;
          translateY.set(next >= 0 ? next : rubberbandOffset(next, sheetTravel));
        })
        .onEnd(e => {
          const startedEpoch = gestureEpoch.get();
          const projected = translateY.get() + projectVelocity(e.velocityY);
          if (projected > sheetTravel * 0.34) {
            translateY.set(
              withSpring(
                sheetTravel,
                { ...motion.springSheetDismiss, velocity: e.velocityY },
                finished => {
                  if (!finished) return;
                  if (canDismissSV.get() && !closingSV.get() && panEpoch.get() === startedEpoch) {
                    closingSV.set(true);
                    scheduleOnRN(onClose);
                  } else if (isVisibleSV.get()) {
                    translateY.set(withSpring(0, motion.springSheet));
                  }
                },
              ),
            );
          } else {
            translateY.set(withSpring(0, { ...motion.springSheet, velocity: e.velocityY }));
            scheduleOnRN(hapticRecognition);
          }
        }),
    [canDismissSV, closingSV, dismissible, dragStartY, gestureEpoch, isVisibleSV, onClose, panEpoch, sheetTravel, translateY, visible],
  );

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(translateY.get(), [0, sheetTravel], [1, 0], Extrapolation.CLAMP),
  }));

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.get() }],
    opacity: reduced
      ? (translateY.get() < sheetTravel * 0.5 ? 1 : 0)
      : interpolate(translateY.get(), [0, sheetTravel * 0.9, sheetTravel], [1, 0.96, 0.4], Extrapolation.CLAMP),
  }));

  return (
    <Modal visible={visible || mounted} transparent animationType="none" statusBarTranslucent onRequestClose={close}>
      <GestureHandlerRootView style={styles.flex}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={[styles.overlay, { paddingTop: insets.top }]}>
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: overlays.modal }, backdropStyle]} />
          <Pressable
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            disabled={!dismissible || !visible}
            onPress={close}
            style={StyleSheet.absoluteFill}
          />
          <Animated.View
            accessibilityViewIsModal
            role="dialog"
            aria-label={displayed.title}
            accessibilityElementsHidden={!visible}
            pointerEvents={visible ? 'auto' : 'none'}
            style={[
              styles.sheet,
              elevation.sheet,
              {
                backgroundColor: colors.surfaceElevated,
                borderColor: colors.glassBorder,
              },
              expanded && { height: '90%' },
              { paddingBottom: Math.max(insets.bottom, 16) },
              sheetStyle,
            ]}>
            <GestureDetector gesture={panGesture}>
              <View style={styles.dragZone}>
                <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
                <View style={[styles.header, { borderBottomColor: colors.divider }]}>
                  <View style={styles.heading}>
                    <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>{displayed.title}</Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Đóng"
                    accessibilityState={{ disabled: !dismissible || !visible }}
                    disabled={!dismissible || !visible}
                    onPress={close}
                    style={({ pressed }) => [
                      styles.close,
                      { backgroundColor: pressed ? colors.accentSoft : colors.surfaceMuted },
                      !dismissible && { opacity: 0.4 },
                    ]}>
                    <MaterialIcon name="close" color={colors.textPrimary} size={22} />
                  </Pressable>
                </View>
              </View>
            </GestureDetector>
            <ScrollView
              key={displayed.contentKey}
              automaticallyAdjustKeyboardInsets
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={styles.content}>
              {displayed.children}
            </ScrollView>
          </Animated.View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  overlay: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    maxHeight: '90%',
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    borderTopWidth: 1,
    borderCurve: 'continuous',
    paddingHorizontal: 20,
    paddingTop: 10,
    overflow: 'hidden',
  },
  dragZone: {
    paddingTop: 2,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
  },
  heading: { flex: 1, gap: 6 },
  title: { fontSize: 21, lineHeight: 28, fontWeight: '700', letterSpacing: -0.3 },
  close: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: { gap: 18, paddingTop: 20, paddingBottom: 16 },
});
