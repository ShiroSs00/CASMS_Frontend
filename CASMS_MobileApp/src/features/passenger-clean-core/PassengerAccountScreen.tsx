import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { SlidingSegmentedControl, VoyageLoadingSkeleton, staggerDelay } from '@/components/motion/MotionPrimitives';
import { HorizonLineReveal } from '@/components/motion/OceVieMotifs';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { PassengerSheet } from '@/components/passenger/PassengerSheet';
import { ActionRow, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { StatusBanner } from '@/components/passenger/StatusBanner';
import { VoyageEntrance } from '@/components/passenger/VoyageEntrance';
import { AppInput, PrimaryButton, SecondaryButton, space, typography, useDesignSystem } from '@/design-system';
import { authActions, useAuth } from '@/features/auth/session-store';
import { ApiError } from '@/lib/api';

import {
  useChangePassengerPasswordMutation,
  usePassengerProfileQuery,
  usePassengerScope,
  useUpdatePassengerProfileMutation,
} from './passenger-clean-core-hooks';
import { ErrorBlock, initialsFromName, isSameLiveScope, THEME_OPTIONS } from './passenger-screen-helpers';

export function CleanCoreAccountScreen() {
  const router = useRouter();
  const { preference, setPreference, tokens } = useDesignSystem();
  const { colors } = tokens;
  const { scope } = usePassengerScope();
  const session = useAuth(state => state.session);
  const profile = usePassengerProfileQuery();
  const updateProfile = useUpdatePassengerProfileMutation();
  const changePassword = useChangePassengerPasswordMutation();

  const [fullNameDraft, setFullNameDraft] = useState('');
  const [emailDraft, setEmailDraft] = useState('');
  const [profileNotice, setProfileNotice] = useState<string>();
  const [editingProfile, setEditingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordNotice, setPasswordNotice] = useState<string>();
  const [changingPassword, setChangingPassword] = useState(false);
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const profileLockRef = useRef(false);
  const passwordLockRef = useRef(false);
  const logoutLockRef = useRef(false);

  function startEdit() {
    setFullNameDraft(profile.data?.fullName ?? '');
    setEmailDraft(profile.data?.personalEmail ?? '');
    setProfileNotice(undefined);
    setEditingProfile(true);
  }

  function closePasswordSheet() {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPasswordNotice(undefined);
    setChangingPassword(false);
  }

  async function saveProfile() {
    if (profileLockRef.current || !profile.data || !scope) return;
    const trimmedName = fullNameDraft.trim();
    const trimmedEmail = emailDraft.trim();
    if (trimmedName.length > 200) {
      setProfileNotice('Họ và tên tối đa 200 ký tự.');
      return;
    }
    if (trimmedEmail.length > 254) {
      setProfileNotice('Email tối đa 254 ký tự.');
      return;
    }
    const originatingScope = scope;
    if (!isSameLiveScope(originatingScope)) return;

    profileLockRef.current = true;
    setProfileNotice(undefined);
    try {
      await updateProfile.mutateAsync({
        revision: profile.data.revision,
        fullName: trimmedName || null,
        dateOfBirth: profile.data.dateOfBirth,
        nationality: profile.data.nationality,
        personalEmail: trimmedEmail || null,
      });
      if (!isSameLiveScope(originatingScope)) return;
      setEditingProfile(false);
      setProfileNotice('Đã cập nhật thông tin hồ sơ.');
    } catch (error) {
      if (!isSameLiveScope(originatingScope)) return;
      if (error instanceof ApiError && error.status === 409) {
        void profile.refetch();
        setProfileNotice('Hồ sơ vừa được cập nhật nơi khác. Vui lòng kiểm tra lại và lưu.');
      } else {
        setProfileNotice(error instanceof ApiError ? error.message : 'Không thể cập nhật hồ sơ lúc này.');
      }
    } finally {
      profileLockRef.current = false;
    }
  }

  async function submitPasswordChange() {
    if (passwordLockRef.current || !scope) return;
    if (!currentPassword || !newPassword) {
      setPasswordNotice('Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới.');
      return;
    }
    if (newPassword.length > 72 || currentPassword.length > 72) {
      setPasswordNotice('Mật khẩu vượt quá độ dài tối đa 72 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordNotice('Mật khẩu xác nhận không khớp.');
      return;
    }
    const originatingScope = scope;
    if (!isSameLiveScope(originatingScope)) return;

    passwordLockRef.current = true;
    setPasswordNotice(undefined);
    try {
      await changePassword.mutateAsync({ currentPassword, newPassword });
      if (!isSameLiveScope(originatingScope)) return;
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setChangingPassword(false);
      await authActions.logout();
    } catch (error) {
      if (!isSameLiveScope(originatingScope)) return;
      setPasswordNotice(error instanceof ApiError ? error.message : 'Không thể đổi mật khẩu lúc này.');
    } finally {
      passwordLockRef.current = false;
    }
  }

  const displayName = profile.data?.fullName ?? session?.user.username ?? 'Hành khách';

  return (
    <PassengerScaffold title="Tài khoản">
      <ScrollView
        contentContainerStyle={ui.content}
        refreshControl={<RefreshControl refreshing={profile.isFetching} onRefresh={() => { void profile.refetch(); }} tintColor={colors.accent} />}>
        {profile.isLoading && !profile.data ? (
          <VoyageLoadingSkeleton label="Đang tải hồ sơ hành khách…" />
        ) : profile.error ? (
          <ErrorBlock error={profile.error} onRetry={() => { void profile.refetch(); }} />
        ) : (
          <VoyageEntrance variant="hero">
            <View style={styles.editorialProfileSection}>
              <View style={styles.profileHeader}>
                <View style={[styles.avatar, { backgroundColor: colors.heroSurface, borderColor: colors.accentGold }]}>
                  <Text style={[styles.avatarText, { color: colors.textOnHero }]}>{initialsFromName(displayName)}</Text>
                </View>
                <View style={styles.profileInfo}>
                  <Text style={[typography.h1, { color: colors.textPrimary }]}>{displayName}</Text>
                  <Text style={[typography.caption, { color: colors.textSecondary }]}>
                    @{profile.data?.username ?? session?.user.username}
                  </Text>
                </View>
              </View>

              <View style={[styles.profileMetaList, { borderTopColor: colors.divider }]}>
                <HorizonLineReveal tone="teal" width={132} />
                <Text style={[typography.caption, { color: colors.textSecondary, fontVariant: ['tabular-nums'] }]}>
                  Số điện thoại: {profile.data?.normalizedPhone ?? 'Chưa cập nhật'}
                </Text>
                <Text style={[typography.caption, { color: colors.textSecondary }]}>
                  Email: {profile.data?.personalEmail ?? 'Chưa cập nhật'}
                </Text>
              </View>

              {profileNotice && (
                <StatusBanner
                  tone={profileNotice.startsWith('Đã cập nhật') ? 'success' : 'error'}
                  message={profileNotice}
                />
              )}
            </View>
          </VoyageEntrance>
        )}

        {/* Grouped native account & voyage rows */}
        <VoyageEntrance delay={staggerDelay(1)}>
          <View style={[styles.borderlessList, { borderTopColor: colors.divider }]}>
            {profile.data && (
              <ActionRow title="Chỉnh sửa hồ sơ" icon="person" onPress={startEdit} />
            )}
            <ActionRow title="Đặt chỗ của tôi" icon="assignment_ind" onPress={() => router.push('/passenger-bookings')} />
            <ActionRow title="Gói & quyền lợi cá nhân" icon="room_service" onPress={() => router.push('/passenger-packages')} />
            <ActionRow
              title="Đổi mật khẩu"
              icon="lock"
              onPress={() => {
                setPasswordNotice(undefined);
                setChangingPassword(true);
              }}
            />
            <ActionRow title="Hỗ trợ hành khách" icon="support_agent" onPress={() => router.push('/support')} />
          </View>
        </VoyageEntrance>

        {/* Borderless Appearance section */}
        <VoyageEntrance delay={staggerDelay(2)}>
          <View style={[styles.editorialDividerSection, { borderTopColor: colors.divider }]}>
            <SectionHeading title="Giao diện" />
            <SlidingSegmentedControl
              items={THEME_OPTIONS}
              selected={preference}
              onSelect={setPreference}
              tone={colors.scheme === 'dark' ? 'navy' : 'light'}
            />
          </View>
        </VoyageEntrance>

        <SecondaryButton
          label="Đăng xuất"
          tone="danger"
          loading={loggingOut}
          disabled={loggingOut}
          onPress={() => setConfirmLogoutOpen(true)}
        />
      </ScrollView>

      <PassengerSheet
        visible={confirmLogoutOpen}
        title="Xác nhận đăng xuất"
        dismissible={!loggingOut}
        onClose={() => setConfirmLogoutOpen(false)}>
        <View style={styles.form}>
          <Text style={[typography.body, { color: colors.textSecondary }]}>
            Bạn có chắc chắn muốn đăng xuất khỏi tài khoản hành khách trên thiết bị này không?
          </Text>
          <SecondaryButton
            label={loggingOut ? 'Đang đăng xuất…' : 'Xác nhận đăng xuất'}
            tone="danger"
            loading={loggingOut}
            disabled={loggingOut}
            onPress={() => {
              if (logoutLockRef.current) return;
              logoutLockRef.current = true;
              setCurrentPassword('');
              setNewPassword('');
              setConfirmPassword('');
              setLoggingOut(true);
              void authActions.logout().finally(() => {
                logoutLockRef.current = false;
                setLoggingOut(false);
                setConfirmLogoutOpen(false);
              });
            }}
          />
          <PassengerButton
            label="Ở lại"
            variant="text"
            disabled={loggingOut}
            onPress={() => setConfirmLogoutOpen(false)}
          />
        </View>
      </PassengerSheet>

      <PassengerSheet
        visible={editingProfile}
        title="Chỉnh sửa hồ sơ"
        dismissible={!updateProfile.isPending}
        onClose={() => setEditingProfile(false)}>
        <View style={styles.form}>
          <AppInput
            label="Họ và tên"
            value={fullNameDraft}
            onChangeText={setFullNameDraft}
            icon="person"
            autoCapitalize="words"
          />
          <AppInput
            label="Email cá nhân"
            value={emailDraft}
            onChangeText={setEmailDraft}
            icon="mail"
            keyboardType="email-address"
            onSubmitEditing={() => { void saveProfile(); }}
          />
          {profileNotice && !profileNotice.startsWith('Đã cập nhật') && (
            <StatusBanner tone="error" message={profileNotice} />
          )}
          <PrimaryButton label="Lưu hồ sơ" loading={updateProfile.isPending} onPress={() => { void saveProfile(); }} />
          <PassengerButton label="Hủy" variant="text" onPress={() => setEditingProfile(false)} />
        </View>
      </PassengerSheet>

      <PassengerSheet
        visible={changingPassword}
        title="Đổi mật khẩu"
        dismissible={!changePassword.isPending}
        onClose={closePasswordSheet}>
        <View style={styles.form}>
          <AppInput
            label="Mật khẩu hiện tại"
            value={currentPassword}
            onChangeText={setCurrentPassword}
            password
          />
          <AppInput
            label="Mật khẩu mới"
            value={newPassword}
            onChangeText={setNewPassword}
            password
          />
          <AppInput
            label="Xác nhận mật khẩu mới"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            password
            onSubmitEditing={() => { void submitPasswordChange(); }}
          />
          {passwordNotice && <StatusBanner tone="error" message={passwordNotice} />}
          <PrimaryButton
            label="Đổi mật khẩu & đăng nhập lại"
            loading={changePassword.isPending}
            onPress={() => { void submitPasswordChange(); }}
          />
          <PassengerButton label="Hủy" variant="text" onPress={closePasswordSheet} />
        </View>
      </PassengerSheet>
    </PassengerScaffold>
  );
}

const styles = StyleSheet.create({
  editorialProfileSection: {
    gap: space.md,
    paddingVertical: space.xs,
  },
  profileHeader: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 18, lineHeight: 22, fontWeight: '700' },
  profileInfo: { flex: 1, minWidth: 0, gap: 2 },
  profileMetaList: {
    gap: 4,
    paddingTop: space.xs,
    borderTopWidth: 1,
  },
  form: { gap: space.sm, marginTop: space.xxs },
  editorialDividerSection: {
    borderTopWidth: 1,
    paddingTop: space.lg,
    gap: space.sm,
  },
  borderlessList: {
    borderTopWidth: 1,
    marginHorizontal: -space.xs,
  },
});
