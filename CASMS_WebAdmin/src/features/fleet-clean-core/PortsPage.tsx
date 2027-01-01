import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import {
  Badge,
  Button,
  DataTable,
  Empty,
  EntityIdentity,
  Field,
  HrPagination,
  ListFilters,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  createPort,
  createPortDestination,
  getPortDetail,
  listPortDestinations,
  listPorts,
  patchPort,
  type FleetDestination,
  type FleetPage,
  type FleetPort,
  type FleetPortDetail,
} from './fleet-api'
import { validatePortCoordinates } from './fleet-stage2-helpers'
import styles from './FleetWorkspace.module.css'

const PAGE_SIZE_OPTIONS = [20, 50] as const
const DEST_PAGE_SIZE = 20

function parsePageParam(raw: string | null): number {
  if (!raw || !/^\d+$/.test(raw.trim())) return 0
  const n = Number(raw.trim())
  return Number.isSafeInteger(n) && n >= 1 ? n - 1 : 0
}

function parseSizeParam(raw: string | null): number {
  if (!raw || !/^\d+$/.test(raw.trim())) return 20
  const n = Number(raw.trim())
  return (PAGE_SIZE_OPTIONS as readonly number[]).includes(n) ? n : 20
}

const PORT_COUNTRIES: readonly { code: string; label: string }[] = [
  { code: 'VN', label: 'Việt Nam' },
  { code: 'SG', label: 'Singapore' },
  { code: 'TH', label: 'Thái Lan' },
  { code: 'MY', label: 'Malaysia' },
  { code: 'ID', label: 'Indonesia' },
  { code: 'KH', label: 'Campuchia' },
  { code: 'PH', label: 'Philippines' },
  { code: 'CN', label: 'Trung Quốc' },
  { code: 'HK', label: 'Hồng Kông' },
  { code: 'TW', label: 'Đài Loan' },
  { code: 'JP', label: 'Nhật Bản' },
  { code: 'KR', label: 'Hàn Quốc' },
  { code: 'AU', label: 'Úc' },
  { code: 'US', label: 'Hoa Kỳ' },
  { code: 'FR', label: 'Pháp' },
  { code: 'GB', label: 'Vương quốc Anh' },
]

function parseStatusParam(raw: string | null): 'ACTIVE' | 'RETIRED' | '' {
  const norm = (raw ?? '').trim().toUpperCase()
  return norm === 'ACTIVE' || norm === 'RETIRED' ? norm : ''
}

function formatPortPointKind(kind?: string): string {
  switch ((kind ?? '').trim().toUpperCase()) {
    case 'ANCHORAGE':
      return 'Điểm neo đậu'
    case 'WAYPOINT':
      return 'Điểm trung chuyển'
    case 'PORT':
      return 'Cảng biển'
    default:
      return 'Cảng biển'
  }
}

function formatPortCountry(code: string): string {
  const normalized = code.trim().toUpperCase()
  const found = PORT_COUNTRIES.find(c => c.code === normalized)
  return found ? found.label : (code || '—')
}

