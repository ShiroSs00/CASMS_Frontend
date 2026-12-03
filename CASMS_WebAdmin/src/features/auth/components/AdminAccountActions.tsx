import { useSessionAccess } from '@/shared/auth'
import { accessibleWorkspaces, workspaceLandingPath } from '@/shared/routing'
import { Icon } from '@/shared/ui'
import { resolveActiveWorkspace, staffRoleLabel } from '@/shared/ui/admin-shell'
import { useEffect, useId, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useAuth } from '../useAuth'
import styles from './AdminAccountActions.module.css'

function deriveInitials(displayName: string, fallbackEmail?: string | null): string {
  const cleaned = displayName.trim()
  if (cleaned) {
    const words = cleaned.split(/\s+/).filter(Boolean)
    if (words.length >= 2) {
      return `${words[0][0]}${words[words.length - 1][0]}`.toLocaleUpperCase('vi-VN')
    }
    const token = words[0].replace(/[^a-zA-Z0-9\p{L}]/gu, '')
    return (token.slice(0, 2) || words[0].slice(0, 2)).toLocaleUpperCase('vi-VN')
  }
  const emailHandle = (fallbackEmail ?? '').split('@')[0]?.trim()
  return (emailHandle?.slice(0, 2) || 'NV').toLocaleUpperCase('vi-VN')
}

export function AdminAccountActions({
  open: controlledOpen,
  onOpenChange,
}: {
  open?: boolean
  onOpenChange?: (next: boolean) => void
} = {}) {
  const auth = useAuth()
  const access = useSessionAccess()
  const location = useLocation()
  const navigate = useNavigate()
  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const lock = useRef(false)
  const menuId = useId()
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const isControlled = controlledOpen !== undefined
  const open = isControlled ? controlledOpen : uncontrolledOpen

  const setOpen = (next: boolean) => {
    if (!isControlled) setUncontrolledOpen(next)
    onOpenChange?.(next)
  }

  useEffect(() => {
    if (!open) return
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
        setOpen(false)
      }
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  })

  if (!auth.user) return null

  const fullName = access.userId === auth.user.id ? access.fullName?.trim() : ''
  const username = auth.user.username?.trim() || ''
  const email = (access.userId === auth.user.id ? access.email?.trim() : '') || auth.user.email?.trim() || ''
  const displayName = fullName || username || email || 'Tài khoản'
  const initialsSource = fullName || username
  const initials = deriveInitials(initialsSource, email)
  const roles = access.status === 'ready' && access.userId === auth.user.id ? access.roles : []
  const activeWorkspace = roles.length ? resolveActiveWorkspace(location.pathname, roles, access) : null
  const roleLabel = roles.length ? staffRoleLabel(roles, activeWorkspace) : ''
  const workspaces = roles.length ? accessibleWorkspaces(roles, access) : []

  async function logout() {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try {
      await auth.logout()
      setOpen(false)
      navigate('/login', { replace: true })
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <div ref={containerRef} className={styles.account} data-open={open ? 'true' : 'false'}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Tài khoản ${displayName}${roleLabel ? `, ${roleLabel}` : ''}`}
        onClick={() => setOpen(!open)}
      >
        <span className={styles.avatar} aria-hidden="true">
          {initials}
        </span>
        <span className={styles.identity}>
          <span className={styles.username}>{displayName}</span>
          {roleLabel && <span className={styles.role}>{roleLabel}</span>}
        </span>
        <span className={styles.chevron} aria-hidden="true">
          <Icon name="chevronDown" size={16} />
        </span>
      </button>

      {open && (
        <div id={menuId} role="menu" aria-label="Thông tin tài khoản" className={styles.menu}>
          <div className={styles.menuHeader}>
            <strong className={styles.menuName}>{displayName}</strong>
            {email && <span className={styles.email}>{email}</span>}
            {roleLabel && <span className={styles.menuRole}>{roleLabel}</span>}
          </div>

          {workspaces.length > 1 && (
            <>
              <div className={styles.menuDivider} role="separator" />
              <div className={styles.workspaceSection} role="group" aria-label="Chuyển khu vực làm việc">
                <span className={styles.workspaceHeading}>Khu vực làm việc</span>
                {workspaces.map(ws => {
                  const isCurrent = ws.id === activeWorkspace
                  const target = workspaceLandingPath(ws.id, roles, access)
                  if (!target) return null
                  return (
                    <button
                      key={ws.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isCurrent}
                      className={`${styles.workspaceBtn} ${isCurrent ? styles.workspaceBtnActive : ''}`}
                      onClick={() => {
                        setOpen(false)
                        if (!isCurrent) {
                          navigate(target)
                        }
                      }}
                    >
                      <span>{ws.label}</span>
                      {isCurrent && <Icon name="check" size={14} />}
                    </button>
                  )
                })}
              </div>
            </>
          )}

          <div className={styles.menuDivider} role="separator" />
          <button
            type="button"
            role="menuitem"
            className={styles.logoutBtn}
            disabled={busy}
            onClick={() => void logout()}
          >
            <Icon name="logOut" size={16} />
            <span>{busy ? 'Đang đăng xuất…' : 'Đăng xuất'}</span>
          </button>
        </div>
      )}
    </div>
  )
}
