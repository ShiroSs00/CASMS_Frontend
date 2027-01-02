import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  Badge,
  Button,
  DataTable,
  Empty,
  Field,
  Icon,
  ListFilters,
  ListFooter,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
  Tabs,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { formatDeckCodeOrFallback, formatModelCabinCodeVi } from '@/shared/lib/clean-core-labels'
import {
  FLEET_AREA_TYPE_LABELS,
  FLEET_STANDARD_ELIGIBILITY_LABELS,
  formatShipModelCodeVi,
  getShipModelDetail,
  importModelVersionBundle,
  importShipModelBundle,
  listCabinTypes,
  listModelVersionCabinProfiles,
  listModelVersions,
  listShipModels,
  retireShipModel,
  updateModelVersionStandardEligibility,
  upsertModelVersionCabinProfiles,
  type FleetCabinType,
  type FleetModel,
  type FleetModelDetail,
  type FleetModelVersion,
  type FleetPage,
  type ModelCabinProfileView,
} from './fleet-api'
import styles from './FleetWorkspace.module.css'

const MAX_BUNDLE_BYTES = 64 * 1024 * 1024
const MODEL_PAGE_SIZE = 20
const VERSION_PAGE_SIZE = 20

const MODEL_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Đang hoạt động',
  RETIRED: 'Ngừng sử dụng',
  INACTIVE: 'Tạm ngừng',
}

