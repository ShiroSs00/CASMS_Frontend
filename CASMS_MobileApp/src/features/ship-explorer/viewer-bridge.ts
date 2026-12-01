export type ViewerCameraView = 'perspective' | 'top' | 'side' | 'front';

export type ViewerHostCommand =
  | { type: 'LOAD_GLB'; requestId: string; generation: number; base64: string }
  | { type: 'SELECT_NODE'; requestId: string; generation: number; nodeName: string; focus: boolean; color?: 'gold' | 'teal' }
  | { type: 'CLEAR_SELECTION'; generation: number }
  | { type: 'CAMERA_VIEW'; view: ViewerCameraView }
  | { type: 'ZOOM'; factor: number }
  | { type: 'RESET_CAMERA' }
  | { type: 'DISPOSE' };

export type ViewerEvent =
  | { type: 'READY' }
  | { type: 'MODEL_LOADED'; requestId: string; generation: number }
  | { type: 'MODEL_ERROR'; requestId: string; generation: number }
  | { type: 'SELECTION_RESULT'; requestId: string; generation: number; nodeName: string; found: boolean }
  | { type: 'NODE_PICKED'; generation: number; candidates: string[] }
  | { type: 'WEBGL_CONTEXT_LOST'; generation: number }
  | { type: 'WEBGL_UNAVAILABLE'; reason: string };

/** Strictly validate messages received from the isolated WebView renderer. */
export function parseViewerEvent(raw: string): ViewerEvent | null {
  if (typeof raw !== 'string' || raw.length > 16384) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const msg = parsed as Record<string, unknown>;
  switch (msg.type) {
    case 'READY':
      return { type: 'READY' };
    case 'MODEL_LOADED':
    case 'MODEL_ERROR':
      if (typeof msg.requestId !== 'string' || typeof msg.generation !== 'number') return null;
      return { type: msg.type, requestId: msg.requestId, generation: msg.generation };
    case 'SELECTION_RESULT':
      if (
        typeof msg.requestId !== 'string' ||
        typeof msg.generation !== 'number' ||
        typeof msg.nodeName !== 'string' ||
        typeof msg.found !== 'boolean'
      ) {
        return null;
      }
      return {
        type: 'SELECTION_RESULT',
        requestId: msg.requestId,
        generation: msg.generation,
        nodeName: msg.nodeName,
        found: msg.found,
      };
    case 'NODE_PICKED':
      if (
        typeof msg.generation !== 'number' ||
        !Array.isArray(msg.candidates) ||
        !msg.candidates.every(item => typeof item === 'string')
      ) {
        return null;
      }
      return { type: 'NODE_PICKED', generation: msg.generation, candidates: msg.candidates };
    case 'WEBGL_CONTEXT_LOST':
      if (typeof msg.generation !== 'number') return null;
      return { type: 'WEBGL_CONTEXT_LOST', generation: msg.generation };
    case 'WEBGL_UNAVAILABLE':
      return { type: 'WEBGL_UNAVAILABLE', reason: typeof msg.reason === 'string' ? msg.reason : 'unknown' };
    default:
      return null;
  }
}
