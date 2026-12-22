import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type ComponentType, type Ref } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { WebViewMessageEvent, WebViewProps } from 'react-native-webview';

import { brand, controls, spacing, statusColors } from '@/constants/ocevie';

import { parseViewerEvent, type ViewerCameraView, type ViewerHostCommand } from './viewer-bridge';
import { SHIP_VIEWER_HTML } from './viewer/ship-viewer-html';

type WebViewInstance = { postMessage: (message: string) => void };
type SafeWebViewComponent = ComponentType<WebViewProps & { ref?: Ref<WebViewInstance> }>;

const globalStore = globalThis as typeof globalThis & {
  __ocevieRncWebView?: SafeWebViewComponent | null;
  __ocevieRncWebViewPromise?: Promise<SafeWebViewComponent | null>;
};

/**
 * Lazy-load react-native-webview once per JS runtime and cache on globalThis so
 * Expo Router eager route evaluation or Fast Refresh never re-registers RNCWebView.
 */
function loadWebViewComponentAsync(): Promise<SafeWebViewComponent | null> {
  if (Platform.OS === 'web') return Promise.resolve(null);
  if (globalStore.__ocevieRncWebView !== undefined) {
    return Promise.resolve(globalStore.__ocevieRncWebView);
  }
  if (!globalStore.__ocevieRncWebViewPromise) {
    globalStore.__ocevieRncWebViewPromise = import('react-native-webview')
      .then(mod => {
        const candidate = (mod.WebView ?? mod.default ?? null) as unknown as SafeWebViewComponent | null;
        globalStore.__ocevieRncWebView = candidate;
        return candidate;
      })
      .catch(() => {
        globalStore.__ocevieRncWebView = null;
        return null;
      });
  }
  return globalStore.__ocevieRncWebViewPromise;
}

export type ShipModelViewerHandle = {
  setCameraView(view: ViewerCameraView): void;
  zoom(factor: number): void;
  resetCamera(): void;
};

export type ViewerLoadState = 'preparing' | 'loading' | 'loaded' | 'error' | 'webgl-unavailable';

export const ShipModelViewer = forwardRef<
  ShipModelViewerHandle,
  {
    shipId: string;
    modelId: string;
    assetPath: string;
    height: number;
    selectedNode?: string | null;
    selectionColor?: 'gold' | 'teal';
    loadGlbBase64?: (
      signal: AbortSignal,
      onProgress?: (progress: { loaded: number; total: number }) => void,
    ) => Promise<{ base64: string }>;
    assetCacheKey?: string;
    onPickCandidates?: (candidates: string[]) => void;
    onSelectionResult?: (nodeName: string, found: boolean) => void;
    onWebGLUnavailable?: () => void;
  }
