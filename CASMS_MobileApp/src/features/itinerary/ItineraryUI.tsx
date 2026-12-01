import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcon, type MaterialIconName } from '@/components/passenger/MaterialIcon';
import { passengerLightColors as colors } from '@/constants/passenger-light-theme';
import { brand, controls, lightTheme, spacing, statusColors, typeScale } from '@/constants/ocevie';
import { voyage } from '@/constants/voyage';
import { usePassengerLayout } from '@/hooks/use-passenger-layout';

export function InfoRow({ title, subtitle, icon, onPress, timeline = false, selected }: { title: string; subtitle: string; icon: MaterialIconName; onPress?: () => void; timeline?: boolean; selected?: boolean }) {
  const content = <>{timeline ? <View accessible={false} style={styles.timelineTrack}><View style={styles.timelineDot} /><View style={styles.timelineLine} /></View>
    : <View style={styles.rowIcon}><MaterialIcon name={icon} color={colors.secondary} size={22} /></View>}<View style={styles.grow}><Text style={styles.rowTitle}>{title}</Text><Text style={styles.small}>{subtitle}</Text></View>{onPress && <MaterialIcon name="chevron_right" color={colors.onSurfaceVariant} size={20} />}</>;
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel={[title, subtitle].filter(Boolean).join('. ')}
    accessibilityState={selected === undefined ? undefined : { selected }} onPress={onPress} android_ripple={{ color: colors.secondaryContainer }}
    style={({ pressed }) => [styles.row, timeline && styles.timelineRow, pressed && styles.pressed]}>{content}</Pressable> : <View style={[styles.row, timeline && styles.timelineRow]}>{content}</View>;
}

export function TimelineItem({
  label,
  planned,
  actual,
  emphasis = 'default',
  last = false,
}: {
  label: string;
  planned: string;
  actual?: string | null;
  emphasis?: 'default' | 'alert';
  last?: boolean;
}) {
  const isAlert = emphasis === 'alert';
  return (
    <View style={styles.tlItem}>
      <View accessible={false} style={styles.tlTrack}>
        <View style={[styles.tlDot, isAlert && styles.tlDotAlert]} />
        {!last && <View style={styles.tlLine} />}
      </View>
      <View style={[styles.tlBody, isAlert && styles.tlBodyAlert]}>
        <Text style={[styles.tlLabel, isAlert && styles.tlLabelAlert]}>{label}</Text>
        <Text style={[styles.tlTime, isAlert && styles.tlTimeAlert]}>{planned}</Text>
        {!!actual && <Text style={styles.tlActual}>Thực tế: {actual}</Text>}
      </View>
    </View>
  );
}

export function SmallButton({ label, icon, onPress, active = false }: { label: string; icon: MaterialIconName; onPress: () => void; active?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={active ? { selected: true } : undefined}
      onPress={onPress}
      style={({ pressed }) => [styles.tool, active && styles.toolActive, pressed && styles.pressed]}>
      <MaterialIcon name={icon} color={active ? brand.navy : colors.secondary} size={17} />
      <Text style={[styles.toolText, active && styles.toolTextActive]}>{label}</Text>
    </Pressable>
  );
}

