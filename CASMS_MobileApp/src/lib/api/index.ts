import { ApiError, createApiClient, resolveApiUrl } from './api-client';

function isProductionRuntime(): boolean {
  if (typeof __DEV__ === 'boolean') return !__DEV__;
  return process.env.NODE_ENV === 'production';
}

export function readApiConfiguration(
  configured = process.env.EXPO_PUBLIC_API_URL,
  production = isProductionRuntime(),
): { url: string; error: null } | { url: null; error: ApiError } {
  try {
    return { url: resolveApiUrl(configured, production), error: null };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return { url: null, error };
  }
}

export const apiConfiguration = readApiConfiguration();
export function getApiUrl() {
  if (apiConfiguration.url === null) throw apiConfiguration.error;
  return apiConfiguration.url;
}
export const api = createApiClient({ baseUrl: getApiUrl });
export { ApiError, readSection, readErrorMessage } from './api-client';
