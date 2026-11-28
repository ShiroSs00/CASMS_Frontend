import { Icon } from '@/shared/ui'
import { UNASSIGNED_SHIP_LABEL } from '../model/ship-grouping'
import styles from './Cruises.module.css'

const SHIP_TONE_CLASSES = [
  styles.shipTagNavy,
  styles.shipTagTeal,
  styles.shipTagSand,
  styles.shipTagSlate,
  styles.shipTagSage,
] as const

function hashShipKey(key: string): number {
  let hash = 0
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0
  }
  return Math.abs(hash)
}

export function ShipHullIcon({ className }: { className?: string }) {
  return (
    <Icon name="ship" className={className ?? styles.shipTagIcon} />
  )
}

export function CruiseShipTag({ shipName }: { shipName?: string | null }) {
  const trimmed = shipName?.trim()
  if (!trimmed) {
    return (
      <span className={`${styles.shipTag} ${styles.shipTagMuted}`}>
        <ShipHullIcon />
        <span>{UNASSIGNED_SHIP_LABEL}</span>
      </span>
    )
  }
  const toneClass = SHIP_TONE_CLASSES[hashShipKey(trimmed) % SHIP_TONE_CLASSES.length]
  return (
    <span className={`${styles.shipTag} ${toneClass}`} title={trimmed}>
      <ShipHullIcon />
      <span>{trimmed}</span>
    </span>
  )
}
