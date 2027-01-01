import { useState, type Ref } from 'react';
import { type KeyboardTypeOptions, Pressable, StyleSheet, Text, TextInput, type TextInputInstance, View } from 'react-native';

import { controls } from '@/constants/ocevie';
import { useThemeTokens } from '@/design-system';

import { MaterialIcon, type MaterialIconName } from './MaterialIcon';

export function OutlinedField({
  label,
  value,
  onChangeText,
  helper = '',
  placeholder,
  error,
  icon,
  keyboardType,
  password = false,
  username = false,
  disabled = false,
  multiline = false,
  numberOfLines,
  rawCode = false,
  onFocus,
  onBlur,
  onSubmitEditing,
  inputRef,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  helper?: string;
  placeholder?: string;
  error?: string;
  icon?: MaterialIconName;
  keyboardType?: KeyboardTypeOptions;
  password?: boolean;
  username?: boolean;
  disabled?: boolean;
  multiline?: boolean;
  numberOfLines?: number;
  rawCode?: boolean;
  onFocus?: () => void;
  onBlur: () => void;
  onSubmitEditing: () => void;
  inputRef?: Ref<TextInputInstance>;
}) {
  const { colors, radii, typography } = useThemeTokens();
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  const borderColor = disabled
    ? colors.divider
    : error
      ? colors.status.error.fg
      : focused
        ? colors.focusRing
        : colors.borderStrong;
  const iconColor = disabled
    ? colors.textTertiary
    : error
      ? colors.status.error.fg
      : focused
        ? colors.accent
        : colors.textSecondary;
  const fieldBackground = disabled
    ? colors.surfaceMuted
    : focused
      ? colors.surfaceElevated
      : colors.surface;

  return (
    <View style={styles.group}>
      <Text style={[typography.label, { color: disabled ? colors.textTertiary : colors.textPrimary }]}>{label}</Text>
      <View style={[styles.field, multiline && styles.fieldMultiline, { borderRadius: radii.md, borderColor, backgroundColor: fieldBackground }]}>
        <MaterialIcon
          name={password ? 'lock' : icon ?? (username ? 'person' : 'mail')}
          color={iconColor}
          size={20}
        />
        <TextInput
          placeholder={placeholder}
          placeholderTextColor={colors.textTertiary}
          ref={inputRef}
          style={[styles.input, multiline && styles.inputMultiline, { color: disabled ? colors.textTertiary : colors.textPrimary }]}
          value={value}
          onChangeText={onChangeText}
          onFocus={() => { setFocused(true); onFocus?.(); }}
          onBlur={() => { setFocused(false); onBlur(); }}
          onSubmitEditing={onSubmitEditing}
          editable={!disabled}
          multiline={multiline}
          numberOfLines={numberOfLines}
          textAlignVertical={multiline ? 'top' : 'center'}
          accessibilityLabel={label}
          accessibilityHint={error || helper || undefined}
          accessibilityState={{ disabled }}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={!rawCode && !password && !username}
          importantForAutofill={rawCode ? 'no' : 'auto'}
          keyboardType={
            keyboardType
            ?? (rawCode && !multiline ? 'visible-password' : password || username || icon ? 'default' : 'email-address')
          }
          autoComplete={rawCode ? 'off' : password ? 'current-password' : username ? 'username' : icon ? 'off' : 'email'}
          textContentType={rawCode ? 'none' : password ? 'password' : username ? 'username' : icon ? 'none' : 'emailAddress'}
          secureTextEntry={password && !visible}
          returnKeyType={multiline ? 'default' : password ? 'go' : 'next'}
          submitBehavior={multiline ? 'newline' : password ? 'blurAndSubmit' : 'submit'}
          selectionColor={colors.accent}
        />
        {password && (
          <Pressable
            disabled={disabled}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityState={{ disabled }}
            accessibilityLabel={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
            accessibilityHint={visible ? 'Chạm để ẩn mật khẩu' : 'Chạm để hiện mật khẩu'}
            onPress={() => setVisible(current => !current)}
            android_ripple={{ color: colors.accentSoft, borderless: true }}
            style={({ pressed }) => [styles.eye, pressed && !disabled && { backgroundColor: colors.accentSoft }]}>
            <MaterialIcon
              name={visible ? 'visibility_off' : 'visibility'}
              color={disabled ? colors.textTertiary : colors.textSecondary}
              size={20}
            />
          </Pressable>
        )}
      </View>
      {!!(error || helper) && (
        <Text
          style={[typography.caption, styles.helper, { color: error ? colors.status.error.fg : colors.textSecondary }]}
          accessibilityRole={error ? 'alert' : undefined}
          accessibilityLiveRegion="polite">
          {error || helper}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 6 },
  field: {
    minHeight: 54,
    borderWidth: 1.5,
    paddingLeft: 14,
    paddingRight: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  fieldMultiline: {
    alignItems: 'flex-start',
    paddingTop: 12,
    paddingBottom: 10,
  },
  input: {
    outlineWidth: 0,
    flex: 1,
    minWidth: 0,
    minHeight: controls.touch,
    fontSize: 16,
    lineHeight: 22,
    paddingVertical: 12,
  },
  inputMultiline: {
    minHeight: 88,
    paddingTop: 0,
    fontSize: 14,
    lineHeight: 20,
  },
  helper: { paddingHorizontal: 4 },
  eye: {
    width: controls.touch,
    height: controls.touch,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
