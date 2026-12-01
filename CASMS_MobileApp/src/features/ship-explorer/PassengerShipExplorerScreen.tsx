import { useQuery } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { OceVieSignatureSurface } from '@/components/passenger/OceVieSignatureSurface';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { EmptyState, SearchField, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { brand, controls, lightTheme, spacing, statusColors } from '@/constants/ocevie';
import { useSelectedItinerary } from '@/features/itinerary/itinerary-api';
import { ErrorNotice, LivePage, Loading, SingleVoyageStatusView } from '@/features/passenger-actions/PassengerActionUI';
import { passengerKey } from '@/features/passenger-actions/passenger-hooks';
import { usePassengerRefresh } from '@/hooks/use-passenger-refresh';
import { ApiError } from '@/lib/api';

import { resolvePassengerCabinLocation } from './cabin-location';
import { filterPublicAreas, type PublicArea, type PublicCabin } from './public-model-contracts';
import { fetchPublicShipModel } from './ship-explorer-api';
import { ShipModelViewer, type ShipModelViewerHandle } from './ShipModelViewer';

type SelectedTarget =
  | { kind: 'my-cabin'; cabin: PublicCabin; deckName: string; verifiedOnModel: boolean }
  | { kind: 'area'; area: PublicArea; deckName: string; verifiedOnModel: boolean };

export function PassengerShipExplorerScreen() {
  const { height } = useWindowDimensions();
  const catalog = useSelectedItinerary();
  const { voyage, cruise, person, context } = catalog;
  const shipId = cruise?.shipId ?? '';
  const viewerRef = useRef<ShipModelViewerHandle>(null);

  // Always re-verify public model publication on open; never serve stale/revoked cache.
  const modelQuery = useQuery({
    queryKey: passengerKey(context.owner, context.auth.session?.signedInAt, 'public-ship-model', shipId, catalog.activationSeq),
    queryFn: ({ signal }) => fetchPublicShipModel(shipId, signal),
    enabled: catalog.voyageStatus === 'ready' && !!shipId,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  const [deckId, setDeckId] = useState<string>('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<SelectedTarget | null>(null);
  const [cabinNotice, setCabinNotice] = useState<string | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const model = modelQuery.error ? undefined : modelQuery.data;
  const manifest = model?.manifest;
  const sortedDecks = useMemo(
    () => (manifest ? [...manifest.decks].sort((a, b) => a.number - b.number) : []),
    [manifest],
  );
  const activeDeck = sortedDecks.find(d => d.id === deckId);
  const activeAsset = activeDeck?.asset ?? manifest?.assets.exterior ?? '';

  const myCabinLocation = useMemo(() => {
    if (!model) return { status: 'unmapped' as const };
    return resolvePassengerCabinLocation({
      cabinId: person?.cabinId,
      cabinMappings: model.cabinMappings,
      manifest: model.manifest,
    });
  }, [model, person?.cabinId]);

  const filteredAreas = useMemo(
    () => (manifest ? filterPublicAreas(manifest, deckId, search) : []),
    [deckId, manifest, search],
  );

  const { refreshing: manualRefreshing, onRefresh } = usePassengerRefresh(async () => {
    setCabinNotice(null);
    const tasks: Promise<unknown>[] = [catalog.refetch()];
    if (shipId) tasks.push(modelQuery.refetch());
    await Promise.allSettled(tasks);
  });

  function handleFindMyCabin() {
    setCabinNotice(null);
    if (!model) return;
    if (myCabinLocation.status === 'unassigned') {
      setCabinNotice('Cabin của bạn chưa được phân bổ vật lý. Vui lòng kiểm tra lại sau hoặc liên hệ quầy dịch vụ.');
      return;
    }
    if (myCabinLocation.status === 'unmapped') {
      setCabinNotice(
        person?.cabinNumber
          ? `Cabin ${person.cabinNumber} chưa có vị trí định vị trên sơ đồ 3D. Bạn vẫn có thể khám phá từng boong bên dưới.`
          : 'Chưa xác định được vị trí cabin của bạn trên sơ đồ 3D.',
      );
      return;
    }
    setDeckId(myCabinLocation.deck.id);
    setSelected({
      kind: 'my-cabin',
      cabin: myCabinLocation.cabin,
      deckName: myCabinLocation.deck.name,
      verifiedOnModel: false,
    });
  }

  function handleSelectArea(area: PublicArea) {
    setCabinNotice(null);
    const deck = sortedDecks.find(d => d.id === area.deckId);
    if (deck && deck.id !== deckId) setDeckId(deck.id);
    setSelected({
      kind: 'area',
      area,
      deckName: deck?.name ?? `Tầng ${area.deckNumber}`,
      verifiedOnModel: false,
    });
  }

  function handlePickCandidates(candidates: string[]) {
    if (!manifest) return;
    for (const candidate of candidates) {
      if (myCabinLocation.status === 'found' && myCabinLocation.nodeName === candidate) {
        setSelected({
          kind: 'my-cabin',
          cabin: myCabinLocation.cabin,
          deckName: myCabinLocation.deck.name,
          verifiedOnModel: true,
        });
        return;
      }
      const area = manifest.areas.find(item => item.nodeName === candidate);
      if (area) {
        const deck = sortedDecks.find(d => d.id === area.deckId);
        setSelected({
          kind: 'area',
          area,
          deckName: deck?.name ?? `Tầng ${area.deckNumber}`,
          verifiedOnModel: true,
        });
        return;
      }
    }
  }

  function handleSelectionResult(nodeName: string, found: boolean) {
    setSelected(current => {
      if (!current) return current;
      const expectedNode = current.kind === 'my-cabin' ? current.cabin.nodeName : current.area.nodeName;
      if (expectedNode !== nodeName) return current;
      if (!found) {
        setCabinNotice('Không tìm thấy vị trí tương ứng trên mô hình boong đang hiển thị.');
        return null;
      }
      return { ...current, verifiedOnModel: true };
    });
  }

  const notPublished = modelQuery.error instanceof ApiError && (modelQuery.error.status === 404 || modelQuery.error.status === 410);
  const viewerHeight = Math.max(250, Math.min(360, Math.round(height * 0.42)));
  const selectedNodeName = selected
    ? selected.kind === 'my-cabin'
      ? selected.cabin.nodeName
      : selected.area.nodeName
    : null;

  return (
    <LivePage title="Khám phá tàu 3D" permission="BOOKING_READ" onRefresh={onRefresh} refreshing={manualRefreshing}>
      {catalog.voyageStatus !== 'ready' ? (
        <SingleVoyageStatusView
          status={catalog.voyageStatus}
          error={catalog.error}
          paused={catalog.fetchStatus === 'paused'}
          onRetry={onRefresh}
        />
      ) : !shipId ? (
        <EmptyState
          icon="directions_boat"
          title="Chưa có thông tin tàu"
          description="Sơ đồ tàu 3D sẽ khả dụng khi thông tin tàu của chuyến đi được xác nhận."
        />
      ) : modelQuery.isLoading ? (
        <Loading text="Đang chuẩn bị sơ đồ tàu 3D…" />
      ) : notPublished ? (
        <EmptyState
          icon="directions_boat"
          title="Mô hình 3D chưa được công bố"
          description="Sơ đồ 3D cho con tàu này hiện chưa mở công khai. Bạn vẫn có thể xem thông tin tàu và cabin ở màn Khám phá tàu."
        />
      ) : modelQuery.error ? (
        <ErrorNotice error={modelQuery.error} retry={() => { void modelQuery.refetch(); }} />
      ) : model && manifest ? (
        <>
          <OceVieSignatureSurface variant="ship-explorer">
            <Text style={styles.shipEyebrow}>{voyage?.cruiseName ?? 'Chuyến đi hiện tại'}</Text>
            <Text style={styles.shipTitle}>{cruise?.shipName ?? 'Sơ đồ tàu 3D'}</Text>
            <Text style={styles.shipSub}>
              Xoay, thu phóng và chọn từng boong để định vị cabin của bạn và các khu vực công cộng.
            </Text>
          </OceVieSignatureSurface>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.deckBar}
            accessibilityRole="tablist"
            accessibilityLabel="Chọn góc nhìn hoặc boong tàu">
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: deckId === '' }}
              onPress={() => { setDeckId(''); setSelected(null); setCabinNotice(null); }}
              style={[styles.deckPill, deckId === '' && styles.deckPillSelected]}>
              <Text style={[styles.deckPillText, deckId === '' && styles.deckPillTextSelected]}>
                Tổng thể tàu
              </Text>
            </Pressable>
            {sortedDecks.map(deck => {
              const active = deckId === deck.id;
              return (
                <Pressable
                  key={deck.id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => { setDeckId(deck.id); setSelected(null); setCabinNotice(null); }}
                  style={[styles.deckPill, active && styles.deckPillSelected]}>
                  <Text style={[styles.deckPillText, active && styles.deckPillTextSelected]}>
                    Tầng {deck.number}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {!webglUnavailable ? (
            <View style={styles.viewerWrap}>
              <ShipModelViewer
                ref={viewerRef}
                key={`${model.shipId}:${model.modelId}`}
                shipId={model.shipId}
                modelId={model.modelId}
                assetPath={activeAsset}
                height={viewerHeight}
                selectedNode={selectedNodeName}
                selectionColor={selected?.kind === 'my-cabin' ? 'gold' : 'teal'}
                onPickCandidates={handlePickCandidates}
                onSelectionResult={handleSelectionResult}
                onWebGLUnavailable={() => setWebglUnavailable(true)}
              />
              <View style={styles.controlsBar}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Góc nhìn phối cảnh"
                  onPress={() => viewerRef.current?.setCameraView('perspective')}
                  style={styles.ctrlBtn}>
                  <Text style={styles.ctrlText}>Phối cảnh</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Góc nhìn từ trên"
                  onPress={() => viewerRef.current?.setCameraView('top')}
                  style={styles.ctrlBtn}>
                  <Text style={styles.ctrlText}>Từ trên</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Phóng to"
                  onPress={() => viewerRef.current?.zoom(0.8)}
                  style={styles.ctrlBtn}>
                  <Text style={styles.ctrlText}>+</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Thu nhỏ"
                  onPress={() => viewerRef.current?.zoom(1.25)}
                  style={styles.ctrlBtn}>
                  <Text style={styles.ctrlText}>−</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Đặt lại góc nhìn"
                  onPress={() => viewerRef.current?.resetCamera()}
                  style={styles.ctrlBtn}>
                  <Text style={styles.ctrlText}>Đặt lại</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.noticeBox}>
              <Text style={styles.noticeText}>
                Thiết bị hiện không thể khởi tạo đồ họa 3D. Bạn vẫn có thể xem thông tin cabin và danh sách khu vực công cộng theo từng boong bên dưới.
              </Text>
            </View>
          )}

          <PassengerButton
            label="Tìm cabin của tôi"
            icon="assignment_ind"
            onPress={handleFindMyCabin}
          />

          {!!cabinNotice && (
            <View style={styles.noticeBox}>
              <Text style={styles.noticeText}>{cabinNotice}</Text>
            </View>
          )}

          {selected && (
            <View style={styles.selectedCard}>
              <View style={styles.selectedTop}>
                <View style={[styles.selectedPill, selected.kind === 'my-cabin' && styles.selectedPillGold]}>
                  <Text style={[styles.selectedPillText, selected.kind === 'my-cabin' && styles.selectedPillTextGold]}>
                    {selected.kind === 'my-cabin' ? 'Cabin của bạn' : 'Khu vực công cộng'}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Bỏ chọn"
                  onPress={() => setSelected(null)}
                  style={styles.clearSelection}>
                  <MaterialIcon name="close" color={lightTheme.textSecondary} size={18} />
                </Pressable>
              </View>
              <Text style={styles.selectedTitle}>
                {selected.kind === 'my-cabin' ? `Phòng ${selected.cabin.cabinNumber}` : selected.area.publicLabel}
              </Text>
              <Text style={ui.caption}>
                {selected.deckName}
                {selected.verifiedOnModel ? ' · Đã định vị trên sơ đồ 3D' : ''}
              </Text>
            </View>
          )}

          <View style={styles.section}>
            <SectionHeading title="Khu vực công cộng" />
            <SearchField
              placeholder="Tìm khu vực trên tàu"
              value={search}
              onChangeText={setSearch}
            />
            {filteredAreas.length === 0 ? (
              <Text style={ui.body}>
                {search ? 'Không tìm thấy khu vực công cộng phù hợp.' : 'Boong đang chọn chưa có khu vực công cộng được công bố.'}
              </Text>
            ) : (
              <View style={styles.areaList}>
                {filteredAreas.map(area => {
                  const isSelected = selected?.kind === 'area' && selected.area.id === area.id;
                  return (
                    <Pressable
                      key={area.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected }}
                      onPress={() => handleSelectArea(area)}
                      style={({ pressed }) => [
                        styles.areaRow,
                        isSelected && styles.areaRowSelected,
                        pressed && { opacity: 0.8 },
                      ]}>
                      <View style={styles.areaIcon}>
                        <MaterialIcon name="explore" color={brand.teal} size={18} />
                      </View>
                      <View style={styles.areaCopy}>
                        <Text style={styles.areaTitle}>{area.publicLabel}</Text>
                        <Text style={ui.caption}>Tầng {area.deckNumber}</Text>
                      </View>
                      <MaterialIcon name="chevron_right" color={lightTheme.textSecondary} size={20} />
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        </>
      ) : null}
    </LivePage>
  );
}

const styles = StyleSheet.create({
  shipEyebrow: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: brand.tealLight },
  shipTitle: { fontSize: 20, lineHeight: 26, fontWeight: '700', color: brand.pearl },
  shipSub: { fontSize: 13, lineHeight: 19, color: '#C9D8E2' },
  deckBar: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  deckPill: {
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: lightTheme.surface,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deckPillSelected: { backgroundColor: brand.navy, borderColor: brand.navy },
  deckPillText: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: lightTheme.textSecondary },
  deckPillTextSelected: { color: brand.pearl },
  viewerWrap: { gap: spacing.xs },
  controlsBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    justifyContent: 'space-between',
  },
  ctrlBtn: {
    flexGrow: 1,
    minWidth: 52,
    minHeight: 40,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: lightTheme.surface,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctrlText: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: brand.navy },
  noticeBox: {
    backgroundColor: statusColors.warning.background,
    borderRadius: 14,
    padding: spacing.md,
  },
  noticeText: { fontSize: 13, lineHeight: 19, color: statusColors.warning.foreground },
  selectedCard: {
    backgroundColor: lightTheme.surface,
    borderRadius: controls.cardRadius,
    borderWidth: 1.5,
    borderColor: brand.teal,
    padding: spacing.md,
    gap: 4,
  },
  selectedTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  selectedPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: brand.tealSoft,
  },
  selectedPillGold: { backgroundColor: 'rgba(212, 175, 55, 0.2)' },
  selectedPillText: { fontSize: 11, lineHeight: 15, fontWeight: '700', color: brand.tealDark },
  selectedPillTextGold: { color: '#8A6B12' },
  clearSelection: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  selectedTitle: { fontSize: 17, lineHeight: 23, fontWeight: '700', color: brand.navy },
  section: { gap: spacing.md },
  areaList: {
    backgroundColor: lightTheme.surface,
    borderRadius: controls.cardRadius,
    borderWidth: 1,
    borderColor: lightTheme.divider,
    overflow: 'hidden',
  },
  areaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    minHeight: 56,
    borderBottomWidth: 1,
    borderBottomColor: lightTheme.divider,
  },
  areaRowSelected: { backgroundColor: brand.tealSoft },
  areaIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: lightTheme.surfaceHover,
    alignItems: 'center',
    justifyContent: 'center',
  },
  areaCopy: { flex: 1, gap: 2 },
  areaTitle: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: brand.navy },
});
