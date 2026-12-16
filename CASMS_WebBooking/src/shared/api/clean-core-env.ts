/**
 * Compile-time runtime mode & API base URL isolation for Clean Core (CC-FE-01B / R02 hardened).
 * - Never reads localStorage, sessionStorage, or URL query parameters to switch backend mode.
 * - Fails closed if MODE and VITE_CASMS_RUNTIME_MODE conflict (never allows Clean Core runtime
 *   inside deploy/backend-local/legacy Vite modes).
 */

export type CasmsRuntimeMode = 'clean-core' | 'legacy'

export function resolveRuntimeMode(env: { MODE?: string; VITE_CASMS_RUNTIME_MODE?: string }): CasmsRuntimeMode {
  const mode = (env.MODE ?? '').trim()
  const flag = (env.VITE_CASMS_RUNTIME_MODE ?? '').trim()

  if (mode === 'backend-clean-core') {
    if (flag && flag !== 'clean-core') {
      throw new Error(`Conflicting runtime mode: MODE="backend-clean-core" cannot run with VITE_CASMS_RUNTIME_MODE="${flag}".`)
    }
    return 'clean-core'
  }

  if (flag === 'clean-core') {
    throw new Error(`Conflicting runtime mode: VITE_CASMS_RUNTIME_MODE="clean-core" is forbidden when MODE="${mode || 'unknown'}".`)
  }

  return 'legacy'
}

export function isCleanCoreMode(): boolean {
  const env = (import.meta as { env?: { MODE?: string; VITE_CASMS_RUNTIME_MODE?: string } }).env ?? {}
  return resolveRuntimeMode(env) === 'clean-core'
}

export function resolveCleanCoreApiBaseUrl(configured?: string | null): string {
  const trimmed = (configured ?? '/api').trim()
  if (!trimmed || trimmed !== '/api') {
    throw new Error(`Clean Core API base URL must be same-origin "/api" (got "${trimmed}"); refusing remote, malformed, or double /api path.`)
  }
  return '/api'
}

export function assertLegacyTransportAllowed(caller: string, cleanCoreActive: boolean = isCleanCoreMode()): void {
  if (cleanCoreActive) {
    throw new Error(`Blocked legacy transport call (${caller}) while running in Clean Core mode.`)
  }
}
