import { useState } from 'react'
import styles from './EmployeeAvatar.module.css'

export type EmployeeAvatarSize = 'xs' | 'sm' | 'md' | 'lg'

function extractInitials(fullName: string): string {
  const cleaned = fullName.replace(/[_.-]+/g, ' ').trim()
  if (!cleaned) return '?'
  const parts = cleaned.split(/\s+/).filter(Boolean)
  if (parts.length >= 2) {
    const first = parts[0][0] ?? ''
    const last = parts[parts.length - 1][0] ?? ''
    return `${first}${last}`.toLocaleUpperCase('vi')
  }
  return cleaned.slice(0, 2).toLocaleUpperCase('vi')
}

function stableToneIndex(seed: string): 0 | 1 | 2 | 3 {
  let hash = 0
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  }
  return (hash % 4) as 0 | 1 | 2 | 3
}

export function EmployeeAvatar({
  name,
  avatarUrl,
  userId,
  size = 'sm',
  className = '',
}: {
  name: string
  avatarUrl?: string | null
  userId?: string
  size?: EmployeeAvatarSize
  className?: string
}) {
  const [imgFailed, setImgFailed] = useState(false)
  const validUrl = avatarUrl?.trim() || ''
  const showImage = Boolean(validUrl) && !imgFailed
  const tone = stableToneIndex(userId || name)
  const initials = extractInitials(name)

  return (
    <span
      className={`${styles.avatar} ${styles[`size_${size}`]} ${showImage ? '' : styles[`tone_${tone}`]} ${className}`.trim()}
      aria-hidden="true"
    >
      {showImage ? (
        <img
          src={validUrl}
          alt=""
          className={styles.avatarImg}
          onError={() => setImgFailed(true)}
        />
      ) : (
        initials
      )}
    </span>
  )
}

export function EmployeeIdentity({
  name,
  avatarUrl,
  userId,
  size = 'sm',
  secondary,
  className = '',
}: {
  name: string
  avatarUrl?: string | null
  userId?: string
  size?: EmployeeAvatarSize
  secondary?: string | null
  className?: string
}) {
  return (
    <span className={`${styles.identity} ${className}`.trim()}>
      <EmployeeAvatar name={name} avatarUrl={avatarUrl} userId={userId} size={size} />
      <span className={styles.identityText}>
        <span className={styles.identityName}>{name}</span>
        {secondary && <span className={styles.identitySecondary}>{secondary}</span>}
      </span>
    </span>
  )
}
