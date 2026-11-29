import type { EditableProfile, OperationalProfile } from './api'

// ISO 3166 alpha-2 codes accepted by Java Locale.getISOCountries().
export const SUPPORTED_FLAG_COUNTRY_CODES = [
  'AD', 'AE', 'AF', 'AG', 'AI', 'AL', 'AM', 'AO', 'AQ', 'AR', 'AS', 'AT', 'AU', 'AW',
  'AX', 'AZ', 'BA', 'BB', 'BD', 'BE', 'BF', 'BG', 'BH', 'BI', 'BJ', 'BL', 'BM', 'BN',
  'BO', 'BQ', 'BR', 'BS', 'BT', 'BV', 'BW', 'BY', 'BZ', 'CA', 'CC', 'CD', 'CF', 'CG',
  'CH', 'CI', 'CK', 'CL', 'CM', 'CN', 'CO', 'CR', 'CU', 'CV', 'CW', 'CX', 'CY', 'CZ',
  'DE', 'DJ', 'DK', 'DM', 'DO', 'DZ', 'EC', 'EE', 'EG', 'EH', 'ER', 'ES', 'ET', 'FI',
  'FJ', 'FK', 'FM', 'FO', 'FR', 'GA', 'GB', 'GD', 'GE', 'GF', 'GG', 'GH', 'GI', 'GL',
  'GM', 'GN', 'GP', 'GQ', 'GR', 'GS', 'GT', 'GU', 'GW', 'GY', 'HK', 'HM', 'HN', 'HR',
  'HT', 'HU', 'ID', 'IE', 'IL', 'IM', 'IN', 'IO', 'IQ', 'IR', 'IS', 'IT', 'JE', 'JM',
  'JO', 'JP', 'KE', 'KG', 'KH', 'KI', 'KM', 'KN', 'KP', 'KR', 'KW', 'KY', 'KZ', 'LA',
  'LB', 'LC', 'LI', 'LK', 'LR', 'LS', 'LT', 'LU', 'LV', 'LY', 'MA', 'MC', 'MD', 'ME',
  'MF', 'MG', 'MH', 'MK', 'ML', 'MM', 'MN', 'MO', 'MP', 'MQ', 'MR', 'MS', 'MT', 'MU',
  'MV', 'MW', 'MX', 'MY', 'MZ', 'NA', 'NC', 'NE', 'NF', 'NG', 'NI', 'NL', 'NO', 'NP',
  'NR', 'NU', 'NZ', 'OM', 'PA', 'PE', 'PF', 'PG', 'PH', 'PK', 'PL', 'PM', 'PN', 'PR',
  'PS', 'PT', 'PW', 'PY', 'QA', 'RE', 'RO', 'RS', 'RU', 'RW', 'SA', 'SB', 'SC', 'SD',
  'SE', 'SG', 'SH', 'SI', 'SJ', 'SK', 'SL', 'SM', 'SN', 'SO', 'SR', 'SS', 'ST', 'SV',
  'SX', 'SY', 'SZ', 'TC', 'TD', 'TF', 'TG', 'TH', 'TJ', 'TK', 'TL', 'TM', 'TN', 'TO',
  'TR', 'TT', 'TV', 'TW', 'TZ', 'UA', 'UG', 'UM', 'US', 'UY', 'UZ', 'VA', 'VC', 'VE',
  'VG', 'VI', 'VN', 'VU', 'WF', 'WS', 'YE', 'YT', 'ZA', 'ZM', 'ZW',
] as const

export const CLASSIFICATION_SOCIETIES = [
  "Lloyd's Register",
  'DNV',
  'Bureau Veritas',
  'ABS',
  'ClassNK',
  'RINA',
  'CCS',
  'Vietnam Register (VR)',
] as const

export const OTHER_CLASSIFICATION_VALUE = '__OTHER__'

