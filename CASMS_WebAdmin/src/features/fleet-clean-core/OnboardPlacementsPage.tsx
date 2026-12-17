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
  deleteShipOfferingPlacement,
  getShipOfferingPlacementDetail,
  listShipAreas,
  listShipOfferingPlacements,
  listShips,
  patchShipOfferingPlacement,
  placeOfferingOnboard,
  retireShipOfferingPlacement,
  type FleetArea,
  type FleetOfferingLocation,
  type FleetOfferingPlacementDetail,
  type FleetPlacementStatusFilter,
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
  const [statusFilter, setStatusFilter] = useState<FleetPlacementStatusFilter>('ACTIVE')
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

  // 02A: Placement detail, edit, retire, delete modal (SC-FE03B: separated View / Edit / Confirm modes)
  const [detailPlacement, setDetailPlacement] = useState<FleetOfferingPlacementDetail | null>(null)
  const [detailMode, setDetailMode] = useState<'view' | 'edit' | 'confirm-retire' | 'confirm-delete'>('view')
  const [editConditions, setEditConditions] = useState('')
  const [detailBusy, setDetailBusy] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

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
      listShipOfferingPlacements({ shipId: selectedShipId, status: statusFilter, signal: controller.signal }),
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
  }, [selectedShipId, statusFilter, reloadTick])

  async function openPlacementDetail(placementId: string) {
    if (!selectedShipId || detailBusy) return
    setDetailBusy(true)
    setDetailError(null)
    try {
      const detail = await getShipOfferingPlacementDetail({ shipId: selectedShipId, placementId })
      setDetailPlacement(detail)
      setDetailMode('view')
      setEditConditions(detail.operatingConditions ?? '')
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải chi tiết vị trí bố trí.')
    } finally {
      setDetailBusy(false)
    }
  }

  async function handleUpdatePlacement(e: FormEvent) {
    e.preventDefault()
    if (!selectedShipId || !detailPlacement || detailBusy) return
    setDetailBusy(true)
    setDetailError(null)
    try {
      const updated = await patchShipOfferingPlacement({
        shipId: selectedShipId,
        placementId: detailPlacement.id,
        operatingConditions: editConditions,
        revision: detailPlacement.revision,
      })
      setDetailPlacement(updated)
      setEditConditions(updated.operatingConditions ?? '')
      setDetailMode('view')
      setFeedback('Đã cập nhật điều kiện cung ứng của vị trí bố trí.')
      setReloadTick(t => t + 1)
    } catch (err) {
      setDetailError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật điều kiện cung ứng.')
    } finally {
      setDetailBusy(false)
    }
  }

  async function handleRetirePlacement() {
    if (!selectedShipId || !detailPlacement || detailBusy) return
    setDetailBusy(true)
    setDetailError(null)
    try {
      const retired = await retireShipOfferingPlacement({
        shipId: selectedShipId,
        placementId: detailPlacement.id,
        revision: detailPlacement.revision,
      })
      setDetailPlacement(retired)
      setDetailMode('view')
      setFeedback('Đã ngừng sử dụng vị trí bố trí (lịch sử cung ứng vẫn được bảo toàn).')
      setReloadTick(t => t + 1)
    } catch (err) {
      setDetailError(err instanceof CleanCoreApiError ? err.message : 'Không thể ngừng sử dụng vị trí bố trí.')
    } finally {
      setDetailBusy(false)
    }
  }

  async function handleDeletePlacement() {
    if (!selectedShipId || !detailPlacement || detailBusy) return
    setDetailBusy(true)
    setDetailError(null)
    try {
      await deleteShipOfferingPlacement({ shipId: selectedShipId, placementId: detailPlacement.id })
      setDetailPlacement(null)
      setFeedback('Đã xóa vĩnh viễn vị trí bố trí chưa phát sinh ràng buộc.')
      setReloadTick(t => t + 1)
    } catch (err) {
      setDetailError(err instanceof CleanCoreApiError ? err.message : 'Không thể xóa vị trí bố trí (đang có chuyến hoặc POS tham chiếu).')
    } finally {
      setDetailBusy(false)
    }
  }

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
          <div className={styles.formGrid}>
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
            <Field htmlFor="placement-status-filter" label="Trạng thái vị trí">
              <select
                id="placement-status-filter"
                value={statusFilter}
                onChange={e => {
                  setStatusFilter(e.target.value as FleetPlacementStatusFilter)
                  setLoading(true)
                }}
              >
                <option value="ACTIVE">Đang sử dụng</option>
                <option value="RETIRED">Đã ngừng sử dụng</option>
                <option value="ALL">Tất cả</option>
              </select>
            </Field>
          </div>

          {loading ? (
            <Loading label="Đang tải danh sách bố trí dịch vụ…" />
          ) : placements.length === 0 ? (
            <Empty title="Không có vị trí bố trí dịch vụ nào phù hợp bộ lọc" />
          ) : (
            <DataTable label="Danh sách bố trí dịch vụ trên tàu" headers={['Dịch vụ / Hoạt động', 'Khu vực trên tàu', 'Điều kiện vận hành', 'Trạng thái khả dụng', '']}>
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
                    <td className={styles.nowrap}>
                      <Button
                        type="button"
                        tone="secondary"
                        size="compact"
                        autoWidth
                        disabled={detailBusy}
                        onClick={() => void openPlacementDetail(p.id)}
                      >
                        Chi tiết
                      </Button>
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

      {detailPlacement && (() => {
        const detailArea = detailPlacement.shipAreaId ? areaById.get(detailPlacement.shipAreaId) : null
        const detailOffering = offeringById.get(detailPlacement.offeringId)
        const hasRefs = detailPlacement.affectedCruiseIds.length > 0 || detailPlacement.affectedPosCount > 0
        const canModify = canPlace && detailPlacement.status === 'ACTIVE'

        return (
          <Modal
            title={
              detailMode === 'edit'
                ? 'Chỉnh sửa điều kiện vị trí bố trí'
                : detailMode === 'confirm-retire'
                  ? 'Xác nhận ngừng sử dụng vị trí bố trí'
                  : detailMode === 'confirm-delete'
                    ? 'Xác nhận xóa vĩnh viễn vị trí bố trí'
                    : 'Chi tiết vị trí bố trí dịch vụ'
            }
            onClose={() => { if (!detailBusy) setDetailPlacement(null) }}
            busy={detailBusy}
            footer={
              <div className={styles.modalFooter}>
                {detailMode === 'view' && (
                  <>
                    <Button type="button" tone="secondary" autoWidth disabled={detailBusy} onClick={() => setDetailPlacement(null)}>Đóng</Button>
                    {canModify && (
                      <>
                        <Button type="button" tone="secondary" autoWidth disabled={detailBusy} onClick={() => { setDetailError(null); setDetailMode('confirm-retire') }}>
                          Ngừng sử dụng
                        </Button>
                        <Button
                          type="button"
                          tone="danger"
                          autoWidth
                          disabled={detailBusy || hasRefs}
                          onClick={() => { setDetailError(null); setDetailMode('confirm-delete') }}
                        >
                          Xóa vị trí
                        </Button>
                        <Button type="button" tone="primary" autoWidth disabled={detailBusy} onClick={() => { setDetailError(null); setDetailMode('edit') }}>
                          Chỉnh sửa điều kiện
                        </Button>
                      </>
                    )}
                  </>
                )}
                {detailMode === 'edit' && (
                  <>
                    <Button type="button" tone="secondary" autoWidth disabled={detailBusy} onClick={() => { setEditConditions(detailPlacement.operatingConditions ?? ''); setDetailError(null); setDetailMode('view') }}>
                      Hủy chỉnh sửa
                    </Button>
                    <Button type="submit" form="cc-placement-edit-form" tone="primary" autoWidth busy={detailBusy}>
                      Lưu điều kiện
                    </Button>
                  </>
                )}
                {detailMode === 'confirm-retire' && (
                  <>
                    <Button type="button" tone="secondary" autoWidth disabled={detailBusy} onClick={() => setDetailMode('view')}>
                      Quay lại
                    </Button>
                    <Button type="button" tone="primary" autoWidth busy={detailBusy} onClick={() => void handleRetirePlacement()}>
                      Xác nhận ngừng sử dụng
                    </Button>
                  </>
                )}
                {detailMode === 'confirm-delete' && (
                  <>
                    <Button type="button" tone="secondary" autoWidth disabled={detailBusy} onClick={() => setDetailMode('view')}>
                      Quay lại
                    </Button>
                    <Button type="button" tone="danger" autoWidth busy={detailBusy} onClick={() => void handleDeletePlacement()}>
                      Xác nhận xóa vĩnh viễn
                    </Button>
                  </>
                )}
              </div>
            }
          >
            <div className={styles.stack}>
              {detailError && <Notice tone="error" title="Thao tác chưa hoàn tất">{detailError}</Notice>}

              {/* Rich context header (Service, Ship, Area, Deck, Status) */}
              <div style={{ padding: 12, borderRadius: 8, border: '1px solid var(--oc-border, #d8dfe6)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--muted, #506777)' }}>Dịch vụ / hoạt động</div>
                  <strong>{detailOffering ? `${detailOffering.name} (${detailOffering.code})` : 'Dịch vụ trên tàu'}</strong>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--muted, #506777)' }}>Tàu vận hành</div>
                  <strong>{selectedShip ? `${selectedShip.name} (${selectedShip.code})` : '—'}</strong>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--muted, #506777)' }}>Khu vực & boong</div>
                  <strong>{detailArea ? `${detailArea.name} · Boong ${detailArea.deckCode}` : '—'}</strong>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--muted, #506777)' }}>Trạng thái</div>
                  <div className={styles.actionRow} style={{ marginTop: 2 }}>
                    <Badge
                      label={detailPlacement.status === 'ACTIVE' ? 'Đang sử dụng' : 'Đã ngừng sử dụng'}
                      tone={detailPlacement.status === 'ACTIVE' ? 'success' : 'neutral'}
                    />
                    <Badge
                      label={detailPlacement.operationallyEligible ? 'Khả dụng' : 'Chưa khả dụng'}
                      tone={detailPlacement.operationallyEligible ? 'success' : 'warning'}
                    />
                  </div>
                </div>
              </div>

              <Notice tone={hasRefs ? 'warning' : 'info'} title="Ảnh hưởng hiện tại">
                Chuyến tham chiếu: <strong>{detailPlacement.affectedCruiseIds.length}</strong> · Khung giờ bị ảnh hưởng: <strong>{detailPlacement.affectedWindowCount}</strong> · Thiết bị POS gắn khu vực: <strong>{detailPlacement.affectedPosCount}</strong>.
              </Notice>

              {detailMode === 'view' && (
                <div style={{ padding: 12, borderRadius: 8, background: 'var(--oc-surface-subtle, #f7f9fb)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--muted, #506777)', marginBottom: 4 }}>
                    Điều kiện cung ứng / vận hành hiện tại
                  </div>
                  <div>{detailPlacement.operatingConditions?.trim() || 'Chưa khai báo điều kiện vận hành bổ sung.'}</div>
                </div>
              )}

              {detailMode === 'edit' && (
                <form id="cc-placement-edit-form" className={styles.formStack} onSubmit={handleUpdatePlacement} noValidate>
                  <Field
                    htmlFor="edit-place-cond"
                    label="Điều kiện cung ứng / vận hành"
                    hint="Ghi chú vận hành ngắn gọn cho khu vực bố trí này."
                  >
                    <textarea
                      id="edit-place-cond"
                      rows={3}
                      value={editConditions}
                      onChange={e => setEditConditions(e.target.value)}
                      disabled={detailBusy}
                    />
                  </Field>
                </form>
              )}

              {detailMode === 'confirm-retire' && (
                <Notice tone="warning" title="Lưu ý khi ngừng sử dụng">
                  Vị trí bố trí sẽ chuyển sang trạng thái <strong>Đã ngừng sử dụng</strong>. Lịch sử các chuyến đã lập vẫn được bảo toàn, và bạn có thể bố trí dịch vụ mới vào khu vực này.
                </Notice>
              )}

              {detailMode === 'confirm-delete' && (
                <Notice tone="error" title="Xóa vĩnh viễn vị trí chưa sử dụng">
                  Thao tác này sẽ xóa hoàn toàn vị trí bố trí khỏi hệ thống vì chưa có chuyến hay thiết bị POS nào tham chiếu. Không thể hoàn tác sau khi xóa.
                </Notice>
              )}
            </div>
          </Modal>
        )
      })()}
    </div>
  )
}