function formatModelStatusLabel(status: string): string {
  return MODEL_STATUS_LABELS[status] ?? 'Không xác định'
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export type ModelViewerRenderer = (props: {
  modelId: string
  versionId: string
  selectedNode: string
  onPick: (node: string) => void
  selectionLabel?: string
  selectionContext?: string
}) => ReactNode

type ModelDetailCacheEntry =
  | { status: 'loaded'; detail: FleetModelDetail }
  | { status: 'forbidden'; error: string }
  | { status: 'error'; error: string }

type DetailSlice = {
  modelId: string
  settledKey: string
  status: 'idle' | 'loaded' | 'forbidden' | 'error'
  detail: FleetModelDetail | null
  error: string | null
}

type VersionsSlice = {
  modelId: string
  page: number
  total: number
  items: readonly FleetModelVersion[]
  settledKey: string
  error: string | null
  forbidden: boolean
}

type ImportFieldErrors = {
  code?: string
  name?: string
  file?: string
}

export function ShipModelsPage({
  canImport = false,
  renderViewer,
}: {
  canImport?: boolean
  renderViewer?: ModelViewerRenderer
}) {
  // List state (preserved across opening/closing detail)
  const [draftQuery, setDraftQuery] = useState('')
  const [appliedQuery, setAppliedQuery] = useState('')
  const [page, setPage] = useState(0)

  // Live debounced search for ship models library
  useEffect(() => {
    const trimmed = draftQuery.trim()
    if (trimmed === appliedQuery) return
    const timer = window.setTimeout(() => {
      setPage(0)
      setAppliedQuery(trimmed)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [draftQuery, appliedQuery])
  const [reloadTick, setReloadTick] = useState(0)

  const listKey = `${appliedQuery}|${page}|${reloadTick}`
  const [modelsPage, setModelsPage] = useState<FleetPage<FleetModel> | null>(null)
  const [settledKey, setSettledKey] = useState('')
  const [listError, setListError] = useState<string | null>(null)
  const [listForbidden, setListForbidden] = useState(false)
  const [feedback, setFeedback] = useState<{ title: string; message: string; readbackWarning?: boolean } | null>(null)

  // Detail & version state (isolated per modelId; per-session cache never fires N GETs on list load)
  const [selectedModel, setSelectedModel] = useState<FleetModel | null>(null)
  const [selectedVersion, setSelectedVersion] = useState<FleetModelVersion | null>(null)
  const [detailCache, setDetailCache] = useState<Record<string, ModelDetailCacheEntry>>({})
  const [detailReloadTick, setDetailReloadTick] = useState(0)
  const [detailSlice, setDetailSlice] = useState<DetailSlice>({
    modelId: '',
    settledKey: '',
    status: 'idle',
    detail: null,
    error: null,
  })
  const [versionsPageIndex, setVersionsPageIndex] = useState(0)
  const [versionsReloadTick, setVersionsReloadTick] = useState(0)
  const [versionsSlice, setVersionsSlice] = useState<VersionsSlice>({
    modelId: '',
    page: 0,
    total: 0,
    items: [],
    settledKey: '',
    error: null,
    forbidden: false,
  })
  const [selectedNode, setSelectedNode] = useState('')
  const [selectedAreaKey, setSelectedAreaKey] = useState('')
  const [structureTab, setStructureTab] = useState<'areas' | 'decks' | 'cabins'>('areas')

  // Focus & scroll preservation for List <-> Detail
  const savedScrollYRef = useRef(0)
  const lastOpenedModelIdRef = useRef<string | null>(null)
  const detailHeadingRef = useRef<HTMLHeadingElement>(null)

  // Import modal state
  const [importModal, setImportModal] = useState<'new-model' | 'new-version' | null>(null)
  const [importTargetModel, setImportTargetModel] = useState<FleetModel | null>(null)
  const [importCode, setImportCode] = useState('')
  const [importName, setImportName] = useState('')
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importFieldErrors, setImportFieldErrors] = useState<ImportFieldErrors>({})
  const [importError, setImportError] = useState<string | null>(null)
  const [importAmbiguousTimeout, setImportAmbiguousTimeout] = useState(false)
  const [importing, setImporting] = useState(false)
  const importLockRef = useRef(false)

  // Model retire & standard cabin profiles / eligibility governance (S2-01)
  const [retireModalOpen, setRetireModalOpen] = useState(false)
  const [retireBusy, setRetireBusy] = useState(false)
  const [retireError, setRetireError] = useState<string | null>(null)
  const [govModalOpen, setGovModalOpen] = useState(false)
  const [govLoading, setGovLoading] = useState(false)
  const [govBusy, setGovBusy] = useState(false)
  const [govError, setGovError] = useState<string | null>(null)
  const [govProfiles, setGovProfiles] = useState<readonly ModelCabinProfileView[]>([])
  const [govCabinTypes, setGovCabinTypes] = useState<readonly FleetCabinType[]>([])
  const [govEligibilityTarget, setGovEligibilityTarget] = useState<'STANDARD_APPROVED' | 'STANDARD_DRAFT' | 'LEGACY_RESTRICTED'>('STANDARD_DRAFT')
  const [govProfileDrafts, setGovProfileDrafts] = useState<Record<string, { defaultCabinTypeId: string; displayRoomLabel: string; approvalStatus: 'PENDING_APPROVAL' | 'APPROVED' | 'RETIRED' }>>({})
  const govAbortRef = useRef<AbortController | null>(null)
  const govSeqRef = useRef(0)

  function closeGovernanceModal() {
    if (govBusy) return
    govAbortRef.current?.abort()
    govAbortRef.current = null
    govSeqRef.current += 1
    setGovModalOpen(false)
    setGovLoading(false)
  }

  const loadingList = settledKey !== listKey

  // Fetch ship model library (abortable; stale responses discarded)
  useEffect(() => {
    const controller = new AbortController()
    listShipModels({ q: appliedQuery, page, size: MODEL_PAGE_SIZE, signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return
        setModelsPage(result)
        setListError(null)
        setListForbidden(false)
        setSettledKey(listKey)
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        const isForbidden = err instanceof CleanCoreApiError && err.status === 403
        setListForbidden(isForbidden)
        setListError(
          isForbidden
            ? 'Bạn không có quyền xem thư viện mô hình tàu.'
            : err instanceof CleanCoreApiError
              ? err.message
              : 'Không thể tải thư viện mô hình tàu.',
        )
        setSettledKey(listKey)
      })
    return () => controller.abort()
  }, [appliedQuery, page, listKey])

  // Fetch model detail (GET /ship-models/{id}) strictly isolated to selectedModel.id
  const activeModelId = selectedModel?.id ?? ''
  const detailRequestKey = `${activeModelId}|${detailReloadTick}`
  const loadingDetail = Boolean(activeModelId) && detailSlice.settledKey !== detailRequestKey

  useEffect(() => {
    if (!activeModelId) return
    const controller = new AbortController()
    getShipModelDetail({ modelId: activeModelId, signal: controller.signal })
      .then(detail => {
        if (controller.signal.aborted) return
        setDetailSlice({
          modelId: activeModelId,
          settledKey: detailRequestKey,
          status: 'loaded',
          detail,
          error: null,
        })
        setDetailCache(prev => ({
          ...prev,
          [activeModelId]: { status: 'loaded', detail },
        }))
        // Default viewing version to confirmed latestVersion ONLY if user hasn't picked a version for this modelId
        setSelectedVersion(prev => {
          if (prev && prev.modelId === activeModelId) return prev
          return detail.latestVersion
        })
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        const isForbidden = err instanceof CleanCoreApiError && err.status === 403
        const msg = isForbidden
          ? 'Bạn không có quyền xem mô hình này.'
          : err instanceof CleanCoreApiError
            ? err.message
            : 'Không thể tải chi tiết mô hình tàu.'
        setDetailSlice({
          modelId: activeModelId,
          settledKey: detailRequestKey,
          status: isForbidden ? 'forbidden' : 'error',
          detail: null,
          error: msg,
        })
        setDetailCache(prev => ({
          ...prev,
          [activeModelId]: isForbidden
            ? { status: 'forbidden', error: msg }
            : { status: 'error', error: msg },
        }))
      })
    return () => controller.abort()
  }, [activeModelId, detailRequestKey])

  // Fetch paginated versions strictly isolated to selectedModel.id
  const versionsRequestKey = `${activeModelId}|${versionsPageIndex}|${versionsReloadTick}`
  const loadingVersions = Boolean(activeModelId) && versionsSlice.settledKey !== versionsRequestKey

  useEffect(() => {
    if (!activeModelId) return
    const controller = new AbortController()
    listModelVersions({
      modelId: activeModelId,
      page: versionsPageIndex,
      size: VERSION_PAGE_SIZE,
      signal: controller.signal,
    })
      .then(res => {
        if (controller.signal.aborted) return
        const safeItems = res.items.filter(v => v.modelId === activeModelId)
        setVersionsSlice({
          modelId: activeModelId,
          page: res.page,
          total: res.total,
          items: safeItems,
          settledKey: versionsRequestKey,
          error: null,
          forbidden: false,
        })
        // Never overwrite an already-valid selectedVersion (e.g., latestVersion v21) with res.items[0]
        setSelectedVersion(prev => {
          if (prev && prev.modelId === activeModelId) {
            const refreshed = safeItems.find(v => v.id === prev.id)
            return refreshed ?? prev
          }
          if (selectedModel?.id === activeModelId && selectedModel.version) {
            return selectedModel.version
          }
          return prev
        })
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        const isForbidden = err instanceof CleanCoreApiError && err.status === 403
        setVersionsSlice({
          modelId: activeModelId,
          page: versionsPageIndex,
          total: 0,
          items: [],
          settledKey: versionsRequestKey,
          error: isForbidden
            ? 'Bạn không có quyền xem lịch sử phiên bản của mô hình này.'
            : err instanceof CleanCoreApiError
              ? err.message
              : 'Không thể tải danh sách phiên bản mô hình.',
          forbidden: isForbidden,
        })
      })
    return () => controller.abort()
  }, [activeModelId, selectedModel, versionsPageIndex, versionsRequestKey])

  function openModelDetail(model: FleetModel) {
    savedScrollYRef.current = window.scrollY
    lastOpenedModelIdRef.current = model.id
    const cached = detailCache[model.id]
    const initialVersion =
      cached?.status === 'loaded' ? cached.detail.latestVersion : model.version
    setSelectedModel(model)
    setSelectedVersion(initialVersion)
    setVersionsPageIndex(0)
    setSelectedNode('')
    setSelectedAreaKey('')
    setStructureTab('areas')
    setDetailSlice({
      modelId: model.id,
      settledKey: '',
      status: 'idle',
      detail: null,
      error: null,
    })
    setVersionsSlice({
      modelId: model.id,
      page: 0,
      total: 0,
      items: [],
      settledKey: '',
      error: null,
      forbidden: false,
    })
    requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: 'auto' })
      detailHeadingRef.current?.focus({ preventScroll: true })
    })
  }

  function closeModelDetail() {
    const returnModelId = lastOpenedModelIdRef.current
    const savedY = savedScrollYRef.current
    setSelectedModel(null)
    setSelectedVersion(null)
    setSelectedNode('')
    setSelectedAreaKey('')
    requestAnimationFrame(() => {
      window.scrollTo({ top: savedY, behavior: 'auto' })
      if (returnModelId) {
        document.getElementById(`fleet-model-open-${returnModelId}`)?.focus()
      }
    })
  }

  function openNewModelModal() {
    if (!canImport) return
    setImportTargetModel(null)
    setImportCode('')
    setImportName('')
    setImportFile(null)
    setImportFieldErrors({})
    setImportError(null)
    setImportAmbiguousTimeout(false)
    setImportModal('new-model')
  }

  function openNewVersionModal() {
    if (!selectedModel || !canImport) return
    if (activeDetailForbidden || loadingDetail || !activeDetail || activeDetail.status !== 'ACTIVE') {
      return
    }
    setImportTargetModel({
      ...selectedModel,
      status: activeDetail.status,
      version: activeDetail.latestVersion ?? selectedModel.version,
    })
    setImportFile(null)
    setImportFieldErrors({})
    setImportError(null)
    setImportAmbiguousTimeout(false)
    setImportModal('new-version')
  }

  async function handleImportSubmit(event: FormEvent) {
    event.preventDefault()
    if (importLockRef.current || importing) return

    if (importModal === 'new-model' && !canImport) {
      setImportError('Bạn không có quyền nhập mô hình tàu mới.')
      return
    }
    if (importModal === 'new-version') {
      const currentStatus =
        activeDetail && importTargetModel && activeDetail.id === importTargetModel.id
          ? activeDetail.status
          : importTargetModel?.status
      if (!canImport || activeDetailForbidden) {
        setImportError('Bạn không có quyền nhập phiên bản mới cho mô hình này.')
        return
      }
      if (currentStatus !== 'ACTIVE') {
        setImportError('Mô hình đã ngừng sử dụng, không thể nhập phiên bản mới.')
        return
      }
    }

    const nextFieldErrors: ImportFieldErrors = {}
    let firstInvalidId: string | null = null

    if (importModal === 'new-model') {
      if (!importCode.trim()) {
        nextFieldErrors.code = 'Vui lòng nhập mã mô hình.'
        firstInvalidId ??= 'model-import-code'
      } else if (importCode.trim().length > 64) {
        nextFieldErrors.code = 'Mã mô hình không vượt quá 64 ký tự.'
        firstInvalidId ??= 'model-import-code'
      }
      if (!importName.trim()) {
        nextFieldErrors.name = 'Vui lòng nhập tên mô hình.'
        firstInvalidId ??= 'model-import-name'
      } else if (importName.trim().length > 200) {
        nextFieldErrors.name = 'Tên mô hình không vượt quá 200 ký tự.'
        firstInvalidId ??= 'model-import-name'
      }
    }

    if (!importFile) {
      nextFieldErrors.file = 'Vui lòng chọn tệp nén gói mô hình (.zip).'
      firstInvalidId ??= 'model-import-file'
    } else if (!importFile.name.toLowerCase().endsWith('.zip')) {
      nextFieldErrors.file = 'Gói mô hình phải là tệp định dạng .zip.'
      firstInvalidId ??= 'model-import-file'
    } else if (importFile.size === 0) {
      nextFieldErrors.file = 'Tệp .zip đang rỗng. Vui lòng chọn tệp hợp lệ.'
      firstInvalidId ??= 'model-import-file'
    } else if (importFile.size > MAX_BUNDLE_BYTES) {
      nextFieldErrors.file = 'Dung lượng tệp nén vượt quá giới hạn tối đa 64 MiB.'
      firstInvalidId ??= 'model-import-file'
    }

    setImportFieldErrors(nextFieldErrors)
    if (firstInvalidId) {
      setImportError('Vui lòng kiểm tra lại các trường được đánh dấu trước khi tải lên.')
      document.getElementById(firstInvalidId)?.focus()
      return
    }

    importLockRef.current = true
    setImporting(true)
    setImportError(null)
    setImportAmbiguousTimeout(false)

    try {
      if (importModal === 'new-model') {
        const created = await importShipModelBundle({
          code: importCode.trim(),
          name: importName.trim(),
          file: importFile!,
        })
        setImportModal(null)
        setSelectedModel(created)
        setSelectedVersion(created.version)
        if (created.version) {
          setDetailCache(prev => ({
            ...prev,
            [created.id]: {
              status: 'loaded',
              detail: {
                id: created.id,
                code: created.code,
                name: created.name,
                status: created.status,
                latestVersion: created.version,
                versionCount: 1,
              },
            },
          }))
        }
        setVersionsPageIndex(0)
        setSelectedNode('')
        setSelectedAreaKey('')
        setFeedback({
          title: 'Đã nhập mô hình tàu mới',
          message: `Mô hình ${created.name} (${created.code}) đã được xác minh và lưu vào thư viện.`,
        })
        // Readback list & detail (if GET fails later, POST is never retried)
        setReloadTick(t => t + 1)
        setDetailReloadTick(t => t + 1)
        setVersionsReloadTick(t => t + 1)
      } else if (importModal === 'new-version' && importTargetModel) {
        const target = importTargetModel
        const createdVersion = await importModelVersionBundle({
          modelId: target.id,
          file: importFile!,
        })
        setImportModal(null)
        setSelectedModel(prev =>
          prev && prev.id === target.id
            ? { ...prev, version: createdVersion }
            : prev,
        )
        setDetailCache(prev => {
          const existing = prev[target.id]
          const prevCount = existing?.status === 'loaded' ? existing.detail.versionCount : 0
          return {
            ...prev,
            [target.id]: {
              status: 'loaded',
              detail: {
                id: target.id,
                code: target.code,
                name: target.name,
                status: target.status,
                latestVersion: createdVersion,
                versionCount: Math.max(prevCount + 1, createdVersion.version),
              },
            },
          }
        })
        setSelectedVersion(createdVersion)
        setSelectedNode('')
        setSelectedAreaKey('')
        setFeedback({
          title: 'Đã nhập phiên bản mô hình mới',
          message: `Phiên bản ${createdVersion.version} của mô hình ${target.name} (${target.code}) đã được lưu và chọn hiển thị.`,
        })
        setReloadTick(t => t + 1)
        setDetailReloadTick(t => t + 1)
        setVersionsReloadTick(t => t + 1)
      }
    } catch (err) {
      if (err instanceof CleanCoreApiError && (err.kind === 'timeout' || err.kind === 'network')) {
        setImportAmbiguousTimeout(true)
        setImportError(
          'Mất kết nối hoặc quá thời gian chờ khi tải gói lên. Hệ thống không tự gửi lại để tránh trùng lặp — vui lòng kiểm tra danh sách mô hình hoặc lịch sử phiên bản trước khi thử lại.',
        )
      } else if (err instanceof CleanCoreApiError && err.code) {
        setImportError(err.message)
        if (err.code === 'MODEL_CODE_ALREADY_EXISTS' || err.field === 'code') {
          setImportFieldErrors({ code: err.message })
          requestAnimationFrame(() => document.getElementById('model-import-code')?.focus())
        } else if (
          err.code.startsWith('ZIP_')
          || err.code.startsWith('MANIFEST_')
          || err.code.startsWith('GLB_')
          || err.code === 'SCENE_NODE_UNREACHABLE'
          || err.field === 'file'
        ) {
          setImportFieldErrors({ file: err.message })
          requestAnimationFrame(() => document.getElementById('model-import-file')?.focus())
        }
      } else if (err instanceof CleanCoreApiError && err.status === 413) {
        setImportError(
          'Tệp .zip vượt quá giới hạn dung lượng truyền tải của cổng kết nối hiện tại. Hãy tối ưu dung lượng tệp 3D (.glb) hoặc tải trực tiếp qua môi trường hỗ trợ gói lớn.',
        )
      } else if (err instanceof CleanCoreApiError && err.status === 409) {
        setImportError(
          importModal === 'new-model'
            ? `Mã mô hình "${importCode.trim().toUpperCase()}" đã tồn tại trong thư viện. Vui lòng dùng mã khác hoặc mở mô hình hiện có để nhập phiên bản mới.`
            : 'Không thể nhập phiên bản mới do trạng thái mô hình đã thay đổi. Vui lòng tải lại trang và kiểm tra lại.',
        )
      } else if (err instanceof CleanCoreApiError && err.status === 400) {
        setImportError(
          'Gói .zip không đạt chuẩn xác minh của máy chủ. Vui lòng kiểm tra manifest.json ở thư mục gốc, tệp .glb 2.0 hợp lệ, mã SHA-256 (nếu khai báo) và tên các node boong/khu vực/phòng khớp cảnh 3D.',
        )
      } else if (err instanceof CleanCoreApiError && err.status >= 500) {
        const sizeMb = importFile ? (importFile.size / (1024 * 1024)).toFixed(1) : null
        setImportError(
          sizeMb && Number(sizeMb) > 4.5
            ? `Máy chủ hoặc cổng kết nối không xử lý được tệp ${sizeMb} MB lúc này (cổng triển khai web thường giới hạn gói tải lên lớn hoặc timeout). Hãy thử tệp nhẹ hơn hoặc kiểm tra cấu hình máy chủ tải tệp.`
            : 'Máy chủ gặp lỗi khi giải nén hoặc lưu gói mô hình 3D. Vui lòng kiểm tra tính toàn vẹn của tệp .zip và thử lại sau ít phút.',
        )
      } else {
        setImportError(
          err instanceof CleanCoreApiError
            ? err.message
            : 'Không thể nhập gói mô hình lúc này. Vui lòng kiểm tra cấu trúc tệp .zip và thử lại.',
        )
      }
    } finally {
      importLockRef.current = false
      setImporting(false)
    }
  }

  // Strictly isolated detail & versions for the currently open model
  const activeDetail = detailSlice.modelId === activeModelId && detailSlice.status === 'loaded' ? detailSlice.detail : null
  const activeDetailError = detailSlice.modelId === activeModelId && (detailSlice.status === 'error' || detailSlice.status === 'forbidden')
    ? detailSlice.error
    : null
  const activeDetailForbidden = detailSlice.modelId === activeModelId && detailSlice.status === 'forbidden'
  const effectiveModelStatus = activeDetail?.status ?? selectedModel?.status ?? ''
  const canImportVersion = Boolean(
    canImport
      && !loadingDetail
      && activeDetail
      && activeDetail.status === 'ACTIVE'
      && !activeDetailForbidden,
  )
  const cachedSelected = selectedModel ? detailCache[selectedModel.id] : undefined
  const confirmedLatestVersion =
    activeDetail
      ? activeDetail.latestVersion
      : cachedSelected?.status === 'loaded'
        ? cachedSelected.detail.latestVersion
        : (selectedModel?.version ?? null)

  async function handleRetireModel() {
    if (!selectedModel || retireBusy) return
    setRetireBusy(true)
    setRetireError(null)
    try {
      await retireShipModel({ modelId: selectedModel.id })
      setRetireModalOpen(false)
      setFeedback({
        title: 'Đã ngừng sử dụng mô hình tàu',
        message: `Mô hình ${selectedModel.name} (${selectedModel.code}) đã chuyển sang trạng thái Ngừng sử dụng.`,
      })
      setDetailReloadTick(t => t + 1)
      setReloadTick(t => t + 1)
    } catch (err) {
      setRetireError(err instanceof CleanCoreApiError ? err.message : 'Không thể ngừng sử dụng mô hình tàu này.')
    } finally {
      setRetireBusy(false)
    }
  }

  async function openGovernanceModal(modelId: string, ver: FleetModelVersion) {
    govAbortRef.current?.abort()
    const controller = new AbortController()
    govAbortRef.current = controller
    const seq = ++govSeqRef.current
    setGovError(null)
    setGovLoading(true)
    setGovModalOpen(true)
    setGovProfiles([])
    setGovProfileDrafts({})
    setGovEligibilityTarget(
      ver.standardEligibility === 'STANDARD_APPROVED' || ver.standardEligibility === 'LEGACY_RESTRICTED'
        ? ver.standardEligibility
        : 'STANDARD_DRAFT',
    )
    try {
      const [profiles, cabinTypes] = await Promise.all([
        listModelVersionCabinProfiles({ modelId, versionId: ver.id, signal: controller.signal }),
        listCabinTypes({ signal: controller.signal }),
      ])
      if (controller.signal.aborted || seq !== govSeqRef.current) return
      const referencedTypeIds = new Set(profiles.map(p => p.defaultCabinTypeId))
      // Preserve ACTIVE cabin types PLUS any INACTIVE cabin type already referenced by an existing profile
      const availableCabinTypes = cabinTypes.filter(
        ct => ct.status === 'ACTIVE' || referencedTypeIds.has(ct.id),
      )
      setGovProfiles(profiles)
      setGovCabinTypes(availableCabinTypes)
      const drafts: Record<string, { defaultCabinTypeId: string; displayRoomLabel: string; approvalStatus: 'PENDING_APPROVAL' | 'APPROVED' | 'RETIRED' }> = {}
      for (const p of profiles) {
        drafts[p.modelCabinCode] = {
          defaultCabinTypeId: p.defaultCabinTypeId,
          displayRoomLabel: p.displayRoomLabel,
          approvalStatus: p.approvalStatus === 'APPROVED' || p.approvalStatus === 'RETIRED' ? p.approvalStatus : 'PENDING_APPROVAL',
        }
      }
      setGovProfileDrafts(drafts)
    } catch (err) {
      if (controller.signal.aborted || seq !== govSeqRef.current) return
      if (err instanceof CleanCoreApiError && err.kind === 'abort') return
      setGovError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải cấu hình chuẩn hóa phiên bản mô hình.')
    } finally {
      if (seq === govSeqRef.current) setGovLoading(false)
    }
  }

  async function handleSaveGovernanceProfiles() {
    if (!selectedModel || !activeVersionForModel || govBusy || govProfiles.length === 0) return
    setGovBusy(true)
    setGovError(null)
    try {
      const ctById = new Map(govCabinTypes.map(ct => [ct.id, ct]))
      const payload = govProfiles.map(p => {
        const d = govProfileDrafts[p.modelCabinCode]
        const nextTypeId = d?.defaultCabinTypeId || p.defaultCabinTypeId
        const nextStatus = d?.approvalStatus ?? (p.approvalStatus === 'APPROVED' || p.approvalStatus === 'RETIRED' ? p.approvalStatus : 'PENDING_APPROVAL')
        const ct = ctById.get(nextTypeId)
        return {
          deckCode: p.deckCode,
          modelCabinCode: p.modelCabinCode,
          defaultCabinTypeId: nextTypeId,
          displayRoomLabel: (d?.displayRoomLabel ?? p.displayRoomLabel).trim() || p.displayRoomLabel,
          marketedAreaM2: p.marketedAreaM2,
          physicalBays: p.physicalBays,
          approvedMinOccupancy: nextStatus === 'APPROVED' ? (ct?.minOccupancy ?? p.approvedMinOccupancy) : p.approvedMinOccupancy,
          approvedMaxOccupancy: nextStatus === 'APPROVED' ? (ct?.maxOccupancy ?? p.approvedMaxOccupancy) : p.approvedMaxOccupancy,
          approvalStatus: nextStatus,
          provenance: p.provenance,
          allowedCabinTypeIds: p.allowedCabinTypeIds,
        }
      })
      const saved = await upsertModelVersionCabinProfiles({
        modelId: selectedModel.id,
        versionId: activeVersionForModel.id,
        profiles: payload,
      })
      setGovProfiles(saved)
      setFeedback({
        title: 'Đã lưu hồ sơ phòng mô hình',
        message: `Đã cập nhật ${saved.length} hồ sơ phòng cho phiên bản v${activeVersionForModel.version}.`,
      })
    } catch (err) {
      setGovError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu hồ sơ phòng mô hình.')
    } finally {
      setGovBusy(false)
    }
  }

  async function handleUpdateEligibility() {
    if (!selectedModel || !activeVersionForModel || govBusy) return
    setGovBusy(true)
    setGovError(null)
    try {
      const res = await updateModelVersionStandardEligibility({
        modelId: selectedModel.id,
        versionId: activeVersionForModel.id,
        standardEligibility: govEligibilityTarget,
      })
      const eligibilityLabel =
        (FLEET_STANDARD_ELIGIBILITY_LABELS as Record<string, string>)[res.standardEligibility]
        ?? 'Trạng thái chuẩn hóa mới'
      setFeedback({
        title: 'Đã cập nhật trạng thái chuẩn hóa mô hình',
        message: `Phiên bản v${activeVersionForModel.version} đã chuyển sang ${eligibilityLabel} (${res.approvedProfileCount}/${res.cabinCount} phòng đạt duyệt).`,
      })
      setGovModalOpen(false)
      setDetailReloadTick(t => t + 1)
      setVersionsReloadTick(t => t + 1)
      setReloadTick(t => t + 1)
    } catch (err) {
      setGovError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật trạng thái chuẩn hóa mô hình.')
    } finally {
      setGovBusy(false)
    }
  }

  const visibleVersions = versionsSlice.modelId === activeModelId
    ? [...versionsSlice.items].sort((a, b) => b.version - a.version)
    : []
  const totalVersions = versionsSlice.modelId === activeModelId ? versionsSlice.total : 0
  const totalVersionPages = Math.max(1, Math.ceil(totalVersions / VERSION_PAGE_SIZE))
  const versionsError = versionsSlice.modelId === activeModelId ? versionsSlice.error : null
  const versionsForbidden = versionsSlice.modelId === activeModelId && versionsSlice.forbidden

  const activeVersionForModel =
    !activeDetailForbidden && selectedVersion && selectedModel && selectedVersion.modelId === selectedModel.id
      ? selectedVersion
      : null
  const activeManifest = activeVersionForModel?.manifest ?? null

  const totalModels = modelsPage?.total ?? 0
  const totalModelPages = Math.max(1, Math.ceil(totalModels / MODEL_PAGE_SIZE))
  const hasActiveFilter = Boolean(appliedQuery.trim())
  const hasAnyFilterInput = Boolean(draftQuery.trim() || appliedQuery.trim())
  const hasUnloadedSummaryRows = Boolean(
    modelsPage?.items.some(m => !m.version && detailCache[m.id]?.status !== 'loaded'),
  )

  return (
    <div className={styles.stack}>
      {!selectedModel ? (
        <>
          <PageHeader
            title="Mô hình tàu"
            description="Quản lý thư viện mô hình tàu đã xác minh, phiên bản cấu trúc boong/khu vực và xem trực quan 3D."
            actions={
              canImport ? (
                <Button type="button" tone="primary" autoWidth onClick={openNewModelModal}>
                  Nhập mô hình mới
                </Button>
              ) : undefined
            }
          />

          {feedback && (
            <Notice tone="success" title={feedback.title}>
              {feedback.message}
            </Notice>
          )}

          <Panel title="Thư viện mô hình tàu">
            <ListFilters
              label="Tìm kiếm mô hình tàu"
              onSubmit={e => {
                e.preventDefault()
                setPage(0)
                setAppliedQuery(draftQuery.trim())
              }}
              actions={
                <>
                  <Button type="submit" tone="secondary" autoWidth disabled={loadingList}>
                    Tìm kiếm
                  </Button>
                  {hasAnyFilterInput && (
                    <Button
                      type="button"
                      tone="text"
                      autoWidth
                      onClick={() => {
                        setDraftQuery('')
                        setAppliedQuery('')
                        setPage(0)
                      }}
                    >
                      Xóa bộ lọc
                    </Button>
                  )}
                </>
              }
            >
              <Field htmlFor="fleet-model-search" label="Tìm theo tên mô hình">
                <input
                  id="fleet-model-search"
                  type="search"
                  maxLength={100}
                  placeholder="Nhập tên mô hình…"
                  value={draftQuery}
                  onChange={e => setDraftQuery(e.target.value)}
                />
              </Field>
            </ListFilters>

            {listError && (
              <div style={{ marginTop: '12px' }}>
                <Notice
                  tone="error"
                  title={listForbidden ? 'Không có quyền truy cập thư viện mô hình' : 'Không thể tải danh sách mô hình'}
                >
                  <p style={{ margin: '0 0 8px' }}>{listError}</p>
                  {!listForbidden && (
                    <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                      Thử lại
                    </Button>
                  )}
                </Notice>
              </div>
            )}

            {loadingList && <Loading label="Đang tải thư viện mô hình tàu…" />}

            {!loadingList && !listError && modelsPage && modelsPage.items.length === 0 && (
              hasActiveFilter ? (
                <Empty title="Không tìm thấy mô hình phù hợp">
                  <p style={{ margin: '0 0 10px' }}>
                    Không có mô hình nào khớp với từ khóa “{appliedQuery}”. Thử đổi từ khóa hoặc xóa bộ lọc để xem toàn bộ thư viện.
                  </p>
                  <Button
                    type="button"
                    tone="secondary"
                    autoWidth
                    onClick={() => {
                      setDraftQuery('')
                      setAppliedQuery('')
                      setPage(0)
                    }}
                  >
                    Xóa bộ lọc
                  </Button>
                </Empty>
              ) : (
                <Empty title="Chưa có mô hình tàu nào">
                  {canImport && (
                    <div style={{ marginTop: '10px' }}>
                      <Button type="button" tone="primary" autoWidth onClick={openNewModelModal}>
                        Nhập mô hình đầu tiên
                      </Button>
                    </div>
                  )}
                </Empty>
              )
            )}

            {!loadingList && !listError && modelsPage && modelsPage.items.length > 0 && (
              <>
                {hasUnloadedSummaryRows && (
                  <p className={styles.listHintNote}>
                    Thông tin phiên bản hiện hành, sức chứa thiết kế và tệp 3D được tải khi mở chi tiết từng mô hình.
                  </p>
                )}

                <DataTable
                  label="Danh sách mô hình tàu"
                  headers={['Mô hình', 'Phiên bản', 'Sức chứa', 'Tệp 3D', 'Trạng thái', 'Thao tác']}
                  numericColumns={[2]}
                  compact
                  stickyLastColumn
                >
                  {modelsPage.items.map(model => {
                    const cached = detailCache[model.id]
                    const latestVer =
                      cached?.status === 'loaded'
                        ? cached.detail.latestVersion
                        : model.version
                    const confirmedEmpty =
                      cached?.status === 'loaded' && cached.detail.latestVersion === null
                    const cap = latestVer?.manifest.capacity
                    return (
                      <tr key={model.id}>
                        <td className={styles.modelIdentityCell}>
                          <button
                            id={`fleet-model-open-${model.id}`}
                            type="button"
                            className={styles.modelNameBtn}
                            onClick={() => openModelDetail(model)}
                          >
                            <span className={styles.modelNameText}>{model.name}</span>
                            {(() => {
                              const formattedModelCode = formatShipModelCodeVi(model.code)
                              const isDup =
                                formattedModelCode.trim().toLocaleLowerCase('vi-VN')
                                === model.name.trim().toLocaleLowerCase('vi-VN')
                              return !isDup ? <span className={styles.modelCodeText}>{formattedModelCode}</span> : null
                            })()}
                            <span className={styles.modelMobileOpenCue} aria-hidden="true">Chi tiết →</span>
                          </button>
                        </td>
                        {!latestVer && !confirmedEmpty ? (
                          <td colSpan={3}>
                            <span className={styles.unloadedCell}>Mở chi tiết để xem thông số</span>
                          </td>
                        ) : (
                          <>
                            <td className={styles.nowrap}>
                              {latestVer ? `Phiên bản ${latestVer.version}` : 'Chưa có'}
                            </td>
                            <td className={styles.numericCell}>
                              {latestVer
                                ? (cap !== null && cap !== undefined ? `${cap.toLocaleString('vi-VN')} khách` : 'Chưa rõ')
                                : <span className={styles.unloadedCell} aria-label="Chưa có dữ liệu">Chưa có</span>}
                            </td>
                            <td className={styles.nowrap}>
                              {latestVer ? (
                                <Badge
                                  label={latestVer.binaryAssetAvailable ? 'Có tệp 3D' : 'Chỉ thông số'}
                                  tone={latestVer.binaryAssetAvailable ? 'success' : 'neutral'}
                                />
                              ) : (
                                <span className={styles.unloadedCell} aria-label="Chưa có dữ liệu">Chưa có</span>
                              )}
                            </td>
                          </>
                        )}
                        <td className={styles.nowrap}>
                          <Badge
                            label={formatModelStatusLabel(model.status)}
                            tone={model.status === 'ACTIVE' ? 'success' : 'neutral'}
                          />
                        </td>
                        <td className={`${styles.nowrap} ${styles.modelDesktopActionCol}`.trim()}>
                          <div className={styles.actionRow}>
                            <Button
                              type="button"
                              tone="secondary"
                              size="compact"
                              autoWidth
                              onClick={() => openModelDetail(model)}
                            >
                              Chi tiết
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </DataTable>

                <ListFooter summary={`Hiển thị ${modelsPage.items.length} / ${totalModels.toLocaleString('vi-VN')} mô hình`}>
                  <div className={styles.actionRow}>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={page <= 0 || loadingList}
                      onClick={() => setPage(p => Math.max(0, p - 1))}
                    >
                      Trang trước
                    </Button>
                    <span aria-live="polite" style={{ fontSize: '0.875rem', color: 'var(--muted, #506777)' }}>
                      Trang {page + 1} / {totalModelPages}
                    </span>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={page + 1 >= totalModelPages || loadingList}
                      onClick={() => setPage(p => p + 1)}
                    >
                      Trang sau
                    </Button>
                  </div>
                </ListFooter>
              </>
            )}
          </Panel>
        </>
      ) : (
        <>
          <div className={styles.detailTopBar}>
            <Button type="button" tone="secondary" size="compact" autoWidth onClick={closeModelDetail}>
              <Icon name="arrowLeft" size={16} />
              <span>Quay lại danh sách</span>
            </Button>
            <div className={styles.actionRow}>
              {canImport && activeVersionForModel && !activeDetailForbidden && (
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  onClick={() => void openGovernanceModal(selectedModel.id, activeVersionForModel)}
                >
                  Hồ sơ phòng & chuẩn hóa
                </Button>
              )}
              {canImportVersion && (
                <Button
                  type="button"
                  tone="danger"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    setRetireError(null)
                    setRetireModalOpen(true)
                  }}
                >
                  Ngừng mô hình
                </Button>
              )}
              {canImportVersion && (
                <Button type="button" tone="primary" autoWidth onClick={openNewVersionModal}>
                  Nhập phiên bản mới
                </Button>
              )}
            </div>
          </div>

          <header className={styles.stack} style={{ gap: '6px' }}>
            <h1 ref={detailHeadingRef} tabIndex={-1} className={styles.detailTitle}>
              {selectedModel.name}
            </h1>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', fontSize: '0.875rem', color: 'var(--muted, #506777)' }}>
              <span>Mã mô hình: <strong>{selectedModel.code}</strong></span>
              <Badge
                label={formatModelStatusLabel(effectiveModelStatus)}
                tone={effectiveModelStatus === 'ACTIVE' ? 'success' : 'neutral'}
              />
              {!activeDetailForbidden && confirmedLatestVersion && (
                <Badge label={`Phiên bản hiện hành: v${confirmedLatestVersion.version}`} tone="info" />
              )}
              {!activeDetailForbidden && activeVersionForModel && (
                <Badge label={`Đang xem: v${activeVersionForModel.version}`} tone="success" />
              )}
              {!activeDetailForbidden && activeVersionForModel?.standardEligibility && (
                <Badge
                  label={FLEET_STANDARD_ELIGIBILITY_LABELS[activeVersionForModel.standardEligibility] ?? 'Đang cập nhật'}
                  tone={
                    activeVersionForModel.standardEligibility === 'STANDARD_APPROVED'
                      ? 'success'
                      : activeVersionForModel.standardEligibility === 'STANDARD_DRAFT'
                        ? 'warning'
                        : 'neutral'
                  }
                />
              )}
            </div>
          </header>

          {loadingDetail && <Loading label="Đang tải chi tiết mô hình tàu…" />}

          {activeDetailError && (
            <Notice
              tone="error"
              title={activeDetailForbidden ? 'Không có quyền truy cập mô hình' : 'Không thể tải chi tiết mô hình'}
            >
              <p style={{ margin: '0 0 8px' }}>{activeDetailError}</p>
              {activeDetailForbidden ? (
                <Button type="button" tone="secondary" size="compact" autoWidth onClick={closeModelDetail}>
                  Quay lại danh sách
                </Button>
              ) : (
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    setDetailReloadTick(t => t + 1)
                    setVersionsReloadTick(t => t + 1)
                  }}
                >
                  Thử lại
                </Button>
              )}
            </Notice>
          )}

          {!activeDetailForbidden && effectiveModelStatus === 'RETIRED' && !loadingDetail && (
            <Notice tone="info" title="Mô hình đã ngừng sử dụng">
              Bạn vẫn có thể tra cứu lịch sử phiên bản được phép xem. Không thể nhập thêm phiên bản mới cho mô hình này.
            </Notice>
          )}

          {!activeDetailForbidden && !loadingDetail && !activeDetailError && activeDetail && activeDetail.latestVersion === null && visibleVersions.length === 0 && (
            <Notice tone="info" title="Chưa có phiên bản đang hoạt động">
              Mô hình này hiện chưa có phiên bản thiết kế nào ở trạng thái hoạt động.
            </Notice>
          )}

          {feedback && (
            <Notice tone="success" title={feedback.title}>
              {feedback.message}
            </Notice>
          )}

          {listError && (
            <Notice tone="warning" title="Chưa tải lại được danh sách thư viện">
              <p style={{ margin: '0 0 8px' }}>
                Dữ liệu vừa lưu vẫn được giữ nguyên. Bấm tải lại để đồng bộ danh sách thư viện (không gửi lại tệp).
              </p>
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                Tải lại danh sách
              </Button>
            </Notice>
          )}

          {!activeDetailForbidden && (
          <Panel
            title="Chọn phiên bản mô hình"
            subtitle={
              totalVersions > 0
                ? `Tổng cộng ${totalVersions} phiên bản đã lưu. Phiên bản hiện hành được đánh dấu riêng với phiên bản đang xem.`
                : 'Chọn phiên bản để xem thông số cấu trúc và mô hình 3D tương ứng.'
            }
            actions={
              confirmedLatestVersion && activeVersionForModel?.id !== confirmedLatestVersion.id ? (
                <Button
                  type="button"
                  tone="secondary"
                  size="compact"
                  autoWidth
                  onClick={() => {
                    setSelectedVersion(confirmedLatestVersion)
                    setSelectedNode('')
                    setSelectedAreaKey('')
                  }}
                >
                  Về phiên bản hiện hành (v{confirmedLatestVersion.version})
                </Button>
              ) : undefined
            }
          >
            <div className={styles.stack}>
              {versionsError && (
                <Notice
                  tone="error"
                  title={versionsForbidden ? 'Không có quyền xem lịch sử phiên bản' : 'Không thể tải danh sách phiên bản'}
                >
                  <p style={{ margin: '0 0 8px' }}>{versionsError}</p>
                  {!versionsForbidden && (
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => setVersionsReloadTick(t => t + 1)}
                    >
                      Thử lại
                    </Button>
                  )}
                </Notice>
              )}

              {loadingVersions && <Loading label="Đang tải danh sách phiên bản…" />}

              {!loadingVersions && !versionsError && visibleVersions.length > 0 && (
                <>
                  <Tabs<string>
                    id="ship-model-versions"
                    label="Phiên bản mô hình"
                    value={activeVersionForModel?.id ?? visibleVersions[0].id}
                    onChange={versionId => {
                      const matched = visibleVersions.find(v => v.id === versionId)
                      if (matched) {
                        setSelectedVersion(matched)
                        setSelectedNode('')
                        setSelectedAreaKey('')
                      }
                    }}
                    items={visibleVersions.map(v => {
                      const isCurrent = confirmedLatestVersion?.id === v.id
                      return {
                        key: v.id,
                        label: `Phiên bản ${v.version}${isCurrent ? ' (Hiện hành)' : ''}`,
                      }
                    })}
                  />

                  {totalVersionPages > 1 && (
                    <div className={styles.versionHeaderRow}>
                      <span className={styles.versionPager}>
                        Hiển thị {visibleVersions.length} / {totalVersions} phiên bản · Trang {versionsPageIndex + 1} / {totalVersionPages}
                      </span>
                      <div className={styles.actionRow}>
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          disabled={versionsPageIndex <= 0 || loadingVersions}
                          onClick={() => setVersionsPageIndex(p => Math.max(0, p - 1))}
                        >
                          Trang phiên bản trước
                        </Button>
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          disabled={versionsPageIndex + 1 >= totalVersionPages || loadingVersions}
                          onClick={() => setVersionsPageIndex(p => p + 1)}
                        >
                          Trang phiên bản sau
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </Panel>
          )}

          {activeVersionForModel && activeManifest && (
            <Panel
              title={`Thiết kế & cấu trúc — Phiên bản ${activeVersionForModel.version}`}
              subtitle="Phòng tham khảo thuộc hồ sơ thiết kế mô hình, không phải phòng mở bán trên chuyến."
              actions={
                activeVersionForModel.standardEligibility ? (
                  <Badge
                    label={FLEET_STANDARD_ELIGIBILITY_LABELS[activeVersionForModel.standardEligibility] ?? 'Đang cập nhật'}
                    tone={
                      activeVersionForModel.standardEligibility === 'STANDARD_APPROVED'
                        ? 'success'
                        : activeVersionForModel.standardEligibility === 'STANDARD_DRAFT'
                          ? 'warning'
                          : 'neutral'
                    }
                  />
                ) : (
                  <Badge label="Chưa phân loại chuẩn" tone="neutral" />
                )
              }
            >
              <div className={styles.stack}>
                <div className={styles.metaGrid}>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Trạng thái chuẩn hóa</span>
                    <span className={styles.metaValue}>
                      {activeVersionForModel.standardEligibility
                        ? (FLEET_STANDARD_ELIGIBILITY_LABELS[activeVersionForModel.standardEligibility] ?? 'Đang cập nhật')
                        : 'Chưa phân loại'}
                    </span>
                  </div>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Sức chứa thiết kế</span>
                    <span className={styles.metaValue}>
                      {activeManifest.capacity !== null ? `${activeManifest.capacity.toLocaleString('vi-VN')} khách` : 'Chưa có dữ liệu'}
                    </span>
                  </div>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Số boong</span>
                    <span className={styles.metaValue}>{activeManifest.decks.length}</span>
                  </div>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Khu vực thiết kế</span>
                    <span className={styles.metaValue}>{activeManifest.areas.length}</span>
                  </div>
                  <div className={styles.metaItem}>
                    <span className={styles.metaLabel}>Phòng tham khảo</span>
                    <span className={styles.metaValue}>{activeManifest.cabins.length}</span>
                  </div>
                </div>

                <div className={styles.viewerSplit}>
                  <div>
                    {activeVersionForModel.binaryAssetAvailable && renderViewer ? (
                      renderViewer({
                        modelId: selectedModel.id,
                        versionId: activeVersionForModel.id,
                        selectedNode,
                        onPick: node => {
                          if (!node) return
                          const matchedArea = activeManifest.areas.find(a => a.code === node)
                          if (matchedArea) {
                            setSelectedNode(matchedArea.code)
                            setSelectedAreaKey(`${matchedArea.deckCode}:${matchedArea.code}`)
                            setStructureTab('areas')
                            return
                          }
                          const matchedCabin = activeManifest.cabins.find(c => c.code === node)
                          if (matchedCabin) {
                            setSelectedNode(matchedCabin.code)
                            setSelectedAreaKey('')
                            setStructureTab('cabins')
                            return
                          }
                          const matchedDeck = activeManifest.decks.find(d => d.code === node)
                          if (matchedDeck) {
                            setSelectedNode(matchedDeck.code)
                            setSelectedAreaKey('')
                            setStructureTab('decks')
                          }
                        },
                        selectionLabel: selectedNode || undefined,
                        selectionContext: selectedNode ? 'Đối tượng đang chọn trên mô hình' : undefined,
                      })
                    ) : (
                      <Notice tone="info" title="Phiên bản này chưa có tệp mô hình 3D">
                        Bạn vẫn có thể tra cứu đầy đủ danh sách boong, khu vực thiết kế và phòng tham khảo trong mục cấu trúc mô hình.
                      </Notice>
                    )}
                  </div>

                  <div className={`${styles.stack} ${styles.structureTabsWrap}`}>
                    <Tabs<'areas' | 'decks' | 'cabins'>
                      id="ship-model-structure"
                      label="Thành phần cấu trúc phiên bản"
                      value={structureTab}
                      onChange={setStructureTab}
                      items={[
                        { key: 'areas', label: `Khu vực (${activeManifest.areas.length})` },
                        { key: 'decks', label: `Boong (${activeManifest.decks.length})` },
                        { key: 'cabins', label: `Phòng tham khảo (${activeManifest.cabins.length})` },
                      ]}
                    />

                    {structureTab === 'areas' && (
                      activeManifest.areas.length === 0 ? (
                        <p style={{ margin: 0, color: 'var(--muted, #506777)', fontSize: '0.875rem' }}>
                          Chưa có khu vực nào được khai báo trong thông số mô hình.
                        </p>
                      ) : (
                        <ul className={styles.inspectorList}>
                          {activeManifest.areas.map(area => {
                            const areaKey = `${area.deckCode}:${area.code}`
                            const isPicked = selectedAreaKey === areaKey || (!selectedAreaKey && selectedNode === area.code)
                            return (
                              <li key={areaKey}>
                                <button
                                  type="button"
                                  className={`${styles.inspectorBtn} ${isPicked ? styles.inspectorBtnActive : ''}`.trim()}
                                  onClick={() => {
                                    setSelectedAreaKey(areaKey)
                                    setSelectedNode(area.code)
                                  }}
                                >
                                  <span className={styles.inspectorPrimary}>
                                    <strong>{area.name}</strong>
                                  </span>
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                                    <span className={styles.deckCodeBadge}>{formatDeckCodeOrFallback(area.deckCode)}</span>
                                    <span className={styles.inspectorTypeTag}>
                                      {FLEET_AREA_TYPE_LABELS[area.areaType] ?? 'Khu vực khác'}
                                    </span>
                                  </span>
                                </button>
                              </li>
                            )
                          })}
                        </ul>
                      )
                    )}

                    {structureTab === 'decks' && (
                      activeManifest.decks.length === 0 ? (
                        <p style={{ margin: 0, color: 'var(--muted, #506777)', fontSize: '0.875rem' }}>
                          Chưa có thông tin boong.
                        </p>
                      ) : (
                        <ul className={styles.inspectorList}>
                          {activeManifest.decks.map(deck => {
                            const isPicked = selectedNode === deck.code
                            return (
                              <li key={deck.code}>
                                <button
                                  type="button"
                                  className={`${styles.inspectorBtn} ${isPicked ? styles.inspectorBtnActive : ''}`.trim()}
                                  onClick={() => {
                                    setSelectedAreaKey('')
                                    setSelectedNode(deck.code)
                                  }}
                                >
                                  <span className={styles.inspectorPrimary}>
                                    <strong>{formatDeckCodeOrFallback(deck.code, deck.name)}</strong>
                                  </span>
                                  <span className={styles.inspectorTypeTag}>
                                    {deck.ordinal !== null ? `Tầng ${deck.ordinal}` : '—'}
                                  </span>
                                </button>
                              </li>
                            )
                          })}
                        </ul>
                      )
                    )}

                    {structureTab === 'cabins' && (
                      activeManifest.cabins.length === 0 ? (
                        <p style={{ margin: 0, color: 'var(--muted, #506777)', fontSize: '0.875rem' }}>
                          Chưa có phòng tham khảo trong phiên bản này.
                        </p>
                      ) : (
                        <ul className={styles.inspectorList}>
                          {activeManifest.cabins.map(cabin => {
                            const isPicked = selectedNode === cabin.code
                            return (
                              <li key={`${cabin.deckCode}:${cabin.code}`}>
                                <button
                                  type="button"
                                  className={`${styles.inspectorBtn} ${isPicked ? styles.inspectorBtnActive : ''}`.trim()}
                                  onClick={() => {
                                    setSelectedAreaKey('')
                                    setSelectedNode(cabin.code)
                                  }}
                                >
                                  <span className={styles.inspectorPrimary}>
                                    <strong>{formatModelCabinCodeVi(cabin.name)}</strong>
                                  </span>
                                  <span className={styles.deckCodeBadge}>{formatDeckCodeOrFallback(cabin.deckCode)}</span>
                                </button>
                              </li>
                            )
                          })}
                        </ul>
                      )
                    )}
                  </div>
                </div>
              </div>
            </Panel>
          )}
        </>
      )}

      {importModal && (
        <Modal
          title={importModal === 'new-model' ? 'Nhập mô hình tàu mới' : 'Nhập phiên bản mô hình mới'}
          description="Bước 1: Kiểm tra thông tin đích · Bước 2: Chọn gói .zip hợp lệ · Bước 3: Tải lên để máy chủ xác minh."
          onClose={() => {
            if (!importing) setImportModal(null)
          }}
          busy={importing}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={importing} onClick={() => setImportModal(null)}>
                Hủy
              </Button>
              <Button type="submit" form="cc-import-model-form" tone="primary" autoWidth busy={importing} disabled={importing}>
                {importing ? 'Đang tải lên và xác minh…' : 'Tải lên và xác minh'}
              </Button>
            </div>
          }
        >
          <form id="cc-import-model-form" className={styles.formStack} onSubmit={handleImportSubmit} noValidate>
            {importError && (
              <Notice tone="error" title="Không thể nhập mô hình">
                <p style={{ margin: 0 }}>{importError}</p>
                {importAmbiguousTimeout && (
                  <div style={{ marginTop: '10px' }}>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setImportModal(null)
                        setReloadTick(t => t + 1)
                        setDetailReloadTick(t => t + 1)
                        setVersionsReloadTick(t => t + 1)
                      }}
                    >
                      Đóng và kiểm tra danh sách
                    </Button>
                  </div>
                )}
              </Notice>
            )}

            {importModal === 'new-version' && importTargetModel && (
              <Notice tone="info" title="Mô hình đích nhận phiên bản mới">
                <strong>{importTargetModel.name}</strong> · Mã: <strong>{importTargetModel.code}</strong>
                {importTargetModel.version ? ` · Phiên bản hiện hành: v${importTargetModel.version.version}` : ''}
              </Notice>
            )}

            {importModal === 'new-model' && (
              <>
                <Field htmlFor="model-import-code" label="Mã mô hình *" hint="Ví dụ: OV-35M-V1 (tối đa 64 ký tự)" error={importFieldErrors.code}>
                  <input
                    id="model-import-code"
                    type="text"
                    maxLength={64}
                    value={importCode}
                    onChange={e => {
                      setImportCode(e.target.value)
                      if (importFieldErrors.code) setImportFieldErrors(prev => ({ ...prev, code: undefined }))
                    }}
                    disabled={importing}
                  />
                </Field>
                <Field htmlFor="model-import-name" label="Tên mô hình *" hint="Tối đa 200 ký tự" error={importFieldErrors.name}>
                  <input
                    id="model-import-name"
                    type="text"
                    maxLength={200}
                    value={importName}
                    onChange={e => {
                      setImportName(e.target.value)
                      if (importFieldErrors.name) setImportFieldErrors(prev => ({ ...prev, name: undefined }))
                    }}
                    disabled={importing}
                  />
                </Field>
              </>
            )}

            <Field
              htmlFor="model-import-file"
              label="Gói tệp mô hình (.zip) *"
              hint="Giới hạn tệp nén tải lên tối đa 64 MiB; tổng dữ liệu sau giải nén tối đa 64 MiB và không quá 100 tệp. Tệp chỉ được xác minh sau khi tải lên máy chủ."
              error={importFieldErrors.file}
            >
              <input
                id="model-import-file"
                type="file"
                accept=".zip,application/zip"
                onChange={e => {
                  const picked = e.target.files?.[0] ?? null
                  setImportFile(picked)
                  if (importFieldErrors.file) setImportFieldErrors(prev => ({ ...prev, file: undefined }))
                }}
                disabled={importing}
              />
            </Field>

            {importFile && (
              <div className={styles.filePreviewBox}>
                <div>Tệp đã chọn: <strong>{importFile.name}</strong></div>
                <div>Dung lượng tệp nén: <strong>{formatFileSize(importFile.size)}</strong></div>
              </div>
            )}
          </form>
        </Modal>
      )}

      {retireModalOpen && selectedModel && (
        <Modal
          title={`Ngừng sử dụng mô hình: ${selectedModel.name}`}
          onClose={() => { if (!retireBusy) setRetireModalOpen(false) }}
          busy={retireBusy}
          protectChanges={false}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={retireBusy} onClick={() => setRetireModalOpen(false)}>
                Hủy
              </Button>
              <Button type="button" tone="danger" autoWidth busy={retireBusy} onClick={() => void handleRetireModel()}>
                Xác nhận ngừng mô hình
              </Button>
            </div>
          }
        >
          <div className={styles.formStack}>
            {retireError && <Notice tone="error" title="Không thể ngừng sử dụng mô hình">{retireError}</Notice>}
            <Notice tone="warning" title="Kiểm tra ràng buộc trước khi ngừng mô hình">
              Chỉ có thể ngừng sử dụng mô hình <strong>{selectedModel.code}</strong> khi không còn tàu đang khai thác hoặc chuyến du thuyền còn hiệu lực tham chiếu tới mô hình này.
            </Notice>
          </div>
        </Modal>
      )}

      {govModalOpen && selectedModel && activeVersionForModel && (() => {
        const hasUnsavedGovProfileDrafts = govProfiles.some(p => {
          const d = govProfileDrafts[p.modelCabinCode]
          if (!d) return false
          const savedStatus = p.approvalStatus === 'APPROVED' || p.approvalStatus === 'RETIRED' ? p.approvalStatus : 'PENDING_APPROVAL'
          return (
            d.defaultCabinTypeId !== p.defaultCabinTypeId
            || d.displayRoomLabel.trim() !== p.displayRoomLabel.trim()
            || d.approvalStatus !== savedStatus
          )
        })
        const savedApprovedCount = govProfiles.filter(p => p.approvalStatus === 'APPROVED').length
        const draftApprovedCount = govProfiles.filter(p => (govProfileDrafts[p.modelCabinCode]?.approvalStatus ?? p.approvalStatus) === 'APPROVED').length
        const pendingApprovalDraftCount = govProfiles.filter(p => (govProfileDrafts[p.modelCabinCode]?.approvalStatus ?? p.approvalStatus) === 'PENDING_APPROVAL').length
        const blockStandardApprove =
          govEligibilityTarget === 'STANDARD_APPROVED'
          && (hasUnsavedGovProfileDrafts || (govProfiles.length > 0 && savedApprovedCount < govProfiles.length))
        return (
        <Modal
          title={`Hồ sơ phòng & chuẩn hóa — ${selectedModel.code} v${activeVersionForModel.version}`}
          description={`Đã lưu duyệt: ${savedApprovedCount}/${govProfiles.length} phòng${hasUnsavedGovProfileDrafts ? ` (bản nháp hiện tại: ${draftApprovedCount}/${govProfiles.length} phòng)` : ''}.`}
          wide
          dirty={hasUnsavedGovProfileDrafts}
          onClose={closeGovernanceModal}
          busy={govBusy}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={govBusy} onClick={closeGovernanceModal}>
                Đóng
              </Button>
              {govProfiles.length > 0 && (
                <Button
                  type="button"
                  tone={hasUnsavedGovProfileDrafts ? 'primary' : 'secondary'}
                  autoWidth
                  busy={govBusy}
                  disabled={govBusy || !hasUnsavedGovProfileDrafts}
                  onClick={() => void handleSaveGovernanceProfiles()}
                >
                  Lưu hồ sơ phòng ({govProfiles.length})
                </Button>
              )}
              <Button
                type="button"
                tone={hasUnsavedGovProfileDrafts ? 'secondary' : 'primary'}
                autoWidth
                busy={govBusy}
                disabled={govBusy || govLoading || blockStandardApprove}
                onClick={() => void handleUpdateEligibility()}
              >
                Cập nhật chuẩn hóa
              </Button>
            </div>
          }
        >
          <div className={styles.formStack}>
            {govError && <Notice tone="error" title="Không thể cập nhật">{govError}</Notice>}
            {hasUnsavedGovProfileDrafts && (
              <Notice tone="warning" title="Có thay đổi hồ sơ phòng chưa lưu">
                Hãy bấm <strong>Lưu hồ sơ phòng</strong> trước khi cập nhật trạng thái chuẩn hóa sang <strong>Chuẩn đã phê duyệt</strong> để hệ thống xác nhận đúng số phòng đạt duyệt.
              </Notice>
            )}
            <Field
              htmlFor="gov-eligibility-select"
              label="Trạng thái chuẩn hóa phiên bản mô hình"
              hint={
                govEligibilityTarget === 'STANDARD_APPROVED' && govProfiles.length > 0 && savedApprovedCount < govProfiles.length
                  ? `Cần duyệt và lưu đủ ${govProfiles.length}/${govProfiles.length} hồ sơ phòng trước khi chuyển sang Chuẩn đã phê duyệt (đã lưu duyệt: ${savedApprovedCount}/${govProfiles.length}).`
                  : `Tiến độ hồ sơ phòng đã lưu duyệt: ${savedApprovedCount}/${govProfiles.length} phòng.`
              }
            >
              <select
                id="gov-eligibility-select"
                value={govEligibilityTarget}
                onChange={e => setGovEligibilityTarget(e.target.value as 'STANDARD_APPROVED' | 'STANDARD_DRAFT' | 'LEGACY_RESTRICTED')}
                disabled={govBusy}
              >
                <option value="STANDARD_DRAFT">Bản nháp chuẩn hóa</option>
                <option value="STANDARD_APPROVED">Chuẩn đã phê duyệt (cho phép cấp tàu mới)</option>
                <option value="LEGACY_RESTRICTED">Hạn chế (chỉ giữ tàu hiện hữu)</option>
              </select>
            </Field>
            {govLoading ? (
              <Loading label="Đang tải danh sách hồ sơ phòng mô hình…" />
            ) : govProfiles.length === 0 ? (
              <Empty title="Phiên bản này chưa có hồ sơ phòng được khởi tạo" />
            ) : (
              <div className={styles.stack} style={{ gap: 8 }}>
                {pendingApprovalDraftCount > 0 && (
                  <div className={styles.actionRow} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className={styles.metaText}>
                      Còn <strong>{pendingApprovalDraftCount}</strong> phòng đang ở trạng thái Chờ duyệt.
                    </span>
                    <Button
                      type="button"
                      tone="secondary"
                      size="compact"
                      autoWidth
                      disabled={govBusy}
                      onClick={() => {
                        setGovProfileDrafts(prev => {
                          const next = { ...prev }
                          for (const p of govProfiles) {
                            const cur = next[p.modelCabinCode] ?? {
                              defaultCabinTypeId: p.defaultCabinTypeId,
                              displayRoomLabel: p.displayRoomLabel,
                              approvalStatus: p.approvalStatus === 'APPROVED' || p.approvalStatus === 'RETIRED' ? p.approvalStatus : 'PENDING_APPROVAL',
                            }
                            if (cur.approvalStatus === 'PENDING_APPROVAL') {
                              next[p.modelCabinCode] = { ...cur, approvalStatus: 'APPROVED' }
                            }
                          }
                          return next
                        })
                      }}
                    >
                      Phê duyệt tất cả phòng chờ duyệt ({pendingApprovalDraftCount})
                    </Button>
                  </div>
                )}
                <DataTable label="Hồ sơ phòng phiên bản mô hình" headers={['Boong / Mã phòng', 'Tên hiển thị', 'Hạng phòng mặc định', 'Trạng thái duyệt']} compact>
                  {govProfiles.map(p => {
                    const d = govProfileDrafts[p.modelCabinCode] ?? {
                      defaultCabinTypeId: p.defaultCabinTypeId,
                      displayRoomLabel: p.displayRoomLabel,
                      approvalStatus: p.approvalStatus === 'APPROVED' || p.approvalStatus === 'RETIRED' ? p.approvalStatus : 'PENDING_APPROVAL',
                    }
                    return (
                      <tr key={p.id}>
                        <td className={styles.nowrap}>
                          <strong>{formatModelCabinCodeVi(p.modelCabinCode)}</strong> · {formatDeckCodeOrFallback(p.deckCode)}
                        </td>
                        <td>
                          <input
                            type="text"
                            maxLength={40}
                            aria-label={`Tên hiển thị cho phòng ${p.modelCabinCode}`}
                            value={d.displayRoomLabel}
                            disabled={govBusy}
                            onChange={e => setGovProfileDrafts(prev => ({ ...prev, [p.modelCabinCode]: { ...d, displayRoomLabel: e.target.value } }))}
                          />
                        </td>
                        <td>
                          <select
                            aria-label={`Hạng phòng mặc định cho phòng ${p.modelCabinCode}`}
                            value={d.defaultCabinTypeId}
                            disabled={govBusy}
                            onChange={e => setGovProfileDrafts(prev => ({ ...prev, [p.modelCabinCode]: { ...d, defaultCabinTypeId: e.target.value } }))}
                          >
                            {govCabinTypes.map(ct => (
                              <option key={ct.id} value={ct.id}>
                                {ct.name} ({ct.code} · {ct.minOccupancy}–{ct.maxOccupancy} khách{ct.status !== 'ACTIVE' ? ' · Tạm ngưng' : ''})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <select
                            aria-label={`Trạng thái duyệt cho phòng ${p.modelCabinCode}`}
                            value={d.approvalStatus}
                            disabled={govBusy}
                            onChange={e => setGovProfileDrafts(prev => ({ ...prev, [p.modelCabinCode]: { ...d, approvalStatus: e.target.value as 'PENDING_APPROVAL' | 'APPROVED' | 'RETIRED' } }))}
                          >
                            <option value="PENDING_APPROVAL">Chờ duyệt</option>
                            <option value="APPROVED">Đã phê duyệt</option>
                            <option value="RETIRED">Ngừng dùng</option>
                          </select>
                        </td>
                      </tr>
                    )
                  })}
                </DataTable>
              </div>
            )}
          </div>
        </Modal>
        )
      })()}
    </div>
  )
}
