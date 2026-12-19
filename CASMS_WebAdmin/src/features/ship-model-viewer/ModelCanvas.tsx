import { useCallback } from 'react'
import { apiAsset } from '@/shared/api'
import { assetPath } from './model'
import { ModelCanvasCore, type ModelCanvasCoreProps } from './ModelCanvasCore'

export type ModelCanvasProps = Omit<ModelCanvasCoreProps, 'loadBytes'> & {
  loadBytes?: ModelCanvasCoreProps['loadBytes']
}

export function ModelCanvas(props: ModelCanvasProps) {
  const { loadBytes, sourcePath, publicModel = false, ship, model, file } = props
  const fallbackLoadBytes = useCallback(
    (signal: AbortSignal, onProgress: (loaded: number, total: number | null) => void) =>
      apiAsset(
        sourcePath ?? (publicModel ? assetPath(ship, model, file).replace('/models/', '/public-model/') : assetPath(ship, model, file)),
        signal,
        (loaded, total) => onProgress(loaded, total),
        publicModel,
      ),
    [sourcePath, publicModel, ship, model, file],
  )
  return <ModelCanvasCore {...props} loadBytes={loadBytes ?? fallbackLoadBytes} />
}
