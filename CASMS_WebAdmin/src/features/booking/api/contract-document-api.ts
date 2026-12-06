import { ApiError, apiRequestHtml } from '@/shared/api'

export const CONTRACT_IFRAME_SANDBOX = 'allow-same-origin allow-modals'

const CONTRACT_CSP_META =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:; base-uri \'none\'; form-action \'none\';">'

const CONTRACT_VIEWER_STYLE =
  '<style>.no-print{display:none !important;}</style>'

/**
 * Defense-in-depth sanitizer for Backend-generated A4 contract HTML before isolated iframe rendering.
 * Strips scripts, active embeds, meta refreshes, inline event handlers, javascript: URLs, and form actions,
 * and injects a strict CSP meta tag while preserving Backend A4 print CSS.
 */
export function prepareIsolatedContractHtml(rawHtml: string): string {
  let clean = rawHtml
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<(?:iframe|object|embed|applet|base)\b[^>]*>[\s\S]*?<\/(?:iframe|object|embed|applet|base)>/gi, '')
    .replace(/<(?:iframe|object|embed|applet|base)\b[^>]*\/?>/gi, '')
    .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?\s*refresh\b[^>]*>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src|action|formaction)\s*=\s*(?:"\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^"]*"|'\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^']*')/gi, '$1="#"')
    .replace(/\s+action\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')

  const injection = `${CONTRACT_CSP_META}\n${CONTRACT_VIEWER_STYLE}`
  if (/<head\b[^>]*>/i.test(clean)) {
    clean = clean.replace(/<head\b[^>]*>/i, match => `${match}\n${injection}`)
  } else if (/<html\b[^>]*>/i.test(clean)) {
    clean = clean.replace(/<html\b[^>]*>/i, match => `${match}\n<head>${injection}</head>`)
  } else {
    clean = `<!DOCTYPE html><html lang="vi"><head>${injection}</head><body>${clean}</body></html>`
  }
  return clean
}

export function hashContractDocument(html: string): string {
  let hash = 2166136261
  for (let i = 0; i < html.length; i += 1) {
    hash ^= html.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export async function getContractHtml(bookingId: string, signal?: AbortSignal): Promise<string> {
  const id = bookingId.trim()
  if (!id) {
    throw new ApiError('Thiếu mã đặt chỗ để tải hợp đồng.', 400, 'INVALID_BOOKING_ID')
  }
  return apiRequestHtml(`/booking/${encodeURIComponent(id)}/contract/print`, { signal })
}