>(function ShipModelViewer(
  {
    shipId,
    modelId,
    assetPath,
    height,
    selectedNode,
    selectionColor = 'gold',
    loadGlbBase64,
    assetCacheKey,
    onPickCandidates,
    onSelectionResult,
    onWebGLUnavailable,
  },
  ref,
) {
  const webViewRef = useRef<WebViewInstance | null>(null);
  const cachedWebView = Platform.OS === 'web' ? null : globalStore.__ocevieRncWebView;
  const initiallyResolved = Platform.OS === 'web' || cachedWebView !== undefined;
  const [WebViewImpl, setWebViewImpl] = useState<SafeWebViewComponent | null>(() => cachedWebView ?? null);
  const [webViewResolved, setWebViewResolved] = useState<boolean>(initiallyResolved);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<ViewerLoadState>(
    initiallyResolved && !cachedWebView ? 'webgl-unavailable' : 'preparing',
  );
  const [errorText, setErrorText] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ loaded: number; total: number } | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);

  const generationRef = useRef(0);
  const activeRequestIdRef = useRef('');

  useEffect(() => {
    if (webViewResolved) return;
    let active = true;
    void loadWebViewComponentAsync().then(loaded => {
      if (!active) return;
      setWebViewImpl(() => loaded);
      setWebViewResolved(true);
      if (!loaded) {
        setState('webgl-unavailable');
      }
    });
    return () => {
      active = false;
    };
  }, [webViewResolved]);

  useEffect(() => {
    if (webViewResolved && !WebViewImpl) {
      onWebGLUnavailable?.();
    }
  }, [WebViewImpl, onWebGLUnavailable, webViewResolved]);

  const postCommand = useCallback((command: ViewerHostCommand) => {
    webViewRef.current?.postMessage(JSON.stringify(command));
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      setCameraView(view: ViewerCameraView) {
        if (ready) postCommand({ type: 'CAMERA_VIEW', view });
      },
      zoom(factor: number) {
        if (ready) postCommand({ type: 'ZOOM', factor });
      },
      resetCamera() {
        if (ready) postCommand({ type: 'RESET_CAMERA' });
      },
    }),
    [postCommand, ready],
  );

  useEffect(() => {
    return () => {
      postCommand({ type: 'DISPOSE' });
    };
  }, [postCommand]);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const generation = ++generationRef.current;
    const keyPart = assetCacheKey ?? `${modelId}:${assetPath}`;
    const requestId = `${keyPart}:${generation}`;
    activeRequestIdRef.current = requestId;

    setState('loading');
    setErrorText(null);
    setProgress(null);

    const handleProgress = (next: { loaded: number; total: number } | null) => {
      if (!controller.signal.aborted && generationRef.current === generation) {
        setProgress(next);
      }
    };

    const loadPromise = loadGlbBase64
      ? loadGlbBase64(controller.signal, handleProgress)
      : Promise.reject(new Error('Không có bộ nạp mô hình 3D hợp lệ cho phiên hiện tại.'));

    void loadPromise
      .then(({ base64 }) => {
        if (controller.signal.aborted || generationRef.current !== generation) return;
        postCommand({ type: 'LOAD_GLB', requestId, generation, base64 });
      })
      .catch(error => {
        if (controller.signal.aborted || generationRef.current !== generation) return;
        setState('error');
        setErrorText(error instanceof Error ? error.message : 'Không thể tải mô hình 3D lúc này.');
      });

    return () => {
      controller.abort();
    };
  }, [assetCacheKey, assetPath, loadGlbBase64, modelId, postCommand, ready, reloadSeq, shipId]);

  useEffect(() => {
    if (!ready || state !== 'loaded') return;
    const generation = generationRef.current;
    if (!selectedNode) {
      postCommand({ type: 'CLEAR_SELECTION', generation });
      return;
    }
    postCommand({
      type: 'SELECT_NODE',
      requestId: `sel:${generation}:${selectedNode}`,
      generation,
      nodeName: selectedNode,
      focus: true,
      color: selectionColor,
    });
  }, [postCommand, ready, selectedNode, selectionColor, state]);

  function handleMessage(event: WebViewMessageEvent) {
    const parsed = parseViewerEvent(event.nativeEvent.data);
    if (!parsed) return;

    if (parsed.type === 'READY') {
      setReady(true);
      return;
    }
    if (parsed.type === 'WEBGL_UNAVAILABLE' || parsed.type === 'WEBGL_CONTEXT_LOST') {
      setState('webgl-unavailable');
      onWebGLUnavailable?.();
      return;
    }
    if (parsed.type === 'MODEL_LOADED') {
      if (parsed.generation === generationRef.current && parsed.requestId === activeRequestIdRef.current) {
        setState('loaded');
        setProgress(null);
      }
      return;
    }
    if (parsed.type === 'MODEL_ERROR') {
      if (parsed.generation === generationRef.current && parsed.requestId === activeRequestIdRef.current) {
        setState('error');
        setErrorText('Không thể hiển thị tệp mô hình 3D cho khu vực này.');
      }
      return;
    }
    if (parsed.type === 'SELECTION_RESULT') {
      if (parsed.generation === generationRef.current) {
        onSelectionResult?.(parsed.nodeName, parsed.found);
      }
      return;
    }
    if (parsed.type === 'NODE_PICKED') {
      if (parsed.generation === generationRef.current) {
        onPickCandidates?.(parsed.candidates);
      }
    }
  }

  if (Platform.OS === 'web' || (webViewResolved && !WebViewImpl)) {
    return (
      <View style={[styles.container, { height }, styles.fallbackBox]}>
        <Text style={styles.overlayText}>Trình xem 3D hiện chưa khả dụng trên thiết bị này.</Text>
      </View>
    );
  }

  if (!webViewResolved || !WebViewImpl) {
    return (
      <View style={[styles.container, { height }]}>
        <View style={styles.overlay} pointerEvents="none">
          <ActivityIndicator color={brand.gold} />
          <Text style={styles.overlayText}>Đang chuẩn bị sơ đồ 3D…</Text>
        </View>
      </View>
    );
  }

  const pct = progress && progress.total > 0 ? Math.min(100, Math.round((progress.loaded / progress.total) * 100)) : null;

  return (
    <View style={[styles.container, { height }]}>
      <WebViewImpl
        ref={webViewRef}
        source={{ html: SHIP_VIEWER_HTML }}
        originWhitelist={['about:blank']}
        onShouldStartLoadWithRequest={(req: { url: string }) => req.url === 'about:blank' || req.url.startsWith('data:')}
        javaScriptEnabled
        domStorageEnabled={false}
        allowFileAccess={false}
        allowUniversalAccessFromFileURLs={false}
        mixedContentMode="never"
        bounces={false}
        scrollEnabled={false}
        overScrollMode="never"
        onMessage={handleMessage}
        onError={() => {
          setState('webgl-unavailable');
          onWebGLUnavailable?.();
        }}
        style={styles.webview}
      />

      {(state === 'preparing' || state === 'loading') && (
        <View style={styles.overlay} pointerEvents="none">
          <ActivityIndicator color={brand.gold} />
          <Text style={styles.overlayText}>
            {state === 'preparing'
              ? 'Đang chuẩn bị sơ đồ 3D…'
              : pct !== null
                ? `Đang tải mô hình (${pct}%)…`
                : 'Đang tải mô hình 3D…'}
          </Text>
        </View>
      )}

      {state === 'error' && (
        <View style={styles.overlay}>
          <Text style={styles.errorText}>{errorText ?? 'Không thể tải mô hình 3D.'}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setReloadSeq(v => v + 1)}
            style={({ pressed }) => [styles.retryBtn, pressed && { opacity: 0.78 }]}>
            <Text style={styles.retryText}>Thử tải lại mô hình</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: controls.cardRadius,
    overflow: 'hidden',
    backgroundColor: '#0B2035',
    borderWidth: 1,
    borderColor: '#1B496E',
    position: 'relative',
  },
  webview: {
    flex: 1,
    backgroundColor: '#0B2035',
  },
  fallbackBox: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(6, 26, 43, 0.82)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.sm,
  },
  overlayText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    color: brand.pearl,
    textAlign: 'center',
  },
  errorText: {
    fontSize: 13,
    lineHeight: 19,
    color: statusColors.warning.background,
    textAlign: 'center',
  },
  retryBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: brand.teal,
    marginTop: 4,
  },
  retryText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    color: brand.pearl,
  },
});
