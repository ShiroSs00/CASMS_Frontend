import { type ReactNode, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { LottieFeedback } from '@/components/motion/LottieFeedback';
import { brand, contentLayout, controls, lightTheme, spacing, typeScale } from '@/constants/ocevie';
import { useThemeTokens } from '@/design-system';
import { usePassengerLayout } from '@/hooks/use-passenger-layout';
import { hapticSelection } from '@/lib/haptics';
import { MaterialIcon, type MaterialIconName } from './MaterialIcon';
import { PassengerButton } from './PassengerButton';

export function SectionHeading({ title, action, onPress }: { title: string; action?: string; onPress?: () => void }) {
  const { colors } = useThemeTokens();
  return <View style={ui.sectionHeading}><Text accessibilityRole="header" style={[ui.sectionTitle, { color: colors.textPrimary }]}>{title}</Text>
    {action && onPress && <Pressable accessibilityRole="button" onPress={onPress} style={ui.textAction}><Text style={[ui.link, { color: colors.accent }]}>{action}</Text><MaterialIcon name="chevron_right" color={colors.accent} size={18} /></Pressable>}
  </View>;
}
export function EmptyState({ icon = 'explore', title, description, action, onPress }: { icon?: MaterialIconName; title: string; description?: string; action?: string; onPress?: () => void }) {
  const { colors } = useThemeTokens();
  const useLottieEmpty = icon === 'explore' || icon === 'sailing' || icon === 'directions_boat';
  return <View style={ui.empty}>
    {useLottieEmpty ? (
      <LottieFeedback kind="empty" size={68} />
    ) : (
      <View style={[ui.emptyIcon, { backgroundColor: colors.surfaceMuted }]}><MaterialIcon name={icon} size={32} color={colors.accent} /></View>
    )}
    <Text accessibilityRole="header" style={[ui.emptyTitle, { color: colors.textPrimary }]}>{title}</Text>{!!description && <Text style={[ui.emptyCopy, { color: colors.textSecondary }]}>{description}</Text>}
    {action && onPress && <PassengerButton label={action} onPress={onPress} variant="secondary" />}
  </View>;
}
export function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useThemeTokens();
  const [open, setOpen] = useState(false);
  return <View style={{ gap: open ? spacing.md : 0 }}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={ui.disclosure}>
      <Text style={[ui.body, { color: colors.textPrimary, flex: 1 }]}>{title}</Text><MaterialIcon name={open ? 'expand_less' : 'expand_more'} color={colors.accent} size={20} />
    </Pressable>{open ? children : null}
  </View>;
}
export function AmountRow({ label, value, prominent = false }: { label: string; value: string; prominent?: boolean }) {
  const { colors } = useThemeTokens();
  return <View style={ui.amountRow}><Text style={[ui.body, { color: colors.textSecondary }]}>{label}</Text><Text selectable style={[prominent ? ui.amount : ui.amountValue, { color: colors.textPrimary }]}>{value}</Text></View>;
}
export function ActionRow({ title, subtitle, icon, onPress, badge }: { title: string; subtitle?: string; icon: MaterialIconName; onPress: () => void; badge?: string }) {
  const { colors } = useThemeTokens();
  return <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={({ pressed }) => [ui.actionRow, { borderBottomColor: colors.divider }, pressed && { backgroundColor: colors.accentSoft }]}>
    <View style={[ui.actionIconWrap, { backgroundColor: colors.accentSoft }]}><MaterialIcon name={icon} color={colors.accent} size={20} /></View>
    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
      <Text style={[ui.body, { color: colors.textPrimary, fontWeight: '600' }]}>{title}</Text>
      {!!subtitle && <Text style={[ui.caption, { color: colors.textSecondary }]} numberOfLines={1}>{subtitle}</Text>}
    </View>
    {!!badge && <View style={[ui.actionBadge, { backgroundColor: colors.accentGoldSoft }]}><Text style={[ui.actionBadgeText, { color: colors.accentGoldText }]}>{badge}</Text></View>}
    <MaterialIcon name="chevron_right" color={colors.textSecondary} size={20} />
  </Pressable>;
}
export function SearchField({ value, onChangeText, placeholder }: { value: string; onChangeText: (value: string) => void; placeholder: string }) {
  const [focused, setFocused] = useState(false);
  return <View style={{ gap: spacing.sm }}><Text style={ui.caption}>{placeholder}</Text><View style={[ui.search, focused && { borderColor: brand.teal }]}><MaterialIcon name="search" color={lightTheme.textSecondary} size={22} />
    <TextInput accessibilityLabel={placeholder} placeholder={placeholder} placeholderTextColor={lightTheme.placeholder}
      value={value} onChangeText={onChangeText} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} style={ui.searchInput} returnKeyType="search" autoCorrect={false} />
    {!!value && <Pressable accessibilityRole="button" accessibilityLabel="Xóa tìm kiếm" onPress={() => onChangeText('')} style={ui.clear}><Text style={ui.link}>Xóa</Text></Pressable>}
  </View></View>;
}
export function FilterChips<T extends string>({ items, selected, onSelect }: { items: readonly { key: T; label: string }[]; selected: T; onSelect: (key: T) => void }) {
  const { isCompact } = usePassengerLayout();
  const distribute = items.length >= 2 && items.length <= 3 && !isCompact;
  if (distribute) {
    return (
      <View style={ui.chipsDistributed}>
        {items.map(item => (
          <Pressable
            key={item.key}
            accessibilityRole="button"
            accessibilityState={{ selected: item.key === selected }}
            onPress={() => {
              if (item.key !== selected) hapticSelection();
              onSelect(item.key);
            }}
            style={[ui.chip, ui.chipFlex, item.key === selected && ui.chipSelected]}>
            <Text style={[ui.chipText, item.key === selected && ui.chipTextSelected]} numberOfLines={2}>
              {item.label}
            </Text>
          </Pressable>
        ))}
      </View>
    );
  }
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={ui.chips}>
    {items.map(item => <Pressable key={item.key} accessibilityRole="button" accessibilityState={{ selected: item.key === selected }}
      onPress={() => {
        if (item.key !== selected) hapticSelection();
        onSelect(item.key);
      }} style={[ui.chip, item.key === selected && ui.chipSelected]}>
      <Text style={[ui.chipText, item.key === selected && ui.chipTextSelected]}>{item.label}</Text>
    </Pressable>)}
  </ScrollView>;
}
export { PassengerSheet } from './PassengerSheet';
export const ui = StyleSheet.create({
  content: { flexGrow: 1, width: '100%', maxWidth: contentLayout.passenger, alignSelf: 'center', paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.xl },
  card: {
    backgroundColor: lightTheme.surface,
    borderRadius: controls.cardRadius,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: lightTheme.divider,
    padding: spacing.lg,
    gap: spacing.md,
    shadowColor: brand.midnight,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  sectionHeading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  sectionTitle: { ...typeScale.section, color: brand.navy, flexShrink: 1 },
  title: { ...typeScale.title, color: brand.navy },
  body: { ...typeScale.body, color: lightTheme.textSecondary },
  caption: { ...typeScale.caption, color: lightTheme.textSecondary },
  amount: { ...typeScale.amount, color: brand.navy },
  amountValue: { ...typeScale.body, fontWeight: '600', color: brand.navy, fontVariant: ['tabular-nums'] },
  amountRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm },
  disclosure: { minHeight: controls.touch, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  actionRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.md, borderBottomWidth: 1, borderBottomColor: lightTheme.divider },
  actionIconWrap: { width: 38, height: 38, borderRadius: 12, borderCurve: 'continuous', backgroundColor: brand.tealSoft, alignItems: 'center', justifyContent: 'center' },
  actionBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: brand.goldSoft },
  actionBadgeText: { fontSize: 11, lineHeight: 14, fontWeight: '700', color: brand.goldDark },
  actionList: {
    backgroundColor: lightTheme.surface,
    borderRadius: controls.cardRadius,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: lightTheme.divider,
    overflow: 'hidden',
    shadowColor: brand.midnight,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  eyebrow: { fontSize: 12, lineHeight: 18, fontWeight: '600', letterSpacing: 1.5, color: brand.teal },
  textAction: { minHeight: controls.touch, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' },
  link: { fontSize: 13, lineHeight: 20, color: brand.teal, fontWeight: '600' },
  empty: { alignItems: 'center', paddingVertical: spacing.xxl, paddingHorizontal: spacing.lg, gap: spacing.md },
  emptyIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: lightTheme.surfaceHover },
  emptyTitle: { fontSize: 20, lineHeight: 28, color: brand.navy, fontWeight: '600', textAlign: 'center' },
  emptyCopy: { fontSize: 14, lineHeight: 23, color: lightTheme.textSecondary, textAlign: 'center', maxWidth: 340 },
  search: { minHeight: controls.buttonHeight, borderRadius: controls.radius, backgroundColor: lightTheme.surface, borderWidth: 1, borderColor: lightTheme.controlBorder, flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, gap: spacing.md },
  searchInput: { outlineWidth: 0, flex: 1, minWidth: 0, paddingVertical: spacing.md, fontSize: 16, color: brand.navy },
  clear: { minHeight: controls.touch, minWidth: controls.touch, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', gap: 8 },
  chipsDistributed: { flexDirection: 'row', gap: 8, width: '100%' },
  chip: { minHeight: controls.touch, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, borderCurve: 'continuous', backgroundColor: lightTheme.surface, borderWidth: 1, borderColor: lightTheme.divider, alignItems: 'center', justifyContent: 'center' },
  chipFlex: { flex: 1, paddingHorizontal: 10 },
  chipSelected: { backgroundColor: brand.tealSoft, borderColor: brand.teal },
  chipText: { fontSize: 13, lineHeight: 19, color: lightTheme.textSecondary, textAlign: 'center' },
  chipTextSelected: { color: brand.tealDark, fontWeight: '600' },
});
