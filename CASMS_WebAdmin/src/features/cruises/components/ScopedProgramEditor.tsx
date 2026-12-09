import { useCallback, useRef, useState, type FormEvent } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { Badge, Button, Field, Loading, Modal, Notice } from '@/shared/ui'
import {
  evaluateProgramRemovalReadback,
  extractAffectedPackages,
  formatProgramRemovalError,
  loadPendingProgramRemoval,
  savePendingProgramRemoval,
  type AffectedPackage,
  type PendingProgramRemoval,
  type PendingProgramRemovalKind,
} from '../model/asm-v3-program'
import { DateTime24Field } from '@/shared/components/DateTime24Field'
import { formatIsoDateInZone, journeyTime, SHIP_TIME_ZONE, zonedInput } from '@/shared/lib/journey-time'
import { programInstant } from '../model/program-time'
import styles from './ManagerWorkspace.module.css'

export type EditableProgram = {
  id: string
  name: string
  serviceId?: string
  cruiseStopId?: string | null
  supplierId?: string | null
  startsAt?: string
  endsAt?: string
  location?: string | null
  capacity?: number | null
  requiredStaffCount?: number | null
}

type Excursion = {
  shoreExcursionId: string
  cruiseStopId: string
  destinationId?: string | null
  supplierId: string
  excursionName: string
  meetingPoint: string
  startTime: string
  plannedReturnTime: string
  minimumParticipants: number | null
  maximumCapacity: number
  requiredStaffCount?: number | null
  price: number | null
  currencyCode: string | null
}

type Choice = { id: string; name: string; scheduled?: boolean; sequence?: number; timeZoneId?: string | null }

