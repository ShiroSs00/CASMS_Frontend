import type { Href } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  type TextInputInstance,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { MEDIA } from '../../assets/media';
import { HorizonLineReveal } from '@/components/motion/OceVieMotifs';
import { OceVieBrand } from '@/components/passenger/OceVieBrand';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { StatusBanner } from '@/components/passenger/StatusBanner';
import { VoyageEntrance } from '@/components/passenger/VoyageEntrance';
import { contentLayout } from '@/constants/ocevie';
import {
  AppInput,
  darkColors,
  LuxuryImageHero,
  PrimaryButton,
  useThemeTokens,
} from '@/design-system';
import { usePassengerNavigation } from '@/hooks/use-passenger-navigation';
import { hapticRecognition } from '@/lib/haptics';

import { mapLoginError, validateLogin, type LoginCredentials, type LoginStatus } from './login-model';
import { authActions, useAuth } from './session-store';

const POS_TRIGGER_TAPS = 5;
const POS_TRIGGER_WINDOW_MS = 2000;
const POS_TRIGGER_LONG_PRESS_MS = 1500;

export function PassengerLoginScreen({
  initialStatus = 'default',
  signIn = ({ username, password }) => authActions.login(username, password),
}: {
  initialStatus?: LoginStatus;
  signIn?: (credentials: LoginCredentials) => Promise<void>;
}) {
  const nav = usePassengerNavigation();
  const insets = useSafeAreaInsets();
  const { colors, radii, space, typography, elevation } = useThemeTokens();
  const logoutNotice = useAuth(state => state.logoutNotice);
  const [retryingLogout, setRetryingLogout] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState({ username: false, password: false });
  const [apiMessage, setApiMessage] = useState<string>();
  const [status, setStatus] = useState<LoginStatus>(initialStatus);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const usernameRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const submitting = useRef(false);
  const logoTapCountRef = useRef(0);
  const logoTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (logoTapTimerRef.current !== null) {
        clearTimeout(logoTapTimerRef.current);
        logoTapTimerRef.current = null;
      }
      if (scrollTimerRef.current !== null) {
        clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
    };
  }, []);

  function openPosDeviceMode() {
    if (busy) return;
    logoTapCountRef.current = 0;
    if (logoTapTimerRef.current !== null) {
      clearTimeout(logoTapTimerRef.current);
      logoTapTimerRef.current = null;
    }
    hapticRecognition();
    nav.openDetail('/pos-device' as Href);
  }

  function handleBrandPress() {
    if (busy) return;
    logoTapCountRef.current += 1;
    if (logoTapTimerRef.current !== null) clearTimeout(logoTapTimerRef.current);
    if (logoTapCountRef.current >= POS_TRIGGER_TAPS) {
      openPosDeviceMode();
      return;
    }
    logoTapTimerRef.current = setTimeout(() => {
      logoTapCountRef.current = 0;
      logoTapTimerRef.current = null;
    }, POS_TRIGGER_WINDOW_MS);
  }

  function ensureFormVisible() {
    if (scrollTimerRef.current !== null) {
      clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = setTimeout(() => {
      scrollTimerRef.current = null;
      scrollRef.current?.scrollTo({ y: 120, animated: true });
    }, 80);
  }
  const errors = validateLogin({ username, password });
  const valid = !errors.username && !errors.password;
  const busy = status === 'loading';

  function clearSubmissionNotice() {
    if (apiMessage) setApiMessage(undefined);
    if (status === 'error' || status === 'offline') setStatus('default');
  }

  function handleUsernameChange(value: string) {
    setUsername(value);
    clearSubmissionNotice();
  }

  function handlePasswordChange(value: string) {
    setPassword(value);
    clearSubmissionNotice();
  }

  async function submit() {
    if (submitting.current || busy) return;
    setTouched({ username: true, password: true });
    if (!valid) {
      (errors.username ? usernameRef : passwordRef).current?.focus();
      return;
    }
    submitting.current = true;
    setStatus('loading');
    setApiMessage(undefined);
    Keyboard.dismiss();
    try {
      await signIn({ username: username.trim(), password });
      setPassword('');
    } catch (error) {
      const mapped = mapLoginError(error);
      setApiMessage(mapped.message);
      setStatus(mapped.status);
    } finally {
      submitting.current = false;
    }
  }

  const message = apiMessage ?? logoutNotice?.message ?? (
    status === 'expired'
      ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
      : status === 'offline'
        ? 'Chưa thể kết nối. Vui lòng kiểm tra mạng và thử lại.'
        : status === 'error'
          ? 'Không thể đăng nhập lúc này. Vui lòng thử lại.'
          : undefined
  );

  const isErrorNotice = status === 'error' || logoutNotice?.kind === 'both-failed';

  return (
    <SafeAreaView
      style={styles.screen}
      edges={['top', 'left', 'right']}
      onLayout={() => { void SplashScreen.hideAsync().catch(console.warn); }}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 12}>
        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
          bounces={false}>
          <LuxuryImageHero
            media={MEDIA.loginYachtNight}
            height={188}
            scrimColors={[
              'rgba(4, 15, 26, 0.34)',
              'rgba(5, 20, 34, 0.58)',
              'rgba(6, 22, 37, 0.96)',
            ]}
            style={styles.hero}>
            <View style={styles.heroInner}>
              {/* Compatible staff POS shortcut: long-press 1.5s or 5 consecutive taps on brand logo */}
              <Pressable
                disabled={busy}
                delayLongPress={POS_TRIGGER_LONG_PRESS_MS}
                onPress={handleBrandPress}
                onLongPress={openPosDeviceMode}
                hitSlop={12}
                accessibilityRole="image"
                accessibilityLabel="OceVie Cruises"
                style={styles.brandTrigger}>
                <OceVieBrand variant="horizontal" dark scale={1.08} />
              </Pressable>
              <HorizonLineReveal tone="hero" width={168} />
            </View>
          </LuxuryImageHero>

          <VoyageEntrance variant="hero" delay={40} style={styles.sheetWrap}>
            <View
              style={[
                styles.sheet,
                elevation.sheet,
                {
                  backgroundColor: colors.background,
                  borderTopLeftRadius: radii.sheet,
                  borderTopRightRadius: radii.sheet,
                  borderColor: colors.glassBorder,
                  paddingHorizontal: space.xl,
                  paddingBottom: Math.max(insets.bottom + space.xl, 36),
                  gap: space.lg,
                },
              ]}>
              <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} accessible={false} />
              <Text style={[typography.display, { color: colors.textPrimary }]} accessibilityRole="header">
                Đăng nhập
              </Text>

              {message && (
                <StatusBanner
                  tone={status === 'offline' ? 'offline' : isErrorNotice ? 'error' : 'info'}
                  message={message}
                  action={logoutNotice ? (
                    <PassengerButton
                      label="Xóa lại dữ liệu phiên"
                      variant="text"
                      compact
                      loading={retryingLogout}
                      disabled={busy || retryingLogout}
                      onPress={() => {
                        setRetryingLogout(true);
                        void authActions.retryLogoutPersistence().finally(() => setRetryingLogout(false));
                      }}
                    />
                  ) : undefined}
                />
              )}

              <View style={{ gap: space.md }}>
                <AppInput
                  label="Tên đăng nhập hoặc số điện thoại"
                  value={username}
                  onChangeText={handleUsernameChange}
                  icon="person"
                  error={touched.username ? errors.username : undefined}
                  disabled={busy}
                  inputRef={usernameRef}
                  onFocus={ensureFormVisible}
                  onBlur={() => setTouched(value => ({ ...value, username: true }))}
                  onSubmitEditing={() => passwordRef.current?.focus()}
                />
                <AppInput
                  label="Mật khẩu"
                  value={password}
                  onChangeText={handlePasswordChange}
                  password
                  error={touched.password ? errors.password : undefined}
                  disabled={busy}
                  inputRef={passwordRef}
                  onFocus={ensureFormVisible}
                  onBlur={() => setTouched(value => ({ ...value, password: true }))}
                  onSubmitEditing={() => { void submit(); }}
                />
                <View style={styles.forgot}>
                  <PassengerButton
                    label="Quên mật khẩu?"
                    variant="text"
                    disabled={busy}
                    onPress={() => { nav.openDetail('/forgot-password'); }}
                  />
                </View>
                <PrimaryButton
                  label={status === 'offline' ? 'Thử lại' : 'Đăng nhập'}
                  loadingLabel="Đang đăng nhập…"
                  icon="arrow_forward"
                  loading={busy}
                  onPress={() => { void submit(); }}
                />
              </View>

              <View style={styles.footer}>
                <PassengerButton
                  label="Hỗ trợ đăng nhập"
                  variant="text"
                  icon="support_agent"
                  disabled={busy}
                  onPress={() => { nav.openDetail('/support'); }}
                />
                <PassengerButton
                  label="Thiết bị POS nhân viên"
                  variant="text"
                  icon="vpn_key"
                  disabled={busy}
                  onPress={openPosDeviceMode}
                />
              </View>
            </View>
          </VoyageEntrance>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: darkColors.background },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: contentLayout.form,
    alignSelf: 'center',
  },
  hero: {
    marginBottom: -26,
  },
  heroInner: {
    paddingHorizontal: 24,
    paddingTop: 34,
    paddingBottom: 46,
    alignItems: 'center',
    gap: 10,
  },
  brandTrigger: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  hairline: {
    width: 40,
    height: 2,
    borderRadius: 1,
    backgroundColor: darkColors.accentGold,
    opacity: 0.9,
  },
  sheetWrap: {
    flexGrow: 1,
    flex: 1,
    zIndex: 3,
  },
  sheet: {
    flex: 1,
    flexGrow: 1,
    borderCurve: 'continuous',
    borderTopWidth: 1,
    paddingTop: 14,
  },
  sheetHandle: {
    width: 38,
    height: 3.5,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 4,
  },
  forgot: {
    alignItems: 'flex-end',
    marginTop: -6,
    marginBottom: -4,
  },
  footer: {
    alignItems: 'center',
    marginTop: 4,
  },
});
