import { useEffect, useState, type FormEvent } from 'react'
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
  PageHeader,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import { createCabinType, listCabinTypes, patchCabinType, type FleetCabinType } from './fleet-api'
import styles from './FleetWorkspace.module.css'

export function CabinTypesPage({ canCreate = false }: { canCreate?: boolean }) {
  const [reloadTick, setReloadTick] = useState(0)
  const [items, setItems] = useState<readonly FleetCabinType[] | null>(null)
  const [settledTick, setSettledTick] = useState(-1)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [openCreate, setOpenCreate] = useState(false)
  const [editTarget, setEditTarget] = useState<FleetCabinType | null>(null)
  const [editName, setEditName] = useState('')
  const [editStatus, setEditStatus] = useState('ACTIVE')
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [minOcc, setMinOcc] = useState('1')
  const [maxOcc, setMaxOcc] = useState('2')
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const loading = settledTick !== reloadTick

  useEffect(() => {
    const controller = new AbortController()
    listCabinTypes({ signal: controller.signal })
      .then(res => {
        if (!controller.signal.aborted) {
          setItems(res)
          setError(null)
          setSettledTick(reloadTick)
        }
      })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải danh mục hạng phòng.')
        setSettledTick(reloadTick)
      })
    return () => controller.abort()
  }, [reloadTick])

  async function handleCreate(event: FormEvent) {
    event.preventDefault()
    if (saving || !canCreate) return
    const minStr = minOcc.trim()
    const maxStr = maxOcc.trim()
    const minValid = /^[1-9]\d*$/.test(minStr)
    const maxValid = /^[1-9]\d*$/.test(maxStr)
    const min = minValid ? Number(minStr) : NaN
    const max = maxValid ? Number(maxStr) : NaN
    if (!code.trim() || !name.trim() || !minValid || !maxValid || !Number.isSafeInteger(min) || !Number.isSafeInteger(max) || max < min) {
      setFormError('Vui lòng nhập mã, tên hạng phòng và số khách tối thiểu/tối đa là số nguyên dương (tối đa ≥ tối thiểu).')
      return
    }
    setSaving(true)
    setFormError(null)
    try {
      const created = await createCabinType({ code, name, minOccupancy: min, maxOccupancy: max })
      setFeedback(`Đã tạo hạng phòng ${created.name} (${created.code}).`)
      setOpenCreate(false)
      setCode('')
      setName('')
      setMinOcc('1')
      setMaxOcc('2')
      setReloadTick(t => t + 1)
    } catch (err) {
      setFormError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo hạng phòng.')
    } finally {
      setSaving(false)
    }
  }

  async function handleEdit(event: FormEvent) {
    event.preventDefault()
    if (saving || !editTarget || !canCreate) return
    if (!editName.trim()) {
      setFormError('Vui lòng nhập tên hạng phòng.')
      return
    }
    setSaving(true)
    setFormError(null)
    try {
      const updated = await patchCabinType({
        cabinTypeId: editTarget.id,
        name: editName,
        status: editStatus,
        revision: editTarget.revision,
      })
      setFeedback(`Đã cập nhật hạng phòng ${updated.name} (${updated.code}).`)
      setEditTarget(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setFormError(err instanceof CleanCoreApiError ? err.message : 'Không thể cập nhật hạng phòng.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={styles.stack}>
      <PageHeader
        title="Danh mục hạng phòng"
        description="Xem số khách được phép ở mỗi phòng theo cấu hình từng hạng. Tên hạng phòng không quyết định sức chứa."
        actions={
          canCreate ? (
            <Button type="button" tone="primary" autoWidth onClick={() => { setFeedback(null); setFormError(null); setOpenCreate(true) }}>
              Thêm hạng phòng
            </Button>
          ) : undefined
        }
      />

      {feedback && <Notice tone="success" title="Đã cập nhật danh mục">{feedback}</Notice>}

      <Panel title="Các hạng phòng hiện có">
        {error && (
          <Notice tone="error" title="Không thể tải danh mục hạng phòng">
            {error}
          </Notice>
        )}
        {loading && !items && <Loading label="Đang tải danh mục hạng phòng…" />}
        {!loading && !error && items && items.length === 0 && (
          <Empty title="Chưa có hạng phòng nào trong danh mục" />
        )}
        {items && items.length > 0 && (
          <DataTable
            label="Danh mục hạng phòng"
            headers={canCreate ? ['Hạng phòng', 'Số khách tối thiểu', 'Số khách tối đa', 'Trạng thái', ''] : ['Hạng phòng', 'Số khách tối thiểu', 'Số khách tối đa', 'Trạng thái']}
            numericColumns={[1, 2]}
          >
            {items.map(ct => (
              <tr key={ct.id}>
                <td className={styles.nowrap}>
                  <EntityIdentity name={ct.name} code={ct.code} />
                </td>
                <td className={styles.numericCell}>{ct.minOccupancy}</td>
                <td className={styles.numericCell}>{ct.maxOccupancy}</td>
                <td className={styles.nowrap}>
                  <Badge
                    label={ct.status === 'ACTIVE' ? 'Đang áp dụng' : ct.status === 'INACTIVE' ? 'Tạm ngưng' : ct.status}
                    tone={ct.status === 'ACTIVE' ? 'success' : 'neutral'}
                  />
                </td>
                {canCreate && (
                  <td>
                    <div className={styles.actionRow}>
                      <Button
                        type="button"
                        tone="secondary"
                        size="compact"
                        autoWidth
                        onClick={() => {
                          setFeedback(null)
                          setEditTarget(ct)
                          setEditName(ct.name)
                          setEditStatus(ct.status)
                          setFormError(null)
                        }}
                      >
                        Chỉnh sửa
                      </Button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </DataTable>
        )}
      </Panel>

      {canCreate && openCreate && (
        <Modal
          title="Thêm hạng phòng mới"
          onClose={() => { if (!saving) setOpenCreate(false) }}
          busy={saving}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={saving} onClick={() => setOpenCreate(false)}>
                Hủy
              </Button>
              <Button type="submit" form="cc-cabin-type-form" tone="primary" autoWidth busy={saving}>
                {saving ? 'Đang lưu…' : 'Lưu hạng phòng'}
              </Button>
            </div>
          }
        >
          <form id="cc-cabin-type-form" className={styles.formStack} onSubmit={handleCreate} noValidate>
            {formError && <Notice tone="error" title="Không thể lưu">{formError}</Notice>}
            <Field htmlFor="ct-code" label="Mã hạng phòng *" hint="Ví dụ: DELUXE, SUITE">
              <input id="ct-code" type="text" value={code} onChange={e => setCode(e.target.value)} disabled={saving} />
            </Field>
            <Field htmlFor="ct-name" label="Tên hạng phòng *">
              <input id="ct-name" type="text" value={name} onChange={e => setName(e.target.value)} disabled={saving} />
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="ct-min" label="Số khách tối thiểu *">
                <input id="ct-min" type="number" min={1} value={minOcc} onChange={e => setMinOcc(e.target.value)} disabled={saving} />
              </Field>
              <Field htmlFor="ct-max" label="Số khách tối đa *">
                <input id="ct-max" type="number" min={1} value={maxOcc} onChange={e => setMaxOcc(e.target.value)} disabled={saving} />
              </Field>
            </div>
          </form>
        </Modal>
      )}

      {canCreate && editTarget && (
        <Modal
          title={`Cập nhật hạng phòng ${editTarget.code}`}
          onClose={() => { if (!saving) setEditTarget(null) }}
          busy={saving}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={saving} onClick={() => setEditTarget(null)}>
                Hủy
              </Button>
              <Button type="submit" form="cc-cabin-type-edit-form" tone="primary" autoWidth busy={saving}>
                {saving ? 'Đang lưu…' : 'Lưu thay đổi'}
              </Button>
            </div>
          }
        >
          <form id="cc-cabin-type-edit-form" className={styles.formStack} onSubmit={handleEdit} noValidate>
            {formError && <Notice tone="error" title="Không thể lưu">{formError}</Notice>}
            <Field htmlFor="ct-edit-name" label="Tên hạng phòng *">
              <input id="ct-edit-name" type="text" value={editName} onChange={e => setEditName(e.target.value)} disabled={saving} />
            </Field>
            <Field htmlFor="ct-edit-status" label="Trạng thái *" hint={`Sức chứa cố định: ${editTarget.minOccupancy}–${editTarget.maxOccupancy} khách/phòng.`}>
              <select id="ct-edit-status" value={editStatus} onChange={e => setEditStatus(e.target.value)} disabled={saving}>
                <option value="ACTIVE">Đang áp dụng</option>
                <option value="INACTIVE">Tạm ngưng</option>
              </select>
            </Field>
          </form>
        </Modal>
      )}
    </div>
  )
}
