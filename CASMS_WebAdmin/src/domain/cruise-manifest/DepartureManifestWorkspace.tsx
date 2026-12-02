import { useCallback, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Button, DataTable, Empty, ListFooter, Loading, Notice } from '@/shared/ui'
import { CruisePassengerManifest, type ManifestPassenger } from './index'
import styles from './DepartureManifestWorkspace.module.css'

type Departure = { cruiseId: string; cruiseCode: string; cruiseName: string }
type SelectedIdentity = {
  userId: string | null
  cruiseId: string
  bookingPassengerId: string
  fallbackName: string
}

export function DepartureManifestWorkspace({
  renderCheckin,
  renderDeparture,
}: {
  renderCheckin?: (person: ManifestPassenger, onChanged: () => void, cruiseId: string) => ReactNode
  renderDeparture?: (cruiseId: string) => ReactNode
}) {
  const access = useSessionAccess()
  const [params, setParams] = useSearchParams()
  const cruiseId = params.get('cruiseId') ?? ''
  const pageValue = Number(params.get('page') ?? 0)
  const page = Number.isSafeInteger(pageValue) && pageValue >= 0 ? pageValue : 0
  const allowed = access.status === 'ready' && access.canDo('CRUISE_READ')
  // Retain selected identity only; always derive current passenger context from latest manifest snapshot
  const [selection, setSelection] = useState<SelectedIdentity | null>(null)
  const [manifestSnapshot, setManifestSnapshot] = useState<{
    userId: string | null
    cruiseId: string
    passengers: ManifestPassenger[]
  } | null>(null)
  const [refresh, setRefresh] = useState(0)

  const query = useReadQuery(
    `manifest-departures:${access.userId}:${allowed}:${page}`,
    useCallback(async signal => {
      if (!allowed) return null
      const data = await apiRequest<{ content: Departure[]; totalPages: number }>('/cruise', { signal, query: { page, size: 20 } })
      if (!data || !Array.isArray(data.content) || !Number.isSafeInteger(data.totalPages) || data.totalPages < 0 || data.content.some(c => !c || ['cruiseId', 'cruiseCode', 'cruiseName'].some(k => typeof c[k as keyof Departure] !== 'string' || !c[k as keyof Departure].trim()))) {
        throw new Error('Chưa đọc được danh sách chuyến khởi hành.')
      }
      return data
    }, [allowed, page]),
  )

  const handlePassengersLoaded = useCallback((passengers: ManifestPassenger[], loadedCruiseId: string) => {
    setManifestSnapshot({ userId: access.userId, cruiseId: loadedCruiseId, passengers })
  }, [access.userId])

  const choose = (id: string) => {
    const next = new URLSearchParams(params)
    if (id) next.set('cruiseId', id)
    else next.delete('cruiseId')
    setParams(next, { preventScrollReset: true })
    setSelection(null)
    setManifestSnapshot(null)
  }
  const go = (nextPage: number) => {
    const next = new URLSearchParams(params)
    next.set('page', String(nextPage))
    setParams(next, { preventScrollReset: true })
  }

  const activeSelection =
    selection && selection.cruiseId === cruiseId && selection.userId === access.userId
      ? selection
      : null
  const activeSnapshot =
    manifestSnapshot && manifestSnapshot.cruiseId === cruiseId && manifestSnapshot.userId === access.userId
      ? manifestSnapshot
      : null
  const refreshedSelectedPerson = activeSelection && activeSnapshot
    ? activeSnapshot.passengers.find(p => p.bookingPassengerId === activeSelection.bookingPassengerId) ?? null
    : null
  const selectedMissingAfterRefresh = Boolean(activeSelection && activeSnapshot && !refreshedSelectedPerson)

  return (
    <>
      {!allowed && (
        <Notice title="Chưa có quyền xem chuyến khởi hành">
          {access.status === 'loading' ? 'Đang kiểm tra quyền…' : 'Cần quyền đọc chuyến khởi hành để tra cứu hành khách theo chuyến.'}
        </Notice>
      )}
      {!cruiseId && allowed && (
        <section className={styles.departures} aria-label="Chọn chuyến khởi hành">
          {query.loading && <Loading label="Đang tải chuyến khởi hành…" />}
          {query.error && (
            <Notice title="Chưa tải được chuyến" tone="error">
              {query.error.message}
              <Button tone="secondary" autoWidth onClick={query.retry}>Thử lại</Button>
            </Notice>
          )}
          {!query.loading && !query.error && query.data && (
            <>
              {query.data.content.length ? (
                <DataTable label="Chuyến khởi hành" headers={['Chuyến khởi hành', 'Thao tác']}>
                  {query.data.content.map(c => (
                    <tr key={c.cruiseId}>
                      <th scope="row">{c.cruiseName}<small>{c.cruiseCode}</small></th>
                      <td><Button tone="text" autoWidth onClick={() => choose(c.cruiseId)}>Xem hành khách</Button></td>
                    </tr>
                  ))}
                </DataTable>
              ) : (
                <Empty title="Chưa có chuyến khởi hành" className={styles.empty}>
                  <Button tone="secondary" autoWidth onClick={query.retry}>Tải lại chuyến</Button>
                </Empty>
              )}
              {(page > 0 || query.data.totalPages > 1) && (
                <ListFooter summary={`Trang ${page + 1}${page < query.data.totalPages ? ' / ' + query.data.totalPages : ''}`}>
                  <Button tone="secondary" size="compact" autoWidth disabled={page === 0} onClick={() => go(page - 1)}>Trang trước</Button>
                  <Button tone="secondary" size="compact" autoWidth disabled={page + 1 >= query.data.totalPages} onClick={() => go(page + 1)}>Trang sau</Button>
                </ListFooter>
              )}
            </>
          )}
        </section>
      )}
      {cruiseId && allowed && (
        <div className={styles.manifest}>
          <Button tone="secondary" autoWidth onClick={() => choose('')}>Quay lại danh sách chuyến</Button>
          <CruisePassengerManifest
            key={`manifest:${access.userId}:${cruiseId}`}
            cruiseId={cruiseId}
            refreshKey={refresh}
            onPassengersLoaded={handlePassengersLoaded}
            onSelectPassenger={
              renderCheckin && access.canDo('CHECKIN_READ')
                ? person => setSelection({
                    userId: access.userId,
                    cruiseId,
                    bookingPassengerId: person.bookingPassengerId,
                    fallbackName: person.fullName,
                  })
                : undefined
            }
          />
          {selectedMissingAfterRefresh && activeSelection && (
            <Notice title="Hành khách không còn trong danh sách hiện tại" tone="warning">
              Hành khách <strong>{activeSelection.fallbackName}</strong> không còn xuất hiện trong danh sách hiện tại của chuyến sau khi làm mới. Vui lòng chọn lại hành khách khác trước khi thao tác.
            </Notice>
          )}
          {refreshedSelectedPerson && renderCheckin && renderCheckin(
            refreshedSelectedPerson,
            () => setRefresh(value => value + 1),
            cruiseId,
          )}
          {renderDeparture?.(cruiseId)}
        </div>
      )}
    </>
  )
}
