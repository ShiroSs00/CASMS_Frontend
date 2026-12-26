/**
 * Shared low-level runtime type guards used across Clean Core API adapters,
 * offline verification, and DTO validators.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Strict UUID guard without trimming (used by JWT subject and strict identity checks). */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

/** Trimmed UUID guard (used by user/API inputs where surrounding whitespace is tolerated). */
export function isTrimmedUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

/** Non-null, non-array plain object guard. */
export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
