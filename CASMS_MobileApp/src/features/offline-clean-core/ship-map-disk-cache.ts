import { ApiError } from '@/lib/api';

import { generateSecureUuidV4, sha256Hex } from './crypto-vault';

export type ShipMapDiskAdapter = {
  readBytes(path: string): Promise<Uint8Array | null>;
  writeBytes(path: string, bytes: Uint8Array): Promise<void>;
  moveAtomically(fromPath: string, toPath: string): Promise<void>;
  deleteFile(path: string): Promise<void>;
  listFiles(dirPrefix: string): Promise<{ path: string; size: number; modifiedAtMs: number }[]>;
};

export type ShipMapCacheDescriptor = {
  apiUrl: string;
  ownerUserId: string;
  shipId: string;
  assetUrl: string;
  modelVersion: string;
  expectedSha256Hex?: string | null;
  expectedByteLength?: number | null;
};

const DEFAULT_MAX_CACHE_BYTES = 50 * 1024 * 1024; // 50 MB bounded private disk cache
const DEFAULT_MAX_ENTRIES = 6;
const GLB_MAGIC_LE = 0x46546c67; // "glTF" little-endian header

function normalizeHost(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') {
      throw new Error('unsupported protocol');
    }
    return u.origin.toLowerCase();
  } catch {
    throw new ApiError('Địa chỉ tệp mô hình tàu 3D không hợp lệ.', 400, 'INVALID_ASSET_URL');
  }
}

function isValidGlbBinary(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  const declaredLen = view.getUint32(8, true);
  return magic === GLB_MAGIC_LE && version === 2 && declaredLen === bytes.byteLength;
}

function cacheKeyForDescriptor(desc: ShipMapCacheDescriptor): string {
  return sha256Hex(
    `${desc.apiUrl.toLowerCase()}|${desc.ownerUserId.toLowerCase()}|${desc.shipId.toLowerCase()}|${desc.modelVersion}|${desc.assetUrl}`,
  );
}

/**
 * G1.4: Bounded private file cache for GLB ship-map resources with:
 * - Authorized host check
 * - Declared byte length + SHA-256 + GLB header verification
 * - Temp-file write + atomic publication (cleaning temp file on error/abort)
 * - Bounded LRU disk eviction
 * - Strict (apiUrl, ownerUserId) isolation preventing cross-account reuse
 */
export class BoundedShipMapDiskCache {
  private readonly adapter: ShipMapDiskAdapter;
  private readonly rootDir: string;
  private readonly maxBytes: number;
  private readonly maxEntries: number;
  private activeClearPromise: Promise<void> | null = null;

  constructor(
    adapter: ShipMapDiskAdapter,
    options?: { rootDir?: string; maxBytes?: number; maxEntries?: number },
  ) {
    this.adapter = adapter;
    this.rootDir = options?.rootDir ?? 'casms-ship-map-cache/';
    this.maxBytes = options?.maxBytes ?? DEFAULT_MAX_CACHE_BYTES;
    this.maxEntries = options?.maxEntries ?? DEFAULT_MAX_ENTRIES;
  }

  private assertAuthorizedHost(desc: ShipMapCacheDescriptor): void {
    const apiOrigin = normalizeHost(desc.apiUrl);
    const assetOrigin = normalizeHost(desc.assetUrl);
    if (apiOrigin !== assetOrigin) {
      throw new ApiError('Nguồn tải mô hình tàu 3D không thuộc máy chủ được cấp phép.', 403, 'UNAUTHORIZED_ASSET_HOST');
    }
  }

