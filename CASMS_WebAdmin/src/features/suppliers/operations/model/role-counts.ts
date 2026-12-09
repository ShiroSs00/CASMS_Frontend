import { WORKFORCE_POSITION_LABELS } from './supplier-v3'
export type RoleCountEntry = {
  positionCode: string
  count: string
}

export const WORKFORCE_POSITION_OPTIONS: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'CAPTAIN', label: 'Thuyền trưởng (CAPTAIN)' },
  { code: 'CHIEF_ENGINEER', label: 'Máy trưởng (CHIEF_ENGINEER)' },
  { code: 'DECK_OFFICER', label: 'Sĩ quan boong (DECK_OFFICER)' },
  { code: 'DECK_HAND', label: 'Thủy thủ boong (DECK_HAND)' },
  { code: 'ENGINE_HAND', label: 'Thợ máy (ENGINE_HAND)' },
  { code: 'SAFETY_OFFICER', label: 'Nhân viên an toàn (SAFETY_OFFICER)' },
  { code: 'HOUSEKEEPING_SUPERVISOR', label: 'Giám sát buồng phòng (HOUSEKEEPING_SUPERVISOR)' },
  { code: 'CABIN_ATTENDANT', label: 'Nhân viên buồng phòng (CABIN_ATTENDANT)' },
  { code: 'SERVICE_STAFF', label: 'Nhân viên phục vụ (SERVICE_STAFF)' },
]

export function positionCodeLabel(code: string): string {
  const additionalLabels: Record<string,string> = { DECK_RATING:'Thủy thủ boong', ENGINE_RATING:'Thợ máy', ENGINE_OFFICER:'Sĩ quan máy', SAFETY_STAFF:'Nhân viên an toàn', LAUNDRY:'Nhân viên giặt ủi', HOUSEKEEPING:'Nhân viên buồng phòng' }
  return additionalLabels[code] ?? WORKFORCE_POSITION_LABELS[code] ?? WORKFORCE_POSITION_OPTIONS.find(opt => opt.code === code)?.label ?? code
}

export function roleCountsToEntries(map: Record<string, number> | undefined | null): RoleCountEntry[] {
  const entries = Object.entries(map ?? {}).map(([positionCode, count]) => ({
    positionCode,
    count: String(count),
  }))
  return entries.length > 0 ? entries : [{ positionCode: 'CAPTAIN', count: '1' }]
}

export function entriesToRoleCounts(entries: RoleCountEntry[]): Record<string, number> | null {
  const out: Record<string, number> = {}
  for (const row of entries) {
    const code = row.positionCode.trim().toUpperCase()
    const qty = Number(row.count.trim())
    if (!code || !Number.isSafeInteger(qty) || qty < 1) return null
    out[code] = (out[code] ?? 0) + qty
  }
  return Object.keys(out).length > 0 ? out : null
}

export function formatRoleCountsSummary(map: Record<string, number> | undefined | null): string {
  const entries = Object.entries(map ?? {})
  if (entries.length === 0) return 'Chưa khai báo chức danh'
  return entries.map(([code, qty]) => `${positionCodeLabel(code)}: ${qty}`).join(' · ')
}
