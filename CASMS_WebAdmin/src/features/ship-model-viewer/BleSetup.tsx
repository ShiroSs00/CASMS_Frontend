import { useCallback, useMemo, useRef, useState } from 'react'
import { ApiError, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { Badge, Button, ButtonLink, DataTable, Empty, Field, Loading, Modal, Notice, Panel, Tabs } from '@/shared/ui'
import { viewerApi } from './api'
import {
  ADVANCED_ANCHOR_FIELDS,
  bleApi,
  bleDeviceTypeLabel,
  bleStatusLabel,
  bleStatusTone,
  validateAnchor,
  type Anchor,
  type AnchorDraft,
  type DeckMapping,
  type Point,
} from './ble'
import type { Manifest } from './model'
import { ModelCanvas } from './ModelCanvas'
import styles from './Viewer.module.css'

const clock = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Ho_Chi_Minh',
  hourCycle: 'h23',
})

function formatTimestamp(value: string | null | undefined) {
  if (!value) return 'Chưa có'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Chưa có' : clock.format(date)
}

type DeckOption = { deckId: string; label: string }

function AnchorForm({
  ship,
  deckOptions,
  defaultDeckId,
  point,
  node,
  anchor,
  onClose,
  onSaved,
}: {
  ship: string
  deckOptions: DeckOption[]
  defaultDeckId: string
  point?: Point
  node?: string
  anchor?: Anchor
  onClose: () => void
  onSaved: (message: string) => void
}) {
  const access = useSessionAccess()
  const saving = useRef(false)
  const initialDraft: AnchorDraft = {
    deviceName: anchor?.deviceName ?? '',
    deviceType: anchor?.deviceType ?? 'BLE_RECEIVER',
    bleIdentifier: anchor?.identifier ?? '',
    deckId: anchor?.deckId ?? defaultDeckId,
    x: anchor?.position.x ?? point?.x ?? 0,
    y: anchor?.position.y ?? point?.y ?? 0,
    z: anchor?.position.z ?? point?.z ?? 0,
    rotationX: anchor?.rotation?.x ?? 0,
    rotationY: anchor?.rotation?.y ?? 0,
    rotationZ: anchor?.rotation?.z ?? 0,
    txPowerDbm: anchor?.txPowerDbm ?? -59,
    pathLossExponent: anchor?.pathLossExponent ?? 2.2,
    modelUnitsPerMeter: anchor?.modelUnitsPerMeter ?? 1,
    modelNodeKey: anchor?.modelNodeKey ?? node ?? '',
  }

  const [draft, setDraft] = useState<AnchorDraft>(initialDraft)
  const [baseline] = useState<AnchorDraft>(initialDraft)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const allowed = access.canDo(anchor ? 'BLE_ANCHOR_UPDATE' : 'BLE_ANCHOR_CREATE')
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline)

  const change = (key: keyof AnchorDraft, value: string | number) => {
    setDraft(prev => ({ ...prev, [key]: value }))
    setErrors(prev => {
      if (!prev[key]) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!allowed || saving.current) return
    const issues = validateAnchor(draft)
    setErrors(issues)
    if (Object.keys(issues).length) {
      if (Object.keys(issues).some(key => ADVANCED_ANCHOR_FIELDS.has(key))) {
        setAdvancedOpen(true)
      }
      requestAnimationFrame(() =>
        document.getElementById('ble-anchor-form')?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus(),
      )
      return
    }

    saving.current = true
    setBusy(true)
    setError('')
    try {
      await bleApi.save(ship, draft, anchor?.anchorId)
      onSaved(anchor ? `Đã cập nhật thiết bị ${anchor.deviceCode}.` : 'Đã thêm thiết bị định vị mới.')
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa lưu được thiết bị.')
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  return (
    <Modal
      title={anchor ? `Chỉnh sửa thiết bị — ${anchor.deviceCode}` : 'Thêm thiết bị định vị'}
      onClose={onClose}
      busy={busy}
      protectChanges={dirty}
      wide
      footer={
        <>
          <Button tone="secondary" data-overlay-dismiss disabled={busy} onClick={onClose}>
            Hủy
          </Button>
          <Button type="submit" form="ble-anchor-form" disabled={!allowed || busy} busy={busy}>
            {busy ? 'Đang lưu…' : 'Lưu thiết bị'}
          </Button>
        </>
      }
    >
      {error && <Notice title="Chưa lưu được thiết bị" tone="error">{error}</Notice>}
      <form id="ble-anchor-form" className={styles.bleForm} onSubmit={event => void save(event)} noValidate>
        <section className={styles.bleFormSection} aria-label="Thông tin thiết bị">
          <h3>Thông tin thiết bị</h3>
          <Field htmlFor="anchor-name" label="Tên thiết bị *" error={errors.deviceName}>
            <input
              id="anchor-name"
              maxLength={120}
              value={draft.deviceName}
              aria-invalid={Boolean(errors.deviceName) || undefined}
              onChange={e => change('deviceName', e.target.value)}
              required
            />
          </Field>
          <div className={styles.bleFormGrid}>
            <Field htmlFor="anchor-type" label="Loại thiết bị *" error={errors.deviceType}>
              <select
                id="anchor-type"
                value={draft.deviceType}
                disabled={Boolean(anchor)}
                aria-invalid={Boolean(errors.deviceType) || undefined}
                onChange={e => change('deviceType', e.target.value)}
              >
                <option value="BLE_RECEIVER">Bộ thu BLE</option>
                <option value="BLE_BEACON">Bộ phát BLE</option>
              </select>
            </Field>
            <Field htmlFor="anchor-id" label="Định danh BLE *" error={errors.bleIdentifier}>
              <input
                id="anchor-id"
                maxLength={150}
                value={draft.bleIdentifier}
                aria-invalid={Boolean(errors.bleIdentifier) || undefined}
                onChange={e => change('bleIdentifier', e.target.value)}
                placeholder="MAC / định danh thiết bị"
                required
              />
            </Field>
            <Field htmlFor="anchor-deck" label="Boong lắp đặt *" error={errors.deckId}>
              <select
                id="anchor-deck"
                value={draft.deckId}
                aria-invalid={Boolean(errors.deckId) || undefined}
                onChange={e => change('deckId', e.target.value)}
              >
                <option value="">Chọn boong</option>
                {deckOptions.map(opt => (
                  <option key={opt.deckId} value={opt.deckId}>{opt.label}</option>
                ))}
                {draft.deckId && !deckOptions.some(opt => opt.deckId === draft.deckId) && (
                  <option value={draft.deckId}>Chưa liên kết với mô hình</option>
                )}
              </select>
            </Field>
          </div>
        </section>

        <section className={styles.bleFormSection} aria-label="Vị trí lắp đặt">
          <h3>Vị trí lắp đặt</h3>
          <div className={styles.bleFormGrid}>
            {(['x', 'y', 'z'] as const).map(key => (
              <Field key={key} htmlFor={`anchor-${key}`} label={`Tọa độ ${key.toUpperCase()}`} error={errors[key]}>
                <input
                  id={`anchor-${key}`}
                  type="number"
                  step="any"
                  aria-invalid={Boolean(errors[key]) || undefined}
                  value={Number.isFinite(draft[key]) ? draft[key] : ''}
                  onChange={e => change(key, e.target.value === '' ? NaN : Number(e.target.value))}
                />
              </Field>
            ))}
          </div>
          <Field htmlFor="anchor-node" label="Node tham chiếu (tùy chọn)" error={errors.modelNodeKey}>
            <input
              id="anchor-node"
              maxLength={200}
              aria-invalid={Boolean(errors.modelNodeKey) || undefined}
              value={draft.modelNodeKey}
              onChange={e => change('modelNodeKey', e.target.value)}
              placeholder="Tên node trong mô hình 3D"
            />
          </Field>
        </section>

        <section className={styles.bleFormSection} aria-label="Thông số kỹ thuật nâng cao">
          <details
            open={advancedOpen}
            onToggle={event => setAdvancedOpen((event.currentTarget as HTMLDetailsElement).open)}
          >
            <summary className={styles.bleAdvancedSummary}>Thông số kỹ thuật nâng cao (góc xoay &amp; hiệu chuẩn tín hiệu)</summary>
            <div className={styles.bleFormGrid} style={{ marginTop: '12px' }}>
              {([
                ['rotationX', 'Góc xoay X'],
                ['rotationY', 'Góc xoay Y'],
                ['rotationZ', 'Góc xoay Z'],
                ['txPowerDbm', 'Tx power (dBm)'],
                ['pathLossExponent', 'Hệ số suy hao'],
                ['modelUnitsPerMeter', 'Đơn vị model / mét'],
              ] as const).map(([key, label]) => (
                <Field key={key} htmlFor={`anchor-${key}`} label={label} error={errors[key]}>
                  <input
                    id={`anchor-${key}`}
                    type="number"
                    step="any"
                    aria-invalid={Boolean(errors[key]) || undefined}
                    value={Number.isFinite(draft[key]) ? draft[key] : ''}
                    onChange={e => change(key, e.target.value === '' ? NaN : Number(e.target.value))}
                  />
                </Field>
              ))}
            </div>
          </details>
        </section>
      </form>
    </Modal>
  )
}

function AnchorInspector({
  anchor,
  deckLabel,
  busy,
  onEdit,
  onValidate,
  onInstall,
  onActivate,
  onDeactivate,
  onRetire,
  onDelete,
  onFocusIn3D,
}: {
  anchor: Anchor
  deckLabel: string
  busy: boolean
  onEdit: () => void
  onValidate: () => void
  onInstall: () => void
  onActivate: () => void
  onDeactivate: () => void
  onRetire: () => void
  onDelete: () => void
  onFocusIn3D?: () => void
}) {
  const access = useSessionAccess()
  const canUpdate = access.canDo('BLE_ANCHOR_UPDATE') && anchor.status !== 'RETIRED'
  const canValidate = access.canDo('BLE_ANCHOR_VALIDATE')
  const canInstall = access.canDo('BLE_ANCHOR_INSTALL') && !anchor.installedAt && anchor.status !== 'RETIRED'
  const canActivatePerm = access.canDo('BLE_ANCHOR_ACTIVATE') && anchor.status === 'INACTIVE'
  const canDeactivate = access.canDo('BLE_ANCHOR_DEACTIVATE') && anchor.status === 'ACTIVE'
  const canRetire = access.canDo('BLE_ANCHOR_RETIRE') && anchor.status !== 'RETIRED'
  const canDelete = access.canDo('BLE_ANCHOR_DELETE') && anchor.status === 'INACTIVE' && !anchor.installedAt

  return (
    <aside className={styles.inspector} aria-label="Chi tiết thiết bị định vị">
      <div className={styles.detailTitle}>
        <h2>{anchor.deviceName}</h2>
        <Badge label={bleStatusLabel(anchor.status)} tone={bleStatusTone(anchor.status)} />
      </div>

      <dl className={styles.facts}>
        <div>
          <dt>Mã thiết bị</dt>
          <dd>{anchor.deviceCode}</dd>
        </div>
        <div>
          <dt>Định danh BLE</dt>
          <dd>{anchor.identifier || 'Chưa cung cấp'}</dd>
        </div>
        <div>
          <dt>Loại thiết bị</dt>
          <dd>{bleDeviceTypeLabel(anchor.deviceType)}</dd>
        </div>
        <div>
          <dt>Boong lắp đặt</dt>
          <dd>{deckLabel}</dd>
        </div>
        <div>
          <dt>Tọa độ XYZ</dt>
          <dd>{`${anchor.position.x.toFixed(2)} · ${anchor.position.y.toFixed(2)} · ${anchor.position.z.toFixed(2)}`}</dd>
        </div>
        <div>
          <dt>Xác nhận lắp đặt</dt>
          <dd>
            {anchor.installedAt
              ? `Đã xác nhận (${formatTimestamp(anchor.installedAt)}${anchor.installedBy ? ` · ${anchor.installedBy}` : ''})`
              : 'Chưa xác nhận lắp đặt'}
          </dd>
        </div>
        <div>
          <dt>Hiệu chuẩn tín hiệu</dt>
          <dd>{anchor.calibrated ? 'Đã hiệu chuẩn' : 'Chưa hiệu chuẩn'}</dd>
        </div>
        <div>
          <dt>Tín hiệu gần nhất</dt>
          <dd>{formatTimestamp(anchor.lastSeenAt)}</dd>
        </div>
        <div>
          <dt>Cập nhật gần nhất</dt>
          <dd>{formatTimestamp(anchor.updatedAt)}</dd>
        </div>
      </dl>

      {canActivatePerm && !anchor.installedAt && (
        <p className={styles.inspectorHint}>
          Cần xác nhận đã lắp đặt thực tế trước khi kích hoạt thiết bị.
        </p>
      )}

      <div className={styles.anchorActions}>
        {onFocusIn3D && (
          <Button tone="secondary" size="compact" autoWidth onClick={onFocusIn3D}>
            Xem trên sơ đồ 3D
          </Button>
        )}
        {canUpdate && (
          <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={onEdit}>
            Chỉnh sửa
          </Button>
        )}
        {canValidate && (
          <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={onValidate}>
            Kiểm tra cấu hình
          </Button>
        )}
        {canInstall && (
          <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={onInstall}>
            Xác nhận đã lắp đặt
          </Button>
        )}
        {canActivatePerm && (
          <Button size="compact" autoWidth disabled={busy || !anchor.installedAt} onClick={onActivate}>
            Kích hoạt
          </Button>
        )}
        {canDeactivate && (
          <Button tone="secondary" size="compact" autoWidth disabled={busy} onClick={onDeactivate}>
            Tạm ngừng kích hoạt
          </Button>
        )}
        {canRetire && (
          <Button tone="danger" size="compact" autoWidth disabled={busy} onClick={onRetire}>
            Ngừng sử dụng vĩnh viễn
          </Button>
        )}
        {canDelete && (
          <Button tone="danger" size="compact" autoWidth disabled={busy} onClick={onDelete}>
            Xóa thiết bị
          </Button>
        )}
      </div>
    </aside>
  )
}

export function BleSetup({
  ship,
  modelId,
  defaultViewMode,
  activeModelError,
  onRetryActiveModel,
  refreshToken = 0,
}: {
  ship: string
  modelId: string | null
  defaultViewMode?: '3d' | 'list'
  activeModelError?: Error | null
  onRetryActiveModel?: () => void
  refreshToken?: number
}) {
  const access = useSessionAccess()
  const [viewMode, setViewMode] = useState<'3d' | 'list'>(() => defaultViewMode ?? (modelId ? '3d' : 'list'))
  const [revision, setRevision] = useState(0)
  const [deckId, setDeckId] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [placing, setPlacing] = useState(false)
  const [form, setForm] = useState<{ anchor?: Anchor; point?: Point; node?: string; deckId?: string } | null>(null)
  const [confirmDanger, setConfirmDanger] = useState<{ anchor: Anchor; kind: 'retire' | 'delete' } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState<{ tone: 'success' | 'info'; title: string; detail: string } | null>(null)

  // List mode filters
  const [listSearch, setListSearch] = useState('')
  const [listDeckFilter, setListDeckFilter] = useState('')
  const [listTypeFilter, setListTypeFilter] = useState('')
  const [listStatusFilter, setListStatusFilter] = useState('')
  const [listInstallFilter, setListInstallFilter] = useState<'ALL' | 'INSTALLED' | 'UNINSTALLED'>('ALL')

  const inFlight = useRef(false)
  const canReadAnchors = access.canDo('BLE_ANCHOR_READ')

  const loadAnchors = useCallback(
    (signal: AbortSignal) => (canReadAnchors ? bleApi.anchors(ship, signal) : Promise.resolve([])),
    [canReadAnchors, ship],
  )
  const anchorsQuery = useReadQuery(
    `ble-anchors:${access.userId}:${ship}:${revision}:${refreshToken}`,
    loadAnchors,
    `ble-anchors:${access.userId}:${ship}`,
  )

  const shouldLoadModelAssets = Boolean(modelId && viewMode === '3d')
  const loadManifest = useCallback(
    (signal: AbortSignal) => (shouldLoadModelAssets && modelId ? viewerApi.manifest(ship, modelId, signal) : Promise.resolve<Manifest | null>(null)),
    [shouldLoadModelAssets, ship, modelId],
  )
  const loadMappings = useCallback(
    (signal: AbortSignal) => (modelId ? bleApi.mappings(ship, modelId, signal) : Promise.resolve<DeckMapping[]>([])),
    [ship, modelId],
  )

  const manifestQuery = useReadQuery(
    `ble-manifest:${access.userId}:${ship}:${modelId ?? 'none'}:${shouldLoadModelAssets}`,
    loadManifest,
    `ble-manifest:${access.userId}:${ship}:${modelId ?? 'none'}`,
  )
  const mappingQuery = useReadQuery(
    `ble-map:${access.userId}:${ship}:${modelId ?? 'none'}:${refreshToken}`,
    loadMappings,
    `ble-map:${access.userId}:${ship}:${modelId ?? 'none'}`,
  )

  const allAnchors = useMemo(() => anchorsQuery.data ?? [], [anchorsQuery.data])
  const mappings = useMemo(() => mappingQuery.data ?? [], [mappingQuery.data])
  const manifest = manifestQuery.data ?? null

  const mappedDecks = useMemo(() => {
    if (!manifest) return []
    const modelDeckIds = new Set(mappings.map(m => m.modelDeckId))
    return manifest.decks
      .filter(d => modelDeckIds.has(d.id))
      .sort((a, b) => a.number - b.number)
  }, [manifest, mappings])

  const deckLabelByBusinessDeckId = useMemo(() => {
    const map = new Map<string, string>()
    if (manifest) {
      for (const mapping of mappings) {
        const modelDeck = manifest.decks.find(d => d.id === mapping.modelDeckId)
        if (modelDeck) {
          map.set(mapping.deckId, `Boong ${modelDeck.number} · ${modelDeck.name}`)
        }
      }
    }
    return map
  }, [manifest, mappings])

  const mappedBusinessDeckIds = useMemo(() => new Set(mappings.map(m => m.deckId)), [mappings])

  const deckOptions: DeckOption[] = useMemo(() => {
    if (mappedDecks.length > 0) {
      return mappedDecks.flatMap(d => {
        const m = mappings.find(item => item.modelDeckId === d.id)
        return m ? [{ deckId: m.deckId, label: `Boong ${d.number} · ${d.name}` }] : []
      })
    }
    return mappings.map((m, idx) => ({ deckId: m.deckId, label: `Boong #${idx + 1}` }))
  }, [mappedDecks, mappings])

  const currentModelDeck = mappedDecks.find(d => d.id === deckId) ?? mappedDecks[0]
  const currentBusinessDeckId = mappings.find(m => m.modelDeckId === currentModelDeck?.id)?.deckId ?? ''

  const visible3DAnchors = useMemo(
    () => (currentBusinessDeckId ? allAnchors.filter(a => a.deckId === currentBusinessDeckId) : []),
    [allAnchors, currentBusinessDeckId],
  )
  const sceneMarkers = useMemo(
    () => visible3DAnchors.map(a => ({
      id: a.anchorId,
      label: a.deviceName,
      position: a.position,
      color: selectedId === a.anchorId ? '#e6a325' : a.status === 'ACTIVE' ? '#0d8e8a' : '#8494a5',
    })),
    [visible3DAnchors, selectedId],
  )
  const noopPick = useCallback(() => {}, [])
  const unmappedAnchorsCount = useMemo(
    () => (modelId && !mappingQuery.loading && !mappingQuery.error ? allAnchors.filter(a => !mappedBusinessDeckIds.has(a.deckId)).length : 0),
    [modelId, mappingQuery.loading, mappingQuery.error, allAnchors, mappedBusinessDeckIds],
  )

  const selectedAnchor = useMemo(() => allAnchors.find(a => a.anchorId === selectedId) ?? null, [allAnchors, selectedId])

  const filteredListAnchors = useMemo(() => {
    const kw = listSearch.trim().toLowerCase()
    return allAnchors.filter(anchor => {
      if (listDeckFilter === '__UNMAPPED__' && mappedBusinessDeckIds.has(anchor.deckId)) return false
      if (listDeckFilter && listDeckFilter !== '__UNMAPPED__' && anchor.deckId !== listDeckFilter) return false
      if (listTypeFilter && anchor.deviceType !== listTypeFilter) return false
      if (listStatusFilter && anchor.status !== listStatusFilter) return false
      if (listInstallFilter === 'INSTALLED' && !anchor.installedAt) return false
      if (listInstallFilter === 'UNINSTALLED' && Boolean(anchor.installedAt)) return false
      if (!kw) return true
      const haystack = `${anchor.deviceName} ${anchor.deviceCode} ${anchor.identifier ?? ''}`.toLowerCase()
      return haystack.includes(kw)
    })
  }, [allAnchors, listSearch, listDeckFilter, listTypeFilter, listStatusFilter, listInstallFilter, mappedBusinessDeckIds])

  const metricsReady = !anchorsQuery.loading && !anchorsQuery.error && Boolean(anchorsQuery.data)
  const totalCount = metricsReady ? allAnchors.length : null
  const activeCount = metricsReady ? allAnchors.filter(a => a.status === 'ACTIVE').length : null
  const uninstalledCount = metricsReady ? allAnchors.filter(a => !a.installedAt && a.status !== 'RETIRED').length : null

  const refreshAnchors = (noticeTitle: string, noticeDetail: string, tone: 'success' | 'info' = 'success') => {
    setRevision(n => n + 1)
    setMessage({ tone, title: noticeTitle, detail: noticeDetail })
    setError('')
  }

  async function runValidate(anchor: Anchor) {
    if (inFlight.current || !access.canDo('BLE_ANCHOR_VALIDATE')) return
    inFlight.current = true
    setBusy(true)
    setError('')
    setMessage(null)
    try {
      await bleApi.validate(ship, anchor.anchorId)
      setMessage({
        tone: 'success',
        title: 'Cấu hình hợp lệ',
        detail: `Thiết bị ${anchor.deviceCode} (${anchor.deviceName}) đạt toàn bộ kiểm tra cấu hình định vị.`,
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Cấu hình thiết bị chưa đạt yêu cầu.')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  async function runLifecycleAction(
    anchor: Anchor,
    operation: 'installation-confirmation' | 'activate' | 'deactivate',
    permission: string,
    successDetail: string,
  ) {
    if (inFlight.current || !access.canDo(permission)) return
    inFlight.current = true
    setBusy(true)
    setError('')
    setMessage(null)
    try {
      await bleApi.action(ship, anchor.anchorId, operation)
      refreshAnchors('Đã cập nhật trạng thái thiết bị', successDetail)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa thực hiện được thao tác.')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  async function confirmDestructive() {
    if (!confirmDanger || inFlight.current) return
    const { anchor, kind } = confirmDanger
    const perm = kind === 'retire' ? 'BLE_ANCHOR_RETIRE' : 'BLE_ANCHOR_DELETE'
    if (!access.canDo(perm)) return
    inFlight.current = true
    setBusy(true)
    setError('')
    setMessage(null)
    try {
      if (kind === 'retire') {
        await bleApi.action(ship, anchor.anchorId, 'retire')
        setConfirmDanger(null)
        refreshAnchors('Đã ngừng sử dụng vĩnh viễn', `Thiết bị ${anchor.deviceCode} đã chuyển sang trạng thái Ngừng sử dụng.`)
      } else {
        await bleApi.remove(ship, anchor.anchorId)
        setSelectedId('')
        setConfirmDanger(null)
        refreshAnchors('Đã xóa thiết bị', `Đã xóa thiết bị ${anchor.deviceCode} khỏi danh sách.`)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa thực hiện được thao tác.')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  function deckLabelFor(anchor: Anchor): string {
    const known = deckLabelByBusinessDeckId.get(anchor.deckId)
    if (known) return known
    if (!modelId) return 'Chưa có mô hình 3D đang áp dụng'
    if (mappingQuery.loading) return 'Đang kiểm tra liên kết…'
    return mappedBusinessDeckIds.has(anchor.deckId) ? 'Đã liên kết với mô hình' : 'Chưa liên kết với mô hình'
  }

  function focusAnchorIn3D(anchor: Anchor) {
    const match = mappings.find(m => m.deckId === anchor.deckId)
    if (match) {
      setDeckId(match.modelDeckId)
      setSelectedId(anchor.anchorId)
      setViewMode('3d')
    }
  }

  if (!canReadAnchors) {
    return (
      <Notice title="Chưa có quyền xem cấu hình thiết bị định vị" tone="warning">
        Tài khoản hiện tại chưa được cấp quyền xem thiết bị BLE của tàu.
      </Notice>
    )
  }

  const listHasFilters = Boolean(
    listSearch.trim() || listDeckFilter || listTypeFilter || listStatusFilter || listInstallFilter !== 'ALL',
  )

  return (
    <div className={styles.page}>
      <section className={styles.bleMetrics} aria-label="Tổng quan thiết bị định vị của tàu">
        <div className={styles.bleMetricCard}>
          <span className={styles.bleMetricLabel}>Tổng thiết bị</span>
          <strong className={styles.bleMetricValue}>{totalCount === null ? '—' : totalCount}</strong>
        </div>
        <div className={styles.bleMetricCard}>
          <span className={styles.bleMetricLabel}>Đã kích hoạt</span>
          <strong className={styles.bleMetricValue}>{activeCount === null ? '—' : activeCount}</strong>
        </div>
        <div className={styles.bleMetricCard}>
          <span className={styles.bleMetricLabel}>Chưa lắp đặt</span>
          <strong className={styles.bleMetricValue}>{uninstalledCount === null ? '—' : uninstalledCount}</strong>
        </div>
      </section>

      {message && (
        <Notice title={message.title} tone={message.tone}>
          {message.detail}
        </Notice>
      )}
      {error && (
        <Notice title="Chưa hoàn tất thao tác" tone="error">
          {error}
        </Notice>
      )}
      {anchorsQuery.error && (
        <Notice title="Chưa tải được danh sách thiết bị định vị" tone="error">
          <p>{anchorsQuery.error.message}</p>
          <Button tone="secondary" size="compact" autoWidth onClick={anchorsQuery.retry}>
            Thử lại
          </Button>
        </Notice>
      )}

      <Tabs
        id="ble-workspace-mode"
        label="Chế độ làm việc thiết bị định vị"
        value={viewMode}
        items={[
          { key: '3d', label: 'Bố trí 3D' },
          { key: 'list', label: metricsReady ? `Danh sách thiết bị (${allAnchors.length})` : 'Danh sách thiết bị' },
        ]}
        onChange={key => {
          setPlacing(false)
          setViewMode(key as '3d' | 'list')
        }}
      />

      {viewMode === '3d' ? (
        <div className={styles.page}>
          {activeModelError ? (
            <Notice title="Chưa xác minh được mô hình 3D đang áp dụng" tone="error">
              <p>{activeModelError instanceof ApiError ? activeModelError.message : 'Lỗi kết nối khi tải mô hình đang áp dụng của tàu.'}</p>
              {onRetryActiveModel && (
                <Button tone="secondary" size="compact" autoWidth onClick={onRetryActiveModel}>
                  Thử lại
                </Button>
              )}
            </Notice>
          ) : !modelId ? (
            <Panel>
              <Empty title="Tàu chưa có mô hình 3D đang áp dụng">
                <p>
                  Tàu này chưa có mô hình 3D đang hoạt động để bố trí trực quan. Bạn vẫn có thể xem và quản lý thiết bị hiện có ở tab Danh sách thiết bị.
                </p>
                <div className={styles.blePaginationControls}>
                  <Button size="compact" autoWidth onClick={() => setViewMode('list')}>
                    Mở Danh sách thiết bị
                  </Button>
                  <ButtonLink to={`${window.location.pathname.startsWith('/admin/') ? '/admin' : '/ship-management'}/ships/${encodeURIComponent(ship)}?tab=structure`} tone="secondary" size="compact" autoWidth>
                    Xem cấu trúc boong tàu
                  </ButtonLink>
                </div>
              </Empty>
            </Panel>
          ) : (
            <>
              {mappingQuery.error && (
                <Notice title="Chưa tải được ánh xạ boong" tone="error">
                  <p>{mappingQuery.error.message}</p>
                  <Button tone="secondary" size="compact" autoWidth onClick={mappingQuery.retry}>
                    Thử lại
                  </Button>
                </Notice>
              )}
              {manifestQuery.error && (
                <Notice title="Chưa tải được sơ đồ 3D của tàu" tone="error">
                  <p>{manifestQuery.error.message}</p>
                  <Button tone="secondary" size="compact" autoWidth onClick={manifestQuery.retry}>
                    Thử lại
                  </Button>
                </Notice>
              )}
              {unmappedAnchorsCount > 0 && (
                <Notice title={`Có ${unmappedAnchorsCount} thiết bị chưa liên kết với mô hình 3D hiện tại`} tone="info">
                  <p>Các thiết bị này vẫn được giữ nguyên trong hệ thống và hiển thị đầy đủ tại tab Danh sách thiết bị.</p>
                  <Button tone="secondary" size="compact" autoWidth onClick={() => { setListDeckFilter('__UNMAPPED__'); setViewMode('list') }}>
                    Xem thiết bị chưa liên kết
                  </Button>
                </Notice>
              )}
              {manifestQuery.loading && !manifest ? (
                <Loading label="Đang tải sơ đồ 3D của tàu…" />
              ) : manifest && (
                <>
                  <div className={styles.bleToolbar}>
                    <Field htmlFor="ble-deck" label="Chọn boong">
                      <select
                        id="ble-deck"
                        value={currentModelDeck?.id ?? ''}
                        disabled={!mappedDecks.length}
                        onChange={e => {
                          setDeckId(e.target.value)
                          setSelectedId('')
                          setPlacing(false)
                        }}
                      >
                        {!mappedDecks.length && (
                          <option value="">
                            {mappingQuery.loading ? 'Đang tải ánh xạ boong…' : 'Chưa có boong nào được ánh xạ với mô hình'}
                          </option>
                        )}
                        {mappedDecks.map(d => (
                          <option key={d.id} value={d.id}>
                            Boong {d.number} · {d.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                    {access.canDo('BLE_ANCHOR_CREATE') && (
                      <Button
                        disabled={!currentBusinessDeckId || busy}
                        tone={placing ? 'secondary' : 'primary'}
                        autoWidth
                        onClick={() => setPlacing(prev => !prev)}
                      >
                        {placing ? 'Hủy chế độ đặt thiết bị' : 'Đặt thiết bị trên sơ đồ'}
                      </Button>
                    )}
                  </div>

                  {placing && (
                    <Notice title="Đang ở chế độ đặt thiết bị" tone="info">
                      Nhấp trực tiếp lên bề mặt boong 3D để chọn tọa độ lắp đặt thiết bị mới.
                    </Notice>
                  )}

                  <div className={styles.bleWorkspace}>
                    <aside className={styles.inspector} aria-label="Danh sách thiết bị trên boong">
                      <div className={styles.panelLabel}>
                        <h2>Thiết bị trên boong</h2>
                        {metricsReady && currentBusinessDeckId && <span>{visible3DAnchors.length}</span>}
                      </div>
                      <div className={styles.bleDeviceListScroll}>
                        {anchorsQuery.loading && !anchorsQuery.data && <p role="status">Đang tải thiết bị…</p>}
                        {metricsReady && currentBusinessDeckId && visible3DAnchors.length === 0 && (
                          <p className={styles.note}>Boong này chưa có thiết bị định vị.</p>
                        )}
                        {visible3DAnchors.map(anchor => (
                          <button
                            key={anchor.anchorId}
                            type="button"
                            className={styles.anchorItem}
                            aria-pressed={selectedId === anchor.anchorId}
                            onClick={() => setSelectedId(anchor.anchorId)}
                          >
                            <strong>{anchor.deviceName}</strong>
                            <small>{anchor.deviceCode} · {bleStatusLabel(anchor.status)}</small>
                          </button>
                        ))}
                      </div>
                    </aside>

                    <div className={styles.sceneColumn}>
                      {currentModelDeck ? (
                        <ModelCanvas
                          key={`${ship}:${modelId}:${currentModelDeck.asset}`}
                          ship={ship}
                          model={modelId}
                          file={currentModelDeck.asset}
                          selected=""
                          onPick={noopPick}
                          markers={sceneMarkers}
                          focusedMarker={selectedId}
                          placing={placing}
                          onMarker={setSelectedId}
                          onPlace={(point, node) => {
                            if (!currentBusinessDeckId || !access.canDo('BLE_ANCHOR_CREATE')) return
                            setPlacing(false)
                            setForm({ point, node, deckId: currentBusinessDeckId })
                          }}
                        />
                      ) : (
                        <Empty title="Chưa có boong nào được ánh xạ với mô hình 3D" />
                      )}
                    </div>

                    {selectedAnchor && (
                      <AnchorInspector
                        anchor={selectedAnchor}
                        deckLabel={deckLabelFor(selectedAnchor)}
                        busy={busy}
                        onEdit={() => setForm({ anchor: selectedAnchor })}
                        onValidate={() => void runValidate(selectedAnchor)}
                        onInstall={() => void runLifecycleAction(selectedAnchor, 'installation-confirmation', 'BLE_ANCHOR_INSTALL', `Đã xác nhận lắp đặt thực tế cho ${selectedAnchor.deviceCode}.`)}
                        onActivate={() => void runLifecycleAction(selectedAnchor, 'activate', 'BLE_ANCHOR_ACTIVATE', `Đã kích hoạt thiết bị ${selectedAnchor.deviceCode}.`)}
                        onDeactivate={() => void runLifecycleAction(selectedAnchor, 'deactivate', 'BLE_ANCHOR_DEACTIVATE', `Đã tạm ngừng kích hoạt thiết bị ${selectedAnchor.deviceCode}.`)}
                        onRetire={() => setConfirmDanger({ anchor: selectedAnchor, kind: 'retire' })}
                        onDelete={() => setConfirmDanger({ anchor: selectedAnchor, kind: 'delete' })}
                      />
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      ) : (
        <div className={styles.bleListWorkspace} data-has-selection={Boolean(selectedAnchor)}>
          <Panel title="Danh sách thiết bị định vị">
            <div className={styles.page}>
              <div className={styles.bleFilterRow}>
                <Field htmlFor="ble-list-search" label="Tìm thiết bị">
                  <input
                    id="ble-list-search"
                    type="search"
                    placeholder="Tên, mã thiết bị hoặc định danh BLE…"
                    value={listSearch}
                    onChange={e => setListSearch(e.target.value)}
                  />
                </Field>
                <Field htmlFor="ble-list-deck" label="Boong">
                  <select id="ble-list-deck" value={listDeckFilter} onChange={e => setListDeckFilter(e.target.value)}>
                    <option value="">Tất cả boong</option>
                    {deckOptions.map(opt => (
                      <option key={opt.deckId} value={opt.deckId}>{opt.label}</option>
                    ))}
                    <option value="__UNMAPPED__">Chưa liên kết với mô hình</option>
                  </select>
                </Field>
                <Field htmlFor="ble-list-type" label="Loại thiết bị">
                  <select id="ble-list-type" value={listTypeFilter} onChange={e => setListTypeFilter(e.target.value)}>
                    <option value="">Tất cả loại</option>
                    <option value="BLE_RECEIVER">Bộ thu BLE</option>
                    <option value="BLE_BEACON">Bộ phát BLE</option>
                  </select>
                </Field>
                <Field htmlFor="ble-list-status" label="Trạng thái">
                  <select id="ble-list-status" value={listStatusFilter} onChange={e => setListStatusFilter(e.target.value)}>
                    <option value="">Tất cả trạng thái</option>
                    <option value="ACTIVE">Đang kích hoạt</option>
                    <option value="INACTIVE">Chưa kích hoạt</option>
                    <option value="RETIRED">Ngừng sử dụng</option>
                  </select>
                </Field>
                <Field htmlFor="ble-list-install" label="Lắp đặt">
                  <select
                    id="ble-list-install"
                    value={listInstallFilter}
                    onChange={e => setListInstallFilter(e.target.value as 'ALL' | 'INSTALLED' | 'UNINSTALLED')}
                  >
                    <option value="ALL">Tất cả</option>
                    <option value="INSTALLED">Đã xác nhận lắp đặt</option>
                    <option value="UNINSTALLED">Chưa lắp đặt</option>
                  </select>
                </Field>
              </div>

              <div className={styles.blePaginationBar}>
                <span className={styles.note} role="status" style={{ padding: 0 }}>
                  {metricsReady ? `Hiển thị ${filteredListAnchors.length} / ${allAnchors.length} thiết bị` : 'Đang đồng bộ danh sách…'}
                </span>
                <div className={styles.blePaginationControls}>
                  {listHasFilters && (
                    <Button
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setListSearch('')
                        setListDeckFilter('')
                        setListTypeFilter('')
                        setListStatusFilter('')
                        setListInstallFilter('ALL')
                      }}
                    >
                      Xóa bộ lọc
                    </Button>
                  )}
                  {access.canDo('BLE_ANCHOR_CREATE') && deckOptions.length > 0 && (
                    <Button
                      size="compact"
                      autoWidth
                      disabled={busy}
                      onClick={() => setForm({ deckId: deckOptions[0].deckId })}
                    >
                      Thêm thiết bị
                    </Button>
                  )}
                </div>
              </div>

              {anchorsQuery.loading && !anchorsQuery.data ? (
                <Loading label="Đang tải danh sách thiết bị…" />
              ) : filteredListAnchors.length === 0 ? (
                <Empty title={listHasFilters ? 'Không tìm thấy thiết bị khớp bộ lọc' : 'Tàu chưa có thiết bị định vị nào'}>
                  {listHasFilters && (
                    <Button
                      tone="secondary"
                      size="compact"
                      autoWidth
                      onClick={() => {
                        setListSearch('')
                        setListDeckFilter('')
                        setListTypeFilter('')
                        setListStatusFilter('')
                        setListInstallFilter('ALL')
                      }}
                    >
                      Xóa bộ lọc
                    </Button>
                  )}
                </Empty>
              ) : (
                <DataTable
                  label="Danh sách thiết bị định vị trên tàu"
                  headers={['Thiết bị', 'Loại & định danh BLE', 'Boong / Liên kết', 'Lắp đặt', 'Trạng thái', 'Thao tác']}
                >
                  {filteredListAnchors.map(anchor => (
                    <tr key={anchor.anchorId}>
                      <td>
                        <strong>{anchor.deviceName}</strong>
                        <span className={styles.shipTypeHint}>{anchor.deviceCode}</span>
                      </td>
                      <td>
                        <span>{bleDeviceTypeLabel(anchor.deviceType)}</span>
                        <span className={styles.shipTypeHint}>{anchor.identifier || 'Chưa có định danh'}</span>
                      </td>
                      <td>
                        {mappedBusinessDeckIds.has(anchor.deckId) ? (
                          <span>{deckLabelFor(anchor)}</span>
                        ) : (
                          <Badge label="Chưa liên kết với mô hình" tone="neutral" />
                        )}
                      </td>
                      <td>
                        <Badge
                          label={anchor.installedAt ? 'Đã xác nhận' : 'Chưa lắp đặt'}
                          tone={anchor.installedAt ? 'success' : 'warning'}
                        />
                      </td>
                      <td>
                        <Badge label={bleStatusLabel(anchor.status)} tone={bleStatusTone(anchor.status)} />
                      </td>
                      <td>
                        <Button
                          tone={selectedId === anchor.anchorId ? 'primary' : 'secondary'}
                          size="compact"
                          autoWidth
                          onClick={() => setSelectedId(anchor.anchorId)}
                        >
                          {selectedId === anchor.anchorId ? 'Đang chọn' : 'Chi tiết'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </DataTable>
              )}
            </div>
          </Panel>

          {selectedAnchor && (
            <AnchorInspector
              anchor={selectedAnchor}
              deckLabel={deckLabelFor(selectedAnchor)}
              busy={busy}
              onEdit={() => setForm({ anchor: selectedAnchor })}
              onValidate={() => void runValidate(selectedAnchor)}
              onInstall={() => void runLifecycleAction(selectedAnchor, 'installation-confirmation', 'BLE_ANCHOR_INSTALL', `Đã xác nhận lắp đặt thực tế cho ${selectedAnchor.deviceCode}.`)}
              onActivate={() => void runLifecycleAction(selectedAnchor, 'activate', 'BLE_ANCHOR_ACTIVATE', `Đã kích hoạt thiết bị ${selectedAnchor.deviceCode}.`)}
              onDeactivate={() => void runLifecycleAction(selectedAnchor, 'deactivate', 'BLE_ANCHOR_DEACTIVATE', `Đã tạm ngừng kích hoạt thiết bị ${selectedAnchor.deviceCode}.`)}
              onRetire={() => setConfirmDanger({ anchor: selectedAnchor, kind: 'retire' })}
              onDelete={() => setConfirmDanger({ anchor: selectedAnchor, kind: 'delete' })}
              onFocusIn3D={
                modelId && mappedBusinessDeckIds.has(selectedAnchor.deckId)
                  ? () => focusAnchorIn3D(selectedAnchor)
                  : undefined
              }
            />
          )}
        </div>
      )}

      {form && (
        <AnchorForm
          ship={ship}
          deckOptions={deckOptions}
          defaultDeckId={form.deckId ?? currentBusinessDeckId ?? deckOptions[0]?.deckId ?? ''}
          point={form.point}
          node={form.node}
          anchor={form.anchor}
          onClose={() => setForm(null)}
          onSaved={detail => refreshAnchors('Đã lưu thiết bị', detail)}
        />
      )}

      {confirmDanger && (
        <Modal
          title={confirmDanger.kind === 'retire' ? 'Ngừng sử dụng vĩnh viễn thiết bị?' : 'Xóa thiết bị định vị?'}
          description={`${confirmDanger.anchor.deviceCode} · ${confirmDanger.anchor.deviceName}`}
          busy={busy}
          onClose={() => { if (!busy) setConfirmDanger(null) }}
          footer={
            <>
              <Button tone="secondary" data-overlay-dismiss disabled={busy} onClick={() => setConfirmDanger(null)}>
                Hủy
              </Button>
              <Button tone="danger" busy={busy} onClick={() => void confirmDestructive()}>
                {confirmDanger.kind === 'retire' ? 'Xác nhận ngừng sử dụng' : 'Xác nhận xóa'}
              </Button>
            </>
          }
        >
          <p>
            {confirmDanger.kind === 'retire'
              ? 'Thao tác này có tính vĩnh viễn. Thiết bị sau khi ngừng sử dụng sẽ không thể kích hoạt lại hoặc chỉnh sửa.'
              : 'Chỉ xóa được thiết bị ở trạng thái Chưa kích hoạt và chưa xác nhận lắp đặt thực tế.'}
          </p>
          {error && <Notice title="Chưa thể thực hiện" tone="error">{error}</Notice>}
        </Modal>
      )}
    </div>
  )
}
