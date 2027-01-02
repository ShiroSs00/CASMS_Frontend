import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated from 'react-native-reanimated';

import { resolveAreaMedia, resolveVoyageHeroMedia } from '../../assets/media';
import {
  SPRING_LAYOUT_TRANSITION,
  TactilePressable,
  VoyageLoadingSkeleton,
  staggerDelay,
} from '@/components/motion/MotionPrimitives';
import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { StatusBanner } from '@/components/passenger/StatusBanner';
import { EmptyState, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { useMotionPreference } from '@/components/passenger/useMotionPreference';
import { VoyageEntrance } from '@/components/passenger/VoyageEntrance';
import { spacing } from '@/constants/ocevie';
import {
  BentoCard,
  EditorialCarouselCard,
  LuxuryImageHero,
  PrimaryButton,
  SecondaryButton,
  StatusBadge,
  radii,
  space,
  typography,
  useThemeTokens,
} from '@/design-system';
import { ShipModelViewer, type ShipModelViewerHandle } from '@/features/ship-explorer/ShipModelViewer';
import { areaTypeLabel, deckDisplayLabel } from '@/lib/display-labels';

import {
  useActiveBookingId,
  usePassengerScope,
  useTripDetailQuery,
} from './passenger-clean-core-hooks';
import { OfflineCacheBanner } from './OfflineCacheBanner';
import {
  assetAvailabilityLabel,
  buildShipMapQueryConfig,
  fetchAuthenticatedShipMapAssetBase64,
  resolveAreaNodeCandidate,
  type ShipMapCachedResult,
} from './passenger-ship-map-api';
import { areaSemanticIcon, resolveShipMapErrorCopy } from './ship-map-view-model';

type ScopedViewerSelection = {
  assetKey: string;
  deckCode: string | null;
  nodeName: string | null;
  unmatchedNode: string | null;
  webglUnavailable: boolean;
};

export function PassengerShipMapWorkspace() {
  const router = useRouter();
  const { colors } = useThemeTokens();
  const reduced = useMotionPreference();
  const params = useLocalSearchParams<{ bookingId?: string | string[]; deckCode?: string; areaId?: string }>();
  const requestedBookingId = Array.isArray(params.bookingId) ? params.bookingId[0] : params.bookingId;
  const { scope, isOfflineMode } = usePassengerScope();
  const bookingId = useActiveBookingId(requestedBookingId);
  const detail = useTripDetailQuery(bookingId);

  const viewerRef = useRef<ShipModelViewerHandle | null>(null);
  const expectedCruiseId = detail.data?.cruiseId ?? null;

  const shipMapQueryOptions = useMemo(
    () => buildShipMapQueryConfig({ scope, isOfflineMode, bookingId, expectedCruiseId }),
    [bookingId, expectedCruiseId, isOfflineMode, scope],
  );
  const shipMapQuery = useQuery<ShipMapCachedResult>({
    queryKey: shipMapQueryOptions.queryKey,
    queryFn: shipMapQueryOptions.queryFn,
    enabled: shipMapQueryOptions.enabled,
    networkMode: shipMapQueryOptions.networkMode,
    retry: isOfflineMode ? 0 : 1,
  });

  const shipMap = useMemo(() => {
    const raw = shipMapQuery.data?.data;
    if (!raw || !bookingId || !expectedCruiseId) return undefined;
    if (
      raw.bookingId.toLowerCase() !== bookingId.toLowerCase()
      || raw.cruiseId.toLowerCase() !== expectedCruiseId.toLowerCase()
    ) {
      return undefined;
    }
    return raw;
  }, [bookingId, expectedCruiseId, shipMapQuery.data?.data]);

  const modelVersionId = shipMap?.modelVersionId ?? null;
  const assetSha256 = shipMap?.assetSha256 ?? null;
  const assetByteLength = shipMap?.assetByteLength ?? null;
  const assetEndpointPath = shipMap?.assetEndpointPath ?? null;
  const assetIdentityKey = bookingId && modelVersionId && assetSha256
    ? `${bookingId.toLowerCase()}:${modelVersionId.toLowerCase()}:${assetSha256.toLowerCase()}`
    : `${bookingId ?? 'none'}:no-asset`;

  const [selectionState, setSelectionState] = useState<ScopedViewerSelection>({
    assetKey: '',
    deckCode: null,
    nodeName: null,
    unmatchedNode: null,
    webglUnavailable: false,
  });

  const scopedSelection = selectionState.assetKey === assetIdentityKey
    ? selectionState
    : {
        assetKey: assetIdentityKey,
        deckCode: typeof params.deckCode === 'string' ? params.deckCode : null,
        nodeName: null,
        unmatchedNode: null,
        webglUnavailable: false,
      };

  const activeDeck = useMemo(() => {
    const decks = shipMap?.decks ?? [];
    if (decks.length === 0) return null;
    if (scopedSelection.deckCode) {
      const matched = decks.find(d => d.deckCode === scopedSelection.deckCode);
      if (matched) return matched;
    }
    if (typeof params.areaId === 'string' && params.areaId) {
      const deckWithArea = decks.find(d => d.areas.some(a => a.modelAreaId === params.areaId));
      if (deckWithArea) return deckWithArea;
    }
    if (detail.data?.myDeckCode) {
      const myDeck = decks.find(d => d.deckCode === detail.data?.myDeckCode);
      if (myDeck) return myDeck;
    }
    return decks[0] ?? null;
  }, [detail.data?.myDeckCode, params.areaId, scopedSelection.deckCode, shipMap?.decks]);

  const canRender3D = Boolean(
    !scopedSelection.webglUnavailable
      && shipMap
      && shipMap.assetAvailability === 'AVAILABLE'
      && modelVersionId
      && assetSha256
      && assetEndpointPath
      && scope
      && bookingId,
  );

  const loadAuthenticatedGlb = useCallback(
    (signal: AbortSignal) => {
      if (!bookingId || !modelVersionId || !assetSha256) {
        return Promise.reject(new Error('Không có tệp mô hình 3D hợp lệ cho chuyến đi này.'));
      }
      return fetchAuthenticatedShipMapAssetBase64({
        bookingId,
        modelVersionId,
        expectedAssetSha256: assetSha256,
        expectedByteLength: assetByteLength,
        signal,
      }).then(base64 => ({ base64 }));
    },
    [assetByteLength, assetSha256, bookingId, modelVersionId],
  );

  const handleSelectionResult = useCallback(
    (nodeName: string, found: boolean) => {
      setSelectionState(prev => {
        const base = prev.assetKey === assetIdentityKey
          ? prev
          : { assetKey: assetIdentityKey, deckCode: activeDeck?.deckCode ?? null, nodeName, unmatchedNode: null, webglUnavailable: false };
        return { ...base, unmatchedNode: found ? null : nodeName };
      });
    },
    [activeDeck?.deckCode, assetIdentityKey],
  );

  const handleWebGLUnavailable = useCallback(() => {
    setSelectionState(prev => ({
      ...(prev.assetKey === assetIdentityKey
        ? prev
        : { assetKey: assetIdentityKey, deckCode: activeDeck?.deckCode ?? null, nodeName: null, unmatchedNode: null, webglUnavailable: true }),
      webglUnavailable: true,
    }));
  }, [activeDeck?.deckCode, assetIdentityKey]);

  const deckServices = useMemo(() => {
    if (!shipMap) return [];
    if (!activeDeck) return shipMap.onboardServices;
    return shipMap.onboardServices.filter(s => !s.deckCode || s.deckCode === activeDeck.deckCode);
  }, [activeDeck, shipMap]);

  const deckCabins = useMemo(() => {
    if (!shipMap) return [];
    if (!activeDeck) return shipMap.cabinMarkers;
    return shipMap.cabinMarkers.filter(c => !c.deckCode || c.deckCode === activeDeck.deckCode);
  }, [activeDeck, shipMap]);

  return (
    <PassengerScaffold title="Bản đồ tàu" detail>
      <ScrollView
        contentContainerStyle={ui.content}
        refreshControl={
          <RefreshControl
            refreshing={shipMapQuery.isFetching || detail.isFetching}
            tintColor={colors.accent}
            onRefresh={() => {
              if (bookingId) {
                void detail.refetch();
                if (expectedCruiseId) void shipMapQuery.refetch();
              }
            }}
          />
        }>
        {!bookingId ? (
          <View style={styles.section}>
            <EmptyState
              icon="explore"
              title="Chưa chọn chuyến đi"
              description="Chọn chuyến đi để xem sơ đồ tầng, cabin và dịch vụ."
            />
            <PrimaryButton label="Chọn chuyến đi" icon="directions_boat" onPress={() => router.push('/select-voyage')} />
          </View>
        ) : (detail.isLoading && !detail.data) || (shipMapQuery.isLoading && !shipMap) ? (
          <VoyageLoadingSkeleton label="Đang tải sơ đồ tàu của chuyến đi…" />
        ) : detail.error || shipMapQuery.error ? (
          (() => {
            const errorCopy = resolveShipMapErrorCopy(shipMapQuery.error ?? detail.error, isOfflineMode);
            return (
              <StatusBanner
                tone={isOfflineMode ? 'offline' : 'error'}
                title={errorCopy.title}
                message={errorCopy.message}
                action={
                  <View style={styles.errorActions}>
                    <SecondaryButton
                      label={isOfflineMode ? 'Kiểm tra lại' : 'Thử lại'}
                      compact
                      onPress={() => {
                        void detail.refetch();
                        if (expectedCruiseId) void shipMapQuery.refetch();
                      }}
                    />
                    <PassengerButton
                      label="Quay về chuyến đi"
                      variant="text"
                      compact
                      onPress={() => router.back()}
                    />
                  </View>
                }
              />
            );
          })()
        ) : !shipMap ? (
          <EmptyState
            icon="explore"
            title="Chưa có dữ liệu sơ đồ tàu"
            description="Chuyến đi hiện chưa có thông tin sơ đồ tàu."
          />
        ) : (
          <View style={styles.section}>
            <OfflineCacheBanner
              visible={Boolean(shipMapQuery.data?.fromOfflineCache || detail.fromOfflineCache)}
              cachedAtMs={shipMapQuery.data?.cachedAtMs ?? detail.cachedAtMs}
              staleNotice={shipMapQuery.data?.staleNotice ?? detail.staleNotice}
            />

            <VoyageEntrance variant="hero">
              <View style={styles.fullBleedHeroWrap}>
                <LuxuryImageHero media={resolveVoyageHeroMedia(shipMap.shipName, shipMap.shipCode)} height={156}>
                  <View style={styles.shipHeroBody}>
                    <View style={styles.shipHeroTop}>
                      <StatusBadge
                        label={canRender3D ? 'Mô hình 3D sẵn sàng' : 'Sơ đồ tầng & khu vực'}
                        tone={canRender3D ? 'gold' : 'info'}
                        live={canRender3D}
                      />
                      <Text style={[styles.shipCode, { color: colors.accentGold }]}>{shipMap.shipCode}</Text>
                    </View>
                    <View style={{ gap: 2 }}>
                      <Text style={[typography.h1, { color: colors.textOnHero }]} numberOfLines={1}>
                        {shipMap.shipName}
                      </Text>
                      <Text style={[typography.caption, { color: colors.textOnHeroSecondary }]}>
                        {shipMap.decks.length} tầng boong
                        {shipMap.modelVersionId ? ' · Sơ đồ cố định theo chuyến' : ''}
                      </Text>
                    </View>
                  </View>
                </LuxuryImageHero>
              </View>
            </VoyageEntrance>

            {canRender3D && modelVersionId && assetEndpointPath ? (
              <VoyageEntrance delay={staggerDelay(1)}>
                <BentoCard variant="glass" density="compact">
                  <View style={[styles.viewerFrame, { backgroundColor: colors.heroSurface }]}>
                    <ShipModelViewer
                      ref={viewerRef}
                      shipId={shipMap.shipId}
                      modelId={modelVersionId}
                      assetPath={assetEndpointPath}
                      assetCacheKey={assetIdentityKey}
                      loadGlbBase64={loadAuthenticatedGlb}
                      height={290}
                      selectedNode={scopedSelection.nodeName}
                      selectionColor="gold"
                      onSelectionResult={handleSelectionResult}
                      onWebGLUnavailable={handleWebGLUnavailable}
                    />
                  </View>
                  {scopedSelection.unmatchedNode && (
                    <StatusBanner
                      tone="warning"
                      message={`“${scopedSelection.unmatchedNode}” chưa gắn điểm 3D; xem chi tiết tầng bên dưới.`}
                    />
                  )}
                  <View style={styles.viewerControls}>
                    <View style={styles.controlHalf}>
                      <SecondaryButton
                        label="Đặt lại góc nhìn"
                        compact
                        onPress={() => viewerRef.current?.resetCamera()}
                      />
                    </View>
                    {scopedSelection.nodeName && (
                      <View style={styles.controlHalf}>
                        <PassengerButton
                          label="Bỏ chọn khu vực"
                          variant="text"
                          compact
                          onPress={() =>
                            setSelectionState({
                              ...scopedSelection,
                              nodeName: null,
                              unmatchedNode: null,
                            })
                          }
                        />
                      </View>
                    )}
                  </View>
                </BentoCard>
              </VoyageEntrance>
            ) : (
              <StatusBanner
                tone="info"
                icon="explore"
                title="Chế độ sơ đồ tầng"
                message={
                  scopedSelection.webglUnavailable
                    ? 'Thiết bị không hỗ trợ 3D. Xem danh sách tầng và khu vực bên dưới.'
                    : assetAvailabilityLabel(shipMap.assetAvailability)
                }
              />
            )}

            {shipMap.decks.length > 0 && (
              <VoyageEntrance delay={staggerDelay(2)}>
                <View style={styles.section}>
                  <SectionHeading title="Chọn tầng boong" />
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                    {shipMap.decks.map(deck => {
                      const selected = activeDeck?.deckCode === deck.deckCode;
                      return (
                        <TactilePressable
                          key={deck.deckCode}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          haptic="selection"
                          onPress={() => {
                            setSelectionState({
                              ...scopedSelection,
                              deckCode: deck.deckCode,
                              nodeName: null,
                              unmatchedNode: null,
                            });
                          }}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: selected ? colors.primaryAction : colors.surface,
                              borderColor: selected ? colors.accentGold : colors.border,
                            },
                          ]}>
                          <Text
                            style={[
                              typography.caption,
                              {
                                color: selected ? colors.primaryActionText : colors.textPrimary,
                                fontWeight: selected ? '700' : '600',
                              },
                            ]}>
                            {deckDisplayLabel(deck.deckCode, deck.displayName) ?? deck.displayName}
                          </Text>
                        </TactilePressable>
                      );
                    })}
                  </ScrollView>

                  {activeDeck && activeDeck.areas.length > 0 && (
                    <Animated.View layout={reduced ? undefined : SPRING_LAYOUT_TRANSITION} style={styles.section}>
                      <View style={styles.sectionHeaderRow}>
                        <Text style={[typography.h2, { color: colors.textPrimary, flex: 1 }]}>
                          Khu vực · {deckDisplayLabel(activeDeck.deckCode, activeDeck.displayName) ?? activeDeck.displayName}
                        </Text>
                        <StatusBadge label={`${activeDeck.areas.length} khu vực`} tone="neutral" size="sm" />
                      </View>
                      {/* Horizontal snapping peek carousel of deck area photography */}
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        decelerationRate="fast"
                        snapToInterval={252}
                        snapToAlignment="start"
                        style={styles.carouselBleed}
                        contentContainerStyle={styles.carouselContent}>
                        {activeDeck.areas.map(area => {
                          const candidate = resolveAreaNodeCandidate(area);
                          const isHighlighted = Boolean(candidate && scopedSelection.nodeName === candidate);
                          const iconName = areaSemanticIcon(area.areaType, area.displayName);
                          return (
                            <EditorialCarouselCard
                              key={area.modelAreaId}
                              media={resolveAreaMedia(area.areaType, area.displayName)}
                              width={240}
                              height={176}
                              selected={isHighlighted}
                              title={area.displayName}
                              subtitle={`${areaTypeLabel(area.areaType)}${area.capacity ? ` · Sức chứa ${area.capacity}` : ''}`}
                              badge={
                                <View style={styles.areaIconBadge}>
                                  <MaterialIcon name={iconName} color={colors.accentGold} size={16} />
                                </View>
                              }
                              onPress={
                                candidate && canRender3D
                                  ? () => {
                                      setSelectionState({
                                        ...scopedSelection,
                                        deckCode: activeDeck.deckCode,
                                        nodeName: candidate,
                                        unmatchedNode: null,
                                      });
                                    }
                                  : undefined
                              }
                            />
                          );
                        })}
                      </ScrollView>
                    </Animated.View>
                  )}
                </View>
              </VoyageEntrance>
            )}

            {deckCabins.length > 0 && (
              <BentoCard variant="glass" density="spacious">
                <SectionHeading title="Cabin của bạn" />
                {deckCabins.map(cabin => {
                  const matchedDeck = cabin.deckCode
                    ? shipMap.decks.find(d => d.deckCode === cabin.deckCode)
                    : undefined;
                  const cabinDeckLabel = deckDisplayLabel(cabin.deckCode, matchedDeck?.displayName);
                  return (
                    <View key={cabin.bookingPassengerId} style={[styles.listRow, { borderTopColor: colors.divider }]}>
                      <View style={[styles.rowIconWrap, { backgroundColor: colors.accentGoldSoft }]}>
                        <MaterialIcon name="assignment_ind" color={colors.accentGoldText} size={18} />
                      </View>
                      <View style={styles.rowTextCol}>
                        <Text style={[typography.bodyStrong, { color: colors.textPrimary }]}>
                          {cabin.cabinCode ? `Cabin ${cabin.cabinCode}` : cabin.label}
                          {cabin.cabinTypeName ? ` · ${cabin.cabinTypeName}` : ''}
                        </Text>
                        <Text style={[typography.caption, { color: colors.textSecondary }]}>
                          {cabin.label}
                          {cabinDeckLabel ? ` · ${cabinDeckLabel}` : ''}
                          {cabin.managedCompanion ? ' · Hành khách đi cùng' : ''}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </BentoCard>
            )}

            {deckServices.length > 0 && (
              <BentoCard variant="glass" density="spacious">
                <SectionHeading title="Dịch vụ & hoạt động trên tàu" />
                {deckServices.map(svc => {
                  const matchedArea = svc.modelAreaId
                    ? shipMap.decks.flatMap(d => d.areas).find(a => a.modelAreaId === svc.modelAreaId)
                    : undefined;
                  const matchedDeck = svc.deckCode
                    ? shipMap.decks.find(d => d.deckCode === svc.deckCode)
                    : undefined;
                  const svcDeckLabel = deckDisplayLabel(svc.deckCode, matchedDeck?.displayName);
                  const candidate = matchedArea ? resolveAreaNodeCandidate(matchedArea) : null;
                  return (
                    <TactilePressable
                      key={svc.cruiseOfferingId}
                      accessibilityRole="button"
                      haptic={candidate && canRender3D ? 'selection' : 'none'}
                      onPress={() => {
                        if (candidate && canRender3D) {
                          setSelectionState({
                            ...scopedSelection,
                            deckCode: matchedArea?.deckCode ?? activeDeck?.deckCode ?? null,
                            nodeName: candidate,
                            unmatchedNode: null,
                          });
                        }
                      }}
                      style={[styles.listRow, { borderTopColor: colors.divider }]}>
                      <View style={[styles.rowIconWrap, { backgroundColor: colors.accentSoft }]}>
                        <MaterialIcon name="room_service" color={colors.accent} size={18} />
                      </View>
                      <View style={styles.rowTextCol}>
                        <Text style={[typography.bodyStrong, { color: colors.textPrimary }]}>{svc.offeringName}</Text>
                        <Text style={[typography.caption, { color: colors.textSecondary }]}>
                          {svc.locationSummary ?? 'Trên tàu'}
                          {svcDeckLabel ? ` · ${svcDeckLabel}` : ''}
                        </Text>
                      </View>
                      {svc.hasEntitlement && <StatusBadge label="Quyền lợi" tone="info" size="sm" />}
                    </TactilePressable>
                  );
                })}
              </BentoCard>
            )}

            {shipMap.shoreActivities.length > 0 && (
              <BentoCard variant="glass" density="spacious">
                <SectionHeading title="Hoạt động trên bờ" />
                {shipMap.shoreActivities.map(act => (
                  <View key={act.cruiseOfferingId} style={[styles.listRow, { borderTopColor: colors.divider }]}>
                    <View style={[styles.rowIconWrap, { backgroundColor: colors.surfaceMuted }]}>
                      <MaterialIcon name="sailing" color={colors.textPrimary} size={18} />
                    </View>
                    <View style={styles.rowTextCol}>
                      <Text style={[typography.bodyStrong, { color: colors.textPrimary }]}>{act.offeringName}</Text>
                      <Text style={[typography.caption, { color: colors.textSecondary }]}>
                        {act.locationSummary ?? 'Tại điểm dừng trên bờ'}
                      </Text>
                    </View>
                    {act.hasEntitlement && <StatusBadge label="Quyền lợi" tone="info" size="sm" />}
                  </View>
                ))}
              </BentoCard>
            )}
          </View>
        )}
      </ScrollView>
    </PassengerScaffold>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.md },
  fullBleedHeroWrap: {
    marginHorizontal: -spacing.xl,
    marginTop: -spacing.lg,
  },
  shipHeroBody: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingVertical: space.md,
    gap: space.xs,
  },
  carouselBleed: {
    marginHorizontal: -spacing.xl,
  },
  carouselContent: {
    paddingHorizontal: spacing.xl,
    gap: space.sm,
  },
  areaIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(6, 22, 37, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(226, 190, 76, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shipHeroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.xs,
  },
  shipCode: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  viewerFrame: {
    borderRadius: radii.md,
    overflow: 'hidden',
  },
  viewerControls: {
    flexDirection: 'row',
    gap: space.xs,
  },
  errorActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.xs,
  },
  controlHalf: { flex: 1 },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.xs,
  },
  chipRow: { gap: space.xs, paddingVertical: 2 },
  chip: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: space.md,
    paddingVertical: 10,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.xs,
    borderTopWidth: 1,
  },
  rowIconWrap: {
    width: 36,
    height: 36,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTextCol: { flex: 1, minWidth: 0, gap: 2 },
});
