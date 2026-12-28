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

const CABIN_TYPE_PRESETS: readonly {
  readonly code: string
  readonly name: string
  readonly min: string
  readonly max: string
  readonly note: string
}[] = [
  { code: 'INTERIOR', name: 'Interior', min: '1', max: '2', note: 'Phòng tiêu chuẩn không cửa sổ hướng biển' },
  { code: 'OCEAN_VIEW', name: 'Ocean View', min: '1', max: '2', note: 'Phòng có cửa sổ / khung kính hướng biển' },
  { code: 'BALCONY', name: 'Balcony', min: '1', max: '2', note: 'Phòng có ban công riêng ngắm biển' },
  { code: 'DELUXE', name: 'Deluxe', min: '1', max: '2', note: 'Phòng hạng trung cao cấp hướng biển' },
  { code: 'FAMILY_TWIN', name: 'Family Twin', min: '2', max: '4', note: 'Phòng gia đình 2 giường hoặc sức chứa mở rộng' },
  { code: 'SUITE', name: 'Suite', min: '1', max: '2', note: 'Phòng hạng sang diện tích lớn, tiện nghi cao cấp' },
  { code: 'JUNIOR_SUITE', name: 'Junior Suite', min: '1', max: '2', note: 'Phòng Suite tiêu chuẩn rộng rãi' },
  { code: 'GRAND_SUITE', name: 'Grand Suite', min: '1', max: '4', note: 'Phòng Suite cỡ lớn có khu tiếp khách riêng' },
]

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
  const [codePreset, setCodePreset] = useState('')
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
    const trimmedCode = code.trim()
    const trimmedName = name.trim()
    if (!trimmedCode || trimmedCode.length > 50 || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,49}$/.test(trimmedCode)) {
      setFormError('Mã hạng phòng gồm chữ, số, dấu gạch dưới hoặc gạch ngang (tối đa 50 ký tự).')
      return
    }
    if (!trimmedName || trimmedName.length > 120) {
      setFormError('Tên hạng phòng là bắt buộc và không vượt quá 120 ký tự.')
      return
    }
    if (!minValid || !maxValid || !Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min < 1 || max > 50 || max < min) {
      setFormError('Số khách tối thiểu/tối đa phải là số nguyên từ 1 đến 50 (tối đa ≥ tối thiểu).')
      return
    }
    setSaving(true)
    setFormError(null)
    try {
      const created = await createCabinType({ code, name, minOccupancy: min, maxOccupancy: max })
      setFeedback(`Đã tạo hạng phòng ${created.name} (${created.code}).`)
      setOpenCreate(false)
      setCodePreset('')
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
    const trimmedEditName = editName.trim()
    if (!trimmedEditName || trimmedEditName.length > 120) {
      setFormError('Vui lòng nhập tên hạng phòng hợp lệ (tối đa 120 ký tự).')
      return
    }
    if (trimmedEditName === editTarget.name && editStatus === editTarget.status) {
      setEditTarget(null)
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
            <Button type="button" tone="primary" autoWidth onClick={() => { setFeedback(null); setFormError(null); setCodePreset(''); setCode(''); setName(''); setMinOcc('1'); setMaxOcc('2'); setOpenCreate(true) }}>
              Thêm hạng phòng
            </Button>
          ) : undefined
        }
      />

      {feedback && <Notice tone="success" title="Đã cập nhật danh mục">{feedback}</Notice>}

      <Panel title="Các hạng phòng hiện có">
        {error && (
          <Notice tone="error" title="Không thể tải danh mục hạng phòng">
            <div>{error}</div>
            <div className={styles.actionRow} style={{ marginTop: '8px' }}>
              <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => setReloadTick(t => t + 1)}>
                Tải lại
              </Button>
            </div>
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
                    label={ct.status === 'ACTIVE' ? 'Đang áp dụng' : ct.status === 'INACTIVE' ? 'Tạm ngưng' : 'Chưa xác định'}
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
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={saving} onClick={() => setOpenCreate(false)}>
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
            <Field
              htmlFor="ct-code-preset"
              label="Mã hạng phòng *"
              hint={
                CABIN_TYPE_PRESETS.find(p => p.code === codePreset)?.note
                  ?? 'Chọn nhanh mã hạng phòng tiêu chuẩn từ danh sách hoặc chọn "Tự nhập mã khác".'
              }
            >
              <select
                id="ct-code-preset"
                value={codePreset}
                disabled={saving}
                onChange={e => {
                  const val = e.target.value
                  setCodePreset(val)
                  setFormError(null)
                  const matched = CABIN_TYPE_PRESETS.find(p => p.code === val)
                  if (matched) {
                    setCode(matched.code)
                    setName(matched.name)
                    setMinOcc(matched.min)
                    setMaxOcc(matched.max)
                  } else if (val === 'CUSTOM') {
                    setCode('')
                  } else {
                    setCode('')
                  }
                }}
              >
                <option value="">Chọn mã hạng phòng…</option>
                {CABIN_TYPE_PRESETS.map(preset => (
                  <option key={preset.code} value={preset.code}>
                    {preset.code} — {preset.name}
                  </option>
                ))}
                <option value="CUSTOM">Khác (tự nhập mã hạng phòng…)</option>
              </select>
            </Field>
            {codePreset === 'CUSTOM' && (
              <Field htmlFor="ct-code" label="Nhập mã hạng phòng tùy chỉnh *" hint="Ví dụ: ROYAL_SUITE, PENTHOUSE">
                <input
                  id="ct-code"
                  type="text"
                  value={code}
                  onChange={e => setCode(e.target.value.toUpperCase())}
                  disabled={saving}
                  placeholder="Ví dụ: ROYAL_SUITE"
                />
              </Field>
            )}
            <Field htmlFor="ct-name" label="Tên hạng phòng *" hint="Tự điền theo mã đã chọn; bạn có thể chỉnh lại tên hiển thị theo đội tàu.">
              <input id="ct-name" type="text" list="cc-cabin-type-name-options" value={name} onChange={e => setName(e.target.value)} disabled={saving} />
              <datalist id="cc-cabin-type-name-options">
                {CABIN_TYPE_PRESETS.map(preset => (
                  <option key={preset.code} value={preset.name}>{preset.note}</option>
                ))}
              </datalist>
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
              <Button type="button" tone="secondary" autoWidth data-overlay-dismiss disabled={saving} onClick={() => setEditTarget(null)}>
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
            <Field htmlFor="ct-edit-name" label="Tên hạng phòng *" hint="Có thể chọn nhanh từ danh sách gợi ý hoặc giữ tên riêng của đội tàu.">
              <input id="ct-edit-name" type="text" list="cc-cabin-type-edit-options" value={editName} onChange={e => setEditName(e.target.value)} disabled={saving} />
              <datalist id="cc-cabin-type-edit-options">
                {CABIN_TYPE_PRESETS.map(preset => (
                  <option key={preset.code} value={preset.name}>{preset.note}</option>
                ))}
              </datalist>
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
