import { useCallback } from 'react'
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { routes } from '@/shared/routing'
import { validCruiseContextId } from '@/shared/lib/cruise-context'
import { AdminFrame, Button, ButtonLink, Loading, Notice } from '@/shared/ui'
import { tourGroupApi } from '@/features/tour-groups'
import { shoreExcursionApi } from '@/features/shore-excursions'
import { excursionContextApi } from '@/features/shore-excursions'

/** Resolve old bookmarks from server relations; never interpret a group as a catalog item. */
export function LegacyTourGroupRoute() {
  const { groupId } = useParams()
  const [params] = useSearchParams()
  const location = useLocation()
  const access = useSessionAccess()
  const requestedExcursion = params.get('excursionId'), requestedCruise = params.get('cruiseId')
  const query = useReadQuery(`legacy-group:${access.userId}:${groupId}:${requestedExcursion}:${requestedCruise}:${location.pathname}`, useCallback(async signal => {
    const group = groupId ? await tourGroupApi.get(groupId, signal) : null
    const excursionId = group?.shoreExcursionId ?? requestedExcursion
    if (!validCruiseContextId(excursionId) || group && requestedExcursion && requestedExcursion !== excursionId) throw new Error('Mở nhóm khách từ tour trong chương trình của chuyến.')
    const excursion = await shoreExcursionApi.get(excursionId, signal)
    const stops = await excursionContextApi.stops(signal, validCruiseContextId(requestedCruise) ? requestedCruise : undefined)
    const stop = stops.find(row => row.cruiseStopId === excursion.cruiseStopId)
    if (!stop || !validCruiseContextId(stop.cruiseId) || requestedCruise && requestedCruise !== stop.cruiseId) throw new Error('Chưa xác minh được chuyến của tour. Mở lại từ Quản lý chương trình.')
    const q = Object.fromEntries(params.entries())
    if (groupId) return location.pathname.endsWith('/edit') ? routes.asm.programs.groupEdit(stop.cruiseId, excursionId, groupId, q) : routes.asm.programs.groupDetail(stop.cruiseId, excursionId, groupId, q)
    return location.pathname.endsWith('/new') ? routes.asm.programs.groupNew(stop.cruiseId, excursionId, q) : routes.asm.programs.groups(stop.cruiseId, excursionId, q)
  }, [groupId, requestedExcursion, requestedCruise, location.pathname, params]))
  if (query.loading) return <AdminFrame><Loading label="Đang xác minh tour của nhóm…" /></AdminFrame>
  if (query.data && !query.error) return <Navigate to={query.data} replace />
  return <AdminFrame><Notice title="Mở nhóm khách trong chương trình" tone="warning"><p>{query.error?.message}</p><Button tone="secondary" onClick={query.retry}>Thử lại</Button><ButtonLink to={routes.asm.programs.list()}>Quản lý chương trình</ButtonLink></Notice></AdminFrame>
}
