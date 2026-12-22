import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { EmptyState, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { brand, controls, lightTheme, spacing, typeScale } from '@/constants/ocevie';
import { ShipModelViewer, type ShipModelViewerHandle } from '@/features/ship-explorer/ShipModelViewer';
import { ApiError } from '@/lib/api';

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

type ScopedViewerSelection = {
  assetKey: string;
  deckCode: string | null;
  nodeName: string | null;
  unmatchedNode: string | null;
  webglUnavailable: boolean;
};

export function PassengerShipMapWorkspace() {
  const router = useRouter();
  const params = useLocalSearchParams<{ deckCode?: string; areaId?: string }>();
  const { scope, isOfflineMode } = usePassengerScope();
  const bookingId = useActiveBookingId();
  const detail = useTripDetailQuery(bookingId);

  const viewerRef = useRef<ShipModelViewerHandle | null>(null);
  const expectedCruiseId = detail.data?.cruiseId ?? null;

  // PRE-F01: Explicit offline-read authority (`allowOfflineRead: true`), separate live/offline query key,
  // `networkMode: 'always'` for local encrypted cache reads while disconnected, and pre/post scope verification.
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

  // Revalidate ship-map response belongs to current active bookingId + cruiseId.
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

  // FIX-R09: Bind viewer UI states to assetIdentityKey so trip/model change resets deck, node, highlight & WebGL state cleanly.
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

  // FIX-R09: Stable callback depending ONLY on primitive asset identifiers — deck/area changes never restart GLB fetch.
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
    <PassengerScaffold title="Bản đồ tàu">
      <ScrollView
        contentContainerStyle={ui.content}
        refreshControl={
          <RefreshControl
            refreshing={shipMapQuery.isFetching || detail.isFetching}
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
              title="Chưa chọn chuyến đi"
              description="Hãy chọn chuyến đi để xem sơ đồ tàu, tầng boong, cabin và các dịch vụ trên tàu."
            />
            <PassengerButton label="Chọn chuyến đi" onPress={() => router.push('/select-voyage')} />
          </View>
        ) : (detail.isLoading && !detail.data) || (shipMapQuery.isLoading && !shipMap) ? (
          <View style={styles.loading} accessibilityRole="progressbar">
            <ActivityIndicator color={brand.navy} />
            <Text style={ui.caption}>Đang tải sơ đồ tàu của chuyến đi…</Text>
          </View>
        ) : detail.error || shipMapQuery.error ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              {(shipMapQuery.error instanceof ApiError && shipMapQuery.error.code === 'OFFLINE_SHIP_MAP_UNAVAILABLE')
                ? 'Chưa có bản đồ tàu ngoại tuyến'
                : 'Chưa tải được bản đồ tàu'}
            </Text>
            <Text style={ui.body} accessibilityRole="alert">
              {(shipMapQuery.error ?? detail.error) instanceof ApiError
                ? (shipMapQuery.error ?? detail.error as ApiError).message
                : 'Không thể tải dữ liệu sơ đồ tàu lúc này. Vui lòng thử lại.'}
            </Text>
            <PassengerButton
              label={isOfflineMode ? 'Kiểm tra lại bộ nhớ ngoại tuyến' : 'Thử lại'}
              variant="secondary"
              onPress={() => {
                void detail.refetch();
                if (expectedCruiseId) void shipMapQuery.refetch();
              }}
            />
          </View>
        ) : !shipMap ? (
          <EmptyState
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
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{shipMap.shipName}</Text>
              <Text style={ui.caption}>
                Mã tàu: {shipMap.shipCode}
                {shipMap.modelVersionId ? ' · Phiên bản sơ đồ cố định theo chuyến' : ''}
              </Text>
              <Text style={ui.caption}>{assetAvailabilityLabel(shipMap.assetAvailability)}</Text>
            </View>

            {canRender3D && modelVersionId && assetEndpointPath ? (
              <View style={styles.section}>
                <ShipModelViewer
                  ref={viewerRef}
                  shipId={shipMap.shipId}
                  modelId={modelVersionId}
                  assetPath={assetEndpointPath}
                  assetCacheKey={assetIdentityKey}
                  loadGlbBase64={loadAuthenticatedGlb}
                  height={280}
                  selectedNode={scopedSelection.nodeName}
                  selectionColor="gold"
                  onSelectionResult={handleSelectionResult}
                  onWebGLUnavailable={handleWebGLUnavailable}
                />
                {scopedSelection.unmatchedNode && (
                  <Text style={styles.unmatchedNote} accessibilityRole="alert">
                    Khu vực “{scopedSelection.unmatchedNode}” chưa có nút định vị trực tiếp trên mô hình 3D; hãy xem thông tin tầng và khu vực bên dưới.
                  </Text>
                )}
                <View style={styles.viewerControls}>
                  <PassengerButton
                    label="Đặt lại góc nhìn"
                    variant="secondary"
                    onPress={() => viewerRef.current?.resetCamera()}
                  />
                  {scopedSelection.nodeName && (
                    <PassengerButton
                      label="Bỏ chọn khu vực"
                      variant="text"
                      onPress={() =>
                        setSelectionState({
                          ...scopedSelection,
                          nodeName: null,
                          unmatchedNode: null,
                        })
                      }
                    />
                  )}
                </View>
              </View>
            ) : (
              <View style={styles.fallbackCard}>
                <Text style={styles.cardTitle}>Chế độ danh sách tầng & khu vực</Text>
                <Text style={ui.body}>
                  {scopedSelection.webglUnavailable
                    ? 'Thiết bị hiện không hỗ trợ hiển thị 3D. Bạn vẫn có thể tra cứu đầy đủ tầng boong, cabin và dịch vụ bên dưới.'
                    : assetAvailabilityLabel(shipMap.assetAvailability)}
                </Text>
              </View>
            )}

            {shipMap.decks.length > 0 && (
              <View style={styles.section}>
                <SectionHeading title="Tầng boong" />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                  {shipMap.decks.map(deck => {
                    const selected = activeDeck?.deckCode === deck.deckCode;
                    return (
                      <Pressable
                        key={deck.deckCode}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          setSelectionState({
                            ...scopedSelection,
                            deckCode: deck.deckCode,
                            nodeName: null,
                            unmatchedNode: null,
                          });
                        }}
                        style={[styles.chip, selected && styles.chipSelected]}>
                        <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                          Tầng {deck.deckCode} · {deck.displayName}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {activeDeck && activeDeck.areas.length > 0 && (
                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>
                      Khu vực trên tầng {activeDeck.deckCode} ({activeDeck.areas.length})
                    </Text>
                    {activeDeck.areas.map(area => {
                      const candidate = resolveAreaNodeCandidate(area);
                      const isHighlighted = Boolean(candidate && scopedSelection.nodeName === candidate);
                      return (
                        <Pressable
                          key={area.modelAreaId}
                          accessibilityRole="button"
                          onPress={() => {
                            if (candidate && canRender3D) {
                              setSelectionState({
                                ...scopedSelection,
                                deckCode: activeDeck.deckCode,
                                nodeName: candidate,
                                unmatchedNode: null,
                              });
                            }
                          }}
                          style={[styles.listRow, isHighlighted && styles.highlightedRow]}>
                          <Text style={styles.rowTitle}>{area.displayName}</Text>
                          <Text style={ui.caption}>
                            {area.areaType}
                            {area.capacity ? ` · Sức chứa ${area.capacity}` : ''}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>
            )}

            {deckCabins.length > 0 && (
              <View style={styles.card}>
                <SectionHeading title="Cabin của bạn" />
                {deckCabins.map(cabin => (
                  <View key={cabin.bookingPassengerId} style={styles.listRow}>
                    <Text style={styles.rowTitle}>
                      {cabin.cabinCode ? `Cabin ${cabin.cabinCode}` : cabin.label}
                      {cabin.cabinTypeName ? ` · ${cabin.cabinTypeName}` : ''}
                    </Text>
                    <Text style={ui.caption}>
                      {cabin.label}
                      {cabin.deckCode ? ` · Tầng ${cabin.deckCode}` : ''}
                      {cabin.managedCompanion ? ' · Hành khách đi cùng' : ''}
                    </Text>
                  </View>
                ))}
              </View>
            )}

            {deckServices.length > 0 && (
              <View style={styles.card}>
                <SectionHeading title="Dịch vụ & hoạt động trên tàu" />
                {deckServices.map(svc => {
                  const matchedArea = svc.modelAreaId
                    ? shipMap.decks.flatMap(d => d.areas).find(a => a.modelAreaId === svc.modelAreaId)
                    : undefined;
                  const candidate = matchedArea ? resolveAreaNodeCandidate(matchedArea) : null;
                  return (
                    <Pressable
                      key={svc.cruiseOfferingId}
                      accessibilityRole="button"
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
                      style={styles.listRow}>
                      <Text style={styles.rowTitle}>{svc.offeringName}</Text>
                      <Text style={ui.caption}>
                        {svc.locationSummary ?? 'Trên tàu'}
                        {svc.deckCode ? ` · Tầng ${svc.deckCode}` : ''}
                        {svc.hasEntitlement ? ' · Có quyền lợi' : ''}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}

            {shipMap.shoreActivities.length > 0 && (
              <View style={styles.card}>
                <SectionHeading title="Hoạt động trên bờ (ngoài sơ đồ tàu)" />
                {shipMap.shoreActivities.map(act => (
                  <View key={act.cruiseOfferingId} style={styles.listRow}>
                    <Text style={styles.rowTitle}>{act.offeringName}</Text>
                    <Text style={ui.caption}>
                      {act.locationSummary ?? 'Tại điểm dừng trên bờ'}
                      {act.hasEntitlement ? ' · Có quyền lợi' : ''}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </PassengerScaffold>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
  loading: { paddingVertical: spacing.xl, alignItems: 'center', gap: spacing.sm },
  card: {
    backgroundColor: lightTheme.surface,
    borderRadius: controls.cardRadius,
    borderWidth: 1,
    borderColor: lightTheme.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  fallbackCard: {
    backgroundColor: lightTheme.surfaceHover,
    borderRadius: controls.cardRadius,
    borderWidth: 1,
    borderColor: lightTheme.border,
    padding: spacing.md,
    gap: spacing.xs,
  },
  cardTitle: { ...typeScale.title, color: lightTheme.text },
  viewerControls: { gap: spacing.xs },
  chipRow: { gap: spacing.xs },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: lightTheme.border,
    backgroundColor: lightTheme.surface,
  },
  chipSelected: {
    backgroundColor: brand.navy,
    borderColor: brand.navy,
  },
  chipText: { ...typeScale.caption, color: lightTheme.text },
  chipTextSelected: { color: '#FFFFFF', fontWeight: '600' },
  listRow: {
    paddingVertical: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: lightTheme.border,
    gap: 2,
  },
  highlightedRow: {
    backgroundColor: lightTheme.surfaceHover,
    paddingHorizontal: spacing.xs,
    borderRadius: controls.radius,
  },
  rowTitle: { ...typeScale.body, fontWeight: '600', color: lightTheme.text },
  unmatchedNote: { ...typeScale.caption, color: '#9A6700' },
});