export const profileGroups = [
  { title: 'Bàn giao', fields: [
    { key: 'deliveryDate', label: 'Ngày bàn giao', kind: 'date' },
  ] },
  { title: 'Đăng ký và đăng kiểm', fields: [
    { key: 'imoNumber', label: 'Số IMO', max: 7, hint: '7 chữ số hợp lệ theo chuẩn IMO (VD: 9074729).' },
    { key: 'registrationCountry', label: 'Quốc gia đăng ký', max: 2 },
    { key: 'registrationNumber', label: 'Số đăng ký', max: 50 },
    { key: 'classificationSociety', label: 'Đơn vị đăng kiểm', max: 150 },
    { key: 'classificationDate', label: 'Ngày đăng kiểm', kind: 'date' },
    { key: 'classificationExpiryDate', label: 'Hạn đăng kiểm', kind: 'date', hint: 'Không trước ngày đăng kiểm.' },
  ] },
  { title: 'Tham chiếu hồ sơ', fields: [
    { key: 'certificateReferences', label: 'Chứng nhận', kind: 'references' },
    { key: 'warrantyReferences', label: 'Bảo hành', kind: 'references' },
    { key: 'maintenanceReferences', label: 'Bảo trì và sửa chữa', kind: 'references' },
  ] },
] as const

export type ProfileField = typeof profileGroups[number]['fields'][number]
export type ProfileKey = keyof EditableProfile
export type ProfileDraft = Partial<Record<ProfileKey, string>>
export type ProfileErrors = Partial<Record<ProfileKey, string>>

export function toProfileDraft(profile?: OperationalProfile | null): ProfileDraft {
  return Object.fromEntries(profileGroups.flatMap(group => group.fields.map(({ key }) => {
    const value = profile?.[key]
    return [key, Array.isArray(value) ? value.join('\n') : String(value ?? '')]
  })))
}

const rows = (value: string) => value.split(/\r?\n/).map(item => item.trim()).filter(Boolean)
const localDate = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())

export function isValidImoChecksum(value: string): boolean {
  if (!/^[0-9]{7}$/.test(value)) return false
  let sum = 0
  for (let i = 0; i < 6; i++) {
    sum += Number(value[i]) * (7 - i)
  }
  return sum % 10 === Number(value[6])
}

export function isClassificationExpired(expiryDate?: string): boolean {
  const value = expiryDate?.trim()
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value) && value < localDate())
}

const requiredFieldMessages: Partial<Record<ProfileKey, string>> = {
  deliveryDate: 'Vui lòng nhập ngày bàn giao.',
  imoNumber: 'Vui lòng nhập số IMO (7 chữ số hợp lệ).',
  registrationCountry: 'Vui lòng chọn quốc gia đăng ký.',
  registrationNumber: 'Vui lòng nhập số đăng ký tàu.',
  classificationSociety: 'Vui lòng chọn hoặc nhập tổ chức đăng kiểm.',
  classificationDate: 'Vui lòng nhập ngày đăng kiểm.',
  classificationExpiryDate: 'Vui lòng nhập ngày hết hạn đăng kiểm.',
}