export function Facts({ items }: { items: [string, string][] }) {
  const { isCompact } = usePassengerLayout();
  const validItems = items.filter(([, value]) => Boolean(value));
  if (!validItems.length) return null;
  return (
    <View style={[styles.facts, isCompact && styles.factsSingle]}>
      {validItems.map(([label, value]) => (
        <View key={label} style={[styles.fact, isCompact && styles.factSingle]}>
          <Text style={styles.small}>{label}</Text>
          <Text style={styles.value}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

export function SheetHeading({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <View style={styles.sheetHeading}>
      <Text style={styles.sheetTitle} accessibilityRole="header">{title}</Text>
      <Text style={styles.small}>{subtitle}</Text>
    </View>
  );
}

export function Notice({ text, tone = 'neutral' }: { text: string; tone?: keyof typeof statusColors }) {
  const state = statusColors[tone];
  return (
    <View style={[styles.notice, { backgroundColor: state.background, flexDirection: 'row', gap: 10 }]}>
      <MaterialIcon name={tone === 'error' || tone === 'warning' ? 'error' : tone === 'success' ? 'check_circle' : 'notifications'} color={state.foreground} size={20} />
      <Text style={[styles.bodyText, { color: state.foreground, flex: 1 }]} accessibilityLiveRegion="polite">{text}</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  content: { padding: 20, paddingTop: 10, gap: 16, maxWidth: 600, width: '100%', alignSelf: 'center', paddingBottom: 32 },
  headerCard: {
    backgroundColor: lightTheme.surface,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    borderRadius: controls.cardRadius,
    padding: spacing.lg,
    gap: 8,
  },
  headerTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  ship: { ...typeScale.section, fontSize: 20, lineHeight: 26, color: brand.navy, flex: 1 },
  cruiseText: { fontSize: 13, lineHeight: 19, color: lightTheme.textSecondary },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: statusColors.info.background,
  },
  statusPillText: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: statusColors.info.foreground },
  tools: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tool: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: lightTheme.surface,
    borderWidth: 1,
    borderColor: lightTheme.divider,
  },
  toolActive: {
    backgroundColor: '#E3EFF2',
    borderColor: brand.teal,
  },
  toolText: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: brand.navy },
  toolTextActive: { fontWeight: '600', color: brand.navy },
  segmented: {
    flexDirection: 'row',
    backgroundColor: lightTheme.surfaceHover,
    borderRadius: controls.radius,
    padding: 4,
    gap: 4,
    borderWidth: 1,
    borderColor: lightTheme.divider,
  },
  segment: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10, paddingHorizontal: 8 },
  selectedSegment: { backgroundColor: brand.navy },
  segmentText: { fontSize: 14, fontWeight: '600', color: lightTheme.textSecondary },
  selectedSegmentText: { color: brand.pearl },
  dayBarHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 40 },
  daySingleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: lightTheme.surface,
    borderWidth: 1,
    borderColor: lightTheme.divider,
  },
  dayRowDistributed: { flexDirection: 'row', gap: 8, width: '100%' },
  dayStrip: { gap: 8, paddingVertical: 2 },
  dayPill: {
    minWidth: 92,
    minHeight: 68,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: lightTheme.surface,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  dayPillDistributed: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 8,
  },
  dayPillSelected: {
    backgroundColor: brand.navy,
    borderColor: brand.navy,
  },
  dayPillTitle: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: brand.navy },
  dayPillTitleSelected: { color: brand.pearl },
  dayPillSub: { fontSize: 12, lineHeight: 16, color: lightTheme.textSecondary },
  dayPillSubSelected: { color: '#D7E3EA' },
  todayDot: { fontSize: 11, lineHeight: 14, fontWeight: '700', color: brand.teal, marginTop: 2 },
  todayDotSelected: { color: brand.gold },
  panel: { gap: 14 },
  sheetHeading: { gap: 4 },
  sectionTitle: { fontFamily: voyage.heading, fontWeight: '600', fontSize: 18, lineHeight: 24, letterSpacing: -0.3, color: brand.navy, flexShrink: 1 },
  timelineCard: {
    backgroundColor: lightTheme.surface,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    borderRadius: controls.cardRadius,
    padding: spacing.lg,
    gap: 12,
  },
  timelineHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  tlItem: { flexDirection: 'row', gap: 12 },
  tlTrack: { width: 16, alignItems: 'center', paddingTop: 4 },
  tlDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: brand.teal },
  tlDotAlert: { backgroundColor: statusColors.warning.foreground },
  tlLine: { flex: 1, width: 1.5, backgroundColor: lightTheme.divider, minHeight: 22, marginTop: 4 },
  tlBody: { flex: 1, paddingBottom: 10, gap: 2 },
  tlBodyAlert: {
    backgroundColor: statusColors.warning.background,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 8,
  },
  tlLabel: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: lightTheme.textSecondary },
  tlLabelAlert: { color: statusColors.warning.foreground },
  tlTime: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: brand.navy },
  tlTimeAlert: { color: statusColors.warning.foreground },
  tlActual: { fontSize: 12, lineHeight: 18, color: brand.teal, fontWeight: '500' },
  ctaRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  ctaHalf: { flex: 1, minWidth: 130 },
  grow: { flex: 1, minWidth: 100, gap: 3 },
  rowIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#E8F0F3', alignItems: 'center', justifyContent: 'center' },
  row: { borderWidth: 1, borderColor: lightTheme.divider, backgroundColor: lightTheme.surface, borderRadius: 16, minHeight: 72, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12, overflow: 'hidden' },
  timelineRow: { borderWidth: 0, backgroundColor: 'transparent', paddingHorizontal: 0, minHeight: 64 },
  timelineTrack: { width: 20, alignSelf: 'stretch', alignItems: 'center', paddingTop: 5, gap: 8 },
  timelineDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.secondary },
  timelineLine: { flex: 1, width: 1, backgroundColor: colors.outlineVariant, minHeight: 20 },
  rowTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: brand.navy },
  small: { fontSize: 12, lineHeight: 18, color: lightTheme.textSecondary, flexShrink: 1 },
  bodyText: { fontSize: 14, lineHeight: 21, color: lightTheme.textSecondary },
  notice: { backgroundColor: colors.surfaceContainerHigh, borderRadius: 16, padding: 14 },
  pressed: { opacity: 0.8 },
  sheetTitle: { fontFamily: voyage.heading, fontWeight: '600', fontSize: 22, lineHeight: 30, letterSpacing: -0.4, color: brand.navy },
  sheetImage: { borderRadius: 14, overflow: 'hidden' },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, padding: 16, borderRadius: 16, backgroundColor: lightTheme.surfaceHover, borderWidth: 1, borderColor: lightTheme.divider },
  factsSingle: { flexDirection: 'column', flexWrap: 'nowrap', gap: 12 },
  fact: { width: '46%', flexGrow: 1, gap: 4 },
  factSingle: { width: '100%', flexGrow: 0 },
  value: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: brand.navy },
  change: { gap: 6, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: lightTheme.divider },
  metaNote: { fontSize: 12, lineHeight: 18, color: lightTheme.placeholder },
});
