import { useId, useState } from 'react'
import { Field, Notice } from '@/shared/ui'
import {
  CLASSIFICATION_SOCIETIES,
  OTHER_CLASSIFICATION_VALUE,
  SUPPORTED_FLAG_COUNTRY_CODES,
  isClassificationExpired,
  profileGroups,
  type ProfileDraft,
  type ProfileErrors,
  type ProfileKey,
} from './profile'
import type { OperationalProfile } from './api'
import styles from './ShipWork.module.css'

const regionDisplayNames = new Intl.DisplayNames(['vi'], { type: 'region' })
const registrationCountries = [...new Set(SUPPORTED_FLAG_COUNTRY_CODES)]
  .map(code => ({ code, name: regionDisplayNames.of(code) ?? code }))
  .sort((a, b) => a.name.localeCompare(b.name, 'vi'))

const fieldPlaceholders: Partial<Record<ProfileKey, string>> = {
  imoNumber: 'VD: 9074729',
  registrationNumber: 'VD: BS-2025-00128',
  certificateReferences: 'VD: Giấy chứng nhận an toàn tàu khách\nGiấy chứng nhận quản lý an toàn',
  warrantyReferences: 'VD: Bảo hành động cơ chính\nBảo hành hệ thống điều hòa',
  maintenanceReferences: 'VD: Bảo dưỡng định kỳ động cơ chính 2026\nKiểm định hệ thống PCCC',
}

function formatCountryName(code: string) {
  const upper = code.trim().toUpperCase()
  if (!upper) return ''
  try {
    return regionDisplayNames.of(upper) ?? upper
  } catch {
    return upper
  }
}

const groupDescriptions: Record<string, string> = {
  'Bàn giao': '',
  'Đăng ký và đăng kiểm': '',
  'Tham chiếu hồ sơ': 'Không bắt buộc — nhập mỗi mục trên một dòng.',
}

function isPresetSociety(value: string) {
  return (CLASSIFICATION_SOCIETIES as readonly string[]).includes(value)
}

