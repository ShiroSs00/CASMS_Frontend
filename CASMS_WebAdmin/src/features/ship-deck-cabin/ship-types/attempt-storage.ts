import type { PendingProvision } from './api'

export function restoreProvisionAttempt(key: string): { attempt: PendingProvision | null; error: string } {
  try {
    const raw = window.sessionStorage.getItem(key)
    if (!raw) return { attempt: null, error: '' }
    const saved = JSON.parse(raw) as PendingProvision
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (!saved || !uuid.test(saved.typeId) || !uuid.test(saved.key)
      || !saved.payload || typeof saved.payload.shipName !== 'string'
      || (saved.payload.profile !== null && typeof saved.payload.profile !== 'object')) throw new Error('Invalid request')
    return { attempt: saved, error: '' }
  } catch {
    return { attempt: null, error: 'Không đọc được yêu cầu tạo tàu đã lưu. Đối chiếu danh sách tàu trước khi tiếp tục để tránh tạo trùng.' }
  }
}

export function loadAttempt<T>(key: string): T | null {
  try {
    const saved = window.sessionStorage.getItem(key)
    return saved ? JSON.parse(saved) as T : null
  } catch {
    return null
  }
}

export function saveAttempt<T>(key: string, attempt: T | null) {
  try {
    if (attempt) window.sessionStorage.setItem(key, JSON.stringify(attempt))
    else window.sessionStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}