  private validateBytes(bytes: Uint8Array, desc: ShipMapCacheDescriptor): void {
    if (!isValidGlbBinary(bytes)) {
      throw new ApiError('Tệp mô hình tàu 3D bị hỏng hoặc không đúng định dạng GLB.', 502, 'CORRUPT_GLB_ASSET');
    }
    if (typeof desc.expectedByteLength === 'number' && desc.expectedByteLength > 0 && bytes.byteLength !== desc.expectedByteLength) {
      throw new ApiError('Kích thước tệp mô hình tàu 3D không khớp khai báo.', 502, 'GLB_SIZE_MISMATCH');
    }
    if (desc.expectedSha256Hex) {
      const actualHash = sha256Hex(bytes);
      if (actualHash.toLowerCase() !== desc.expectedSha256Hex.trim().toLowerCase()) {
        throw new ApiError('Mã kiểm tra SHA-256 của mô hình tàu 3D không khớp.', 502, 'GLB_CHECKSUM_MISMATCH');
      }
    }
  }

  async readVerifiedCachedAsset(desc: ShipMapCacheDescriptor): Promise<Uint8Array | null> {
    if (this.activeClearPromise) {
      await this.activeClearPromise.catch(() => {});
    }
    this.assertAuthorizedHost(desc);
    const finalPath = `${this.rootDir}${cacheKeyForDescriptor(desc)}.glb`;
    const bytes = await this.adapter.readBytes(finalPath);
    if (!bytes) return null;
    try {
      this.validateBytes(bytes, desc);
      return bytes;
    } catch {
      // Corrupt or mismatched cache entry -> evict immediately and fail closed
      await this.adapter.deleteFile(finalPath).catch(() => {});
      return null;
    }
  }

  async storeVerifiedAssetAtomically(
    desc: ShipMapCacheDescriptor,
    bytes: Uint8Array,
    signal?: AbortSignal,
  ): Promise<string> {
    this.assertAuthorizedHost(desc);
    if (signal?.aborted) {
      throw new ApiError('Tải mô hình tàu 3D đã bị hủy.', 0, 'ABORTED');
    }
    const key = cacheKeyForDescriptor(desc);
    // FIX-07: Unique temporary filename per concurrent write to avoid collision/corruption.
    const tmpPath = `${this.rootDir}${key}.${generateSecureUuidV4().slice(0, 8)}.tmp`;
    const finalPath = `${this.rootDir}${key}.glb`;

    try {
      this.validateBytes(bytes, desc);
      await this.adapter.writeBytes(tmpPath, bytes);
      if (signal?.aborted) {
        await this.adapter.deleteFile(tmpPath).catch(() => {});
        throw new ApiError('Tải mô hình tàu 3D bị hủy trước khi hoàn tất lưu.', 0, 'ABORTED');
      }
      await this.adapter.moveAtomically(tmpPath, finalPath);
      await this.evictIfOverBudget(finalPath);
      return finalPath;
    } catch (error) {
      await this.adapter.deleteFile(tmpPath).catch(() => {});
      throw error;
    }
  }

  private async evictIfOverBudget(keepPath: string): Promise<void> {
    const files = (await this.adapter.listFiles(this.rootDir))
      .filter(f => f.path.endsWith('.glb'))
      .sort((a, b) => a.modifiedAtMs - b.modifiedAtMs);

    let totalBytes = files.reduce((acc, f) => acc + f.size, 0);
    let count = files.length;

    for (const file of files) {
      if (totalBytes <= this.maxBytes && count <= this.maxEntries) break;
      if (file.path === keepPath && count > 1) continue;
      await this.adapter.deleteFile(file.path).catch(() => {});
      totalBytes -= file.size;
      count -= 1;
    }
  }

  async clearAll(): Promise<void> {
    const op = (async () => {
      const files = await this.adapter.listFiles(this.rootDir).catch(() => []);
      for (const file of files) {
        await this.adapter.deleteFile(file.path).catch(() => {});
      }
    })();
    this.activeClearPromise = op;
    try {
      await op;
    } finally {
      if (this.activeClearPromise === op) {
        this.activeClearPromise = null;
      }
    }
  }
}

