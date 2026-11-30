import { useId, useState } from 'react'
import { departureWindowLabel } from '@/domain/trip-departure-window'
import { disembarkationDayChoices, disembarkationErrors, disembarkationEndLabel, finalPortTourBlocker } from '../model/disembarkation'
import { describeRouteDays, projectRoute } from '../model/route-order'
import { SourcePicker } from './SourcePicker'
import { Button, Field } from '@/shared/ui'
import { domesticRegionLabel, kindLabels, shortTime, timeNumber, type Source, type Content, type Day, type Entry, type Stop, type Violation } from '../model/plan'
import { violationTarget } from '../model/violation-target'
import styles from '../Planning.module.css'
import { stopRoleLabel } from '../model/day-labels'

type Props = {
  departurePorts?: { data: Source[]; loading: boolean; error: string; retry: () => void }
  departureWindow?: { earliest?: string | null; latest?: string | null }
  onDeparture?: (value: Partial<Pick<Day, 'departurePortId' | 'departurePortName' | 'plannedDepartureTime'>>) => void
  onDisembarkation?: (portId: string | null, times?: Partial<Pick<Stop, 'arrivalDayNumber' | 'plannedArrivalTime' | 'plannedDepartureTime' | 'disembarkationDayNumber' | 'disembarkationStartTime' | 'disembarkationMinutes'>>) => void
  content: Content
  day: Day
  editable: boolean
  busy: boolean
  violation?: Violation | null
  violations?: Violation[]
  onType: (type: Day['dayType']) => void
  onTitle: (title: string) => void
  onStop: (stop?: Stop, allAboardOnly?: boolean) => void
  onEntry: (kind: Entry['kind'], entry?: Entry, stopClientKey?: string) => void
  onRemoveStop: (stop: Stop) => void
  onRemoveEntry: (entry: Entry) => void
}

