import { ApiError } from '@/lib/api/api-client';

export type PublicDeck = {
  id: string;
  number: number;
  name: string;
  asset: string;
};

export type PublicCabin = {
  id: string;
  nodeName: string;
  deckId: string;
  deckNumber: number;
  cabinNumber: string;
  cabinType: string;
  capacity?: number;
};

export type PublicArea = {
  id: string;
  nodeName: string;
  deckId: string;
  deckNumber: number;
  publicLabel: string;
};

export type PublicManifest = {
  assets: { exterior: string };
  decks: PublicDeck[];
  cabins: PublicCabin[];
  areas: PublicArea[];
};

export type CabinMapping = {
  modelId: string;
  cabinId: string;
};

export type PublicShipModel = {
  shipId: string;
  modelId: string;
  manifest: PublicManifest;
  cabinMappings: CabinMapping[];
};

function fail(message = 'Mô hình tàu công khai chưa khả dụng hoặc dữ liệu chưa hợp lệ.'): never {
  throw new ApiError(message, 502, 'SHIP_MODEL_INVALID');
}

function strictRecord(item: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!item || typeof item !== 'object' || Array.isArray(item)) fail();
  const keys = Object.keys(item);
  if (keys.some(key => !allowed.includes(key))) fail();
  return item as Record<string, unknown>;
}

function nonEmptyText(item: unknown): string {
  return typeof item === 'string' && item.trim().length > 0 ? item.trim() : fail();
}

function finiteNumber(item: unknown): number {
  return typeof item === 'number' && Number.isFinite(item) ? item : fail();
}

export function validatePublicGlbAssetPath(item: unknown): string {
  const path = nonEmptyText(item);
  if (!path.startsWith('public/') || !path.endsWith('.glb') || path.length > 500) fail();
  const segments = path.split('/');
  if (segments.some(part => !part || !/^[\w.-]+$/.test(part) || part === '.' || part === '..')) {
    fail();
  }
  return path;
}

export function decodePublicManifest(value: unknown): PublicManifest {
  const raw = strictRecord(value, ['assets', 'decks', 'cabins', 'areas']);
  const files = strictRecord(raw.assets, ['exterior']);
  const exterior = validatePublicGlbAssetPath(files.exterior);

  if (!Array.isArray(raw.decks) || !Array.isArray(raw.cabins) || !Array.isArray(raw.areas)) {
    fail();
  }

  const deckMap = new Map<string, number>();
  const decks: PublicDeck[] = raw.decks.map(item => {
    const row = strictRecord(item, ['id', 'number', 'name', 'asset']);
    const id = nonEmptyText(row.id);
    if (deckMap.has(id)) fail();
    const number = finiteNumber(row.number);
    deckMap.set(id, number);
    return {
      id,
      number,
      name: nonEmptyText(row.name),
      asset: validatePublicGlbAssetPath(row.asset),
    };
  });

  const ids = new Set<string>();
  const nodes = new Set<string>();
  const assertUnique = (id: string, nodeName: string) => {
    if (ids.has(id) || nodes.has(nodeName)) fail();
    ids.add(id);
    nodes.add(nodeName);
  };

  const cabins: PublicCabin[] = raw.cabins.map(item => {
    const row = strictRecord(item, ['id', 'nodeName', 'deckId', 'deckNumber', 'cabinNumber', 'cabinType', 'capacity']);
    const id = nonEmptyText(row.id);
    const nodeName = nonEmptyText(row.nodeName);
    const deckId = nonEmptyText(row.deckId);
    const deckNumber = finiteNumber(row.deckNumber);
    assertUnique(id, nodeName);
    if (deckMap.get(deckId) !== deckNumber) fail();
    const capacity = row.capacity === undefined || row.capacity === null ? undefined : finiteNumber(row.capacity);
    if (capacity !== undefined && (!Number.isSafeInteger(capacity) || capacity < 1)) fail();
    return {
      id,
      nodeName,
      deckId,
      deckNumber,
      cabinNumber: nonEmptyText(row.cabinNumber),
      cabinType: nonEmptyText(row.cabinType),
      ...(capacity === undefined ? {} : { capacity }),
    };
  });

  const areas: PublicArea[] = raw.areas.map(item => {
    const row = strictRecord(item, ['id', 'nodeName', 'deckId', 'deckNumber', 'publicLabel']);
    const id = nonEmptyText(row.id);
    const nodeName = nonEmptyText(row.nodeName);
    const deckId = nonEmptyText(row.deckId);
    const deckNumber = finiteNumber(row.deckNumber);
    assertUnique(id, nodeName);
    if (deckMap.get(deckId) !== deckNumber) fail();
    return {
      id,
      nodeName,
      deckId,
      deckNumber,
      publicLabel: nonEmptyText(row.publicLabel),
    };
  });

  return { assets: { exterior }, decks, cabins, areas };
}

export function readPublicShipModel(value: unknown, expectedShipId: string): PublicShipModel {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail();
  const data = value as Record<string, unknown>;
  const shipId = nonEmptyText(data.shipId);
  const modelId = nonEmptyText(data.modelId);
  if (shipId.toLowerCase() !== expectedShipId.toLowerCase()) {
    fail('Mô hình không khớp với tàu của chuyến đi hiện tại.');
  }
  const manifest = decodePublicManifest(data.manifest);
  if (!Array.isArray(data.cabinMappings)) {
    fail('Ánh xạ cabin của mô hình chưa hợp lệ.');
  }
  const cabinMappings: CabinMapping[] = data.cabinMappings.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) fail('Ánh xạ cabin của mô hình chưa hợp lệ.');
    const entry = item as Record<string, unknown>;
    return {
      modelId: nonEmptyText(entry.modelId),
      cabinId: nonEmptyText(entry.cabinId),
    };
  });
  return { shipId, modelId, manifest, cabinMappings };
}

export function buildPublicModelAssetUrl(baseUrl: string, shipId: string, modelId: string, assetPath: string): string {
  const safeAsset = validatePublicGlbAssetPath(assetPath);
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const encodedSegments = safeAsset.split('/').map(encodeURIComponent).join('/');
  return `${normalizedBase}/ships/${encodeURIComponent(shipId)}/public-model/${encodeURIComponent(modelId)}/assets/${encodedSegments}`;
}

function normalizeSearch(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

export function filterPublicAreas(manifest: PublicManifest, deckId: string, query: string): PublicArea[] {
  const term = normalizeSearch(query);
  return manifest.areas.filter(
    area => (!deckId || area.deckId === deckId) && (!term || normalizeSearch(area.publicLabel).includes(term)),
  );
}

export function filterPublicCabins(manifest: PublicManifest, deckId: string, query: string): PublicCabin[] {
  const term = normalizeSearch(query);
  return manifest.cabins.filter(
    cabin =>
      (!deckId || cabin.deckId === deckId) &&
      (!term || normalizeSearch(`${cabin.cabinNumber} ${cabin.cabinType}`).includes(term)),
  );
}