export function ProfileFields({ draft, errors, disabled, onChange, onBlur, grouped = false, required = false }: {
  draft: ProfileDraft; errors: ProfileErrors; disabled?: boolean
  grouped?: boolean
  required?: boolean
  onChange: (key: ProfileKey, value: string) => void
  onBlur: (key: ProfileKey) => void
}) {
  const prefix = useId()
  const initialSociety = (draft.classificationSociety ?? '').trim()
  const [customSocietyMode, setCustomSocietyMode] = useState(
    () => Boolean(initialSociety && !isPresetSociety(initialSociety)),
  )
  const expiryExpired = isClassificationExpired(draft.classificationExpiryDate)

  return <>{profileGroups.map((group, groupIndex) => <section className={`${styles.formSection} ${grouped ? styles.profileFormGroup : ''}`} key={group.title}
    data-reference-group={group.fields.every(field => 'kind' in field && field.kind === 'references')}>
    {grouped ? <div className={styles.profileGroupHeading}><h4>{group.title}</h4>{groupDescriptions[group.title] && <p id={`${prefix}-group-${groupIndex}`}>{groupDescriptions[group.title]}</p>}</div> : <h3>{group.title}</h3>}
    <div className={styles.grid}>
      {group.fields.map(field => {
        const id = prefix + '-' + field.key
        const kind = 'kind' in field ? field.kind : 'text'
        const currentValue = draft[field.key] ?? ''
        const isFieldRequired = required && kind !== 'references'
        const fieldLabel = isFieldRequired ? `${field.label} *` : field.label
        const props = {
          id, value: currentValue, disabled, required: isFieldRequired,
          onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => onChange(field.key, event.target.value),
          onBlur: () => onBlur(field.key),
          'aria-describedby': grouped && groupDescriptions[group.title] ? `${prefix}-group-${groupIndex}` : undefined,
        }

        if (field.key === 'classificationSociety') {
          const selectVal = customSocietyMode
            ? OTHER_CLASSIFICATION_VALUE
            : isPresetSociety(currentValue) ? currentValue : ''
          return <Field key={field.key} htmlFor={id} label={fieldLabel} error={errors[field.key]}>
            <>
              <select
                id={id}
                value={selectVal}
                disabled={disabled}
                required={required}
                aria-describedby={grouped && groupDescriptions[group.title] ? `${prefix}-group-${groupIndex}` : undefined}
                onChange={event => {
                  const chosen = event.target.value
                  if (chosen === OTHER_CLASSIFICATION_VALUE) {
                    setCustomSocietyMode(true)
                    onChange('classificationSociety', OTHER_CLASSIFICATION_VALUE)
                  } else {
                    setCustomSocietyMode(false)
                    onChange('classificationSociety', chosen)
                  }
                }}
                onBlur={() => onBlur('classificationSociety')}
              >
                <option value="">Chọn đơn vị đăng kiểm</option>
                {CLASSIFICATION_SOCIETIES.map(society => (
                  <option key={society} value={society}>{society}</option>
                ))}
                <option value={OTHER_CLASSIFICATION_VALUE}>Đơn vị khác</option>
              </select>
              {customSocietyMode && (
                <input
                  id={`${id}-custom`}
                  type="text"
                  maxLength={150}
                  disabled={disabled}
                  required={required}
                  aria-label="Tên đơn vị đăng kiểm khác"
                  aria-invalid={Boolean(errors.classificationSociety)}
                  aria-describedby={errors.classificationSociety ? `${id}-error` : undefined}
                  placeholder="Nhập tên đơn vị đăng kiểm"
                  value={currentValue === OTHER_CLASSIFICATION_VALUE ? '' : currentValue}
                  onChange={event => onChange('classificationSociety', event.target.value || OTHER_CLASSIFICATION_VALUE)}
                  onBlur={() => onBlur('classificationSociety')}
                  className={styles.customSociety}
                />
              )}
            </>
          </Field>
        }

        return <Field key={field.key} htmlFor={id} label={fieldLabel} error={errors[field.key]}
          hint={kind === 'references' ? grouped ? undefined : 'Mỗi tham chiếu trên một dòng, không trùng lặp (tối đa 255 ký tự).' : 'hint' in field ? field.hint : undefined}>
          {field.key === 'registrationCountry' ? (
            <select {...props}>
              <option value="">Chọn quốc gia đăng ký</option>
              {currentValue && !registrationCountries.some(c => c.code === currentValue.toUpperCase()) && (
                <option value={currentValue.toUpperCase()}>{formatCountryName(currentValue)}</option>
              )}
              {registrationCountries.map(country => (
                <option key={country.code} value={country.code}>{country.name}</option>
              ))}
            </select>
          ) : kind === 'references' ? (
            <textarea {...props} rows={grouped ? 2 : 3} placeholder={fieldPlaceholders[field.key]} />
          ) : (
            <input
              {...props}
              type={kind}
              inputMode={field.key === 'imoNumber' ? 'numeric' : undefined}
              maxLength={'max' in field ? field.max : undefined}
              placeholder={fieldPlaceholders[field.key]}
            />
          )}
        </Field>
      })}
    </div>
    {group.title === 'Đăng ký và đăng kiểm' && expiryExpired && (
      <div className={styles.expiryWarning}>
        <Notice title="Đăng kiểm đã hết hạn" tone="warning">
          Đăng kiểm đã hết hạn. Tàu sẽ không đủ điều kiện đưa vào hoạt động hoặc gán chuyến đi cho đến khi gia hạn hồ sơ đăng kiểm.
        </Notice>
      </div>
    )}
  </section>)}</>
}

export function ProfileFacts({ profile, onlyProvided = false, className = '' }: { profile: OperationalProfile; onlyProvided?: boolean; className?: string }) {
  const groups = profileGroups.map(group => ({ ...group, fields: group.fields.filter(({ key }) => {
    const value = profile[key]
    return !onlyProvided || (Array.isArray(value) ? value.length > 0 : Boolean(value))
  }) })).filter(group => group.fields.length > 0)
  return <div className={`${styles.stack} ${className}`.trim()}>{groups.map(group => <section className={styles.formSection} key={group.title}>
    <h3>{group.title}</h3><dl className={styles.facts}>
      {group.fields.map(field => {
        const value = profile[field.key]
        const isReferenceField = 'kind' in field && field.kind === 'references'
        const displayValue = field.key === 'registrationCountry' && typeof value === 'string'
          ? formatCountryName(value)
          : 'kind' in field && field.kind === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
            ? value.split('-').reverse().join('/') : value
        return <div key={field.key}><dt>{field.label}</dt><dd className={styles.reference}>
          {Array.isArray(value) && value.length > 0 ? <ul>{value.map((item, index) => <li key={item + ':' + index}>{item}</li>)}</ul>
            : !Array.isArray(value) && value ? displayValue : <span className={styles.missingValue}>{isReferenceField ? 'Không có' : 'Chưa cung cấp'}</span>}
        </dd></div>
      })}
    </dl>
  </section>)}</div>
}
