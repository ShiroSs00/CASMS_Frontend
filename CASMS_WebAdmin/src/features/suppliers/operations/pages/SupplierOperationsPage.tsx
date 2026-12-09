import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { ApiError } from '@/shared/api'
import { AdminShell } from '@/shared/ui/admin-shell'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { ActionOverflowMenu, Badge, Button, ButtonLink, DataTable, Empty, Field, Loading, Modal, Notice, PageHeader, Panel, type OverflowMenuItem } from '@/shared/ui'
import controls from '@/shared/ui/Controls.module.css'
import { routes } from '@/shared/routing'
import { supplierApi } from '../../api/supplier-api'
import { formatSupplierTypeLabel, type SupplierListItem, type SupplierStatus, type SupplierVerification } from '../../model/supplier-list'
import { supplierV3Api } from '../api/supplier-v3-api'
import {
  ASSIGNABLE_EXTERNAL_CAPABILITIES,
  CAPABILITY_LABELS,
  ENGAGEMENT_LABELS,
  formatCapability,
  formatEngagement,
  formatSupplierV3Error,
  SUPPLIER_STATUS_LABELS,
  SUPPLIER_VERIFICATION_LABELS,
  supplierStatusTone,
  verificationStatusTone,
  type SupplierCapability,
  type SupplierClassificationDto,
  type SupplierEngagement,
} from '../model/supplier-v3'
import {
  buildScopedInternalSupplierRows,
  computeDirectorySummary,
  DEFAULT_DIRECTORY_FILTERS,
  distinctSupplierTypes,
  filterAndSortSupplierDirectory,
  paginateSupplierDirectory,
  parseSupplierDirectoryScope,
  reconcileSupplierDeleteProbe,
  reconcileSupplierDirectory,
  SUPPLIER_DIRECTORY_SCOPE_LABELS,
  type SupplierDirectoryFilters,
  type SupplierDirectoryPageSize,
  type SupplierDirectoryRow,
  type SupplierDirectoryScope,
  type SupplierDirectorySort,
} from '../model/supplier-directory'
import styles from '../components/SupplierOperations.module.css'

type RowModalAction =
  | { type: 'activate' | 'deactivate' | 'delete'; row: SupplierDirectoryRow }
  | { type: 'verify'; row: SupplierDirectoryRow }

type PendingMutation = {
  type: 'activate' | 'deactivate' | 'verify' | 'delete'
  supplierId: string
  supplierName: string
  expectedStatus?: SupplierStatus
  expectedVerification?: SupplierVerification
}

function parsePageSize(raw: string | null): SupplierDirectoryPageSize {
  if (raw === '10') return 10
  if (raw === '50') return 50
  return 20
}

function parseSort(raw: string | null): SupplierDirectorySort {
  if (raw === 'name_desc' || raw === 'status' || raw === 'updated_desc') return raw
  return 'name_asc'
}

