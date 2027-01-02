import { useEffect, useRef, useState } from 'react'
import { Button, TechnicalDetails } from '@/shared/ui'
import { viewerErrorText } from './model'
import { createModelScene, type ModelScene, type CameraView } from './scene'
import styles from './Viewer.module.css'
import type { Point, SceneMarker } from './ble'

const MODEL_LOAD_TIMEOUT_MS = 90_000
const MODEL_PARSE_TIMEOUT_MS = 20_000
const SLOW_CONNECT_HINT_MS = 10_000

function raceTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    promise.finally(() => {
      if (timer !== undefined) clearTimeout(timer)
    }),
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), timeoutMs)
    }),
  ])
}

export type ModelCanvasCoreProps = {
  workspace?: boolean
  sourcePath?: string
  loadBytes: (signal: AbortSignal, onProgress: (loaded: number, total: number | null) => void) => Promise<ArrayBuffer>
  autoFocusSelection?: boolean
  selectionLabel?: string
  selectionContext?: string
  publicModel?: boolean
  ship: string
  model: string
  file: string
  selected: string
  onPick: (name: string) => void
  markers?: SceneMarker[]
  focusedMarker?: string
  placing?: boolean
  onPlace?: (point: Point, node: string) => void
  onMarker?: (id: string) => void
}

