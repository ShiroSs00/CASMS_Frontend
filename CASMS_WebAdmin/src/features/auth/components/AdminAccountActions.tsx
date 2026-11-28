import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '../useAuth'
import styles from './AdminAccountActions.module.css'

export function AdminAccountActions() {
  const auth = useAuth()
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
    <summary aria-label={`Tài khoản ${auth.user.username}`}><span className={styles.avatar} aria-hidden="true">{auth.user.username.slice(0,2).toUpperCase()}</span><span className={styles.username}>{auth.user.username}</span><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m6 9 6 6 6-6" /></svg></summary>
    <div className={styles.menu}><strong>{auth.user.username}</strong><button type="button" disabled={busy} onClick={() => void logout()}>{busy ? 'Đang đăng xuất…' : 'Đăng xuất'}</button></div>
  </details>
}