export function ScopedProgramEditor({
  cruiseId,
  kind,
  entry,
  revision,
  options,
  departure,
  arrival,
  onClose,
  onSaved,
  onOpenPackages,
}: {
  cruiseId: string
  kind: 'excursions' | 'serving-windows'
  entry: EditableProgram
  revision: number
  options: { services: Choice[]; suppliers: Choice[]; stops: Choice[] }
  departure?: string
  arrival?: string
  onClose: () => void
  onSaved: () => void
  onOpenPackages?: () => void
}) {
  const access = useSessionAccess()
  const root = `/cruise-plans/${encodeURIComponent(cruiseId)}/${kind}`
  const shore = kind === 'excursions'
  const removalKind: PendingProgramRemovalKind = shore ? 'EXCURSION' : 'SERVING_WINDOW'
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [affectedPackages, setAffectedPackages] = useState<AffectedPackage[]>([])
  const [pendingRemoval, setPendingRemoval] = useState<PendingProgramRemoval | null>(() => {
    const stored = loadPendingProgramRemoval(access.userId, cruiseId, removalKind)
    return stored && stored.targetId === entry.id ? stored : null
  })
  const updatePendingRemoval = useCallback((next: PendingProgramRemoval | null) => {
    setPendingRemoval(next)
    savePendingProgramRemoval(access.userId, cruiseId, removalKind, next)
  }, [access.userId, cruiseId, removalKind])
  const [unknown, setUnknown] = useState(() => pendingRemoval !== null)
  const [deleting, setDeleting] = useState(false)
  const lock = useRef(false)

  const query = useReadQuery(
    `program-editor:${cruiseId}:${kind}:${entry.id}:${revision}`,
    useCallback(async signal => {
      if (!shore) return entry
      const row = await apiRequest<Excursion>(`${root}/${encodeURIComponent(entry.id)}`, { signal })
      if (row.shoreExcursionId !== entry.id || !row.cruiseStopId || !options.stops.some(s => s.id === row.cruiseStopId)) {
        throw new ApiError('', 502)
      }
      return row
    }, [shore, entry, root, options.stops]),
  )

  const tour = shore ? (query.data as Excursion | null) : null
  const windowRow = shore ? null : (query.data as EditableProgram | null)
  const initialStop = tour?.cruiseStopId ?? windowRow?.cruiseStopId ?? ''
  const [stopOverride, setStopOverride] = useState<string | null>(null)
  const stop = stopOverride !== null ? stopOverride : initialStop
  const zone = stop ? options.stops.find(s => s.id === stop)?.timeZoneId : SHIP_TIME_ZONE
  const effectiveZone = zone ?? SHIP_TIME_ZONE

  const wall = (value?: string) => (value && zone ? zonedInput(value, zone).slice(0, 16) : '')
  const [startOverride, setStartOverride] = useState<string | null>(null)
  const [endOverride, setEndOverride] = useState<string | null>(null)
  const startWall = startOverride !== null ? startOverride : wall(tour?.startTime ?? windowRow?.startsAt)
  const endWall = endOverride !== null ? endOverride : wall(tour?.plannedReturnTime ?? windowRow?.endsAt)

  const minDate = departure ? formatIsoDateInZone(departure, effectiveZone) : undefined
  const maxDate = arrival ? formatIsoDateInZone(arrival, effectiveZone) : undefined
  const title = shore ? 'Chỉnh sửa tour tham quan' : 'Chỉnh sửa khung đặt chỗ (Reservation Slot)'

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (lock.current || unknown || !query.data) return
    const form = new FormData(event.currentTarget)
    const text = (key: string) => String(form.get(key) ?? '').trim()
    const stopId = text('stop') || null
    if (!shore && !options.services.some(s => s.id === text('service') && s.scheduled)) {
      setError('Chọn dịch vụ khả dụng trên tàu. Quản lý tàu cần cập nhật nếu dịch vụ đang dùng đã bị gỡ.')
      return
    }
    if (shore && (!text('name') || !stopId || !text('supplier'))) {
      setError('Vui lòng nhập tên tour, lần ghé cảng và nhà cung cấp.')
      return
    }
    if (!text('location')) {
      setError(shore ? 'Vui lòng nhập điểm tập trung.' : 'Vui lòng nhập địa điểm phục vụ.')
      return
    }
    if (!Number.isSafeInteger(Number(text('capacity'))) || Number(text('capacity')) < 1) {
      setError('Vui lòng nhập sức chứa nguyên dương.')
      return
    }
    const reqStaff = Number(text('requiredStaffCount'))
    if (!Number.isSafeInteger(reqStaff) || reqStaff < 1) {
      setError('Vui lòng nhập số nhân viên phục vụ từ 1 trở lên.')
      return
    }
    let start: string
    let end: string
    try {
      const tz = stopId ? options.stops.find(s => s.id === stopId)?.timeZoneId : undefined
      start = programInstant(startWall, Boolean(stopId), tz)
      end = programInstant(endWall, Boolean(stopId), tz)
    } catch {
      setError('Kiểm tra giờ 24h (HH:mm) bắt đầu, kết thúc và múi giờ cảng.')
      return
    }
    if (
      Date.parse(start) >= Date.parse(end)
      || (departure && Date.parse(start) < Date.parse(departure))
      || (arrival && Date.parse(end) > Date.parse(arrival))
    ) {
      setError('Chọn giờ bắt đầu trước giờ kết thúc và nằm trong khoảng thời gian của chuyến đi.')
      return
    }
    const preservedDestination = stopId === tour?.cruiseStopId ? (tour?.destinationId ?? null) : null
    const body = shore
      ? {
          cruiseStopId: stopId,
          ...(preservedDestination ? { destinationId: preservedDestination } : {}),
          supplierId: text('supplier'),
          excursionName: text('name'),
          meetingPoint: text('location'),
          startTime: start,
          plannedReturnTime: end,
          minimumParticipants: tour?.minimumParticipants ?? null,
          maximumCapacity: Number(text('capacity')),
          requiredStaffCount: reqStaff,
          price: tour?.price ?? null,
          currencyCode: tour?.currencyCode ?? 'VND',
        }
      : {
          serviceId: text('service'),
          cruiseStopId: stopId,
          supplierId: text('supplier') || null,
          startsAt: start,
          endsAt: end,
          location: text('location'),
          capacity: Number(text('capacity')),
          requiredStaffCount: reqStaff,
        }
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const saved = await apiRequest<{ id?: string; shoreExcursionId?: string }>(`${root}/${encodeURIComponent(entry.id)}`, {
        method: 'PUT',
        ifMatch: revision,
        body,
      })
      const actual = shore
        ? await apiRequest<Excursion>(`${root}/${encodeURIComponent(entry.id)}`)
        : (await apiRequest<EditableProgram[]>(root)).find(row => row.id === entry.id)
      if (
        (saved.id ?? saved.shoreExcursionId) !== entry.id
        || !actual
        || Object.entries(body).some(([key, value]) => {
          const stored = (actual as unknown as Record<string, unknown>)[key] ?? null
          return ['startTime', 'plannedReturnTime', 'startsAt', 'endsAt'].includes(key)
            ? Date.parse(String(stored)) !== Date.parse(String(value))
            : stored !== value
        })
      ) {
        throw new ApiError('', 502)
      }
      onSaved()
    } catch (reason) {
      setError(businessErrorMessage(reason instanceof ApiError ? reason.code : undefined, ''))
      if (!(reason instanceof ApiError) || reason.status === 0 || reason.status >= 500) setUnknown(true)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function remove() {
    if (lock.current || unknown || pendingRemoval) return
    lock.current = true
    setBusy(true)
    setError('')
    setAffectedPackages([])
    const intent: PendingProgramRemoval = {
      userId: access.userId ?? '',
      cruiseId,
      kind: removalKind,
      targetId: entry.id,
      targetName: entry.name,
      expectedRevision: revision,
      createdAtMs: Date.now(),
      status: 'UNKNOWN',
    }
    savePendingProgramRemoval(access.userId, cruiseId, removalKind, intent)
    try {
      await apiRequest(`${root}/${encodeURIComponent(entry.id)}`, { method: 'DELETE', ifMatch: revision })
      const rows = await apiRequest<{ id?: string; shoreExcursionId?: string }[]>(root)
      const verdict = evaluateProgramRemovalReadback(intent, rows)
      if (verdict.outcome !== 'CONFIRMED_REMOVED') {
        updatePendingRemoval(intent)
        setUnknown(true)
        setError(verdict.outcome === 'INCONCLUSIVE' ? verdict.reason : 'Chưa xác nhận được nội dung đã được gỡ khỏi chuyến.')
        return
      }
      updatePendingRemoval(null)
      onSaved()
    } catch (reason) {
      if (reason instanceof ApiError) {
        setAffectedPackages(extractAffectedPackages(reason.details))
        setError(formatProgramRemovalError(reason.code, businessErrorMessage(reason.code, reason.message || 'Không thể gỡ nội dung khỏi chuyến.')))
      } else {
        setError(reason instanceof Error ? reason.message : 'Không thể gỡ nội dung khỏi chuyến.')
      }
      if (!(reason instanceof ApiError) || reason.status === 0 || reason.status >= 500) {
        updatePendingRemoval(intent)
        setUnknown(true)
      } else {
        savePendingProgramRemoval(access.userId, cruiseId, removalKind, null)
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function reconcilePendingRemoval() {
    if (!pendingRemoval || busy || lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const rows = await apiRequest<unknown>(root)
      const verdict = evaluateProgramRemovalReadback(pendingRemoval, rows)
      if (verdict.outcome === 'CONFIRMED_REMOVED') {
        updatePendingRemoval(null)
        setUnknown(false)
        onSaved()
      } else if (verdict.outcome === 'STILL_PRESENT') {
        updatePendingRemoval({ ...pendingRemoval, status: 'STILL_PRESENT' })
        setError('Nội dung vẫn còn trong chương trình chuyến. Tải lại phiên bản mới nhất trước khi xác nhận gỡ lại.')
      } else {
        setError(verdict.reason)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa thể đối chiếu danh sách từ máy chủ. Giữ trạng thái chờ xác nhận.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <Modal
      wide
      variant="drawer"
      busy={busy}
      title={title}
      description={entry.name}
      onClose={onClose}
      footer={
        <>
          <Button tone="secondary" disabled={busy} onClick={onClose}>
            Đóng
          </Button>
          {deleting ? (
            <Button tone="danger" disabled={busy || unknown} onClick={() => void remove()}>
              Gỡ khỏi chuyến
            </Button>
          ) : (
            <Button type="submit" form="scoped-program-edit" disabled={busy || unknown || !query.data || !zone}>
              Lưu thay đổi
            </Button>
          )}
        </>
      }
    >
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
        <Badge tone="info" label={shore ? 'Phạm vi: Tour tham quan trên bờ (R07)' : 'Phạm vi: Khung đặt chỗ (Reservation Slot)'} />
        <Badge tone="neutral" label={stop ? `Múi giờ cảng (${effectiveZone})` : `Giờ tàu (${SHIP_TIME_ZONE})`} />
      </div>
      {query.loading && <Loading />}
      {query.error && (
        <Notice title="Chưa tải được nội dung" tone="error">
          {query.error.message}
          <Button onClick={query.retry}>Tải lại</Button>
        </Notice>
      )}
      {deleting && (
        <Notice title={shore ? 'Xác nhận gỡ tour khỏi chuyến' : 'Xác nhận gỡ hoạt động khỏi chuyến'} tone="warning">
          <p>
            Thao tác này chỉ gỡ <strong>{entry.name}</strong> khỏi chương trình chuyến hiện tại, không xóa khỏi danh mục gốc.
            Các phân công nháp liên quan có thể được hệ thống tự hủy; nếu đang nằm trong gói dịch vụ, đã có nhà cung cấp xác nhận hoặc khách đã mua quyền lợi, hệ thống sẽ chặn thao tác.
          </p>
        </Notice>
      )}
      {affectedPackages.length > 0 && (
        <Notice title="Các gói dịch vụ đang sử dụng hạng mục này" tone="error">
          <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
            {affectedPackages.map(pkg => (
              <li key={pkg.packageId}>
                <strong>{pkg.packageName}</strong> ({pkg.packageCode}) · Trạng thái: {pkg.status}
              </li>
            ))}
          </ul>
        </Notice>
      )}
      {query.data && !deleting && (
        <form id="scoped-program-edit" noValidate onSubmit={save} className={styles.modalForm}>
          <fieldset disabled={busy || unknown} style={{ display: 'grid', gap: '12px' }}>
            {shore ? (
              <Field htmlFor="scoped-name" label="Tên tour *">
                <input id="scoped-name" name="name" defaultValue={tour?.excursionName} required />
              </Field>
            ) : (
              <Field htmlFor="scoped-service" label="Dịch vụ *">
                <select id="scoped-service" name="service" defaultValue={windowRow?.serviceId} required>
                  <option value="">Chọn dịch vụ khả dụng trên tàu</option>
                  {windowRow?.serviceId && !options.services.some(s => s.id === windowRow.serviceId) && (
                    <option value={windowRow.serviceId} disabled>
                      Dịch vụ đang dùng không còn khả dụng trên tàu
                    </option>
                  )}
                  {options.services
                    .filter(s => s.scheduled || s.id === windowRow?.serviceId)
                    .map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>
              </Field>
            )}
            <Field htmlFor="scoped-stop" label={shore ? 'Lần ghé cảng *' : 'Lần ghé cảng'}>
              <select
                id="scoped-stop"
                name="stop"
                value={stop}
                onChange={e => {
                  setStopOverride(e.target.value)
                  setStartOverride(null)
                  setEndOverride(null)
                }}
                required={shore}
              >
                <option value="">{shore ? 'Chọn lần ghé cảng' : 'Trên tàu'}</option>
                {options.stops.map(s => (
                  <option key={s.id} value={s.id}>
                    Lần {s.sequence} · {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field htmlFor="scoped-supplier" label={shore ? 'Nhà cung cấp *' : 'Nhà cung cấp'}>
              <select
                id="scoped-supplier"
                name="supplier"
                defaultValue={tour?.supplierId ?? windowRow?.supplierId ?? ''}
                required={shore}
              >
                <option value="">Chưa chọn nhà cung cấp</option>
                {options.suppliers.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field htmlFor="scoped-location" label={shore ? 'Điểm tập trung *' : 'Địa điểm phục vụ *'}>
              <input id="scoped-location" name="location" defaultValue={tour?.meetingPoint ?? windowRow?.location ?? ''} required />
            </Field>
            <p className={styles.activityTimeRange}>
              <strong>{stop ? 'Trong lịch chuyến · Giờ địa phương cảng' : 'Trong lịch chuyến · Giờ tàu (Việt Nam)'}</strong>
              {departure && arrival ? ` ${journeyTime(departure, effectiveZone)} – ${journeyTime(arrival, effectiveZone)}` : ''}
            </p>
            <DateTime24Field
              id="scoped-start"
              label="Bắt đầu (24h HH:mm) *"
              minDate={minDate}
              maxDate={maxDate}
              required
              value={startWall}
              onChange={setStartOverride}
            />
            <DateTime24Field
              id="scoped-end"
              label="Kết thúc (24h HH:mm) *"
              minDate={minDate}
              maxDate={maxDate}
              required
              value={endWall}
              onChange={setEndOverride}
            />
            <Field htmlFor="scoped-capacity" label="Sức chứa *">
              <input
                id="scoped-capacity"
                name="capacity"
                type="number"
                min={1}
                step={1}
                defaultValue={tour?.maximumCapacity ?? windowRow?.capacity ?? ''}
                required
              />
            </Field>
            <Field htmlFor="scoped-required-staff" label="Số nhân viên phục vụ cần *">
              <input
                id="scoped-required-staff"
                name="requiredStaffCount"
                type="number"
                min={1}
                step={1}
                defaultValue={tour?.requiredStaffCount ?? windowRow?.requiredStaffCount ?? 1}
                required
              />
            </Field>
          </fieldset>
          <Button tone="danger" disabled={busy || unknown} onClick={() => setDeleting(true)}>
            Xóa nội dung này
          </Button>
        </form>
      )}
      {deleting && (
        <Notice title="Xóa nội dung đã chọn" tone="warning">
          {entry.name}. Chỉ xóa được nội dung chưa có đăng ký hoặc liên kết sử dụng.
          <Button onClick={() => setDeleting(false)}>Quay lại chỉnh sửa</Button>
        </Notice>
      )}
      {error && <Notice title="Chưa lưu được thay đổi" tone="error">{error}</Notice>}
      {affectedPackages.length > 0 && (
        <Notice title="Các gói dịch vụ đang sử dụng nội dung này" tone="error">
          <ul style={{ margin: '4px 0 8px', paddingLeft: '18px' }}>
            {affectedPackages.map(pkg => (
              <li key={pkg.packageId}>
                <strong>{pkg.packageName}</strong> ({pkg.packageCode}) · Trạng thái: {pkg.status}
              </li>
            ))}
          </ul>
          {onOpenPackages && (
            <Button
              size="compact"
              tone="secondary"
              onClick={() => {
                onClose()
                onOpenPackages()
              }}
            >
              Mở Gói và giá để điều chỉnh
            </Button>
          )}
        </Notice>
      )}
      {unknown && (
        <Notice title="Chưa xác định kết quả" tone="warning">
          <p>
            {pendingRemoval
              ? `Thao tác gỡ "${pendingRemoval.targetName}" chưa xác nhận được kết quả từ máy chủ. Đối chiếu lại dữ liệu trước khi thực hiện tiếp.`
              : 'Đóng và tải lại hồ sơ để đối chiếu trước khi gửi tiếp.'}
          </p>
          {pendingRemoval && (
            <Button size="compact" tone="secondary" disabled={busy} onClick={() => void reconcilePendingRemoval()}>
              Đối chiếu lại từ máy chủ
            </Button>
          )}
        </Notice>
      )}
    </Modal>
  )
}
