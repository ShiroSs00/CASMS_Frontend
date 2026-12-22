import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, type TextInputInstance, View } from 'react-native';

import { OutlinedField } from '@/components/passenger/OutlinedField';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { ui } from '@/components/passenger/PassengerUI';
import { appEntryTokens as entry, spacing } from '@/constants/ocevie';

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
    <PassengerScaffold title="Khôi phục mật khẩu">
      <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        {notice && step === 'reset' && (
          <View style={styles.notice}>
            <Text style={styles.noticeText} accessibilityLiveRegion="polite">{notice}</Text>
          </View>
        )}
        {errorMessage && (
          <View style={styles.errorNotice}>
            <Text style={styles.errorText} accessibilityRole="alert" accessibilityLiveRegion="polite">
              {errorMessage}
            </Text>
          </View>
        )}

        {step === 'request' && (
          <View style={styles.section}>
            <Text style={ui.body}>
              Nhập số điện thoại đã đăng ký tài khoản hành khách OceVie để gửi yêu cầu đặt lại mật khẩu.
            </Text>
            <OutlinedField
              label="Số điện thoại"
              value={phone}
              onChangeText={value => { setPhone(value); setErrorMessage(undefined); }}
              error={touched.phone ? phoneError : undefined}
              disabled={busy}
              inputRef={phoneRef}
              onBlur={() => setTouched(value => ({ ...value, phone: true }))}
              onSubmitEditing={() => { void handleRequestRecovery(); }}
            />
            <PassengerButton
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
          </View>
        )}

        {step === 'reset' && (
          <View style={styles.section}>
            <Text style={ui.caption}>
              Nếu không nhận được mã, vui lòng kiểm tra số điện thoại hoặc liên hệ bộ phận hỗ trợ OceVie.
            </Text>
            <OutlinedField
              label="Số điện thoại"
              value={phone}
              onChangeText={value => { setPhone(value); setErrorMessage(undefined); }}
              error={touched.phone ? phoneError : undefined}
              disabled={busy}
              inputRef={phoneRef}
              onBlur={() => setTouched(value => ({ ...value, phone: true }))}
              onSubmitEditing={() => codeRef.current?.focus()}
            />
            <OutlinedField
              label="Mã xác nhận"
              value={code}
              onChangeText={value => { setCode(value); setErrorMessage(undefined); }}
              error={touched.code ? resetErrors.code : undefined}
              disabled={busy}
              inputRef={codeRef}
              onBlur={() => setTouched(value => ({ ...value, code: true }))}
              onSubmitEditing={() => passwordRef.current?.focus()}
            />
            <OutlinedField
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
            <OutlinedField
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
            <PassengerButton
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
          </View>
        )}

        {step === 'done' && (
          <View style={styles.section}>
            <View style={styles.notice}>
              <Text style={styles.noticeText} accessibilityLiveRegion="polite">
                Mật khẩu đã được cập nhật. Vui lòng đăng nhập lại bằng mật khẩu mới.
              </Text>
            </View>
            <PassengerButton
              label="Quay về đăng nhập"
              onPress={() => { router.replace('/login'); }}
            />
          </View>
        )}
      </ScrollView>
    </PassengerScaffold>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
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
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: entry.radius.notice,
    backgroundColor: entry.error.background,
    borderWidth: 1,
    borderColor: entry.error.border,
  },
  errorText: {
    ...entry.typography.body,
    fontSize: 14,
    lineHeight: 20,
    color: entry.error.foreground,
  },
});