export function ModelCanvasCore({
  ship,
  model,
  file,
  selected,
  onPick,
  markers,
  focusedMarker,
  placing = false,
  workspace = false,
  onPlace,
  onMarker,
  publicModel = false,
  autoFocusSelection = false,
  selectionLabel,
  selectionContext,
  sourcePath,
  loadBytes,
}: ModelCanvasCoreProps) {
  const host = useRef<HTMLDivElement>(null)
  const scene = useRef<ModelScene | null>(null)
  const pick = useRef(onPick)
  const [state, setState] = useState<{
    loading: boolean
    stage: 'connecting' | 'downloading' | 'parsing'
    slowLoading: boolean
    loaded: number
    total: number
    error: string
    emptyGeometry: boolean
  }>({ loading: true, stage: 'connecting', slowLoading: false, loaded: 0, total: 0, error: '', emptyGeometry: false })
  const [attempt, setAttempt] = useState(0)
  const [wire, setWire] = useState(false)
  const [focused, setFocused] = useState(false)
  const [cameraView, setCameraView] = useState<CameraView | null>('perspective')
  const [fullscreen, setFullscreen] = useState(false)
  const dragStart = useRef<{ x: number; y: number } | null>(null)

  const handleRetry = () => {
    setState({
      loading: true,
      stage: 'connecting',
      slowLoading: false,
      loaded: 0,
      total: 0,
      error: '',
      emptyGeometry: false,
    })
    setWire(false)
    setFocused(false)
    setCameraView('perspective')
    setAttempt(n => n + 1)
  }

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === host.current?.parentElement)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  useEffect(() => {
    pick.current = onPick
  }, [onPick])

  const placement = useRef(onPlace)
  const markerPick = useRef(onMarker)
  useEffect(() => {
    placement.current = onPlace
    markerPick.current = onMarker
  }, [onPlace, onMarker])

  const loaderRef = useRef(loadBytes)
  useEffect(() => {
    loaderRef.current = loadBytes
  }, [loadBytes])

  useEffect(() => {
    if (!host.current) return
    const controller = new AbortController()
    let alive = true
    let engine: ModelScene | null = null
    let timedOut = false
    const timeout = window.setTimeout(() => {
      timedOut = true
      controller.abort()
    }, MODEL_LOAD_TIMEOUT_MS)
    const slowTimer = window.setTimeout(() => {
      if (alive) setState(s => (s.loading ? { ...s, slowLoading: true } : s))
    }, SLOW_CONNECT_HINT_MS)
    const onProgress = (loaded: number, total: number | null) => {
      if (alive) {
        setState(s => ({
          ...s,
          loading: true,
          stage: 'downloading',
          loaded,
          total: total ?? 0,
          error: '',
          emptyGeometry: false,
        }))
      }
    }
    void Promise.resolve()
      .then(() => {
        if (alive) {
          setState({
            loading: true,
            stage: 'connecting',
            slowLoading: false,
            loaded: 0,
            total: 0,
            error: '',
            emptyGeometry: false,
          })
        }
        controller.signal.throwIfAborted()
        if (!host.current) throw new Error('Khung xem 3D chưa sẵn sàng.')
        engine = createModelScene(
          host.current,
          name => pick.current(name),
          () => {
            if (alive) setState(s => ({ ...s, loading: false, slowLoading: false, error: 'Ngữ cảnh 3D đã bị ngắt. Tải lại mô hình để tiếp tục.' }))
          },
          (point, node) => placement.current?.(point, node),
          id => markerPick.current?.(id),
        )
        scene.current = engine
        return loaderRef.current(controller.signal, onProgress)
      })
      .then(async bytes => {
        if (!alive) return
        setState(s => ({ ...s, stage: 'parsing' }))
        if (!engine) throw new Error('Khung xem 3D chưa sẵn sàng để dựng mô hình.')
        const loaded = await raceTimeout(
          engine.load(bytes),
          MODEL_PARSE_TIMEOUT_MS,
          'Trình duyệt xử lý mô hình 3D quá thời gian cho phép. Vui lòng thử tải lại.',
        )
        if (alive) {
          setState(s => ({
            ...s,
            loading: false,
            slowLoading: false,
            emptyGeometry: (loaded?.meshCount ?? 0) === 0,
          }))
        }
      })
      .catch(error => {
        if (alive) {
          const message = timedOut
            ? 'Hết thời gian kết nối tải mô hình 3D. Vui lòng thử tải lại.'
            : error instanceof Error && error.name !== 'AbortError' && error.message
              ? error.message
              : 'Tải mô hình bị gián đoạn hoặc quá thời gian. Vui lòng thử tải lại.'
          setState(s => ({
            ...s,
            loading: false,
            slowLoading: false,
            error: message,
            emptyGeometry: false,
          }))
        }
      })
      .finally(() => {
        window.clearTimeout(timeout)
        window.clearTimeout(slowTimer)
      })

    return () => {
      alive = false
      controller.abort()
      window.clearTimeout(timeout)
      window.clearTimeout(slowTimer)
      engine?.dispose()
      scene.current = null
    }
  }, [ship, model, file, attempt, publicModel, sourcePath])

  useEffect(() => {
    if (!state.loading) {
      const found = scene.current?.select(selected, autoFocusSelection) ?? false
      setFocused(found)
      if (found && autoFocusSelection) setCameraView('perspective')
    }
  }, [selected, state.loading, autoFocusSelection])

  useEffect(() => {
    if (!state.loading) scene.current?.markers(markers ?? [])
  }, [markers, state.loading])

  useEffect(() => {
    if (!state.loading && focusedMarker && scene.current?.focusMarker(focusedMarker)) {
      setCameraView('perspective')
    }
  }, [focusedMarker, state.loading])

  useEffect(() => {
    scene.current?.placement(placing)
  }, [placing, state.loading])

  const view = (value: CameraView) => {
    scene.current?.view(value)
    setCameraView(value)
  }
  const unavailable = state.loading || Boolean(state.error) || state.emptyGeometry
  const errorText = workspace ? viewerErrorText(state.error) : state.error
  const tools = (
    <div role={workspace ? 'group' : undefined} aria-label={workspace ? 'Điều khiển mô hình' : undefined}>
      <button type="button" aria-label="Phóng to" title="Phóng to" disabled={unavailable} onClick={() => scene.current?.zoom(0.8)}>＋</button>
      <button type="button" aria-label="Thu nhỏ" title="Thu nhỏ" disabled={unavailable} onClick={() => scene.current?.zoom(1.25)}>−</button>
      <button type="button" title="Đặt lại góc phối cảnh và khung nhìn" disabled={unavailable} onClick={() => view('perspective')}>Đặt lại</button>
      <button type="button" aria-pressed={wire} disabled={unavailable} onClick={() => { setWire(!wire); scene.current?.wireframe(!wire) }}>Khung lưới</button>
      {selected && (
        <button type="button" disabled={unavailable} onClick={() => { setFocused(scene.current?.select(selected, true) ?? false); setCameraView('perspective') }}>
          Xem vị trí đã chọn
        </button>
      )}
    </div>
  )
  const freeState = <span role="status" aria-live="polite">{cameraView === null ? 'Góc tự do' : ''}</span>

  return (
    <section className={`${styles.canvasPanel} ${workspace ? styles.typeCanvas : ''}`} aria-label="Khung xem mô hình 3D">
      <div className={styles.canvasToolbar}>
        <div role="group" aria-label="Góc nhìn mô hình">
          {([['perspective', 'Phối cảnh'], ['top', 'Từ trên'], ['side', 'Mạn tàu'], ['front', 'Mũi tàu']] as const).map(([value, label]) => (
            <button type="button" key={value} title={label} aria-pressed={cameraView === value} onClick={() => view(value)} disabled={unavailable}>{label}</button>
          ))}
        </div>
        {workspace && tools}
        <button
          type="button"
          aria-pressed={fullscreen}
          title={fullscreen ? 'Thoát toàn màn hình' : 'Xem toàn màn hình'}
          onClick={() => {
            const element = host.current?.parentElement
            if (document.fullscreenElement) void document.exitFullscreen()
            else void element?.requestFullscreen().catch(() => {})
          }}
        >
          {fullscreen ? 'Thoát toàn màn hình ↙' : 'Toàn màn hình ↗'}
        </button>
        {workspace && freeState}
      </div>
      <div
        className={styles.canvas}
        ref={host}
        onPointerDownCapture={event => { dragStart.current = { x: event.clientX, y: event.clientY } }}
        onPointerMoveCapture={event => {
          if (dragStart.current && event.buttons && Math.hypot(event.clientX - dragStart.current.x, event.clientY - dragStart.current.y) > 5) {
            setCameraView(null)
          }
        }}
        onPointerUpCapture={() => { dragStart.current = null }}
        onPointerCancelCapture={() => { dragStart.current = null }}
      />
      {selected && selectionLabel && !state.loading && !state.error && (
        <div className={styles.selectionLabel} role="status">
          <span className={styles.locationDot} aria-hidden="true" />
          <div><strong>{selectionLabel}</strong><span>{selectionContext}</span></div>
          {!focused && <span>Không tìm thấy vị trí trên sơ đồ</span>}
        </div>
      )}
      {state.loading && (
        <div className={styles.canvasOverlay} role="status">
          <span className={styles.loader} />
          <strong>{state.stage === 'parsing' ? 'Đang dựng mô hình 3D…' : 'Đang tải mô hình'}</strong>
          <span>
            {state.stage === 'parsing'
              ? 'Đang xử lý hình khối 3D…'
              : state.loaded
                ? `${(state.loaded / 1048576).toFixed(1)} MB${state.total ? ` / ${(state.total / 1048576).toFixed(1)} MB` : ''}`
                : 'Đang kết nối…'}
          </span>
          {state.stage === 'downloading' && state.total > 0 && <progress value={state.loaded} max={state.total} aria-label="Tiến độ tải mô hình" />}
          {state.slowLoading && (
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={handleRetry}>
              Thử tải lại ngay
            </Button>
          )}
        </div>
      )}
      {state.error && (
        <div className={styles.canvasOverlay} role="alert">
          <strong>Chưa hiển thị được mô hình</strong>
          <p>{errorText}</p>
          <Button type="button" tone="secondary" size="compact" autoWidth onClick={handleRetry}>
            Tải lại mô hình
          </Button>
          {errorText !== state.error && <TechnicalDetails label="Chi tiết lỗi" entries={[['Thông tin chẩn đoán', state.error]]} />}
        </div>
      )}
      {!state.loading && !state.error && state.emptyGeometry && (
        <div className={styles.canvasOverlay} role="status">
          <strong>Tệp mô hình hiện tại chưa có hình khối 3D</strong>
          <p>Tệp <code>{file}</code> chưa chứa dữ liệu hình học (0 khối). Hãy nhập gói mô hình GLB đầy đủ từ quy trình Nhập mô hình để hiển thị tàu và định vị vị trí trực quan.</p>
        </div>
      )}
      {!workspace && <div className={styles.canvasBottom}>{tools}{freeState}</div>}
      {selected && !focused && <span className={styles.srOnly}>Vị trí đang chọn được tô nổi bật trên mô hình 3D nếu có trong sơ đồ đang hiển thị.</span>}
    </section>
  )
}
