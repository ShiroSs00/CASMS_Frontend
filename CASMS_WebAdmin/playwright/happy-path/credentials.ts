import fs from 'node:fs'
import path from 'node:path'

export type DemoRole = 'ADMIN' | 'SHIP_MANAGER' | 'CRUISE_MANAGER' | 'ACTIVITY_SERVICE_MANAGER' | 'HR_MANAGER' | 'OPERATIONS_MANAGER'
export type DemoAccount = DemoRole | 'OPS_REVIEWER'
type Credentials = { username: string; password: string }

export function loadRoleCredentials(role: DemoAccount): Credentials {
  const username = process.env[`CASMS_DEMO_${role}_USERNAME`] ?? process.env[`FLOW02_${role}_USERNAME`]
  const password = process.env[`CASMS_DEMO_${role}_PASSWORD`] ?? process.env[`FLOW02_${role}_PASSWORD`]
  if (username && password) return { username, password }
  const files = [
    process.env.CASMS_DEMO_CREDENTIALS_FILE,
    process.env.FLOW02_CREDENTIALS_FILE,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'CASMS', 'dataset-private', 'seed-state.local.json'),
  ].filter((file): file is string => Boolean(file))
  for (const file of files) {
    if (!fs.existsSync(file)) continue
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    const entry = (parsed.accounts ?? parsed)[role]
    if (typeof entry?.username === 'string' && typeof entry?.password === 'string') return entry
  }
  throw new Error(`Missing private credentials for ${role}; configure CASMS_DEMO_CREDENTIALS_FILE. No default password is used.`)
}

export function sanitizeString(value: string): string {
  return value.replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[JWT_REDACTED]')
}
