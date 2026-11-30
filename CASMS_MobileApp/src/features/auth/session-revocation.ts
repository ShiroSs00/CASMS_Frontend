import { createApiClient } from '../../lib/api/api-client';

// Network cleanup must not hold local sign-out open indefinitely.
export function logoutDeadline<T>(work: Promise<T>, timeoutMs = 5000): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Logout cleanup deadline exceeded')), timeoutMs);
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

/** An isolated transport can never borrow a subsequently signed-in account's JWT. */
export function outgoingRevocation(baseUrl: string, accessToken: string) {
  const client = createApiClient({ baseUrl: () => baseUrl, timeoutMs: 5000 });
  client.setToken(accessToken);
  return async () => {
    try {
      await logoutDeadline(client.request<void>('/auth/logout', { method: 'POST' }));
      return 'confirmed' as const;
    } catch {
      return 'unconfirmed' as const;
    }
  };
}
