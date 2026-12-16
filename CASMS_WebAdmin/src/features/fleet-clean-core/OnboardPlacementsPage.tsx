import { useEffect, useState, type FormEvent } from 'react'
import {
  Badge,
  Button,
  DataTable,
  Empty,
  Field,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  FLEET_AREA_TYPE_LABELS,
  listShipAreas,
  listShipOfferingPlacements,
  listShips,
  placeOfferingOnboard,
  type FleetArea,
  type FleetOfferingLocation,
  type FleetShip,
} from './fleet-api'
import styles from './FleetWorkspace.module.css'

export type PlaceableOfferingOption = {
  id: string
  code: string
  name: string
  kind: 'SERVICE' | 'ACTIVITY'
  locationType: 'ONBOARD' | 'ONSHORE'
  status: string
}

export function OnboardPlacementsPage({
  canPlace = false,
  loadOnboardOfferings,
}: {
  canPlace?: boolean
  loadOnboardOfferings?: (signal: AbortSignal) => Promise<readonly PlaceableOfferingOption[]>
}) {
  const [ships, setShips] = useState<readonly FleetShip[]>([])
  const [selectedShipId, setSelectedShipId] = useState('')
  const [areas, setAreas] = useState<readonly FleetArea[]>([])
  const [placements, setPlacements] = useState<readonly FleetOfferingLocation[]>([])
  const [offerings, setOfferings] = useState<readonly PlaceableOfferingOption[]>([])
  const [reloadTick, setReloadTick] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [openModal, setOpenModal] = useState(false)
  const [selectedAreaId, setSelectedAreaId] = useState('')
  const [selectedOfferingId, setSelectedOfferingId] = useState('')
  const [conditions, setConditions] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    listShips({ page: 0, size: 50, signal: controller.signal })
      .then(res => {
        if (!controller.signal.aborted) {
          setShips(res.items)
          const firstActive = res.items.find(s => s.status === 'ACTIVE') ?? res.items[0]
          if (firstActive) setSelectedShipId(prev => prev || firstActive.id)
        }
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách tàu.')
        }
      })
    if (loadOnboardOfferings) {
      loadOnboardOfferings(controller.signal)
        .then(items => {
          if (!controller.signal.aborted) setOfferings(items)
        })
        .catch(() => {
          // Non-blocking
        })
    }
    return () => controller.abort()
  }, [loadOnboardOfferings])

  useEffect(() => {
    if (!selectedShipId) return
    const controller = new AbortController()
    Promise.all([
      listShipAreas({ shipId: selectedShipId, signal: controller.signal }),
      listShipOfferingPlacements({ shipId: selectedShipId, signal: controller.signal }),
    ])
      .then(([aRes, pRes]) => {
        if (!controller.signal.aborted) {
          setAreas(aRes.items)
          setPlacements(pRes.items)
          setError(null)
          setLoading(false)
        }
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải dữ liệu bố trí dịch vụ.')
          setLoading(false)
        }
      })
    return () => controller.abort()
  }, [selectedShipId, reloadTick])

  const selectedShip = ships.find(s => s.id === selectedShipId) ?? null
  const areaById = new Map(areas.map(a => [a.id, a]))
  const offeringById = new Map(offerings.map(o => [o.id, o]))

  const chosenArea = areaById.get(selectedAreaId) ?? null
  const compatibleOfferings = offerings.filter(o => {
    if (o.locationType !== 'ONBOARD' || o.status === 'RETIRED') return false
    if (!chosenArea) return true
    if (chosenArea.areaType === 'SERVICE') return o.kind === 'SERVICE'
    if (chosenArea.areaType === 'ACTIVITY_SPACE') return o.kind === 'ACTIVITY'
    return false
  })

  async function handlePlace(e: FormEvent) {
    e.preventDefault()
    if (saving || !selectedShip || !selectedAreaId || !selectedOfferingId) {
      setFormError('Vui lòng chọn đầy đủ khu vực trên tàu và dịch vụ/hoạt động tương thích.')
      return
    }
    setSaving(true)
    setFormError(null)
    try {
      await placeOfferingOnboard({
        shipId: selectedShip.id,
        offeringId: selectedOfferingId,
        modelVersionId: selectedShip.modelVersionId,
        shipAreaId: selectedAreaId,
        operatingConditions: conditions,
      })
      setFeedback('Đã bố trí dịch vụ/hoạt động vào khu vực trên tàu thành công.')
      setOpenModal(false)
      setReloadTick(t => t + 1)
    } catch (err) {
      setFormError(err instanceof CleanCoreApiError ? err.message : 'Không thể bố trí dịch vụ lên tàu.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={styles.stack}>
      <PageHeader
        title="Bố trí dịch vụ lên tàu"
        description="Gắn dịch vụ và hoạt động trên tàu vào khu vực tương thích theo boong và sức chứa khai thác."
        actions={
          canPlace && selectedShip && selectedShip.status === 'ACTIVE' ? (
            <Button
              type="button"
              tone="primary"
              autoWidth
              onClick={() => {
                setSelectedAreaId(areas.find(a => a.status === 'ACTIVE')?.id ?? '')
                setSelectedOfferingId('')
                setConditions('')
                setFormError(null)
                setOpenModal(true)
              }}
            >
              Bố trí dịch vụ mới
            </Button>
          ) : undefined
        }
      />

      {feedback && <Notice tone="success" title="Đã bố trí">{feedback}</Notice>}
      {error && <Notice tone="error" title="Không thể tải dữ liệu">{error}</Notice>}

      <Panel title="Chọn tàu đang khai thác">
        <div className={styles.formStack}>
          <Field htmlFor="placement-ship-select" label="Tàu">
            <select
              id="placement-ship-select"
              value={selectedShipId}
              onChange={e => {
                setSelectedShipId(e.target.value)
                setLoading(true)
              }}
            >
              <option value="">Chọn tàu</option>
              {ships.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code}) — Sức chứa {s.operatingCapacity} khách
                </option>
              ))}
            </select>
          </Field>

          {loading ? (
            <Loading label="Đang tải danh sách bố trí dịch vụ…" />
          ) : placements.length === 0 ? (
            <Empty title="Tàu này chưa có dịch vụ hoặc hoạt động nào được bố trí" />
          ) : (
            <DataTable label="Danh sách bố trí dịch vụ trên tàu" headers={['Dịch vụ / Hoạt động', 'Khu vực trên tàu', 'Điều kiện vận hành', 'Trạng thái khả dụng']}>
              {placements.map(p => {
                const area = p.shipAreaId ? areaById.get(p.shipAreaId) : null
                const off = offeringById.get(p.offeringId)
                return (
                  <tr key={p.id}>
                    <td className={styles.nowrap}>
                      <strong>{off ? `${off.name} (${off.code})` : p.offeringId.slice(0, 8)}</strong>
                    </td>
                    <td className={styles.nowrap}>
                      {area ? `${area.name} — Boong ${area.deckCode} (${FLEET_AREA_TYPE_LABELS[area.areaType]})` : '—'}
                    </td>
                    <td>{p.operatingConditions ?? '—'}</td>
                    <td className={styles.nowrap}>
                      <Badge
                        label={p.operationallyEligible ? 'Khả dụng vận hành' : 'Chưa khả dụng'}
                        tone={p.operationallyEligible ? 'success' : 'warning'}
                      />
                    </td>
                  </tr>
                )
              })}
            </DataTable>
          )}
        </div>
      </Panel>

      {openModal && selectedShip && (
        <Modal
          title={`Bố trí dịch vụ lên tàu ${selectedShip.name}`}
          onClose={() => { if (!saving) setOpenModal(false) }}
          busy={saving}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={saving} onClick={() => setOpenModal(false)}>Hủy</Button>
              <Button type="submit" form="cc-place-offering-form" tone="primary" autoWidth busy={saving}>Xác nhận bố trí</Button>
            </div>
          }
        >
          <form id="cc-place-offering-form" className={styles.formStack} onSubmit={handlePlace} noValidate>
            {formError && <Notice tone="error" title="Không thể bố trí">{formError}</Notice>}
            <Field htmlFor="place-area" label="Khu vực trên tàu *">
              <select id="place-area" value={selectedAreaId} onChange={e => { setSelectedAreaId(e.target.value); setSelectedOfferingId('') }} disabled={saving}>
                <option value="">Chọn khu vực đang hoạt động</option>
                {areas.filter(a => a.status === 'ACTIVE' && a.areaType !== 'OTHER').map(a => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.code}) — Boong {a.deckCode} · {FLEET_AREA_TYPE_LABELS[a.areaType]}
                  </option>
                ))}
              </select>
            </Field>
            <Field htmlFor="place-offering" label="Dịch vụ / hoạt động tương thích *">
              <select id="place-offering" value={selectedOfferingId} onChange={e => setSelectedOfferingId(e.target.value)} disabled={saving}>
                <option value="">Chọn dịch vụ hoặc hoạt động trên tàu</option>
                {compatibleOfferings.map(o => (
                  <option key={o.id} value={o.id}>
                    {o.name} ({o.code})
                  </option>
                ))}
              </select>
            </Field>
            <Field htmlFor="place-cond" label="Điều kiện vận hành (tùy chọn)">
              <input id="place-cond" type="text" value={conditions} onChange={e => setConditions(e.target.value)} disabled={saving} />
            </Field>
          </form>
        </Modal>
      )}
    </div>
  )
}
