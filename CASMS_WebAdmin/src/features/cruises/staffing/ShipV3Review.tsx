import { useCallback, useId, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, ButtonLink, Field, Loading, Modal, Notice, Panel, useUnsavedFormGuard } from '@/shared/ui'
import { PreparationEvidence } from '../components/PreparationEvidence'
import { assignmentOptionBlockerCopy, placementGuidance, placementKey } from './ship-review'
import { staffingApi, staffingShipStatusLabels, staffingStatusLabel, type ReviewDetails, type StaffingRequest } from './staffing-api'
import { matchesV3Transition, nextPlacementOption, placedPos, placedService, readV3Review, sameAreas, shipV3Error,
  usablePlacement, verifyReviewScope, type PlanReadback, type ShipV3Action } from './ship-v3-review-model'
import styles from './ShipV3Review.module.css'

type AreaDraft = { ids: string[]; revision: number }
type PlacementDraft = { serviceId: string; optionKey: string }
type Recovery = { kind: 'plan'; checkpoint: PlanReadback; finish?: () => void } |
  { kind: 'transition'; before: StaffingRequest; action: ShipV3Action; acknowledged: boolean }
type Step = (before: StaffingRequest, label: string, match: PlanReadback['match'],
  write: () => Promise<ReviewDetails>, final?: boolean) => Promise<ReviewDetails>

