import { useSessionAccess } from '@/shared/auth'
import { Icon } from '@/shared/ui'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '../useAuth'
import styles from './AdminAccountActions.module.css'

export function AdminAccountActions() {
  const auth = useAuth()
  const access = useSessionAccess()
  const menu = useRef<HTMLDetailsElement>(null)
  const navigate = useNavigate()
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      if (menu.current?.open && event.target instanceof Node && !menu.current.contains(event.target)) menu.current.open = false
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !menu.current?.open) return
      menu.current.open = false
      menu.current.querySelector('summary')?.focus()
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => { document.removeEventListener('pointerdown', closeOutside); document.removeEventListener('keydown', closeOnEscape) }
  }, [])
  if (!auth.user) return null

  const name=(access.userId===auth.user.id?access.fullName?.trim():null)||auth.user.username
  const email=(access.userId===auth.user.id?access.email:null)||auth.user.email

  async function logout() {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try {
      await auth.logout()
      navigate('/login', { replace: true })
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return <details ref={menu} className={styles.account} onBlur={event => { if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false }}>
    <summary aria-label={`Tài khoản ${name}`}><span className={styles.avatar} aria-hidden="true">{name.split(/\s+/).slice(-2).map(part=>part[0]).join('').toUpperCase()}</span><span className={styles.username}>{name}</span><Icon name="chevronDown" size={16}/></summary>
    <div className={styles.menu}><strong>{name}</strong>{email&&<span className={styles.email}>{email}</span>}<button type="button" disabled={busy} onClick={() => void logout()}>{busy ? 'Đang đăng xuất…' : 'Đăng xuất'}</button></div>
  </details>
}
