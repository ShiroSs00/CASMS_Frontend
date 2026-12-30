import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  Badge,
  Button,
  DataTable,
  Empty,
  EntityIdentity,
  Field,
  Loading,
  Modal,
  Notice,
  Panel,
  useUnsavedFormGuard,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { suggestBusinessCode } from '@/shared/lib/smart-data-entry'
import {
  computeHalfUpCommissionVnd,
  formatCruiseCostDescriptionVi,
  isValidPlanningCode,
  validateActualCostSubmitInput,
} from './planning-integrity'
import {
  CabinPriceBatchError,
  COST_GROUP_LABELS,
  COST_TYPE_LABELS,
  COST_VERIFICATION_STATUS_LABELS,
  createCruiseCost,
  createCruisePackage,
  deleteCruiseCabinPrice,
  deleteCruiseCost,
  deleteCruisePackage,
  evaluateCruiseEconomics,
  formatBreakEvenStatusLabel,
  formatVnDateTime,
  formatVndAmount,
  patchCruiseCost,
  patchCruisePackage,
  putCruiseCabinPrices,
  submitCruiseActualCost,
  type CostGroup,
  type CostType,
  type CruiseCostView,
  type CruiseDetail,
  type CruiseEconomicsReport,
  type CruiseOfferingView,
  type ServicePackageView,
} from './planning-api'
import { updateCruiseActualCost } from './trip-operations-api'
import styles from './PlanningWorkspace.module.css'

function quantityError(value: string, max = Number.MAX_SAFE_INTEGER) {
  if (value === '') return undefined
  if (!/^[0-9]+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    return 'Chỉ nhập số nguyên không âm, không dùng dấu phân cách.'
  }
  return Number(value) > max ? `Vượt tồn kho ${Number(value) - max} phòng (chỉ còn ${max} phòng thuộc hạng này).` : undefined
}

function scenarioReason(
  reason: string | null,
  offeringById?: Map<string, CruiseOfferingView>,
  cabinTypes?: readonly CruiseDetail['cabinTypes'][number][],
) {
  const reasons: Record<string, string> = {
    ROOMS_EXCEED_INVENTORY: 'Số phòng vượt quá số còn trống. Giảm số phòng hoặc thay đổi hạng.',
    CABIN_TYPE_NOT_FOUND_OR_UNPRICED: 'Hạng phòng không còn khả dụng hoặc chưa có giá.',
    PACKAGE_NOT_FOUND: 'Không tìm thấy gói đã chọn. Kiểm tra lại danh sách gói.',
    PACKAGE_ALLOCATION_REQUIRED: 'Hãy phân bổ số khách theo gói dịch vụ.',
    PASSENGERS_EXCEED_CAPACITY: 'Số khách vượt sức chứa của phòng hoặc tàu. Kiểm tra cả hai giới hạn.',
    PASSENGERS_BELOW_MIN_OCCUPANCY: 'Số khách thấp hơn mức tối thiểu của các phòng đã chọn.',
    OFFERING_CAPACITY_EXCEEDED: 'Số khách vượt sức phục vụ của dịch vụ. Điều chỉnh số khách theo gói.',
    NO_FEASIBLE_ALLOCATION: 'Không có cách phân bổ phù hợp với công suất này.',
    OCCUPANCY_INFEASIBLE_FOR_CABIN_LIMITS: 'Cơ cấu khách không phù hợp giới hạn từng phòng.',
    COST_INCOMPLETE: 'Cần bổ sung chi phí trước khi xác định lợi nhuận.',
    MISSING_REQUIRED_INPUTS: 'Cần bổ sung đầy đủ giá phòng và chi phí để xác định điểm hòa vốn.',
    MANAGEMENT_COST_MISSING: 'Thiếu chi phí quản lý.',
    OPERATION_COST_MISSING: 'Thiếu chi phí vận hành.',
    CABIN_TYPE_PRICE_MISSING: 'Có hạng phòng chưa được định giá.',
    NO_PRICED_CABINS_AVAILABLE: 'Chưa có phòng khả dụng đã định giá.',
    EFFECTIVE_CAPACITY_ZERO: 'Chưa có sức chứa khả dụng.',
    TARGET_PROFIT_UNREACHABLE_WITHIN_CAPACITY: 'Không thể đạt lợi nhuận mục tiêu trong giới hạn sức chứa hiện tại.',
  }
  const raw = (reason ?? '').trim()
  const [code, entityId] = raw.split(':')
  if (code === 'OFFERING_CAPACITY_EXCEEDED' && entityId && offeringById) {
    const off = offeringById.get(entityId)
    if (off) return `Số khách vượt sức phục vụ của dịch vụ "${off.offeringName}". Điều chỉnh số khách theo gói.`
  }
  if (code === 'CABIN_TYPE_PRICE_MISSING' && entityId && cabinTypes) {
    const ct = cabinTypes.find(c => c.cabinTypeCode === entityId || c.cabinTypeId === entityId)
    if (ct) return `Hạng phòng "${ct.cabinTypeName}" (${ct.cabinTypeCode}) chưa được định giá.`
  }
  if (Object.prototype.hasOwnProperty.call(reasons, code)) return reasons[code]
  return 'Kiểm tra lại cơ cấu phòng và số khách từng gói trước khi tính lại.'
}