export function validateProfile(draft: ProfileDraft, options?: { requireAll?: boolean; requireCurrent?: boolean }): ProfileErrors {
  const requireAll = Boolean(options?.requireAll)
  const errors: ProfileErrors = {}
  for (const { fields } of profileGroups) for (const field of fields) {
    const raw = draft[field.key] ?? ''
    const value = raw.trim()
    const isReferenceField = 'kind' in field && field.kind === 'references'
    if (!value) {
      if (raw.length > 0 && (field.key === 'registrationNumber' || field.key === 'classificationSociety')) {
        errors[field.key] = 'Không được chỉ nhập khoảng trắng.'
      } else if (requireAll && !isReferenceField) {
        const message = requiredFieldMessages[field.key]
        if (message) errors[field.key] = message
      }
      continue
    }
    if ('max' in field && value.length > field.max) errors[field.key] = 'Dùng tối đa ' + field.max + ' ký tự.'
    if ('kind' in field && field.kind === 'references') {
      const rawLines = raw.split(/\r?\n/)
      if (rawLines.some(line => line.length > 0 && line.trim().length === 0)) {
        errors[field.key] = 'Không được để dòng chỉ chứa khoảng trắng.'
        continue
      }
      const references = rows(value)
      if (references.length > 100 || references.some(item => item.length > 255)) {
        errors[field.key] = 'Tối đa 100 dòng, mỗi dòng không quá 255 ký tự.'
        continue
      }
      const seen = new Set<string>()
      for (const item of references) {
        const norm = item.toLowerCase()
        if (seen.has(norm)) {
          errors[field.key] = 'Không được nhập trùng tham chiếu trên cùng một danh sách.'
          break
        }
        seen.add(norm)
      }
    }
  }

  const imo = draft.imoNumber?.trim()
  if (imo) {
    if (!/^[0-9]{7}$/.test(imo)) {
      errors.imoNumber = 'Số IMO phải gồm chính xác 7 chữ số (0–9), không kèm chữ cái hoặc khoảng trắng.'
    } else if (!isValidImoChecksum(imo)) {
      errors.imoNumber = 'Số IMO sai chữ số kiểm tra (checksum IMO không hợp lệ). Ví dụ hợp lệ: 9074729.'
    }
  }

  const country = draft.registrationCountry?.trim().toUpperCase()
  if (country && !(SUPPORTED_FLAG_COUNTRY_CODES as readonly string[]).includes(country)) {
    errors.registrationCountry = 'Chọn quốc gia hoặc vùng lãnh thổ có mã ISO hợp lệ.'
  }
  const regNum = draft.registrationNumber?.trim()
  if (country && !regNum) errors.registrationNumber = 'Vui lòng nhập số đăng ký tương ứng với quốc gia đăng ký.'
  if (!country && regNum) errors.registrationCountry = 'Vui lòng chọn quốc gia đăng ký cùng với số đăng ký.'


  const society = draft.classificationSociety?.trim()
  if (society === OTHER_CLASSIFICATION_VALUE) {
    errors.classificationSociety = 'Vui lòng nhập tên tổ chức đăng kiểm (2–150 ký tự).'
  } else if (society && society.length < 2) {
    errors.classificationSociety = 'Tên tổ chức đăng kiểm phải từ 2 đến 150 ký tự.'
  }

  const delivery = draft.deliveryDate?.trim()
  const classificationDate = draft.classificationDate?.trim()
  const expiry = draft.classificationExpiryDate?.trim()
  if (delivery && delivery > localDate()) {
    errors.deliveryDate = 'Ngày bàn giao không được ở tương lai.'
  }
  if (classificationDate && classificationDate > localDate()) {
    errors.classificationDate = 'Ngày đăng kiểm không được ở tương lai.'
  }
  if (delivery && expiry && expiry < delivery) {
    errors.classificationExpiryDate = 'Ngày hết hạn đăng kiểm không được trước ngày bàn giao.'
  }
  if (classificationDate && expiry && expiry <= classificationDate) {
    errors.classificationExpiryDate = 'Hạn đăng kiểm phải sau ngày đăng kiểm.'
  }

  for (const key of ['deliveryDate', 'classificationDate', 'classificationExpiryDate'] as const) {
    const value = draft[key]?.trim()
    if (value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))
      || new Date(value).toISOString().slice(0, 10) !== value)) errors[key] = 'Nhập ngày hợp lệ.'
  }
  if (options?.requireCurrent && isClassificationExpired(expiry)) {
    errors.classificationExpiryDate = 'Đăng kiểm đã hết hạn. Cần hồ sơ còn hiệu lực để tạo tàu.'
  }
  return errors
}

export function profilePayload(draft: ProfileDraft): EditableProfile {
  const entries = profileGroups.flatMap(group => group.fields.flatMap<[ProfileKey, string | string[]]>(({ key }) => {
    const value = draft[key]?.trim()
    if (!value || (key === 'classificationSociety' && value === OTHER_CLASSIFICATION_VALUE)) return []
    if (key.endsWith('References')) return [[key, rows(value)]]
    if (key.endsWith('Country') || key === 'registrationNumber') return [[key, value.toUpperCase()]]
    return [[key, value]]
  }))
  return Object.fromEntries(entries)
}

export function missingProfileLabels(details: unknown): string[] {
  const missing = (details as { missingFields?: unknown } | undefined)?.missingFields
  if (Array.isArray(missing)) {
    return profileGroups.flatMap(group => group.fields.flatMap(field => missing.includes(field.key) ? [field.label] : []))
  }
  const groups = (details as { missingGroups?: unknown } | undefined)?.missingGroups
  const labels: Record<string, string> = {
    certification: 'Thông tin đăng kiểm',
    warranty: 'Hồ sơ bảo hành',
    maintenance: 'Hồ sơ bảo trì và sửa chữa',
  }
  return Array.isArray(groups) ? groups.flatMap(key => typeof key === 'string' && labels[key] ? [labels[key]] : []) : []
}
