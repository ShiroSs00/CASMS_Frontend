import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel } from '@/shared/ui'
import { asmSupplyApi, type SupplySelection } from '../api/asm-v3-api'
import {
  cruiseMenuApi,
  type CruiseMenuContext,
  type CruiseMenuOption,
  type CruiseMenuOptionsView,
  type SelectedCruiseMenuItem,
} from '../api/cruise-menu-api'
import {
  classifyMenuOption,
  formatMenuBlocker,
  formatTaxDisplay,
  matchesSavedMenuItems,
  menuErrorMessages,
  menuSelectable,
  needsMenuPlanningEstimateFlag,
  reconcileMenuOptionsView,
  requiresPriceReason,
  validateMenuDrafts,
  type MenuItemDraft,
  type MenuItemFieldErrors,
  type MenuSaveIntent,
} from '../model/cruise-menu'
import { formatMoney } from '../model/crm-v3-economics'
import styles from './AsmCruiseWorkspace.module.css'

const fmtVnd = (v: string | number | null | undefined) => {
  if (v === null || v === undefined || v === '') return '—'
  const n = Number(v)
  return Number.isFinite(n) ? `${n.toLocaleString('vi-VN')} ₫` : String(v)
}

function formatViDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '—'
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim())
  return m ? `${m[3]}/${m[2]}/${m[1]}` : isoDate
}

function formatPortionUnit(portion: string | null | undefined, unit: string | null | undefined): string {
  const p = portion?.trim() ?? ''
  const u = unit?.trim() ?? ''
  if (!p) return u
  if (!u || p.toLocaleLowerCase('vi').includes(u.toLocaleLowerCase('vi'))) return p
  return `${p} · ${u}`
}

const fulfillmentModeLabels: Record<string, string> = {
  SERVICE_ONLY: 'Dịch vụ thuần',
  MENU_ONLY: 'Thực đơn',
  HYBRID: 'Kết hợp dịch vụ & thực đơn',
}

const menuSelectionStatusLabels: Record<string, string> = {
  DRAFT: 'Bản nháp',
  CONFIRMED: 'Đã xác nhận',
  CANCELLED: 'Đã hủy',
}

const menuCategoryLabels = {
  PLANNING: 'Thực đơn phục vụ lập dự toán',
  OPERATIONAL: 'Thực đơn đủ điều kiện sử dụng theo danh mục',
  INELIGIBLE: 'Thực đơn chưa đủ điều kiện',
} as const

function formatError(cause: unknown, fallback: string): string {
  if (cause instanceof ApiError) {
    if (cause.code && menuErrorMessages[cause.code]) return menuErrorMessages[cause.code]
    return cause.code ? businessErrorMessage(cause.code, cause.message || fallback) : cause.message || fallback
  }
  if (cause instanceof Error && cause.message) return cause.message
  return fallback
}

function buildInitialDrafts(view: CruiseMenuOptionsView): Record<string, MenuItemDraft> {
  const byItemId = new Map(
    view.currentSelections
      .filter(item => item.status !== 'CANCELLED')
      .map(item => [item.menuItemId, item]),
  )
  const initialDrafts: Record<string, MenuItemDraft> = {}
  for (const menu of view.menus) {
    for (const item of menu.items) {
      const prev = byItemId.get(item.menuItemId)
      initialDrafts[item.menuItemId] = {
        selected: Boolean(prev),
        proposedSaleAmountVnd: prev?.proposedSaleAmountVnd != null ? String(prev.proposedSaleAmountVnd) : '',
        proposedSaleReason: prev?.proposedSaleReason ?? '',
        plannedQuantity: prev?.plannedQuantity != null ? String(prev.plannedQuantity) : '',
        stockLimit: prev?.stockLimit != null ? String(prev.stockLimit) : '',
      }
    }
  }
  return initialDrafts
}

function defaultMenuIdFor(view: CruiseMenuOptionsView, includePlanning: boolean): string {
  const currentMenuId = view.currentSelections.find(item => item.status !== 'CANCELLED')?.menuId
  if (currentMenuId && view.menus.some(m => m.menuId === currentMenuId)) return currentMenuId
  const firstSelectable = view.menus.find(m => menuSelectable(m, includePlanning))
  return firstSelectable?.menuId ?? view.menus[0]?.menuId ?? ''
}

