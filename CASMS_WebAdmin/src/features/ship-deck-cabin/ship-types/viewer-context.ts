import { createContext, type ComponentType, type ReactNode } from 'react'
import type { StoredDesign } from './api'

export const ShipViewerContext = createContext<{
  DesignViewer: ComponentType<{ design: StoredDesign; workspace?: boolean; summary?: ReactNode; onCabinCount?: (count: number, version: string) => void }>
  RecordViewer: ComponentType<{ ship: string }>
  BleDevicePanel?: ComponentType<{ shipId: string; shipCode?: string; shipName?: string }>
  readBundle: (file: File) => Promise<{ modelKey: string }>
  fingerprint: (value: unknown) => Promise<string>
} | null>(null)