export function SupplierOperationsPage() {
  const access = useSessionAccess()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [reloadKey, setReloadKey] = useState(0)
  const [isCompact, setIsCompact] = useState(() => (typeof window !== 'undefined' ? window.innerWidth < 900 : false))

  useEffect(() => {
    const onResize = () => setIsCompact(window.innerWidth < 900)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const actorScope = access.userId ?? 'anon'
  const canCreate = access.has('SUPPLIER_CREATE')
  const canUpdate = access.has('SUPPLIER_UPDATE')
  const canVerify = access.has('SUPPLIER_VERIFY')
  const canStatusChange = access.has('SUPPLIER_STATUS_CHANGE')
  const canDelete = access.has('SUPPLIER_DELETE')
  const hasAnyRowMenuAction = canUpdate || canVerify || canStatusChange || canDelete
  const canInspectInternalScope = canUpdate || canVerify || canStatusChange || canDelete
  const directoryScope: SupplierDirectoryScope = parseSupplierDirectoryScope(searchParams.get('scope'), canInspectInternalScope)
  const isCommercialScope = directoryScope === 'COMMERCIAL'

  const filters: SupplierDirectoryFilters = useMemo(() => ({
    keyword: searchParams.get('q') ?? '',
    supplierType: isCommercialScope ? (searchParams.get('type') ?? '') : '',
    capability: isCommercialScope ? ((searchParams.get('cap') ?? '') as SupplierCapability | '') : '',
    engagementType: isCommercialScope ? ((searchParams.get('eng') ?? '') as SupplierEngagement | '') : '',
    status: (searchParams.get('status') ?? '') as SupplierStatus | '',
    verificationStatus: (searchParams.get('ver') ?? '') as SupplierVerification | '',
    sortBy: parseSort(searchParams.get('sort')),
  }), [searchParams, isCommercialScope])

  const pageSize = parsePageSize(searchParams.get('size'))
  const requestedPage = Math.max(1, Number(searchParams.get('page') ?? '1') || 1)

  function updateQuery(patch: Record<string, string | null>, resetPage = true) {
    const next = new URLSearchParams(searchParams)
    for (const [k, v] of Object.entries(patch)) {
      if (!v) next.delete(k)
      else next.set(k, v)
    }
    if (resetPage) next.delete('page')
    setSearchParams(next, { replace: true })
  }

  const [dataState, setDataState] = useState<{
    key: string
    identities: SupplierListItem[]
    classifications: SupplierClassificationDto[]
    identityError: string | null
    classificationError: string | null
  }>({ key: '', identities: [], classifications: [], identityError: null, classificationError: null })

  // HF05-F: Scope directory loading by actor identity so session switches invalidate stale evidence.
  const loadKey = `${actorScope}:${reloadKey}:${directoryScope}`

  useEffect(() => {
    const controller = new AbortController()
    if (directoryScope === 'COMMERCIAL') {
      Promise.allSettled([
        supplierApi.list(undefined, controller.signal),
        supplierV3Api.listClassifications({}, controller.signal),
      ]).then(([idRes, clsRes]) => {
        if (controller.signal.aborted) return
        setDataState({
          key: loadKey,
          identities: idRes.status === 'fulfilled' ? idRes.value : [],
          classifications: clsRes.status === 'fulfilled' ? clsRes.value : [],
          identityError: idRes.status === 'rejected' ? formatSupplierV3Error(idRes.reason, 'Không tải được danh sách đối tác.') : null,
          classificationError: clsRes.status === 'rejected' ? formatSupplierV3Error(clsRes.reason, 'Không tải được dữ liệu phân loại năng lực.') : null,
        })
      })
    } else {
      // ECO-R1.7: Internal/simulation/unresolved scopes use a separate scoped query and never call /suppliers/classifications.
      supplierApi
        .list({ includeInternal: true, supplierType: directoryScope }, controller.signal)
        .then((items) => {
          if (controller.signal.aborted) return
          setDataState({
            key: loadKey,
            identities: items,
            classifications: [],
            identityError: null,
            classificationError: null,
          })
        })
        .catch((err) => {
          if (controller.signal.aborted) return
          setDataState({
            key: loadKey,
            identities: [],
            classifications: [],
            identityError: formatSupplierV3Error(err, 'Không tải được danh sách phạm vi quản trị này.'),
            classificationError: null,
          })
        })
    }
    return () => controller.abort()
  }, [loadKey, directoryScope])

  const loading = dataState.key !== loadKey
  const bothFailed = !loading && (isCommercialScope ? Boolean(dataState.identityError && dataState.classificationError) : Boolean(dataState.identityError))
  const classificationUnavailable = !loading && isCommercialScope && Boolean(dataState.classificationError)

  const allScopedRows = useMemo(
    () =>
      isCommercialScope
        ? reconcileSupplierDirectory({
            identities: dataState.identities,
            classifications: dataState.classifications,
            classificationFailed: Boolean(dataState.classificationError),
          })
        : buildScopedInternalSupplierRows(dataState.identities, directoryScope),
    [isCommercialScope, directoryScope, dataState.identities, dataState.classifications, dataState.classificationError],
  )

  const summary = useMemo(
    () => computeDirectorySummary(isCommercialScope ? allScopedRows : [], classificationUnavailable),
    [isCommercialScope, allScopedRows, classificationUnavailable],
  )

  const supplierTypes = useMemo(() => (isCommercialScope ? distinctSupplierTypes(allScopedRows) : []), [isCommercialScope, allScopedRows])
  const filteredRows = useMemo(() => filterAndSortSupplierDirectory(allScopedRows, filters), [allScopedRows, filters])
  const paged = useMemo(() => paginateSupplierDirectory(filteredRows, requestedPage, pageSize), [filteredRows, requestedPage, pageSize])

  const [expandedCaps, setExpandedCaps] = useState<Record<string, boolean>>({})
  const [modalActionState, setModalActionState] = useState<{ actor: string; value: RowModalAction } | null>(null)
  const [verifyStatus, setVerifyStatus] = useState<SupplierVerification>('VERIFIED')
  const [verifyNotes, setVerifyNotes] = useState('')
  const [mutating, setMutating] = useState(false)
  const [mutationErrorState, setMutationErrorState] = useState<{ actor: string; message: string } | null>(null)
  const [mutationSuccessState, setMutationSuccessState] = useState<{ actor: string; message: string } | null>(null)
  const [pendingMutationState, setPendingMutationState] = useState<{ actor: string; value: PendingMutation } | null>(null)
  const mutationLock = useRef(false)

  // HF05-F: Synchronous actor isolation for dialogs and pending mutation state without effect setState.
  const modalAction = modalActionState?.actor === actorScope ? modalActionState.value : null
  const mutationError = mutationErrorState?.actor === actorScope ? mutationErrorState.message : null
  const mutationSuccess = mutationSuccessState?.actor === actorScope ? mutationSuccessState.message : null
  const pendingMutation = pendingMutationState?.actor === actorScope ? pendingMutationState.value : null
  const setModalAction = (next: RowModalAction | null) => setModalActionState(next ? { actor: actorScope, value: next } : null)
  const setMutationError = (next: string | null) => setMutationErrorState(next ? { actor: actorScope, message: next } : null)
  const setMutationSuccess = (next: string | null) => setMutationSuccessState(next ? { actor: actorScope, message: next } : null)
  const setPendingMutation = (next: PendingMutation | null) => setPendingMutationState(next ? { actor: actorScope, value: next } : null)

  const hasActiveFilter = Boolean(
    filters.keyword.trim()
    || filters.supplierType
    || filters.capability
    || filters.engagementType
    || filters.status
    || filters.verificationStatus,
  )

  const resetFilters = () => {
    const next = new URLSearchParams()
    if (pageSize !== 20) next.set('size', String(pageSize))
    setSearchParams(next, { replace: true })
  }

  async function executeRowAction() {
    if (!modalAction || mutationLock.current || pendingMutation || loading || !access.userId) return
    const { row, type } = modalAction
    // HF05-G: Re-verify current actor permission and row presence in active scope before mutating.
    const permitted = (type === 'verify' && canVerify)
      || ((type === 'activate' || type === 'deactivate') && canStatusChange)
      || (type === 'delete' && canDelete)
    const stillPresent = allScopedRows.some(item => item.supplierId === row.supplierId)
    if (!permitted || !stillPresent) {
      setModalAction(null)
      setMutationError('Quyền thao tác hoặc dữ liệu danh sách đã thay đổi. Vui lòng tải lại trước khi thực hiện.')
      return
    }
    mutationLock.current = true
    setMutating(true)
    setMutationError(null)
    setMutationSuccess(null)
    try {
      if (type === 'activate') {
        await supplierApi.activate(row.supplierId)
        setMutationSuccess(`Đã kích hoạt nhà cung ứng “${row.supplierName}”.`)
      } else if (type === 'deactivate') {
        await supplierApi.deactivate(row.supplierId)
        setMutationSuccess(`Đã ngừng hoạt động nhà cung ứng “${row.supplierName}”.`)
      } else if (type === 'verify') {
        await supplierApi.verify(row.supplierId, {
          verificationStatus: verifyStatus,
          verificationNotes: verifyNotes.trim() || null,
        })
        setMutationSuccess(`Đã cập nhật xác minh cho “${row.supplierName}”.`)
      } else if (type === 'delete') {
        await supplierApi.deleteUnused(row.supplierId)
        setMutationSuccess(`Đã xóa nhà cung ứng chưa sử dụng “${row.supplierName}”.`)
      }
      setModalAction(null)
      setReloadKey((k) => k + 1)
    } catch (err) {
      if (mutationOutcomeUnknown(err)) {
        setPendingMutation({
          type,
          supplierId: row.supplierId,
          supplierName: row.supplierName,
          expectedStatus: type === 'activate' ? 'ACTIVE' : type === 'deactivate' ? 'INACTIVE' : undefined,
          expectedVerification: type === 'verify' ? verifyStatus : undefined,
        })
        setModalAction(null)
      }
      setMutationError(formatSupplierV3Error(err, 'Không thể hoàn tất thao tác trên nhà cung ứng.'))
    } finally {
      mutationLock.current = false
      setMutating(false)
    }
  }

  async function reconcilePendingMutation() {
    if (!pendingMutation || mutationLock.current) return
    mutationLock.current = true
    setMutating(true)
    try {
      if (pendingMutation.type === 'delete') {
        // ECO-R1.7: Identity-specific GET /api/suppliers/{supplierId}. Never infer deletion from filtered list absence.
        let probe: Parameters<typeof reconcileSupplierDeleteProbe>[1]
        try {
          const found = await supplierApi.get(pendingMutation.supplierId)
          probe = { kind: 'FOUND', supplierId: found.id }
        } catch (err) {
          if (err instanceof ApiError && err.status === 404) {
            probe = { kind: 'NOT_FOUND' }
          } else {
            probe = {
              kind: 'ERROR',
              status: err instanceof ApiError ? err.status : undefined,
              message: formatSupplierV3Error(err, 'Chưa đọc được bản ghi nhà cung ứng từ máy chủ.'),
            }
          }
        }
        const result = reconcileSupplierDeleteProbe(pendingMutation.supplierId, probe)
        if (result.outcome === 'VERIFIED_DELETED') {
          setPendingMutation(null)
          setMutationError(null)
          setMutationSuccess(`Đã xác minh nhà cung ứng “${pendingMutation.supplierName}” đã được xóa (404 theo định danh).`)
          setReloadKey((k) => k + 1)
          return
        }
        setMutationError(result.message)
        return
      }

      const found = await supplierApi.get(pendingMutation.supplierId)
      if (
        found.id === pendingMutation.supplierId
        && ((pendingMutation.expectedStatus && found.status === pendingMutation.expectedStatus)
          || (pendingMutation.expectedVerification && found.verificationStatus === pendingMutation.expectedVerification))
      ) {
        setPendingMutation(null)
        setMutationError(null)
        setMutationSuccess(`Đã xác minh trạng thái mới của “${pendingMutation.supplierName}” từ máy chủ.`)
        setReloadKey((k) => k + 1)
      } else {
        setMutationError('Trạng thái trên máy chủ vẫn chưa phản ánh thao tác trước đó. Tiếp tục giữ khóa để tránh gửi trùng.')
      }
    } catch (err) {
      setMutationError(formatSupplierV3Error(err, 'Chưa đọc được dữ liệu hiện hành từ máy chủ.'))
    } finally {
      mutationLock.current = false
      setMutating(false)
    }
  }

  function renderCapabilities(row: SupplierDirectoryRow) {
    if (!isCommercialScope) {
      return <span className={styles.subtext}>Không áp dụng (ngoài danh mục thương mại)</span>
    }
    if (row.classificationState === 'UNAVAILABLE') {
      return <Badge label="Chưa tải được phân loại" tone="warning" />
    }
    if (row.capabilities.length === 0) {
      return <span className={styles.subtext}>Chưa phân loại</span>
    }
    const expanded = Boolean(expandedCaps[row.supplierId])
    const visible = expanded ? row.capabilities : row.capabilities.slice(0, 2)
    const remaining = row.capabilities.length - visible.length
    return (
      <div className={styles.badgeList}>
        {visible.map((cap) => (
          <Badge key={cap} label={formatCapability(cap)} tone="neutral" />
        ))}
        {remaining > 0 && (
          <Button
            type="button"
            tone="text"
            size="compact"
            autoWidth
            onClick={() => setExpandedCaps((prev) => ({ ...prev, [row.supplierId]: true }))}
          >
            +{remaining} năng lực
          </Button>
        )}
      </div>
    )
  }

  function renderRowActions(row: SupplierDirectoryRow) {
    const detailUrl = routes.operations.suppliers.detail(row.supplierId)
    const menuItems: OverflowMenuItem[] = [
      ...(canUpdate ? [{
        id: 'edit',
        label: 'Chỉnh sửa thông tin',
        onSelect: () => navigate(routes.operations.suppliers.edit(row.supplierId)),
      }] : []),
      ...(canVerify ? [{
        id: 'verify',
        label: 'Xác minh hồ sơ',
        onSelect: () => {
          setVerifyStatus('VERIFIED')
          setVerifyNotes('')
          setMutationError(null)
          setModalAction({ type: 'verify', row })
        },
      }] : []),
      ...(canStatusChange && row.status !== 'ACTIVE' ? [{
        id: 'activate',
        label: 'Kích hoạt',
        onSelect: () => { setMutationError(null); setModalAction({ type: 'activate', row }) },
      }] : []),
      ...(canStatusChange && row.status === 'ACTIVE' ? [{
        id: 'deactivate',
        label: 'Ngừng hoạt động',
        onSelect: () => { setMutationError(null); setModalAction({ type: 'deactivate', row }) },
      }] : []),
      ...(canDelete && row.status !== 'ACTIVE' ? [{
        id: 'delete',
        label: 'Xóa nhà cung ứng',
        danger: true,
        dividerBefore: true,
        onSelect: () => { setMutationError(null); setModalAction({ type: 'delete', row }) },
      }] : []),
    ]
    return (
      <div className={styles.rowActionsCell}>
        <ButtonLink to={detailUrl} tone="secondary" size="compact" autoWidth>
          Xem chi tiết
        </ButtonLink>
        {hasAnyRowMenuAction && (
          <ActionOverflowMenu
            items={menuItems}
            label={`Thao tác khác cho ${row.supplierName}`}
            disabled={Boolean(pendingMutation) || mutating}
          />
        )}
      </div>
    )
  }

  return (
    <AdminShell>
      <div className={styles.page}>
        {/* A. Page Header */}
        <PageHeader
          title="Nhà cung ứng"
          description="Quản lý thông tin đối tác, năng lực và hợp đồng cung ứng."
          breadcrumbItems={[
            { label: 'Quản lý vận hành', to: routes.operations.root() },
            { label: 'Nhà cung ứng', to: routes.operations.suppliers.list() },
          ]}
          actions={
            <div className={styles.actionRow}>
              <Button tone="secondary" size="compact" autoWidth onClick={() => setReloadKey((k) => k + 1)} disabled={loading}>
                Tải lại
              </Button>
              {canCreate && (
                <ButtonLink to={routes.operations.suppliers.new()} size="compact" autoWidth>
                  Thêm nhà cung ứng
                </ButtonLink>
              )}
            </div>
          }
        />

        {/* B. Operational Summary (external commercial population only; never mixed with internal/simulation records) */}
        {isCommercialScope ? (
          <section className={styles.summaryStrip} aria-label="Tổng quan nhà cung ứng bên ngoài">
            <div className={styles.summaryStat}>
              <span className={styles.summaryStatLabel}>Tổng số nhà cung ứng</span>
              <span className={styles.summaryStatValue}>{loading || bothFailed ? '—' : summary.total}</span>
            </div>
            <div className={styles.summaryStat}>
              <span className={styles.summaryStatLabel}>Đang hoạt động</span>
              <span className={`${styles.summaryStatValue} ${styles.summaryStatActive}`}>
                {loading || bothFailed ? '—' : summary.active}
              </span>
            </div>
            <div className={styles.summaryStat}>
              <span className={styles.summaryStatLabel}>Ngừng hoạt động</span>
              <span className={styles.summaryStatValue}>{loading || bothFailed ? '—' : summary.inactive}</span>
            </div>
            <div className={styles.summaryStat}>
              <span className={styles.summaryStatLabel}>Chưa phân loại</span>
              <span className={`${styles.summaryStatValue} ${summary.unclassified ? styles.summaryStatWarn : ''}`}>
                {loading || bothFailed || summary.unclassified === null ? '—' : summary.unclassified}
              </span>
            </div>
          </section>
        ) : (
          <Notice tone="info" title={`Đang xem phạm vi quản trị riêng: ${SUPPLIER_DIRECTORY_SCOPE_LABELS[directoryScope]}`}>
            <p>
              Các bản ghi nội bộ/mô phỏng/chưa xác định nguồn được tách biệt hoàn toàn khỏi danh mục và chỉ số KPI nhà cung ứng thương mại.
              Hệ thống không gọi phân loại năng lực thương mại trên phạm vi này.
            </p>
          </Notice>
        )}

        {!loading && dataState.classificationError && !bothFailed && (
          <Notice tone="warning" title="Chưa tải được dữ liệu phân loại năng lực">
            <p>{dataState.classificationError} Danh sách vẫn hiển thị thông tin đối tác cơ bản; số liệu “Chưa phân loại” đang tạm ẩn để tránh sai lệch.</p>
          </Notice>
        )}

        {!loading && dataState.identityError && !bothFailed && (
          <Notice tone="warning" title="Chưa tải được thông tin liên hệ đầy đủ">
            <p>{dataState.identityError} Danh sách đang hiển thị các đối tác từ dữ liệu phân loại năng lực.</p>
          </Notice>
        )}

        {mutationSuccess && (
          <Notice tone="success" title="Đã cập nhật">
            <p>{mutationSuccess}</p>
          </Notice>
        )}

        {mutationError && !modalAction && (
          <Notice tone="error" title="Chưa hoàn tất thao tác" role="alert">
            <p>{mutationError}</p>
          </Notice>
        )}

        {pendingMutation && (
          <Notice tone="warning" title="Cần đối chiếu trạng thái trước khi thao tác tiếp">
            <p>
              Chưa xác minh được kết quả thao tác trên <strong>{pendingMutation.supplierName}</strong>. Không tự động
              gửi lại yêu cầu; hãy đọc lại dữ liệu mới nhất từ máy chủ.
            </p>
            <Button tone="secondary" size="compact" autoWidth disabled={mutating} onClick={() => void reconcilePendingMutation()}>
              Đọc lại từ máy chủ
            </Button>
          </Notice>
        )}

        {/* C. Search & Filter Toolbar */}
        <Panel>
          <div className={styles.directoryToolbar}>
            <Field htmlFor="ops-suppliers-search" label="Tìm nhà cung ứng">
              <input
                id="ops-suppliers-search"
                type="search"
                className={controls.input}
                placeholder="Tìm theo tên đối tác, liên hệ…"
                value={filters.keyword}
                onChange={(e) => updateQuery({ q: e.target.value || null })}
              />
            </Field>

            {canInspectInternalScope && (
              <Field htmlFor="ops-suppliers-scope" label="Phạm vi nguồn cung">
                <select
                  id="ops-suppliers-scope"
                  className={controls.select}
                  value={directoryScope}
                  onChange={(e) => {
                    const nextScope = e.target.value as SupplierDirectoryScope
                    updateQuery({
                      scope: nextScope === 'COMMERCIAL' ? null : nextScope,
                      type: null,
                      cap: null,
                      eng: null,
                    })
                  }}
                >
                  <option value="COMMERCIAL">{SUPPLIER_DIRECTORY_SCOPE_LABELS.COMMERCIAL}</option>
                  <option value="INTERNAL_SHIP">{SUPPLIER_DIRECTORY_SCOPE_LABELS.INTERNAL_SHIP}</option>
                  <option value="INTERNAL_FLEET">{SUPPLIER_DIRECTORY_SCOPE_LABELS.INTERNAL_FLEET}</option>
                  <option value="CASMS_SIMULATION_ONLY">{SUPPLIER_DIRECTORY_SCOPE_LABELS.CASMS_SIMULATION_ONLY}</option>
                  <option value="UNRESOLVED_SOURCE">{SUPPLIER_DIRECTORY_SCOPE_LABELS.UNRESOLVED_SOURCE}</option>
                </select>
              </Field>
            )}

            {supplierTypes.length > 0 && (
              <Field htmlFor="ops-suppliers-type" label="Loại hình">
                <select
                  id="ops-suppliers-type"
                  className={controls.select}
                  value={filters.supplierType}
                  onChange={(e) => updateQuery({ type: e.target.value || null })}
                >
                  <option value="">Tất cả loại hình</option>
                  {supplierTypes.map((type) => (
                    <option key={type} value={type}>{formatSupplierTypeLabel(type) ?? type}</option>
                  ))}
                </select>
              </Field>
            )}

            <Field htmlFor="ops-suppliers-capability" label="Năng lực cung ứng">
              <select
                id="ops-suppliers-capability"
                className={controls.select}
                value={filters.capability}
                onChange={(e) => updateQuery({ cap: e.target.value || null })}
              >
                <option value="">Tất cả năng lực</option>
                {ASSIGNABLE_EXTERNAL_CAPABILITIES.map((cap) => (
                  <option key={cap} value={cap}>{CAPABILITY_LABELS[cap]}</option>
                ))}
              </select>
            </Field>

            <Field htmlFor="ops-suppliers-engagement" label="Hình thức hợp tác">
              <select
                id="ops-suppliers-engagement"
                className={controls.select}
                value={filters.engagementType}
                onChange={(e) => updateQuery({ eng: e.target.value || null })}
              >
                <option value="">Tất cả hình thức</option>
                <option value="LONG_TERM">{ENGAGEMENT_LABELS.LONG_TERM}</option>
                <option value="SHORT_TERM">{ENGAGEMENT_LABELS.SHORT_TERM}</option>
              </select>
            </Field>

            <Field htmlFor="ops-suppliers-status" label="Trạng thái">
              <select
                id="ops-suppliers-status"
                className={controls.select}
                value={filters.status}
                onChange={(e) => updateQuery({ status: e.target.value || null })}
              >
                <option value="">Tất cả trạng thái</option>
                <option value="ACTIVE">{SUPPLIER_STATUS_LABELS.ACTIVE}</option>
                <option value="INACTIVE">{SUPPLIER_STATUS_LABELS.INACTIVE}</option>
              </select>
            </Field>

            <Field htmlFor="ops-suppliers-verification" label="Xác minh">
              <select
                id="ops-suppliers-verification"
                className={controls.select}
                value={filters.verificationStatus}
                onChange={(e) => updateQuery({ ver: e.target.value || null })}
              >
                <option value="">Tất cả xác minh</option>
                <option value="VERIFIED">{SUPPLIER_VERIFICATION_LABELS.VERIFIED}</option>
                <option value="PENDING">{SUPPLIER_VERIFICATION_LABELS.PENDING}</option>
                <option value="REJECTED">{SUPPLIER_VERIFICATION_LABELS.REJECTED}</option>
              </select>
            </Field>

            <Field htmlFor="ops-suppliers-sort" label="Sắp xếp">
              <select
                id="ops-suppliers-sort"
                className={controls.select}
                value={filters.sortBy}
                onChange={(e) => updateQuery({ sort: e.target.value === DEFAULT_DIRECTORY_FILTERS.sortBy ? null : e.target.value }, false)}
              >
                <option value="name_asc">Tên A → Z</option>
                <option value="name_desc">Tên Z → A</option>
                <option value="status">Đang hoạt động trước</option>
                <option value="updated_desc">Cập nhật mới nhất</option>
              </select>
            </Field>

            {hasActiveFilter && (
              <div className={styles.actionRow}>
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={resetFilters}>
                  Xóa bộ lọc
                </Button>
              </div>
            )}
          </div>
        </Panel>

        {/* D. Supplier Data Table & Pagination */}
        <Panel>
          <div className={styles.directoryMetaBar}>
            <span>
              {loading || bothFailed
                ? 'Đang đối chiếu danh sách nhà cung ứng bên ngoài…'
                : `Hiển thị ${paged.startIndex}–${paged.endIndex} / ${paged.totalItems} nhà cung ứng phù hợp`}
            </span>
            <span>
              {isCommercialScope
                ? 'Đã loại trừ nguồn tàu nội bộ và dữ liệu mô phỏng khỏi danh mục đối tác thương mại.'
                : `Phạm vi quản trị riêng: ${SUPPLIER_DIRECTORY_SCOPE_LABELS[directoryScope]}.`}
            </span>
          </div>

          {loading ? (
            <Loading label="Đang tải danh sách nhà cung ứng…" />
          ) : bothFailed ? (
            <Notice tone="error" title="Không tải được danh sách nhà cung ứng" role="alert">
              <p>{dataState.identityError ?? dataState.classificationError}</p>
              <Button tone="secondary" size="compact" autoWidth onClick={() => setReloadKey((k) => k + 1)}>
                Thử lại
              </Button>
            </Notice>
          ) : paged.totalItems === 0 ? (
            <Empty title={hasActiveFilter ? 'Không có nhà cung ứng khớp bộ lọc' : 'Chưa có nhà cung ứng bên ngoài'}>
              <p className={styles.subtext}>
                {hasActiveFilter
                  ? 'Thử thay đổi từ khóa tìm kiếm hoặc đặt lại bộ lọc.'
                  : 'Tạo nhà cung ứng mới để bắt đầu phân loại năng lực và lập hợp đồng.'}
              </p>
              {hasActiveFilter && (
                <div style={{ marginTop: 'var(--space-3)' }}>
                  <Button tone="secondary" size="compact" autoWidth onClick={resetFilters}>
                    Xóa bộ lọc
                  </Button>
                </div>
              )}
            </Empty>
          ) : isCompact ? (
            <div className={styles.mobileCardList} role="list" aria-label="Danh sách nhà cung ứng">
              {paged.items.map((row) => (
                <article key={row.supplierId} role="listitem" className={styles.mobileCard}>
                  <div className={styles.mobileCardHeader}>
                    <div className={styles.identityStack}>
                      <Link to={routes.operations.suppliers.detail(row.supplierId)} className={styles.identityPrimary}>
                        {row.supplierName}
                      </Link>
                      {row.supplierType && (
                        <span className={styles.identitySecondary}>
                          {isCommercialScope ? formatSupplierTypeLabel(row.supplierType) : SUPPLIER_DIRECTORY_SCOPE_LABELS[directoryScope]}
                        </span>
                      )}
                    </div>
                    <div className={styles.statusStack}>
                      <Badge label={SUPPLIER_STATUS_LABELS[row.status]} tone={supplierStatusTone(row.status)} />
                      <Badge
                        label={SUPPLIER_VERIFICATION_LABELS[row.verificationStatus]}
                        tone={verificationStatusTone(row.verificationStatus)}
                      />
                    </div>
                  </div>
                  <dl className={styles.mobileCardMeta}>
                    <div>
                      <dt>Năng lực cung ứng</dt>
                      <dd>{renderCapabilities(row)}</dd>
                    </div>
                    <div>
                      <dt>Hình thức hợp tác</dt>
                      <dd>
                        {row.classificationState === 'UNAVAILABLE'
                          ? '—'
                          : formatEngagement(row.engagementType)}
                      </dd>
                    </div>
                    <div>
                      <dt>Liên hệ</dt>
                      <dd>{row.contactName ?? '—'}{row.contactPhone ? ` · ${row.contactPhone}` : ''}</dd>
                    </div>
                  </dl>
                  {renderRowActions(row)}
                </article>
              ))}
            </div>
          ) : (
            <div className={styles.tableScroll}>
              <DataTable
                label="Danh sách nhà cung ứng bên ngoài"
                headers={['Nhà cung ứng', 'Năng lực cung ứng', 'Hình thức hợp tác', 'Liên hệ', 'Trạng thái', 'Thao tác']}
              >
                {paged.items.map((row) => (
                  <tr key={row.supplierId}>
                    <td>
                      <div className={styles.identityStack}>
                        <Link to={routes.operations.suppliers.detail(row.supplierId)} className={styles.identityPrimary}>
                          {row.supplierName}
                        </Link>
                        {row.supplierType && (
                        <span className={styles.identitySecondary}>
                          {isCommercialScope ? formatSupplierTypeLabel(row.supplierType) : SUPPLIER_DIRECTORY_SCOPE_LABELS[directoryScope]}
                        </span>
                      )}
                      </div>
                    </td>
                    <td>{renderCapabilities(row)}</td>
                    <td>
                      {row.classificationState === 'UNAVAILABLE' ? (
                        <span className={styles.subtext}>—</span>
                      ) : (
                        <Badge
                          label={formatEngagement(row.engagementType)}
                          tone={row.engagementType ? 'info' : 'warning'}
                        />
                      )}
                    </td>
                    <td>
                      <div className={styles.contactStack}>
                        <span>{row.contactName ?? '—'}</span>
                        {(row.contactPhone || row.contactEmail) && (
                          <span className={styles.identitySecondary}>
                            {[row.contactPhone, row.contactEmail].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      <div className={styles.statusStack}>
                        <Badge label={SUPPLIER_STATUS_LABELS[row.status]} tone={supplierStatusTone(row.status)} />
                        <Badge
                          label={SUPPLIER_VERIFICATION_LABELS[row.verificationStatus]}
                          tone={verificationStatusTone(row.verificationStatus)}
                        />
                      </div>
                    </td>
                    <td>{renderRowActions(row)}</td>
                  </tr>
                ))}
              </DataTable>
            </div>
          )}

          {!loading && !bothFailed && paged.totalItems > 0 && (
            <div className={styles.paginationBar}>
              <span role="status">
                Trang {paged.page} / {paged.totalPages} ({paged.totalItems} nhà cung ứng)
              </span>
              <div className={styles.paginationControls}>
                <label htmlFor="ops-suppliers-page-size" className={styles.subtext}>Hiển thị</label>
                <select
                  id="ops-suppliers-page-size"
                  className={controls.select}
                  style={{ width: 'auto' }}
                  value={pageSize}
                  onChange={(e) => updateQuery({ size: e.target.value })}
                >
                  <option value={10}>10 / trang</option>
                  <option value={20}>20 / trang</option>
                  <option value={50}>50 / trang</option>
                </select>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  disabled={paged.page <= 1}
                  onClick={() => updateQuery({ page: String(paged.page - 1) }, false)}
                >
                  Trang trước
                </Button>
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  disabled={paged.page >= paged.totalPages}
                  onClick={() => updateQuery({ page: String(paged.page + 1) }, false)}
                >
                  Trang sau
                </Button>
              </div>
            </div>
          )}
        </Panel>

        {modalAction && (
          <Modal
            busy={mutating}
            title={
              modalAction.type === 'activate'
                ? 'Kích hoạt nhà cung ứng?'
                : modalAction.type === 'deactivate'
                  ? 'Ngừng hoạt động nhà cung ứng?'
                  : modalAction.type === 'verify'
                    ? 'Ghi nhận xác minh nhà cung ứng'
                    : 'Xóa nhà cung ứng chưa sử dụng?'
            }
            description={modalAction.row.supplierName}
            onClose={() => { if (!mutating) setModalAction(null) }}
            footer={
              <div className={styles.actionRowEnd}>
                <Button tone="secondary" size="compact" autoWidth disabled={mutating} onClick={() => setModalAction(null)}>
                  Quay lại
                </Button>
                <Button
                  tone={modalAction.type === 'delete' ? 'danger' : 'primary'}
                  size="compact"
                  autoWidth
                  busy={mutating}
                  disabled={mutating}
                  onClick={() => void executeRowAction()}
                >
                  {modalAction.type === 'activate'
                    ? 'Kích hoạt'
                    : modalAction.type === 'deactivate'
                      ? 'Ngừng hoạt động'
                      : modalAction.type === 'verify'
                        ? 'Lưu kết quả xác minh'
                        : 'Xóa nhà cung ứng'}
                </Button>
              </div>
            }
          >
            {modalAction.type === 'verify' ? (
              <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
                <Field htmlFor="verify-status-select" label="Kết quả xác minh *">
                  <select
                    id="verify-status-select"
                    className={controls.select}
                    value={verifyStatus}
                    onChange={(e) => setVerifyStatus(e.target.value as SupplierVerification)}
                  >
                    <option value="VERIFIED">{SUPPLIER_VERIFICATION_LABELS.VERIFIED}</option>
                    <option value="REJECTED">{SUPPLIER_VERIFICATION_LABELS.REJECTED}</option>
                    <option value="PENDING">{SUPPLIER_VERIFICATION_LABELS.PENDING}</option>
                  </select>
                </Field>
                <Field htmlFor="verify-notes-input" label="Ghi chú xác minh (tùy chọn)">
                  <textarea
                    id="verify-notes-input"
                    className={controls.textarea}
                    rows={3}
                    value={verifyNotes}
                    onChange={(e) => setVerifyNotes(e.target.value)}
                  />
                </Field>
              </div>
            ) : modalAction.type === 'delete' ? (
              <p>Chỉ có thể xóa nhà cung ứng chưa được liên kết với hợp đồng, tour trên bờ hoặc kế hoạch chuyến đi.</p>
            ) : modalAction.type === 'deactivate' ? (
              <p>Nhà cung ứng sẽ tạm dừng kích hoạt hợp đồng mới cho đến khi được kích hoạt lại.</p>
            ) : (
              <p>Nhà cung ứng sẽ chuyển sang trạng thái Đang hoạt động sau khi xác nhận.</p>
            )}
            {mutationError && (
              <div style={{ marginTop: 'var(--space-3)' }}>
                <Notice tone="error" title="Không thể thực hiện" role="alert">{mutationError}</Notice>
              </div>
            )}
          </Modal>
        )}
      </div>
    </AdminShell>
  )
}
