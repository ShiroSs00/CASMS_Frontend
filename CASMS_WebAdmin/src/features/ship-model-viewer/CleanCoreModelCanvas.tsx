import { useCallback } from 'react'
import { fetchModelVersionAsset } from '@/shared/api/clean-core-asset'
import { ModelCanvasCore } from './ModelCanvasCore'

export type CleanCoreModelCanvasProps = {
  modelId: string
  versionId: string
  selectedNode: string
  onPick: (node: string) => void
  selectionLabel?: string
  selectionContext?: string
}

/**
 * Isolated Clean Core 3D viewer adapter (P02-A).
 * Reuses the existing Three.js ModelCanvas + scene engine while routing all binary fetches
 * strictly through authenticated V25 fetchModelVersionAsset (zero legacy apiAsset, zero public bypass).
 */
export function CleanCoreModelCanvas({
  modelId,
  versionId,
  selectedNode,
  onPick,
  selectionLabel,
  selectionContext,
}: CleanCoreModelCanvasProps) {
  const loadBytes = useCallback(
    async (signal: AbortSignal, onProgress: (loaded: number, total: number | null) => void) => {
      const result = await fetchModelVersionAsset({ modelId, versionId, signal, onProgress })
      return result.bytes
    },
    [modelId, versionId],
  )

  return (
    <ModelCanvasCore
      ship={modelId}
      model={versionId}
      file={`${versionId}.glb`}
      selected={selectedNode}
      onPick={onPick}
      workspace
      autoFocusSelection
      selectionLabel={selectionLabel}
      selectionContext={selectionContext}
      loadBytes={loadBytes}
    />
  )
}