export function AsmMenuWorkspace({
  cruiseId,
  active = true,
  canRead,
  editable,
  refreshEpoch = 0,
  onChanged,
}: {
  cruiseId: string
  active?: boolean
  canRead: boolean
  editable: boolean
  refreshEpoch?: number
  onChanged: () => void
}) {
  const [epoch, setEpoch] = useState(0)
  const [modalContext, setModalContext] = useState<CruiseMenuContext | null>(null)
  const [optionsView, setOptionsView] = useState<CruiseMenuOptionsView | null>(null)
  const [optionsLoading, setOptionsLoading] = useState(false)
  const [optionsError, setOptionsError] = useState('')
  const [selectedMenuId, setSelectedMenuId] = useState('')
  const [drafts, setDrafts] = useState<Record<string, MenuItemDraft>>({})
  const [fieldErrors, setFieldErrors] = useState<Record<string, MenuItemFieldErrors>>({})
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [forbidden, setForbidden] = useState(false)
  const [pendingIntent, setPendingIntent] = useState<MenuSaveIntent | null>(null)
  const [confirmHybridClear, setConfirmHybridClear] = useState(false)

  const loadSeqRef = useRef(0)
  const loadAbortRef = useRef<AbortController | null>(null)
  const saveLockRef = useRef(false)

  const canWrite = editable && !forbidden
  const includePlanning = canWrite

  const shouldLoad = canRead && active
  const dataQuery = useReadQuery(
    `asm-cruise-menus:${cruiseId}:${shouldLoad}:${epoch}:${refreshEpoch}`,
    useCallback(
      async signal => {
        if (!shouldLoad) return null
        const [supply, menus, names] = await Promise.all([
          asmSupplyApi.list(cruiseId, signal),
          cruiseMenuApi.listMenus(cruiseId, signal),
          cruiseMenuApi.occurrenceNames(cruiseId, signal),
        ])
        return { supply, menus, names }
      },
      [cruiseId, shouldLoad],
    ),
  )

  const menuAssignments = useMemo<SupplySelection[]>(
    () => (dataQuery.data?.supply ?? []).filter(row => Boolean(row.supplierId) && Boolean(row.serviceScheduleId) !== Boolean(row.activityId) && !row.excursionId && row.status !== 'CANCELLED'),
    [dataQuery.data?.supply],
  )

  const savedMenus = useMemo<SelectedCruiseMenuItem[]>(
    () => (dataQuery.data?.menus ?? []).filter(row => row.status !== 'CANCELLED'),
    [dataQuery.data?.menus],
  )

  const modalAssignmentInvalidated = Boolean(
    modalContext
    && optionsView
    && !dataQuery.loading
    && !dataQuery.stale
    && dataQuery.data
    && !menuAssignments.some(
      row => row.assignmentId === optionsView.assignmentId && (modalContext.kind === 'ACTIVITY' ? row.activityId : row.serviceScheduleId) === modalContext.occurrenceId,
    ),
  )

  useEffect(() => () => { loadAbortRef.current?.abort() }, [])

  const activeMenu: CruiseMenuOption | null = useMemo(
    () => optionsView?.menus.find(m => m.menuId === selectedMenuId) ?? optionsView?.menus[0] ?? null,
    [optionsView, selectedMenuId],
  )

  const activeMenuCategory = activeMenu ? classifyMenuOption(activeMenu, includePlanning) : 'INELIGIBLE'
  const activeMenuSelectable = activeMenu ? menuSelectable(activeMenu, includePlanning) : false
  const isPlanningMenu = activeMenu ? needsMenuPlanningEstimateFlag(activeMenu, includePlanning) : false
  const isServiceOnly = optionsView?.fulfillmentMode === 'SERVICE_ONLY'
  const hasExistingSelections = Boolean(
    optionsView && optionsView.currentSelections.some(item => item.status !== 'CANCELLED'),
  )

  const summary = useMemo(() => {
    if (!activeMenu) return { selectedCount: 0, totalCount: 0, totalCost: 0, totalRevenue: 0, hasQty: false }
    let selectedCount = 0
    let totalCost = 0
    let totalRevenue = 0
    let hasQty = false
    for (const item of activeMenu.items) {
      const d = drafts[item.menuItemId]
      if (!d?.selected) continue
      selectedCount += 1
      const qtyRaw = d.plannedQuantity.trim()
      if (/^\d+$/.test(qtyRaw)) {
        const qty = Number(qtyRaw)
        hasQty = true
        totalCost += Number(item.unitCostVnd) * qty
        const priceNum = Number(d.proposedSaleAmountVnd.trim().replace(',', '.'))
        if (Number.isFinite(priceNum) && priceNum > 0) totalRevenue += priceNum * qty
      }
    }
    return { selectedCount, totalCount: activeMenu.items.length, totalCost, totalRevenue, hasQty }
  }, [activeMenu, drafts])

  async function openMenuSelector(context: CruiseMenuContext, preserveDrafts = false) {
    loadAbortRef.current?.abort()
    const controller = new AbortController()
    loadAbortRef.current = controller
    const seq = ++loadSeqRef.current

    setModalContext(context)
    if (!preserveDrafts) {
      setOptionsView(null)
      setDrafts({})
      setFieldErrors({})
      setSaveError('')
      setPendingIntent(null)
      setConfirmHybridClear(false)
    }
    setOptionsError('')
    setOptionsLoading(true)
    try {
      const view = await (context.kind === 'ACTIVITY' ? cruiseMenuApi.activityMenuOptions : cruiseMenuApi.menuOptions)(cruiseId, context.occurrenceId, controller.signal, includePlanning)
      if (seq !== loadSeqRef.current) return
      setOptionsView(view)
      if (!preserveDrafts) {
        setSelectedMenuId(defaultMenuIdFor(view, includePlanning))
        setDrafts(buildInitialDrafts(view))
      } else {
        setSelectedMenuId(prev => (view.menus.some(m => m.menuId === prev) ? prev : defaultMenuIdFor(view, includePlanning)))
      }
    } catch (cause) {
      if (seq !== loadSeqRef.current || controller.signal.aborted) return
      if (cause instanceof ApiError && cause.status === 403) setForbidden(true)
      setOptionsError(formatError(cause, 'Không tải được tùy chọn thực đơn từ nhà cung cấp.'))
    } finally {
      if (seq === loadSeqRef.current) setOptionsLoading(false)
    }
  }

  function closeModal() {
    if (saving || pendingIntent) return
    loadAbortRef.current?.abort()
    setModalContext(null)
    setOptionsView(null)
    setFieldErrors({})
    setSaveError('')
    setConfirmHybridClear(false)
  }

  function updateDraft(menuItemId: string, patch: Partial<MenuItemDraft>) {
    setSaveError('')
    setConfirmHybridClear(false)
    setDrafts(prev => {
      const current: MenuItemDraft = prev[menuItemId] ?? {
        selected: false,
        proposedSaleAmountVnd: '',
        proposedSaleReason: '',
        plannedQuantity: '',
        stockLimit: '',
      }
      return {
        ...prev,
        [menuItemId]: { ...current, ...patch },
      }
    })
    setFieldErrors(prev => {
      if (!prev[menuItemId]) return prev
      const next = { ...prev }
      delete next[menuItemId]
      return next
    })
  }

  async function reconcilePending(intent: MenuSaveIntent) {
    if (saveLockRef.current) return
    saveLockRef.current = true
    setSaving(true)
    setSaveError('')
    try {
      const canonical = await (intent.context.kind === 'ACTIVITY' ? cruiseMenuApi.activityMenuOptions : cruiseMenuApi.menuOptions)(cruiseId, intent.context.occurrenceId, undefined, includePlanning)
      const outcome = reconcileMenuOptionsView(canonical, intent)
      if (outcome === 'confirmed') {
        setPendingIntent(null)
        setConfirmHybridClear(false)
        setModalContext(null)
        setOptionsView(null)
        setFeedback(
          intent.items.length === 0
            ? 'Đã xác nhận xóa toàn bộ món thực đơn theo dữ liệu máy chủ.'
            : `Đã xác nhận lưu ${intent.items.length} món thực đơn từ máy chủ.`,
        )
        setEpoch(e => e + 1)
        onChanged()
      } else if (outcome === 'unchanged') {
        setOptionsView(canonical)
        setSaveError('Máy chủ chưa phản ánh thay đổi. Kết quả yêu cầu vẫn chưa xác định; tiếp tục đối chiếu, không gửi lại PUT.')
      } else {
        setPendingIntent(null)
        setOptionsView(canonical)
        setSaveError('Phân công nguồn cung hoặc thực đơn đã thay đổi bởi thao tác khác. Đã tải dữ liệu hiện hành — vui lòng rà soát trước khi lưu.')
      }
    } catch {
      setSaveError('Chưa thể đối chiếu thực đơn từ máy chủ. Không tự động gửi lại PUT để tránh ghi đè — vui lòng thử đối chiếu lại.')
    } finally {
      setSaving(false)
      saveLockRef.current = false
    }
  }

  async function handleSave(allowHybridClearConfirmed = false) {
    if (!modalContext || !optionsView || !activeMenu || !canWrite || !activeMenuSelectable || modalAssignmentInvalidated || pendingIntent || saveLockRef.current) return
    const validation = validateMenuDrafts(activeMenu, optionsView.fulfillmentMode, drafts, hasExistingSelections)
    setFieldErrors(validation.fieldErrors)
    if (!validation.valid) {
      setSaveError(validation.formError ?? 'Vui lòng kiểm tra các trường chưa hợp lệ.')
      if (validation.firstInvalidItemId && validation.firstInvalidField) {
        const el = document.getElementById(`menu-item-${validation.firstInvalidItemId}-${validation.firstInvalidField}`)
        el?.focus()
      }
      return
    }

    if (validation.isHybridClear && !allowHybridClearConfirmed) {
      setConfirmHybridClear(true)
      setSaveError('')
      return
    }

    const intent: MenuSaveIntent = {
      cruiseId,
      context: modalContext,
      assignmentId: optionsView.assignmentId,
      expectedAssignmentRevision: optionsView.assignmentRevision,
      menuId: activeMenu.menuId,
      expectedMenuVersion: activeMenu.version,
      allowPlanningEstimate: needsMenuPlanningEstimateFlag(activeMenu, includePlanning),
      items: validation.items,
    }

    saveLockRef.current = true
    setSaving(true)
    setSaveError('')
    try {
      const saved = await (intent.context.kind === 'ACTIVITY' ? cruiseMenuApi.saveActivityMenu : cruiseMenuApi.saveMenu)(cruiseId, intent.context.occurrenceId, {
        assignmentId: intent.assignmentId,
        menuId: intent.menuId,
        expectedMenuVersion: intent.expectedMenuVersion,
        expectedAssignmentRevision: intent.expectedAssignmentRevision,
        items: intent.items,
        ...(intent.allowPlanningEstimate ? { allowPlanningEstimate: true as const } : {}),
      })
      if (!matchesSavedMenuItems(saved, intent)) {
        throw new ApiError('Danh sách món trả về chưa khớp với dữ liệu vừa gửi. Đang chuyển sang đối chiếu máy chủ.', 502)
      }
      // Canonical readback via menu-options to verify assignmentRevision incremented and selections persisted.
      const canonical = await (intent.context.kind === 'ACTIVITY' ? cruiseMenuApi.activityMenuOptions : cruiseMenuApi.menuOptions)(cruiseId, intent.context.occurrenceId, undefined, includePlanning)
      if (reconcileMenuOptionsView(canonical, intent) !== 'confirmed') {
        setPendingIntent(intent)
        setSaveError('Đã ghi nhận phản hồi nhưng chưa xác minh được phiên bản phân công mới trên máy chủ. Hãy bấm đối chiếu trước khi thao tác tiếp.')
        return
      }
      setConfirmHybridClear(false)
      setPendingIntent(null)
      setModalContext(null)
      setOptionsView(null)
      setFeedback(
        intent.items.length === 0
          ? 'Đã xóa toàn bộ món thực đơn cho chương trình.'
          : intent.allowPlanningEstimate
            ? `Đã lưu ${intent.items.length} món thực đơn dự kiến cho chương trình.`
            : `Đã lưu ${intent.items.length} món thực đơn và giá bán đề xuất cho chương trình.`,
      )
      setEpoch(e => e + 1)
      onChanged()
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 403) {
        setForbidden(true)
        setSaveError(formatError(cause, 'Bạn không có quyền chỉnh sửa thực đơn của chuyến này.'))
      } else if (cause instanceof ApiError && cause.status === 409) {
        setSaveError(formatError(cause, 'Phiên bản thực đơn hoặc phân công nguồn cung đã thay đổi.'))
        void openMenuSelector(intent.context, true)
      } else if (mutationOutcomeUnknown(cause)) {
        setPendingIntent(intent)
        setSaveError('Chưa xác nhận được kết quả lưu từ máy chủ. Bấm "Đối chiếu thực đơn từ máy chủ" thay vì gửi lại.')
      } else {
        setSaveError(formatError(cause, 'Không lưu được thực đơn chương trình.'))
      }
    } finally {
      setSaving(false)
      saveLockRef.current = false
    }
  }

  if (!canRead) return null

  return (
    <Panel
      title="Thực đơn & giá bán đề xuất"
      subtitle="Chọn thực đơn nhà cung cấp cho dịch vụ và hoạt động đã gán nguồn cung. Giá bán đề xuất được Quản lý chuyến rà soát trong hồ sơ và chưa phải giá bán chính thức trên tàu."
    >
      {feedback && (
        <Notice title="Đã cập nhật thực đơn" tone="success">
          {feedback}
        </Notice>
      )}
      {dataQuery.loading && <Loading label="Đang tải danh sách thực đơn chương trình…" />}
      {dataQuery.error && (
        <Notice title="Không tải được thực đơn chương trình" tone="error">
          {formatError(dataQuery.error, 'Không tải được dữ liệu thực đơn chương trình.')}{' '}
          <Button size="compact" tone="secondary" onClick={() => dataQuery.retry()}>Thử lại</Button>
        </Notice>
      )}

      {!dataQuery.loading && !dataQuery.error && (
        <div className={styles.workspace}>
          {menuAssignments.length === 0 ? (
            <Empty title="Chưa có dịch vụ hoặc hoạt động được gán nguồn cung">
              <p>Gán nguồn cung cho dịch vụ hoặc hoạt động phía trên trước khi chọn thực đơn.</p>
            </Empty>
          ) : (
            <DataTable
              label="Nguồn cung dịch vụ và hoạt động có thể gắn thực đơn"
              headers={['Dịch vụ / hoạt động', 'Hình thức cung ứng', 'Đơn giá nguồn cung', 'Số lượng', 'Món đã chọn', 'Thao tác']}
              numericColumns={[2, 3]}
            >
              {menuAssignments.map(r => {
                const context: CruiseMenuContext = { kind: r.activityId ? 'ACTIVITY' : 'SERVICE', occurrenceId: r.activityId ?? r.serviceScheduleId! }
                const sourceNames = context.kind === 'ACTIVITY' ? dataQuery.data?.names.activities : dataQuery.data?.names.services
                const businessName = sourceNames?.find(p => p.id === context.occurrenceId)?.name ?? 'Chưa xác định tên chương trình'
                const count = savedMenus.filter(m => m.supplyAssignmentId === r.assignmentId).length
                const rowServiceOnly = r.fulfillmentMode === 'SERVICE_ONLY'
                return (
                  <tr key={r.assignmentId}>
                    <td><strong>{businessName}</strong><div className={styles.summaryLabel}>{context.kind === 'ACTIVITY' ? 'Hoạt động trên tàu' : 'Dịch vụ'}</div></td>
                    <td>{r.fulfillmentMode ? (fulfillmentModeLabels[r.fulfillmentMode] ?? r.fulfillmentMode) : 'Chưa xác minh'}</td>
                    <td data-numeric="true">{r.currency?formatMoney(r.unitCost,r.currency):'Chưa xác định tiền tệ'}</td>
                    <td data-numeric="true">{String(r.quantity)}</td>
                    <td>
                      {rowServiceOnly ? (
                        <span className={styles.summaryLabel}>Không dùng thực đơn</span>
                      ) : count > 0 ? (
                        <Badge label={`${count} món`} tone="success" />
                      ) : (
                        <Badge label="Chưa chọn" tone="neutral" />
                      )}
                    </td>
                    <td>
                      {rowServiceOnly ? (
                        <span className={styles.summaryLabel}>Cung ứng theo gói dịch vụ</span>
                      ) : (
                        <Button
                          size="compact"
                          tone="secondary"
                          disabled={!context.occurrenceId}
                          onClick={() => void openMenuSelector(context)}
                        >
                          {canWrite ? 'Chọn thực đơn' : 'Xem tùy chọn'}
                        </Button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </DataTable>
          )}

          {savedMenus.length > 0 && (
            <DataTable
              label="Danh sách món đã lưu trên chuyến"
              headers={['Món / thực đơn', 'Giá vốn', 'Giá bán đề xuất', 'Dự kiến / Tồn kho', 'Trạng thái']}
              numericColumns={[1, 2]}
            >
              {savedMenus.map(r => (
                <tr key={r.selectionId}>
                  <td>
                    <strong>{r.displayName}</strong>
                    <div className={styles.summaryLabel}>
                      {r.supplierName} · {r.menuCode} (v{r.menuVersionSnapshot})
                      {r.portionDescription ? ` · ${r.portionDescription}` : ''}
                    </div>
                  </td>
                  <td data-numeric="true">{fmtVnd(r.unitCostSnapshotVnd)}</td>
                  <td data-numeric="true">{fmtVnd(r.proposedSaleAmountVnd)}</td>
                  <td>{`${r.plannedQuantity ?? '—'} / ${r.stockLimit ?? '—'}`}</td>
                  <td>
                    <Badge label={menuSelectionStatusLabels[r.status] ?? r.status} tone="info" />
                    <div className={styles.summaryLabel}>Chưa xác minh điều kiện vận hành</div>
                  </td>
                </tr>
              ))}
            </DataTable>
          )}
        </div>
      )}

      {modalContext && (
        <Modal
          title={`Thực đơn ${modalContext.kind === 'ACTIVITY' ? 'hoạt động' : 'dịch vụ'} & giá bán đề xuất`}
          wide
          busy={saving || Boolean(pendingIntent)}
          onClose={closeModal}
          footer={
            <>
              {!pendingIntent && (
                <Button tone="secondary" onClick={closeModal} disabled={saving}>
                  Đóng
                </Button>
              )}
              {pendingIntent && (
                <Button onClick={() => void reconcilePending(pendingIntent)} busy={saving}>
                  Đối chiếu thực đơn từ máy chủ
                </Button>
              )}
              {!pendingIntent && canWrite && !isServiceOnly && !modalAssignmentInvalidated && activeMenu && activeMenuSelectable && (
                confirmHybridClear ? (
                  <>
                    <Button tone="secondary" onClick={() => setConfirmHybridClear(false)} disabled={saving}>
                      Quay lại
                    </Button>
                    <Button tone="danger" onClick={() => void handleSave(true)} busy={saving}>
                      Xác nhận xóa món
                    </Button>
                  </>
                ) : (
                  <Button onClick={() => void handleSave(false)} busy={saving}>
                    {saving ? 'Đang lưu…' : isPlanningMenu ? 'Lưu thực đơn dự kiến' : 'Lưu thực đơn và giá đề xuất'}
                  </Button>
                )
              )}
            </>
          }
        >
          {optionsLoading && <Loading label="Đang tải thực đơn nhà cung cấp…" />}
          {optionsError && <Notice title="Không tải được thực đơn" tone="error">{optionsError}</Notice>}
          {modalAssignmentInvalidated && (
            <Notice title="Nguồn cung chương trình đã thay đổi hoặc bị hủy" tone="warning">
              Phân công nguồn cung gắn với trình chọn thực đơn này không còn hiệu lực. Đóng cửa sổ và mở lại từ phân công hiện hành để tránh lưu nhầm.
            </Notice>
          )}
          {saveError && (
            <Notice
              title={pendingIntent ? 'Chưa xác nhận được kết quả lưu' : 'Chưa thể lưu thực đơn'}
              tone={pendingIntent ? 'warning' : 'error'}
            >
              {saveError}
            </Notice>
          )}
          {confirmHybridClear && (
            <Notice title="Xác nhận xóa toàn bộ món đã chọn?" tone="warning">
              Dịch vụ kết hợp cho phép không gắn món bán lẻ. Xác nhận sẽ hủy các món đã chọn trước đó của phân công này.
            </Notice>
          )}
          {optionsView && (
            <div className={styles.workspace}>
              <div className={styles.factsStrip}>
                <div className={styles.factGroup}>
                  <span className={styles.summaryLabel}>Nhà cung cấp</span>
                  <span className={styles.summaryValue}>{optionsView.supplierName}</span>
                </div>
                <div className={styles.factGroup}>
                  <span className={styles.summaryLabel}>Hình thức cung ứng</span>
                  <span className={styles.summaryValue}>
                    {fulfillmentModeLabels[optionsView.fulfillmentMode] ?? optionsView.fulfillmentMode}
                  </span>
                </div>
              </div>

              {isServiceOnly ? (
                <Notice title="Không áp dụng thực đơn bán theo món" tone="info">
                  {menuErrorMessages.MENU_NOT_ALLOWED_FOR_SERVICE_ONLY}
                </Notice>
              ) : optionsView.menus.length === 0 ? (
                <Empty title="Nhà cung cấp chưa có thực đơn phù hợp">
                  <p>Chưa có thực đơn khả dụng trong thời gian chuyến cho phân công nguồn cung này.</p>
                </Empty>
              ) : (
                <>
                  <Field htmlFor="asm-menu-select" label="Chọn thực đơn nhà cung cấp">
                    <select
                      id="asm-menu-select"
                      value={activeMenu?.menuId ?? ''}
                      onChange={e => {
                        setSelectedMenuId(e.target.value)
                        setFieldErrors({})
                        setSaveError('')
                        setConfirmHybridClear(false)
                      }}
                      disabled={!canWrite || Boolean(pendingIntent)}
                    >
                      {optionsView.menus.map(m => {
                        const cat = classifyMenuOption(m, includePlanning)
                        return (
                          <option key={m.menuId} value={m.menuId}>
                            {m.menuName} ({m.menuCode} · Phiên bản {m.version}) — {menuCategoryLabels[cat]}
                          </option>
                        )
                      })}
                    </select>
                  </Field>

                  {activeMenu && (
                    <>
                      <div className={styles.menuHeaderCard}>
                        <div className={styles.menuHeaderTop}>
                          <strong>{activeMenu.menuName}</strong>
                          <span
                            className={
                              activeMenuCategory === 'OPERATIONAL'
                                ? styles.menuStatusOperational
                                : activeMenuCategory === 'PLANNING'
                                  ? styles.menuStatusPlanning
                                  : styles.menuStatusIneligible
                            }
                          >
                            {activeMenuCategory === 'OPERATIONAL'
                              ? 'Đủ điều kiện sử dụng theo danh mục'
                              : activeMenuCategory === 'PLANNING'
                                ? 'Dùng lập dự toán'
                                : 'Chưa đủ điều kiện'}
                          </span>
                        </div>
                        <div className={styles.summaryLabel}>
                          {optionsView.supplierName} · {activeMenu.menuCode} · Phiên bản {activeMenu.version} · Hiệu lực {formatViDate(activeMenu.effectiveFrom)}
                          {activeMenu.effectiveTo ? ` – ${formatViDate(activeMenu.effectiveTo)}` : ' trở đi'}
                        </div>
                        {activeMenu.operationalBlockers.length > 0 && (
                          <details className={styles.summaryLabel}>
                            <summary>Điều kiện cần hoàn thiện trước khi vận hành ({activeMenu.operationalBlockers.length})</summary>
                            <ul>
                              {activeMenu.operationalBlockers.map(code => (
                                <li key={code}>{formatMenuBlocker(code)}</li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </div>

                      {isPlanningMenu && (
                        <p className={styles.menuPlanningNotice} role="status">
                          Thực đơn này được sử dụng để lập dự toán chi phí và doanh thu. Chưa phải thực đơn đã xác nhận để phục vụ hoặc bán hàng trên tàu.
                        </p>
                      )}

                      {!activeMenuSelectable && (
                        <Notice title="Thực đơn chưa đủ điều kiện áp dụng" tone="warning">
                          Thực đơn này không khả dụng trong ngữ cảnh hiện tại. Chọn thực đơn khác hoặc đối chiếu trạng thái chuyến.
                        </Notice>
                      )}

                      <div className={styles.menuItemList}>
                        {activeMenu.items.map(item => {
                          const d = drafts[item.menuItemId]
                          const errs = fieldErrors[item.menuItemId]
                          const selected = Boolean(d?.selected)
                          const needReason = selected && (
                            requiresPriceReason(item, d?.proposedSaleAmountVnd ?? '')
                            || Boolean(d?.proposedSaleReason.trim())
                            || Boolean(errs?.proposedSaleReason)
                          )
                          return (
                            <div
                              key={item.menuItemId}
                              className={`${styles.menuItemCard} ${selected ? styles.menuItemCardSelected : ''}`}
                            >
                              <div className={styles.menuItemCardHeader}>
                                <input
                                  id={`menu-item-${item.menuItemId}-select`}
                                  type="checkbox"
                                  aria-label={`Chọn ${item.displayName}`}
                                  checked={selected}
                                  disabled={!canWrite || !item.enabled || !activeMenuSelectable || Boolean(pendingIntent)}
                                  onChange={e => updateDraft(item.menuItemId, { selected: e.target.checked })}
                                />
                                <label htmlFor={`menu-item-${item.menuItemId}-select`} className={styles.menuItemTitleWrap}>
                                  <strong>{item.displayName}</strong>
                                  <span className={styles.summaryLabel}>
                                    {[formatPortionUnit(item.portionDescription, item.unitCode), formatTaxDisplay(item.taxCode, item.taxIncluded)].filter(Boolean).join(' · ')}
                                  </span>
                                </label>
                              </div>

                              <div className={styles.menuItemPricing}>
                                <div className={styles.factGroup}>
                                  <span className={styles.summaryLabel}>Giá vốn / phần</span>
                                  <span className={styles.summaryValue}>{fmtVnd(item.unitCostVnd)}</span>
                                </div>
                                <div className={styles.factGroup}>
                                  <span className={styles.summaryLabel}>Giá bán tham chiếu</span>
                                  <span className={styles.summaryValue}>{fmtVnd(item.referenceSalePriceVnd)}</span>
                                </div>
                              </div>

                              {selected && (
                                <div className={styles.menuItemFields}>
                                  <div className={styles.menuItemFullWidth}>
                                    <Field
                                      htmlFor={`menu-item-${item.menuItemId}-proposedSaleAmountVnd`}
                                      label="Giá bán đề xuất (₫) *"
                                      error={errs?.proposedSaleAmountVnd}
                                    >
                                      <input
                                        id={`menu-item-${item.menuItemId}-proposedSaleAmountVnd`}
                                        type="text"
                                        inputMode="decimal"
                                        aria-label={`Giá bán đề xuất ${item.displayName}`}
                                        placeholder="Nhập giá bán > 0"
                                        value={d?.proposedSaleAmountVnd ?? ''}
                                        disabled={!canWrite || !activeMenuSelectable || Boolean(pendingIntent)}
                                        onChange={e => updateDraft(item.menuItemId, { proposedSaleAmountVnd: e.target.value })}
                                      />
                                    </Field>
                                  </div>

                                  {needReason && (
                                    <div className={styles.menuItemFullWidth}>
                                      <Field
                                        htmlFor={`menu-item-${item.menuItemId}-proposedSaleReason`}
                                        label="Lý do điều chỉnh giá *"
                                        error={errs?.proposedSaleReason}
                                      >
                                        <input
                                          id={`menu-item-${item.menuItemId}-proposedSaleReason`}
                                          type="text"
                                          aria-label={`Lý do giá ${item.displayName}`}
                                          placeholder="Giải trình lý do khác giá tham chiếu"
                                          value={d?.proposedSaleReason ?? ''}
                                          disabled={!canWrite || !activeMenuSelectable || Boolean(pendingIntent)}
                                          onChange={e => updateDraft(item.menuItemId, { proposedSaleReason: e.target.value })}
                                        />
                                      </Field>
                                    </div>
                                  )}

                                  <Field
                                    htmlFor={`menu-item-${item.menuItemId}-plannedQuantity`}
                                    label="Số lượng dự kiến"
                                    error={errs?.plannedQuantity}
                                  >
                                    <input
                                      id={`menu-item-${item.menuItemId}-plannedQuantity`}
                                      type="text"
                                      inputMode="numeric"
                                      aria-label={`Số lượng dự kiến ${item.displayName}`}
                                      placeholder="Để trống hoặc >= 0"
                                      value={d?.plannedQuantity ?? ''}
                                      disabled={!canWrite || !activeMenuSelectable || Boolean(pendingIntent)}
                                      onChange={e => updateDraft(item.menuItemId, { plannedQuantity: e.target.value })}
                                    />
                                  </Field>

                                  <Field
                                    htmlFor={`menu-item-${item.menuItemId}-stockLimit`}
                                    label="Giới hạn tồn kho"
                                    error={errs?.stockLimit}
                                  >
                                    <input
                                      id={`menu-item-${item.menuItemId}-stockLimit`}
                                      type="text"
                                      inputMode="numeric"
                                      aria-label={`Giới hạn tồn kho ${item.displayName}`}
                                      placeholder="Để trống hoặc >= 0"
                                      value={d?.stockLimit ?? ''}
                                      disabled={!canWrite || !activeMenuSelectable || Boolean(pendingIntent)}
                                      onChange={e => updateDraft(item.menuItemId, { stockLimit: e.target.value })}
                                    />
                                  </Field>
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>

                      <div className={styles.menuSummaryBox}>
                        <div className={styles.menuSummaryRow}>
                          <span>Số món đã chọn</span>
                          <strong>{summary.selectedCount}/{summary.totalCount}</strong>
                        </div>
                        {summary.hasQty && (
                          <>
                            <div className={styles.menuSummaryRow}>
                              <span>Tổng giá vốn các món (tham khảo theo SL dự kiến)</span>
                              <strong>{fmtVnd(summary.totalCost)}</strong>
                            </div>
                            <div className={styles.menuSummaryRow}>
                              <span>Doanh thu đề xuất dự kiến (chưa phải doanh thu thực thu)</span>
                              <strong>{fmtVnd(summary.totalRevenue)}</strong>
                            </div>
                          </>
                        )}
                        <p className={styles.mutedNote}>
                          Giá vốn các món không nhất thiết là chi phí tăng thêm của chuyến. Hệ thống xác định phần đã bao gồm trong hợp đồng để tránh tính trùng.
                        </p>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </Modal>
      )}
    </Panel>
  )
}
