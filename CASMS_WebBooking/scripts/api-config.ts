/** Production has one API route: Vercel forwards /api to the deployment backend. */
export function validateProductionApi(base: string | undefined, rewrites: readonly { source: string; destination: string }[]) {
  if (base !== undefined && base.trim() !== '' && base !== '/api') {
    throw new Error('Production VITE_API_BASE_URL must be /api. Remove backend/loopback overrides and rebuild.')
  }
  const apiIndex = rewrites.findIndex(rule => rule.source === '/api/:path*' && rule.destination === 'https://fcraft.io.vn/api/:path*')
  const spaIndex = rewrites.findIndex(rule => rule.source === '/(.*)' && rule.destination === '/index.html')
  if (apiIndex < 0 || spaIndex < 0 || apiIndex >= spaIndex) {
    throw new Error('Production requires the approved /api reverse proxy before the SPA fallback.')
  }
}
