import { useCallback, useMemo, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel } from '@/shared/ui'
import { asmSupplyApi, type SupplySelection } from '../api/asm-v3-api'
import {
  cruiseMenuApi,
  type CruiseMenuOptionsView,
  type SelectCruiseMenuItemInput,
  type SelectedCruiseMenuItem,
} from '../api/cruise-menu-api'
import styles from './AsmCruiseWorkspace.module.css'

type ItemDraft = {
  selected: boolean
  proposedSaleAmountVnd: string
  proposedSaleReason: string
  plannedQuantity: string
  stockLimit: string
}

const fmtVnd = (v: string | number | null | undefined) => {
  if (v === null || v === undefined || v === '') return '—'
  const n = Number(v)
  return Number.isFinite(n) ? `${n.toLocaleString('vi-VN')} ₫` : String(v)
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

const formatError = (cause: unknown, fallback: string) =>
  cause instanceof ApiError
    ? (cause.code ? businessErrorMessage(cause.code, cause.message || fallback) : cause.message || fallback)
    : cause instanceof Error
      ? cause.message || fallback
      : fallback

export function AsmMenuWorkspace({
  cruiseId,
  active = true,
  canRead,
  editable,
  onChanged,
}: {
  cruiseId: string
  active?: boolean
  canRead: boolean
  editable: boolean
  onChanged: () => void
}) {
  const [epoch, setEpoch] = useState(0)
  const [modalScheduleId, setModalScheduleId] = useState<string | null>(null)
  const [optionsView, setOptionsView] = useState<CruiseMenuOptionsView | null>(null)
  const [optionsLoading, setOptionsLoading] = useState(false)
  const [optionsError, setOptionsError] = useState('')
  const [selectedMenuId, setSelectedMenuId] = useState('')
  const [drafts, setDrafts] = useState<Record<string, ItemDraft>>({})
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [feedback, setFeedback] = useState('')

  const shouldLoad = canRead && active
  const dataQuery = useReadQuery(
    `asm-cruise-menus:${cruiseId}:${shouldLoad}:${epoch}`,
    useCallback(
      async signal => {
        if (!shouldLoad) return null
        const [supply, menus] = await Promise.all([
          asmSupplyApi.list(cruiseId, signal),
          cruiseMenuApi.listMenus(cruiseId, signal),
        ])
        return { supply, menus }
      },
      [cruiseId, shouldLoad],
    ),
  )

  const serviceAssignments = useMemo<SupplySelection[]>(
    () => (dataQuery.data?.supply ?? []).filter(row => Boolean(row.serviceScheduleId && row.supplierId)),
    [dataQuery.data?.supply],
  )

  const savedMenus = useMemo<SelectedCruiseMenuItem[]>(
    () => dataQuery.data?.menus ?? [],
    [dataQuery.data?.menus],
  )

  const activeMenu = useMemo(
    () => optionsView?.menus.find(m => m.menuId === selectedMenuId) ?? optionsView?.menus[0] ?? null,
    [optionsView, selectedMenuId],
  )

  async function openMenuSelector(scheduleId: string) {
    setModalScheduleId(scheduleId)
    setOptionsView(null)
    setOptionsError('')
    setSaveError('')
    setOptionsLoading(true)
    try {
      const view = await cruiseMenuApi.menuOptions(cruiseId, scheduleId)
      setOptionsView(view)
      const existingMenuId = view.currentSelections[0]?.menuId ?? view.menus[0]?.menuId ?? ''
      setSelectedMenuId(existingMenuId)
      const byItemId = new Map(view.currentSelections.map(item => [item.menuItemId, item]))
      const initialDrafts: Record<string, ItemDraft> = {}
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
      setDrafts(initialDrafts)
    } catch (cause) {
      setOptionsError(formatError(cause, 'Không tải được tùy chọn thực đơn từ nhà cung cấp.'))
    } finally {
      setOptionsLoading(false)
    }
  }

  function updateDraft(menuItemId: string, patch: Partial<ItemDraft>) {
    setDrafts(prev => {
      const current: ItemDraft = prev[menuItemId] ?? {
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
  }

  async function handleSave() {
    if (!modalScheduleId || !optionsView || !activeMenu) return
    const selectedItems: SelectCruiseMenuItemInput[] = []
    for (const item of activeMenu.items) {
      const d = drafts[item.menuItemId]
      if (!d?.selected) continue
      const priceText = d.proposedSaleAmountVnd.trim()
      if (priceText && !/^\d+(?:\.\d+)?$/.test(priceText)) {
        setSaveError(`Giá bán đề xuất cho "${item.displayName}" phải là số hợp lệ.`)
        return
      }
      const qtyText = d.plannedQuantity.trim()
      const stockText = d.stockLimit.trim()
      if (qtyText && (!/^\d+$/.test(qtyText) || Number(qtyText) <= 0)) {
        setSaveError(`Số lượng dự kiến cho "${item.displayName}" phải là số nguyên dương.`)
        return
      }
      if (stockText && (!/^\d+$/.test(stockText) || Number(stockText) < 0)) {
        setSaveError(`Giới hạn tồn kho cho "${item.displayName}" phải là số nguyên không âm.`)
        return
      }
      if (qtyText && stockText && Number(qtyText) > Number(stockText)) {
        setSaveError(`Số lượng dự kiến của "${item.displayName}" không được vượt quá giới hạn tồn kho (${stockText}).`)
        return
      }
      selectedItems.push({
        menuItemId: item.menuItemId,
        proposedSaleAmountVnd: priceText || null,
        proposedSaleReason: d.proposedSaleReason.trim() || null,
        plannedQuantity: qtyText ? Number(qtyText) : null,
        stockLimit: stockText ? Number(stockText) : null,
      })
    }
    if (selectedItems.length === 0) {
      setSaveError('Chọn ít nhất 1 món trong thực đơn trước khi lưu.')
      return
    }
    setSaving(true)
    setSaveError('')
    try {
      await cruiseMenuApi.saveMenu(cruiseId, modalScheduleId, {
        assignmentId: optionsView.assignmentId,
        menuId: activeMenu.menuId,
        expectedMenuVersion: activeMenu.version,
        expectedAssignmentRevision: optionsView.assignmentRevision,
        items: selectedItems,
      })
      setModalScheduleId(null)
      setFeedback(`Đã lưu ${selectedItems.length} món thực đơn cho dịch vụ.`)
      setEpoch(e => e + 1)
      onChanged()
    } catch (cause) {
      setSaveError(formatError(cause, 'Không lưu được thực đơn dịch vụ.'))
    } finally {
      setSaving(false)
    }
  }

  if (!canRead) return null

  return (
    <Panel
      title="Thực đơn & giá bán đề xuất"
      subtitle="Chọn thực đơn nhà cung cấp đã duyệt cho các dịch vụ đã gán nguồn cung. Giá bán đề xuất sẽ được CRM rà soát trong hồ sơ."
    >
      {feedback && (
        <Notice title="Đã cập nhật thực đơn" tone="success">
          {feedback}
        </Notice>
      )}
      {dataQuery.loading && <Loading label="Đang tải danh sách thực đơn dịch vụ…" />}
      {dataQuery.error && (
        <Notice title="Không tải được thực đơn dịch vụ" tone="error">
          {formatError(dataQuery.error, 'Không tải được dữ liệu thực đơn dịch vụ.')}{' '}
          <Button size="compact" tone="secondary" onClick={() => dataQuery.retry()}>Thử lại</Button>
        </Notice>
      )}

      {!dataQuery.loading && !dataQuery.error && (
        <div className={styles.workspace}>
          {serviceAssignments.length === 0 ? (
            <Empty title="Chưa có dịch vụ nào được gán nguồn cung">
              <p>Gán nhà cung cấp ở mục Dịch vụ phía trên trước khi chọn thực đơn.</p>
            </Empty>
          ) : (
            <DataTable
              label="Nguồn cung dịch vụ có thể gắn thực đơn"
              headers={['Lịch dịch vụ', 'Đơn giá nguồn cung', 'Số lượng', 'Món đã chọn', 'Thao tác']}
              numericColumns={[1, 2]}
            >
              {serviceAssignments.map(r => {
                const count = savedMenus.filter(m => m.supplyAssignmentId === r.assignmentId).length
                return (
                  <tr key={r.assignmentId}>
                    <td>{r.serviceScheduleId ?? '—'}</td>
                    <td data-numeric="true">{fmtVnd(r.unitCost)}</td>
                    <td data-numeric="true">{String(r.quantity)}</td>
                    <td>
                      {count > 0
                        ? <Badge label={`${count} món`} tone="success" />
                        : <Badge label="Chưa chọn" tone="neutral" />}
                    </td>
                    <td>
                      <Button
                        size="compact"
                        tone="secondary"
                        disabled={!r.serviceScheduleId}
                        onClick={() => r.serviceScheduleId && void openMenuSelector(r.serviceScheduleId)}
                      >
                        {editable ? 'Chọn thực đơn' : 'Xem tùy chọn'}
                      </Button>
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
                    </div>
                  </td>
                  <td data-numeric="true">{fmtVnd(r.unitCostSnapshotVnd)}</td>
                  <td data-numeric="true">{fmtVnd(r.proposedSaleAmountVnd)}</td>
                  <td>{`${r.plannedQuantity ?? '—'} / ${r.stockLimit ?? '—'}`}</td>
                  <td><Badge label={menuSelectionStatusLabels[r.status] ?? r.status} tone="info" /></td>
                </tr>
              ))}
            </DataTable>
          )}
        </div>
      )}

      {modalScheduleId && (
        <Modal
          title="Chọn thực đơn dịch vụ"
          wide
          busy={saving}
          onClose={() => !saving && setModalScheduleId(null)}
          footer={
            <>
              <Button tone="secondary" onClick={() => setModalScheduleId(null)} disabled={saving}>
                Đóng
              </Button>
              {editable && activeMenu && (
                <Button onClick={() => void handleSave()} busy={saving}>
                  {saving ? 'Đang lưu…' : 'Lưu thực đơn'}
                </Button>
              )}
            </>
          }
        >
          {optionsLoading && <Loading label="Đang tải thực đơn nhà cung cấp…" />}
          {optionsError && <Notice title="Không tải được thực đơn" tone="error">{optionsError}</Notice>}
          {saveError && <Notice title="Không thể lưu thực đơn" tone="error">{saveError}</Notice>}
          {optionsView && (
            <div className={styles.workspace}>
              <div className={styles.factsStrip}>
                <div className={styles.factGroup}>
                  <span className={styles.summaryLabel}>Nhà cung cấp</span>
                  <span className={styles.summaryValue}>{optionsView.supplierName}</span>
                </div>
                <div className={styles.factGroup}>
                  <span className={styles.summaryLabel}>Hình thức cung ứng</span>
                  <span className={styles.summaryValue}>{fulfillmentModeLabels[optionsView.fulfillmentMode] ?? optionsView.fulfillmentMode}</span>
                </div>
              </div>

              {optionsView.menus.length === 0 ? (
                <Empty title="Nhà cung cấp chưa có thực đơn hiệu lực">
                  <p>Kích hoạt ít nhất một thực đơn ở mục Nhà cung cấp trước khi chọn cho chuyến.</p>
                </Empty>
              ) : (
                <>
                  <Field htmlFor="asm-menu-select" label="Phiên bản thực đơn hiệu lực">
                    <select
                      id="asm-menu-select"
                      value={activeMenu?.menuId ?? ''}
                      onChange={e => setSelectedMenuId(e.target.value)}
                      disabled={!editable}
                    >
                      {optionsView.menus.map(m => (
                        <option key={m.menuId} value={m.menuId}>
                          {m.menuCode} — {m.menuName} (v{m.version})
                        </option>
                      ))}
                    </select>
                  </Field>

                  {activeMenu && (
                    <DataTable
                      label="Danh sách món trong thực đơn"
                      headers={['Chọn', 'Món', 'Giá bán đề xuất (VND)', 'Ghi chú giá', 'Dự kiến', 'Giới hạn kho']}
                    >
                      {activeMenu.items.map(item => {
                        const d = drafts[item.menuItemId]
                        return (
                          <tr key={item.menuItemId}>
                            <td>
                              <input
                                type="checkbox"
                                aria-label={`Chọn ${item.displayName}`}
                                checked={Boolean(d?.selected)}
                                disabled={!editable || !item.enabled}
                                onChange={e => updateDraft(item.menuItemId, { selected: e.target.checked })}
                              />
                            </td>
                            <td>
                              <strong>{item.displayName}</strong>
                              <div className={styles.summaryLabel}>
                                {item.portionDescription} · Vốn {fmtVnd(item.unitCostVnd)} · Tham chiếu {fmtVnd(item.referenceSalePriceVnd)}
                              </div>
                            </td>
                            <td>
                              <input
                                type="text"
                                inputMode="numeric"
                                aria-label={`Giá bán đề xuất ${item.displayName}`}
                                placeholder="Để trống nếu chưa chốt"
                                value={d?.proposedSaleAmountVnd ?? ''}
                                disabled={!editable || !d?.selected}
                                onChange={e => updateDraft(item.menuItemId, { proposedSaleAmountVnd: e.target.value })}
                              />
                            </td>
                            <td>
                              <input
                                type="text"
                                aria-label={`Lý do giá ${item.displayName}`}
                                placeholder="Lý do điều chỉnh"
                                value={d?.proposedSaleReason ?? ''}
                                disabled={!editable || !d?.selected}
                                onChange={e => updateDraft(item.menuItemId, { proposedSaleReason: e.target.value })}
                              />
                            </td>
                            <td>
                              <input
                                type="text"
                                inputMode="numeric"
                                aria-label={`Số lượng dự kiến ${item.displayName}`}
                                placeholder="SL"
                                value={d?.plannedQuantity ?? ''}
                                disabled={!editable || !d?.selected}
                                onChange={e => updateDraft(item.menuItemId, { plannedQuantity: e.target.value })}
                              />
                            </td>
                            <td>
                              <input
                                type="text"
                                inputMode="numeric"
                                aria-label={`Giới hạn tồn kho ${item.displayName}`}
                                placeholder="Kho"
                                value={d?.stockLimit ?? ''}
                                disabled={!editable || !d?.selected}
                                onChange={e => updateDraft(item.menuItemId, { stockLimit: e.target.value })}
                              />
                            </td>
                          </tr>
                        )
                      })}
                    </DataTable>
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
