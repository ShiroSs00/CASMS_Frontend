import { type Ref, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputInstance,
  type TextInputProps,
  View,
} from 'react-native';

import { MaterialIcon, type MaterialIconName } from '@/components/passenger/MaterialIcon';

import { useThemeTokens } from './ThemeContext';

/**
 * Light & Dark Mode aware input primitive with high-contrast focus ring,
 * optional leading icon, password visibility toggle, and accessible error state.
 */
export function AppInput({
  label,
  value,
  onChangeText,
  placeholder,
  helper,
  error,
  icon,
  password = false,
  disabled = false,
  inputRef,
  onFocus,
  onBlur,
  onSubmitEditing,
  keyboardType,
  autoCapitalize = 'none',
  returnKeyType,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  helper?: string;
  error?: string;
  icon?: MaterialIconName;
  password?: boolean;
  disabled?: boolean;
  inputRef?: Ref<TextInputInstance>;
  onFocus?: () => void;
  onBlur?: () => void;
  onSubmitEditing?: () => void;
  keyboardType?: TextInputProps['keyboardType'];
  autoCapitalize?: TextInputProps['autoCapitalize'];
  returnKeyType?: TextInputProps['returnKeyType'];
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

  const fieldBg = disabled
    ? colors.surfaceMuted
    : focused
      ? colors.surfaceElevated
      : colors.surface;

  const resolvedIcon: MaterialIconName | undefined = icon ?? (password ? 'lock' : undefined);

  return (
    <View style={styles.group}>
      <Text style={[typography.label, { color: disabled ? colors.textTertiary : colors.textPrimary }]}>
        {label}
      </Text>
      <View
        style={[
          styles.field,
          {
            borderRadius: radii.md,
            borderColor,
            backgroundColor: fieldBg,
          },
        ]}>
        {resolvedIcon && <MaterialIcon name={resolvedIcon} color={iconColor} size={20} />}
        <TextInput
          ref={inputRef}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.textTertiary}
          editable={!disabled}
          secureTextEntry={password && !visible}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          keyboardType={keyboardType}
          returnKeyType={returnKeyType ?? (password ? 'go' : 'next')}
          onFocus={() => {
            setFocused(true);
            onFocus?.();
          }}
          onBlur={() => {
            setFocused(false);
            onBlur?.();
          }}
          onSubmitEditing={onSubmitEditing}
          selectionColor={colors.accent}
          accessibilityLabel={label}
          accessibilityHint={error || helper || undefined}
          accessibilityState={{ disabled }}
          style={[
            styles.input,
            { color: disabled ? colors.textTertiary : colors.textPrimary },
          ]}
        />
        {password && (
          <Pressable
            disabled={disabled}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
            onPress={() => setVisible(v => !v)}
            style={styles.eye}>
            <MaterialIcon
              name={visible ? 'visibility_off' : 'visibility'}
              color={colors.textSecondary}
              size={20}
            />
          </Pressable>
        )}
      </View>
      {!!(error || helper) && (
        <Text
          style={[
            typography.caption,
            styles.helper,
            { color: error ? colors.status.error.fg : colors.textSecondary },
          ]}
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
    minHeight: 52,
    borderWidth: 1.5,
    borderCurve: 'continuous',
    paddingLeft: 14,
    paddingRight: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  input: {
    outlineWidth: 0,
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    fontSize: 16,
    lineHeight: 22,
    paddingVertical: 11,
  },
  eye: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  helper: { paddingHorizontal: 4 },
});
