export type StoredDesignAsset = { modelKey: string; assetVersion: string }

export function storedAssetPath(design: StoredDesignAsset, file: string) {
  const parts = file.split('/')
  if (!file.endsWith('.glb') || parts.some(p => !/^[\w.-]+$/.test(p) || p === '.' || p === '..')) {
    throw new Error('Đường dẫn GLB trong manifest không hợp lệ.')
  }
  return '/ship-model-assets/' + encodeURIComponent(design.modelKey) + '/versions/'
    + encodeURIComponent(design.assetVersion) + '/assets/' + parts.map(encodeURIComponent).join('/')
}