export function StudioCommercialTab({
  mode,
  cruise,
  offerings,
  packages,
  packagesError,
  costs,
  costsError,
  canEditPackages,
  canEditPricingAndCosts,
  canEditActualCosts = false,
  onReloadDetail,
  onReloadSection,
  onMutated,
}: {
  mode: 'packages' | 'pricing-economics'
  cruise: CruiseDetail
  offerings: readonly CruiseOfferingView[]
  packages: readonly ServicePackageView[]
  packagesError?: string | null
  costs: readonly CruiseCostView[]
  costsError?: string | null
  canEditPackages: boolean
  canEditPricingAndCosts: boolean
  canEditActualCosts?: boolean
  onReloadDetail?: () => Promise<CruiseDetail | null>
  onReloadSection?: () => void
  onMutated: (feedback: string) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Package modal
  const [pkgModal, setPkgModal] = useState<'create' | ServicePackageView | null>(null)
  const [pkgCode, setPkgCode] = useState('')
  const [pkgName, setPkgName] = useState('')
  const [pkgStatus, setPkgStatus] = useState<'ACTIVE' | 'RETIRED'>('ACTIVE')
  const [pkgOfferingIds, setPkgOfferingIds] = useState<readonly string[]>([])
  const [pkgModalError, setPkgModalError] = useState<string | null>(null)

  // Cabin prices state (automatically resyncs whenever cruise.id or server cabinTypes refresh)
  const buildCabinTypesSyncKey = (cid: string, list: CruiseDetail['cabinTypes']) =>
    `${cid}|${list.map(ct => `${ct.cabinTypeId}:${ct.roomPriceVnd ?? ''}:${ct.frozen ? '1' : '0'}`).join('|')}`
  const cabinTypesSyncKey = buildCabinTypesSyncKey(cruise.id, cruise.cabinTypes)
  const [cabinPriceRowErrors, setCabinPriceRowErrors] = useState<Record<string, string | undefined>>({})
  const [cabinPriceDraftState, setCabinPriceDraftState] = useState<{
    syncKey: string
    values: Record<string, string>
  } | null>(null)
  const cabinPriceInputs = useMemo<Record<string, string>>(() => {
    const base: Record<string, string> = {}
    for (const ct of cruise.cabinTypes) {
      base[ct.cabinTypeId] = ct.roomPriceVnd !== null ? String(ct.roomPriceVnd) : ''
    }
    if (cabinPriceDraftState && cabinPriceDraftState.syncKey === cabinTypesSyncKey) {
      return { ...base, ...cabinPriceDraftState.values }
    }
    return base
  }, [cabinPriceDraftState, cabinTypesSyncKey, cruise.cabinTypes])
  const setCabinPriceInputs = (
    next: Record<string, string> | ((prev: Record<string, string>) => Record<string, string>),
  ) => {
    setCabinPriceDraftState(prev => {
      const current = prev && prev.syncKey === cabinTypesSyncKey ? prev.values : cabinPriceInputs
      const resolved = typeof next === 'function' ? next(current) : next
      return { syncKey: cabinTypesSyncKey, values: resolved }
    })
  }

  // Cost modal (MANUAL only)
  const [costModal, setCostModal] = useState<'create' | CruiseCostView | null>(null)
  const [costGroup, setCostGroup] = useState<CostGroup>('OPERATION')
  // Actual cost modal (OPS during IN_PROGRESS / COMPLETED)
  const [actualCostTarget, setActualCostTarget] = useState<CruiseCostView | null>(null)
  const [actualCostMode, setActualCostMode] = useState<'draft' | 'submit'>('draft')
  const [actualCostInput, setActualCostInput] = useState('')
  const [actualCostEvidenceRef, setActualCostEvidenceRef] = useState('')
  const [actualCostNote, setActualCostNote] = useState('')
  const [actualCostError, setActualCostError] = useState<string | null>(null)
  const [actualCostFieldErrors, setActualCostFieldErrors] = useState<{
    amount?: string
    evidenceRef?: string
    note?: string
  }>({})

  async function handleSaveActualCost(e: FormEvent) {
    e.preventDefault()
    if (!actualCostTarget || busy) return
    const validation = validateActualCostSubmitInput({
      mode: actualCostMode,
      amountRaw: actualCostInput,
      evidenceRef: actualCostEvidenceRef,
      note: actualCostNote,
    })
    if (!validation.ok) {
      setActualCostFieldErrors({ [validation.field]: validation.error })
      setActualCostError(validation.error)
      return
    }
    setBusy(true)
    setActualCostError(null)
    setActualCostFieldErrors({})
    try {
      if (actualCostMode === 'submit') {
        await submitCruiseActualCost({
          cruiseId: cruise.id,
          costId: actualCostTarget.id,
          actualVnd: validation.amountVnd,
          evidenceRef: validation.evidenceRef,
          note: validation.note,
          revision: actualCostTarget.revision,
        })
        setActualCostTarget(null)
        setActualCostInput('')
        setActualCostEvidenceRef('')
        setActualCostNote('')
        await onMutated('Đã nộp chi phí thực tế chờ Bộ phận tài chính phê duyệt.')
      } else {
        await updateCruiseActualCost({
          cruiseId: cruise.id,
          costId: actualCostTarget.id,
          actualVnd: validation.amountVnd,
          expectedRevision: actualCostTarget.revision,
        })
        setActualCostTarget(null)
        setActualCostInput('')
        await onMutated('Đã cập nhật chi phí thực tế cho khoản mục.')
      }
    } catch (err) {
      setActualCostError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật chi phí thực tế.')
    } finally {
      setBusy(false)
    }
  }
  const [costType, setCostType] = useState<CostType>('FUEL')
  const [costDesc, setCostDesc] = useState('')
  const [costEst, setCostEst] = useState('')
  const [costModalError, setCostModalError] = useState<string | null>(null)

  // Economics simulation state (BE canonical calculation, never local formula)
  const [targetProfitVnd, setTargetProfitVnd] = useState('0')
  const [scenarioRooms, setScenarioRooms] = useState<Record<string, string>>({})
  const [scenarioPax, setScenarioPax] = useState<Record<string, string>>({})
  const [econReport, setEconReport] = useState<CruiseEconomicsReport | null>(null)
  const [econBusy, setEconBusy] = useState(false)
  const [econError, setEconError] = useState<string | null>(null)
  const econResultRef = useRef<HTMLDivElement | null>(null)
  const [econStale, setEconStale] = useState(false)
  const [deletePriceTarget, setDeletePriceTarget] = useState<{ cabinTypeId: string; cabinTypeName: string } | null>(null)
  const [deletePkgTarget, setDeletePkgTarget] = useState<ServicePackageView | null>(null)
  const [deleteCostTarget, setDeleteCostTarget] = useState<CruiseCostView | null>(null)
  const [priceSyncPending, setPriceSyncPending] = useState<{
    cruiseId: string
    message: string
    statuses: Record<string, 'VERIFIED' | 'UNKNOWN' | 'REJECTED' | 'NOT_SENT'>
    originalPrices: Record<string, number | null>
    reconciled: boolean
  } | null>(null)
  const [reconcilingPrices, setReconcilingPrices] = useState(false)
  const [savingPricesState, setSavingPricesState] = useState(false)
  const econSeqRef = useRef(0)
  const econAbortRef = useRef<AbortController | null>(null)
  const priceAbortRef = useRef<AbortController | null>(null)

  const activePriceSyncPending = priceSyncPending?.cruiseId === cruise.id ? priceSyncPending : null
  const priceWritesLocked = Boolean(activePriceSyncPending && !activePriceSyncPending.reconciled)

  const hasUnsavedCabinPrices =
    mode === 'pricing-economics'
    && canEditPricingAndCosts
    && cruise.status === 'DRAFT'
    && cruise.cabinTypes.some(ct => {
      if (ct.frozen) return false
      const orig = ct.roomPriceVnd !== null ? String(ct.roomPriceVnd) : ''
      const curr = (cabinPriceInputs[ct.cabinTypeId] ?? '').trim()
      return curr !== orig
    })
  const { prompt: unsavedPricesPrompt } = useUnsavedFormGuard(hasUnsavedCabinPrices, savingPricesState)

  useEffect(() => {
    return () => {
      priceAbortRef.current?.abort()
      econAbortRef.current?.abort()
    }
  }, [cruise.id])

  const commercialOfferings = offerings.filter(o => o.sourceKind === 'COMMERCIAL')
  const offeringById = new Map(offerings.map(o => [o.id, o]))

  function togglePkgOffering(id: string) {
    setPkgOfferingIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]))
  }

  async function handleSavePackage(e: FormEvent) {
    e.preventDefault()
    if (busy || !pkgModal) return
    const trimmedName = pkgName.trim()
    if (!trimmedName || pkgOfferingIds.length === 0) {
      setPkgModalError('Vui lòng nhập tên gói và chọn tối thiểu 1 dịch vụ/hoạt động thương mại.')
      return
    }
    if (trimmedName.length > 200) {
      setPkgModalError('Tên gói dịch vụ không được vượt quá 200 ký tự.')
      return
    }
    if (pkgModal === 'create') {
      const trimmedCode = pkgCode.trim()
      if (!trimmedCode) {
        setPkgModalError('Vui lòng nhập mã gói dịch vụ.')
        return
      }
      if (!isValidPlanningCode(trimmedCode)) {
        setPkgModalError('Mã gói chỉ gồm A–Z, 0–9, _, ., - (bắt đầu bằng chữ/số, tối đa 60 ký tự).')
        return
      }
    }
    setBusy(true)
    setPkgModalError(null)
    setError(null)
    try {
      if (pkgModal === 'create') {
        await createCruisePackage({
          cruiseId: cruise.id,
          code: pkgCode.trim().toUpperCase(),
          name: trimmedName,
          cruiseOfferingIds: pkgOfferingIds,
          revision: cruise.revision,
        })
        setPkgModal(null)
        setPkgModalError(null)
        setEconStale(true)
        await onMutated('Đã tạo gói dịch vụ mới. Giá gói, hoa hồng và phần trả đối tác được tính tự động từ đơn giá đã duyệt.')
      } else {
        await patchCruisePackage({
          cruiseId: cruise.id,
          packageId: pkgModal.id,
          name: trimmedName,
          status: pkgStatus,
          cruiseOfferingIds: pkgOfferingIds,
          packageRevision: pkgModal.revision,
          cruiseRevision: cruise.revision,
        })
        setPkgModal(null)
        setPkgModalError(null)
        setEconStale(true)
        await onMutated(`Đã cập nhật gói dịch vụ ${pkgModal.code}.`)
      }
    } catch (err) {
      setPkgModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu gói dịch vụ.')
    } finally {
      setBusy(false)
    }
  }

  async function handleDeletePackage(pkg: ServicePackageView) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await deleteCruisePackage({ cruiseId: cruise.id, packageId: pkg.id, cruiseRevision: cruise.revision })
      setEconStale(true)
      await onMutated(`Đã xóa gói dịch vụ ${pkg.code}.`)
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể xóa gói dịch vụ.')
    } finally {
      setBusy(false)
    }
  }

  const savingPrices = useRef(false)
  async function handleSaveCabinPrices(e: FormEvent) {
    e.preventDefault()
    if (busy || savingPrices.current || priceWritesLocked || !canEditPricingAndCosts || cruise.status !== 'DRAFT') return
    const payload: { cabinTypeId: string; roomPriceVnd: number; previousPriceVnd: number | null }[] = []
    const originalPrices: Record<string, number | null> = {}
    const rowErrors: Record<string, string | undefined> = {}
    let firstInvalidCabinTypeId: string | null = null
    for (const ct of cruise.cabinTypes) {
      originalPrices[ct.cabinTypeId] = ct.roomPriceVnd
      if (ct.frozen) continue
      const raw = (cabinPriceInputs[ct.cabinTypeId] ?? '').trim()
      // GĐ4-R2-P1-06: Skip untouched unconfigured rows so configured cabin prices can be saved incrementally.
      if (!raw) {
        if (ct.priceConfigured) {
          rowErrors[ct.cabinTypeId] = 'Để bỏ giá đã cấu hình, hãy bấm nút "Gỡ giá".'
          if (!firstInvalidCabinTypeId) firstInvalidCabinTypeId = ct.cabinTypeId
        }
        continue
      }
      if (!/^\d+$/.test(raw)) {
        rowErrors[ct.cabinTypeId] = 'Chỉ nhập số nguyên dương VND, không dùng dấu phân cách.'
        if (!firstInvalidCabinTypeId) firstInvalidCabinTypeId = ct.cabinTypeId
        continue
      }
      const val = Number(raw)
      if (!Number.isSafeInteger(val) || val <= 0) {
        rowErrors[ct.cabinTypeId] = 'Giá phòng phải lớn hơn 0 VND.'
        if (!firstInvalidCabinTypeId) firstInvalidCabinTypeId = ct.cabinTypeId
        continue
      }
      if (ct.roomPriceVnd === val && ct.priceConfigured) continue
      payload.push({ cabinTypeId: ct.cabinTypeId, roomPriceVnd: val, previousPriceVnd: ct.roomPriceVnd })
    }
    setCabinPriceRowErrors(rowErrors)
    if (firstInvalidCabinTypeId) {
      setError('Một số hạng phòng có giá trị chưa hợp lệ. Vui lòng kiểm tra các dòng được đánh dấu.')
      const desktopEl = document.getElementById(`desktop-cabin-price-${firstInvalidCabinTypeId}`)
      const mobileEl = document.getElementById(`mobile-cabin-price-${firstInvalidCabinTypeId}`)
      ;(desktopEl && desktopEl.offsetParent !== null ? desktopEl : mobileEl ?? desktopEl)?.focus()
      return
    }
    if (!payload.length) {
      setError('Chưa có thay đổi giá phòng mới để lưu.')
      return
    }
    priceAbortRef.current?.abort()
    const controller = new AbortController()
    priceAbortRef.current = controller
    savingPrices.current = true
    setSavingPricesState(true)
    setEconStale(true)
    setError(null)
    try {
      await putCruiseCabinPrices({
        cruiseId: cruise.id,
        prices: payload,
        revision: cruise.revision,
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      setPriceSyncPending(null)
      try {
        await onMutated('Đã lưu bảng giá phòng theo hạng phòng (VND / phòng / chuyến).')
      } catch {
        const verifiedAll: Record<string, 'VERIFIED' | 'UNKNOWN' | 'REJECTED' | 'NOT_SENT'> = {}
        for (const item of payload) verifiedAll[item.cabinTypeId] = 'VERIFIED'
        setPriceSyncPending({
          cruiseId: cruise.id,
          message: 'Đã lưu bảng giá phòng trên máy chủ nhưng chưa tải lại được toàn bộ hồ sơ. Bấm "Tải lại để đối chiếu" (chỉ đọc lại).',
          statuses: verifiedAll,
          originalPrices,
          reconciled: false,
        })
      }
    } catch (err) {
      if (controller.signal.aborted) return
      const statuses: Record<string, 'VERIFIED' | 'UNKNOWN' | 'REJECTED' | 'NOT_SENT'> = {}
      if (err instanceof CabinPriceBatchError) {
        const verifiedSet = new Set(err.verifiedIds)
        let passedFailed = false
        for (const item of payload) {
          if (verifiedSet.has(item.cabinTypeId)) {
            statuses[item.cabinTypeId] = 'VERIFIED'
          } else if (item.cabinTypeId === err.failedCabinTypeId) {
            passedFailed = true
            const isUnknown =
              err.failedPhase === 'readback'
              || err.kind === 'timeout'
              || err.kind === 'network'
              || err.status === 0
              || err.status === null
            statuses[item.cabinTypeId] = isUnknown ? 'UNKNOWN' : 'REJECTED'
          } else if (passedFailed) {
            statuses[item.cabinTypeId] = 'NOT_SENT'
          } else {
            statuses[item.cabinTypeId] = 'UNKNOWN'
          }
        }
        setPriceSyncPending({
          cruiseId: cruise.id,
          message:
            err.failedPhase === 'readback'
              ? 'Đã gửi lệnh lưu giá nhưng chưa đọc lại được xác minh từ máy chủ. Bấm "Tải lại để đối chiếu" (chỉ GET) trước khi tiếp tục.'
              : err.kind === 'timeout' || err.kind === 'network' || err.status === 0
                ? 'Yêu cầu lưu giá bị gián đoạn kết nối nên chưa xác định được kết quả trên máy chủ. Bấm "Tải lại để đối chiếu" trước khi tiếp tục.'
                : 'Một số hạng phòng đã bị từ chối hoặc phát sinh xung đột phiên bản. Bấm "Tải lại để đối chiếu" để kiểm tra từng hạng phòng.',
          statuses,
          originalPrices,
          reconciled: false,
        })
      } else {
        for (const item of payload) {
          statuses[item.cabinTypeId] = 'UNKNOWN'
        }
        setPriceSyncPending({
          cruiseId: cruise.id,
          message: 'Chưa xác nhận được toàn bộ bảng giá. Một số hạng có thể đã lưu. Bấm "Tải lại để đối chiếu" trước khi lưu tiếp.',
          statuses,
          originalPrices,
          reconciled: false,
        })
      }
    } finally {
      savingPrices.current = false
      setSavingPricesState(false)
    }
  }

  async function handleReconcilePrices() {
    if (reconcilingPrices || !onReloadDetail) return
    // GĐ4-R2-P0-02: Snapshot unsaved drafts BEFORE reload so syncKey change never wipes pending cabin prices!
    const draftSnapshot = { ...cabinPriceInputs }
    setReconcilingPrices(true)
    setError(null)
    try {
      const fresh = await onReloadDetail()
      if (!fresh || fresh.id !== cruise.id) return
      const freshSyncKey = buildCabinTypesSyncKey(fresh.id, fresh.cabinTypes)
      const mergedDraftValues: Record<string, string> = {}
      let remainingDiffCount = 0
      for (const ct of fresh.cabinTypes) {
        const draftRaw = (draftSnapshot[ct.cabinTypeId] ?? '').trim()
        const draftNum = /^\d+$/.test(draftRaw) ? Number(draftRaw) : null
        if (draftNum !== null && ct.roomPriceVnd === draftNum && ct.priceConfigured) {
          mergedDraftValues[ct.cabinTypeId] = String(ct.roomPriceVnd)
        } else if (draftRaw && draftNum !== ct.roomPriceVnd) {
          mergedDraftValues[ct.cabinTypeId] = draftRaw
          remainingDiffCount += 1
        } else {
          mergedDraftValues[ct.cabinTypeId] = ct.roomPriceVnd !== null ? String(ct.roomPriceVnd) : ''
        }
      }
      if (remainingDiffCount > 0) {
        setCabinPriceDraftState({ syncKey: freshSyncKey, values: mergedDraftValues })
      } else {
        setCabinPriceDraftState(null)
      }
      setPriceSyncPending(prev => {
        if (!prev || prev.cruiseId !== cruise.id) return null
        const nextStatuses: Record<string, 'VERIFIED' | 'UNKNOWN' | 'REJECTED' | 'NOT_SENT'> = { ...prev.statuses }
        for (const ct of fresh.cabinTypes) {
          const draftRaw = (draftSnapshot[ct.cabinTypeId] ?? '').trim()
          const draftNum = /^\d+$/.test(draftRaw) ? Number(draftRaw) : null
          if (draftNum !== null && ct.roomPriceVnd === draftNum && ct.priceConfigured) {
            nextStatuses[ct.cabinTypeId] = 'VERIFIED'
          }
        }
        if (remainingDiffCount === 0) {
          return null
        }
        return {
          ...prev,
          statuses: nextStatuses,
          reconciled: true,
          message: `Đã đối chiếu với máy chủ (phiên bản #${fresh.revision}). Còn ${remainingDiffCount} hạng phòng khác với máy chủ — kiểm tra lại nháp bên dưới rồi bấm "Xác nhận lưu phần còn lại" nếu muốn tiếp tục.`,
        }
      })
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Chưa thể tải lại bảng giá để đối chiếu. Vui lòng thử lại.')
    } finally {
      setReconcilingPrices(false)
    }
  }

  async function handleDeleteCabinPrice(cabinTypeId: string, cabinTypeName: string) {
    if (busy || priceWritesLocked) return
    setBusy(true)
    setError(null)
    try {
      await deleteCruiseCabinPrice({ cruiseId: cruise.id, cabinTypeId, revision: cruise.revision })
      setCabinPriceInputs(prev => ({ ...prev, [cabinTypeId]: '' }))
      setEconStale(true)
      await onMutated(`Đã gỡ giá phòng hạng "${cabinTypeName}". Dự toán và trạng thái rà soát cần được cập nhật lại.`)
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể gỡ giá phòng.')
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveCost(e: FormEvent) {
    e.preventDefault()
    if (busy || !costModal) return
    const val = costEst && !quantityError(costEst) ? Number(costEst) : Number.NaN
    const descTrimmed = costDesc.trim()
    if (!descTrimmed || descTrimmed.length > 300 || !Number.isSafeInteger(val) || val < 0) {
      setCostModalError('Vui lòng nhập mô tả (tối đa 300 ký tự) và số tiền dự toán VND không âm hợp lệ.')
      return
    }
    setBusy(true)
    setCostModalError(null)
    setError(null)
    try {
      if (costModal === 'create') {
        await createCruiseCost({
          cruiseId: cruise.id,
          costGroup,
          costType,
          description: costDesc,
          estimatedVnd: val,
          revision: cruise.revision,
        })
        setCostModal(null)
        setCostModalError(null)
        setEconStale(true)
        await onMutated('Đã thêm khoản mục chi phí dự toán.')
      } else {
        await patchCruiseCost({
          cruiseId: cruise.id,
          costId: costModal.id,
          description: costDesc,
          estimatedVnd: val,
          revision: cruise.revision,
        })
        setCostModal(null)
        setCostModalError(null)
        setEconStale(true)
        await onMutated('Đã cập nhật khoản mục chi phí dự toán.')
      }
    } catch (err) {
      setCostModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu khoản chi phí.')
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteCost(cost: CruiseCostView) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await deleteCruiseCost({ cruiseId: cruise.id, costId: cost.id, revision: cruise.revision })
      setEconStale(true)
      await onMutated('Đã xóa khoản chi phí thủ công.')
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể xóa khoản chi phí.')
    } finally {
      setBusy(false)
    }
  }

  const activePackages = packages.filter(p => p.status === 'ACTIVE')
  const assumptionErrors: Record<string, string | undefined> = {
    'econ-profit': /^-?\d+$/.test(targetProfitVnd) && Number.isSafeInteger(Number(targetProfitVnd))
      ? undefined : 'Nhập số nguyên VND, có thể dùng dấu trừ ở đầu.',
  }
  for (const ct of cruise.cabinTypes) {
    assumptionErrors['sc-room-' + ct.cabinTypeId] = quantityError(scenarioRooms[ct.cabinTypeId] ?? '', ct.totalInventory)
  }
  for (const pkg of activePackages) {
    assumptionErrors['sc-pkg-' + pkg.id] = quantityError(scenarioPax[pkg.id] ?? '')
  }

  const hasRoomInput = cruise.cabinTypes.some(ct => Number(scenarioRooms[ct.cabinTypeId]) > 0)
  const allocatedPax = activePackages.reduce((sum, pkg) => sum + Number(scenarioPax[pkg.id] || 0), 0)
  for (const pkg of activePackages) {
    const id = 'sc-pkg-' + pkg.id
    if (scenarioPax[pkg.id] && Number(scenarioPax[pkg.id]) > 0 && !assumptionErrors[id]) {
      if (!hasRoomInput) assumptionErrors[id] = 'Hãy nhập số phòng (> 0) để tính theo gói đã chọn.'
      else if (allocatedPax > 2147483647) assumptionErrors[id] = 'Tổng số khách quá lớn. Kiểm tra lại số khách.'
    }
  }

  async function handleEvaluateEconomics(e: FormEvent) {
    e.preventDefault()
    if (busy || econBusy) return
    const invalidId = Object.keys(assumptionErrors).find(id => assumptionErrors[id])
    if (invalidId) {
      setEconError(assumptionErrors[invalidId] ?? 'Vui lòng kiểm tra lại các trường giả định được đánh dấu.')
      document.getElementById(invalidId)?.focus()
      return
    }
    const target = Number(targetProfitVnd)
    const roomsMap: Record<string, number> = {}
    for (const ct of cruise.cabinTypes) {
      const raw = scenarioRooms[ct.cabinTypeId]
      if (raw !== undefined && raw !== '' && Number(raw) > 0) roomsMap[ct.cabinTypeId] = Number(raw)
    }
    const paxMap: Record<string, number> = {}
    if (Object.keys(roomsMap).length > 0) {
      for (const pkg of activePackages) {
        const raw = scenarioPax[pkg.id]
        if (raw !== undefined && raw !== '' && Number(raw) > 0) paxMap[pkg.id] = Number(raw)
      }
    }
    econAbortRef.current?.abort()
    const controller = new AbortController()
    econAbortRef.current = controller
    const seq = ++econSeqRef.current
    setEconBusy(true)
    setEconError(null)
    try {
      const report = await evaluateCruiseEconomics({
        cruiseId: cruise.id,
        targetProfitVnd: target,
        scenarioRoomsByCabinType: roomsMap,
        scenarioPassengersByPackage: paxMap,
        signal: controller.signal,
      })
      if (controller.signal.aborted || seq !== econSeqRef.current) return
      if (report.cruiseId !== cruise.id) {
        setEconError('Kết quả dự đoán trả về không khớp chuyến đang mở. Vui lòng tính lại.')
        return
      }
      setEconReport(report)
      setEconStale(false)
      requestAnimationFrame(() => {
        econResultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      })
    } catch (err) {
      if (controller.signal.aborted || seq !== econSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      setEconReport(null)
      setEconError(
        err instanceof CleanCoreApiError && err.kind === 'malformed'
          ? 'Dữ liệu dự đoán trả về từ máy chủ không hợp lệ nên không thể kết luận lãi/lỗ. Vui lòng thử lại hoặc kiểm tra dữ liệu đầu vào.'
          : err instanceof CleanCoreApiError
            ? err.message
            : 'Không thể dự đoán kết quả kinh doanh của chuyến.',
      )
      requestAnimationFrame(() => {
        econResultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      })
    } finally {
      if (seq === econSeqRef.current) setEconBusy(false)
    }
  }

  return (
    <div className={styles.stack}>
      {unsavedPricesPrompt}
      {error && <Notice tone="error" title="Thao tác chưa hoàn tất">{error}</Notice>}

      {/* PL-11: Service Packages & Benefit Comparison Matrix (Packages workspace only) */}
      {mode === 'packages' && (
      <Panel
        title={`Gói nghỉ dưỡng hành khách (${packages.length})`}
        actions={
          canEditPackages ? (
            <Button
              type="button"
              tone="primary"
              size="compact"
              autoWidth
              disabled={commercialOfferings.length === 0}
              onClick={() => {
                setPkgCode('')
                setPkgName('')
                setPkgStatus('ACTIVE')
                setPkgOfferingIds([])
                setPkgModalError(null)
                setPkgModal('create')
              }}
            >
              Tạo gói dịch vụ
            </Button>
          ) : undefined
        }
      >
        <div className={styles.stack}>
          <p className={styles.metaText} style={{ margin: 0 }}>
            Đơn giá gói (VND/khách/chuyến), hoa hồng doanh nghiệp và phần thanh toán đối tác được hệ thống tổng hợp tự động từ đơn giá đã phê duyệt (hoa hồng nằm trong giá bán gói). Hoạt động chung của tàu không cộng vào giá gói.
          </p>
          {canEditPackages && commercialOfferings.length === 0 && (
            <Notice tone="info" title="Chưa có dịch vụ thương mại trong chương trình">
              Cần bổ sung tối thiểu 1 dịch vụ hoặc hoạt động thương mại ở mục <strong>Chương trình</strong> trước khi tạo gói nghỉ dưỡng.
            </Notice>
          )}
          {packagesError ? (
            <Notice tone="error" title="Không thể tải danh sách gói dịch vụ">
              <div className={styles.cardHeaderRow}>
                <span>{packagesError}</span>
                {onReloadDetail && (
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void onReloadDetail()}>
                    Thử tải lại
                  </Button>
                )}
              </div>
            </Notice>
          ) : packages.length === 0 ? (
            <Empty title="Chưa cấu hình gói dịch vụ nào cho chuyến" />
          ) : (
            <DataTable
              label="Danh sách gói dịch vụ"
              headers={canEditPackages ? ['Gói dịch vụ', 'Thành phần bao gồm', 'Giá gói / khách', 'Hoa hồng', 'Trả đối tác', 'Trạng thái', ''] : ['Gói dịch vụ', 'Thành phần bao gồm', 'Giá gói / khách', 'Hoa hồng', 'Trả đối tác', 'Trạng thái']}
              numericColumns={[2, 3, 4]}
              compact
              stickyLastColumn={canEditPackages}
            >
              {packages.map(pkg => (
                <tr key={pkg.id}>
                  <td style={{ maxWidth: 200 }}><EntityIdentity name={pkg.name} code={pkg.code} /></td>
                  <td style={{ maxWidth: 240 }}>
                    {pkg.cruiseOfferingIds.map(id => offeringById.get(id)?.offeringName ?? 'Dịch vụ thương mại').join(', ')}
                  </td>
                  <td className={styles.numericCell}><strong>{formatVndAmount(pkg.unitPriceVnd)}</strong></td>
                  <td className={styles.numericCell}>{formatVndAmount(pkg.commissionUnitVnd)}</td>
                  <td className={styles.numericCell}>{formatVndAmount(pkg.supplierPayableUnitVnd)}</td>
                  <td className={styles.nowrap}>
                    <Badge
                      label={pkg.frozen ? 'Đã khóa theo bản duyệt' : pkg.status === 'ACTIVE' ? 'Đang áp dụng' : pkg.status === 'INACTIVE' || pkg.status === 'RETIRED' ? 'Ngừng áp dụng' : 'Chưa xác định'}
                      tone={pkg.frozen || pkg.status !== 'ACTIVE' ? 'neutral' : 'success'}
                    />
                  </td>
                  {canEditPackages && (
                    <td className={styles.nowrap}>
                      {!pkg.frozen && (
                        <div className={styles.actionRow}>
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            onClick={() => {
                              setPkgCode(pkg.code)
                              setPkgName(pkg.name)
                              setPkgStatus(pkg.status === 'RETIRED' || pkg.status === 'INACTIVE' ? 'RETIRED' : 'ACTIVE')
                              setPkgOfferingIds([...pkg.cruiseOfferingIds])
                              setPkgModalError(null)
                              setPkgModal(pkg)
                            }}
                          >
                            Sửa
                          </Button>
                          <Button type="button" tone="danger" size="compact" autoWidth disabled={busy} onClick={() => setDeletePkgTarget(pkg)}>
                            Xóa
                          </Button>
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </DataTable>
          )}

          {/* Benefit comparison matrix across packages (no hardcoded 2-package limit) */}
          {packages.length > 0 && commercialOfferings.length > 0 && (
            <div className={styles.stack} style={{ gap: 8 }}>
              <strong style={{ fontSize: '0.875rem' }}>So sánh quyền lợi giữa các gói nghỉ dưỡng</strong>
              <DataTable
                label="Ma trận quyền lợi các gói nghỉ dưỡng"
                headers={['Dịch vụ / Hoạt động thương mại', ...packages.map(p => `${p.name} (${p.code})`)]}
                compact
              >
                {commercialOfferings.map(off => (
                  <tr key={off.id}>
                    <td><strong>{off.offeringName}</strong></td>
                    {packages.map(pkg => (
                      <td key={pkg.id} className={styles.nowrap}>
                        {pkg.cruiseOfferingIds.includes(off.id) ? (
                          <Badge label="Bao gồm" tone="success" />
                        ) : (
                          <span className={styles.metaText}>Không bao gồm</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </DataTable>
            </div>
          )}
        </div>
      </Panel>
      )}

      {/* PL-12: Cabin Pricing (Pricing & Economics workspace only) */}
      {mode === 'pricing-economics' && (
      <Panel title="Giá phòng theo hạng phòng (VND / phòng / chuyến)">
        {activePriceSyncPending && (
          <Notice
            tone={activePriceSyncPending.reconciled ? 'info' : 'warning'}
            title={
              activePriceSyncPending.reconciled
                ? 'Đã đối chiếu bảng giá với máy chủ'
                : 'Bảng giá đang chờ đối chiếu — tạm khóa lưu và gỡ giá'
            }
          >
            <div>{activePriceSyncPending.message}</div>
            {!activePriceSyncPending.reconciled && onReloadDetail && (
              <div style={{ marginTop: 8 }}>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  busy={reconcilingPrices}
                  onClick={() => void handleReconcilePrices()}
                >
                  Tải lại để đối chiếu
                </Button>
              </div>
            )}
          </Notice>
        )}
        {cruise.cabinTypes.length === 0 ? (
          <Empty title="Chưa có dữ liệu hạng phòng khả dụng cho tàu này" />
        ) : (
          <form className={styles.stack} onSubmit={handleSaveCabinPrices} noValidate>
            <div className={styles.desktopTableOnly}>
              <DataTable
                label="Bảng giá phòng theo hạng phòng"
                headers={['Hạng phòng', 'Số khách / phòng', 'Số phòng mở bán', 'Giá phòng / chuyến (VND)', 'Trạng thái', '']}
                numericColumns={[2, 3]}
                compact
                stickyLastColumn
              >
                {cruise.cabinTypes.map(ct => {
                  const syncStatus = activePriceSyncPending?.statuses[ct.cabinTypeId]
                  const syncBadge =
                    syncStatus === 'VERIFIED'
                      ? { label: 'Đã xác minh', tone: 'success' as const }
                      : syncStatus === 'UNKNOWN'
                        ? { label: 'Chưa xác định', tone: 'warning' as const }
                        : syncStatus === 'REJECTED'
                          ? { label: 'Bị từ chối', tone: 'error' as const }
                          : syncStatus === 'NOT_SENT'
                            ? { label: 'Chưa gửi', tone: 'neutral' as const }
                            : null
                  const draftRaw = (cabinPriceInputs[ct.cabinTypeId] ?? '').trim()
                  const draftPreview = /^\d+$/.test(draftRaw) && Number(draftRaw) > 0
                    ? formatVndAmount(Number(draftRaw))
                    : null
                  return (
                    <tr key={ct.cabinTypeId}>
                      <td><EntityIdentity name={ct.cabinTypeName} code={ct.cabinTypeCode} /></td>
                      <td className={styles.nowrap}>{ct.minOccupancy}–{ct.maxOccupancy} khách</td>
                      <td className={styles.numericCell}>{ct.totalInventory} phòng</td>
                      <td className={styles.numericCell}>
                        {canEditPricingAndCosts && !ct.frozen ? (
                          <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                            <input
                              id={`desktop-cabin-price-${ct.cabinTypeId}`}
                              type="text"
                              aria-label={`Giá phòng ${ct.cabinTypeName}`}
                              aria-invalid={Boolean(cabinPriceRowErrors[ct.cabinTypeId]) || undefined}
                              disabled={busy || savingPricesState || priceWritesLocked}
                              inputMode="numeric"
                              value={cabinPriceInputs[ct.cabinTypeId] ?? ''}
                              onChange={e => {
                                setCabinPriceInputs(prev => ({ ...prev, [ct.cabinTypeId]: e.target.value }))
                                setCabinPriceRowErrors(prev => ({ ...prev, [ct.cabinTypeId]: undefined }))
                                setEconStale(true)
                              }}
                              style={{ width: 150, textAlign: 'right' }}
                            />
                            {cabinPriceRowErrors[ct.cabinTypeId] ? (
                              <span role="alert" style={{ color: 'var(--danger, #b42318)', fontSize: '0.75rem' }}>
                                {cabinPriceRowErrors[ct.cabinTypeId]}
                              </span>
                            ) : draftPreview ? (
                              <span className={styles.metaText} style={{ fontSize: '0.75rem' }}>
                                {draftPreview}
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <strong>{formatVndAmount(ct.roomPriceVnd)}</strong>
                        )}
                      </td>
                      <td className={styles.nowrap}>
                        <div className={styles.actionRow}>
                          <Badge label={ct.priceConfigured ? 'Đã cấu hình' : 'Chưa đặt giá'} tone={ct.priceConfigured ? 'success' : 'warning'} />
                          {syncBadge && <Badge label={syncBadge.label} tone={syncBadge.tone} />}
                        </div>
                      </td>
                      <td className={styles.nowrap}>
                        {canEditPricingAndCosts && !ct.frozen && ct.priceConfigured && (
                          <Button
                            type="button"
                            tone="danger"
                            size="compact"
                            autoWidth
                            disabled={busy || savingPricesState || priceWritesLocked}
                            onClick={() => setDeletePriceTarget({ cabinTypeId: ct.cabinTypeId, cabinTypeName: ct.cabinTypeName })}
                          >
                            Gỡ giá
                          </Button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </DataTable>
            </div>

            <div className={styles.mobileCardList} aria-label="Bảng giá phòng theo hạng phòng (giao diện di động)">
              {cruise.cabinTypes.map(ct => {
                const syncStatus = activePriceSyncPending?.statuses[ct.cabinTypeId]
                const syncBadge =
                  syncStatus === 'VERIFIED'
                    ? { label: 'Đã xác minh', tone: 'success' as const }
                    : syncStatus === 'UNKNOWN'
                      ? { label: 'Chưa xác định', tone: 'warning' as const }
                      : syncStatus === 'REJECTED'
                        ? { label: 'Bị từ chối', tone: 'error' as const }
                        : syncStatus === 'NOT_SENT'
                          ? { label: 'Chưa gửi', tone: 'neutral' as const }
                          : null
                const draftRaw = (cabinPriceInputs[ct.cabinTypeId] ?? '').trim()
                const draftPreview = /^\d+$/.test(draftRaw) && Number(draftRaw) > 0
                  ? formatVndAmount(Number(draftRaw))
                  : null
                return (
                  <div key={ct.cabinTypeId} className={styles.readinessCard}>
                    <div className={styles.cardHeaderRow}>
                      <EntityIdentity name={ct.cabinTypeName} code={ct.cabinTypeCode} />
                      <div className={styles.actionRow}>
                        <Badge label={ct.priceConfigured ? 'Đã cấu hình' : 'Chưa đặt giá'} tone={ct.priceConfigured ? 'success' : 'warning'} />
                        {syncBadge && <Badge label={syncBadge.label} tone={syncBadge.tone} />}
                      </div>
                    </div>
                    <div className={styles.metaText}>
                      {ct.minOccupancy}–{ct.maxOccupancy} khách / phòng · {ct.totalInventory} phòng mở bán · Hiện hành: <strong>{formatVndAmount(ct.roomPriceVnd)}</strong>
                    </div>
                    {canEditPricingAndCosts && !ct.frozen ? (
                      <div className={styles.formStack} style={{ gap: 8, marginTop: 6 }}>
                        <Field
                          htmlFor={`mobile-cabin-price-${ct.cabinTypeId}`}
                          label={`Giá phòng / chuyến (VND) — ${ct.cabinTypeName}`}
                          hint={draftPreview ? `Hiển thị: ${draftPreview}` : 'Nhập số nguyên VND (không dùng dấu phân cách).'}
                          error={cabinPriceRowErrors[ct.cabinTypeId]}
                        >
                          <input
                            id={`mobile-cabin-price-${ct.cabinTypeId}`}
                            type="text"
                            aria-label={`Giá phòng ${ct.cabinTypeName} (di động)`}
                            disabled={busy || savingPricesState || priceWritesLocked}
                            inputMode="numeric"
                            value={cabinPriceInputs[ct.cabinTypeId] ?? ''}
                            onChange={e => {
                              setCabinPriceInputs(prev => ({ ...prev, [ct.cabinTypeId]: e.target.value }))
                              setCabinPriceRowErrors(prev => ({ ...prev, [ct.cabinTypeId]: undefined }))
                              setEconStale(true)
                            }}
                          />
                        </Field>
                        {ct.priceConfigured && (
                          <div className={styles.actionRow}>
                            <Button
                              type="button"
                              tone="danger"
                              size="compact"
                              autoWidth
                              disabled={busy || savingPricesState || priceWritesLocked}
                              onClick={() => setDeletePriceTarget({ cabinTypeId: ct.cabinTypeId, cabinTypeName: ct.cabinTypeName })}
                            >
                              Gỡ giá
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className={styles.metaText} style={{ marginTop: 4 }}>
                        Giá phòng: <strong>{formatVndAmount(ct.roomPriceVnd)}</strong>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
            {canEditPricingAndCosts && (
              <div className={styles.actionRow}>
                <Button
                  type="submit"
                  tone="primary"
                  size="compact"
                  autoWidth
                  busy={savingPricesState}
                  disabled={busy || priceWritesLocked}
                >
                  {activePriceSyncPending?.reconciled ? 'Xác nhận lưu phần còn lại' : 'Lưu bảng giá phòng'}
                </Button>
              </div>
            )}
          </form>
        )}
      </Panel>
      )}

      {/* PL-12: Costs (Derived read-only vs MANUAL editable) */}
      {mode === 'pricing-economics' && (() => {
        const totalEstimatedCostVnd = costs.reduce((sum, c) => sum + c.estimatedVnd, 0)
        const settledCosts = costs.filter(c => c.actualVnd !== null)
        const totalActualCostVnd = settledCosts.reduce((sum, c) => sum + (c.actualVnd ?? 0), 0)
        return (
      <Panel
        title={`Dự toán chi phí chuyến (${costs.length} khoản mục)`}
        subtitle={!costsError && costs.length > 0 ? `Tổng chi phí dự toán hiện tại: ${formatVndAmount(totalEstimatedCostVnd)}` : undefined}
        actions={
          canEditPricingAndCosts ? (
            <Button
              type="button"
              tone="primary"
              size="compact"
              autoWidth
              onClick={() => {
                setCostGroup('OPERATION')
                setCostType('FUEL')
                setCostDesc('')
                setCostEst('')
                setCostModal('create')
              }}
            >
              Thêm chi phí thủ công
            </Button>
          ) : undefined
        }
      >
        {costsError && costs.length === 0 ? (
          <Notice tone="error" title="Không thể tải chi phí chuyến">
            <div className={styles.cardHeaderRow}>
              <span>{costsError} Dữ liệu chi phí chưa được đồng bộ — không coi là 0 VND.</span>
              {onReloadSection && (
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={onReloadSection}>
                  Thử tải lại
                </Button>
              )}
            </div>
          </Notice>
        ) : costs.length === 0 ? (
          <Empty title="Chưa có khoản mục chi phí nào" />
        ) : (
          <div className={styles.stack}>
            {costsError && (
              <Notice tone="warning" title="Chưa đồng bộ được trạng thái xác minh từ Bộ phận tài chính">
                <div className={styles.cardHeaderRow}>
                  <span>{costsError} Tạm khóa thao tác nộp duyệt cho đến khi tải lại thành công.</span>
                  {onReloadSection && (
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={onReloadSection}>
                      Thử tải lại
                    </Button>
                  )}
                </div>
              </Notice>
            )}
          <DataTable
            label="Bảng dự toán chi phí chuyến"
            headers={['Nhóm chi phí', 'Loại chi phí', 'Mô tả', 'Nguồn tạo', 'Dự toán (VND)', 'Thực tế (VND)', '']}
            numericColumns={[4, 5]}
            compact
            stickyLastColumn
          >
            {costs.map(c => {
              const isManual = c.derivedSource === 'MANUAL'
              const isLockedByFinance = c.verificationStatus === 'SUBMITTED' || c.verificationStatus === 'VERIFIED'
              const verTone =
                c.verificationStatus === 'VERIFIED'
                  ? 'success'
                  : c.verificationStatus === 'SUBMITTED'
                    ? 'info'
                    : c.verificationStatus === 'RETURNED'
                      ? 'warning'
                      : 'neutral'
              return (
                <tr key={c.id}>
                  <td className={styles.nowrap}>{COST_GROUP_LABELS[c.costGroup]}</td>
                  <td className={styles.nowrap}>{COST_TYPE_LABELS[c.costType]}</td>
                  <td>
                    <div>{formatCruiseCostDescriptionVi(c.description)}</div>
                    {c.evidenceRef && (
                      <div className={styles.metaText} style={{ marginTop: 4 }}>
                        Chứng từ: <strong>{c.evidenceRef}</strong>
                      </div>
                    )}
                    {c.verificationStatus === 'RETURNED' && c.returnReason && (
                      <div className={styles.metaText} style={{ color: 'var(--warn, #995700)', marginTop: 4 }}>
                        Lý do tài chính trả lại: {c.returnReason}
                        {c.returnedAt ? ` (${formatVnDateTime(c.returnedAt)})` : ''}
                      </div>
                    )}
                  </td>
                  <td className={styles.nowrap}>
                    <Badge label={isManual ? 'Nhập thủ công' : 'Tự động từ kế hoạch'} tone={isManual ? 'neutral' : 'success'} />
                  </td>
                  <td className={styles.numericCell}><strong>{formatVndAmount(c.estimatedVnd)}</strong></td>
                  <td className={styles.numericCell}>
                    <div>{c.actualVnd !== null ? formatVndAmount(c.actualVnd) : 'Chưa quyết toán'}</div>
                    {c.verificationStatus && (c.actualVnd !== null || c.verificationStatus !== 'UNVERIFIED') && (
                      <div style={{ marginTop: 4 }}>
                        <Badge label={COST_VERIFICATION_STATUS_LABELS[c.verificationStatus]} tone={verTone} />
                        {c.verificationStatus === 'VERIFIED' && c.verifiedAt && (
                          <div className={styles.metaText} style={{ marginTop: 2 }}>
                            Đã duyệt: {formatVnDateTime(c.verifiedAt)}
                          </div>
                        )}
                      </div>
                    )}
                  </td>
                  <td>
                    <div className={styles.actionRow}>
                      {canEditPricingAndCosts && isManual && !isLockedByFinance && (
                        <>
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            onClick={() => {
                              setCostGroup(c.costGroup)
                              setCostType(c.costType)
                              setCostDesc(c.description)
                              setCostEst(String(c.estimatedVnd))
                              setCostModal(c)
                            }}
                          >
                            Sửa
                          </Button>
                          <Button type="button" tone="danger" size="compact" autoWidth disabled={busy} onClick={() => setDeleteCostTarget(c)}>
                            Xóa
                          </Button>
                        </>
                      )}
                      {canEditActualCosts && !isLockedByFinance && !costsError && (
                        <>
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            disabled={busy}
                            onClick={() => {
                              setActualCostTarget(c)
                              setActualCostMode('draft')
                              setActualCostInput(c.actualVnd !== null ? String(c.actualVnd) : String(c.estimatedVnd))
                              setActualCostEvidenceRef(c.evidenceRef ?? '')
                              setActualCostNote('')
                              setActualCostError(null)
                              setActualCostFieldErrors({})
                            }}
                          >
                            {c.actualVnd !== null ? 'Sửa thực tế' : 'Nhập thực tế'}
                          </Button>
                          <Button
                            type="button"
                            tone="primary"
                            size="compact"
                            autoWidth
                            disabled={busy}
                            onClick={() => {
                              setActualCostTarget(c)
                              setActualCostMode('submit')
                              setActualCostInput(c.actualVnd !== null ? String(c.actualVnd) : String(c.estimatedVnd))
                              setActualCostEvidenceRef(c.evidenceRef ?? '')
                              setActualCostNote('')
                              setActualCostError(null)
                              setActualCostFieldErrors({})
                            }}
                          >
                            Nộp duyệt
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
            <tr style={{ background: 'var(--surface-warm, #f3ebdd)', borderTop: '2px solid var(--border-soft, #d5e0e4)' }}>
              <td colSpan={4}>
                <strong>Tổng chi phí dự toán ({costs.length} khoản mục)</strong>
              </td>
              <td className={styles.numericCell}>
                <strong>{formatVndAmount(totalEstimatedCostVnd)}</strong>
              </td>
              <td className={styles.numericCell}>
                {settledCosts.length > 0 ? <strong>{formatVndAmount(totalActualCostVnd)}</strong> : 'Chưa quyết toán'}
              </td>
              <td />
            </tr>
          </DataTable>
          </div>
        )}
      </Panel>
        )
      })()}

      {/* TASK 04: Responsive Economics Workspace — Side-by-side Assumptions + KPIs, Full-width Scenario Comparison below */}
      {mode === 'pricing-economics' && (() => {
        return (
      <Panel title="Dự đoán kết quả kinh doanh & điểm hòa vốn">
        <div className={styles.stack}>
        <div className={styles.itinerarySplit}>
          {/* Left: Scenario Assumptions */}
          <div className={styles.schematicBox}>
            <div className={styles.cardHeaderRow}>
              <strong>Giả định kịch bản kinh doanh</strong>
              {econStale && <Badge label="Chưa cập nhật" tone="warning" />}
            </div>
            <p className={styles.metaText} style={{ margin: '0 0 8px' }}>
              Để trống tất cả số phòng để xem các mức công suất tiêu chuẩn. Khi nhập số phòng, chỉ các hạng có số lượng lớn hơn 0 được tính và tổng lượt khách chọn gói phải nằm trong sức chứa tối thiểu–tối đa của các phòng đã nhập.
            </p>
            <form className={styles.formStack} onSubmit={handleEvaluateEconomics} noValidate>
              <Field error={assumptionErrors['econ-profit']} htmlFor="econ-profit" label="Lợi nhuận mục tiêu (VND)">
                <input
                  id="econ-profit"
                  type="text" disabled={busy || econBusy}
                  value={targetProfitVnd}
                  onChange={e => { setTargetProfitVnd(e.target.value); setEconStale(true) }}
                />
              </Field>
              {cruise.cabinTypes.map(ct => (
                <Field error={assumptionErrors['sc-room-' + ct.cabinTypeId]} key={ct.cabinTypeId} htmlFor={`sc-room-${ct.cabinTypeId}`} label={`Số phòng ${ct.cabinTypeName} (tối đa ${ct.totalInventory})`}>
                  <input
                    id={`sc-room-${ct.cabinTypeId}`}
                    type="text" inputMode="numeric" disabled={busy || econBusy}
                    placeholder={`Tối đa: ${ct.totalInventory} phòng`}
                    value={scenarioRooms[ct.cabinTypeId] ?? ''}
                    onChange={e => { setScenarioRooms(prev => ({ ...prev, [ct.cabinTypeId]: e.target.value })); setEconStale(true) }}
                  />
                </Field>
              ))}
              {(() => {
                if (!hasRoomInput || Object.values(assumptionErrors).some(Boolean)) return null
                const enteredRooms = cruise.cabinTypes.reduce((sum, ct) => {
                  const raw = scenarioRooms[ct.cabinTypeId]?.trim()
                  const n = raw ? Number(raw) : 0
                  return sum + (Number.isFinite(n) && n > 0 ? n : 0)
                }, 0)
                const minRoomPax = cruise.cabinTypes.reduce((sum, ct) => {
                  const raw = scenarioRooms[ct.cabinTypeId]?.trim()
                  const n = raw ? Number(raw) : 0
                  return sum + (Number.isFinite(n) && n > 0 ? n * ct.minOccupancy : 0)
                }, 0)
                const maxRoomPax = cruise.cabinTypes.reduce((sum, ct) => {
                  const raw = scenarioRooms[ct.cabinTypeId]?.trim()
                  const n = raw ? Number(raw) : 0
                  return sum + (Number.isFinite(n) && n > 0 ? n * ct.maxOccupancy : 0)
                }, 0)
                const enteredPkgPax = activePackages.reduce((sum, p) => {
                  const raw = scenarioPax[p.id]?.trim()
                  const n = raw ? Number(raw) : 0
                  return sum + (Number.isFinite(n) && n > 0 ? n : 0)
                }, 0)
                const belowMin = enteredPkgPax > 0 && enteredPkgPax < minRoomPax
                const aboveMax = enteredPkgPax > 0 && enteredPkgPax > maxRoomPax
                return (
                  <p className={styles.metaText} style={{ margin: 0 }}>
                    Quy mô giả định: <strong>{enteredRooms}</strong> phòng (sức chứa {minRoomPax}–{maxRoomPax} khách)
                    {enteredPkgPax > 0 ? ` · ${enteredPkgPax} lượt khách chọn gói` : ''}
                    {belowMin ? ' — lưu ý số khách chọn gói đang thấp hơn mức tối thiểu theo số phòng.' : aboveMax ? ' — lưu ý số khách chọn gói vượt sức chứa tối đa của số phòng.' : ' (số khách và doanh thu chính thức sẽ do hệ thống tính).'}
                  </p>
                )
              })()}
              {activePackages.map(pkg => (
                <Field error={assumptionErrors['sc-pkg-' + pkg.id]} key={pkg.id} htmlFor={`sc-pkg-${pkg.id}`} label={`Số khách chọn ${pkg.name}`}>
                  <input
                    id={`sc-pkg-${pkg.id}`}
                    type="text" inputMode="numeric" disabled={busy || econBusy}
                    placeholder="Số khách"
                    value={scenarioPax[pkg.id] ?? ''}
                    onChange={e => { setScenarioPax(prev => ({ ...prev, [pkg.id]: e.target.value })); setEconStale(true) }}
                  />
                </Field>
              ))}
              <div className={styles.actionRow}>
                <Button type="submit" tone="primary" autoWidth busy={econBusy} disabled={busy}>
                  {econBusy ? 'Đang dự đoán kết quả…' : 'Dự đoán kết quả'}
                </Button>
                <Button
                  type="button"
                  tone="secondary"
                  autoWidth
                  disabled={busy || econBusy}
                  onClick={() => {
                    setTargetProfitVnd('0')
                    setScenarioRooms({})
                    setScenarioPax({})
                    setEconError(null)
                    setEconStale(true)
                  }}
                >
                  Đặt lại giả định
                </Button>
              </div>
            </form>
          </div>

          {/* Right: Canonical Economics KPIs & Cashflow Details */}
          <div ref={econResultRef} className={styles.stack} style={{ scrollMarginTop: 84 }}>
            {econError && (
              <Notice tone="error" title="Không thể dự đoán kết quả">
                {econError}
              </Notice>
            )}
            {econBusy ? (
              <Panel>
                <Loading label="Đang tính dự đoán kết quả kinh doanh…" />
              </Panel>
            ) : !econReport ? (
              <Panel>
                <Empty title="Chưa có kết quả dự đoán">
                  <p style={{ margin: '8px 0 0' }}>Giữ mặc định hoặc nhập giả định kịch bản bên trái rồi bấm "Dự đoán kết quả" để xem lợi nhuận, dòng tiền và điểm hòa vốn từ hệ thống.</p>
                </Empty>
              </Panel>
            ) : (
            <div className={styles.stack}>
              <div className={styles.cardHeaderRow}>
                <span className={styles.metaText}>
                  <strong>Kịch bản đang hiển thị:</strong>{' '}
                  {econReport.statedScenario
                    ? 'Theo số phòng đã nhập'
                    : 'Các mức công suất tiêu chuẩn'}
                </span>
                {econStale && <Badge label="Kết quả đã cũ — cần tính lại" tone="warning" />}
              </div>
              {econStale && (
                <Notice tone="warning" title="Giả định hoặc bảng giá vừa thay đổi">
                  Kết quả dưới đây là của lần tính trước. Hãy bấm "Dự đoán kết quả" để cập nhật.
                </Notice>
              )}
              {econReport.statedScenario && !econReport.statedScenario.feasible && (
                <Notice tone="warning" title="Kịch bản giả định hiện chưa khả thi">
                  <p style={{ margin: 0 }}>
                    {scenarioReason(econReport.statedScenario.infeasibilityReason, offeringById, cruise.cabinTypes)}
                  </p>
                </Notice>
              )}
              {(() => {
                const feasibleOccupancy = econReport.occupancyScenarios.filter(s => s.feasible)
                const refScenario = econReport.statedScenario?.feasible
                  ? econReport.statedScenario
                  : feasibleOccupancy[feasibleOccupancy.length - 1] ?? null
                const refProfit = refScenario?.projectedProfitVnd ?? null
                const refRevenue = refScenario?.projectedCompanyRevenueVnd ?? null
                const isLoss = refProfit !== null && refProfit < 0
                return (
              <div className={styles.kpiGrid}>
                <div className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Lợi nhuận dự kiến</span>
                  <span className={styles.kpiValue} style={isLoss ? { color: 'var(--danger, #b42318)' } : undefined}>
                    {refProfit !== null ? formatVndAmount(refProfit) : '—'}
                  </span>
                  {isLoss && <Badge label="Lỗ dự kiến" tone="error" />}
                  <span className={styles.metaText}>
                    {econReport.statedScenario
                      ? econReport.statedScenario.feasible
                        ? `Theo giả định · ${econReport.statedScenario.passengers} khách`
                        : 'Kịch bản giả định chưa khả thi'
                      : refScenario
                        ? `Mốc ${refScenario.occupancyPercent}% công suất · ${refScenario.passengers} khách`
                        : 'Xem bảng các mức công suất bên dưới'}
                  </span>
                </div>
                <div className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Doanh thu công ty</span>
                  <span className={styles.kpiValue}>
                    {refRevenue !== null ? formatVndAmount(refRevenue) : '—'}
                  </span>
                  <span className={styles.metaText}>
                    {econReport.statedScenario ? 'Phòng + hoa hồng gói (theo giả định)' : refScenario ? `Phòng + hoa hồng (mốc ${refScenario.occupancyPercent}%)` : 'Phòng + hoa hồng gói'}
                  </span>
                </div>
                <div className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Tổng chi phí dự toán</span>
                  <span className={styles.kpiValue}>
                    {econReport.totalCostVnd === null || econReport.blockers.some(code => /^(MANAGEMENT|OPERATION)_COST_MISSING/.test(code))
                      ? 'Chưa đủ dữ liệu'
                      : formatVndAmount(econReport.totalCostVnd)}
                  </span>
                  <span className={styles.metaText}>Trần khách: {econReport.effectiveMaxPassengers}</span>
                </div>
                <div className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>
                    {(econReport.statedMixBreakEven?.targetProfitVnd ?? 0) === 0 ? 'Hòa vốn cơ cấu hiện tại' : 'Đạt lợi nhuận mục tiêu (cơ cấu hiện tại)'}
                  </span>
                  <span className={styles.kpiValue}>
                    {econReport.statedMixBreakEven?.minimumPassengers != null ? `${econReport.statedMixBreakEven.minimumPassengers} khách` : 'Không đạt trong sức chứa'}
                  </span>
                  <span className={styles.metaText}>
                    {formatBreakEvenStatusLabel(econReport.statedMixBreakEven?.feasibilityStatus)}
                  </span>
                </div>
              </div>
                )
              })()}

              {econReport.blockers.length > 0 && (
                <Notice tone="warning" title="Lưu ý dữ liệu đầu vào dự đoán">
                  <ul>{econReport.blockers.map((reason, i) => <li key={i}>{scenarioReason(reason, offeringById, cruise.cabinTypes)}</li>)}</ul>
                </Notice>
              )}

              {/* Explanatory cashflow, cost breakdown & theoretical break-even details */}
              {(econReport.statedScenario?.feasible || econReport.optimisticBreakEven || econReport.managementCostVnd !== null || econReport.operationCostVnd !== null) && (() => {
                const sc = econReport.statedScenario?.feasible ? econReport.statedScenario : null
                const roomRev = sc?.projectedRoomRevenueVnd ?? 0
                const pkgGross = sc?.projectedGrossPackageVnd ?? 0
                const companyRev = sc?.projectedCompanyRevenueVnd ?? 0
                const supplierPayable = sc?.projectedSupplierPayableVnd ?? 0
                const totalCostVal = sc?.totalCostVnd ?? econReport.totalCostVnd ?? 0
                const grossTotal = roomRev + pkgGross
                const maxVal = Math.max(grossTotal, companyRev, supplierPayable, totalCostVal, 1)
                const pct = (v: number) => `${Math.max(2, Math.min(100, Math.round((Math.max(0, v) / maxVal) * 100)))}%`
                return (
                  <details className={styles.readinessCard}>
                    <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: '0.875rem' }}>
                      Chi tiết chi phí, dòng tiền & hòa vốn tối ưu lý thuyết
                    </summary>
                    <div className={styles.stack} style={{ marginTop: 10 }}>
                      <div className={styles.barChartList}>
                        {sc && (
                          <>
                            <div className={styles.barRow}>
                              <div className={styles.barRowHeader}><span>Tổng thu gộp (Phòng + Gói)</span><strong>{formatVndAmount(grossTotal)}</strong></div>
                              <div className={styles.barTrack}><div className={styles.barFill} style={{ width: pct(grossTotal) }} /></div>
                            </div>
                            <div className={styles.barRow}>
                              <div className={styles.barRowHeader}><span>Khoản phải trả đối tác</span><strong>{formatVndAmount(supplierPayable)}</strong></div>
                              <div className={styles.barTrack}><div className={`${styles.barFill} ${styles.barFillMuted}`} style={{ width: pct(supplierPayable) }} /></div>
                            </div>
                          </>
                        )}
                        <div className={styles.barRow}>
                          <div className={styles.barRowHeader}><span>Tổng chi phí (Quản lý {formatVndAmount(econReport.managementCostVnd)} + Vận hành {formatVndAmount(econReport.operationCostVnd)})</span><strong>{formatVndAmount(totalCostVal)}</strong></div>
                          <div className={styles.barTrack}><div className={`${styles.barFill} ${styles.barFillWarning}`} style={{ width: pct(totalCostVal) }} /></div>
                        </div>
                      </div>
                      {econReport.optimisticBreakEven && (
                        <div className={styles.metaText}>
                          <strong>Hòa vốn tối ưu (lý thuyết):</strong> {econReport.optimisticBreakEven.minimumPassengers ?? '—'} khách ({formatBreakEvenStatusLabel(econReport.optimisticBreakEven.feasibilityStatus)}) — khác với hòa vốn cơ cấu hiện tại vì giả định ưu tiên bán hết hạng biên lợi nhuận cao trước.
                        </div>
                      )}
                    </div>
                  </details>
                )
              })()}
            </div>
            )}
          </div>
        </div>

        {/* Full-width Scenario Comparison Table below the 2-column split */}
        {econReport && (econReport.statedScenario || econReport.occupancyScenarios.length > 0) && (
          <div className={styles.stack} style={{ gap: 8 }}>
            <strong>So sánh các kịch bản công suất & lợi nhuận dự kiến</strong>
            <DataTable
              label="So sánh các kịch bản công suất & lợi nhuận dự kiến"
              headers={['Kịch bản', 'Cơ cấu phòng / gói', 'Số khách', 'Doanh thu công ty', 'Lợi nhuận dự kiến', 'Khả thi']}
              numericColumns={[2, 3, 4]}
            >
              {[...(econReport.statedScenario ? [econReport.statedScenario] : []), ...econReport.occupancyScenarios].map((sc, idx) => {
                const roomParts = Object.entries(sc.roomAllocationByType).map(([k, v]) => {
                  const room = cruise.cabinTypes.find(c => c.cabinTypeId === k || c.cabinTypeCode === k)
                  return (room?.cabinTypeName ?? 'Hạng phòng') + ': ' + v + ' phòng'
                })
                const pkgParts = Object.entries(sc.packageAllocation).map(([k, v]) => {
                  const pkg = packages.find(p => p.id === k || p.code === k)
                  return (pkg?.name ?? 'Gói dịch vụ') + ': ' + v + ' khách'
                })
                const mixSummary = [...roomParts, ...pkgParts].join(', ') || 'Chưa có phân bổ'
                return (
                  <tr key={`${sc.label}-${idx}`}>
                    <td className={styles.nowrap}><strong>{sc === econReport.statedScenario ? 'Theo giả định' : sc.occupancyPercent + '% công suất'}</strong></td>
                    <td><span className={styles.metaText}>{mixSummary}</span></td>
                    <td className={styles.numericCell}>{sc.passengers}</td>
                    <td className={styles.numericCell}>{sc.feasible ? formatVndAmount(sc.projectedCompanyRevenueVnd) : '—'}</td>
                    <td className={styles.numericCell}>
                      {sc.feasible ? (
                        <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                          <strong style={sc.projectedProfitVnd !== null && sc.projectedProfitVnd < 0 ? { color: 'var(--danger, #b42318)' } : undefined}>
                            {formatVndAmount(sc.projectedProfitVnd)}
                          </strong>
                          {sc.projectedProfitVnd !== null && sc.projectedProfitVnd < 0 && (
                            <Badge label="Lỗ dự kiến" tone="error" />
                          )}
                        </div>
                      ) : '—'}
                    </td>
                    <td>
                      <Badge label={sc.feasible ? 'Khả thi' : 'Chưa khả thi'} tone={sc.feasible ? 'success' : 'error'} />
                      <details>
                        <summary>{sc.feasible ? 'Xem dự toán' : 'Xem lý do'}</summary>
                        {!sc.feasible && <p>{scenarioReason(sc.infeasibilityReason, offeringById, cruise.cabinTypes)}</p>}
                        {sc.feasible && <>
                        <p>Doanh thu công ty = doanh thu phòng + hoa hồng gói. Lợi nhuận = doanh thu công ty − tổng chi phí.</p>
                        <p>Doanh thu phòng {formatVndAmount(sc.projectedRoomRevenueVnd)}</p>
                        <p>Giá trị gói {formatVndAmount(sc.projectedGrossPackageVnd)}</p>
                        <p>Hoa hồng {formatVndAmount(sc.projectedCommissionVnd)}</p>
                        <p>Phải trả đối tác {formatVndAmount(sc.projectedSupplierPayableVnd)}</p>
                        <p>Tổng chi phí {formatVndAmount(sc.totalCostVnd)}</p>
                        <strong>Lợi nhuận dự kiến {formatVndAmount(sc.projectedProfitVnd)}</strong>
                        </>}
                      </details>
                    </td>
                  </tr>
                )
              })}
            </DataTable>
          </div>
        )}
        </div>
      </Panel>
        )
      })()}

      {/* Package Modal */}
      {pkgModal && (() => {
        const selectedPkgOfferings = commercialOfferings.filter(o => pkgOfferingIds.includes(o.id))
        const estUnitPriceVnd = selectedPkgOfferings.reduce((sum, o) => sum + o.pricePerPassengerVnd, 0)
        const estCommissionVnd = selectedPkgOfferings.reduce(
          (sum, o) => sum + computeHalfUpCommissionVnd(o.pricePerPassengerVnd, o.commissionRate).commissionVnd,
          0,
        )
        const estSupplierPayableVnd = Math.max(0, estUnitPriceVnd - estCommissionVnd)
        const pkgDirty =
          pkgModal === 'create'
            ? Boolean(pkgCode.trim() || pkgName.trim() || pkgOfferingIds.length > 0)
            : (
              pkgName.trim() !== pkgModal.name.trim()
              || pkgStatus !== (pkgModal.status === 'RETIRED' || pkgModal.status === 'INACTIVE' ? 'RETIRED' : 'ACTIVE')
              || pkgOfferingIds.length !== pkgModal.cruiseOfferingIds.length
              || pkgOfferingIds.some(id => !pkgModal.cruiseOfferingIds.includes(id))
            )
        return (
        <Modal
          title={pkgModal === 'create' ? 'Tạo gói dịch vụ mới' : `Chỉnh sửa gói ${pkgModal.code}`}
          onClose={() => { if (!busy) { setPkgModal(null); setPkgModalError(null) } }}
          busy={busy}
          dirty={pkgDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => { setPkgModal(null); setPkgModalError(null) }}>Hủy</Button>
              <Button type="submit" form="cc-pkg-form" tone="primary" autoWidth busy={busy}>Lưu gói dịch vụ</Button>
            </div>
          }
        >
          <form id="cc-pkg-form" className={styles.formStack} onSubmit={handleSavePackage} noValidate>
            {pkgModalError && (
              <Notice tone="error" title="Không thể lưu gói dịch vụ">
                {pkgModalError}
              </Notice>
            )}
            {pkgModal === 'create' && (
              <Field
                htmlFor="pkg-code"
                label="Mã gói *"
                hint="A–Z, 0–9, _, ., - (bắt đầu bằng chữ/số, tối đa 60 ký tự)"
                error={pkgCode.trim() && !isValidPlanningCode(pkgCode) ? 'Mã gói không đúng định dạng quy định.' : undefined}
              >
                <div className={styles.actionRow}>
                  <input
                    id="pkg-code"
                    type="text"
                    maxLength={60}
                    value={pkgCode}
                    onChange={e => setPkgCode(e.target.value)}
                    disabled={busy}
                  />
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    autoWidth
                    disabled={busy}
                    onClick={() => setPkgCode(suggestBusinessCode(pkgName, 'PKG'))}
                  >
                    Gợi ý mã
                  </Button>
                </div>
              </Field>
            )}
            <Field htmlFor="pkg-name" label="Tên gói dịch vụ *" hint={`${pkgName.length} / 200 ký tự`}>
              <input id="pkg-name" type="text" maxLength={200} value={pkgName} onChange={e => setPkgName(e.target.value)} disabled={busy} />
            </Field>
            {pkgModal !== 'create' && (
              <Field
                htmlFor="pkg-status"
                label="Trạng thái áp dụng"
                hint="Chọn Ngừng áp dụng để tạm đóng gói nghỉ dưỡng khỏi mở bán mà vẫn giữ lịch sử cấu hình."
              >
                <select
                  id="pkg-status"
                  value={pkgStatus}
                  disabled={busy}
                  onChange={e => setPkgStatus(e.target.value as 'ACTIVE' | 'RETIRED')}
                >
                  <option value="ACTIVE">Đang áp dụng</option>
                  <option value="RETIRED">Ngừng áp dụng</option>
                </select>
              </Field>
            )}
            <div className={styles.stack} style={{ gap: 6 }}>
              <strong style={{ fontSize: '0.875rem' }}>Chọn dịch vụ / hoạt động thương mại trong gói *</strong>
              <p className={styles.metaText} style={{ margin: 0 }}>
                Giá gói được tổng hợp từ đơn giá dịch vụ đã duyệt; hoa hồng công ty đã nằm trong đơn giá dịch vụ.
              </p>
              {commercialOfferings.map(off => (
                <label key={off.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem' }}>
                  <input
                    type="checkbox"
                    checked={pkgOfferingIds.includes(off.id)}
                    onChange={() => togglePkgOffering(off.id)}
                  />
                  <span>{off.offeringName} ({formatVndAmount(off.pricePerPassengerVnd)}/khách · HH {(off.commissionRate * 100).toFixed(1)}%)</span>
                </label>
              ))}
            </div>
            {selectedPkgOfferings.length > 0 && (
              <div className={styles.readinessCard}>
                <div className={styles.metaText}>
                  Ước tính nhanh ({selectedPkgOfferings.length} dịch vụ — hệ thống chốt giá chính xác khi lưu):{' '}
                  <strong>{formatVndAmount(estUnitPriceVnd)}/khách</strong> · Hoa hồng: <strong>{formatVndAmount(estCommissionVnd)}</strong> · Trả đối tác: <strong>{formatVndAmount(estSupplierPayableVnd)}</strong>
                </div>
              </div>
            )}
          </form>
        </Modal>
        )
      })()}

      {/* Cost Modal */}
      {costModal && (
        <Modal
          title={costModal === 'create' ? 'Thêm khoản chi phí thủ công' : 'Cập nhật chi phí thủ công'}
          onClose={() => { if (!busy) { setCostModal(null); setCostModalError(null) } }}
          busy={busy}
          dirty={
            costModal === 'create'
              ? Boolean(costDesc.trim() || costEst.trim())
              : (costDesc.trim() !== costModal.description.trim() || costEst.trim() !== String(costModal.estimatedVnd))
          }
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => { setCostModal(null); setCostModalError(null) }}>Hủy</Button>
              <Button type="submit" form="cc-cost-form" tone="primary" autoWidth busy={busy}>Lưu chi phí</Button>
            </div>
          }
        >
          <form id="cc-cost-form" className={styles.formStack} onSubmit={handleSaveCost} noValidate>
            {costModalError && (
              <Notice tone="error" title="Không thể lưu khoản chi phí">
                {costModalError}
              </Notice>
            )}
            {costModal === 'create' && (
              <div className={styles.formGrid}>
                <Field htmlFor="cost-grp" label="Nhóm chi phí *">
                  <select id="cost-grp" value={costGroup} onChange={e => setCostGroup(e.target.value as CostGroup)}>
                    <option value="OPERATION">Chi phí vận hành chuyến</option>
                  </select>
                </Field>
                <Field htmlFor="cost-type" label="Loại chi phí *">
                  <select id="cost-type" value={costType} onChange={e => setCostType(e.target.value as CostType)}>
                    <option value="FUEL">Nhiên liệu vận hành</option>
                    <option value="OTHER">Chi phí vận hành khác</option>
                  </select>
                </Field>
              </div>
            )}
            <Field htmlFor="cost-desc" label="Mô tả khoản mục *" hint={`${costDesc.length} / 300 ký tự`}>
              <input id="cost-desc" type="text" maxLength={300} value={costDesc} onChange={e => setCostDesc(e.target.value)} />
            </Field>
            <Field
              htmlFor="cost-est"
              label="Số tiền dự toán (VND) *"
              hint={/^\d+$/.test(costEst.trim()) ? `Hiển thị: ${formatVndAmount(Number(costEst.trim()))}` : 'Nhập số nguyên không âm, không dấu phân cách.'}
            >
              <input id="cost-est" type="text" inputMode="numeric" value={costEst} onChange={e => setCostEst(e.target.value)} />
            </Field>
          </form>
        </Modal>
      )}
      {deletePriceTarget && (
        <Modal
          title="Xác nhận gỡ giá phòng"
          onClose={() => { if (!busy) setDeletePriceTarget(null) }}
          busy={busy}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setDeletePriceTarget(null)}>Hủy</Button>
              <Button
                type="button"
                tone="danger"
                autoWidth
                busy={busy}
                onClick={async () => {
                  const target = deletePriceTarget
                  setDeletePriceTarget(null)
                  await handleDeleteCabinPrice(target.cabinTypeId, target.cabinTypeName)
                }}
              >
                Xác nhận gỡ giá
              </Button>
            </div>
          }
        >
          <p style={{ margin: 0 }}>
            Gỡ giá phòng của hạng <strong>{deletePriceTarget.cabinTypeName}</strong> khỏi chuyến <strong>{cruise.code}</strong>? Dự toán và trạng thái rà soát sẽ cần được cập nhật lại sau khi gỡ.
          </p>
        </Modal>
      )}
      {deletePkgTarget && (
        <Modal
          title="Xác nhận xóa gói dịch vụ"
          onClose={() => { if (!busy) setDeletePkgTarget(null) }}
          busy={busy}
          protectChanges={false}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setDeletePkgTarget(null)}>Hủy</Button>
              <Button
                type="button"
                tone="danger"
                autoWidth
                busy={busy}
                onClick={async () => {
                  const target = deletePkgTarget
                  setDeletePkgTarget(null)
                  await handleDeletePackage(target)
                }}
              >
                Xác nhận xóa gói
              </Button>
            </div>
          }
        >
          <p style={{ margin: 0 }}>
            Xóa gói dịch vụ <strong>{deletePkgTarget.name}</strong> ({deletePkgTarget.code}) khỏi chuyến <strong>{cruise.code}</strong>? Các chỉ số dự toán kinh doanh cần được tính lại sau khi xóa.
          </p>
        </Modal>
      )}
      {deleteCostTarget && (
        <Modal
          title="Xác nhận xóa khoản chi phí thủ công"
          onClose={() => { if (!busy) setDeleteCostTarget(null) }}
          busy={busy}
          protectChanges={false}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setDeleteCostTarget(null)}>Hủy</Button>
              <Button
                type="button"
                tone="danger"
                autoWidth
                busy={busy}
                onClick={async () => {
                  const target = deleteCostTarget
                  setDeleteCostTarget(null)
                  await handleDeleteCost(target)
                }}
              >
                Xác nhận xóa chi phí
              </Button>
            </div>
          }
        >
          <p style={{ margin: 0 }}>
            Xóa khoản chi phí <strong>{formatCruiseCostDescriptionVi(deleteCostTarget.description)}</strong> (dự toán {formatVndAmount(deleteCostTarget.estimatedVnd)}) khỏi chuyến <strong>{cruise.code}</strong>?
          </p>
        </Modal>
      )}
      {actualCostTarget && (() => {
        const parsedPreview = /^\d+$/.test(actualCostInput.trim()) ? Number(actualCostInput.trim()) : null
        const varianceVnd = parsedPreview !== null ? parsedPreview - actualCostTarget.estimatedVnd : null
        const variancePct =
          varianceVnd !== null && actualCostTarget.estimatedVnd > 0
            ? Math.round((varianceVnd / actualCostTarget.estimatedVnd) * 1000) / 10
            : null
        const varianceText =
          varianceVnd === null
            ? null
            : varianceVnd === 0
              ? 'Khớp dự toán'
              : `${varianceVnd > 0 ? '+' : ''}${formatVndAmount(varianceVnd)}${variancePct !== null ? ` (${variancePct > 0 ? '+' : ''}${variancePct}% so với dự toán)` : ''}`
        const initialActualStr = actualCostTarget.actualVnd !== null
          ? String(actualCostTarget.actualVnd)
          : String(actualCostTarget.estimatedVnd)
        const actualCostDirty =
          actualCostInput.trim() !== initialActualStr
          || actualCostEvidenceRef.trim() !== (actualCostTarget.evidenceRef ?? '').trim()
          || Boolean(actualCostNote.trim())
        return (
        <Modal
          title={actualCostMode === 'submit' ? 'Nộp chi phí thực tế chờ Tài chính phê duyệt' : 'Cập nhật chi phí thực tế'}
          description={`${COST_TYPE_LABELS[actualCostTarget.costType]} · Dự toán: ${formatVndAmount(actualCostTarget.estimatedVnd)}`}
          onClose={() => { if (!busy) { setActualCostTarget(null); setActualCostFieldErrors({}) } }}
          busy={busy}
          dirty={actualCostDirty}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={busy} onClick={() => { setActualCostTarget(null); setActualCostFieldErrors({}) }}>Hủy</Button>
              <Button type="submit" form="cc-actual-cost-form" tone="primary" autoWidth busy={busy}>
                {actualCostMode === 'submit' ? 'Nộp duyệt tài chính' : 'Lưu chi phí thực tế'}
              </Button>
            </div>
          }
        >
          <form id="cc-actual-cost-form" className={styles.formStack} onSubmit={handleSaveActualCost} noValidate>
            {actualCostError && <Notice tone="error" title="Không thể lưu chi phí thực tế">{actualCostError}</Notice>}
            {(actualCostTarget.verificationStatus === 'RETURNED' || actualCostTarget.returnReason) && (
              <Notice tone="warning" title="Lý do Bộ phận tài chính trả lại">
                {actualCostTarget.returnReason || 'Bộ phận tài chính đã trả lại khoản mục này để bổ sung số tiền hoặc chứng từ hợp lệ.'}
              </Notice>
            )}
            <p className={styles.metaText} style={{ margin: 0 }}>
              Khoản mục: <strong>{formatCruiseCostDescriptionVi(actualCostTarget.description)}</strong>
            </p>
            <Field
              htmlFor="actual-cost-vnd"
              label="Số tiền thực tế (VND) *"
              hint={
                parsedPreview !== null
                  ? `Hiển thị: ${formatVndAmount(parsedPreview)}${varianceText ? ` · Chênh lệch: ${varianceText}` : ''}`
                  : 'Nhập số nguyên không âm, không dấu phân cách.'
              }
              error={actualCostFieldErrors.amount}
            >
              <input
                id="actual-cost-vnd"
                type="text"
                inputMode="numeric"
                value={actualCostInput}
                onChange={e => {
                  setActualCostInput(e.target.value)
                  if (actualCostError) setActualCostError(null)
                  if (actualCostFieldErrors.amount) setActualCostFieldErrors(prev => ({ ...prev, amount: undefined }))
                }}
                disabled={busy}
              />
            </Field>
            {actualCostMode === 'submit' && (
              <>
                <Field
                  htmlFor="actual-cost-evidence"
                  label="Mã chứng từ / hóa đơn tham chiếu *"
                  hint={`Bắt buộc để Bộ phận tài chính đối chiếu (${actualCostEvidenceRef.trim().length} / 255 ký tự).`}
                  error={actualCostFieldErrors.evidenceRef}
                >
                  <input
                    id="actual-cost-evidence"
                    type="text"
                    maxLength={255}
                    placeholder="VD: HD-2026-0098 hoặc Biên bản giao nhiên liệu"
                    value={actualCostEvidenceRef}
                    onChange={e => {
                      setActualCostEvidenceRef(e.target.value)
                      if (actualCostError) setActualCostError(null)
                      if (actualCostFieldErrors.evidenceRef) setActualCostFieldErrors(prev => ({ ...prev, evidenceRef: undefined }))
                    }}
                    disabled={busy}
                  />
                </Field>
                <Field
                  htmlFor="actual-cost-note"
                  label="Ghi chú giải trình (tùy chọn)"
                  hint={`${actualCostNote.length} / 500 ký tự`}
                  error={actualCostFieldErrors.note}
                >
                  <textarea
                    id="actual-cost-note"
                    rows={3}
                    maxLength={500}
                    value={actualCostNote}
                    onChange={e => {
                      setActualCostNote(e.target.value)
                      if (actualCostError) setActualCostError(null)
                      if (actualCostFieldErrors.note) setActualCostFieldErrors(prev => ({ ...prev, note: undefined }))
                    }}
                    disabled={busy}
                  />
                </Field>
              </>
            )}
          </form>
        </Modal>
        )
      })()}
    </div>
  )
}