export function ShipV3Review({ request, assigned, requestFresh, refreshKey = 0, initialServiceId, onLocations, onReload, onPlacementChanged }: {
  request: StaffingRequest
  assigned: boolean
  requestFresh: boolean
  refreshKey?: number
  initialServiceId?: string
  onLocations: () => void
  onReload: () => void
  onPlacementChanged?: () => void
}) {
  const access = useSessionAccess()
  const id = useId()
  const lock = useRef(false)
  const [areas, setAreas] = useState<AreaDraft | null>(null)
  const [posDraft, setPosDraft] = useState<Record<string, string>>({})
  const [placement, setPlacement] = useState<PlacementDraft | null>(initialServiceId ? { serviceId: initialServiceId, optionKey: '' } : null)
  const [decision, setDecision] = useState<{ action: ShipV3Action; revision: number } | null>(null)
  const action = decision?.action
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [insuranceStale, setInsuranceStale] = useState(false)
  const [recovery, setRecovery] = useState<Recovery | null>(null)
  const [observed, setObserved] = useState<StaffingRequest | null>(null)
  const [scopeRejected, setScopeRejected] = useState(false)
  const roleAllowed = access.has('CRUISE_PREPARATION_READ') && access.roles.includes('SHIP_MANAGER')
  const readDetails = roleAllowed && request.workflowVersion === 'V3' && request.status !== 'PENDING_FINANCE'
  const queryKey = `ship-v3:${request.cruiseId}:${request.id}`
  const review = useReadQuery(`${queryKey}:${refreshKey}:${readDetails}`, useCallback(signal =>
    readDetails ? readV3Review(request, signal) : Promise.resolve(null), [readDetails, request]), queryKey)
  const details = review.data
  const current = details?.request
  const status = observed && observed.revision >= (current?.revision ?? request.revision)
    ? observed.status : current?.status ?? request.status
  const mayWrite = assigned && roleAllowed && requestFresh && !scopeRejected && !review.stale &&
    status === 'PENDING_SHIP_REVIEW' && current?.status === 'PENDING_SHIP_REVIEW'
  const canWrite = mayWrite && !busy && !recovery
  const guard = useUnsavedFormGuard(Boolean(areas || Object.values(posDraft).some(Boolean) || placement?.optionKey || reason.trim()), busy)
  const activeIds = current?.activeAreaIds ?? []
  const selectedAreaIds = areas?.ids ?? activeIds
  const unavailableAreaCount = selectedAreaIds.filter(id => !details?.areas.some(area => area.areaId === id)).length
  const service = details?.plannedServices.find(item => item.serviceId === placement?.serviceId)
  const option = service?.assignmentOptions?.find(item => placementKey(item) === placement?.optionKey)
  const ready = details?.shipPlanReady === true && !review.stale
  const canCheck = canWrite && ready && !insuranceStale
  const decisionFresh = decision?.revision === current?.revision

  function openDecision(next: ShipV3Action) {
    if (current) setDecision({ action: next, revision: current.revision })
  }

  function reportError(cause: unknown) {
    setError(shipV3Error(cause))
    if (cause instanceof ApiError && cause.code === 'INSURANCE_PROGRAM_STALE') setInsuranceStale(true)
    if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) {
      setScopeRejected(true)
      onReload()
    } else review.retry()
  }

  function refreshReview() {
    setScopeRejected(false)
    setInsuranceStale(false)
    review.retry()
    onReload()
  }

  async function runPlan(work: (start: ReviewDetails, step: Step) => Promise<ReviewDetails>, afterSaved: () => void) {
    if (!canWrite || !details || lock.current) return
    lock.current = true
    setBusy(true); setError(''); setMessage('')
    const completed: string[] = []
    const progress: { last?: PlanReadback; final?: boolean } = {}
    const step: Step = async (before, label, match, write, final = true) => {
      if (before.status !== 'PENDING_SHIP_REVIEW') throw new ApiError('Yêu cầu đã chuyển bước. Tải lại phương án.', 409)
      progress.last = { before, label, match }
      progress.final = final
      const result = verifyReviewScope(await write(), before)
      if (result.request.revision !== before.revision + 1 || result.request.status !== before.status || !match(result)) {
        throw new ApiError('Chưa đối chiếu được kết quả do máy chủ trả về.', 502)
      }
      completed.push(label)
      return result
    }
    try {
      const result = await work(details, step)
      const latest = await readV3Review(result.request)
      const last = progress.last
      if (latest.request.revision !== result.request.revision || latest.request.status !== result.request.status || !last?.match(latest)) {
        throw new ApiError('Phương án đã thay đổi trong lúc đọc lại. Đối chiếu trước khi tiếp tục.', 502)
      }
      setMessage(completed.join(' · '))
      afterSaved()
      review.retry()
    } catch (cause) {
      const last = progress.last
      if (last && (mutationOutcomeUnknown(cause) || completed.length > 0 && cause instanceof ApiError && cause.status === 403)) {
        setRecovery({ kind: 'plan', checkpoint: last, finish: progress.final ? afterSaved : undefined })
      }
      if (completed.length) {
        setMessage(completed.join(' · '))
        onPlacementChanged?.()
      }
      reportError(cause)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  function savePlacement() {
    if (!details || !service || !option || !usablePlacement(details, option)) return
    const target = placementKey(option)
    const serviceId = service.serviceId
    void runPlan(async (initial, step) => {
      let working = initial
      const readOption = () => {
        const next = nextPlacementOption(working, serviceId, target)
        if (!next || !usablePlacement(working, next)) throw new ApiError('Vị trí này không còn đủ điều kiện. Kiểm tra lại các lựa chọn.', 409)
        return next
      }
      let next = readOption()
      const { areaId, areaName, terminalId, terminalName } = next
      if (next.availableActions.includes('OPEN_AREA')) {
        const ids = [...new Set([...(working.request.activeAreaIds ?? []), areaId])]
        working = await step(working.request, `Đã mở ${areaName}`, value => sameAreas(value, ids),
          () => staffingApi.saveShipPlan(working.request, ids, []), false)
        next = readOption()
      }
      if (next.availableActions.includes('ASSIGN_AREA_POS')) {
        working = await step(working.request, `Đã gắn ${terminalName}`, value => placedPos(value, areaId, terminalId),
          () => staffingApi.placePos(working.request, areaId, terminalId), false)
        next = readOption()
      }
      if (!next.availableActions.includes('ASSIGN_SERVICE')) throw new ApiError('Máy chủ chưa cho phép bố trí dịch vụ tại vị trí đã chọn.', 409)
      return step(working.request, `Đã bố trí ${service.name}`, value => placedService(value, serviceId, next),
        () => staffingApi.placeService(working.request, serviceId, areaId, terminalId))
    }, () => { setPlacement(null); onPlacementChanged?.() })
  }

  async function transition() {
    if (!current || !action || !canWrite || !decisionFresh || lock.current ||
        (action === 'SHIP_CHECKED' ? !canCheck : !reason.trim())) return
    const intent: Extract<Recovery, { kind: 'transition' }> = { kind: 'transition', before: current, action, acknowledged: false }
    lock.current = true
    setBusy(true); setError(''); setMessage('')
    try {
      const result = await staffingApi.transition(current, action, action === 'SHIP_RETURN_FINANCE' ? reason.trim() : undefined)
      if (!matchesV3Transition(result, current, action)) throw new ApiError('Phản hồi chuyển bước chưa khớp yêu cầu.', 502)
      intent.acknowledged = true
      const actual = await staffingApi.detail(current.id)
      if (!matchesV3Transition(actual, current, action)) throw new ApiError('Chưa xác minh được trạng thái mới của yêu cầu.', 502)
      setObserved(actual)
      setDecision(null); setReason(''); setInsuranceStale(false)
      setMessage(action === 'SHIP_CHECKED'
        ? 'Đã xác nhận phương án tàu. Chờ Quản lý lịch trình hoàn thiện hồ sơ.'
        : 'Đã trả phương án để Tài chính rà soát bảo hiểm.')
      onReload()
    } catch (cause) {
      if (intent.acknowledged || mutationOutcomeUnknown(cause)) {
        setRecovery(intent)
        setDecision(null)
        setError('Chưa đọc lại được trạng thái sau khi gửi. Đối chiếu yêu cầu hoặc tải lại hàng chờ trước khi tiếp tục.')
        onReload()
      } else {
        if (cause instanceof ApiError && cause.code === 'INSURANCE_PROGRAM_STALE') setDecision(null)
        reportError(cause)
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function reconcile() {
    if (!recovery || lock.current || !roleAllowed) return
    lock.current = true
    setBusy(true); setError('')
    try {
      if (recovery.kind === 'plan') {
        const { before, label, match } = recovery.checkpoint
        const latest = await readV3Review(before)
        const matches = latest.request.revision > before.revision && match(latest)
        setMessage(matches ? `Dữ liệu hiện hành đã ghi nhận kết quả: ${label}.`
          : 'Đã đọc lại phương án hiện hành. Kiểm tra các bước đã lưu trước khi tiếp tục.')
        if (matches) recovery.finish?.()
        review.retry()
      } else {
        const latest = await staffingApi.detail(recovery.before.id)
        if (latest.workflowVersion !== 'V3' || latest.cruiseId !== recovery.before.cruiseId ||
            latest.revision < recovery.before.revision) throw new ApiError('Chưa xác minh được yêu cầu hiện hành.', 502)
        setObserved(latest)
        if (recovery.acknowledged && matchesV3Transition(latest, recovery.before, recovery.action)) {
          setMessage(recovery.action === 'SHIP_CHECKED'
            ? 'Đã xác nhận phương án tàu. Chờ Quản lý lịch trình hoàn thiện hồ sơ.'
            : 'Đã trả phương án để Tài chính rà soát bảo hiểm.')
          setReason('')
        } else setMessage(`Trạng thái hiện hành theo máy chủ: ${staffingStatusLabel(latest)}.`)
        onReload()
      }
      setRecovery(null)
    } catch (cause) {
      setError(cause instanceof ApiError && [403, 404].includes(cause.status)
        ? 'Máy chủ hiện không cho đọc yêu cầu này. Kết quả lần gửi vẫn chưa được xác minh; hàng chờ đã được tải lại.'
        : shipV3Error(cause))
      onReload()
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return <section aria-label="Phương án vận hành tàu V3" className={styles.stack}>
    {guard.prompt}
    {message && <Notice title="Kết quả đối chiếu" tone="success" role="status">{message}</Notice>}
    {error && <Notice title="Cần kiểm tra phương án" tone="warning" role="alert">{error}</Notice>}
    {recovery && <Notice title="Chưa xác minh xong thao tác" tone="warning">
      <Button tone="secondary" size="compact" autoWidth onClick={() => void reconcile()} disabled={busy || !roleAllowed}>Đối chiếu với máy chủ</Button>
    </Notice>}
    {(review.loading || review.refreshing) && readDetails && <Loading label="Đang đọc phương án vận hành tàu…" />}
    {review.error && !recovery && <Notice title="Chưa đọc được phương án vận hành tàu" tone="warning">
      <p>{shipV3Error(review.error)}</p><Button tone="secondary" size="compact" autoWidth onClick={refreshReview}>Tải lại phương án</Button>
    </Notice>}
    {status === 'PENDING_FINANCE' && <Notice title="Chờ Tài chính rà soát bảo hiểm" tone="info">Phương án hiện ở chế độ chỉ đọc.</Notice>}
    {status === 'SHIP_REVIEWED' && <Notice title="Đã xác nhận phương án tàu" tone="success">Chờ Quản lý lịch trình hoàn thiện hồ sơ.</Notice>}
    {status === 'PLANNER_CONFIRMED' && <Notice title="Đang chờ Quản lý vận hành xét duyệt" tone="info">Quản lý lịch trình đã trình hồ sơ chuyến.</Notice>}
    {status === 'OPS_APPROVED' && <Notice title="Hồ sơ chuyến đã được duyệt" tone="info">Theo dõi trạng thái sẵn sàng và mở bán trong hồ sơ chuyến.</Notice>}
    {details && <div className={styles.stack}>
      <Panel title="Tàu và mô hình đang áp dụng">
        <dl className={styles.facts}>
          <div><dt>Tàu</dt><dd>{details.ship?.name ?? 'Chưa xác định tàu'}</dd></div>
          <div><dt>Tình trạng tàu</dt><dd>{details.ship ? staffingShipStatusLabels[details.ship.status] ?? 'Chưa xác định tình trạng' : 'Chưa có dữ liệu'}</dd></div>
          <div><dt>Mô hình 3D</dt><dd>{details.ship?.modelId ? 'Đã có mô hình áp dụng' : 'Chưa xác định mô hình áp dụng'}</dd></div>
        </dl>
        {details.ship?.modelId && <ButtonLink tone="secondary" size="compact" autoWidth
          to={`/ship-management/ship-models?ship=${encodeURIComponent(details.ship.shipId)}`}>Mở mô hình của tàu</ButtonLink>}
      </Panel>

      {status === 'PENDING_SHIP_REVIEW' && <PreparationEvidence cruiseId={request.cruiseId}
        sectionCode="TECHNICAL_NAUTICAL" refreshKey={refreshKey} onChanged={review.retry} />}

      <Panel title="Khu vực phục vụ">
        <fieldset disabled={!canWrite} className={styles.fields}>
          <legend>Chọn các khu vực sử dụng cho chuyến</legend>
          {details.areas.length === 0 && <p>Máy chủ chưa trả khu vực phục vụ đủ điều kiện.</p>}
          {details.areas.map(area => {
            const selected = selectedAreaIds.includes(area.areaId)
            return <label key={area.areaId} className={styles.areaChoice}>
              <input type="checkbox" checked={selected} onChange={event => {
                setAreas({ ids: event.target.checked ? [...new Set([...selectedAreaIds, area.areaId])] : selectedAreaIds.filter(value => value !== area.areaId),
                  revision: areas?.revision ?? details.request.revision })
              }} />
              <span>{area.name}</span>
            </label>
          })}
        </fieldset>
        {unavailableAreaCount > 0 && <Notice title={`Có ${unavailableAreaCount} khu vực ngoài mô hình hiện hành`} tone="warning">
          <Button tone="secondary" size="compact" autoWidth disabled={!canWrite}
            onClick={() => setAreas({ ids: selectedAreaIds.filter(id => details.areas.some(area => area.areaId === id)),
              revision: areas?.revision ?? details.request.revision })}>Bỏ khu vực không còn hợp lệ</Button>
        </Notice>}
        {areas && <div className={styles.actions}>
          {areas.revision !== details.request.revision && <p role="status">Phương án đã đổi phiên bản. Đối chiếu lựa chọn trước khi lưu.</p>}
          <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={() => setAreas(null)}>Bỏ lựa chọn chưa lưu</Button>
          {areas.revision !== details.request.revision
            ? <Button tone="secondary" size="compact" autoWidth disabled={!canWrite} onClick={() => setAreas({ ...areas, revision: details.request.revision })}>Dùng phiên bản hiện hành</Button>
            : <Button size="compact" autoWidth disabled={!canWrite || sameAreas(details, areas.ids) || areas.ids.some(id => !details.areas.some(area => area.areaId === id))}
              onClick={() => void runPlan((start, step) => step(start.request, 'Đã lưu các khu vực phục vụ', value => sameAreas(value, areas.ids),
                () => staffingApi.saveShipPlan(start.request, areas.ids, [])), () => setAreas(null))}>Lưu khu vực</Button>}
        </div>}
        {details.areas.filter(area => activeIds.includes(area.areaId)).map(area => {
          const selected = posDraft[area.areaId] ?? ''
          const posId = `${id}-pos-${area.areaId}`
          return <div className={styles.record} key={area.areaId}>
            <strong>{area.name}</strong>
            <span>POS hiện hành · {area.terminals.map(terminal => terminal.name).join(', ') || 'Chưa gắn POS'}</span>
            {area.eligibleTerminals.length === 0 && <p>Chưa có máy POS hợp lệ cho khu vực này.</p>}
            {mayWrite && area.eligibleTerminals.length > 0 && <div className={styles.actions}>
              <Field label="Máy POS đủ điều kiện" htmlFor={posId}><select id={posId} value={selected} disabled={!canWrite}
                onChange={event => setPosDraft({ ...posDraft, [area.areaId]: event.target.value })}>
                <option value="">Chọn máy POS</option>
                {area.eligibleTerminals.map(terminal => <option key={terminal.terminalId} value={terminal.terminalId}>{terminal.name}</option>)}
              </select></Field>
              <Button tone="secondary" size="compact" autoWidth disabled={!canWrite || !area.eligibleTerminals.some(terminal => terminal.terminalId === selected) || placedPos(details, area.areaId, selected)}
                onClick={() => void runPlan((start, step) => step(start.request, `Đã gắn POS cho ${area.name}`,
                  value => placedPos(value, area.areaId, selected), () => staffingApi.placePos(start.request, area.areaId, selected)),
                () => setPosDraft(previous => ({ ...previous, [area.areaId]: '' })))}>Gắn POS</Button>
            </div>}
          </div>
        })}
      </Panel>

      <Panel title="Bố trí dịch vụ">
        <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={onLocations}>Xem đề nghị bố trí từ ASM</Button>
        {details.plannedServices.length === 0 && <p>Chưa có dịch vụ cần bố trí trong phương án.</p>}
        {details.plannedServices.map(item => <div className={styles.record} key={item.serviceId}>
          <strong>{item.name}</strong>
          {item.proposal && <p>Boong đề xuất · {item.proposal.deckName}{item.proposal.note ? ` · ${item.proposal.note}` : ''}</p>}
          {item.placements.length === 0 ? <p>Chưa có vị trí phục vụ được ghi nhận.</p> : <ul>{item.placements.map(pair => {
            const area = details.areas.find(row => row.areaId === pair.areaId)
            const pos = area?.terminals.find(row => row.terminalId === pair.terminalId) ?? details.terminalOptions.find(row => row.terminalId === pair.terminalId)
            const eligible = item.eligiblePlacements?.some(row => placementKey(row) === placementKey(pair))
            return <li key={placementKey(pair)}>{area?.name ?? 'Khu vực chưa xác minh'} · {pos?.name ?? 'POS chưa xác minh'}{eligible === false ? ' · Cần rà soát vị trí' : ''}</li>
          })}</ul>}
          {item.placementBlocker && <p>{placementGuidance[item.placementBlocker] ?? 'Máy chủ chưa xác nhận điều kiện bố trí.'}</p>}
          {placement?.serviceId === item.serviceId ? <div className={styles.fields}>
            <Field htmlFor={`${id}-placement`} label="Khu vực và POS theo phương án máy chủ">
              <select id={`${id}-placement`} value={placement.optionKey} disabled={!canWrite}
                onChange={event => setPlacement({ serviceId: item.serviceId, optionKey: event.target.value })}>
                <option value="">Chọn vị trí</option>
                {(item.assignmentOptions ?? []).map(row => <option key={placementKey(row)} value={placementKey(row)} disabled={!usablePlacement(details, row)}>
                  {row.deckName} · {row.areaName} · {row.terminalName}
                </option>)}
              </select>
            </Field>
            {!(item.assignmentOptions ?? []).some(row => usablePlacement(details, row)) && <p>{item.configuredPlacements?.length
              ? 'Các vị trí đã cấu hình hiện chưa đủ điều kiện bố trí cho chuyến.'
              : 'Chưa có vị trí có thể bố trí theo cấu hình hiện hành.'}</p>}
            {option && option.blockers.length > 0 && <ul>{option.blockers.map(blocker =>
              <li key={blocker}>{assignmentOptionBlockerCopy[blocker] ?? 'Cần đối chiếu vị trí với máy chủ.'}</li>)}</ul>}
            <div className={styles.actions}>
              <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={() => setPlacement(null)}>Đóng lựa chọn</Button>
              <Button size="compact" autoWidth disabled={!canWrite || !option || !usablePlacement(details, option)} onClick={savePlacement}>Lưu bố trí dịch vụ</Button>
            </div>
          </div> : mayWrite && <Button tone="secondary" size="compact" autoWidth disabled={!canWrite || !!placement}
            onClick={() => setPlacement({ serviceId: item.serviceId, optionKey: '' })}>Bố trí dịch vụ</Button>}
        </div>)}
      </Panel>

      <Panel title="Kiểm tra và xác nhận">
        <h3>Hoạt động và tour đã chuẩn bị</h3>
        {details.activities.length ? <ul>{details.activities.map(item => <li key={`${item.kind}:${item.activityId}`}>{item.name}</li>)}</ul>
          : <p>Chưa có hoạt động hoặc tour trong phương án.</p>}
        {details.activities.some(item => item.kind === 'ONBOARD') &&
          <p>Chi tiết khu vực của từng hoạt động chưa có trong dữ liệu đọc. Khi cần điều chỉnh, phối hợp với Quản lý hoạt động và dịch vụ.</p>}
        <div className={styles.actions}>
          <Badge label={review.stale || details.shipPlanReady == null ? 'Chưa xác minh mức sẵn sàng' : ready ? 'Phương án sẵn sàng xác nhận' : 'Còn điều kiện vận hành cần xử lý'}
            tone={ready ? 'success' : 'warning'} />
        </div>
        {mayWrite && <div className={styles.actions}>
          <Button autoWidth disabled={!canCheck || !!areas || !!placement?.optionKey || Object.values(posDraft).some(Boolean)}
            onClick={() => openDecision('SHIP_CHECKED')}>Xác nhận phương án tàu</Button>
          <Button autoWidth tone="secondary" disabled={!canWrite} onClick={() => openDecision('SHIP_RETURN_FINANCE')}>Trả Tài chính</Button>
        </div>}
        {status === 'PENDING_SHIP_REVIEW' && !mayWrite && <p role="status">Cần xác minh phân công và phiên bản hiện hành trước khi chỉnh phương án.</p>}
      </Panel>
    </div>}
    {action && <Modal title={action === 'SHIP_CHECKED' ? 'Xác nhận phương án vận hành tàu' : 'Trả Tài chính rà soát bảo hiểm'}
      onClose={() => setDecision(null)} busy={busy} dirty={action === 'SHIP_RETURN_FINANCE' && !!reason.trim()} footer={<>
        <Button tone="secondary" disabled={busy} onClick={() => setDecision(null)} data-overlay-dismiss>Quay lại</Button>
        <Button busy={busy} disabled={!canWrite || !decisionFresh || (action === 'SHIP_CHECKED' ? !canCheck : !reason.trim())}
          onClick={() => void transition()}>Xác nhận</Button>
      </>}>
      {action === 'SHIP_CHECKED' ? <p>Máy chủ sẽ kiểm tra lại phương án và bảo hiểm. Sau khi xác nhận, Quản lý lịch trình tiếp tục hoàn thiện hồ sơ.</p> : <>
        <p><strong>Bộ phận tiếp nhận</strong> Tài chính</p>
        <p>Yêu cầu quay lại bước rà soát bảo hiểm. Các khu vực, POS và vị trí dịch vụ đã lưu vẫn được giữ.</p>
        <Field label="Lý do trả Tài chính" htmlFor={`${id}-return-reason`}>
          <textarea id={`${id}-return-reason`} value={reason} disabled={busy} required onChange={event => setReason(event.target.value)} />
        </Field>
      </>}
      {!decisionFresh && <Notice title="Phiên bản phương án đã thay đổi" tone="warning">Quay lại kiểm tra phương án mới trước khi xác nhận.</Notice>}
      {error && <Notice title="Chưa hoàn tất chuyển bước" tone="warning">{error}</Notice>}
    </Modal>}
  </section>
}
