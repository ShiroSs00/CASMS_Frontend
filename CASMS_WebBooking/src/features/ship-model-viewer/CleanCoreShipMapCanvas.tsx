import { useEffect, useRef, useState } from 'react'
import { Button } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { createModelScene, type CameraView, type ModelScene } from './scene'
import viewerStyles from './Viewer.module.css'

const GLB_PARSE_TIMEOUT_MS = 20_000
const SLOW_LOADING_HINT_MS = 10_000

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    promise.finally(() => {
      if (timer !== undefined) clearTimeout(timer)
    }),
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => {
        reject(
          new CleanCoreApiError({
            message,
            status: 0,
            kind: 'timeout',
            code: 'GLB_PARSE_TIMEOUT',
            retryableRead: true,
          }),
        )
      }, timeoutMs)
    }),
  ])
}

/**
 * Isolated Clean Core 3D Ship Map renderer inside ship-model-viewer feature.
 * Receives an authenticated binary asset loader callback from the app composition layer
 * (never imports legacy apiAsset or booking feature directly).
 */
export function CleanCoreShipMapCanvas({
  cacheKey,
  loadAsset,
  selectedNode,
  onPickNode,
  onClose3D,
}: {
  cacheKey: string
  loadAsset: (signal: AbortSignal, onProgress?: (loaded: number, total: number | null) => void) => Promise<ArrayBuffer>
  selectedNode: string
  onPickNode?: (nodeName: string) => boolean | void
  onClose3D?: () => void
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<ModelScene | null>(null)
  const pickRef = useRef(onPickNode)
  const loadAssetRef = useRef(loadAsset)

  const [attempt, setAttempt] = useState(0)
  const [settledKey, setSettledKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [emptyGeometry, setEmptyGeometry] = useState(false)
  const [stage, setStage] = useState<'downloading' | 'parsing'>('downloading')
  const [progress, setProgress] = useState<{ loaded: number; total: number }>({ loaded: 0, total: 0 })
  const [slowLoading, setSlowLoading] = useState(false)
  const [wireframeState, setWireframeState] = useState<{ key: string; enabled: boolean }>({ key: cacheKey, enabled: false })
  const [unmappedSelection, setUnmappedSelection] = useState<{ key: string; node: string } | null>(null)

  const requestKey = `${cacheKey}|${attempt}`
  const loading = settledKey !== requestKey
  const wireframe = wireframeState.key === cacheKey && wireframeState.enabled
  const showUnmappedNotice = Boolean(
    selectedNode
      && !loading
      && !error
      && !emptyGeometry
      && unmappedSelection
      && unmappedSelection.key === requestKey
      && unmappedSelection.node === selectedNode,
  )

  useEffect(() => {
    pickRef.current = onPickNode
    loadAssetRef.current = loadAsset
  }, [loadAsset, onPickNode])

  const retryLoad = () => {
    setWireframeState({ key: cacheKey, enabled: false })
    setUnmappedSelection(null)
    setError(null)
    setEmptyGeometry(false)
    setProgress({ loaded: 0, total: 0 })
    setStage('downloading')
    setSlowLoading(false)
    setAttempt(n => n + 1)
  }

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const controller = new AbortController()
    let alive = true
    let unmounted = false
    let engine: ModelScene | null = null
    const slowTimer = window.setTimeout(() => {
      if (alive) setSlowLoading(true)
    }, SLOW_LOADING_HINT_MS)

    void Promise.resolve()
      .then(() => {
        setStage('downloading')
        setProgress({ loaded: 0, total: 0 })
        setSlowLoading(false)
        if (!hostRef.current) throw new Error('Khung hiển thị 3D chưa sẵn sàng.')
        engine = createModelScene(
          hostRef.current,
          name => pickRef.current?.(name),
          () => {
            if (alive) {
              setError('Ngữ cảnh đồ họa 3D đã bị ngắt. Bạn có thể tải lại hoặc xem danh sách boong bên dưới.')
              setSettledKey(requestKey)
            }
          },
        )
        sceneRef.current = engine
        return loadAssetRef.current(controller.signal, (loaded, total) => {
          if (alive) setProgress({ loaded, total: total ?? 0 })
        })
      })
      .then(async bytes => {
        if (!alive || unmounted) return
        setStage('parsing')
        if (!engine) {
          throw new Error('Khung hiển thị 3D chưa sẵn sàng để dựng mô hình.')
        }
        const loaded = await withTimeout(
          engine.load(bytes),
          GLB_PARSE_TIMEOUT_MS,
          'Trình duyệt xử lý mô hình 3D quá lâu. Bạn có thể thử tải lại hoặc xem sơ đồ boong dạng danh sách bên dưới.',
        )
        if (!alive || unmounted) return
        setError(null)
        setEmptyGeometry((loaded?.meshCount ?? 0) === 0)
        setSettledKey(requestKey)
      })
      .catch(err => {
        if (!alive || unmounted) return
        const message =
          err instanceof CleanCoreApiError
            ? err.message
            : 'Thiết bị hoặc trình duyệt chưa hỗ trợ hiển thị mô hình 3D. Vui lòng xem danh sách boong và dịch vụ bên dưới.'
        setError(message)
        setSettledKey(requestKey)
      })
      .finally(() => {
        window.clearTimeout(slowTimer)
      })

    return () => {
      alive = false
      unmounted = true
      window.clearTimeout(slowTimer)
      controller.abort()
      engine?.dispose()
      sceneRef.current = null
    }
  }, [requestKey])

  useEffect(() => {
    let cancelled = false
    if (!loading && !error) {
      const found = sceneRef.current?.select(selectedNode || '', Boolean(selectedNode))
      queueMicrotask(() => {
        if (cancelled) return
        if (selectedNode && found === false) {
          setUnmappedSelection({ key: requestKey, node: selectedNode })
        } else {
          setUnmappedSelection(null)
        }
      })
    }
    return () => {
      cancelled = true
    }
  }, [error, loading, requestKey, selectedNode])

  const setView = (view: CameraView) => sceneRef.current?.view(view)

  return (
    <section className={viewerStyles.canvasPanel} aria-label="Khung xem sơ đồ tàu 3D">
      <div className={viewerStyles.canvasToolbar}>
        <div>
          {(
            [
              ['perspective', 'Phối cảnh'],
              ['top', 'Từ trên'],
              ['side', 'Mạn tàu'],
              ['front', 'Mũi tàu'],
            ] as const
          ).map(([value, label]) => (
            <button
              type="button"
              key={value}
              onClick={() => setView(value)}
              disabled={loading || Boolean(error)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className={viewerStyles.canvas} ref={hostRef} />

      {loading && (
        <div className={viewerStyles.canvasOverlay} role="status">
          <span className={viewerStyles.loader} />
          <strong>{stage === 'parsing' ? 'Đang dựng sơ đồ tàu 3D…' : 'Đang tải sơ đồ tàu 3D…'}</strong>
          {stage === 'downloading' && progress.loaded > 0 && (
            <span>
              {(progress.loaded / 1048576).toFixed(1)} MB
              {progress.total > 0 ? ` / ${(progress.total / 1048576).toFixed(1)} MB` : ''}
            </span>
          )}
          {stage === 'downloading' && progress.total > 0 && (
            <progress value={progress.loaded} max={progress.total} aria-label="Tiến độ tải sơ đồ tàu 3D" />
          )}
          {slowLoading && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center', marginTop: 8 }}>
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={retryLoad}>
                Thử tải lại
              </Button>
              {onClose3D && (
                <Button type="button" tone="text" size="compact" autoWidth onClick={onClose3D}>
                  Xem danh sách boong 2D
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {error && (
        <div className={viewerStyles.canvasOverlay} role="alert">
          <strong>Không hiển thị được mô hình 3D</strong>
          <p>{error}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={retryLoad}>
              Thử tải lại mô hình
            </Button>
            {onClose3D && (
              <Button type="button" tone="text" size="compact" autoWidth onClick={onClose3D}>
                Ẩn khung 3D, xem danh sách boong
              </Button>
            )}
          </div>
        </div>
      )}

      {!loading && !error && emptyGeometry && (
        <div className={viewerStyles.canvasOverlay} role="status">
          <strong>Mô hình chưa có hình khối 3D</strong>
          <p>Bạn vẫn có thể tra cứu vị trí boong, phòng và khu vực dịch vụ ở danh sách bên dưới.</p>
        </div>
      )}

      <div className={viewerStyles.canvasBottom}>
        <div>
          <button type="button" title="Phóng to" aria-label="Phóng to" disabled={loading || Boolean(error)} onClick={() => sceneRef.current?.zoom(0.8)}>＋</button>
          <button type="button" title="Thu nhỏ" aria-label="Thu nhỏ" disabled={loading || Boolean(error)} onClick={() => sceneRef.current?.zoom(1.25)}>−</button>
          <button type="button" disabled={loading || Boolean(error)} onClick={() => setView('perspective')}>Đặt lại góc nhìn</button>
          <button
            type="button"
            aria-pressed={wireframe}
            disabled={loading || Boolean(error)}
            onClick={() => {
              const next = !wireframe
              setWireframeState({ key: cacheKey, enabled: next })
              sceneRef.current?.wireframe(next)
            }}
          >
            Khung lưới
          </button>
        </div>
        {showUnmappedNotice && (
          <span className={viewerStyles.canvasSelectionHint} role="status" aria-live="polite">
            Vị trí đang chọn chưa có khung định vị riêng trên mô hình 3D này — xem chi tiết ở danh sách boong bên dưới.
          </span>
        )}
      </div>
    </section>
  )
}
