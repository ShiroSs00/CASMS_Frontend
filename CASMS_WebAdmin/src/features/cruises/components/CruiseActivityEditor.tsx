import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError } from '@/shared/api'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { businessCopy } from '@/shared/i18n/business-copy'
import { Badge, Button, Field, Modal, Notice } from '@/shared/ui'
import { DateTime24Field } from '@/shared/components/DateTime24Field'
import {
  activityCapacityConflict,
  activityScheduleConflict,
  updateScopedActivity,
  type ActivityInput,
  type ScopedActivity,
} from '../api/scoped-activity'
import {
  formatIsoDateInZone,
  journeyTime,
  SHIP_TIME_ZONE,
  wallTimeToInstant,
  zonedInput,
} from '@/shared/lib/journey-time'
import styles from './ManagerWorkspace.module.css'

const shipTime = (value: string) => zonedInput(value, SHIP_TIME_ZONE).slice(0, 16)

export function CruiseActivityEditor({
  activity,
  revision,
  fixed,
  departure,
  arrival,
  onSaved,
  onClose,
  editPrice = false,
}: {
  activity: ScopedActivity
  revision: number
  fixed: boolean
  departure?: string
  arrival?: string
  onSaved: () => void
  onClose: () => void
  editPrice?: boolean
}) {
  // Controlled draft state preserves user input on validation failure (F00-T43).
  const [name, setName] = useState(activity.name)
  const [description, setDescription] = useState(activity.description ?? '')
  const [startWall, setStartWall] = useState(() => shipTime(activity.startTime))
  const [endWall, setEndWall] = useState(() => shipTime(activity.endTime))
  const [capacityText, setCapacityText] = useState(activity.capacity != null ? String(activity.capacity) : '')
  const [staffText, setStaffText] = useState(String(activity.requiredStaffCount ?? 1))
  const [priceText, setPriceText] = useState(activity.price === null ? '' : String(activity.price))
  const [currencyText, setCurrencyText] = useState(activity.currencyCode ?? '')

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [uncertain, setUncertain] = useState(false)
  const [allocated, setAllocated] = useState<number | null>(null)
  const [scheduleField, setScheduleField] = useState<'startTime' | 'endTime' | null>(null)
  const lock = useRef(false)
  const capacityField = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (busy) return
    if (allocated !== null) capacityField.current?.focus()
  }, [allocated, busy])

  const minDate = departure ? formatIsoDateInZone(departure, SHIP_TIME_ZONE) : undefined
  const maxDate = arrival ? formatIsoDateInZone(arrival, SHIP_TIME_ZONE) : undefined

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (lock.current || uncertain) return
    if (!fixed && !name.trim()) {
      setError('Vui lòng nhập tên hoạt động.')
      return
    }
    const capacity = Number(capacityText.trim())
    if (!Number.isSafeInteger(capacity) || capacity < 1) {
      setError('Vui lòng nhập sức chứa nguyên dương.')
      return
    }
    const requiredStaffCount = Number(staffText.trim())
    if (!Number.isSafeInteger(requiredStaffCount) || requiredStaffCount < 1) {
      setError('Vui lòng nhập số nhân viên phục vụ từ 1 trở lên.')
      return
    }
    let start = activity.startTime
    if (editPrice && (!priceText.trim() || !Number.isFinite(Number(priceText)) || Number(priceText) < 0 || !/^[A-Z]{3}$/.test(currencyText.trim()))) {
      setError('Nhập giá bán từ 0 trở lên và mã tiền tệ gồm 3 chữ cái in hoa. Giá vốn nguồn cung được giữ riêng.')
      return
    }
    let end = activity.endTime
    if (!fixed) {
      try {
        start = wallTimeToInstant(startWall, SHIP_TIME_ZONE)
        end = wallTimeToInstant(endWall, SHIP_TIME_ZONE)
      } catch {
        setError(businessCopy('program.time.invalid'))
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
    }
    // FIXED retains exact source fields, including seconds, null description and location IDs.
    const body: ActivityInput = {
      cruiseId: activity.cruiseId,
      activityName: fixed ? activity.name : name.trim(),
      description: fixed ? activity.description : description.trim(),
      location: activity.location,
      meetingPoint: activity.meetingPoint ?? null,
      startTime: start,
      endTime: end,
      deckId: activity.deckId,
      cabinId: activity.cabinId,
      capacity,
      requiredStaffCount,
      price: editPrice ? Number(priceText) : activity.price ?? 0,
      currencyCode: editPrice ? currencyText.trim() : activity.currencyCode ?? 'VND',
    }
    lock.current = true
    setBusy(true)
    setError('')
    setAllocated(null)
    setScheduleField(null)
    try {
      await updateScopedActivity(activity.cruiseId, activity.id, revision, body)
      onSaved()
    } catch (reason) {
      setError(businessErrorMessage(reason instanceof ApiError ? reason.code : undefined, ''))
      setAllocated(activityCapacityConflict(reason))
      setScheduleField(activityScheduleConflict(reason))
      if (!(reason instanceof ApiError) || reason.status === 0 || reason.status >= 500) setUncertain(true)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const editorTitle = fixed ? 'Cập nhật hoạt động' : businessCopy('program.activity.edit')

  return (
    <Modal
      wide
      variant="drawer"
      busy={busy}
      title={editorTitle}
      description={activity.name}
      onClose={onClose}
      footer={
        <>
          <Button tone="secondary" disabled={busy} data-overlay-dismiss onClick={onClose}>
            Hủy
          </Button>
          <Button type="submit" form="activity-edit-form" disabled={busy || uncertain}>
            {busy ? 'Đang lưu…' : fixed ? 'Lưu thay đổi' : businessCopy('program.action.saveDraft')}
          </Button>
        </>
      }
    >
      <form id="activity-edit-form" className={styles.modalForm} noValidate onSubmit={save} aria-label={editorTitle}>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <Badge tone={fixed ? 'info' : 'neutral'} label={fixed ? 'Lịch trình FIXED (giữ nguyên mốc nguồn)' : 'Lịch trình CUSTOM'} />
          <Badge tone="neutral" label="Giờ tàu · 24h HH:mm" />
        </div>

        <fieldset disabled={busy || uncertain} style={{ display: 'grid', gap: '12px' }}>
          {!fixed && (
            <>
              <Field htmlFor="activity-edit-name" label={`${businessCopy('program.field.name')} *`}>
                <input
                  id="activity-edit-name"
                  name="name"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  required
                />
              </Field>
              <Field htmlFor="activity-edit-description" label={businessCopy('program.field.description')}>
                <textarea
                  id="activity-edit-description"
                  name="description"
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                />
              </Field>
              {departure && arrival && (
                <p className={styles.activityTimeRange}>
                  <strong>Trong lịch chuyến · Giờ tàu (Việt Nam)</strong>{' '}
                  {journeyTime(departure, SHIP_TIME_ZONE)} – {journeyTime(arrival, SHIP_TIME_ZONE)}
                </p>
              )}
              <DateTime24Field
                id="activity-edit-start"
                label={`${businessCopy('program.field.startShip')} (24h HH:mm) *`}
                minDate={minDate}
                maxDate={maxDate}
                required
                value={startWall}
                error={scheduleField === 'startTime' ? businessErrorMessage('ACTIVITY_OUTSIDE_CRUISE', '') : undefined}
                onChange={setStartWall}
              />
              <DateTime24Field
                id="activity-edit-end"
                label={`${businessCopy('program.field.endShip')} (24h HH:mm) *`}
                minDate={minDate}
                maxDate={maxDate}
                required
                value={endWall}
                error={scheduleField === 'endTime' ? businessErrorMessage('ACTIVITY_OUTSIDE_CRUISE', '') : undefined}
                onChange={setEndWall}
              />
            </>
          )}

          {fixed && (
            <p className={styles.activityTimeRange}>
              <strong>Khung giờ cố định (FIXED):</strong> {journeyTime(activity.startTime, SHIP_TIME_ZONE)} → {journeyTime(activity.endTime, SHIP_TIME_ZONE)}
            </p>
          )}

          <Field
            htmlFor="activity-edit-capacity"
            label={fixed ? 'Số người tham gia tối đa *' : `${businessCopy('program.field.capacity')} *`}
            error={allocated === null ? undefined : `${businessCopy('program.activity.capacityAllocated')}: ${allocated}`}
          >
            <input
              ref={capacityField}
              id="activity-edit-capacity"
              name="capacity"
              type="number"
              min={1}
              step={1}
              value={capacityText}
              onChange={e => setCapacityText(e.target.value)}
              required
            />
          </Field>
          <Field htmlFor="activity-edit-staff" label="Số nhân viên phục vụ cần *">
            <input
              id="activity-edit-staff"
              name="requiredStaffCount"
              type="number"
              min={1}
              step={1}
              value={staffText}
              onChange={e => setStaffText(e.target.value)}
              required
            />
          </Field>
          {editPrice ? <>
            <Field htmlFor="activity-edit-price" label="Giá bán hoạt động *" hint="Giá 0 hợp lệ khi có tiền tệ. Không dùng giá vốn offering thay giá bán."><input id="activity-edit-price" inputMode="decimal" value={priceText} onChange={event => setPriceText(event.target.value)} required/></Field>
            <Field htmlFor="activity-edit-currency" label="Tiền tệ giá bán *"><input id="activity-edit-currency" value={currencyText} maxLength={3} onChange={event => setCurrencyText(event.target.value.toUpperCase())} required/></Field>
          </> : <p>
            Giá danh mục:{' '}
            <strong>
              {activity.price != null && activity.price >= 0
                ? `${new Intl.NumberFormat('vi-VN').format(activity.price)} ${activity.currencyCode ?? 'VND'}`
                : 'Chưa thiết lập giá riêng'}
            </strong>{' '}
            (do Quản lý dịch vụ &amp; hoạt động cấu hình)
          </p>}
        </fieldset>

        {error && <Notice title={businessCopy('program.activity.saveFailed')} tone="error">{error}</Notice>}
        {uncertain && (
          <Notice title={businessCopy('program.activity.unconfirmed')}>
            {businessCopy('program.activity.reloadBeforeRetry')}
          </Notice>
        )}
      </form>
    </Modal>
  )
}
