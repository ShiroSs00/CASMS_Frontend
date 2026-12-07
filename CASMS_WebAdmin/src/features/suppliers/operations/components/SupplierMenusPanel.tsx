import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel } from '@/shared/ui'
import { formatIsoDate, formatMoney, formatSupplierV3Error, type SupplierOfferingDto } from '../model/supplier-v3'
import { supplierV3Api, type ReferenceOption } from '../api/supplier-v3-api'
import {
  supplierMenuApi,
  type SupplierMenu,
  type SupplierMenuInput,
  type SupplierMenuItemInput,
} from '../api/supplier-menu-api'
import styles from './SupplierOperations.module.css'

const statusMeta: Record<string, { label: string; tone: 'success' | 'warning' | 'neutral' | 'error' }> = {
  ACTIVE: { label: 'Đang áp dụng', tone: 'success' },
  DRAFT: { label: 'Bản nháp', tone: 'warning' },
  RETIRED: { label: 'Ngừng áp dụng', tone: 'error' },
}

export function SupplierMenusPanel({
  supplierId,
  canUpdate,
}: {
  supplierId: string
  canUpdate: boolean
}) {
  const [menus, setMenus] = useState<SupplierMenu[]>([])
  const [offerings, setOfferings] = useState<Array<SupplierOfferingDto & { contractNumber?: string }>>([])
  const [services, setServices] = useState<ReferenceOption[]>([])
  const [products, setProducts] = useState<ReferenceOption[]>([])
  const [taxRates, setTaxRates] = useState<Array<{ taxCode: string; label: string; active: boolean }>>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [catalogWarning, setCatalogWarning] = useState<string | null>(null)
  const [busyKey, setBusyKey] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionSuccess, setActionSuccess] = useState<string | null>(null)
  const [tick, setTick] = useState(0)

  const [menuEditor, setMenuEditor] = useState<SupplierMenu | 'new' | null>(null)
  const [itemsTarget, setItemsTarget] = useState<SupplierMenu | null>(null)
  const [itemsDraft, setItemsDraft] = useState<SupplierMenuItemInput[]>([])
  const lock = useRef(false)

  const [form, setForm] = useState({
    menuCode: '',
    menuName: '',
    offeringId: '',
    serviceId: '',
    effectiveFrom: '',
    effectiveTo: '',
    evidence: '',
  })

  const reload = useCallback(() => {
    setLoading(true)
    setError(null)
    setTick(t => t + 1)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void Promise.allSettled([
      supplierMenuApi.list(supplierId, undefined, controller.signal),
      supplierV3Api.listAllOfferings(supplierId, controller.signal),
      supplierV3Api.listServiceOptions(controller.signal),
      supplierV3Api.listProductOptions(controller.signal),
      supplierV3Api.listTaxRateOptions(controller.signal),
    ]).then(([menusRes, offRes, svcRes, prodRes, taxRes]) => {
      if (controller.signal.aborted) return
      if (menusRes.status === 'rejected') {
        setError(formatSupplierV3Error(menusRes.reason, 'Không thể tải danh sách thực đơn nhà cung cấp.'))
        setLoading(false)
        return
      }
      setMenus(menusRes.value)
      const failedCatalogs: string[] = []
      if (offRes.status === 'fulfilled') setOfferings(offRes.value)
      else failedCatalogs.push('phạm vi hợp đồng')
      if (svcRes.status === 'fulfilled') setServices(svcRes.value)
      else failedCatalogs.push('dịch vụ')
      if (prodRes.status === 'fulfilled') setProducts(prodRes.value)
      else failedCatalogs.push('sản phẩm')
      if (taxRes.status === 'fulfilled') setTaxRates(taxRes.value)
      else failedCatalogs.push('biểu thuế')
      setCatalogWarning(
        failedCatalogs.length > 0
          ? `Chưa tải được danh mục tham chiếu (${failedCatalogs.join(', ')}). Tải lại trước khi chỉnh sửa thực đơn.`
          : null,
      )
      setError(null)
      setLoading(false)
    })
    return () => controller.abort()
  }, [supplierId, tick])

  function openNewMenu() {
    setActionError(null)
    setActionSuccess(null)
    setForm({ menuCode: '', menuName: '', offeringId: '', serviceId: '', effectiveFrom: '', effectiveTo: '', evidence: '' })
    setMenuEditor('new')
  }

  function openEditMenu(menu: SupplierMenu) {
    setActionError(null)
    setActionSuccess(null)
    setForm({
      menuCode: menu.menuCode,
      menuName: menu.menuName,
      offeringId: menu.offeringId ?? '',
      serviceId: menu.serviceId ?? '',
      effectiveFrom: menu.effectiveFrom,
      effectiveTo: menu.effectiveTo ?? '',
      evidence: menu.evidence ?? '',
    })
    setMenuEditor(menu)
  }

  function openItemsEditor(menu: SupplierMenu) {
    setActionError(null)
    setActionSuccess(null)
    setItemsDraft(
      menu.items.map(item => ({
        productId: item.productId,
        itemCode: item.itemCode,
        displayName: item.displayName,
        portionDescription: item.portionDescription,
        unitCode: item.unitCode,
        unitCostVnd: String(item.unitCostVnd),
        referenceSalePriceVnd: String(item.referenceSalePriceVnd),
        taxCode: item.taxCode,
        taxIncluded: item.taxIncluded,
        enabled: item.enabled,
        evidence: item.evidence,
      })),
    )
    setItemsTarget(menu)
  }

  async function saveMenu(event: FormEvent) {
    event.preventDefault()
    if (!canUpdate || lock.current) return
    if (!form.menuName.trim() || !form.effectiveFrom || !form.evidence.trim()) {
      setActionError('Nhập tên thực đơn, ngày hiệu lực và căn cứ xác minh.')
      return
    }
    const body: SupplierMenuInput = {
      menuCode: form.menuCode.trim() || null,
      menuName: form.menuName.trim(),
      offeringId: form.offeringId.trim() || null,
      serviceId: form.serviceId.trim() || null,
      effectiveFrom: form.effectiveFrom,
      effectiveTo: form.effectiveTo || null,
      evidence: form.evidence.trim(),
      ...(menuEditor && menuEditor !== 'new' ? { expectedVersion: menuEditor.version } : {}),
    }
    lock.current = true
    setBusyKey('save-menu')
    setActionError(null)
    try {
      if (menuEditor === 'new') {
        await supplierMenuApi.create(supplierId, body)
        setActionSuccess('Đã tạo thực đơn nháp.')
      } else if (menuEditor) {
        await supplierMenuApi.update(supplierId, menuEditor.menuId, body)
        setActionSuccess('Đã cập nhật thực đơn.')
      }
      setMenuEditor(null)
      reload()
    } catch (err) {
      setActionError(formatSupplierV3Error(err, 'Không thể lưu thực đơn.'))
    } finally {
      lock.current = false
      setBusyKey('')
    }
  }

  async function saveItems() {
    if (!itemsTarget || !canUpdate || lock.current) return
    if (itemsDraft.length === 0) {
      setActionError('Thực đơn cần tối thiểu một món trước khi lưu.')
      return
    }
    lock.current = true
    setBusyKey('save-items')
    setActionError(null)
    try {
      await supplierMenuApi.replaceItems(supplierId, itemsTarget.menuId, itemsTarget.version, itemsDraft)
      setActionSuccess('Đã lưu danh sách món trong thực đơn.')
      setItemsTarget(null)
      reload()
    } catch (err) {
      setActionError(formatSupplierV3Error(err, 'Không thể lưu danh sách món thực đơn.'))
    } finally {
      lock.current = false
      setBusyKey('')
    }
  }

  async function runAction(menu: SupplierMenu, action: 'activate' | 'retire' | 'new-version') {
    if (!canUpdate || lock.current) return
    lock.current = true
    setBusyKey(`${action}:${menu.menuId}`)
    setActionError(null)
    setActionSuccess(null)
    try {
      if (action === 'activate') {
        await supplierMenuApi.activate(supplierId, menu.menuId, menu.version)
        setActionSuccess(`Đã kích hoạt thực đơn ${menu.menuCode} v${menu.version}.`)
      } else if (action === 'retire') {
        await supplierMenuApi.retire(supplierId, menu.menuId)
        setActionSuccess(`Đã ngừng áp dụng thực đơn ${menu.menuCode} v${menu.version}.`)
      } else {
        await supplierMenuApi.createNewVersion(supplierId, menu.menuId)
        setActionSuccess(`Đã tạo phiên bản nháp mới từ ${menu.menuCode} v${menu.version}.`)
      }
      reload()
    } catch (err) {
      setActionError(formatSupplierV3Error(err, 'Không thể cập nhật phiên bản thực đơn.'))
    } finally {
      lock.current = false
      setBusyKey('')
    }
  }

  return (
    <Panel title="Thực đơn nhà cung cấp">
      <div className={styles.stack}>
        <div className={styles.rowBetween}>
          <p className={styles.muted}>
            Quản lý thực đơn theo phiên bản và danh sách món đi kèm. Thực đơn đã kích hoạt cần tạo phiên bản mới để điều chỉnh.
          </p>
          {canUpdate && (
            <Button size="compact" autoWidth onClick={openNewMenu}>
              Tạo thực đơn
            </Button>
          )}
        </div>

        {actionSuccess && <Notice title="Đã cập nhật" tone="success">{actionSuccess}</Notice>}
        {actionError && <Notice title="Chưa hoàn tất thao tác" tone="error">{actionError}</Notice>}
        {catalogWarning && <Notice title="Thiếu danh mục tham chiếu" tone="warning">{catalogWarning}</Notice>}

        {loading ? (
          <Loading label="Đang tải danh sách thực đơn…" />
        ) : error ? (
          <Notice title="Chưa tải được thực đơn" tone="error">
            <p>{error}</p>
            <Button tone="secondary" size="compact" autoWidth onClick={reload}>Thử lại</Button>
          </Notice>
        ) : menus.length === 0 ? (
          <Empty title="Chưa có thực đơn nào cho nhà cung cấp này" />
        ) : (
          <DataTable
            label="Danh sách thực đơn nhà cung cấp"
            headers={['Thực đơn', 'Dịch vụ', 'Hiệu lực', 'Số món', 'Trạng thái', 'Thao tác']}
            numericColumns={[3]}
          >
            {menus.map(menu => {
              const meta = statusMeta[menu.status] ?? { label: menu.status, tone: 'neutral' as const }
              const isDraft = menu.status === 'DRAFT'
              return (
                <tr key={menu.menuId}>
                  <th scope="row">
                    <div>{menu.menuName}</div>
                    <div className={styles.muted}>{menu.menuCode} · Phiên bản {menu.version}</div>
                  </th>
                  <td>{menu.serviceName ?? menu.serviceCode ?? '—'}</td>
                  <td>{formatIsoDate(menu.effectiveFrom)} – {menu.effectiveTo ? formatIsoDate(menu.effectiveTo) : 'Không giới hạn'}</td>
                  <td>{menu.items.length} món</td>
                  <td><Badge label={meta.label} tone={meta.tone} /></td>
                  <td>
                    <div className={styles.actions}>
                      {canUpdate && isDraft && (
                        <>
                          <Button tone="text" size="compact" autoWidth onClick={() => openEditMenu(menu)}>Sửa</Button>
                          <Button tone="text" size="compact" autoWidth onClick={() => openItemsEditor(menu)}>Món ăn ({menu.items.length})</Button>
                          <Button
                            tone="secondary"
                            size="compact"
                            autoWidth
                            busy={busyKey === `activate:${menu.menuId}`}
                            onClick={() => void runAction(menu, 'activate')}
                          >
                            Kích hoạt
                          </Button>
                        </>
                      )}
                      {canUpdate && menu.status === 'ACTIVE' && (
                        <>
                          <Button
                            tone="secondary"
                            size="compact"
                            autoWidth
                            busy={busyKey === `new-version:${menu.menuId}`}
                            onClick={() => void runAction(menu, 'new-version')}
                          >
                            Tạo phiên bản mới
                          </Button>
                          <Button
                            tone="text"
                            size="compact"
                            autoWidth
                            busy={busyKey === `retire:${menu.menuId}`}
                            onClick={() => void runAction(menu, 'retire')}
                          >
                            Ngừng áp dụng
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </DataTable>
        )}
      </div>

      {menuEditor && (
        <Modal
          wide
          title={menuEditor === 'new' ? 'Tạo thực đơn mới' : `Chỉnh sửa thực đơn ${menuEditor.menuCode}`}
          busy={busyKey === 'save-menu'}
          onClose={() => setMenuEditor(null)}
          footer={
            <>
              <Button tone="secondary" onClick={() => setMenuEditor(null)}>Hủy</Button>
              <Button type="submit" form="supplier-menu-form" busy={busyKey === 'save-menu'}>Lưu thực đơn</Button>
            </>
          }
        >
          <form id="supplier-menu-form" className={styles.formGrid} onSubmit={e => void saveMenu(e)}>
            <Field htmlFor="sm-code" label="Mã thực đơn">
              <input id="sm-code" value={form.menuCode} onChange={e => setForm(f => ({ ...f, menuCode: e.target.value }))} />
            </Field>
            <Field htmlFor="sm-name" label="Tên thực đơn *">
              <input id="sm-name" required value={form.menuName} onChange={e => setForm(f => ({ ...f, menuName: e.target.value }))} />
            </Field>
            <Field htmlFor="sm-offering" label="Phạm vi hợp đồng cung ứng">
              <select
                id="sm-offering"
                value={form.offeringId}
                onChange={e => {
                  const nextId = e.target.value
                  const matched = offerings.find(o => o.offeringId === nextId)
                  setForm(f => ({
                    ...f,
                    offeringId: nextId,
                    serviceId: matched?.serviceId ?? f.serviceId,
                  }))
                }}
              >
                <option value="">Chọn phạm vi hợp đồng…</option>
                {offerings.map(off => (
                  <option key={off.offeringId} value={off.offeringId}>
                    {off.code} {off.contractNumber ? `(${off.contractNumber})` : ''}
                  </option>
                ))}
                {form.offeringId && !offerings.some(o => o.offeringId === form.offeringId) && (
                  <option value={form.offeringId}>Phạm vi hợp đồng đã chọn</option>
                )}
              </select>
            </Field>
            <Field htmlFor="sm-service" label="Dịch vụ áp dụng">
              <select id="sm-service" value={form.serviceId} onChange={e => setForm(f => ({ ...f, serviceId: e.target.value }))}>
                <option value="">Chọn dịch vụ…</option>
                {services.map(svc => (
                  <option key={svc.id} value={svc.id}>{svc.label}</option>
                ))}
                {form.serviceId && !services.some(s => s.id === form.serviceId) && (
                  <option value={form.serviceId}>Dịch vụ đã chọn</option>
                )}
              </select>
            </Field>
            <Field htmlFor="sm-from" label="Hiệu lực từ *">
              <input id="sm-from" type="date" required value={form.effectiveFrom} onChange={e => setForm(f => ({ ...f, effectiveFrom: e.target.value }))} />
            </Field>
            <Field htmlFor="sm-to" label="Hiệu lực đến">
              <input id="sm-to" type="date" value={form.effectiveTo} onChange={e => setForm(f => ({ ...f, effectiveTo: e.target.value }))} />
            </Field>
            <Field htmlFor="sm-evidence" label="Căn cứ xác minh *">
              <textarea id="sm-evidence" rows={3} required value={form.evidence} onChange={e => setForm(f => ({ ...f, evidence: e.target.value }))} />
            </Field>
          </form>
        </Modal>
      )}

      {itemsTarget && (
        <Modal
          wide
          title={`Danh sách món · ${itemsTarget.menuCode} v${itemsTarget.version}`}
          busy={busyKey === 'save-items'}
          onClose={() => setItemsTarget(null)}
          footer={
            <>
              <Button tone="secondary" onClick={() => setItemsTarget(null)}>Hủy</Button>
              <Button busy={busyKey === 'save-items'} onClick={() => void saveItems()}>Lưu danh sách món</Button>
            </>
          }
        >
          <div className={styles.stack}>
            <div className={styles.rowBetween}>
              <p className={styles.muted}>Chỉnh sửa danh sách món không làm thay đổi đơn giá chuẩn của danh mục sản phẩm chung.</p>
              <Button
                tone="secondary"
                size="compact"
                autoWidth
                onClick={() =>
                  setItemsDraft(prev => [
                    ...prev,
                    {
                      productId: '',
                      itemCode: '',
                      displayName: '',
                      portionDescription: '',
                      unitCode: 'PORTION',
                      unitCostVnd: '0',
                      referenceSalePriceVnd: '0',
                      taxCode: null,
                      taxIncluded: true,
                      enabled: true,
                      evidence: itemsTarget.evidence || 'Theo hợp đồng cung ứng',
                    },
                  ])
                }
              >
                Thêm món
              </Button>
            </div>
            {itemsDraft.length === 0 ? (
              <Empty title="Chưa có món nào trong thực đơn" />
            ) : (
              <DataTable label="Món trong thực đơn" headers={['Mã món & Tên', 'Mã SP', 'Giá vốn (VND)', 'Giá bán tham chiếu', 'Thuế', '']}>
                {itemsDraft.map((item, idx) => (
                  <tr key={idx}>
                    <td>
                      <input
                        aria-label="Mã món"
                        placeholder="Mã món"
                        value={item.itemCode}
                        onChange={e => setItemsDraft(prev => prev.map((r, i) => (i === idx ? { ...r, itemCode: e.target.value } : r)))}
                      />
                      <input
                        aria-label="Tên hiển thị"
                        placeholder="Tên món"
                        value={item.displayName}
                        onChange={e => setItemsDraft(prev => prev.map((r, i) => (i === idx ? { ...r, displayName: e.target.value } : r)))}
                      />
                    </td>
                    <td>
                      <select
                        aria-label="Sản phẩm danh mục"
                        value={item.productId}
                        onChange={e => setItemsDraft(prev => prev.map((r, i) => (i === idx ? { ...r, productId: e.target.value } : r)))}
                      >
                        <option value="">Chọn sản phẩm…</option>
                        {products.map(prod => (
                          <option key={prod.id} value={prod.id}>{prod.label}</option>
                        ))}
                        {item.productId && !products.some(p => p.id === item.productId) && (
                          <option value={item.productId}>Sản phẩm đã chọn</option>
                        )}
                      </select>
                    </td>
                    <td>
                      <input
                        aria-label="Giá vốn"
                        inputMode="decimal"
                        value={String(item.unitCostVnd)}
                        onChange={e => setItemsDraft(prev => prev.map((r, i) => (i === idx ? { ...r, unitCostVnd: e.target.value } : r)))}
                      />
                    </td>
                    <td>
                      <input
                        aria-label="Giá bán tham chiếu"
                        inputMode="decimal"
                        value={String(item.referenceSalePriceVnd)}
                        onChange={e => setItemsDraft(prev => prev.map((r, i) => (i === idx ? { ...r, referenceSalePriceVnd: e.target.value } : r)))}
                      />
                      <div className={styles.muted}>{formatMoney(item.referenceSalePriceVnd, 'VND')}</div>
                    </td>
                    <td>
                      <select
                        aria-label="Mã thuế áp dụng"
                        value={item.taxCode ?? ''}
                        onChange={e => setItemsDraft(prev => prev.map((r, i) => (i === idx ? { ...r, taxCode: e.target.value || null } : r)))}
                      >
                        <option value="">Không áp dụng thuế</option>
                        {taxRates.map(tax => (
                          <option key={tax.taxCode} value={tax.taxCode}>{tax.label}</option>
                        ))}
                        {item.taxCode && !taxRates.some(t => t.taxCode === item.taxCode) && (
                          <option value={item.taxCode}>{item.taxCode}</option>
                        )}
                      </select>
                    </td>
                    <td>
                      <Button
                        tone="text"
                        size="compact"
                        autoWidth
                        onClick={() => setItemsDraft(prev => prev.filter((_, i) => i !== idx))}
                      >
                        Xóa
                      </Button>
                    </td>
                  </tr>
                ))}
              </DataTable>
            )}
          </div>
        </Modal>
      )}
    </Panel>
  )
}