export function createInMemoryShipMapDiskAdapter(): {
  adapter: ShipMapDiskAdapter;
  files: Map<string, { bytes: Uint8Array; modifiedAtMs: number }>;
} {
  const files = new Map<string, { bytes: Uint8Array; modifiedAtMs: number }>();
  let clock = 1000;
  const adapter: ShipMapDiskAdapter = {
    async readBytes(path) {
      return files.get(path)?.bytes ?? null;
    },
    async writeBytes(path, bytes) {
      files.set(path, { bytes: new Uint8Array(bytes), modifiedAtMs: ++clock });
    },
    async moveAtomically(fromPath, toPath) {
      const entry = files.get(fromPath);
      if (!entry) throw new Error('temp file missing');
      files.set(toPath, { bytes: entry.bytes, modifiedAtMs: ++clock });
      files.delete(fromPath);
    },
    async deleteFile(path) {
      files.delete(path);
    },
    async listFiles(dirPrefix) {
      const out: { path: string; size: number; modifiedAtMs: number }[] = [];
      for (const [path, entry] of files.entries()) {
        if (path.startsWith(dirPrefix)) {
          out.push({ path, size: entry.bytes.byteLength, modifiedAtMs: entry.modifiedAtMs });
        }
      }
      return out;
    },
  };
  return { adapter, files };
}

/**
 * FIX-07: Production Expo FileSystem private disk cache adapter using `expo-file-system` (Paths.cache).
 */
export function createExpoFileSystemDiskAdapter(): ShipMapDiskAdapter {
  const resolveFile = async (relPath: string) => {
    const fs = await import('expo-file-system');
    const cacheDir = new fs.Directory(fs.Paths.cache, 'casms-ship-map-cache');
    if (!cacheDir.exists) {
      cacheDir.create({ intermediates: true, idempotent: true });
    }
    const name = relPath.replace(/^casms-ship-map-cache\//, '');
    return { fs, cacheDir, file: new fs.File(cacheDir, name) };
  };

  return {
    async readBytes(path) {
      try {
        const { file } = await resolveFile(path);
        if (!file.exists) return null;
        return await file.bytes();
      } catch {
        return null;
      }
    },
    async writeBytes(path, bytes) {
      const { file } = await resolveFile(path);
      file.write(bytes);
    },
    async moveAtomically(fromPath, toPath) {
      const { file: src } = await resolveFile(fromPath);
      const { file: dst } = await resolveFile(toPath);
      if (dst.exists) dst.delete();
      src.move(dst);
    },
    async deleteFile(path) {
      try {
        const { file } = await resolveFile(path);
        if (file.exists) file.delete();
      } catch {
        // Non-fatal cleanup
      }
    },
    async listFiles() {
      try {
        const { fs, cacheDir } = await resolveFile('_list');
        if (!cacheDir.exists) return [];
        const entries = cacheDir.list();
        const out: { path: string; size: number; modifiedAtMs: number }[] = [];
        for (const entry of entries) {
          if (entry instanceof fs.File) {
            out.push({
              path: `casms-ship-map-cache/${entry.name}`,
              size: entry.size ?? 0,
              modifiedAtMs: entry.modificationTime ?? 0,
            });
          }
        }
        return out;
      } catch {
        return [];
      }
    },
  };
}

let singletonDiskCache: BoundedShipMapDiskCache | null = null;

export function getProductionShipMapDiskCache(): BoundedShipMapDiskCache {
  if (!singletonDiskCache) {
    const isNodeRuntime =
      typeof process !== 'undefined' && typeof process.versions === 'object' && Boolean(process.versions?.node);
    const adapter = isNodeRuntime ? createInMemoryShipMapDiskAdapter().adapter : createExpoFileSystemDiskAdapter();
    singletonDiskCache = new BoundedShipMapDiskCache(adapter);
  }
  return singletonDiskCache;
}

export function __setProductionShipMapDiskCacheForTest(cache: BoundedShipMapDiskCache | null): void {
  singletonDiskCache = cache;
}
