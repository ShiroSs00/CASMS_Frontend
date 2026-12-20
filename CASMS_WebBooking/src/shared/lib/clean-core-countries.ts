/**
 * Shared ISO-3166-1 alpha-2 country list with Vietnamese display names.
 * Used across both Customer Profile and Checkout Passenger forms (R2-03).
 */

export type CleanCoreCountryOption = {
  code: string
  label: string
}

export const CLEAN_CORE_COUNTRIES: readonly CleanCoreCountryOption[] = [
  { code: 'VN', label: 'Việt Nam' },
  { code: 'US', label: 'Hoa Kỳ' },
  { code: 'JP', label: 'Nhật Bản' },
  { code: 'KR', label: 'Hàn Quốc' },
  { code: 'SG', label: 'Singapore' },
  { code: 'TH', label: 'Thái Lan' },
  { code: 'MY', label: 'Malaysia' },
  { code: 'ID', label: 'Indonesia' },
  { code: 'AU', label: 'Úc' },
  { code: 'GB', label: 'Vương quốc Anh' },
  { code: 'FR', label: 'Pháp' },
  { code: 'DE', label: 'Đức' },
  { code: 'CA', label: 'Canada' },
  { code: 'TW', label: 'Đài Loan' },
  { code: 'CN', label: 'Trung Quốc' },
]

export function getCleanCoreCountryLabel(code: string | null | undefined): string {
  if (!code) return ''
  const upper = code.trim().toUpperCase()
  return CLEAN_CORE_COUNTRIES.find(c => c.code === upper)?.label ?? upper
}
