import { useState, type Ref } from 'react';
import { Pressable, StyleSheet, Text, TextInput, type TextInputInstance, View } from 'react-native';

import { appEntryTokens as entry, controls } from '@/constants/ocevie';
import { passengerLightColors as colors } from '@/constants/passenger-light-theme';

import { MaterialIcon } from './MaterialIcon';

export function OutlinedField({
  label,
  value,
  onChangeText,
  helper = '',
  placeholder,
  error,
  password = false,
  username = false,
  disabled = false,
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
  password?: boolean;
  username?: boolean;
  disabled?: boolean;
  onBlur: () => void;
  onSubmitEditing: () => void;
  inputRef?: Ref<TextInputInstance>;
}) {
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  const borderColor = disabled
    ? entry.disabled.border
    : error
      ? entry.error.foreground
      : focused
        ? entry.focus.border
        : entry.border.control;
  const iconColor = disabled
    ? entry.disabled.text
    : error
      ? entry.error.foreground
      : focused
        ? entry.focus.border
        : colors.onSurfaceVariant;
  const fieldBackground = disabled
    ? entry.disabled.background
    : focused
      ? entry.focus.surface
      : entry.surface.light;

  return (
    <View style={styles.group}>
      <Text style={[styles.label, disabled && styles.labelDisabled]}>{label}</Text>
      <View style={[styles.field, { borderColor, backgroundColor: fieldBackground }]}>
        <MaterialIcon
          name={password ? 'lock' : username ? 'person' : 'mail'}
          color={iconColor}
          size={20}
        />
        <TextInput
          placeholder={placeholder}
          placeholderTextColor={colors.placeholder}
          ref={inputRef}
          style={[styles.input, disabled && styles.inputDisabled]}
          value={value}
          onChangeText={onChangeText}
          onFocus={() => setFocused(true)}
          onBlur={() => { setFocused(false); onBlur(); }}
          onSubmitEditing={onSubmitEditing}
          editable={!disabled}
          accessibilityLabel={label}
          accessibilityHint={error || helper || undefined}
          accessibilityState={{ disabled }}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType={password || username ? 'default' : 'email-address'}
          autoComplete={password ? 'current-password' : username ? 'username' : 'email'}
          textContentType={password ? 'password' : username ? 'username' : 'emailAddress'}
          secureTextEntry={password && !visible}
          returnKeyType={password ? 'go' : 'next'}
          submitBehavior={password ? 'blurAndSubmit' : 'submit'}
          selectionColor={colors.secondary}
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
            android_ripple={{ color: colors.secondaryContainer, borderless: true }}
            style={({ pressed }) => [styles.eye, pressed && !disabled && styles.eyePressed]}>
            <MaterialIcon
              name={visible ? 'visibility_off' : 'visibility'}
              color={disabled ? entry.disabled.text : colors.onSurfaceVariant}
              size={20}
            />
          </Pressable>
        )}
      </View>
      {!!(error || helper) && (
        <Text
          style={[styles.helper, error && styles.error]}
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
    borderRadius: entry.radius.field,
    borderWidth: 1.5,
    paddingLeft: 14,
    paddingRight: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  input: {
    outlineWidth: 0,
    flex: 1,
    minWidth: 0,
    minHeight: controls.touch,
    color: colors.onSurface,
    fontSize: 16,
    lineHeight: 22,
    paddingVertical: 12,
  },
  inputDisabled: { color: entry.disabled.text },
  label: { ...entry.typography.label, color: colors.onSurface },
  labelDisabled: { color: entry.disabled.text },
  helper: { paddingHorizontal: 4, ...entry.typography.helper, color: colors.onSurfaceVariant },
  error: { color: entry.error.foreground },
  eye: {
    width: controls.touch,
    height: controls.touch,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyePressed: { backgroundColor: colors.secondaryContainer },
});