export function DayPane({
  departurePorts,
  departureWindow,
  onDeparture,
  onDisembarkation,
  content,
  day,
  editable,
  busy,
  violation,
  violations = [],
  onType,
  onTitle,
  onStop,
  onEntry,
  onRemoveStop,
  onRemoveEntry,
}: Props) {
  const heading = useId()
  const [touched,setTouched]=useState<Record<string,boolean>>({})
  const [arrivalDayExpanded, setArrivalDayExpanded] = useState(false)
  const touch=(field:string)=>()=>setTouched(previous=>({...previous,[field]:true}))
  const target = violation ? violationTarget(violation) : null
  const fieldError = (id: string) => {
    if (target?.dayNumber === day.dayNumber && target.fieldId === id) return violation?.message
    const field = id === 'planning-disembarkation-arrival-day' ? 'arrivalDayNumber' : id === 'planning-disembarkation-arrival' ? 'plannedArrivalTime' : id === 'planning-disembarkation-time' ? 'plannedDepartureTime' : (id === 'planning-ending-port-info' || id === 'planning-disembarkation-port') ? 'portId' : null
    return violations.find(issue => {
      const location = violationTarget(issue, content)
      return location.dayNumber === day.dayNumber && location.fieldId === id
        || disembarkationStop && location.key === disembarkationStop.clientKey && location.fieldId === id
        || field && disembarkationStop && location.key === disembarkationStop.clientKey && issue.field === field
    })?.message
  }
  const stops = content.stops.filter(s => s.arrivalDayNumber <= day.dayNumber && s.departureDayNumber >= day.dayNumber).sort((a, b) => a.stopOrder - b.stopOrder)
  const route = projectRoute(content)
  const daySummary = describeRouteDays(content, route).find(summary => summary.day.key === day.key)
  const entries = content.entries.filter(entry => entry.startDayNumber <= day.dayNumber && entry.endDayNumber >= day.dayNumber)
    .toSorted((a, b) => a.startDayNumber - b.startDayNumber || a.plannedStartTime.localeCompare(b.plannedStartTime))

  const isFirstDay = day.dayNumber === 1
  const isLastDay = day.dayNumber === content.days.length
  const disembarkationStop = content.stops.find(s => s.isDisembarkation)
  const legacyDeparture = isFirstDay ? stops.find(stop => stop.isEmbarkation) : undefined
  const visits = stops.filter(stop => !stop.isEmbarkation && (!stop.isDisembarkation || !isLastDay))
  const canConfigurePort = day.dayType === 'PORT_DAY'
  const editEndingInline = editable
  const disembarkationDays=content.days.filter(d=>disembarkationStop&&disembarkationDayChoices(disembarkationStop,content.days.length).includes(d.dayNumber))
  const disembarkationError=(field:'disembarkationStartTime'|'disembarkationMinutes')=>{
    if(!disembarkationStop)return undefined
    const id=field==='disembarkationStartTime'?'planning-disembarkation-start':'planning-disembarkation-minutes'
    return fieldError(id)??(touched[field]||disembarkationStop[field]?disembarkationErrors(disembarkationStop)[field]:undefined)
  }

  function agendaRow(entry: Entry) {
    const continuation = entry.startDayNumber !== day.dayNumber
    const port = entry.kind === 'SHORE_EXCURSION' ? content.stops.find(stop => stop.clientKey === entry.stopClientKey)?.portName : null
    const entryErrors = violations.filter(issue => issue.clientKey === entry.clientKey)
    return (
      <article id={`planning-${entry.clientKey}`} key={entry.clientKey} className={styles.agendaRow}>
        <div className={styles.agendaTime}>
          {continuation ? 'Tiếp diễn' : shortTime(entry.plannedStartTime)}
          <span>{entry.endDayNumber === day.dayNumber ? `đến ${shortTime(entry.plannedEndTime)}` : `đến Ngày ${entry.endDayNumber} ${shortTime(entry.plannedEndTime)}`}</span>
        </div>
        <div className={styles.agendaBody}>
          <span className={styles.agendaKind}>
            {kindLabels[entry.kind]}
            {port && ' · ' + port}
            {entry.kind === 'SHORE_EXCURSION' && entry.destinationName && ' · ' + entry.destinationName}
            {entry.kind === 'SERVING_WINDOW' ? ' · Dữ liệu lịch sử · Chỉ xem' : ''}
          </span>
          <h3>{entry.title || kindLabels[entry.kind]}</h3>
          {continuation && entry.kind !== 'SERVING_WINDOW' && (
            <p className={styles.agendaMeta}>Từ Ngày {entry.startDayNumber} {shortTime(entry.plannedStartTime)} · Chỉnh sửa áp dụng cho toàn bộ mục.</p>
          )}
          {(entry.meetingPoint || entry.locationText || entry.displayLocation) && (
            <p className={styles.agendaMeta}>
              {[entry.meetingPoint ? `Tập trung: ${entry.meetingPoint}` : null, (entry.locationText || entry.displayLocation)?.trim() !== entry.meetingPoint?.trim() ? entry.locationText || entry.displayLocation : null]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
          {(entry.deckId || entry.cabinId) && (
            <p className={styles.agendaMeta}>{entry.referenceShipName ? `Tàu tham chiếu: ${entry.referenceShipName}` : 'Vị trí tham chiếu theo hoạt động nguồn'}</p>
          )}
          {entry.categoryName && <p className={styles.agendaMeta}>{entry.categoryName}</p>}
          {entry.notes && <p>{entry.notes}</p>}
          {entryErrors.map((issue, idx) => (
            <p key={`${entry.clientKey}:${issue.code}:${idx}`} className={styles.error} role="alert">{issue.message}</p>
          ))}
        </div>
        <div className={styles.actions}>
          <Button tone="text" disabled={busy} onClick={() => onEntry(entry.kind, entry)}>
            {editable && entry.kind === 'SHORE_EXCURSION' ? 'Chỉnh sửa' : 'Xem chi tiết'}
          </Button>
          {editable && entry.kind === 'SHORE_EXCURSION' && !continuation && (
            <Button tone="text" disabled={busy} onClick={() => onRemoveEntry(entry)}>
              Xóa mục
            </Button>
          )}
        </div>
      </article>
    )
  }

  function shoreTours(stop: Stop) {
    const tours = entries.filter(entry => entry.kind === 'SHORE_EXCURSION' && entry.stopClientKey === stop.clientKey)
    const hasDeadline = Boolean(stop.allAboardDayNumber && stop.allAboardTime)
    const hasPlannedDestination = Boolean(stop.destinationId || stop.visits?.length)
    const withinDeparture = stop.allAboardDayNumber != null && Boolean(stop.allAboardTime) &&
      (!stop.plannedDepartureTime || timeNumber(stop.allAboardDayNumber, stop.allAboardTime) <= timeNumber(stop.departureDayNumber, stop.plannedDepartureTime))
    const terminalBlocker = finalPortTourBlocker(stop)
    const showAllAboardSummary = Boolean(terminalBlocker && (stop.allAboardTime || tours.length > 0))
    const canAddTour = !terminalBlocker && stop.allAboardDayNumber != null && Boolean(stop.allAboardTime && stop.plannedArrivalTime) &&
      timeNumber(stop.allAboardDayNumber, stop.allAboardTime) > timeNumber(stop.arrivalDayNumber, stop.plannedArrivalTime) &&
      withinDeparture && hasPlannedDestination
    return <>
      {showAllAboardSummary && <p className={styles.muted}>Hạn trở lại tàu: {stop.allAboardDayNumber && stop.allAboardTime
        ? `Ngày ${stop.allAboardDayNumber} · ${shortTime(stop.allAboardTime)}`
        : 'Chưa đặt hạn trở lại'}. {stop.disembarkationDayNumber && stop.disembarkationStartTime
          ? `Bắt đầu trả khách: ngày ${stop.disembarkationDayNumber} · ${shortTime(stop.disembarkationStartTime)}.`
          : ''}</p>}
      {editable && (canAddTour
        ? <Button tone="secondary" size="compact" disabled={busy} onClick={() => onEntry('SHORE_EXCURSION', undefined, stop.clientKey)}>Thêm tour bờ</Button>
        : <p className={hasDeadline && !withinDeparture ? styles.error : styles.muted} role={hasDeadline && !withinDeparture ? 'alert' : undefined}>
            {terminalBlocker || (hasDeadline && !withinDeparture
              ? 'Hạn trở lại tàu đang vượt quá giờ kết thúc / giờ rời cảng. Hãy chỉnh lại hạn trở lại tàu.'
              : !hasDeadline
                ? 'Đặt hạn trở lại tàu và thêm Điểm tham quan để thêm tour bờ.'
                : !hasPlannedDestination
                  ? 'Thêm ít nhất một Điểm tham quan trong lần ghé cảng để thêm tour bờ.'
                  : 'Cần đủ thời gian từ lúc tàu đến đến hạn trở lại để thêm tour bờ.')}
          </p>)}
      {tours.map(agendaRow)}
    </>
  }

  const archivedEntries = entries.filter(entry => entry.kind !== 'SHORE_EXCURSION' || !stops.some(stop => stop.clientKey === entry.stopClientKey))

  return (
    <section className={`${styles.dayPane} ${styles.dayWorkspace}`} aria-labelledby={heading}>
      <header className={styles.dayHeader}>
        <h2 id={heading}>Ngày {day.dayNumber} · {day.title?.trim() && day.title.trim() !== `Ngày ${day.dayNumber}` ? day.title :
          isFirstDay && isLastDay ? 'Khởi hành và kết thúc' :
          isFirstDay ? legacyDeparture?.portName || day.departurePortName || 'Khởi hành' :
          isLastDay ? disembarkationStop?.portName || 'Cảng cuối' : daySummary?.place || `Lịch ngày ${day.dayNumber}`}</h2>
      </header>
      <div className={styles.dayContent}>
          {isFirstDay && (
            <section className={styles.boundaryFields}>
              <h3>Giờ và cảng khởi hành</h3>
              {(!editable || legacyDeparture) && <div className={styles.portSummary}>
                <strong>{legacyDeparture?.portName || day.departurePortName || 'Chưa chọn cảng'}</strong>
                <div><small>{!legacyDeparture&&departureWindow?.earliest&&departureWindow.latest?'Khung giờ khởi hành · giờ Việt Nam':'Khởi hành · giờ Việt Nam'}</small><b>{!legacyDeparture&&departureWindow?.earliest&&departureWindow.latest?departureWindowLabel({earliestDeparture:departureWindow.earliest,latestDeparture:departureWindow.latest}):shortTime(legacyDeparture?.plannedDepartureTime || day.plannedDepartureTime)}</b></div>
              </div>}
              {legacyDeparture ? <Button tone="secondary" size="compact" disabled={busy} onClick={() => onStop(legacyDeparture)}>{editable ? 'Chỉnh cảng và giờ khởi hành' : 'Xem chi tiết cảng khởi hành'}</Button> : editable && (
                <div className={styles.boundaryEditor}>
                <SourcePicker
                  id="planning-departure-port"
                  portLayout
                  label="Cảng khởi hành *"
                  placeholder="Chọn cảng khởi hành"
                  emptyMessage="Chưa có cảng phù hợp phạm vi chuyến."
                  value={day.departurePortId ?? ''}
                  selectedLabel={day.departurePortName ?? undefined}
                  options={departurePorts?.data ?? []}
                  loading={departurePorts?.loading ?? false}
                  loadError={departurePorts?.error ?? ''}
                  retry={() => departurePorts?.retry()}
                  readOnly={busy}
                  onBlur={() => {}}
                  error={fieldError('planning-departure-port')}
                  onChange={id =>
                    onDeparture?.({
                      departurePortId: id || null,
                      departurePortName: departurePorts?.data.find(port => port.id === id)?.name ?? null,
                    })
                  }
                />
              {!(departureWindow?.earliest && departureWindow?.latest) && (
                <div className={styles.timeGrid}>
                  <Field
                    htmlFor="planning-departure-time"
                    label="Giờ khởi hành *"
                    error={fieldError('planning-departure-time')}
                  >
                    <input
                      id="planning-departure-time"
                      type="time"
                      step="60"
                      required
                      aria-invalid={Boolean(fieldError('planning-departure-time'))}
                      value={day.plannedDepartureTime ?? ''}
                      disabled={busy}
                      onChange={event => onDeparture?.({ plannedDepartureTime: event.target.value || null })}
                    />
                  </Field>
                </div>
              )}
                </div>)}
            </section>
          )}

          {isLastDay && (
            <section className={styles.boundaryFields}>
              <h3>Cảng cuối và giờ kết thúc chuyến</h3>
              {!editEndingInline && <div className={styles.portSummary}>
                <strong>{disembarkationStop?.portName || 'Chưa chọn cảng'}</strong>
                <div><small>Giờ tàu cập cảng cuối</small><b>{disembarkationStop && disembarkationStop.arrivalDayNumber !== disembarkationStop.departureDayNumber ? `Ngày ${disembarkationStop.arrivalDayNumber} · ` : ''}{shortTime(disembarkationStop?.plannedArrivalTime)}</b></div>
                <div><small>Giờ kết thúc chuyến dự kiến</small><b>{shortTime(disembarkationStop?.plannedDepartureTime)}</b></div>
              </div>}
              {editEndingInline && <div className={styles.boundaryEditor}>
                <SourcePicker
                  portLayout
                  id="planning-disembarkation-port"
                  label="Cảng cuối *"
                  placeholder="Chọn cảng cuối"
                  emptyMessage="Chưa có cảng phù hợp phạm vi chuyến."
                  value={disembarkationStop?.portId ?? ''}
                  selectedLabel={disembarkationStop?.portName ?? undefined}
                  options={departurePorts?.data ?? []}
                  loading={departurePorts?.loading ?? false}
                  loadError={departurePorts?.error ?? ''}
                  retry={() => departurePorts?.retry()}
                  readOnly={busy}
                  onBlur={() => {}}
                  error={fieldError('planning-ending-port-info')}
                  onChange={id => onDisembarkation?.(id || null)}
                />
              {disembarkationStop && content.days.length > 1 && <div className={styles.actions}>
                {arrivalDayExpanded || disembarkationStop.arrivalDayNumber !== disembarkationStop.departureDayNumber || fieldError('planning-disembarkation-arrival-day') ?
                  <Field htmlFor="planning-disembarkation-arrival-day" label="Ngày tàu cập cảng cuối" error={fieldError('planning-disembarkation-arrival-day')}>
                    <select id="planning-disembarkation-arrival-day" value={disembarkationStop.arrivalDayNumber} disabled={busy}
                      aria-invalid={Boolean(fieldError('planning-disembarkation-arrival-day'))}
                      onChange={event => onDisembarkation?.(disembarkationStop.portId, { arrivalDayNumber: Number(event.target.value) })}>
                      {!content.days.some(item => item.dayNumber === disembarkationStop.arrivalDayNumber) && <option value={disembarkationStop.arrivalDayNumber} disabled>Ngày {disembarkationStop.arrivalDayNumber} · Cần kiểm tra</option>}
                      {content.days.filter(item => item.dayNumber <= disembarkationStop.departureDayNumber).map(item => <option key={item.key} value={item.dayNumber}>Ngày {item.dayNumber}</option>)}
                    </select>
                  </Field> : <Button tone="text" size="compact" disabled={busy} onClick={() => setArrivalDayExpanded(true)}>Cập cảng trước ngày kết thúc</Button>}
              </div>}
              <div className={styles.timeGrid}>
                <Field
                  htmlFor="planning-disembarkation-arrival"
                  label="Giờ tàu cập cảng cuối *"
                  error={fieldError('planning-disembarkation-arrival')}
                >
                  <input
                    id="planning-disembarkation-arrival"
                    type="time"
                    step="60"
                    required
                    aria-invalid={Boolean(fieldError('planning-disembarkation-arrival'))}
                    value={disembarkationStop?.plannedArrivalTime ?? ''}
                    disabled={busy || !disembarkationStop?.portId}
                    onChange={event =>
                      onDisembarkation?.(disembarkationStop?.portId ?? null, { plannedArrivalTime: event.target.value || null })
                    }
                  />
                </Field>
                <Field
                  htmlFor="planning-disembarkation-time"
                  label="Giờ kết thúc chuyến dự kiến *"
                  error={fieldError('planning-disembarkation-time')}
                >
                  <input
                    id="planning-disembarkation-time"
                    type="time"
                    step="60"
                    required
                    aria-invalid={Boolean(fieldError('planning-disembarkation-time'))}
                    value={disembarkationStop?.plannedDepartureTime ?? ''}
                    disabled={busy || !disembarkationStop?.portId}
                    onChange={event =>
                      onDisembarkation?.(disembarkationStop?.portId ?? null, { plannedDepartureTime: event.target.value || null })
                    }
                  />
                </Field>
              </div>
              </div>}
              {disembarkationStop && <div className={styles.timeGrid}>
                {editable ? <>
                  <Field htmlFor="planning-disembarkation-day" label="Ngày trả khách">
                    {disembarkationDays.length===0?<output id="planning-disembarkation-day">{disembarkationStop.disembarkationDayNumber ? `Ngày ${disembarkationStop.disembarkationDayNumber}` : 'Chưa xác định'} · Kiểm tra khung giờ trả khách</output>:disembarkationDays.length===1&&disembarkationStop.disembarkationDayNumber===disembarkationDays[0].dayNumber?<output id="planning-disembarkation-day">Ngày {disembarkationStop.disembarkationDayNumber}</output>:<select id="planning-disembarkation-day" disabled={busy} value={disembarkationStop.disembarkationDayNumber ?? ''}
                      onChange={e => onDisembarkation?.(disembarkationStop.portId, { disembarkationDayNumber: e.target.value ? Number(e.target.value) : null })}>
                      <option value="">Chọn ngày</option>
                      {disembarkationStop.disembarkationDayNumber!=null&&!disembarkationDays.some(d=>d.dayNumber===disembarkationStop.disembarkationDayNumber)&&<option value={disembarkationStop.disembarkationDayNumber} disabled>Ngày {disembarkationStop.disembarkationDayNumber} · Cần kiểm tra</option>}
                      {disembarkationDays.map(d => <option key={d.key} value={d.dayNumber}>Ngày {d.dayNumber}</option>)}
                    </select>}
                  </Field>
                  <Field htmlFor="planning-disembarkation-start" label="Bắt đầu trả khách *" error={disembarkationError('disembarkationStartTime')}>
                    <input id="planning-disembarkation-start" type="time" step="60" disabled={busy}
                      value={disembarkationStop.disembarkationStartTime ?? ''}
                      aria-invalid={Boolean(disembarkationError('disembarkationStartTime'))}
                      onBlur={touch('disembarkationStartTime')}
                      onChange={e => onDisembarkation?.(disembarkationStop.portId, { disembarkationStartTime: e.target.value || null })} />
                  </Field>
                  <Field htmlFor="planning-disembarkation-minutes" label="Thời lượng trả khách (phút) *" error={disembarkationError('disembarkationMinutes')}>
                    <input id="planning-disembarkation-minutes" type="number" min="1" step="1" disabled={busy}
                      value={disembarkationStop.disembarkationMinutes ?? ''}
                      aria-invalid={Boolean(disembarkationError('disembarkationMinutes'))}
                      onBlur={touch('disembarkationMinutes')}
                      onChange={e => onDisembarkation?.(disembarkationStop.portId, { disembarkationMinutes: e.target.value ? Number(e.target.value) : null })} />
                  </Field>
                </> : <div><small>Bắt đầu trả khách</small><p>{disembarkationStop.disembarkationDayNumber ? `Ngày ${disembarkationStop.disembarkationDayNumber} ` : ''}{shortTime(disembarkationStop.disembarkationStartTime)}</p></div>}
                <div><small>Kết thúc trả khách (tính từ thời lượng)</small><p>{disembarkationEndLabel(disembarkationStop)}</p></div>
              </div>}
              {Boolean(disembarkationStop?.visits?.length) && (
                <p className={styles.muted}>
                  Điểm tham quan: {disembarkationStop!.visits!.map(visit => visit.destinationName?.trim() || 'Điểm đến đã lưu').join(', ')}
                </p>
              )}
              {disembarkationStop && violations.filter(issue => issue.clientKey === disembarkationStop.clientKey && issue.field === 'allAboardTime').map((issue, idx) => (
                <p key={`${disembarkationStop.clientKey}:allAboard:${idx}`} className={styles.error} role="alert">{issue.message}</p>
              ))}
              {disembarkationStop && (() => {
                const terminalBlocked = Boolean(finalPortTourBlocker(disembarkationStop))
                const hasExistingTourSetup = Boolean(
                  disembarkationStop.allAboardTime
                  || disembarkationStop.visits?.length
                  || entries.some(entry => entry.kind === 'SHORE_EXCURSION' && entry.stopClientKey === disembarkationStop.clientKey),
                )
                return (
                  <div className={styles.actions}>
                    <Button
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={busy || (editEndingInline && (!disembarkationStop.plannedArrivalTime || !disembarkationStop.plannedDepartureTime))}
                      onClick={() => onStop(disembarkationStop, editEndingInline)}
                    >
                      {editEndingInline
                        ? (terminalBlocked && !hasExistingTourSetup ? 'Cách cập bến & xuống tàu' : 'Hạn trở lại, cập bến & điểm tham quan')
                        : editable ? 'Chỉnh cảng và giờ kết thúc' : 'Xem chi tiết cảng kết thúc'}
                    </Button>
                  </div>
                )
              })()}
              {disembarkationStop && shoreTours(disembarkationStop)}
            </section>
          )}
          {editable && <section className={styles.boundaryFields} aria-label="Cấu hình ngày">
          <h3>Cấu hình ngày</h3>
          <div className={styles.grid}>
            {(!isLastDay || !day.dayType || fieldError('planning-day-type')) && (
              <Field htmlFor="planning-day-type" label="Loại ngày" error={fieldError('planning-day-type')}>
                {isLastDay ? (
                  <input id="planning-day-type" readOnly aria-invalid={Boolean(fieldError('planning-day-type'))} value="Có cảng kết thúc" />
                ) : (
                  <select
                    id="planning-day-type"
                    aria-invalid={Boolean(fieldError('planning-day-type'))}
                    value={day.dayType ?? ''}
                    disabled={busy}
                    onChange={e => onType(e.target.value as Day['dayType'])}
                  >
                    <option value="">Chọn loại ngày</option>
                    <option value="SEA_DAY">Ngày trên biển</option>
                    <option value="PORT_DAY">Ghé cảng</option>
                  </select>
                )}
              </Field>
            )}

            <Field htmlFor="planning-day-title" label="Tiêu đề ngày (tùy chọn)" error={fieldError('planning-day-title')}>
              <input
                id="planning-day-title"
                aria-invalid={Boolean(fieldError('planning-day-title'))}
                value={day.title ?? ''}
                disabled={busy}
                maxLength={200}
                onChange={e => onTitle(e.target.value)}
              />
            </Field>
          </div>
          </section>}

      {(canConfigurePort || visits.length > 0) && (
          <section className={styles.boundaryFields} aria-label="Điểm ghé cảng trong ngày">
            <div className={styles.sectionTitle}>
              <h3 style={{ margin: 0 }}>{day.dayType === 'SEA_DAY' ? 'Di chuyển trên biển' : 'Điểm ghé cảng trong ngày'}</h3>
              {editable && canConfigurePort && (
                <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={() => onStop()}>
                  {isFirstDay || isLastDay ? '+ Thêm cảng trung gian' : '+ Thêm cảng ghé'}
                </Button>
              )}
            </div>
            {!visits.length ? (
              <p className={styles.muted}>Chưa có điểm ghé cảng trong ngày này.</p>
            ) : (
              <div className={styles.cards}>
                {visits.map(stop => {
                  const position = route.rows.find(row => row.key === stop.clientKey)?.position
                  const stopErrors = violations.filter(issue => issue.clientKey === stop.clientKey)
                  const metaParts = [
                    stop.timeZoneId === 'Asia/Ho_Chi_Minh' ? 'Giờ Việt Nam (UTC+7)' : (stop.timeZoneId ?? 'Múi giờ cảng cần đối chiếu'),
                    stop.callType === 'OVERNIGHT' ? 'Qua đêm' : stop.callType === 'LATE_NIGHT' ? 'Ghé ban đêm' : 'Thông thường',
                    stop.countryCode === 'VN' ? domesticRegionLabel(stop.domesticRegion) : null,
                    stop.isEmbarkation || stop.isDisembarkation ? stopRoleLabel(stop.isEmbarkation, stop.isDisembarkation) : null,
                    stop.arrivalDayNumber < day.dayNumber ? `Tiếp diễn từ Ngày ${stop.arrivalDayNumber}` : null,
                  ].filter(Boolean)
                  return (
                    <article
                      id={`planning-${stop.clientKey}`}
                      key={stop.clientKey}
                      className={styles.item}
                    >
                      <div className={styles.cardHead}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <h3>
                            {stop.stopOrder || position}. {stop.portName ?? 'Cảng'}
                          </h3>
                          <div className={styles.portTimingStrip}>
                            <span>
                              <small>Cập cảng</small>
                              <strong>Ngày {stop.arrivalDayNumber} · {shortTime(stop.plannedArrivalTime)}</strong>
                            </span>
                            {stop.allAboardTime && !stop.isDisembarkation && (
                              <span>
                                <small>Hạn lên tàu</small>
                                <strong>Ngày {stop.allAboardDayNumber} · {shortTime(stop.allAboardTime)}</strong>
                              </span>
                            )}
                            <span>
                              <small>Rời cảng</small>
                              <strong>Ngày {stop.departureDayNumber} · {shortTime(stop.plannedDepartureTime)}</strong>
                            </span>
                          </div>
                          <p className={styles.muted}>{metaParts.join(' · ')}</p>
                          {Boolean(stop.visits?.length) && (
                            <p className={styles.muted}>
                              Điểm tham quan: {stop.visits!.map(visit => visit.destinationName?.trim() || 'Điểm đến đã lưu').join(', ')}
                            </p>
                          )}
                          {stopErrors.map((issue, idx) => (
                            <p key={`${stop.clientKey}:${issue.code}:${idx}`} className={styles.error} role="alert">{issue.message}</p>
                          ))}
                        </div>
                        <div className={styles.actions}>
                          <Button tone="text" size="compact" disabled={busy} onClick={() => onStop(stop)}>
                            {editable ? 'Chỉnh sửa' : 'Xem chi tiết'}
                          </Button>
                          {editable && (
                            <Button tone="text" size="compact" disabled={busy} onClick={() => onRemoveStop(stop)}>
                              Xóa lần ghé
                            </Button>
                          )}
                        </div>
                      </div>
                      {shoreTours(stop)}
                    </article>
                  )
                })}
              </div>
            )}
          </section>
      )}
      {day.dayType === 'SEA_DAY' && !visits.length && <p className={styles.muted}>Ngày này tàu di chuyển trên biển, không ghé cảng.</p>}
      {legacyDeparture && shoreTours(legacyDeparture)}
      {archivedEntries.length > 0 && <details className={styles.dayEdit}><summary>Nội dung từ lịch trình cũ</summary>{archivedEntries.map(agendaRow)}</details>}
      </div>
    </section>
  )
}
