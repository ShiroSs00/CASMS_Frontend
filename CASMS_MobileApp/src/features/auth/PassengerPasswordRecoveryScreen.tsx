import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, type TextInputInstance, View } from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { StatusBanner } from '@/components/passenger/StatusBanner';
import { ui } from '@/components/passenger/PassengerUI';
import { AppInput, BentoCard, PrimaryButton, space, typography, useThemeTokens } from '@/design-system';

import {
  GENERIC_RECOVERY_MESSAGE,
  mapRecoveryError,
  requestPasswordRecovery,
  resetPassengerPassword,
  validatePhone,
  validateResetPassword,
} from './password-recovery';

type Step = 'request' | 'reset' | 'done';

export function PassengerPasswordRecoveryScreen() {
  const router = useRouter();
  const { colors } = useThemeTokens();
  const [step, setStep] = useState<Step>('request');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [touched, setTouched] = useState({ phone: false, code: false, newPassword: false, confirmPassword: false });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [errorMessage, setErrorMessage] = useState<string>();
  const submitting = useRef(false);
  const phoneRef = useRef<TextInputInstance>(null);
  const codeRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const confirmRef = useRef<TextInputInstance>(null);

  const phoneError = validatePhone(phone);
  const resetErrors = validateResetPassword(code, newPassword, confirmPassword);

  async function handleRequestRecovery() {
    if (submitting.current || busy) return;
    setTouched(value => ({ ...value, phone: true }));
    if (phoneError) {
      phoneRef.current?.focus();
      return;
    }
    submitting.current = true;
    setBusy(true);
    setErrorMessage(undefined);
    try {
      const response = await requestPasswordRecovery(phone);
      setNotice(response.message || GENERIC_RECOVERY_MESSAGE);
      setStep('reset');
    } catch (error) {
      setErrorMessage(mapRecoveryError(error));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function handleResetPassword() {
    if (submitting.current || busy) return;
    setTouched({ phone: true, code: true, newPassword: true, confirmPassword: true });
    if (phoneError || resetErrors.code || resetErrors.newPassword || resetErrors.confirmPassword) {
      (resetErrors.code ? codeRef : resetErrors.newPassword ? passwordRef : confirmRef).current?.focus();
      return;
    }
    submitting.current = true;
    setBusy(true);
    setErrorMessage(undefined);
    try {
      await resetPassengerPassword({ phone, code, newPassword });
      setCode('');
      setNewPassword('');
      setConfirmPassword('');
      setStep('done');
    } catch (error) {
      setErrorMessage(mapRecoveryError(error));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <PassengerScaffold title="Khôi phục mật khẩu" detail>
      <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        {notice && step === 'reset' && <StatusBanner tone="info" message={notice} />}
        {errorMessage && <StatusBanner tone="error" message={errorMessage} />}

        {step === 'request' && (
          <BentoCard variant="glass" density="spacious">
            <Text style={[typography.body, { color: colors.textSecondary }]}>
              Nhập số điện thoại đã đăng ký để nhận mã đặt lại mật khẩu.
            </Text>
            <AppInput
              label="Số điện thoại"
              value={phone}
              onChangeText={value => { setPhone(value); setErrorMessage(undefined); }}
              icon="person"
              keyboardType="phone-pad"
              error={touched.phone ? phoneError : undefined}
              disabled={busy}
              inputRef={phoneRef}
              onBlur={() => setTouched(value => ({ ...value, phone: true }))}
              onSubmitEditing={() => { void handleRequestRecovery(); }}
            />
            <PrimaryButton
              label="Gửi yêu cầu khôi phục"
              loadingLabel="Đang gửi yêu cầu…"
              loading={busy}
              onPress={() => { void handleRequestRecovery(); }}
            />
            <PassengerButton
              label="Đã có mã xác nhận"
              variant="text"
              disabled={busy}
              onPress={() => { setErrorMessage(undefined); setStep('reset'); }}
            />
          </BentoCard>
        )}

        {step === 'reset' && (
          <BentoCard variant="glass" density="spacious">
            <AppInput
              label="Số điện thoại"
              value={phone}
              onChangeText={value => { setPhone(value); setErrorMessage(undefined); }}
              icon="person"
              keyboardType="phone-pad"
              error={touched.phone ? phoneError : undefined}
              disabled={busy}
              inputRef={phoneRef}
              onBlur={() => setTouched(value => ({ ...value, phone: true }))}
              onSubmitEditing={() => codeRef.current?.focus()}
            />
            <AppInput
              label="Mã xác nhận"
              value={code}
              onChangeText={value => { setCode(value); setErrorMessage(undefined); }}
              error={touched.code ? resetErrors.code : undefined}
              disabled={busy}
              inputRef={codeRef}
              onBlur={() => setTouched(value => ({ ...value, code: true }))}
              onSubmitEditing={() => passwordRef.current?.focus()}
            />
            <AppInput
              label="Mật khẩu mới"
              value={newPassword}
              onChangeText={value => { setNewPassword(value); setErrorMessage(undefined); }}
              password
              error={touched.newPassword ? resetErrors.newPassword : undefined}
              disabled={busy}
              inputRef={passwordRef}
              onBlur={() => setTouched(value => ({ ...value, newPassword: true }))}
              onSubmitEditing={() => confirmRef.current?.focus()}
            />
            <AppInput
              label="Xác nhận mật khẩu mới"
              value={confirmPassword}
              onChangeText={value => { setConfirmPassword(value); setErrorMessage(undefined); }}
              password
              error={touched.confirmPassword ? resetErrors.confirmPassword : undefined}
              disabled={busy}
              inputRef={confirmRef}
              onBlur={() => setTouched(value => ({ ...value, confirmPassword: true }))}
              onSubmitEditing={() => { void handleResetPassword(); }}
            />
            <PrimaryButton
              label="Đặt lại mật khẩu"
              loadingLabel="Đang cập nhật…"
              loading={busy}
              onPress={() => { void handleResetPassword(); }}
            />
            <PassengerButton
              label="Gửi lại yêu cầu"
              variant="text"
              disabled={busy}
              onPress={() => { setErrorMessage(undefined); setStep('request'); }}
            />
          </BentoCard>
        )}

        {step === 'done' && (
          <View style={styles.section}>
            <StatusBanner
              tone="success"
              title="Đã cập nhật mật khẩu"
              message="Đăng nhập lại bằng mật khẩu mới của bạn."
            />
            <PrimaryButton label="Quay về đăng nhập" onPress={() => { router.replace('/login'); }} />
          </View>
        )}
      </ScrollView>
    </PassengerScaffold>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.md },
});
