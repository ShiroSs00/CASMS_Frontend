import { useCallback, type ReactNode } from 'react'
import { useLocation, useParams, useSearchParams } from 'react-router'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { routes } from '@/shared/routing'
import { validCruiseContextId } from '@/shared/lib/cruise-context'
import { AdminFrame, Button, ButtonLink, Loading, Notice } from '@/shared/ui'
import { activityApi } from '@/features/activities'
import { shoreExcursionApi, excursionContextApi } from '@/features/shore-excursions'
import { tourGroupApi } from '@/features/tour-groups'

/** Mount editors only after the server has confirmed the complete resource chain. */
export function AsmProgramResourceBoundary({ children }: { children: ReactNode }) {
  const { cruiseId = '', activityId, excursionId, groupId } = useParams()
  const [search] = useSearchParams()
  const location = useLocation()
  const access = useSessionAccess()
  const legacyCruise = search.get('cruiseId'), legacyExcursion = search.get('excursionId'), legacyKind = search.get('kind')
  const query = useReadQuery(
    `asm-resource:${access.userId}:${cruiseId}:${activityId}:${excursionId}:${groupId}:${legacyCruise}:${legacyExcursion}:${location.pathname}`,
    useCallback(async signal => {
      const mismatch = () => new ApiError('Nội dung không thuộc chương trình đang mở. Vui lòng mở lại từ chuyến.', 0)
      if (![cruiseId, activityId, excursionId, groupId].filter(value => value !== undefined).every(validCruiseContextId)
        || legacyKind === 'definition'
        || legacyCruise !== null && legacyCruise !== cruiseId
        || legacyExcursion !== null && legacyExcursion !== excursionId) throw mismatch()
      if (activityId) {
        const activity = await activityApi.read(activityId, signal)
        if (activity.catalogEntry === true || activity.cruiseId !== cruiseId) throw mismatch()
      }
      if (excursionId) {
        const [excursion, scoped] = await Promise.all([
          shoreExcursionApi.get(excursionId, signal),
          apiRequest<{ id: string; cruiseStopId?: string | null }[]>(`/cruise-plans/${encodeURIComponent(cruiseId)}/excursions`, { signal }).catch(error => {
            if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return null
            throw error
          }),
        ])
        if (!excursion.cruiseStopId) throw mismatch()
        if (scoped === null) {
          const stops = await excursionContextApi.stops(signal, cruiseId)
          if (!stops.some(stop => stop.cruiseId === cruiseId && stop.cruiseStopId === excursion.cruiseStopId)) throw mismatch()
        } else if (!Array.isArray(scoped) || !scoped.some(row => row.id === excursionId && row.cruiseStopId === excursion.cruiseStopId)) throw mismatch()
        if (groupId) {
          const group = await tourGroupApi.get(groupId, signal)
          if (group.shoreExcursionId !== excursionId) throw mismatch()
        }
      }
      return true
    }, [cruiseId, activityId, excursionId, groupId, legacyCruise, legacyExcursion, legacyKind]),
  )
  if (query.loading || query.refreshing) return <AdminFrame><Loading label="Đang xác minh chương trình…" /></AdminFrame>
  if (query.error || !query.data) return <AdminFrame><Notice title="Chưa mở được nội dung" tone="error">
    <p>{query.error?.message ?? 'Chưa xác minh được chương trình.'}</p>
    <Button tone="secondary" onClick={query.retry}>Thử lại</Button>
    <ButtonLink tone="secondary" to={validCruiseContextId(cruiseId) ? routes.asm.programs.detail(cruiseId) : routes.asm.programs.list()}>Quay lại chương trình</ButtonLink>
  </Notice></AdminFrame>
  return children
}
