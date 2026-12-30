import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import {
  Badge,
  Button,
  CleanCoreDateTimeInput,
  DataTable,
  Empty,
  Field,
  Modal,
  Notice,
  Panel,
  useUnsavedFormGuard,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { isIncompleteOrInvalidDateSentinel } from '@/shared/lib/clean-core-date-input'
import {
  commitItineraryMutation,
  formatDurationVi,
  formatFeasibilityIssueVi,
  formatPlanningSourceVi,
  formatSlackVi,
  formatVnDateTime,
  formatVndAmount,
  previewInsertStop,
  previewItineraryMutation,
  type CruiseDetail,
  type CruiseItineraryView,
  type CruiseOfferingView,
  type InsertStopOptionView,
  type InsertStopPreviewResponse,
  type ItineraryMutationRequest,
  type ItineraryPreviewResponse,
  type OfferingWindowView,
  type RouteLegView,
} from './planning-api'
import {
  deduplicateFeasibilityIssues,
  formatIctArrivalReference,
  formatStrictKnots,
  formatStrictMinutes,
  isEligiblePlanningPort,
  toIctDateTimeLocal,
  toIctOffsetTimestamp,
} from './draft-leg-preview-helpers'
import {
  computeInsertedStopDepartureIso,
  findMatchingConfirmedRouteLegs,
  formatAffectedEntityDetailVi,
  formatAffectedEntityTypeVi,
  formatImpactKindVi,
  formatVietnamDateTimeConfirmation,
  verifyCommittedItineraryMatchesSnapshot,
  type ItineraryCommitSnapshot,
} from './planning-integrity'
import type { PlanningPortOption } from './RouteLegsPage'
import styles from './PlanningWorkspace.module.css'

function feasibilityTone(status: string): 'success' | 'warning' | 'error' | 'neutral' {
  if (status === 'FEASIBLE') return 'success'
  if (status === 'BLOCKED') return 'error'
  if (status === 'WARNING') return 'warning'
  return 'neutral'
}

function feasibilityLabel(status: string): string {
  if (status === 'FEASIBLE') return 'Khả thi'
  if (status === 'BLOCKED') return 'Có cản trở'
  if (status === 'WARNING') return 'Cần lưu ý'
  return 'Chưa đủ dữ liệu'
}

export function StudioItineraryTab({
  cruise,
  itinerary,
  itineraryError = null,
  actorKey = 'cm',
  uncertainSnapshot = null,
  onSetUncertainSnapshot,
  onClearFeedback,
  onReloadItinerary,
  offerings = [],
  windows,
  ports,
  routeLegs,
  canEdit,
  canPlanActivities,
  onPlanStopActivities,
  onMutated,
}: {
  cruise: CruiseDetail
  itinerary: CruiseItineraryView | null
  itineraryError?: string | null
  actorKey?: string
  uncertainSnapshot?: ItineraryCommitSnapshot | null
  onSetUncertainSnapshot?: (snapshot: ItineraryCommitSnapshot | null) => void
  onClearFeedback?: () => void
  onReloadItinerary?: () => Promise<CruiseItineraryView | null> | void
  offerings?: readonly CruiseOfferingView[]
  windows: readonly OfferingWindowView[]
  ports: readonly PlanningPortOption[]
  routeLegs: readonly RouteLegView[]
  canEdit: boolean
  canPlanActivities: boolean
  onPlanStopActivities?: (stopId: string) => void
  onMutated: (feedback: string) => Promise<void>
}) {
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null)
  const [selectedLegId, setSelectedLegId] = useState<string | null>(null)
  const [showSchematic, setShowSchematic] = useState(false)

  // UXF-11: 3-step Insert-stop state (1: pick position/port -> 2: compare options -> 3: impact panel)
  const [openInsert, setOpenInsert] = useState(false)
  const [insertStep, setInsertStep] = useState<1 | 2>(1)
  const [afterStopId, setAfterStopId] = useState('')
  const [beforeStopId, setBeforeStopId] = useState('')
  const [candidatePortId, setCandidatePortId] = useState('')
  const [requestedStayMin, setRequestedStayMin] = useState('180')
  const [insertPortFeeVnd, setInsertPortFeeVnd] = useState('0')
  const [insertDisembarkPrepMin, setInsertDisembarkPrepMin] = useState('15')
  const [insertAllAboardBufMin, setInsertAllAboardBufMin] = useState('30')
  const [routeABId, setRouteABId] = useState('')
  const [routeBCId, setRouteBCId] = useState('')
  const [insertPreview, setInsertPreview] = useState<InsertStopPreviewResponse | null>(null)
  const [selectedInsertMode, setSelectedInsertMode] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)

  // Impact preview & commit state
  const [pendingCandidate, setPendingCandidate] = useState<ItineraryMutationRequest | null>(null)
  const [impactPreview, setImpactPreview] = useState<ItineraryPreviewResponse | null>(null)
  const [remapByWindowId, setRemapByWindowId] = useState<Record<string, string>>({})
  const [removeWindowIds, setRemoveWindowIds] = useState<readonly string[]>([])
  const [previewedWindowChoicesKey, setPreviewedWindowChoicesKey] = useState('')
  const [changeReason, setChangeReason] = useState('')
  const [commitError, setCommitError] = useState<string | null>(null)
  const [commitInfo, setCommitInfo] = useState<string | null>(null)
  const [localUncertain, setLocalUncertain] = useState<ItineraryCommitSnapshot | null>(null)
  const [verifyingSync, setVerifyingSync] = useState(false)
  const commitLockRef = useRef(false)
  const verifySeqRef = useRef(0)
  const previewHeadingRef = useRef<HTMLDivElement | null>(null)
  const timelineHeadingRef = useRef<HTMLDivElement | null>(null)

  const activeUncertain = uncertainSnapshot ?? localUncertain
  const commitUncertain = Boolean(activeUncertain)

  function updateUncertain(next: ItineraryCommitSnapshot | null) {
    setLocalUncertain(next)
    onSetUncertainSnapshot?.(next)
  }

  useEffect(() => {
    if (impactPreview && previewHeadingRef.current) {
      previewHeadingRef.current.focus()
    }
  }, [impactPreview])

  // U409/U412 + FE-PLAN-05: Direct stop time, shore window, and port fee adjustment modal (produces previewItineraryMutation -> commit)
  const [editStopId, setEditStopId] = useState<string | null>(null)
  const [editArrivalLocal, setEditArrivalLocal] = useState('')
  const [editDepartureLocal, setEditDepartureLocal] = useState('')
  const [editDisembarkLocal, setEditDisembarkLocal] = useState('')
  const [editAllAboardLocal, setEditAllAboardLocal] = useState('')
  const [editPortFeeVnd, setEditPortFeeVnd] = useState('0')
  const [editStopError, setEditStopError] = useState<string | null>(null)

  const isDirtyItinerary = Boolean(pendingCandidate || impactPreview || editStopId)
  const { prompt: unsavedPrompt } = useUnsavedFormGuard(isDirtyItinerary, busy)

  const location = useLocation()
  const navigate = useNavigate()
  const carriedState = (location.state as { returnTo?: string; pendingDraftStops?: readonly { seq: number; portId: string; arrivalAt: string; departureAt: string }[] } | null) ?? null
  const [carriedDraftStops, setCarriedDraftStops] = useState(carriedState?.pendingDraftStops ?? null)

  function clearCarriedDraftStops() {
    setCarriedDraftStops(null)
    if (carriedState?.pendingDraftStops) {
      const nextState = carriedState.returnTo ? { returnTo: carriedState.returnTo } : null
      navigate(`${location.pathname}${location.search}`, { replace: true, state: nextState })
    }
  }

  function buildWindowChoicesKey(remap: Record<string, string>, remove: readonly string[]): string {
    const cleanRemap = Object.entries(remap)
      .filter(([, stopId]) => Boolean(stopId))
      .sort(([a], [b]) => a.localeCompare(b))
    const cleanRemove = [...remove].sort()
    return JSON.stringify({ remap: cleanRemap, remove: cleanRemove })
  }

  const windowChoicesDirty = Boolean(
    impactPreview && buildWindowChoicesKey(remapByWindowId, removeWindowIds) !== previewedWindowChoicesKey,
  )

  const stops = itinerary?.stops ?? []
  const legs = itinerary?.legs ?? []
  const activeStop = stops.find(s => s.id === selectedStopId) ?? stops[0] ?? null
  const activeLeg = legs.find(l => l.id === selectedLegId) ?? null
  const eligiblePorts = ports.filter(isEligiblePlanningPort)
  const portById = new Map(ports.map(p => [p.id, p]))
  const offeringById = new Map(offerings.map(o => [o.id, o]))
  const stopById = new Map(stops.map(s => [s.id, s]))
  const portLabel = (portId: string, fallbackCode: string) => portById.get(portId)?.name ?? fallbackCode

  function openInsertStopModal(afterId?: string, beforeId?: string) {
    if (stops.length < 2) return
    const resolvedAfter = afterId ?? stops[0].id
    const afterIdx = stops.findIndex(s => s.id === resolvedAfter)
    const resolvedBefore = beforeId ?? stops[afterIdx >= 0 ? afterIdx + 1 : 1]?.id ?? stops[1].id
    setAfterStopId(resolvedAfter)
    setBeforeStopId(resolvedBefore)
    setCandidatePortId(eligiblePorts[0]?.id ?? ports[0]?.id ?? '')
    setRequestedStayMin('180')
    setInsertPortFeeVnd('0')
    setInsertDisembarkPrepMin('15')
    setInsertAllAboardBufMin('30')
    setRouteABId('')
    setRouteBCId('')
    setInsertPreview(null)
    setInsertStep(1)
    setModalError(null)
    setOpenInsert(true)
  }

  const effectiveCanEdit = canEdit && cruise.status === 'DRAFT'

  function isInsertOptionSelectable(opt: InsertStopOptionView): boolean {
    return opt.feasible && Boolean(opt.candidateEarliestArrivalAt)
  }

  async function handleInsertStopPreview(e: FormEvent) {
    e.preventDefault()
    if (!itinerary || busy || !effectiveCanEdit) return
    if (!afterStopId || !beforeStopId || !candidatePortId) {
      setModalError('Vui lòng chọn cặp điểm dừng liền kề và cảng muốn chèn.')
      return
    }
    const stayRaw = requestedStayMin.trim()
    const stayMin = /^\d+$/.test(stayRaw) ? Number(stayRaw) : Number.NaN
    if (!Number.isSafeInteger(stayMin) || stayMin < 15) {
      setModalError('Thời gian lưu cảng mong muốn phải là số nguyên từ 15 phút trở lên.')
      return
    }
    const feeRaw = insertPortFeeVnd.trim()
    if (feeRaw && (!/^\d+$/.test(feeRaw) || !Number.isSafeInteger(Number(feeRaw)))) {
      setModalError('Phí cảng dự kiến phải là số nguyên không âm (VND).')
      return
    }
    const candidatePort = portById.get(candidatePortId)
    const candidateSupportsShore = candidatePort?.shoreAccessConfirmed !== false
    if (candidateSupportsShore) {
      const disPrepRaw = insertDisembarkPrepMin.trim()
      const aaBufRaw = insertAllAboardBufMin.trim()
      const disPrep = disPrepRaw ? (/^\d+$/.test(disPrepRaw) ? Number(disPrepRaw) : Number.NaN) : null
      const aaBuf = aaBufRaw ? (/^\d+$/.test(aaBufRaw) ? Number(aaBufRaw) : Number.NaN) : null
      if ((disPrep !== null && (!Number.isSafeInteger(disPrep) || disPrep < 0)) || (aaBuf !== null && (!Number.isSafeInteger(aaBuf) || aaBuf < 0))) {
        setModalError('Thời gian chuẩn bị xuống bờ và đệm trở lại tàu phải là số nguyên không âm.')
        return
      }
      if ((disPrep ?? 0) + (aaBuf ?? 0) > stayMin) {
        setModalError(`Tổng thời gian chuẩn bị xuống bờ và đệm trở lại tàu vượt quá thời gian lưu cảng (${stayMin} phút).`)
        return
      }
    }
    setBusy(true)
    setModalError(null)
    try {
      const res = await previewInsertStop({
        cruiseId: cruise.id,
        revision: itinerary.revision,
        afterStopId,
        beforeStopId,
        candidatePortId,
        requestedStayMinutes: stayMin,
        routeABId: routeABId || null,
        routeBCId: routeBCId || null,
      })
      setInsertPreview(res)
      const firstSelectable = res.options.find(isInsertOptionSelectable)
      setSelectedInsertMode(firstSelectable?.mode ?? null)
      setInsertStep(2)
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.status === 409) {
        setModalError('Hải trình đã thay đổi phiên bản. Hệ thống đang tải lại hải trình mới nhất — vui lòng kiểm tra lại trước khi chèn.')
        void onReloadItinerary?.()
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể xem trước phương án chèn điểm dừng.')
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleBuildCandidateFromOption(option: InsertStopOptionView) {
    if (!itinerary || !insertPreview || busy || !effectiveCanEdit) return
    if (!isInsertOptionSelectable(option) || !option.candidateEarliestArrivalAt) {
      setModalError('Phương án này không khả thi hoặc chưa có mốc giờ đến hợp lệ từ máy chủ.')
      return
    }
    const afterIdx = stops.findIndex(s => s.id === insertPreview.afterStopId)
    if (afterIdx < 0) return

    const shiftMs = (option.downstreamShiftMinutes ?? 0) * 60_000
    const newStopArrival = option.candidateEarliestArrivalAt
    // FE-PLAN-05: Compute departure strictly from earliest arrival + requestedStayMinutes (never consume all slack via candidateLatestDepartureAt!)
    const newStopDeparture = computeInsertedStopDepartureIso(option)
    if (!newStopDeparture) {
      setModalError('Không xác định được mốc rời hợp lệ cho điểm dừng mới.')
      return
    }
    const newArrMs = Date.parse(newStopArrival)
    const newDepMs = Date.parse(newStopDeparture)
    const candPort = portById.get(insertPreview.candidatePortId)
    const candidateSupportsShore = candPort?.shoreAccessConfirmed !== false
    const disPrepMin = candidateSupportsShore && insertDisembarkPrepMin.trim() && /^\d+$/.test(insertDisembarkPrepMin.trim())
      ? Number(insertDisembarkPrepMin.trim())
      : null
    const aaBufMin = candidateSupportsShore && insertAllAboardBufMin.trim() && /^\d+$/.test(insertAllAboardBufMin.trim())
      ? Number(insertAllAboardBufMin.trim())
      : null
    const candidateDisembark = disPrepMin !== null && newArrMs + disPrepMin * 60_000 <= newDepMs
      ? new Date(newArrMs + disPrepMin * 60_000).toISOString()
      : null
    const candidateAllAboard = aaBufMin !== null && newDepMs - aaBufMin * 60_000 >= (candidateDisembark ? Date.parse(candidateDisembark) : newArrMs)
      ? new Date(newDepMs - aaBufMin * 60_000).toISOString()
      : null
    const parsedPortFee = insertPortFeeVnd.trim() && /^\d+$/.test(insertPortFeeVnd.trim())
      ? Number(insertPortFeeVnd.trim())
      : 0

    const nextStops = [
      ...stops.slice(0, afterIdx + 1).map((s, idx) => ({
        stopId: s.id,
        seq: idx + 1,
        portId: s.portId,
        arrivalAt: s.arrivalAt,
        earliestDisembarkAt: s.earliestDisembarkAt,
        allAboardDeadlineAt: s.allAboardDeadlineAt,
        departureAt: s.departureAt,
        shipPortFeeVnd: s.shipPortFeeVnd,
      })),
      {
        stopId: null,
        seq: afterIdx + 2,
        portId: insertPreview.candidatePortId,
        arrivalAt: newStopArrival,
        earliestDisembarkAt: candidateDisembark,
        allAboardDeadlineAt: candidateAllAboard,
        departureAt: newStopDeparture,
        shipPortFeeVnd: parsedPortFee,
      },
      ...stops.slice(afterIdx + 1).map((s, idx) => ({
        stopId: s.id,
        seq: afterIdx + 3 + idx,
        portId: s.portId,
        arrivalAt: new Date(new Date(s.arrivalAt).getTime() + shiftMs).toISOString(),
        earliestDisembarkAt: s.earliestDisembarkAt ? new Date(new Date(s.earliestDisembarkAt).getTime() + shiftMs).toISOString() : null,
        allAboardDeadlineAt: s.allAboardDeadlineAt ? new Date(new Date(s.allAboardDeadlineAt).getTime() + shiftMs).toISOString() : null,
        departureAt: new Date(new Date(s.departureAt).getTime() + shiftMs).toISOString(),
        shipPortFeeVnd: s.shipPortFeeVnd,
      })),
    ]

    const nextLegs = nextStops.slice(0, -1).map((_, idx) => {
      let rlId: string | null
      if (idx === afterIdx) rlId = routeABId || null
      else if (idx === afterIdx + 1) rlId = routeBCId || null
      else if (idx < afterIdx) rlId = legs[idx]?.routeLegVersionId ?? null
      else rlId = legs[idx - 1]?.routeLegVersionId ?? null
      return { seq: idx + 1, fromStopSeq: idx + 1, toStopSeq: idx + 2, routeLegVersionId: rlId }
    })

    const candidate: ItineraryMutationRequest = {
      revision: itinerary.revision,
      newDepartureAt: cruise.departureAt,
      newReturnAt: option.shiftedCruiseReturnAt ?? cruise.returnAt,
      stops: nextStops,
      legs: nextLegs,
      remapOfferingWindowToStopId: {},
      removeOfferingWindowIds: [],
      reason: changeReason || `Chèn điểm dừng theo phương án ${option.mode === 'SHIFT_DOWNSTREAM_SCHEDULE' ? 'dời lịch phía sau' : 'giữ nguyên lịch phía sau'}`,
    }

    setBusy(true)
    setModalError(null)
    setCommitError(null)
    try {
      const preview = await previewItineraryMutation({ cruiseId: cruise.id, body: candidate })
      setRemapByWindowId({})
      setRemoveWindowIds([])
      setPreviewedWindowChoicesKey(buildWindowChoicesKey({}, []))
      setPendingCandidate(candidate)
      setImpactPreview(preview)
      setOpenInsert(false)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể đánh giá tác động thay đổi hải trình.')
    } finally {
      setBusy(false)
    }
  }

  async function handleRePreviewCurrentCandidate() {
    if (!pendingCandidate || !itinerary || busy) return
    const cleanRemap: Record<string, string> = {}
    for (const [winId, stopId] of Object.entries(remapByWindowId)) {
      if (stopId) cleanRemap[winId] = stopId
    }
    const updated: ItineraryMutationRequest = {
      ...pendingCandidate,
      revision: itinerary.revision,
      remapOfferingWindowToStopId: cleanRemap,
      removeOfferingWindowIds: removeWindowIds,
      reason: changeReason || pendingCandidate.reason,
    }
    setBusy(true)
    setCommitError(null)
    try {
      const preview = await previewItineraryMutation({ cruiseId: cruise.id, body: updated })
      setPendingCandidate(updated)
      setImpactPreview(preview)
      setPreviewedWindowChoicesKey(buildWindowChoicesKey(cleanRemap, removeWindowIds))
    } catch (err) {
      setCommitError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật đánh giá tác động.')
    } finally {
      setBusy(false)
    }
  }

  async function handlePreviewCarriedDraftStops() {
    if (!itinerary || !carriedDraftStops || carriedDraftStops.length < 2 || busy || !effectiveCanEdit) return
    const usedMatchedStopIds = new Set<string>()
    const nextStops = carriedDraftStops.map((cs, idx) => {
      const positional = stops[idx]
      const matched = positional && positional.portId === cs.portId && !usedMatchedStopIds.has(positional.id)
        ? positional
        : stops.find(s => s.portId === cs.portId && !usedMatchedStopIds.has(s.id)) ?? null
      if (matched) usedMatchedStopIds.add(matched.id)
      let earliestDisembarkAt: string | null = null
      let allAboardDeadlineAt: string | null = null
      if (matched && matched.shoreAccessApplicable && matched.earliestDisembarkAt && matched.allAboardDeadlineAt) {
        const origArrMs = Date.parse(matched.arrivalAt)
        const origDepMs = Date.parse(matched.departureAt)
        const origDisMs = Date.parse(matched.earliestDisembarkAt)
        const origAaMs = Date.parse(matched.allAboardDeadlineAt)
        const newArrMs = Date.parse(cs.arrivalAt)
        const newDepMs = Date.parse(cs.departureAt)
        if (
          Number.isFinite(origArrMs) && Number.isFinite(origDepMs)
          && Number.isFinite(origDisMs) && Number.isFinite(origAaMs)
          && Number.isFinite(newArrMs) && Number.isFinite(newDepMs)
        ) {
          const prepMs = Math.max(0, origDisMs - origArrMs)
          const bufMs = Math.max(0, origDepMs - origAaMs)
          if (newArrMs + prepMs <= newDepMs - bufMs) {
            earliestDisembarkAt = new Date(newArrMs + prepMs).toISOString()
            allAboardDeadlineAt = new Date(newDepMs - bufMs).toISOString()
          }
        }
      }
      return {
        stopId: matched ? matched.id : null,
        seq: idx + 1,
        portId: cs.portId,
        arrivalAt: cs.arrivalAt,
        earliestDisembarkAt,
        allAboardDeadlineAt,
        departureAt: cs.departureAt,
        shipPortFeeVnd: matched ? matched.shipPortFeeVnd : 0,
      }
    })
    const nextLegs = nextStops.slice(0, -1).map((fromStop, idx) => {
      const toStop = nextStops[idx + 1]
      const preservedLeg = fromStop.stopId && toStop.stopId
        ? legs.find(
            l =>
              l.fromStopId === fromStop.stopId
              && l.toStopId === toStop.stopId
              && l.fromPortId === fromStop.portId
              && l.toPortId === toStop.portId,
          )
        : null
      return {
        seq: idx + 1,
        fromStopSeq: idx + 1,
        toStopSeq: idx + 2,
        routeLegVersionId: preservedLeg?.routeLegVersionId ?? null,
      }
    })
    const saleCloseMs = Date.parse(cruise.saleCloseAt)
    const firstArrMs = Date.parse(nextStops[0].arrivalAt)
    const origDepMs = Date.parse(cruise.departureAt)
    const safeNewDepartureAt =
      Number.isFinite(firstArrMs) && Number.isFinite(saleCloseMs) && firstArrMs < saleCloseMs
        ? (Number.isFinite(origDepMs) && origDepMs >= saleCloseMs ? cruise.departureAt : nextStops[0].arrivalAt)
        : nextStops[0].arrivalAt
    const candidate: ItineraryMutationRequest = {
      revision: itinerary.revision,
      newDepartureAt: safeNewDepartureAt,
      newReturnAt: nextStops[nextStops.length - 1].departureAt,
      stops: nextStops,
      legs: nextLegs,
      remapOfferingWindowToStopId: {},
      removeOfferingWindowIds: [],
      reason: 'Áp dụng giờ đến đã chọn khi khởi tạo chuyến',
    }
    setBusy(true)
    setCommitError(null)
    try {
      const preview = await previewItineraryMutation({ cruiseId: cruise.id, body: candidate })
      setRemapByWindowId({})
      setRemoveWindowIds([])
      setPreviewedWindowChoicesKey(buildWindowChoicesKey({}, []))
      setPendingCandidate(candidate)
      setImpactPreview(preview)
      clearCarriedDraftStops()
    } catch (err) {
      setCommitError(err instanceof CleanCoreApiError ? err.message : 'Không thể xem trước tác động cho giờ đến đã chọn.')
    } finally {
      setBusy(false)
    }
  }

  async function handleVerifyItinerarySync() {
    if (!onReloadItinerary || verifyingSync) return
    const seq = ++verifySeqRef.current
    const snap = activeUncertain
    setVerifyingSync(true)
    setCommitError(null)
    setCommitInfo(null)
    try {
      const canonical = await onReloadItinerary()
      if (seq !== verifySeqRef.current) return
      if (!snap) return
      if (!canonical || typeof canonical !== 'object' || !Array.isArray(canonical.stops)) {
        setCommitError('Chưa nhận được dữ liệu hải trình chính thức hợp lệ để đối chiếu. Vui lòng thử lại.')
        return
      }
      const outcome = verifyCommittedItineraryMatchesSnapshot(canonical, snap)
      if (outcome === 'confirmed') {
        updateUncertain(null)
        setPendingCandidate(null)
        setImpactPreview(null)
        setRemapByWindowId({})
        setRemoveWindowIds([])
        setCommitInfo('Đã đối chiếu dữ liệu chính thức: thay đổi hải trình đã được lưu.')
      } else if (outcome === 'not-applied') {
        updateUncertain(null)
        setCommitError('Dữ liệu chính thức chưa ghi nhận thay đổi vừa gửi. Vui lòng rà soát lại trước khi thực hiện thao tác mới.')
      } else if (outcome === 'diverged') {
        updateUncertain(null)
        setImpactPreview(null)
        setCommitError('Hải trình chính thức đã được cập nhật ở phiên khác với nội dung khác bản bạn gửi. Hãy đánh giá lại trước khi lưu.')
      } else {
        setCommitError('Dữ liệu trả về không khớp chuyến hiện tại. Chưa thể xác nhận kết quả lưu.')
      }
    } catch {
      if (seq !== verifySeqRef.current) return
      setCommitError('Chưa thể tải lại hải trình để xác minh do lỗi kết nối. Trạng thái lưu vẫn chưa được xác nhận — vui lòng thử lại.')
    } finally {
      if (seq === verifySeqRef.current) setVerifyingSync(false)
    }
  }

  async function handleCommitItinerary() {
    if (
      commitLockRef.current
      || !pendingCandidate
      || !impactPreview
      || impactPreview.overallStatus === 'BLOCKED'
      || windowChoicesDirty
      || !effectiveCanEdit
      || busy
      || commitUncertain
    ) {
      return
    }
    commitLockRef.current = true
    setBusy(true)
    setCommitError(null)
    setCommitInfo(null)
    onClearFeedback?.()
    const cleanRemap: Record<string, string> = {}
    for (const [winId, stopId] of Object.entries(remapByWindowId)) {
      if (stopId) cleanRemap[winId] = stopId
    }
    const effectiveCandidate: ItineraryMutationRequest = {
      ...pendingCandidate,
      removeOfferingWindowIds: removeWindowIds,
      remapOfferingWindowToStopId: cleanRemap,
      reason: changeReason.trim() || pendingCandidate.reason || 'Điều chỉnh hải trình',
    }
    const snapshot: ItineraryCommitSnapshot = {
      cruiseId: cruise.id,
      actorKey,
      submittedRevision: effectiveCandidate.revision,
      stops: effectiveCandidate.stops.map(s => ({
        portId: s.portId,
        arrivalAt: s.arrivalAt,
        departureAt: s.departureAt,
        earliestDisembarkAt: s.earliestDisembarkAt ?? null,
        allAboardDeadlineAt: s.allAboardDeadlineAt ?? null,
        shipPortFeeVnd: s.shipPortFeeVnd ?? 0,
      })),
    }
    let committed = false
    try {
      await commitItineraryMutation({ cruiseId: cruise.id, body: effectiveCandidate })
      committed = true
      updateUncertain(null)
      setPendingCandidate(null)
      setImpactPreview(null)
      setRemapByWindowId({})
      setRemoveWindowIds([])
      setChangeReason('')
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.status === 409) {
        setImpactPreview(null)
        setPendingCandidate(null)
        setCommitError('Kế hoạch đã được cập nhật ở phiên khác. Hãy tải lại và đánh giá thay đổi.')
        try {
          await onReloadItinerary?.()
        } catch {
          // Keep 409 error visible even if background refresh fails
        }
      } else if (err instanceof CleanCoreApiError && (err.kind === 'timeout' || err.kind === 'network')) {
        updateUncertain(snapshot)
        setCommitError('Chưa xác nhận được kết quả lưu hải trình do gián đoạn kết nối. Vui lòng tải lại hải trình để kiểm tra trước khi gửi lại.')
      } else {
        setCommitError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu thay đổi hải trình.')
      }
    }

    if (committed) {
      try {
        await onMutated('Đã lưu thay đổi hải trình và cập nhật đồng bộ chi phí cảng, đội ngũ và khung dịch vụ.')
      } catch {
        updateUncertain(snapshot)
        setCommitError('Đã ghi nhận lệnh lưu hải trình nhưng chưa tải lại được dữ liệu mới nhất. Vui lòng bấm "Tải lại hải trình để kiểm tra" (chỉ đọc lại, không gửi lại lệnh lưu).')
      }
    }
    commitLockRef.current = false
    setBusy(false)
  }

  async function handlePreviewStopTimeEdit(e: FormEvent) {
    e.preventDefault()
    if (!itinerary || !editStopId || busy || !effectiveCanEdit) return
    if (
      !editArrivalLocal
      || !editDepartureLocal
      || isIncompleteOrInvalidDateSentinel(editArrivalLocal)
      || isIncompleteOrInvalidDateSentinel(editDepartureLocal)
    ) {
      setEditStopError('Vui lòng nhập đầy đủ giờ đến và giờ rời hợp lệ theo giờ Việt Nam.')
      return
    }
    const arrIso = toIctOffsetTimestamp(editArrivalLocal)
    const depIso = toIctOffsetTimestamp(editDepartureLocal)
    if (!arrIso || !depIso) {
      setEditStopError('Vui lòng nhập đầy đủ giờ đến và giờ rời hợp lệ theo giờ Việt Nam.')
      return
    }
    const newArrMs = Date.parse(arrIso)
    const newDepMs = Date.parse(depIso)
    if (newDepMs < newArrMs) {
      setEditStopError('Giờ rời cảng phải sau hoặc bằng giờ đến cảng.')
      return
    }
    const targetStop = stops.find(s => s.id === editStopId) ?? null
    const targetSupportsShore = Boolean(targetStop?.shoreAccessApplicable)
    let explicitDisIso: string | null = null
    let explicitAaIso: string | null = null
    if (targetSupportsShore) {
      if (
        (editDisembarkLocal && isIncompleteOrInvalidDateSentinel(editDisembarkLocal))
        || (editAllAboardLocal && isIncompleteOrInvalidDateSentinel(editAllAboardLocal))
      ) {
        setEditStopError('Mốc giờ xuống bờ hoặc hạn trở lại tàu không hợp lệ theo giờ Việt Nam.')
        return
      }
      explicitDisIso = editDisembarkLocal ? toIctOffsetTimestamp(editDisembarkLocal) : null
      explicitAaIso = editAllAboardLocal ? toIctOffsetTimestamp(editAllAboardLocal) : null
      if ((editDisembarkLocal && !explicitDisIso) || (editAllAboardLocal && !explicitAaIso)) {
        setEditStopError('Mốc giờ xuống bờ hoặc hạn trở lại tàu không hợp lệ.')
        return
      }
      if (explicitDisIso && (Date.parse(explicitDisIso) < newArrMs || Date.parse(explicitDisIso) > newDepMs)) {
        setEditStopError('Giờ xuống bờ sớm nhất phải nằm trong khoảng [Giờ đến cảng, Giờ rời cảng].')
        return
      }
      if (explicitAaIso && (Date.parse(explicitAaIso) < newArrMs || Date.parse(explicitAaIso) > newDepMs)) {
        setEditStopError('Hạn trở lại tàu phải nằm trong khoảng [Giờ đến cảng, Giờ rời cảng].')
        return
      }
      if (explicitDisIso && explicitAaIso && Date.parse(explicitAaIso) < Date.parse(explicitDisIso)) {
        setEditStopError('Hạn trở lại tàu phải sau hoặc bằng giờ xuống bờ sớm nhất.')
        return
      }
    }
    const feeRaw = editPortFeeVnd.trim()
    const parsedFee = feeRaw === '' ? 0 : (/^\d+$/.test(feeRaw) ? Number(feeRaw) : Number.NaN)
    if (!Number.isSafeInteger(parsedFee) || parsedFee < 0) {
      setEditStopError('Phí cảng dự kiến phải là số nguyên không âm (VND).')
      return
    }
    const nextStops = stops.map(s => {
      if (s.id !== editStopId) {
        return {
          stopId: s.id,
          seq: s.seq,
          portId: s.portId,
          arrivalAt: s.arrivalAt,
          earliestDisembarkAt: s.shoreAccessApplicable ? s.earliestDisembarkAt : null,
          allAboardDeadlineAt: s.shoreAccessApplicable ? s.allAboardDeadlineAt : null,
          departureAt: s.departureAt,
          shipPortFeeVnd: s.shipPortFeeVnd,
        }
      }
      return {
        stopId: s.id,
        seq: s.seq,
        portId: s.portId,
        arrivalAt: arrIso,
        earliestDisembarkAt: targetSupportsShore ? explicitDisIso : null,
        allAboardDeadlineAt: targetSupportsShore ? explicitAaIso : null,
        departureAt: depIso,
        shipPortFeeVnd: parsedFee,
      }
    })
    const nextLegs = nextStops.slice(0, -1).map((fromStop, idx) => {
      const toStop = nextStops[idx + 1]
      const matchedLeg = legs.find(l => l.fromStopId === fromStop.stopId && l.toStopId === toStop.stopId)
      return {
        seq: idx + 1,
        fromStopSeq: idx + 1,
        toStopSeq: idx + 2,
        routeLegVersionId: matchedLeg?.routeLegVersionId ?? null,
      }
    })
    const editedFirstStop = editStopId === stops[0]?.id
    const editedLastStop = editStopId === stops[stops.length - 1]?.id
    const candidate: ItineraryMutationRequest = {
      revision: itinerary.revision,
      newDepartureAt: editedFirstStop ? (nextStops[0]?.arrivalAt ?? cruise.departureAt) : cruise.departureAt,
      newReturnAt: editedLastStop ? (nextStops[nextStops.length - 1]?.departureAt ?? cruise.returnAt) : cruise.returnAt,
      stops: nextStops,
      legs: nextLegs,
      remapOfferingWindowToStopId: {},
      removeOfferingWindowIds: [],
      reason: 'Điều chỉnh thời gian điểm dừng',
    }
    setBusy(true)
    setEditStopError(null)
    setCommitError(null)
    setCommitInfo(null)
    onClearFeedback?.()
    try {
      const preview = await previewItineraryMutation({ cruiseId: cruise.id, body: candidate })
      setRemapByWindowId({})
      setRemoveWindowIds([])
      setPreviewedWindowChoicesKey(buildWindowChoicesKey({}, []))
      setPendingCandidate(candidate)
      setImpactPreview(preview)
      setEditStopId(null)
    } catch (err) {
      setEditStopError(err instanceof CleanCoreApiError ? err.message : 'Không thể xem trước tác động điều chỉnh giờ.')
    } finally {
      setBusy(false)
    }
  }

  async function handlePreviewRemoveStop(targetStopId: string) {
    if (!itinerary || busy || !effectiveCanEdit || stops.length <= 2 || commitUncertain) return
    const targetStop = stops.find(s => s.id === targetStopId)
    if (!targetStop) return
    const remaining = stops.filter(s => s.id !== targetStopId)
    const nextStops = remaining.map((s, idx) => ({
      stopId: s.id,
      seq: idx + 1,
      portId: s.portId,
      arrivalAt: s.arrivalAt,
      earliestDisembarkAt: s.earliestDisembarkAt,
      allAboardDeadlineAt: s.allAboardDeadlineAt,
      departureAt: s.departureAt,
      shipPortFeeVnd: s.shipPortFeeVnd,
    }))
    const nextLegs = nextStops.slice(0, -1).map((fromStop, idx) => {
      const toStop = nextStops[idx + 1]
      const preserved = legs.find(l => l.fromStopId === fromStop.stopId && l.toStopId === toStop.stopId)
      return {
        seq: idx + 1,
        fromStopSeq: idx + 1,
        toStopSeq: idx + 2,
        routeLegVersionId: preserved?.routeLegVersionId ?? null,
      }
    })
    const candidate: ItineraryMutationRequest = {
      revision: itinerary.revision,
      newDepartureAt: nextStops[0]?.arrivalAt ?? cruise.departureAt,
      newReturnAt: nextStops[nextStops.length - 1]?.departureAt ?? cruise.returnAt,
      stops: nextStops,
      legs: nextLegs,
      remapOfferingWindowToStopId: {},
      removeOfferingWindowIds: [],
      reason: `Gỡ điểm dừng #${targetStop.seq} (${portLabel(targetStop.portId, targetStop.portCode)})`,
    }
    setBusy(true)
    setCommitError(null)
    setCommitInfo(null)
    onClearFeedback?.()
    try {
      const preview = await previewItineraryMutation({ cruiseId: cruise.id, body: candidate })
      setRemapByWindowId({})
      setRemoveWindowIds([])
      setPreviewedWindowChoicesKey(buildWindowChoicesKey({}, []))
      setPendingCandidate(candidate)
      setImpactPreview(preview)
    } catch (err) {
      setCommitError(err instanceof CleanCoreApiError ? err.message : 'Không thể xem trước tác động khi gỡ điểm dừng.')
    } finally {
      setBusy(false)
    }
  }

  if (!itinerary) {
    if (itineraryError) {
      return (
        <Panel title="Hải trình chuyến du thuyền">
          <Notice tone="error" title="Không thể tải dữ liệu hải trình">
            <div>{itineraryError}</div>
            {onReloadItinerary && (
              <div style={{ marginTop: 8 }}>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void onReloadItinerary()}>
                  Thử tải lại
                </Button>
              </div>
            )}
          </Notice>
        </Panel>
      )
    }
    return <Panel><Empty title="Chưa có dữ liệu hải trình cho chuyến du thuyền này" /></Panel>
  }

  return (
    <div className={styles.stack}>
      {unsavedPrompt}
      <div ref={timelineHeadingRef} tabIndex={-1} className={styles.actionRow}>
        <strong>Hải trình đang áp dụng</strong>
        <Badge label={`Hải trình: ${feasibilityLabel(itinerary.overallStatus)}`} tone={feasibilityTone(itinerary.overallStatus)} />
        <span className={styles.metaText}>
          {stops.length} điểm dừng · {legs.length} chặng di chuyển
        </span>
        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setShowSchematic(v => !v)}>
          {showSchematic ? 'Thu gọn sơ đồ' : 'Hiện sơ đồ tuyến'}
        </Button>
        {effectiveCanEdit && stops.length >= 2 && (
          <Button type="button" tone="primary" size="compact" autoWidth disabled={commitUncertain} onClick={() => { onClearFeedback?.(); openInsertStopModal() }}>
            Chèn điểm dừng
          </Button>
        )}
      </div>

      {commitInfo && !impactPreview && (
        <Notice tone="success" title="Đã xác minh hải trình">{commitInfo}</Notice>
      )}

      {(commitError || commitUncertain) && !impactPreview && (
        <Notice tone={commitUncertain ? 'warning' : 'error'} title={commitUncertain ? 'Chưa xác nhận được kết quả lưu hải trình' : 'Không thể lưu hải trình'}>
          <div>{commitError ?? 'Trạng thái lưu hải trình trước đó chưa được xác nhận. Vui lòng tải lại để đối chiếu dữ liệu chính thức trước khi thao tác tiếp.'}</div>
          {commitUncertain && onReloadItinerary && (
            <div style={{ marginTop: 8 }}>
              <Button type="button" tone="secondary" size="compact" autoWidth busy={verifyingSync} onClick={() => void handleVerifyItinerarySync()}>
                Tải lại hải trình để kiểm tra
              </Button>
            </div>
          )}
        </Notice>
      )}

      {effectiveCanEdit && carriedDraftStops && carriedDraftStops.length >= 2 && !impactPreview && (
        <Notice tone="info" title="Có giờ đến đã chọn từ bước tạo chuyến">
          <div className={styles.cardHeaderRow}>
            <span>
              Bạn đã điều chỉnh giờ cho {carriedDraftStops.length} điểm dừng khi tạo chuyến. Xem trước tác động để xác nhận và lưu vào bản nháp hải trình.
            </span>
            <div className={styles.actionRow}>
              <Button type="button" tone="secondary" size="compact" autoWidth disabled={busy} onClick={() => clearCarriedDraftStops()}>
                Bỏ qua
              </Button>
              <Button type="button" tone="primary" size="compact" autoWidth busy={busy} onClick={() => void handlePreviewCarriedDraftStops()}>
                Xem trước & áp dụng giờ đã chọn
              </Button>
            </div>
          </div>
        </Notice>
      )}

      {itinerary.issues.length > 0 && (
        <Notice tone={itinerary.overallStatus === 'BLOCKED' ? 'error' : 'warning'} title="Các vấn đề cần lưu ý trên hải trình">
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {itinerary.issues.map((iss, idx) => (
              <li key={`${iss.code}-${idx}`}>{formatFeasibilityIssueVi(iss)}</li>
            ))}
          </ul>
        </Notice>
      )}

      {/* UXF-C: Master-Detail with Timeline PRIMARY (Left) + Selected Stop/Leg Detail (Right) + Collapsible Schematic */}
      {showSchematic && (
        <div className={styles.schematicBox}>
          <div className={styles.cardHeaderRow}>
            <strong>Sơ đồ kết nối điểm dừng</strong>
            <Badge label="Sơ đồ lập kế hoạch" tone="neutral" />
          </div>
          <p className={styles.schematicDisclaimer}>
            Sơ đồ kết nối điểm dừng, không phải tuyến hàng hải. Thời gian di chuyển và độ khả thi do hệ thống tính từ chặng đã xác nhận.
          </p>
          {stops.length === 0 ? (
            <Empty title="Chưa có điểm dừng nào" />
          ) : (() => {
            const svgWidth = Math.max(600, stops.length * 140)
            const xPad = 80
            const xSpan = svgWidth - xPad * 2
            return (
            <svg
              className={styles.schematicSvg}
              style={{ height: 210 }}
              viewBox={`0 0 ${svgWidth} 210`}
              role="group"
              aria-label="Sơ đồ kết nối điểm dừng"
            >
              {stops.map((stop, idx) => {
                const x = stops.length === 1 ? svgWidth / 2 : xPad + (idx * xSpan) / (stops.length - 1)
                const y = idx % 2 === 0 ? 78 : 126
                const next = stops[idx + 1]
                const nextX = next ? xPad + ((idx + 1) * xSpan) / (stops.length - 1) : x
                const nextY = next ? ((idx + 1) % 2 === 0 ? 78 : 126) : y
                const isSelected = activeStop?.id === stop.id && !activeLeg
                const fullName = portLabel(stop.portId, stop.portCode)
                const displayName = fullName.length > 18 ? `${fullName.slice(0, 17)}…` : fullName
                return (
                  <g key={stop.id}>
                    {next && (
                      <line
                        x1={x}
                        y1={y}
                        x2={nextX}
                        y2={nextY}
                        stroke="var(--fg-2, #0e6b7a)"
                        strokeWidth={2.5}
                        strokeDasharray="6 4"
                      />
                    )}
                    <g
                      role="button"
                      tabIndex={0}
                      aria-label={`Chọn điểm dừng #${stop.seq} ${fullName} (${stop.portCode})`}
                      aria-pressed={isSelected}
                      style={{ cursor: 'pointer', outline: 'none' }}
                      onClick={() => { setSelectedStopId(stop.id); setSelectedLegId(null) }}
                      onKeyDown={e => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          setSelectedStopId(stop.id)
                          setSelectedLegId(null)
                        }
                      }}
                    >
                      <title>{`#${stop.seq} ${fullName} (${stop.portCode})`}</title>
                      <circle
                        cx={x}
                        cy={y}
                        r={isSelected ? 18 : 14}
                        fill={isSelected ? 'var(--fg-2, #0e6b7a)' : 'var(--surface, #ffffff)'}
                        stroke="var(--fg-2, #0e6b7a)"
                        strokeWidth={2.5}
                      />
                      <text
                        x={x}
                        y={y + 5}
                        textAnchor="middle"
                        fontSize="12"
                        fontWeight="700"
                        fill={isSelected ? 'var(--surface, #ffffff)' : 'var(--fg-2, #0e6b7a)'}
                      >
                        {stop.seq}
                      </text>
                      <text x={x} y={y + 32} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--fg, #0b2a4a)">
                        {displayName}
                      </text>
                      <text x={x} y={y + 46} textAnchor="middle" fontSize="10" fill="var(--muted, #506777)">
                        {stop.portCode}
                      </text>
                    </g>
                  </g>
                )
              })}
            </svg>
            )
          })()}
        </div>
      )}

      <div className={styles.itinerarySplit}>
        {/* Master (Left): Timeline as primary working surface */}
        <div className={styles.timelineList}>
          {stops.map((stop, idx) => {
            const outgoingLeg = legs.find(l => l.fromStopId === stop.id)
            const stopWinCount = windows.filter(w => w.cruisePortId === stop.id).length
            return (
              <div key={stop.id} className={styles.stack} style={{ gap: 8 }}>
                <button
                  type="button"
                  className={`${styles.timelineCard} ${activeStop?.id === stop.id && !activeLeg ? styles.timelineCardSelected : ''}`.trim()}
                  onClick={() => { setSelectedStopId(stop.id); setSelectedLegId(null) }}
                >
                  <div className={styles.cardHeaderRow}>
                    <span>
                      <strong>#{stop.seq} · {portLabel(stop.portId, stop.portCode)}</strong>{' '}
                      <span className={styles.metaText}>({stop.portCode})</span>
                    </span>
                    <Badge
                      label={stopWinCount > 0 ? `${stopWinCount} hoạt động đã bố trí` : 'Chưa bố trí tour'}
                      tone={stopWinCount > 0 ? 'success' : 'neutral'}
                    />
                  </div>
                  <div className={styles.metaText}>
                    {formatVnDateTime(stop.arrivalAt)} → {formatVnDateTime(stop.departureAt)} · Phí cảng: {formatVndAmount(stop.shipPortFeeVnd)}
                  </div>
                  <div className={styles.metaText}>
                    Lưu cảng: <strong>{formatDurationVi(stop.portStayMinutes)}</strong> · Quỹ tham quan trên bờ: <strong>{formatDurationVi(stop.shoreAvailableMinutes)}</strong>
                  </div>
                </button>

                {outgoingLeg && idx < stops.length - 1 && (() => {
                  const nextStop = stops[idx + 1]
                  return (
                    <div className={styles.stack} style={{ gap: 4 }}>
                      <button
                        type="button"
                        className={styles.legConnector}
                        style={{ border: activeLeg?.id === outgoingLeg.id ? '1px solid var(--fg-2, #0e6b7a)' : undefined, cursor: 'pointer', textAlign: 'left' }}
                        onClick={() => setSelectedLegId(outgoingLeg.id)}
                      >
                        <span>
                          <strong>{portLabel(outgoingLeg.fromPortId, outgoingLeg.fromPortCode)} → {portLabel(outgoingLeg.toPortId, outgoingLeg.toPortCode)}</strong> ·{' '}
                          Tối thiểu cần: <strong>{formatStrictMinutes(outgoingLeg.minimumTravelMinutes)}</strong> ·{' '}
                          Phân bổ: {formatStrictMinutes(outgoingLeg.allocatedSailingMinutes)} ({outgoingLeg.slackMinutes !== null ? formatSlackVi(outgoingLeg.slackMinutes) : '—'})
                        </span>
                        <Badge label={feasibilityLabel(outgoingLeg.status)} tone={feasibilityTone(outgoingLeg.status)} />
                      </button>
                      {effectiveCanEdit && nextStop && (
                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            aria-label={`Chèn điểm dừng giữa điểm #${stop.seq} và #${nextStop.seq}`}
                            onClick={() => openInsertStopModal(stop.id, nextStop.id)}
                          >
                            + Chèn điểm dừng
                          </Button>
                        </div>
                      )}
                    </div>
                  )
                })()}
              </div>
            )
          })}
        </div>

        {/* Detail (Right): Selected Stop or Leg Detail Panel with direct contextual action */}
        <div className={styles.schematicBox}>
          {activeLeg ? (
            <div className={styles.stack} style={{ gap: 10 }}>
              <div className={styles.cardHeaderRow}>
                <strong>
                  Chặng #{activeLeg.seq}: {portLabel(activeLeg.fromPortId, activeLeg.fromPortCode)} → {portLabel(activeLeg.toPortId, activeLeg.toPortCode)}
                </strong>
                <Badge label={feasibilityLabel(activeLeg.status)} tone={feasibilityTone(activeLeg.status)} />
              </div>
              <div className={styles.metaText}>
                Khởi hành: <strong>{formatVnDateTime(activeLeg.plannedDepartureAt)}</strong> · Dự kiến đến: <strong>{formatVnDateTime(activeLeg.plannedArrivalAt)}</strong>
              </div>
              <div className={styles.metaText}>
                Giờ đến sớm nhất: <strong>{formatIctArrivalReference(activeLeg.earliestArrivalAt, activeLeg.plannedDepartureAt)}</strong> ·{' '}
                Giờ đề xuất: <strong>{formatIctArrivalReference(activeLeg.recommendedArrivalAt, activeLeg.plannedDepartureAt)}</strong>
              </div>
              <div className={styles.metaText}>
                Thời gian tối thiểu: <strong>{formatStrictMinutes(activeLeg.minimumTravelMinutes)}</strong> ·{' '}
                Quỹ thời gian phân bổ: <strong>{formatStrictMinutes(activeLeg.allocatedSailingMinutes)}</strong> ·{' '}
                Chênh lệch: <strong>{activeLeg.slackMinutes !== null ? formatSlackVi(activeLeg.slackMinutes) : 'Chưa có dữ liệu'}</strong>
              </div>
              <div className={styles.metaText}>
                Thời gian di chuyển đã xác nhận: <strong>{formatStrictMinutes(activeLeg.confirmedDurationMinutesSnapshot)}</strong> ·{' '}
                Dự phòng bắt buộc: <strong>{formatStrictMinutes(activeLeg.mandatoryBufferMinutes)}</strong> ·{' '}
                Dự phòng bổ sung: <strong>{formatStrictMinutes(activeLeg.optionalReserveMinutes)}</strong>
              </div>
              <div className={styles.metaText}>
                Khoảng cách: <strong>{activeLeg.confirmedDistanceNauticalMiles !== null ? `${activeLeg.confirmedDistanceNauticalMiles} hải lý` : 'Chưa có dữ liệu'}</strong> ·{' '}
                Tốc độ tối đa: <strong>{formatStrictKnots(activeLeg.vesselMaxSpeedKnots)}</strong> ·{' '}
                Tốc độ hành trình: <strong>{formatStrictKnots(activeLeg.vesselCruisingSpeedKnots)}</strong> ·{' '}
                Tốc độ TB yêu cầu: <strong>{formatStrictKnots(activeLeg.requiredAverageSpeedKnots)}</strong>
              </div>
              {(activeLeg.cruisingSpeedSource || activeLeg.provenanceSnapshot) && (
                <div className={styles.metaText}>
                  Nguồn dữ liệu: <strong>{formatPlanningSourceVi(activeLeg.provenanceSnapshot || activeLeg.cruisingSpeedSource).label}</strong>
                </div>
              )}
              {activeLeg.issues.length > 0 && (
                <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: '0.82rem' }}>
                  {deduplicateFeasibilityIssues(activeLeg.issues).map((iss, idx) => (
                    <li key={`${iss.code}-${idx}`}>{formatFeasibilityIssueVi(iss)}</li>
                  ))}
                </ul>
              )}
            </div>
          ) : activeStop ? (
            <div className={styles.stack} style={{ gap: 10 }}>
              <div className={styles.cardHeaderRow}>
                <strong>Điểm dừng #{activeStop.seq}: {portLabel(activeStop.portId, activeStop.portCode)}</strong>
                <Badge
                  label={activeStop.shoreAccessApplicable ? 'Có tiếp cận bờ' : 'Không lên bờ'}
                  tone={activeStop.shoreAccessApplicable ? 'success' : 'neutral'}
                />
              </div>
              <div className={styles.metaText}>Mã cảng: {activeStop.portCode} · Phí cảng dự kiến: <strong>{formatVndAmount(activeStop.shipPortFeeVnd)}</strong></div>
              <div className={styles.kpiGrid}>
                <div className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Đến cảng → Rời cảng</span>
                  <span className={styles.metaText}>{formatVnDateTime(activeStop.arrivalAt)} → {formatVnDateTime(activeStop.departureAt)}</span>
                  <span className={styles.kpiValue}>{formatDurationVi(activeStop.portStayMinutes)}</span>
                </div>
                <div className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Xuống bờ → Hạn trở lại tàu</span>
                  <span className={styles.metaText}>{formatVnDateTime(activeStop.earliestDisembarkAt)} → {formatVnDateTime(activeStop.allAboardDeadlineAt)}</span>
                  <span className={styles.kpiValue}>{formatDurationVi(activeStop.shoreAvailableMinutes)}</span>
                </div>
              </div>
              <div className={styles.metaText}>
                Hoạt động đã gắn với điểm dừng này: <strong>{windows.filter(w => w.cruisePortId === activeStop.id).length} khung phục vụ</strong>
              </div>
              <div className={styles.actionRow}>
                {effectiveCanEdit && (
                  <>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={busy || commitUncertain}
                      onClick={() => {
                        setEditStopId(activeStop.id)
                        setEditArrivalLocal(toIctDateTimeLocal(activeStop.arrivalAt))
                        setEditDepartureLocal(toIctDateTimeLocal(activeStop.departureAt))
                        setEditDisembarkLocal(activeStop.shoreAccessApplicable ? toIctDateTimeLocal(activeStop.earliestDisembarkAt) : '')
                        setEditAllAboardLocal(activeStop.shoreAccessApplicable ? toIctDateTimeLocal(activeStop.allAboardDeadlineAt) : '')
                        setEditPortFeeVnd(String(activeStop.shipPortFeeVnd ?? 0))
                        setEditStopError(null)
                      }}
                    >
                      Điều chỉnh giờ & điểm dừng
                    </Button>
                    {stops.length > 2 && (
                      <Button
                        type="button"
                        tone="danger"
                        size="compact"
                        autoWidth
                        disabled={busy || commitUncertain}
                        onClick={() => void handlePreviewRemoveStop(activeStop.id)}
                      >
                        Gỡ điểm dừng
                      </Button>
                    )}
                  </>
                )}
                {canPlanActivities && activeStop.shoreAccessApplicable && onPlanStopActivities && (
                  <Button
                    type="button"
                    tone="primary"
                    size="compact"
                    autoWidth
                    aria-label={`Bố trí hoạt động tại ${portLabel(activeStop.portId, activeStop.portCode)}`}
                    onClick={() => onPlanStopActivities(activeStop.id)}
                  >
                    Bố trí hoạt động
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <Empty title="Chọn một điểm dừng hoặc chặng trên lộ trình hải trình để xem chi tiết" />
          )}
        </div>
      </div>

      {/* Impact Preview & Explicit KEEP / REMAP / REMOVE Panel */}
      {impactPreview && pendingCandidate && (
        <Panel
          title="Thay đổi chưa lưu (xem trước tác động hải trình)"
          actions={
            <div className={styles.actionRow}>
              <Button
                type="button"
                tone="text"
                size="compact"
                autoWidth
                onClick={() => timelineHeadingRef.current?.focus()}
              >
                ↑ Quay lại hải trình
              </Button>
              <Button
                type="button"
                tone="secondary"
                size="compact"
                autoWidth
                disabled={busy || commitUncertain}
                onClick={() => {
                  setImpactPreview(null)
                  setPendingCandidate(null)
                  setRemapByWindowId({})
                  setRemoveWindowIds([])
                  setChangeReason('')
                  timelineHeadingRef.current?.focus()
                }}
              >
                Hủy thay đổi
              </Button>
              <Button type="button" tone="secondary" size="compact" autoWidth disabled={busy || commitUncertain} onClick={() => void handleRePreviewCurrentCandidate()}>
                Đánh giá lại
              </Button>
              <Button
                type="button"
                tone="primary"
                size="compact"
                autoWidth
                busy={busy}
                disabled={impactPreview.overallStatus === 'BLOCKED' || windowChoicesDirty || commitUncertain}
                onClick={() => void handleCommitItinerary()}
              >
                Lưu hải trình
              </Button>
            </div>
          }
        >
          <div className={styles.stack}>
            <div ref={previewHeadingRef} tabIndex={-1} className={styles.metaText}>
              <strong>Thay đổi chưa lưu:</strong> Đang xem trước tác động so với hải trình đang áp dụng. Bấm <em>Lưu hải trình</em> để ghi nhận chính thức.
            </div>
            {(commitError || commitUncertain) && (
              <Notice tone={commitUncertain ? 'warning' : 'error'} title={commitUncertain ? 'Chưa xác nhận được kết quả lưu hải trình' : 'Không thể lưu hải trình'}>
                <div>{commitError ?? 'Chưa xác nhận được kết quả lưu hải trình. Vui lòng tải lại để đối chiếu dữ liệu chính thức.'}</div>
                {commitUncertain && onReloadItinerary && (
                  <div style={{ marginTop: 8 }}>
                    <Button type="button" tone="secondary" size="compact" autoWidth busy={verifyingSync} onClick={() => void handleVerifyItinerarySync()}>
                      Tải lại hải trình để kiểm tra
                    </Button>
                  </div>
                )}
              </Notice>
            )}
            {impactPreview.issues.length > 0 && (
              <Notice
                tone={impactPreview.overallStatus === 'BLOCKED' ? 'error' : 'warning'}
                title={
                  impactPreview.overallStatus === 'BLOCKED'
                    ? `Hải trình dự kiến không khả thi (${impactPreview.issues.length} điểm chặn)`
                    : `Lưu ý khi điều chỉnh hải trình (${impactPreview.issues.length})`
                }
              >
                <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                  {impactPreview.issues.map((iss, idx) => (
                    <li key={`${iss.code}-${idx}`}>{formatFeasibilityIssueVi(iss)}</li>
                  ))}
                </ul>
              </Notice>
            )}

            <div className={styles.kpiGrid}>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Phí cảng trước → sau</span>
                <span className={styles.kpiValue}>
                  {formatVndAmount(impactPreview.beforePortFeeVnd)} → {formatVndAmount(impactPreview.afterPortFeeVnd)}
                </span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Số ngày tính công đội ngũ</span>
                <span className={styles.kpiValue}>
                  {impactPreview.beforeBillableDays} → {impactPreview.afterBillableDays} ngày
                </span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Chênh lệch chi phí đội ngũ</span>
                <span className={styles.kpiValue}>{formatVndAmount(impactPreview.teamCostDeltaVnd)}</span>
              </div>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Đánh giá thời tiết cần xem lại</span>
                <span className={styles.kpiValue}>{impactPreview.weatherReviewsInvalidated} mục</span>
              </div>
            </div>

            {windowChoicesDirty && (
              <Notice tone="info" title="Lựa chọn xử lý khung phục vụ vừa thay đổi">
                Vui lòng bấm <strong>Đánh giá lại</strong> để hệ thống xác minh lại tác động trước khi lưu hải trình.
              </Notice>
            )}

            {impactPreview.affectedEntities.length > 0 && (
              <DataTable label="Hoạt động bị ảnh hưởng" headers={['Nhóm đối tượng', 'Loại tác động', 'Chi tiết']}>
                {impactPreview.affectedEntities.map((ae, idx) => (
                  <tr key={`${ae.entityType}-${idx}`}>
                    <td className={styles.nowrap}><strong>{formatAffectedEntityTypeVi(ae.entityType)}</strong></td>
                    <td className={styles.nowrap}>{formatImpactKindVi(ae.impactKind)}</td>
                    <td>{formatAffectedEntityDetailVi(ae.detail)}</td>
                  </tr>
                ))}
              </DataTable>
            )}

            {windows.length > 0 && (() => {
              const affectedEntityIdSet = new Set(
                impactPreview.affectedEntities
                  .map(ae => ae.entityId)
                  .filter((id): id is string => Boolean(id)),
              )
              const remainingStopIds = new Set(
                pendingCandidate.stops
                  .map(s => s.stopId)
                  .filter((id): id is string => Boolean(id)),
              )
              const eligibleRemapStops = (impactPreview.candidateStops.length > 0 ? impactPreview.candidateStops : stops)
                .filter(s => Boolean(s.id) && s.shoreAccessApplicable)
              return (
              <div className={styles.stack}>
                <strong>Xử lý tường minh các khung phục vụ hiện có (Giữ nguyên / Gán điểm dừng / Gỡ bỏ)</strong>
                <DataTable label="Xử lý khung phục vụ khi đổi hải trình" headers={['Dịch vụ & khung phục vụ', 'Điểm dừng hiện tại', 'Hành động', 'Điểm dừng gán mới (nếu chuyển)']}>
                  {windows.map(w => {
                    const isRemoved = removeWindowIds.includes(w.id)
                    const mappedStop = remapByWindowId[w.id] ?? ''
                    const offName = offeringById.get(w.cruiseOfferingId)?.offeringName ?? 'Dịch vụ chương trình'
                    const curStop = w.cruisePortId ? stopById.get(w.cruisePortId) ?? null : null
                    const canRemapWindow = Boolean(w.cruisePortId) && eligibleRemapStops.length > 0
                    const isOrphanedOrAffected =
                      affectedEntityIdSet.has(w.id)
                      || Boolean(w.cruisePortId && !remainingStopIds.has(w.cruisePortId))
                    return (
                      <tr key={w.id}>
                        <td>
                          <div className={styles.actionRow} style={{ gap: 6, flexWrap: 'wrap' }}>
                            <strong>{offName}</strong>
                            {isOrphanedOrAffected && <Badge label="Bị ảnh hưởng" tone="warning" />}
                          </div>
                          <div className={styles.metaText}>{formatVnDateTime(w.startsAt)} → {formatVnDateTime(w.endsAt)}</div>
                        </td>
                        <td className={styles.nowrap}>
                          {curStop ? `#${curStop.seq} ${portLabel(curStop.portId, curStop.portCode)}` : 'Trên tàu'}
                        </td>
                        <td className={styles.nowrap}>
                          <select
                            aria-label={`Hành động khung #${w.seq} — ${offName}`}
                            value={isRemoved ? 'REMOVE' : mappedStop && canRemapWindow ? 'REMAP' : 'KEEP'}
                            onChange={e => {
                              const mode = e.target.value
                              if (mode === 'REMOVE') {
                                setRemoveWindowIds(prev => (prev.includes(w.id) ? prev : [...prev, w.id]))
                                setRemapByWindowId(prev => { const next = { ...prev }; delete next[w.id]; return next })
                              } else if (mode === 'REMAP' && canRemapWindow && eligibleRemapStops[0]?.id) {
                                const firstTargetId = eligibleRemapStops[0].id
                                setRemoveWindowIds(prev => prev.filter(id => id !== w.id))
                                setRemapByWindowId(prev => ({ ...prev, [w.id]: firstTargetId }))
                              } else {
                                setRemoveWindowIds(prev => prev.filter(id => id !== w.id))
                                setRemapByWindowId(prev => { const next = { ...prev }; delete next[w.id]; return next })
                              }
                            }}
                          >
                            <option value="KEEP">Giữ nguyên</option>
                            {canRemapWindow && <option value="REMAP">Gán sang điểm dừng khác (không đổi giờ)</option>}
                            <option value="REMOVE">Gỡ bỏ khung phục vụ</option>
                          </select>
                        </td>
                        <td>
                          {mappedStop && canRemapWindow ? (
                            <select
                              aria-label={`Chọn điểm dừng cho khung #${w.seq} — ${offName}`}
                              value={mappedStop}
                              onChange={e => {
                                const nextTarget = e.target.value
                                if (!nextTarget) {
                                  setRemapByWindowId(prev => { const next = { ...prev }; delete next[w.id]; return next })
                                } else {
                                  setRemapByWindowId(prev => ({ ...prev, [w.id]: nextTarget }))
                                }
                              }}
                            >
                              {eligibleRemapStops.map(s => (
                                <option key={s.id} value={s.id}>#{s.seq} {portLabel(s.portId, s.portCode)}</option>
                              ))}
                            </select>
                          ) : '—'}
                        </td>
                      </tr>
                    )
                  })}
                </DataTable>
              </div>
              )
            })()}

            <Field
              htmlFor="itin-reason"
              label="Lý do điều chỉnh hải trình"
              hint={`${changeReason.length} / 1.000 ký tự`}
            >
              <input id="itin-reason" type="text" maxLength={1000} value={changeReason} onChange={e => setChangeReason(e.target.value)} />
            </Field>
          </div>
        </Panel>
      )}

      {/* UXF-11 & TASK 03: Progressive 3-Step Insert-Stop Modal (selectable comparison cards + single Xem ảnh hưởng CTA) */}
      {editStopId && (() => {
        const targetStop = stops.find(s => s.id === editStopId)
        if (!targetStop) return null
        const affectedWinCount = windows.filter(w => w.cruisePortId === targetStop.id).length
        const editStopDirty =
          editArrivalLocal !== toIctDateTimeLocal(targetStop.arrivalAt)
          || editDepartureLocal !== toIctDateTimeLocal(targetStop.departureAt)
          || (targetStop.shoreAccessApplicable && editDisembarkLocal !== toIctDateTimeLocal(targetStop.earliestDisembarkAt))
          || (targetStop.shoreAccessApplicable && editAllAboardLocal !== toIctDateTimeLocal(targetStop.allAboardDeadlineAt))
          || editPortFeeVnd !== String(targetStop.shipPortFeeVnd ?? 0)
        return (
          <Modal
            title={`Điều chỉnh giờ điểm dừng #${targetStop.seq} — ${portLabel(targetStop.portId, targetStop.portCode)}`}
            onClose={() => { if (!busy) setEditStopId(null) }}
            busy={busy}
            dirty={editStopDirty}
            footer={
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setEditStopId(null)}>Hủy</Button>
                <Button type="submit" form="cc-edit-stop-time-form" tone="primary" autoWidth busy={busy}>Xem trước tác động</Button>
              </div>
            }
          >
            <form id="cc-edit-stop-time-form" className={styles.formStack} onSubmit={handlePreviewStopTimeEdit} noValidate>
              {editStopError && <Notice tone="error" title="Chưa thể xem trước điều chỉnh">{editStopError}</Notice>}
              {affectedWinCount > 0 && (
                <Notice tone="warning" title="Điểm dừng có hoạt động phụ thuộc">
                  Điểm dừng này đang gắn <strong>{affectedWinCount} khung phục vụ</strong>. Hệ thống sẽ không tự xóa hoạt động; bạn sẽ xem trước tác động trước khi lưu.
                </Notice>
              )}
              <div className={styles.formGrid}>
                <Field
                  htmlFor="edit-stop-arrival"
                  label="Giờ đến cảng *"
                  hint={formatVietnamDateTimeConfirmation(editArrivalLocal) ?? 'Giờ Việt Nam (24h).'}
                  error={isIncompleteOrInvalidDateSentinel(editArrivalLocal) ? 'Giờ đến cảng chưa hợp lệ (dd/MM/yyyy HH:mm).' : undefined}
                >
                  <CleanCoreDateTimeInput id="edit-stop-arrival" emitSentinels value={editArrivalLocal} onChangeLocal={setEditArrivalLocal} disabled={busy} />
                </Field>
                <Field
                  htmlFor="edit-stop-departure"
                  label="Giờ rời cảng *"
                  hint={formatVietnamDateTimeConfirmation(editDepartureLocal) ?? 'Giờ Việt Nam (24h).'}
                  error={isIncompleteOrInvalidDateSentinel(editDepartureLocal) ? 'Giờ rời cảng chưa hợp lệ (dd/MM/yyyy HH:mm).' : undefined}
                >
                  <CleanCoreDateTimeInput id="edit-stop-departure" emitSentinels value={editDepartureLocal} onChangeLocal={setEditDepartureLocal} disabled={busy} />
                </Field>
              </div>
              {targetStop.shoreAccessApplicable && (
                <div className={styles.formGrid}>
                  <Field
                    htmlFor="edit-stop-disembark"
                    label="Giờ xuống bờ sớm nhất"
                    hint={formatVietnamDateTimeConfirmation(editDisembarkLocal) ?? 'Nằm trong khoảng giờ đến → rời cảng.'}
                    error={isIncompleteOrInvalidDateSentinel(editDisembarkLocal) ? 'Giờ xuống bờ chưa hợp lệ (dd/MM/yyyy HH:mm).' : undefined}
                  >
                    <CleanCoreDateTimeInput id="edit-stop-disembark" emitSentinels value={editDisembarkLocal} onChangeLocal={setEditDisembarkLocal} disabled={busy} />
                  </Field>
                  <Field
                    htmlFor="edit-stop-allaboard"
                    label="Hạn trở lại tàu"
                    hint={formatVietnamDateTimeConfirmation(editAllAboardLocal) ?? 'Sau giờ xuống bờ và trước giờ rời cảng.'}
                    error={isIncompleteOrInvalidDateSentinel(editAllAboardLocal) ? 'Hạn trở lại tàu chưa hợp lệ (dd/MM/yyyy HH:mm).' : undefined}
                  >
                    <CleanCoreDateTimeInput id="edit-stop-allaboard" emitSentinels value={editAllAboardLocal} onChangeLocal={setEditAllAboardLocal} disabled={busy} />
                  </Field>
                </div>
              )}
              <Field
                htmlFor="edit-stop-fee"
                label="Phí cảng dự kiến (VND)"
                hint={
                  editPortFeeVnd.trim() && /^\d+$/.test(editPortFeeVnd.trim())
                    ? `Hiển thị: ${formatVndAmount(Number(editPortFeeVnd.trim()))}`
                    : 'Nhập số nguyên không âm (VND).'
                }
              >
                <input id="edit-stop-fee" type="number" min={0} value={editPortFeeVnd} onChange={e => setEditPortFeeVnd(e.target.value)} disabled={busy} />
              </Field>
            </form>
          </Modal>
        )
      })()}

      {openInsert && (() => {
        const afterIdx = stops.findIndex(s => s.id === afterStopId)
        const afterStop = afterIdx >= 0 ? stops[afterIdx] : stops[0]
        const adjacentBeforeStop = afterIdx >= 0 ? stops[afterIdx + 1] : stops[1]
        const beforeStop = adjacentBeforeStop ?? stops.find(s => s.id === beforeStopId) ?? stops[1]
        const candPort = portById.get(candidatePortId)
        const candSupportsShore = candPort?.shoreAccessConfirmed !== false
        const afterName = afterStop ? portLabel(afterStop.portId, afterStop.portCode) : 'Điểm dừng trước'
        const beforeName = beforeStop ? portLabel(beforeStop.portId, beforeStop.portCode) : 'Điểm dừng sau'
        const candName = candPort ? candPort.name : 'Điểm dừng mới'
        const matchingABLegs = afterStop && candidatePortId
          ? findMatchingConfirmedRouteLegs(routeLegs, afterStop.portId, candidatePortId)
          : []
        const matchingBCLegs = beforeStop && candidatePortId
          ? findMatchingConfirmedRouteLegs(routeLegs, candidatePortId, beforeStop.portId)
          : []
        const selectablePorts = eligiblePorts.length > 0 ? eligiblePorts : ports
        const previewMatchesInput =
          Boolean(insertPreview)
          && insertPreview?.afterStopId === afterStopId
          && insertPreview?.beforeStopId === (beforeStop?.id ?? beforeStopId)
          && insertPreview?.candidatePortId === candidatePortId
        const selectedOption = previewMatchesInput && insertPreview
          ? insertPreview.options.find(o => o.mode === selectedInsertMode) ?? null
          : null
        const insertDirty =
          insertStep === 2
          || Boolean(insertPreview)
          || requestedStayMin !== '180'
          || insertPortFeeVnd !== '0'
          || insertDisembarkPrepMin !== '15'
          || insertAllAboardBufMin !== '30'
          || Boolean(routeABId)
          || Boolean(routeBCId)

        return (
          <Modal
            title="Chèn điểm dừng mới vào hải trình"
            onClose={() => { if (!busy) setOpenInsert(false) }}
            busy={busy}
            dirty={insertDirty}
            large
            footer={
              <div className={styles.modalFooter}>
                {insertStep === 2 ? (
                  <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setInsertStep(1)}>
                    Quay lại chọn vị trí
                  </Button>
                ) : (
                  <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => setOpenInsert(false)}>
                    Hủy
                  </Button>
                )}
                {insertStep === 1 && (
                  <Button type="submit" form="cc-insert-stop-form" tone="primary" autoWidth busy={busy}>
                    So sánh hai phương án
                  </Button>
                )}
                {insertStep === 2 && (
                  <Button
                    type="button"
                    tone="primary"
                    autoWidth
                    busy={busy}
                    disabled={!selectedOption || !isInsertOptionSelectable(selectedOption)}
                    onClick={() => { if (selectedOption && isInsertOptionSelectable(selectedOption)) void handleBuildCandidateFromOption(selectedOption) }}
                  >
                    Xem ảnh hưởng
                  </Button>
                )}
              </div>
            }
          >
            <div className={styles.stack}>
              <div className={styles.stepperRow}>
                <span className={`${styles.stepperPill} ${insertStep === 1 ? styles.stepperPillActive : ''}`}>
                  1. Chọn vị trí & điểm dừng
                </span>
                <span className={`${styles.stepperPill} ${insertStep === 2 ? styles.stepperPillActive : ''}`}>
                  2. So sánh giữ lịch / dời lịch
                </span>
                <span className={styles.stepperPill}>
                  3. Đánh giá tác động & lưu
                </span>
              </div>

              {modalError && <Notice tone="error" title="Không thể xem trước">{modalError}</Notice>}

              {insertStep === 1 && (
                <form id="cc-insert-stop-form" className={styles.formStack} onSubmit={handleInsertStopPreview} noValidate>
                  <div className={styles.formGrid}>
                    <Field htmlFor="ins-after" label="Chèn sau điểm dừng *">
                      <select
                        id="ins-after"
                        disabled={busy}
                        value={afterStopId}
                        onChange={e => {
                          const nextAfterId = e.target.value
                          setAfterStopId(nextAfterId)
                          setRouteABId('')
                          setRouteBCId('')
                          setInsertPreview(null)
                          const idx = stops.findIndex(s => s.id === nextAfterId)
                          if (idx >= 0 && stops[idx + 1]) {
                            setBeforeStopId(stops[idx + 1].id)
                          }
                        }}
                      >
                        {stops.slice(0, -1).map(s => (
                          <option key={s.id} value={s.id}>#{s.seq} {portLabel(s.portId, s.portCode)} ({s.portCode})</option>
                        ))}
                      </select>
                    </Field>
                    <Field htmlFor="ins-before" label="Trước điểm dừng liền kề *">
                      <select
                        id="ins-before"
                        value={beforeStop?.id ?? ''}
                        disabled
                        aria-label="Điểm dừng liền kề phía sau"
                      >
                        {beforeStop && (
                          <option value={beforeStop.id}>#{beforeStop.seq} {portLabel(beforeStop.portId, beforeStop.portCode)} ({beforeStop.portCode})</option>
                        )}
                      </select>
                    </Field>
                  </div>
                  <div className={styles.formGrid}>
                    <Field htmlFor="ins-port" label="Cảng / điểm dừng mới *">
                      <select
                        id="ins-port"
                        disabled={busy}
                        value={candidatePortId}
                        onChange={e => {
                          setCandidatePortId(e.target.value)
                          setRouteABId('')
                          setRouteBCId('')
                          setInsertPreview(null)
                        }}
                      >
                        {selectablePorts.map(p => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
                      </select>
                    </Field>
                    <Field htmlFor="ins-stay" label="Thời gian lưu cảng mong muốn (phút) *">
                      <input
                        id="ins-stay"
                        type="number"
                        min={15}
                        disabled={busy}
                        value={requestedStayMin}
                        onChange={e => { setRequestedStayMin(e.target.value); setInsertPreview(null) }}
                      />
                    </Field>
                  </div>
                  <div className={styles.formGrid}>
                    <Field
                      htmlFor="ins-fee"
                      label="Phí cảng dự kiến (VND)"
                      hint={
                        insertPortFeeVnd.trim() && /^\d+$/.test(insertPortFeeVnd.trim())
                          ? `Hiển thị: ${formatVndAmount(Number(insertPortFeeVnd.trim()))}`
                          : 'Nhập số nguyên không âm (VND).'
                      }
                    >
                      <input
                        id="ins-fee"
                        type="number"
                        min={0}
                        disabled={busy}
                        value={insertPortFeeVnd}
                        onChange={e => setInsertPortFeeVnd(e.target.value)}
                      />
                    </Field>
                    <Field
                      htmlFor="ins-dis-prep"
                      label="Chuẩn bị xuống bờ (phút)"
                      hint={candSupportsShore ? 'Để trống nếu không mở xuống bờ' : 'Cảng này chưa xác nhận tiếp cận bờ — không mở cửa sổ xuống bờ.'}
                    >
                      <input
                        id="ins-dis-prep"
                        type="number"
                        min={0}
                        disabled={!candSupportsShore || busy}
                        value={candSupportsShore ? insertDisembarkPrepMin : ''}
                        onChange={e => setInsertDisembarkPrepMin(e.target.value)}
                      />
                    </Field>
                    <Field
                      htmlFor="ins-aa-buf"
                      label="Đệm trở lại tàu (phút)"
                      hint={candSupportsShore ? 'Tính trước giờ rời cảng' : 'Cảng này chưa xác nhận tiếp cận bờ — không mở cửa sổ xuống bờ.'}
                    >
                      <input
                        id="ins-aa-buf"
                        type="number"
                        min={0}
                        disabled={!candSupportsShore || busy}
                        value={candSupportsShore ? insertAllAboardBufMin : ''}
                        onChange={e => setInsertAllAboardBufMin(e.target.value)}
                      />
                    </Field>
                  </div>
                  <div className={styles.formGrid}>
                    <Field htmlFor="ins-ab" label={`Chặng ${afterName} → ${candName} (tùy chọn)`}>
                      <select
                        id="ins-ab"
                        disabled={busy}
                        value={matchingABLegs.some(rl => rl.id === routeABId) ? routeABId : ''}
                        onChange={e => { setRouteABId(e.target.value); setInsertPreview(null) }}
                      >
                        <option value="">Tự khớp chặng đang áp dụng ({matchingABLegs.length} chặng khớp)</option>
                        {matchingABLegs.map(rl => (
                          <option key={rl.id} value={rl.id}>
                            {portLabel(rl.originPortId, rl.originPortCode)} → {portLabel(rl.destinationPortId, rl.destinationPortCode)} (v{rl.version} · {formatDurationVi(rl.requiredSailingMinutes)})
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field htmlFor="ins-bc" label={`Chặng ${candName} → ${beforeName} (tùy chọn)`}>
                      <select
                        id="ins-bc"
                        disabled={busy}
                        value={matchingBCLegs.some(rl => rl.id === routeBCId) ? routeBCId : ''}
                        onChange={e => { setRouteBCId(e.target.value); setInsertPreview(null) }}
                      >
                        <option value="">Tự khớp chặng đang áp dụng ({matchingBCLegs.length} chặng khớp)</option>
                        {matchingBCLegs.map(rl => (
                          <option key={rl.id} value={rl.id}>
                            {portLabel(rl.originPortId, rl.originPortCode)} → {portLabel(rl.destinationPortId, rl.destinationPortCode)} (v{rl.version} · {formatDurationVi(rl.requiredSailingMinutes)})
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                </form>
              )}

              {insertStep === 2 && previewMatchesInput && insertPreview && (() => {
                const allBlocked = insertPreview.options.length > 0 && insertPreview.options.every(opt => !isInsertOptionSelectable(opt))
                const minMissingMinutes = insertPreview.options
                  .map(o => (o.remainingSlackMinutes !== null && o.remainingSlackMinutes < 0 ? Math.abs(Math.round(o.remainingSlackMinutes)) : null))
                  .filter((v): v is number => v !== null)
                  .sort((a, b) => a - b)[0] ?? null
                return (
                <div className={styles.stack}>
                  {allBlocked && (
                    <Notice tone="error" title="Cả hai phương án giữ lịch và dời lịch đều đang bị chặn">
                      <div className={styles.stack} style={{ gap: 6 }}>
                        <span>
                          Không thể chèn điểm dừng với cấu hình hiện tại
                          {minMissingMinutes !== null ? ` (còn thiếu ít nhất ${formatStrictMinutes(minMissingMinutes)} quỹ thời gian)` : ''}.
                          Hãy quay lại bước 1 để giảm thời gian lưu cảng, đổi cảng chèn hoặc kiểm tra hiệu lực tuyến.
                        </span>
                        <div>
                          <Button type="button" tone="secondary" size="compact" autoWidth disabled={busy} onClick={() => setInsertStep(1)}>
                            Quay lại điều chỉnh
                          </Button>
                        </div>
                      </div>
                    </Notice>
                  )}
                  <p className={styles.metaText} style={{ margin: 0 }}>
                    Đang chèn <strong>{candName}</strong> vào giữa <strong>{afterName}</strong> và <strong>{beforeName}</strong> (thời gian lưu cảng yêu cầu: <strong>{formatDurationVi(Number(requestedStayMin) || 180)}</strong>). Chọn một phương án rồi bấm <strong>Xem ảnh hưởng</strong> (chưa lưu hải trình).
                  </p>
                  <div className={styles.optionCompareGrid} role="radiogroup" aria-label="Chọn phương án chèn điểm dừng">
                    {insertPreview.options.map(opt => {
                      const selectable = isInsertOptionSelectable(opt)
                      const isSelected = selectedInsertMode === opt.mode && selectable
                      const dedupedOptIssues = deduplicateFeasibilityIssues(opt.issues)
                      return (
                        <label
                          key={opt.mode}
                          className={styles.readinessCard}
                          style={{
                            cursor: selectable ? 'pointer' : 'not-allowed',
                            opacity: selectable ? 1 : 0.78,
                            borderColor: isSelected ? 'var(--fg-2, #0e6b7a)' : undefined,
                            background: isSelected ? 'var(--surface-tinted, #edf5f5)' : undefined,
                          }}
                        >
                          <div className={styles.cardHeaderRow}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                              <input
                                type="radio"
                                name="insert-option-mode"
                                value={opt.mode}
                                checked={isSelected}
                                disabled={!selectable}
                                onChange={() => { if (selectable) setSelectedInsertMode(opt.mode) }}
                              />
                              <strong>
                                {opt.mode === 'KEEP_DOWNSTREAM_SCHEDULE'
                                  ? 'Giữ lịch các điểm sau'
                                  : 'Dời lịch các điểm sau'}
                              </strong>
                            </span>
                            <Badge
                              label={selectable ? 'Khả thi' : 'Bị chặn'}
                              tone={selectable ? 'success' : 'error'}
                            />
                          </div>
                          <div className={styles.metaText}>
                            Đến sớm nhất: <strong>{formatIctArrivalReference(opt.candidateEarliestArrivalAt, afterStop?.departureAt)}</strong> ·{' '}
                            Rời muộn nhất: <strong>{formatIctArrivalReference(opt.candidateLatestDepartureAt, afterStop?.departureAt)}</strong>
                          </div>
                          <div className={styles.metaText}>
                            Thời gian có thể lưu cảng: <strong>{formatStrictMinutes(opt.maxStayMinutes)}</strong> ·{' '}
                            Chênh lệch quỹ thời gian: <strong>{opt.remainingSlackMinutes !== null ? formatSlackVi(opt.remainingSlackMinutes) : '—'}</strong>
                          </div>
                          {opt.downstreamShiftMinutes !== null && (
                            <div className={styles.metaText}>
                              Số phút cần dời: <strong>{formatStrictMinutes(opt.downstreamShiftMinutes)}</strong>
                              {opt.shiftedCruiseReturnAt ? ` · Ngày về mới: ${formatVnDateTime(opt.shiftedCruiseReturnAt)}` : ''}
                            </div>
                          )}
                          {dedupedOptIssues.length > 0 && (
                            <ul style={{ margin: '4px 0', paddingLeft: 18, fontSize: '0.8rem' }}>
                              {dedupedOptIssues.map((iss, i) => <li key={`${iss.code}-${i}`}>{formatFeasibilityIssueVi(iss)}</li>)}
                            </ul>
                          )}
                        </label>
                      )
                    })}
                  </div>
                </div>
                )
              })()}
            </div>
          </Modal>
        )
      })()}
    </div>
  )
}
