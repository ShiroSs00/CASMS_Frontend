import { api, ApiError, getApiUrl } from '@/lib/api';

import { buildPublicModelAssetUrl, readPublicShipModel, type PublicShipModel } from './public-model-contracts';

/** 24 MB safety limit for a single public GLB asset on mobile devices. */
const MAX_GLB_BYTES = 24 * 1024 * 1024;

export async function fetchPublicShipModel(shipId: string, signal?: AbortSignal): Promise<PublicShipModel> {
  if (!shipId) throw new ApiError('Chưa xác định được tàu của chuyến đi hiện tại.', 400);
  const raw = await api.request<unknown>(`/ships/${encodeURIComponent(shipId)}/public-model`, {
    signal,
    authenticated: false,
  });
  return readPublicShipModel(raw, shipId);
}

export async function fetchPublicModelAssetBase64(input: {
  shipId: string;
  modelId: string;
  assetPath: string;
  signal?: AbortSignal;
  onProgress?: (progress: { loaded: number; total: number } | null) => void;
}): Promise<{ base64: string; byteLength: number }> {
  const url = buildPublicModelAssetUrl(getApiUrl(), input.shipId, input.modelId, input.assetPath);
  const response = await fetch(url, {
    method: 'GET',
    cache: 'no-store',
    signal: input.signal,
    headers: { Accept: 'model/gltf-binary, application/octet-stream' },
  });

  if (response.status === 404 || response.status === 410) {
    throw new ApiError('Mô hình 3D không còn được công bố hoặc chưa có dữ liệu cho boong này.', response.status, 'SHIP_MODEL_UNAVAILABLE');
  }
  if (!response.ok) {
    throw new ApiError('Không thể tải mô hình 3D lúc này. Vui lòng thử lại.', response.status);
  }

  const headerLength = Number(response.headers.get('content-length') ?? '0');
  if (Number.isFinite(headerLength) && headerLength > MAX_GLB_BYTES) {
    throw new ApiError('Tệp mô hình vượt quá giới hạn dung lượng hiển thị trên thiết bị di động.', 413, 'SHIP_MODEL_TOO_LARGE');
  }

  let bytes: Uint8Array;
  if (response.body && typeof response.body.getReader === 'function' && Number.isFinite(headerLength) && headerLength > 0) {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        loaded += value.byteLength;
        if (loaded > MAX_GLB_BYTES) {
          void reader.cancel();
          throw new ApiError('Tệp mô hình vượt quá giới hạn dung lượng hiển thị trên thiết bị di động.', 413, 'SHIP_MODEL_TOO_LARGE');
        }
        chunks.push(value);
        input.onProgress?.({ loaded, total: headerLength });
      }
    }
    bytes = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > MAX_GLB_BYTES) {
      throw new ApiError('Tệp mô hình vượt quá giới hạn dung lượng hiển thị trên thiết bị di động.', 413, 'SHIP_MODEL_TOO_LARGE');
    }
    bytes = new Uint8Array(buffer);
    input.onProgress?.(null);
  }

  if (bytes.byteLength < 12) {
    throw new ApiError('Dữ liệu mô hình 3D chưa hợp lệ.', 502, 'SHIP_MODEL_INVALID');
  }

  return {
    base64: uint8ArrayToBase64(bytes),
    byteLength: bytes.byteLength,
  };
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  const chunkSize = 0x6000; // divisible by 3
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const end = Math.min(offset + chunkSize, bytes.length);
    let out = '';
    for (let i = offset; i < end; i += 3) {
      const b0 = bytes[i];
      const has1 = i + 1 < end;
      const has2 = i + 2 < end;
      const b1 = has1 ? bytes[i + 1] : 0;
      const b2 = has2 ? bytes[i + 2] : 0;
      const triplet = (b0 << 16) | (b1 << 8) | b2;
      out +=
        BASE64_CHARS[(triplet >> 18) & 0x3f] +
        BASE64_CHARS[(triplet >> 12) & 0x3f] +
        (has1 ? BASE64_CHARS[(triplet >> 6) & 0x3f] : '=') +
        (has2 ? BASE64_CHARS[triplet & 0x3f] : '=');
    }
    parts.push(out);
  }
  return parts.join('');
}
