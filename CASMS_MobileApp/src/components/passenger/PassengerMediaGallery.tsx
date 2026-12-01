import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { brand, controls, lightTheme, spacing } from '@/constants/ocevie';
import { formatMediaAttribution, type PassengerMediaEntry } from '@/constants/passenger-media';

import { MaterialIcon } from './MaterialIcon';
import { PassengerImage } from './PassengerImage';

/**
 * Reusable OceVie editorial media gallery with fullscreen viewer & honest attribution.
 * Never fabricates multi-photo galleries by repeating the same image; never auto-plays.
 */
export function PassengerMediaGallery({
  items,
  aspectRatio = 16 / 9,
  recyclingPrefix = 'gallery',
  title,
}: {
  items: readonly PassengerMediaEntry[];
  aspectRatio?: number;
  recyclingPrefix?: string;
  title?: string;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [activeIndex, setActiveIndex] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);

  if (!items.length) return null;
  const safeIndex = activeIndex < items.length ? activeIndex : 0;
  const current = items[safeIndex];
  const attribution = formatMediaAttribution(current);

  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title ? `${title}. ` : ''}Mở ảnh toàn màn hình${items.length > 1 ? ` (${safeIndex + 1}/${items.length})` : ''}`}
        onPress={() => setFullscreen(true)}
        style={styles.heroWrap}>
        <PassengerImage
          media={current}
          aspectRatio={aspectRatio}
          recyclingKey={`${recyclingPrefix}-${current.id}`}
          accessibilityLabel={current.alt}
        />
        {items.length > 1 && (
          <View style={styles.counterPill} pointerEvents="none">
            <Text style={styles.counterText}>
              {safeIndex + 1} / {items.length}
            </Text>
          </View>
        )}
      </Pressable>

      {!!attribution && <Text style={styles.attribution}>{attribution}</Text>}

      {items.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.thumbRow}>
          {items.map((entry, idx) => {
            const selected = idx === safeIndex;
            return (
              <Pressable
                key={entry.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Xem ảnh ${idx + 1}: ${entry.alt}`}
                onPress={() => setActiveIndex(idx)}
                style={[styles.thumb, selected && styles.thumbSelected]}>
                <PassengerImage
                  media={entry}
                  aspectRatio={4 / 3}
                  recyclingKey={`${recyclingPrefix}-thumb-${entry.id}`}
                  accessibilityLabel={entry.alt}
                />
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      <Modal
        visible={fullscreen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setFullscreen(false)}>
        <View style={[styles.lightbox, { paddingTop: Math.max(insets.top, 16), paddingBottom: Math.max(insets.bottom, 20) }]}>
          <View style={styles.lightboxHeader}>
            <Text style={styles.lightboxTitle} numberOfLines={1}>
              {title ?? current.alt}
              {items.length > 1 ? ` (${safeIndex + 1}/${items.length})` : ''}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Đóng ảnh toàn màn hình"
              onPress={() => setFullscreen(false)}
              style={({ pressed }) => [styles.closeBtn, pressed && { opacity: 0.7 }]}>
              <MaterialIcon name="close" color={brand.pearl} size={22} />
            </Pressable>
          </View>

          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            contentOffset={{ x: safeIndex * width, y: 0 }}
            onMomentumScrollEnd={event => {
              const next = Math.round(event.nativeEvent.contentOffset.x / Math.max(width, 1));
              if (next >= 0 && next < items.length) setActiveIndex(next);
            }}
            style={styles.lightboxPager}>
            {items.map(entry => {
              const note = formatMediaAttribution(entry);
              return (
                <View key={entry.id} style={[styles.lightboxSlide, { width }]}>
                  <View style={styles.lightboxImageWrap}>
                    <PassengerImage
                      media={entry}
                      aspectRatio={entry.width / Math.max(entry.height, 1)}
                      contentFit="contain"
                      recyclingKey={`${recyclingPrefix}-full-${entry.id}`}
                      accessibilityLabel={entry.alt}
                    />
                  </View>
                  <Text style={styles.lightboxAlt}>{entry.alt}</Text>
                  {!!note && <Text style={styles.lightboxAttribution}>{note}</Text>}
                </View>
              );
            })}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  heroWrap: {
    borderRadius: controls.radius,
    overflow: 'hidden',
    backgroundColor: brand.midnight,
    position: 'relative',
  },
  counterPill: {
    position: 'absolute',
    right: spacing.sm,
    top: spacing.sm,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(6, 26, 43, 0.78)',
  },
  counterText: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    color: brand.pearl,
    fontVariant: ['tabular-nums'],
  },
  attribution: {
    fontSize: 11,
    lineHeight: 16,
    color: lightTheme.placeholder,
  },
  thumbRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingTop: 2,
  },
  thumb: {
    width: 72,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: brand.midnight,
  },
  thumbSelected: {
    borderColor: brand.teal,
  },
  lightbox: {
    flex: 1,
    backgroundColor: 'rgba(6, 26, 43, 0.96)',
  },
  lightboxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  lightboxTitle: {
    flex: 1,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
    color: brand.pearl,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: 'rgba(248, 246, 236, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightboxPager: {
    flex: 1,
  },
  lightboxSlide: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
  },
  lightboxImageWrap: {
    width: '100%',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: brand.midnight,
  },
  lightboxAlt: {
    fontSize: 14,
    lineHeight: 20,
    color: brand.pearl,
    textAlign: 'center',
  },
  lightboxAttribution: {
    fontSize: 12,
    lineHeight: 18,
    color: '#B5C5CF',
    textAlign: 'center',
  },
});
