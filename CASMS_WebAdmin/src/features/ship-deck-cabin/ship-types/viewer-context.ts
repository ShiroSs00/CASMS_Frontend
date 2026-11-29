import { createContext, type ComponentType } from 'react'
import type { StoredDesign } from './api'

export const ShipViewerContext = createContext<{
  DesignViewer: ComponentType<{ design: StoredDesign }>
  RecordViewer: ComponentType<{ ship: string }>
  readBundle: (file: File) => Promise<{ modelKey: string }>
  fingerprint: (value: unknown) => Promise<string>
} | null>(null)
