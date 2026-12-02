import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcon, type MaterialIconName } from '@/components/passenger/MaterialIcon';
import { OceVieSignatureSurface } from '@/components/passenger/OceVieSignatureSurface';
import { PassengerImage } from '@/components/passenger/PassengerImage';
import { ui } from '@/components/passenger/PassengerUI';
import { brand, controls, darkTheme, lightTheme, spacing, typeScale } from '@/constants/ocevie';
import { formatMediaAttribution, resolveCruiseMedia, type PassengerMediaEntry } from '@/constants/passenger-media';
import { usePassengerLayout } from '@/hooks/use-passenger-layout';

export type QuickActionItem = {
  key: string;
  label: string;
  subtitle?: string;
  icon: MaterialIconName;
  onPress: () => void;
};

export function QuickActionGrid({ items }: { items: readonly QuickActionItem[] }) {
  const { isNarrow } = usePassengerLayout();
  if (!items.length) return null;
  const singleColumn = isNarrow || items.length === 1;
  return (
    <View style={[homeStyles.quickGrid, singleColumn && homeStyles.quickGridSingle]}>
      {items.map(item => (
        <Pressable
          key={item.key}
          accessibilityRole="button"
          accessibilityLabel={item.subtitle ? `${item.label}. ${item.subtitle}` : item.label}
          onPress={item.onPress}
          android_ripple={{ color: brand.tealSoft }}
          style={({ pressed }) => [
            homeStyles.quickTile,
            singleColumn && homeStyles.quickTileSingle,
            pressed && homeStyles.quickTilePressed,
          ]}>
          <View style={homeStyles.quickIcon}>
            <MaterialIcon name={item.icon} color={brand.teal} size={22} />
          </View>
          <View style={homeStyles.quickCopy}>
            <Text style={homeStyles.quickLabel} numberOfLines={2}>{item.label}</Text>
            {!!item.subtitle && (
              <Text style={homeStyles.quickSubtitle} numberOfLines={1}>{item.subtitle}</Text>
            )}
          </View>
        </Pressable>
      ))}
    </View>
  );
}

