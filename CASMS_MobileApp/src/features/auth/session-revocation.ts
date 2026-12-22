// Network cleanup must not hold local sign-out open indefinitely.
export function logoutDeadline<T>(work: Promise<T>, timeoutMs = 5000): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Logout cleanup deadline exceeded')), timeoutMs);
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

/**
 * Clean Core backend (`be01a`) does not expose a server-side `/api/auth/logout` endpoint.
 * Tokens expire after 15 minutes or when `authVersion` is bumped server-side.
 * Never issue unsupported logout requests or falsely claim server-side revocation.
 */
export function outgoingRevocation(_baseUrl: string, _accessToken: string) {
  return async () => 'not-requested' as const;
}
