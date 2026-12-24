import { useMemo } from 'react'
import { buildLocalQrSvgSpec } from '../lib/local-qr-svg'

/**
 * Renders an opaque boarding QR token locally as an accessible crisp SVG.
 * Never makes network calls, never persists the token, and never exposes the raw token string in aria/text.
 */
export function LocalQrSvg({
  value,
  label,
  sizePx = 200,
}: {
  value: string
  label: string
  sizePx?: number
}) {
  const spec = useMemo(() => {
    try {
      return buildLocalQrSvgSpec(value, 4)
    } catch {
      return null
    }
  }, [value])

  if (!spec) {
    return null
  }

  return (
    <svg
      role="img"
      aria-label={label}
      width={sizePx}
      height={sizePx}
      viewBox={`0 0 ${spec.viewBoxSize} ${spec.viewBoxSize}`}
      shapeRendering="crispEdges"
      style={{
        display: 'block',
        width: sizePx,
        height: sizePx,
        maxWidth: '100%',
        background: '#ffffff',
        borderRadius: 8,
        border: '1px solid var(--border, #d8d5cc)',
      }}
    >
      <rect width={spec.viewBoxSize} height={spec.viewBoxSize} fill="#ffffff" />
      <path d={spec.pathData} fill="#0b2a4a" />
    </svg>
  )
}
