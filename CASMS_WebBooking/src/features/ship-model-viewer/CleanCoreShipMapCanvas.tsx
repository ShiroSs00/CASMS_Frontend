import { useEffect, useRef, useState } from 'react'
import { Button } from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { createModelScene, type CameraView, type ModelScene } from './scene'
import viewerStyles from './Viewer.module.css'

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
}: {
  cacheKey: string
  loadAsset: (signal: AbortSignal) => Promise<ArrayBuffer>
  selectedNode: string
  onPickNode?: (nodeName: string) => boolean | void
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<ModelScene | null>(null)
  const pickRef = useRef(onPickNode)
  const loadAssetRef = useRef(loadAsset)

  const [attempt, setAttempt] = useState(0)
  const [settledKey, setSettledKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [emptyGeometry, setEmptyGeometry] = useState(false)
  const [wireframe, setWireframe] = useState(false)

  const requestKey = `${cacheKey}|${attempt}`
  const loading = settledKey !== requestKey

  useEffect(() => {
    pickRef.current = onPickNode
    loadAssetRef.current = loadAsset
  }, [loadAsset, onPickNode])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const controller = new AbortController()
    let alive = true
    let engine: ModelScene | null = null

    void Promise.resolve()
      .then(() => {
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
        return loadAssetRef.current(controller.signal)
      })
      .then(async bytes => {
        if (!alive || controller.signal.aborted) return
        const loaded = await engine?.load(bytes)
        if (!alive) return
        setError(null)
        setEmptyGeometry((loaded?.meshCount ?? 0) === 0)
        setSettledKey(requestKey)
      })
      .catch(err => {
        if (!alive || controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setError(
          err instanceof CleanCoreApiError
            ? err.message
            : 'Thiết bị hoặc trình duyệt chưa hỗ trợ hiển thị mô hình 3D. Vui lòng xem danh sách boong và dịch vụ bên dưới.',
        )
        setSettledKey(requestKey)
      })

    return () => {
      alive = false
      controller.abort()
      engine?.dispose()
      sceneRef.current = null
    }
  }, [requestKey])

  useEffect(() => {
    if (!loading && !error) {
      sceneRef.current?.select(selectedNode || '', Boolean(selectedNode))
    }
  }, [error, loading, selectedNode])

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
          <strong>Đang tải sơ đồ tàu 3D…</strong>
        </div>
      )}

      {error && (
        <div className={viewerStyles.canvasOverlay} role="alert">
          <strong>Không hiển thị được mô hình 3D</strong>
          <p>{error}</p>
          <Button
            type="button"
            tone="secondary"
            size="compact"
            autoWidth
            onClick={() => {
              setWireframe(false)
              setError(null)
              setAttempt(n => n + 1)
            }}
          >
            Tải lại mô hình
          </Button>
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
          <button type="button" aria-label="Phóng to" disabled={loading || Boolean(error)} onClick={() => sceneRef.current?.zoom(0.8)}>＋</button>
          <button type="button" aria-label="Thu nhỏ" disabled={loading || Boolean(error)} onClick={() => sceneRef.current?.zoom(1.25)}>−</button>
          <button type="button" disabled={loading || Boolean(error)} onClick={() => setView('perspective')}>Đặt lại góc nhìn</button>
          <button
            type="button"
            aria-pressed={wireframe}
            disabled={loading || Boolean(error)}
            onClick={() => {
              const next = !wireframe
              setWireframe(next)
              sceneRef.current?.wireframe(next)
            }}
          >
            Khung lưới
          </button>
        </div>
      </div>
    </section>
  )
}