export function PortsPage({ canManage = false }: { canManage?: boolean }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const appliedQuery = (searchParams.get('q') ?? '').trim()
  const appliedStatus = parseStatusParam(searchParams.get('status'))
  const page = parsePageParam(searchParams.get('page'))
  const pageSize = parseSizeParam(searchParams.get('size'))

  const [draftQuery, setDraftQuery] = useState(appliedQuery)
  const prevAppliedRef = useRef(appliedQuery)
  useEffect(() => {
    if (prevAppliedRef.current !== appliedQuery) {
      prevAppliedRef.current = appliedQuery
      setDraftQuery(appliedQuery)
    }
  }, [appliedQuery])

  // Live debounced search on ports list
  useEffect(() => {
    const trimmed = draftQuery.trim()
    if (trimmed === appliedQuery) return
    const timer = window.setTimeout(() => {
      const next = new URLSearchParams()
      if (trimmed) next.set('q', trimmed)
      if (appliedStatus) next.set('status', appliedStatus)
      if (pageSize !== 20) next.set('size', String(pageSize))
      setSearchParams(next, { replace: true })
    }, 300)
    return () => window.clearTimeout(timer)
  }, [draftQuery, appliedQuery, appliedStatus, pageSize, setSearchParams])

  const [reloadTick, setReloadTick] = useState(0)
  const listKey = `${appliedQuery}|${appliedStatus}|${page}|${pageSize}|${reloadTick}`
  const listSeqRef = useRef(0)

  const [portsPage, setPortsPage] = useState<FleetPage<FleetPort> | null>(null)
  const [settledKey, setSettledKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [recentlyCreatedPort, setRecentlyCreatedPort] = useState<FleetPort | null>(null)

  // Selected port & independent paginated destinations state (Task 01.2, 03.1, 06) — keyed for zero stale frames
  const [selectedPort, setSelectedPort] = useState<FleetPort | null>(null)
  const [destDraftQuery, setDestDraftQuery] = useState('')
  const [destAppliedQuery, setDestAppliedQuery] = useState('')
  const [destPageIdx, setDestPageIdx] = useState(0)

  // Live debounced search on port destinations list
  useEffect(() => {
    if (!selectedPort) return
    const trimmed = destDraftQuery.trim()
    if (trimmed === destAppliedQuery) return
    const timer = window.setTimeout(() => {
      setDestAppliedQuery(trimmed)
      setDestPageIdx(0)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [destDraftQuery, destAppliedQuery, selectedPort])
  const [destTick, setDestTick] = useState(0)
  const destSeqRef = useRef(0)

  const destReqKey = selectedPort
    ? `${selectedPort.id}|${destAppliedQuery}|${destPageIdx}|${destTick}|${reloadTick}`
    : ''
  const [destState, setDestState] = useState<{
    key: string
    portId: string | null
    page: FleetPage<FleetDestination> | null
    error: string | null
  }>({
    key: '',
    portId: null,
    page: null,
    error: null,
  })
  const destLoading = Boolean(destReqKey && destState.key !== destReqKey)
  const destinationsPage = destState.key === destReqKey ? destState.page : null
  const destPortId = destState.key === destReqKey ? destState.portId : null
  const destError = destState.key === destReqKey ? destState.error : null

  const [modal, setModal] = useState<'port' | 'destination' | 'edit-port' | null>(null)
  const [editPortTarget, setEditPortTarget] = useState<FleetPortDetail | null>(null)
  const [editPortLoading, setEditPortLoading] = useState(false)
  const [editPointKind, setEditPointKind] = useState<'PORT' | 'ANCHORAGE' | 'WAYPOINT'>('PORT')
  const [editShoreAccess, setEditShoreAccess] = useState(true)
  const [editLatitude, setEditLatitude] = useState('')
  const [editLongitude, setEditLongitude] = useState('')
  const [editPortStatus, setEditPortStatus] = useState<'ACTIVE' | 'RETIRED'>('ACTIVE')
  const [editSourceRef, setEditSourceRef] = useState('')
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [countryOrDetails, setCountryOrDetails] = useState('VN')
  const [formError, setFormError] = useState<string | null>(null)
  const [portFieldErrors, setPortFieldErrors] = useState<{
    code?: string
    name?: string
    lat?: string
    lng?: string
  }>({})
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const editPortAbortRef = useRef<AbortController | null>(null)
  const editPortSeqRef = useRef(0)

  function closePortModal() {
    if (saving) return
    editPortAbortRef.current?.abort()
    editPortAbortRef.current = null
    editPortSeqRef.current += 1
    setEditPortLoading(false)
    setModal(null)
    setEditPortTarget(null)
    setPortFieldErrors({})
    setFormError(null)
  }

  useEffect(() => {
    const seqRef = editPortSeqRef
    return () => {
      editPortAbortRef.current?.abort()
      seqRef.current += 1
    }
  }, [])

  const loading = settledKey !== listKey

  function updatePortsUrl(
    nextQ: string,
    nextPage: number,
    nextSize: number = pageSize,
    nextStatus: 'ACTIVE' | 'RETIRED' | '' = appliedStatus,
  ) {
    const next = new URLSearchParams()
    const trimmed = nextQ.trim()
    if (trimmed) next.set('q', trimmed)
    if (nextStatus) next.set('status', nextStatus)
    if (nextPage > 0) next.set('page', String(nextPage + 1))
    if (nextSize !== 20) next.set('size', String(nextSize))
    setSearchParams(next, { replace: false })
  }

  useEffect(() => {
    const controller = new AbortController()
    const seq = ++listSeqRef.current
    listPorts({
      q: appliedQuery,
      status: appliedStatus || undefined,
      page,
      size: pageSize,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted || seq !== listSeqRef.current) return
        setPortsPage(res)
        setSelectedPort(prev => {
          if (!prev) return prev
          const refreshed = res.items.find(item => item.id === prev.id)
          return refreshed ? { ...prev, ...refreshed } : prev
        })
        setError(null)
        setSettledKey(listKey)
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== listSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setPortsPage(null)
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh mục cảng.')
        setSettledKey(listKey)
      })
    return () => controller.abort()
  }, [appliedQuery, appliedStatus, page, pageSize, listKey])

  useEffect(() => {
    if (!selectedPort || !destReqKey) {
      return
    }
    const currentPortId = selectedPort.id
    const seq = ++destSeqRef.current
    const controller = new AbortController()
    listPortDestinations({
      portId: currentPortId,
      q: destAppliedQuery,
      page: destPageIdx,
      size: DEST_PAGE_SIZE,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted || seq !== destSeqRef.current) return
        setDestState({ key: destReqKey, portId: currentPortId, page: res, error: null })
      })
      .catch(err => {
        if (controller.signal.aborted || seq !== destSeqRef.current) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setDestState({
          key: destReqKey,
          portId: currentPortId,
          page: null,
          error: err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh sách điểm đến.',
        })
      })
    return () => controller.abort()
  }, [selectedPort, destAppliedQuery, destPageIdx, destReqKey])

  function handlePortSearchSubmit(e: FormEvent) {
    e.preventDefault()
    const trimmed = draftQuery.trim()
    if (!trimmed && !appliedQuery) {
      setDraftQuery('')
      return
    }
    setDraftQuery(trimmed)
    updatePortsUrl(trimmed, 0, pageSize)
  }

  function handleResetPorts() {
    setDraftQuery('')
    updatePortsUrl('', 0, 20, '')
  }

  function handleDestSearchSubmit(e: FormEvent) {
    e.preventDefault()
    const trimmed = destDraftQuery.trim()
    if (!trimmed && !destAppliedQuery) {
      setDestDraftQuery('')
      return
    }
    setDestDraftQuery(trimmed)
    setDestAppliedQuery(trimmed)
    setDestPageIdx(0)
  }

  function handleResetDestinations() {
    setDestDraftQuery('')
    setDestAppliedQuery('')
    setDestPageIdx(0)
  }

  async function openEditPortModal(port: FleetPort) {
    editPortAbortRef.current?.abort()
    const controller = new AbortController()
    editPortAbortRef.current = controller
    const seq = ++editPortSeqRef.current
    setFormError(null)
    setPortFieldErrors({})
    setEditPortTarget(null)
    setEditPortLoading(true)
    setModal('edit-port')
    try {
      const detail = await getPortDetail({ portId: port.id, signal: controller.signal })
      if (controller.signal.aborted || seq !== editPortSeqRef.current) return
      setEditPortTarget(detail)
      setName(detail.name)
      const kind = detail.pointKind === 'ANCHORAGE' || detail.pointKind === 'WAYPOINT' ? detail.pointKind : 'PORT'
      setEditPointKind(kind)
      setEditShoreAccess(kind === 'WAYPOINT' ? false : detail.shoreAccessConfirmed)
      setEditLatitude(detail.latitude !== null ? String(detail.latitude) : '')
      setEditLongitude(detail.longitude !== null ? String(detail.longitude) : '')
      setEditPortStatus(detail.status === 'RETIRED' ? 'RETIRED' : 'ACTIVE')
      setEditSourceRef(detail.sourceReference ?? '')
    } catch (err) {
      if (controller.signal.aborted || seq !== editPortSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      setFormError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải thông tin chi tiết cảng.')
    } finally {
      if (seq === editPortSeqRef.current) setEditPortLoading(false)
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (savingRef.current) return
    if (modal === 'edit-port') {
      if (!editPortTarget) return
      const nextErrors: { name?: string; lat?: string; lng?: string } = {}
      if (!name.trim() || name.trim().length > 200) {
        nextErrors.name = 'Tên cảng là bắt buộc và không vượt quá 200 ký tự.'
      }
      const coordCheck = validatePortCoordinates(editLatitude, editLongitude)
      if (!coordCheck.valid) {
        nextErrors.lat = coordCheck.latError
        nextErrors.lng = coordCheck.lngError
      }
      if (nextErrors.name || nextErrors.lat || nextErrors.lng) {
        setPortFieldErrors(nextErrors)
        setFormError(nextErrors.name ?? (!coordCheck.valid ? coordCheck.summary : 'Vui lòng kiểm tra lại thông tin nhập.'))
        return
      }
      const latNum = coordCheck.valid ? coordCheck.latitude : null
      const lngNum = coordCheck.valid ? coordCheck.longitude : null
      const effectiveShoreAccess = editPointKind === 'WAYPOINT' ? false : editShoreAccess
      savingRef.current = true
      setSaving(true)
      setPortFieldErrors({})
      setFormError(null)
      try {
        const updated = await patchPort({
          portId: editPortTarget.id,
          name: name.trim(),
          pointKind: editPointKind,
          shoreAccessConfirmed: effectiveShoreAccess,
          latitude: latNum,
          longitude: lngNum,
          status: editPortStatus,
          sourceReference: editSourceRef.trim() || null,
          revision: editPortTarget.revision,
        })
        const hasCoords = updated.latitude !== null && updated.longitude !== null
        setSelectedPort(prev =>
          prev && prev.id === updated.id
            ? {
                ...prev,
                code: updated.code,
                name: updated.name,
                countryCode: updated.countryCode,
                status: updated.status,
                pointKind: updated.pointKind,
                shoreAccessConfirmed: updated.shoreAccessConfirmed,
                hasCoordinates: hasCoords,
                latitude: updated.latitude,
                longitude: updated.longitude,
              }
            : prev,
        )
        setPortsPage(prev =>
          prev
            ? {
                ...prev,
                items: prev.items.map(p =>
                  p.id === updated.id
                    ? {
                        ...p,
                        code: updated.code,
                        name: updated.name,
                        countryCode: updated.countryCode,
                        status: updated.status,
                        pointKind: updated.pointKind,
                        shoreAccessConfirmed: updated.shoreAccessConfirmed,
                        hasCoordinates: hasCoords,
                        latitude: updated.latitude,
                        longitude: updated.longitude,
                      }
                    : p,
                ),
              }
            : prev,
        )
        setFeedback(`Đã cập nhật thông tin cảng ${updated.name} (${updated.code}).`)
        setRecentlyCreatedPort(null)
        setModal(null)
        setEditPortTarget(null)
        setReloadTick(t => t + 1)
      } catch (err) {
        setFormError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật thông tin cảng.')
      } finally {
        savingRef.current = false
        setSaving(false)
      }
      return
    }
    const trimmedCode = code.trim()
    const trimmedName = name.trim()
    const nextCreateErrors: { code?: string; name?: string } = {}
    if (!trimmedCode || !/^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/.test(trimmedCode)) {
      nextCreateErrors.code = 'Mã phải gồm 2–40 ký tự chữ, số, dấu gạch dưới hoặc gạch ngang.'
    }
    if (!trimmedName || trimmedName.length > 200) {
      nextCreateErrors.name = 'Tên là bắt buộc và không vượt quá 200 ký tự.'
    }
    const createCoordCheck = modal === 'port'
      ? validatePortCoordinates(editLatitude, editLongitude)
      : ({ valid: true, latitude: null, longitude: null } as const)
    if (modal === 'port' && !createCoordCheck.valid) {
      setPortFieldErrors({
        ...nextCreateErrors,
        lat: createCoordCheck.latError,
        lng: createCoordCheck.lngError,
      })
      setFormError(nextCreateErrors.code ?? nextCreateErrors.name ?? createCoordCheck.summary)
      return
    }
    if (nextCreateErrors.code || nextCreateErrors.name) {
      setPortFieldErrors(nextCreateErrors)
      setFormError('Vui lòng kiểm tra lại các trường đánh dấu lỗi trước khi lưu.')
      return
    }
    savingRef.current = true
    setSaving(true)
    setPortFieldErrors({})
    setFormError(null)
    try {
      if (modal === 'port') {
        const created = await createPort({ code, name, countryCode: countryOrDetails || 'VN' })
        const createLat = createCoordCheck.valid ? createCoordCheck.latitude : null
        const createLng = createCoordCheck.valid ? createCoordCheck.longitude : null
        const effectiveShoreAccess = editPointKind === 'WAYPOINT' ? false : editShoreAccess
        const needsDetailPatch =
          editPointKind !== 'PORT'
          || effectiveShoreAccess
          || createLat !== null
          || createLng !== null
          || editSourceRef.trim().length > 0
        let finalPort = created
        let partialPatchWarning = false
        if (needsDetailPatch) {
          try {
            const detail = await getPortDetail({ portId: created.id })
            const patched = await patchPort({
              portId: created.id,
              name: detail.name,
              pointKind: editPointKind,
              shoreAccessConfirmed: effectiveShoreAccess,
              latitude: createLat,
              longitude: createLng,
              status: 'ACTIVE',
              sourceReference: editSourceRef.trim() || null,
              revision: detail.revision,
            })
            finalPort = {
              ...created,
              name: patched.name,
              pointKind: patched.pointKind,
              shoreAccessConfirmed: patched.shoreAccessConfirmed,
              hasCoordinates: patched.latitude !== null && patched.longitude !== null,
              latitude: patched.latitude,
              longitude: patched.longitude,
            }
          } catch {
            partialPatchWarning = true
          }
        }
        setSelectedPort(finalPort)
        setDestDraftQuery('')
        setDestAppliedQuery('')
        setDestPageIdx(0)
        setPortsPage(prev => {
          if (!prev || appliedQuery) return prev
          const exists = prev.items.some(p => p.id === finalPort.id)
          if (exists) return prev
          return {
            ...prev,
            total: prev.total + 1,
            items: page === 0 ? [finalPort, ...prev.items].slice(0, pageSize) : prev.items,
          }
        })
        if (partialPatchWarning) {
          setFeedback(`Đã tạo cảng ${finalPort.name} (${finalPort.code}), nhưng chưa lưu được cấu hình tọa độ / loại điểm. Vui lòng bấm "Chỉnh sửa" để hoàn tất.`)
          setRecentlyCreatedPort(finalPort)
        } else if (finalPort.hasCoordinates) {
          setFeedback(`Đã tạo cảng ${finalPort.name} (${finalPort.code}) kèm thông tin vận hành và tọa độ.`)
          setRecentlyCreatedPort(null)
        } else {
          setFeedback(`Đã tạo cảng ${finalPort.name} (${finalPort.code}). Bạn có thể bổ sung tọa độ (vĩ độ/kinh độ) bất cứ lúc nào để tra cứu thời tiết cảng.`)
          setRecentlyCreatedPort(finalPort)
        }
      } else if (modal === 'destination' && selectedPort) {
        const created = await createPortDestination({
          portId: selectedPort.id,
          code,
          name,
          details: countryOrDetails,
        })
        setFeedback(`Đã thêm điểm đến ${created.name} cho cảng ${selectedPort.name}.`)
      }
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setFormError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu dữ liệu.')
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const destReady = Boolean(selectedPort && destPortId === selectedPort.id && !destLoading && !destError)

  return (
    <div className={styles.stack}>
      <PageHeader
        title="Cảng và điểm đến"
        description="Quản lý danh mục cảng dừng và điểm đến bờ phục vụ khai báo địa điểm hoạt động của đối tác cung ứng."
        actions={
          canManage ? (
            <Button
              type="button"
              tone="primary"
              autoWidth
              onClick={() => {
                setCode('')
                setName('')
                setCountryOrDetails('VN')
                setEditPointKind('PORT')
                setEditShoreAccess(false)
                setEditLatitude('')
                setEditLongitude('')
                setEditSourceRef('')
                setPortFieldErrors({})
                setFormError(null)
                setModal('port')
              }}
            >
              Thêm cảng mới
            </Button>
          ) : undefined
        }
      />

      {feedback && (
        <Notice tone="success" title="Đã cập nhật">
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <span>{feedback}</span>
            {canManage && recentlyCreatedPort && (
              <Button
                type="button"
                tone="secondary"
                size="compact"
                autoWidth
                onClick={() => {
                  const target = recentlyCreatedPort
                  setRecentlyCreatedPort(null)
                  void openEditPortModal(target)
                }}
              >
                Bổ sung tọa độ thời tiết &amp; tiếp cận bờ
              </Button>
            )}
          </div>
        </Notice>
      )}

      <div className={styles.splitGrid}>
        <Panel title={`Danh mục cảng${portsPage ? ` (${portsPage.total})` : ''}`}>
          <ListFilters
            label="Tìm cảng"
            onSubmit={handlePortSearchSubmit}
            actions={
              <div className={styles.actionRow}>
                <Button type="submit" tone="secondary" autoWidth>
                  Tìm kiếm
                </Button>
                {(draftQuery || appliedQuery || appliedStatus || page > 0 || pageSize !== 20) && (
                  <Button type="button" tone="text" autoWidth onClick={handleResetPorts}>
                    Đặt lại
                  </Button>
                )}
              </div>
            }
          >
            <Field htmlFor="ports-search" label="Tên hoặc mã cảng">
              <input
                id="ports-search"
                type="search"
                maxLength={100}
                placeholder="Nhập tên hoặc mã cảng…"
                value={draftQuery}
                onChange={e => setDraftQuery(e.target.value)}
              />
            </Field>
            <Field htmlFor="ports-status-filter" label="Trạng thái">
              <select
                id="ports-status-filter"
                value={appliedStatus}
                onChange={e => updatePortsUrl(draftQuery, 0, pageSize, e.target.value as 'ACTIVE' | 'RETIRED' | '')}
              >
                <option value="">Tất cả trạng thái</option>
                <option value="ACTIVE">Đang hoạt động</option>
                <option value="RETIRED">Ngừng sử dụng</option>
              </select>
            </Field>
          </ListFilters>

          {error ? (
            <Notice tone="error" title="Không thể tải danh mục cảng">
              <div>{error}</div>
              <div style={{ marginTop: 8 }}>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                  Thử lại
                </Button>
              </div>
            </Notice>
          ) : loading && !portsPage ? (
            <Loading label="Đang tải danh mục cảng…" />
          ) : portsPage && portsPage.items.length === 0 ? (
            appliedQuery || appliedStatus ? (
              <Empty title="Không tìm thấy cảng phù hợp.">
                <div style={{ marginTop: 8 }}>
                  <Button type="button" tone="secondary" size="compact" autoWidth onClick={handleResetPorts}>
                    Đặt lại bộ lọc
                  </Button>
                </div>
              </Empty>
            ) : (
              <Empty title="Chưa có cảng nào." />
            )
          ) : portsPage ? (
            <>
              <div className={styles.desktopTable}>
                <DataTable label="Danh mục cảng" headers={['Cảng', 'Quốc gia', 'Phân loại & sẵn sàng', '']} compact stickyLastColumn>
                  {portsPage.items.map(port => (
                    <tr key={port.id} className={selectedPort?.id === port.id ? styles.selectedTableRow : undefined}>
                      <td>
                        <EntityIdentity name={port.name} code={port.code} />
                        {port.status === 'RETIRED' && (
                          <div style={{ marginTop: 4 }}>
                            <Badge label="Ngừng sử dụng" tone="neutral" />
                          </div>
                        )}
                      </td>
                      <td className={styles.nowrap}>{formatPortCountry(port.countryCode)}</td>
                      <td>
                        <div className={styles.actionRow}>
                          {port.pointKind && (
                            <Badge
                              label={formatPortPointKind(port.pointKind)}
                              tone={port.pointKind === 'WAYPOINT' ? 'neutral' : 'info'}
                            />
                          )}
                          {port.hasCoordinates === true ? (
                            <Badge label="Có tọa độ" tone="success" />
                          ) : port.hasCoordinates === false ? (
                            <Badge label="Chưa có tọa độ" tone="warning" />
                          ) : null}
                          {port.shoreAccessConfirmed === true && port.pointKind !== 'WAYPOINT' && (
                            <Badge label="Tiếp cận bờ" tone="success" />
                          )}
                        </div>
                      </td>
                      <td>
                        <div className={styles.actionRow}>
                          <Button
                            type="button"
                            tone={selectedPort?.id === port.id ? 'primary' : 'secondary'}
                            size="compact"
                            autoWidth
                            onClick={() => {
                              if (selectedPort?.id !== port.id) {
                                setDestDraftQuery('')
                                setDestAppliedQuery('')
                                setDestPageIdx(0)
                                setSelectedPort(port)
                              }
                            }}
                          >
                            {selectedPort?.id === port.id ? 'Đang xem' : 'Điểm đến'}
                          </Button>
                          {canManage && (
                            <Button
                              type="button"
                              tone="secondary"
                              size="compact"
                              autoWidth
                              onClick={() => void openEditPortModal(port)}
                            >
                              Chỉnh sửa
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </DataTable>
              </div>

              <div className={styles.mobileList} aria-label="Danh mục cảng">
                {portsPage.items.map(port => (
                  <article key={port.id} className={styles.mobileCard}>
                    <div className={styles.mobileCardTop}>
                      <EntityIdentity name={port.name} code={port.code} />
                      <div className={styles.actionRow}>
                        <span>{formatPortCountry(port.countryCode)}</span>
                        {port.status === 'RETIRED' && <Badge label="Ngừng sử dụng" tone="neutral" />}
                      </div>
                    </div>
                    {(port.pointKind || port.hasCoordinates !== undefined || port.shoreAccessConfirmed) && (
                      <div className={styles.mobileCardMeta}>
                        <div className={styles.actionRow}>
                          {port.pointKind && (
                            <Badge
                              label={formatPortPointKind(port.pointKind)}
                              tone={port.pointKind === 'WAYPOINT' ? 'neutral' : 'info'}
                            />
                          )}
                          {port.hasCoordinates === true ? (
                            <Badge label="Có tọa độ" tone="success" />
                          ) : port.hasCoordinates === false ? (
                            <Badge label="Chưa có tọa độ" tone="warning" />
                          ) : null}
                          {port.shoreAccessConfirmed === true && port.pointKind !== 'WAYPOINT' && (
                            <Badge label="Tiếp cận bờ" tone="success" />
                          )}
                        </div>
                      </div>
                    )}
                    <div className={styles.mobileCardActions}>
                      <Button
                        type="button"
                        tone={selectedPort?.id === port.id ? 'primary' : 'secondary'}
                        size="compact"
                        autoWidth
                        onClick={() => {
                          if (selectedPort?.id !== port.id) {
                            setDestDraftQuery('')
                            setDestAppliedQuery('')
                            setDestPageIdx(0)
                            setSelectedPort(port)
                          }
                          if (typeof window !== 'undefined' && window.innerWidth <= 1024) {
                            const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
                            document.getElementById('port-destinations-panel')?.scrollIntoView({
                              behavior: reduced ? 'auto' : 'smooth',
                              block: 'start',
                            })
                          }
                        }}
                      >
                        {selectedPort?.id === port.id ? 'Đang xem' : 'Điểm đến'}
                      </Button>
                      {canManage && (
                        <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void openEditPortModal(port)}>
                          Chỉnh sửa
                        </Button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
              <HrPagination
                page={page + 1}
                pageSize={pageSize}
                totalItems={portsPage.total}
                pageSizeOptions={PAGE_SIZE_OPTIONS}
                itemLabel="cảng"
                ariaLabel="Phân trang danh mục cảng"
                onPageChange={next1Based => updatePortsUrl(appliedQuery, Math.max(0, next1Based - 1), pageSize)}
                onPageSizeChange={nextSize => updatePortsUrl(appliedQuery, 0, nextSize)}
              />
            </>
          ) : null}
        </Panel>

        <Panel
          id="port-destinations-panel"
          className={styles.stickySidePanel}
          title={
            selectedPort
              ? `Điểm đến thuộc ${selectedPort.name} (${selectedPort.code})${destinationsPage && destReady ? ` · ${destinationsPage.total}` : ''}`
              : 'Điểm đến bờ'
          }
          actions={
            canManage && selectedPort ? (
              <Button
                type="button"
                tone="secondary"
                size="compact"
                autoWidth
                onClick={() => {
                  setCode('')
                  setName('')
                  setCountryOrDetails('')
                  setPortFieldErrors({})
                  setFormError(null)
                  setModal('destination')
                }}
              >
                Thêm điểm đến
              </Button>
            ) : undefined
          }
        >
          {!selectedPort ? (
            <Empty title="Chọn một cảng để xem các điểm đến trực thuộc." />
          ) : (
            <div className={styles.stack}>
              <ListFilters
                label="Tìm điểm đến bờ"
                onSubmit={handleDestSearchSubmit}
                actions={
                  <div className={styles.actionRow}>
                    <Button type="submit" tone="secondary" autoWidth>
                      Tìm kiếm
                    </Button>
                    {(destDraftQuery || destAppliedQuery || destPageIdx > 0) && (
                      <Button type="button" tone="text" autoWidth onClick={handleResetDestinations}>
                        Đặt lại
                      </Button>
                    )}
                  </div>
                }
              >
                <Field htmlFor="dest-search" label="Tên điểm đến">
                  <input
                    id="dest-search"
                    type="search"
                    placeholder="Nhập tên điểm đến…"
                    value={destDraftQuery}
                    onChange={e => setDestDraftQuery(e.target.value)}
                  />
                </Field>
              </ListFilters>

              {destError ? (
                <Notice tone="error" title="Không thể tải danh sách điểm đến.">
                  <div>{destError}</div>
                  <div style={{ marginTop: 8 }}>
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setDestTick(t => t + 1)}>
                      Thử lại
                    </Button>
                  </div>
                </Notice>
              ) : destLoading || !destReady ? (
                <Loading label={`Đang tải điểm đến thuộc ${selectedPort.name}…`} />
              ) : !destinationsPage || destinationsPage.items.length === 0 ? (
                destAppliedQuery ? (
                  <Empty title="Không tìm thấy điểm đến phù hợp.">
                    <div style={{ marginTop: 8 }}>
                      <Button type="button" tone="secondary" size="compact" autoWidth onClick={handleResetDestinations}>
                        Đặt lại bộ lọc
                      </Button>
                    </div>
                  </Empty>
                ) : (
                  <Empty title="Chưa có điểm đến tại cảng này." />
                )
              ) : (
                <>
                  <div className={styles.desktopTable}>
                    <DataTable label="Điểm đến bờ" headers={['Điểm đến', 'Mô tả']} compact>
                      {destinationsPage.items.map(dest => (
                        <tr key={dest.id}>
                          <td className={styles.nowrap}>
                            <EntityIdentity name={dest.name} code={dest.code} />
                          </td>
                          <td>{dest.details ?? '—'}</td>
                        </tr>
                      ))}
                    </DataTable>
                  </div>
                  <div className={styles.mobileList} aria-label="Điểm đến bờ">
                    {destinationsPage.items.map(dest => (
                      <article key={dest.id} className={styles.mobileCard}>
                        <EntityIdentity name={dest.name} code={dest.code} />
                        {dest.details && <div className={styles.mobileCardMeta}>{dest.details}</div>}
                      </article>
                    ))}
                  </div>
                  <HrPagination
                    page={destPageIdx + 1}
                    pageSize={DEST_PAGE_SIZE}
                    totalItems={destinationsPage.total}
                    itemLabel="điểm đến"
                    ariaLabel="Phân trang điểm đến bờ"
                    onPageChange={next1Based => setDestPageIdx(Math.max(0, next1Based - 1))}
                  />
                </>
              )}
            </div>
          )}
        </Panel>
      </div>

      {modal && (
        <Modal
          title={
            modal === 'edit-port'
              ? `Cập nhật thông số cảng${editPortTarget ? ` — ${editPortTarget.code}` : ''}`
              : modal === 'port'
                ? 'Thêm cảng mới'
                : `Thêm điểm đến cho ${selectedPort?.name ?? ''}`
          }
          onClose={closePortModal}
          busy={saving}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={saving} onClick={closePortModal}>
                Hủy
              </Button>
              <Button type="submit" form="cc-port-form" tone="primary" autoWidth busy={saving} disabled={modal === 'edit-port' && (editPortLoading || !editPortTarget)}>
                {saving ? 'Đang lưu…' : 'Lưu'}
              </Button>
            </div>
          }
        >
          <form id="cc-port-form" className={styles.formStack} onSubmit={handleSubmit} noValidate>
            {formError && <Notice tone="error" title="Không thể lưu">{formError}</Notice>}
            {modal === 'edit-port' ? (
              editPortLoading ? (
                <Loading label="Đang tải thông tin cảng…" />
              ) : editPortTarget ? (
                <>
                  <Field htmlFor="edit-port-name" label="Tên cảng *" error={portFieldErrors.name}>
                    <input
                      id="edit-port-name"
                      type="text"
                      maxLength={200}
                      value={name}
                      onChange={e => {
                        setName(e.target.value)
                        if (portFieldErrors.name) setPortFieldErrors(prev => ({ ...prev, name: undefined }))
                        if (formError) setFormError(null)
                      }}
                      disabled={saving}
                    />
                  </Field>
                  <div className={styles.formGrid}>
                    <Field htmlFor="edit-port-kind" label="Phân loại điểm dừng">
                      <select
                        id="edit-port-kind"
                        value={editPointKind}
                        onChange={e => {
                          const nextKind = e.target.value as 'PORT' | 'ANCHORAGE' | 'WAYPOINT'
                          setEditPointKind(nextKind)
                          if (nextKind === 'WAYPOINT') setEditShoreAccess(false)
                        }}
                        disabled={saving}
                      >
                        <option value="PORT">Cảng biển / Bến cảng</option>
                        <option value="ANCHORAGE">Điểm neo đậu</option>
                        <option value="WAYPOINT">Điểm trung chuyển hành trình</option>
                      </select>
                    </Field>
                    <Field htmlFor="edit-port-status" label="Trạng thái">
                      <select id="edit-port-status" value={editPortStatus} onChange={e => setEditPortStatus(e.target.value as 'ACTIVE' | 'RETIRED')} disabled={saving}>
                        <option value="ACTIVE">Đang hoạt động</option>
                        <option value="RETIRED">Ngừng sử dụng</option>
                      </select>
                    </Field>
                  </div>
                  {editPortStatus === 'RETIRED' && editPortTarget.status !== 'RETIRED' && (
                    <Notice tone="warning" title="Lưu ý khi ngừng sử dụng cảng">
                      Cảng chuyển sang <strong>Ngừng sử dụng</strong> sẽ không còn xuất hiện trong lựa chọn cho các khung chuyến và chặng di chuyển mới (các chuyến đã lập trước đó vẫn giữ nguyên dữ liệu lịch sử).
                    </Notice>
                  )}
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: editPointKind === 'WAYPOINT' ? 'not-allowed' : 'pointer', opacity: editPointKind === 'WAYPOINT' ? 0.65 : 1 }}>
                    <input
                      type="checkbox"
                      checked={editPointKind === 'WAYPOINT' ? false : editShoreAccess}
                      onChange={e => setEditShoreAccess(e.target.checked)}
                      disabled={saving || editPointKind === 'WAYPOINT'}
                    />
                    <span>
                      Đã xác nhận điều kiện tiếp cận bờ (cho phép tổ chức tour bờ)
                      {editPointKind === 'WAYPOINT' ? ' — không áp dụng cho điểm trung chuyển' : ''}
                    </span>
                  </label>
                  <div className={styles.formGrid}>
                    <Field
                      htmlFor="edit-port-lat"
                      label="Vĩ độ (Latitude)"
                      hint="Cần nhập đủ cả Vĩ độ & Kinh độ (-90..90, vd: 20.9101)"
                      error={portFieldErrors.lat}
                    >
                      <input
                        id="edit-port-lat"
                        type="number"
                        step="0.0001"
                        min={-90}
                        max={90}
                        value={editLatitude}
                        onChange={e => {
                          setEditLatitude(e.target.value)
                          if (portFieldErrors.lat || portFieldErrors.lng) setPortFieldErrors(prev => ({ ...prev, lat: undefined, lng: undefined }))
                          if (formError) setFormError(null)
                        }}
                        disabled={saving}
                      />
                    </Field>
                    <Field
                      htmlFor="edit-port-lng"
                      label="Kinh độ (Longitude)"
                      hint="Khoảng -180..180 (vd: 107.0448), không được là (0, 0)"
                      error={portFieldErrors.lng}
                    >
                      <input
                        id="edit-port-lng"
                        type="number"
                        step="0.0001"
                        min={-180}
                        max={180}
                        value={editLongitude}
                        onChange={e => {
                          setEditLongitude(e.target.value)
                          if (portFieldErrors.lat || portFieldErrors.lng) setPortFieldErrors(prev => ({ ...prev, lat: undefined, lng: undefined }))
                          if (formError) setFormError(null)
                        }}
                        disabled={saving}
                      />
                    </Field>
                  </div>
                  {editPortTarget.latitude !== null && editPortTarget.longitude !== null && !editLatitude.trim() && !editLongitude.trim() && (
                    <p className={styles.listHintNote}>
                      Lưu ý: Cảng này đã có tọa độ ({editPortTarget.latitude}, {editPortTarget.longitude}). Nếu để trống cả hai ô, máy chủ sẽ giữ nguyên tọa độ hiện tại.
                    </p>
                  )}
                  <Field htmlFor="edit-port-source" label="Nguồn tham chiếu xác minh (tùy chọn)">
                    <input id="edit-port-source" type="text" maxLength={500} value={editSourceRef} onChange={e => setEditSourceRef(e.target.value)} disabled={saving} />
                  </Field>
                </>
              ) : null
            ) : (
              <>
                <Field htmlFor="port-code" label="Mã *" hint="2–40 ký tự chữ in hoa, số, gạch dưới hoặc gạch ngang" error={portFieldErrors.code}>
                  <input
                    id="port-code"
                    type="text"
                    maxLength={40}
                    value={code}
                    onChange={e => {
                      setCode(e.target.value.toUpperCase())
                      if (portFieldErrors.code) setPortFieldErrors(prev => ({ ...prev, code: undefined }))
                      if (formError) setFormError(null)
                    }}
                    disabled={saving}
                  />
                </Field>
                <Field htmlFor="port-name" label="Tên *" error={portFieldErrors.name}>
                  <input
                    id="port-name"
                    type="text"
                    maxLength={200}
                    value={name}
                    onChange={e => {
                      setName(e.target.value)
                      if (portFieldErrors.name) setPortFieldErrors(prev => ({ ...prev, name: undefined }))
                      if (formError) setFormError(null)
                    }}
                    disabled={saving}
                  />
                </Field>
                {modal === 'port' ? (
                  <>
                    <div className={styles.formGrid}>
                      <Field htmlFor="port-country" label="Quốc gia *">
                        <select id="port-country" value={countryOrDetails} onChange={e => setCountryOrDetails(e.target.value)} disabled={saving}>
                          {PORT_COUNTRIES.map(c => (
                            <option key={c.code} value={c.code}>{c.label} ({c.code})</option>
                          ))}
                        </select>
                      </Field>
                      <Field htmlFor="create-port-kind" label="Loại điểm vận hành">
                        <select
                          id="create-port-kind"
                          value={editPointKind}
                          onChange={e => {
                            const nextKind = e.target.value as 'PORT' | 'ANCHORAGE' | 'WAYPOINT'
                            setEditPointKind(nextKind)
                            if (nextKind === 'WAYPOINT') setEditShoreAccess(false)
                          }}
                          disabled={saving}
                        >
                          <option value="PORT">Cảng dừng (bến cảng)</option>
                          <option value="ANCHORAGE">Điểm neo đậu (vịnh/đảo)</option>
                          <option value="WAYPOINT">Điểm trung chuyển hành trình</option>
                        </select>
                      </Field>
                    </div>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: editPointKind === 'WAYPOINT' ? 'not-allowed' : 'pointer', opacity: editPointKind === 'WAYPOINT' ? 0.65 : 1 }}>
                      <input
                        type="checkbox"
                        checked={editPointKind === 'WAYPOINT' ? false : editShoreAccess}
                        onChange={e => setEditShoreAccess(e.target.checked)}
                        disabled={saving || editPointKind === 'WAYPOINT'}
                      />
                      <span>
                        Đã xác nhận điều kiện tiếp cận bờ (cho phép tổ chức tour bờ)
                        {editPointKind === 'WAYPOINT' ? ' — không áp dụng cho điểm trung chuyển' : ''}
                      </span>
                    </label>
                    <div className={styles.formGrid}>
                      <Field
                        htmlFor="create-port-lat"
                        label="Vĩ độ (tùy chọn)"
                        hint="Nhập đủ cả Vĩ độ & Kinh độ (-90..90, vd: 20.9101)"
                        error={portFieldErrors.lat}
                      >
                        <input
                          id="create-port-lat"
                          type="number"
                          step="0.0001"
                          min={-90}
                          max={90}
                          value={editLatitude}
                          onChange={e => {
                            setEditLatitude(e.target.value)
                            if (portFieldErrors.lat || portFieldErrors.lng) setPortFieldErrors(prev => ({ ...prev, lat: undefined, lng: undefined }))
                            if (formError) setFormError(null)
                          }}
                          disabled={saving}
                        />
                      </Field>
                      <Field
                        htmlFor="create-port-lng"
                        label="Kinh độ (tùy chọn)"
                        hint="Khoảng -180..180 (vd: 107.0448)"
                        error={portFieldErrors.lng}
                      >
                        <input
                          id="create-port-lng"
                          type="number"
                          step="0.0001"
                          min={-180}
                          max={180}
                          value={editLongitude}
                          onChange={e => {
                            setEditLongitude(e.target.value)
                            if (portFieldErrors.lat || portFieldErrors.lng) setPortFieldErrors(prev => ({ ...prev, lat: undefined, lng: undefined }))
                            if (formError) setFormError(null)
                          }}
                          disabled={saving}
                        />
                      </Field>
                    </div>
                    <Field htmlFor="create-port-source" label="Nguồn tham chiếu xác minh (tùy chọn)">
                      <input id="create-port-source" type="text" maxLength={500} value={editSourceRef} onChange={e => setEditSourceRef(e.target.value)} disabled={saving} />
                    </Field>
                  </>
                ) : (
                  <Field htmlFor="dest-details" label="Mô tả chi tiết">
                    <input id="dest-details" type="text" value={countryOrDetails} onChange={e => setCountryOrDetails(e.target.value)} disabled={saving} />
                  </Field>
                )}
              </>
            )}
          </form>
        </Modal>
      )}
    </div>
  )
}
