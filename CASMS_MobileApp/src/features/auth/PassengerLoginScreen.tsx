import type { Href } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useRef, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  type TextInputInstance,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OceVieBrand } from '@/components/passenger/OceVieBrand';
import { OutlinedField } from '@/components/passenger/OutlinedField';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { VoyageEntrance } from '@/components/passenger/VoyageEntrance';
import { appEntryTokens as entry, contentLayout } from '@/constants/ocevie';
import { usePassengerNavigation } from '@/hooks/use-passenger-navigation';

import { mapLoginError, validateLogin, type LoginCredentials, type LoginStatus } from './login-model';
import { authActions, useAuth } from './session-store';

export function PassengerLoginScreen({
  initialStatus = 'default',
  signIn = ({ username, password }) => authActions.login(username, password),
}: {
  initialStatus?: LoginStatus;
  signIn?: (credentials: LoginCredentials) => Promise<void>;
}) {
  const nav = usePassengerNavigation();
  const logoutNotice = useAuth(state => state.logoutNotice);
  const [retryingLogout, setRetryingLogout] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState({ username: false, password: false });
  const [apiMessage, setApiMessage] = useState<string>();
  const [status, setStatus] = useState<LoginStatus>(initialStatus);
  const usernameRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const submitting = useRef(false);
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
      <StatusBar style="light" />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
          bounces={false}>
          <View style={styles.hero}>
            <OceVieBrand variant="horizontal" dark scale={1.08} />
            <View style={styles.hairline} accessible={false} />
          </View>
          <View style={styles.sheet}>
            <VoyageEntrance delay={40}>
              <View style={styles.intro}>
                <Text style={styles.title} accessibilityRole="header">Chào mừng bạn</Text>
                <Text style={styles.subtitle}>
                  Đăng nhập bằng tài khoản được cấp cho chuyến đi của bạn.
                </Text>
              </View>
            </VoyageEntrance>
            {message && (
              <View style={[styles.notice, isErrorNotice && styles.errorNotice]}>
                <Text
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                  style={[styles.noticeText, isErrorNotice && styles.errorNoticeText]}>
                  {message}
                </Text>
                {logoutNotice && (
                  <PassengerButton
                    label="Thử xóa lại dữ liệu phiên"
                    variant="text"
                    loading={retryingLogout}
                    disabled={busy || retryingLogout}
                    onPress={() => {
                      setRetryingLogout(true);
                      void authActions.retryLogoutPersistence().finally(() => setRetryingLogout(false));
                    }}
                  />
                )}
              </View>
            )}
            <View style={styles.form}>
              <OutlinedField
                label="Tên đăng nhập"
                value={username}
                onChangeText={handleUsernameChange}
                username
                error={touched.username ? errors.username : undefined}
                disabled={busy}
                inputRef={usernameRef}
                onBlur={() => setTouched(value => ({ ...value, username: true }))}
                onSubmitEditing={() => passwordRef.current?.focus()}
              />
              <OutlinedField
                label="Mật khẩu"
                value={password}
                onChangeText={handlePasswordChange}
                password
                error={touched.password ? errors.password : undefined}
                disabled={busy}
                inputRef={passwordRef}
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
              <PassengerButton
                label={status === 'offline' ? 'Thử lại' : 'Đăng nhập'}
                loadingLabel="Đang đăng nhập…"
                icon="arrow_forward"
                loading={busy}
                onPress={() => { void submit(); }}
              />
            </View>
            <View style={styles.footer}>
              <PassengerButton
                label="Chế độ thiết bị POS"
                variant="secondary"
                disabled={busy}
                onPress={() => { nav.openDetail('/pos-device' as Href); }}
              />
              <PassengerButton
                label="Hỗ trợ đăng nhập"
                variant="text"
                disabled={busy}
                onPress={() => { nav.openDetail('/support'); }}
              />
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: entry.background.dark },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: contentLayout.form,
    alignSelf: 'center',
  },
  hero: {
    paddingHorizontal: entry.spacing.screenX,
    paddingTop: entry.spacing.heroTop,
    paddingBottom: entry.spacing.heroBottom,
    alignItems: 'center',
    gap: 14,
  },
  hairline: {
    width: 36,
    height: 2,
    borderRadius: 1,
    backgroundColor: entry.accent.hairline,
    opacity: 0.85,
  },
  sheet: {
    flexGrow: 1,
    backgroundColor: entry.background.light,
    borderTopLeftRadius: entry.radius.sheet,
    borderTopRightRadius: entry.radius.sheet,
    paddingHorizontal: entry.spacing.screenX,
    paddingTop: 28,
    paddingBottom: 32,
    gap: 20,
  },
  intro: {
    gap: 6,
  },
  title: {
    ...entry.typography.title,
    color: entry.text.onLight,
  },
  subtitle: {
    ...entry.typography.subtitle,
    color: entry.text.onLightSecondary,
  },
  notice: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: entry.radius.notice,
    backgroundColor: entry.info.background,
    borderWidth: 1,
    borderColor: entry.info.border,
  },
  noticeText: {
    ...entry.typography.body,
    fontSize: 14,
    lineHeight: 20,
    color: entry.info.foreground,
  },
  errorNotice: {
    backgroundColor: entry.error.background,
    borderColor: entry.error.border,
  },
  errorNoticeText: {
    color: entry.error.foreground,
  },
  form: {
    gap: entry.spacing.formGap,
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