export function VoyageSummaryCard({ title, ship, dates, returnDate, label, cabin, media, recyclingKey, onPress, onSwitch }: {
  title: string;
  ship: string;
  dates: string;
  returnDate?: string;
  label: string;
  cabin?: string;
  media?: PassengerMediaEntry;
  recyclingKey?: string;
  onPress: () => void;
  onSwitch?: () => void;
}) {
  const heroMedia = media ?? resolveCruiseMedia({ cruiseId: recyclingKey });
  const attribution = formatMediaAttribution(heroMedia);

  return <View style={homeStyles.voyage}>
    <View style={homeStyles.heroMediaWrap}>
      <PassengerImage
        media={heroMedia}
        aspectRatio={16 / 9}
        recyclingKey={recyclingKey}
        accessibilityLabel={heroMedia.alt}
      />
      <View style={homeStyles.heroTopOverlay}>
        <View style={homeStyles.statusPill}>
          <View style={homeStyles.liveDot} />
          <Text style={homeStyles.cardLabel}>{label}</Text>
        </View>
        {onSwitch ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Đổi chuyến"
            onPress={onSwitch}
            hitSlop={6}
            style={({ pressed }) => [homeStyles.switchChip, pressed && { opacity: .75 }]}>
            <Text style={homeStyles.switchText}>Đổi chuyến</Text>
            <MaterialIcon name="expand_more" color={brand.pearl} size={16} />
          </Pressable>
        ) : null}
      </View>
      <View style={homeStyles.heroBottomScrim}>
        <Text style={homeStyles.voyageTitle}>{title}</Text>
        <Text style={homeStyles.ship}>{ship}</Text>
        {!!attribution && <Text style={homeStyles.attribution} numberOfLines={1}>{attribution}</Text>}
      </View>
    </View>
    <OceVieSignatureSurface variant="voyage-hero" compact style={homeStyles.voyageSurfaceBody}>
      <View style={homeStyles.facts}>
        <View style={homeStyles.fact}><MaterialIcon name="explore" color={brand.tealLight} size={18} /><Text style={homeStyles.factText}>Khởi hành {dates}</Text></View>
        {!!returnDate && <View style={homeStyles.fact}><MaterialIcon name="sailing" color={brand.tealLight} size={18} /><Text style={homeStyles.factText}>Kết thúc {returnDate}</Text></View>}
        {!!cabin && <View style={homeStyles.fact}><MaterialIcon name="assignment_ind" color={brand.tealLight} size={18} /><Text style={homeStyles.factText}>{cabin}</Text></View>}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Xem thông tin chuyến đi" onPress={onPress} style={({ pressed }) => [homeStyles.voyageAction, pressed && { opacity: .7 }]}>
        <Text style={homeStyles.voyageActionText}>Thông tin chuyến đi</Text><MaterialIcon name="arrow_forward" color={brand.pearl} size={20} />
      </Pressable>
    </OceVieSignatureSurface>
  </View>;
}
export const homeStyles = StyleSheet.create({
  content: { ...ui.content }, greeting: { gap: 7, paddingVertical: 6 },
  title: { fontSize: 28, lineHeight: 36, letterSpacing: -.6, fontWeight: '700', color: brand.navy },
  voyage: { borderRadius: controls.cardRadius, backgroundColor: brand.navy, overflow: 'hidden' },
  heroMediaWrap: { position: 'relative', width: '100%', backgroundColor: brand.midnight },
  heroTopOverlay: {
    position: 'absolute',
    top: spacing.md,
    left: spacing.md,
    right: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(6, 26, 43, 0.78)',
  },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: brand.tealLight },
  cardLabel: { color: brand.tealLight, fontSize: 12, lineHeight: 16, fontWeight: '600', letterSpacing: 0.6 },
  switchChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(248, 246, 236, 0.3)',
    backgroundColor: 'rgba(6, 26, 43, 0.82)',
  },
  switchText: { color: brand.pearl, fontSize: 12, lineHeight: 16, fontWeight: '600' },
  heroBottomScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    backgroundColor: 'rgba(6, 26, 43, 0.76)',
    gap: 2,
  },
  voyageTitle: { color: brand.pearl, fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -.3 },
  ship: { color: '#D7E3EA', fontSize: 14, lineHeight: 20 },
  attribution: { color: '#B5C5CF', fontSize: 11, lineHeight: 15, marginTop: 2 },
  voyageBody: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.md, gap: spacing.sm },
  voyageSurfaceBody: { borderRadius: 0, borderWidth: 0 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingBottom: 4 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, maxWidth: '100%' }, factText: { color: brand.pearl, ...typeScale.body, flexShrink: 1 },
  voyageAction: { borderTopWidth: 1, borderTopColor: darkTheme.border, minHeight: 48, paddingTop: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  voyageActionText: { fontSize: 13, lineHeight: 20, color: brand.pearl, fontWeight: '600', flexShrink: 1 },
  section: { gap: 14 }, timeline: { backgroundColor: lightTheme.surface, borderRadius: 20, borderWidth: 1, borderColor: lightTheme.divider, overflow: 'hidden' },
  event: { flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 20, gap: 10, alignItems: 'flex-start' },
  timeColumn: { flexShrink: 0, gap: spacing.xs }, time: { color: brand.navy, fontWeight: '700', fontSize: 14, lineHeight: 22, fontVariant: ['tabular-nums'] },
  track: { width: 12, alignSelf: 'stretch', alignItems: 'center', paddingTop: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, borderWidth: 2, borderColor: lightTheme.border, backgroundColor: lightTheme.surface },
  dotActive: { backgroundColor: brand.teal, borderColor: brand.teal }, line: { width: 1, backgroundColor: lightTheme.divider, flex: 1, marginTop: 5, marginBottom: -40 },
  eventCopy: { flex: 1, gap: 5 }, eventTitle: { color: brand.navy, fontSize: 15, lineHeight: 22, fontWeight: '600' },
  nextBadge: { color: brand.teal, fontSize: 12, lineHeight: 16, fontWeight: '600', letterSpacing: .5, marginTop: 3 },
  discovery: { flexDirection: 'row', gap: 16, alignItems: 'center' },
  discoveryIcon: { width: 72, height: 72, borderRadius: 20, backgroundColor: brand.tealSoft, alignItems: 'center', justifyContent: 'center' },
  quickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  quickGridSingle: { flexDirection: 'column', flexWrap: 'nowrap' },
  quickTile: {
    width: '48%',
    flexGrow: 1,
    minHeight: 74,
    padding: spacing.md,
    borderRadius: 16,
    backgroundColor: lightTheme.surface,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  quickTileSingle: { width: '100%', flexGrow: 0 },
  quickTilePressed: { backgroundColor: brand.tealSoft, borderColor: brand.teal },
  quickIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: brand.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  quickCopy: { flex: 1, minWidth: 0, gap: 2 },
  quickLabel: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: brand.navy },
  quickSubtitle: { fontSize: 12, lineHeight: 16, color: lightTheme.textSecondary },
  lifecycleCard: {
    backgroundColor: lightTheme.surface,
    borderRadius: controls.cardRadius,
    borderWidth: 1,
    borderColor: brand.teal,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  lifecycleCardMuted: {
    borderColor: lightTheme.divider,
    backgroundColor: lightTheme.surfaceHover,
  },
  lifecycleEyebrow: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    color: brand.teal,
    letterSpacing: 0.4,
  },
});
