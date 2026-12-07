import { useCallback, useId, useRef, useState } from 'react'
import { ApiError, apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { businessErrorMessage } from '@/shared/api/business-errors'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel, RecordFacts } from '@/shared/ui'
import {
  serviceBundleApi,
  type BundleComponentKind,
  type BundleInput,
  type BundleStatus,
  type BundleView,
  type BundleVoucherType,
} from '../api/service-bundle-api'
import { decodeActivities, type ScopedActivity } from '../api/scoped-activity'
import { formatMoney } from '../model/crm-v3-economics'
import {
  buildBundleInput,
  bundleComponentIdentityKey,
  bundleErrorMessages,
  bundleMatchesInput,
  bundlePriceProvenanceLabel,
  bundleQuotaSummary,
  bundleStatusLabels,
  bundleStatusTones,
  bundleToDraft,
  diffBundleDraftVsServer,
  emptyBundleDraft,
  formatBundleVoucherSummary,
  plannedRequiredUnits,
  validateBundleDraft,
  voucherTypeLabels,
  type BundleDraft,
} from '../model/service-bundle'
import styles from './CrmV3.module.css'

type ServingWindowOption = {
  id: string
  serviceId?: string
  name: string
  cruiseStopId?: string | null
  operationalWindowId?: string | null
  status?: string | null
  unitCode?: string | null
}

type PendingBundleMutation =
  | {
      kind: 'CREATE'
      payload: BundleInput
      draft: BundleDraft
      beforeIds: string[]
      unresolved: boolean
      message: string
    }
  | {
      kind: 'UPDATE'
      packageId: string
      payload: BundleInput
      draft: BundleDraft
      before: BundleView
      unresolved: boolean
      message: string
    }

function bundleErrorText(cause: unknown): string {
  if (cause instanceof ApiError) {
    return bundleErrorMessages[cause.code ?? ''] ?? businessErrorMessage(cause.code, cause.message)
  }
  return cause instanceof Error ? cause.message : 'Chưa hoàn tất thao tác gói dịch vụ.'
}

export function AsmServiceBundles({
  cruiseId,
  readOnly,
  writeMode = 'READ_ONLY',
  onChanged,
}: {
  cruiseId: string
  readOnly: boolean
  writeMode?: 'PREPARATION' | 'POST_APPROVAL' | 'READ_ONLY'
  onChanged?: () => void
}) {
  const access = useSessionAccess()
  const scopeKey = `${access.userId ?? 'anon'}:${cruiseId}`
  return (
    <AsmServiceBundlesInner
      key={scopeKey}
      scopeKey={scopeKey}
      cruiseId={cruiseId}
      readOnly={readOnly}
      writeMode={writeMode}
      onChanged={onChanged}
    />
  )
}

function AsmServiceBundlesInner({
  scopeKey,
  cruiseId,
  readOnly,
  writeMode,
  onChanged,
}: {
  scopeKey: string
  cruiseId: string
  readOnly: boolean
  writeMode: 'PREPARATION' | 'POST_APPROVAL' | 'READ_ONLY'
  onChanged?: () => void
}) {
  const queryKey = `service-bundles:${scopeKey}`
  const bundles = useReadQuery(
    queryKey,
    useCallback(signal => serviceBundleApi.list(cruiseId, signal), [cruiseId]),
    queryKey,
  )
  const [editor, setEditor] = useState<{ existing: BundleView | null; draft: BundleDraft; expectedRevision: number | null } | null>(null)
  const [pendingMutation, setPendingMutation] = useState<PendingBundleMutation | null>(null)
  const [savedMessage, setSavedMessage] = useState('')
  const [staleConflict, setStaleConflict] = useState<BundleView | null>(null)
  const [submitError, setSubmitError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [pickerKind, setPickerKind] = useState<BundleComponentKind>('SERVICE')
  const [pickerOccurrenceId, setPickerOccurrenceId] = useState('')
  const [pickerQty, setPickerQty] = useState('1')
  const lock = useRef(false)
  const formId = useId()

  const loadPrograms = Boolean(editor && !readOnly && !pendingMutation)
  const activities = useReadQuery(
    `bundle-activities:${scopeKey}:${loadPrograms}`,
    useCallback(
      async signal => {
        if (!loadPrograms) return null
        return decodeActivities(
          await apiRequest<ScopedActivity[]>(`/cruise-plans/${encodeURIComponent(cruiseId)}/activities`, { signal }),
          cruiseId,
        )
      },
      [cruiseId, loadPrograms],
    ),
  )
  const servingWindows = useReadQuery(
    `bundle-services:${scopeKey}:${loadPrograms}`,
    useCallback(
      signal => (loadPrograms ? apiRequest<ServingWindowOption[]>(`/cruise-plans/${encodeURIComponent(cruiseId)}/serving-windows`, { signal }) : Promise.resolve(null)),
      [cruiseId, loadPrograms],
    ),
  )

  const servicesFresh = Boolean(servingWindows.data) && !servingWindows.loading && !servingWindows.refreshing && !servingWindows.stale && !servingWindows.error
  const activitiesFresh = Boolean(activities.data) && !activities.loading && !activities.refreshing && !activities.stale && !activities.error
  const activePickerFresh = pickerKind === 'SERVICE' ? servicesFresh : activitiesFresh

  const onboardServices = (servingWindows.data ?? []).filter(
    w => !w.cruiseStopId && !w.operationalWindowId && w.status !== 'CANCELLED' && Boolean(w.serviceId),
  )
  const onboardActivities = (activities.data ?? []).filter(a => (a as ScopedActivity & { status?: string }).status !== 'CANCELLED')

  const openCreate = () => {
    if (pendingMutation) {
      setEditor({
        existing: pendingMutation.kind === 'UPDATE' ? pendingMutation.before : null,
        draft: pendingMutation.draft,
        expectedRevision: pendingMutation.kind === 'UPDATE' ? pendingMutation.before.commercialRevision : null,
      })
      return
    }
    setSubmitError('')
    setFieldErrors({})
    setStaleConflict(null)
    setPickerKind('SERVICE')
    setPickerOccurrenceId('')
    setPickerQty('1')
    setEditor({ existing: null, draft: emptyBundleDraft(), expectedRevision: null })
  }

  const openEdit = (bundle: BundleView) => {
    if (pendingMutation) {
      setEditor({
        existing: pendingMutation.kind === 'UPDATE' ? pendingMutation.before : null,
        draft: pendingMutation.draft,
        expectedRevision: pendingMutation.kind === 'UPDATE' ? pendingMutation.before.commercialRevision : null,
      })
      return
    }
    setSubmitError('')
    setFieldErrors({})
    setStaleConflict(null)
    setPickerKind('SERVICE')
    setPickerOccurrenceId('')
    setPickerQty('1')
    setEditor({ existing: bundle, draft: bundleToDraft(bundle), expectedRevision: bundle.commercialRevision })
  }

  const updateDraft = <K extends keyof BundleDraft>(key: K, value: BundleDraft[K]) => {
    setEditor(prev => (prev ? { ...prev, draft: { ...prev.draft, [key]: value } } : null))
    setFieldErrors(prev => ({ ...prev, [key]: '' }))
  }

  const rightsLocked = Boolean(editor?.existing && editor.existing.soldOrHeldCount > 0)

  const addComponent = () => {
    if (!editor || !pickerOccurrenceId || !activePickerFresh || rightsLocked) return
    if (pickerKind === 'SERVICE') {
      const win = onboardServices.find(w => w.id === pickerOccurrenceId)
      if (!win || !win.serviceId) return
      const key = bundleComponentIdentityKey('SERVICE', win.serviceId, win.id)
      if (editor.draft.components.some(c => c.key === key)) {
        setFieldErrors(prev => ({ ...prev, components: 'Dịch vụ này đã có trong gói (không thể chọn trùng dịch vụ kể cả khác khung giờ).' }))
        return
      }
      updateDraft('components', [
        ...editor.draft.components,
        {
          key,
          kind: 'SERVICE',
          resourceId: win.serviceId,
          occurrenceId: win.id,
          label: win.name,
          quantityLimit: pickerQty.trim() || '1',
          // Never invent unitCode; keep canonical value if present, else empty (serialized as null for BE resolution).
          unitCode: win.unitCode?.trim() ?? '',
        },
      ])
    } else {
      const act = onboardActivities.find(a => a.id === pickerOccurrenceId)
      if (!act) return
      const key = bundleComponentIdentityKey('ACTIVITY', act.id, act.id)
      if (editor.draft.components.some(c => c.key === key)) {
        setFieldErrors(prev => ({ ...prev, components: 'Hoạt động này đã có trong gói.' }))
        return
      }
      updateDraft('components', [
        ...editor.draft.components,
        {
          key,
          kind: 'ACTIVITY',
          resourceId: act.id,
          occurrenceId: act.id,
          label: act.name,
          quantityLimit: pickerQty.trim() || '1',
          unitCode: '',
        },
      ])
    }
    setPickerOccurrenceId('')
    setPickerQty('1')
  }

  async function reconcilePending(intent: PendingBundleMutation) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setSubmitError('')
    try {
      if (intent.kind === 'CREATE') {
        const latestList = await serviceBundleApi.list(cruiseId)
        bundles.retry()
        const candidate = latestList.find(
          b => !intent.beforeIds.includes(b.packageId) && b.packageCode.toUpperCase() === intent.payload.packageCode.toUpperCase(),
        )
        if (candidate) {
          const detail = await serviceBundleApi.get(cruiseId, candidate.packageId)
          if (bundleMatchesInput(detail, intent.payload)) {
            setPendingMutation(null)
            setEditor(null)
            setSavedMessage(`Đã xác minh gói dịch vụ ${detail.packageCode} (phiên bản thương mại ${detail.commercialRevision}) sau đối chiếu.`)
            onChanged?.()
            return
          }
          setPendingMutation({
            ...intent,
            unresolved: true,
            message: `Tìm thấy mã gói ${detail.packageCode} trên máy chủ nhưng nội dung khác bản gửi. Không tự gửi lại POST; kiểm tra danh sách hiện hành.`,
          })
          return
        }
        setPendingMutation({
          ...intent,
          unresolved: true,
          message: 'Chưa thấy gói mới trong dữ liệu máy chủ sau lỗi không rõ kết quả. Không tự gửi lại POST để tránh tạo trùng; dùng nút đối chiếu lại.',
        })
      } else {
        const latest = await serviceBundleApi.get(cruiseId, intent.packageId)
        bundles.retry()
        if (latest.commercialRevision === intent.before.commercialRevision + 1 && bundleMatchesInput(latest, intent.payload)) {
          setPendingMutation(null)
          setEditor(null)
          setSavedMessage(`Đã xác minh cập nhật gói ${latest.packageCode} lên phiên bản thương mại ${latest.commercialRevision}.`)
          onChanged?.()
          return
        }
        if (latest.commercialRevision === intent.before.commercialRevision) {
          setPendingMutation({
            ...intent,
            unresolved: true,
            message: `Máy chủ vẫn ở phiên bản thương mại ${latest.commercialRevision} (chưa xác nhận cập nhật). Không tự gửi lại PUT; kiểm tra lại trước khi thao tác.`,
          })
          return
        }
        setPendingMutation({
          ...intent,
          unresolved: true,
          message: `Máy chủ đã chuyển sang phiên bản thương mại ${latest.commercialRevision} với nội dung khác. Không tự gửi lại PUT; kiểm tra danh sách hiện hành.`,
        })
      }
    } catch {
      setPendingMutation({
        ...intent,
        unresolved: true,
        message: 'Chưa đọc được dữ liệu đối chiếu từ máy chủ. Hệ thống không tự gửi lại yêu cầu ghi; thử đối chiếu lại.',
      })
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!editor || readOnly || lock.current || staleConflict || pendingMutation) return

    // R1-02: Re-read canonical bundle before UPDATE mutation to re-evaluate sold/held rights & revision.
    let canonicalExisting = editor.existing
    if (editor.existing) {
      lock.current = true
      setBusy(true)
      setSubmitError('')
      try {
        const fresh = await serviceBundleApi.get(cruiseId, editor.existing.packageId)
        canonicalExisting = fresh
        if (fresh.commercialRevision !== editor.expectedRevision) {
          setStaleConflict(fresh)
          setSubmitError(bundleErrorMessages.SERVICE_PACKAGE_STALE_REVISION)
          bundles.retry()
          return
        }
        if (fresh.soldOrHeldCount !== editor.existing.soldOrHeldCount) {
          setEditor(prev => (prev ? { ...prev, existing: fresh } : null))
        }
      } catch (cause) {
        setSubmitError(bundleErrorText(cause))
        return
      } finally {
        lock.current = false
        setBusy(false)
      }
    }

    const errors = validateBundleDraft(editor.draft, canonicalExisting)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return

    lock.current = true
    setBusy(true)
    setSubmitError('')
    const payload = buildBundleInput(editor.draft, editor.expectedRevision)
    const beforeIds = (bundles.data ?? []).map(b => b.packageId)

    try {
      if (canonicalExisting) {
        const updated = await serviceBundleApi.update(cruiseId, canonicalExisting.packageId, payload)
        setSavedMessage(`Đã cập nhật gói ${updated.packageCode} (phiên bản thương mại ${updated.commercialRevision}).`)
      } else {
        const created = await serviceBundleApi.create(cruiseId, payload)
        setSavedMessage(`Đã tạo gói dịch vụ ${created.packageCode} (phiên bản thương mại ${created.commercialRevision}).`)
      }
      setEditor(null)
      bundles.retry()
      onChanged?.()
    } catch (cause) {
      const uncertain = mutationOutcomeUnknown(cause) || (cause instanceof ApiError && cause.status >= 500)
      if (uncertain) {
        const intent: PendingBundleMutation = canonicalExisting
          ? {
              kind: 'UPDATE',
              packageId: canonicalExisting.packageId,
              payload,
              draft: editor.draft,
              before: canonicalExisting,
              unresolved: true,
              message: 'Chưa xác nhận được kết quả cập nhật gói từ máy chủ. Đang đối chiếu chỉ đọc…',
            }
          : {
              kind: 'CREATE',
              payload,
              draft: editor.draft,
              beforeIds,
              unresolved: true,
              message: 'Chưa xác nhận được kết quả tạo gói từ máy chủ. Đang đối chiếu chỉ đọc…',
            }
        setPendingMutation(intent)
        lock.current = false
        setBusy(false)
        await reconcilePending(intent)
        return
      }
      setSubmitError(bundleErrorText(cause))
      if (cause instanceof ApiError && cause.status === 409 && cause.code === 'SERVICE_PACKAGE_STALE_REVISION' && canonicalExisting) {
        try {
          const latest = await serviceBundleApi.get(cruiseId, canonicalExisting.packageId)
          setStaleConflict(latest)
          bundles.retry()
        } catch {
          bundles.retry()
        }
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const rows = bundles.data ?? []
  const staleDiffs = editor && staleConflict ? diffBundleDraftVsServer(editor.draft, staleConflict) : []

  return (
    <Panel
      title="Gói dịch vụ & Ưu đãi độc lập"
      subtitle="Chỉ gồm dịch vụ và hoạt động trên tàu (không gồm cabin và tour bờ). Giá gốc và giảm giá do máy chủ tính theo biểu giá của chuyến."
    >
      <div className={styles.section}>
        {savedMessage && <Notice title="Đã lưu gói dịch vụ" tone="success"><p>{savedMessage}</p></Notice>}
        {!readOnly && writeMode === 'POST_APPROVAL' && (
          <Notice title="Chế độ mở bán sau bàn giao / duyệt hồ sơ" tone="info">
            <p>Quản lý hoạt động và dịch vụ có thể kích hoạt mở bán gói sau khi Điều hành đã duyệt giá bán chính thức, mà không mở khóa chỉnh sửa chương trình chuẩn bị.</p>
          </Notice>
        )}
        {pendingMutation && (
          <Notice title="Đang có thao tác ghi gói dịch vụ chưa xác minh kết quả (chỉ đọc)" tone="warning">
            <p>{pendingMutation.message}</p>
            <p className={styles.muted}>Trạng thái này được giữ trong phiên làm việc hiện tại (không tự khôi phục sau khi tải lại toàn bộ trình duyệt) và khóa mọi thao tác ghi trùng hoặc xung đột.</p>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <Button tone="secondary" size="compact" disabled={busy} onClick={() => void reconcilePending(pendingMutation)}>
                Đối chiếu lại (chỉ đọc)
              </Button>
              {!editor && (
                <Button tone="secondary" size="compact" disabled={busy} onClick={openCreate}>
                  Mở hộp thoại đối chiếu
                </Button>
              )}
            </div>
          </Notice>
        )}
        <div className={styles.head}>
          <p className={styles.muted}>
            Ưu đãi / voucher chỉ áp dụng trên phần gói dịch vụ, không giảm giá cabin, thuế phí cảng hoặc bảo hiểm.
          </p>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button tone="secondary" size="compact" disabled={bundles.loading} onClick={bundles.retry}>Làm mới</Button>
            {!readOnly && (
              <Button size="compact" disabled={Boolean(pendingMutation)} onClick={openCreate}>Tạo gói dịch vụ</Button>
            )}
          </div>
        </div>

        {bundles.error instanceof ApiError && [401, 403].includes(bundles.error.status) ? (
          <p role="status" className={styles.muted}>Chưa có quyền đọc danh sách gói dịch vụ độc lập của chuyến.</p>
        ) : bundles.error ? (
          <Notice title="Chưa tải được danh sách gói dịch vụ" tone="error">
            <p>{bundles.error.message}</p>
            <Button tone="secondary" size="compact" onClick={bundles.retry}>Thử lại</Button>
          </Notice>
        ) : bundles.loading ? (
          <Loading label="Đang tải gói dịch vụ độc lập…" />
        ) : rows.length === 0 ? (
          <Empty title="Chưa có gói dịch vụ độc lập nào cho chuyến này" />
        ) : (
          <DataTable
            label="Danh sách gói dịch vụ độc lập"
            headers={['Gói dịch vụ', 'Thành phần & Nhu cầu dự kiến', 'Giá gốc / Giảm / Thuần', 'Ưu đãi / Voucher', 'Hạn mức bán', 'Trạng thái & Phiên bản', ...(readOnly ? [] : ['Thao tác'])]}
            numericColumns={[2, 4]}
          >
            {rows.map(bundle => {
              const quota = bundleQuotaSummary(bundle)
              return (
                <tr key={bundle.packageId}>
                  <th scope="row">
                    <strong>{bundle.packageCode}</strong> · {bundle.packageName}
                    {bundle.description && <p className={styles.muted}>{bundle.description}</p>}
                  </th>
                  <td>
                    <span>{bundle.components.length} thành phần</span>
                    {bundle.components.length > 0 && (
                      <details>
                        <summary>Chi tiết thành phần</summary>
                        <ul>
                          {bundle.components.map(c => (
                            <li key={c.componentKey}>
                              {c.kind === 'SERVICE' ? 'Dịch vụ' : 'Hoạt động'}: {c.resourceName} ({c.quantityLimit} {c.unitCode}) · {formatMoney(c.lineGrossAmount, c.currency)}
                              <div className={styles.muted}>
                                Nhu cầu dự kiến: {plannedRequiredUnits(c.quantityLimit, bundle.maxSaleQuantity)} {c.unitCode} (cam kết dự kiến, không phải sức chứa đã xác nhận)
                              </div>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </td>
                  <td>
                    <div>Gốc: {formatMoney(bundle.grossPrice, bundle.currency)}</div>
                    <div>Giảm: {formatMoney(bundle.discountAmount, bundle.currency)}</div>
                    <div><strong>Thuần: {formatMoney(bundle.netPrice, bundle.currency)}</strong></div>
                    <p className={styles.muted}>{bundlePriceProvenanceLabel(bundle)}</p>
                  </td>
                  <td>{formatBundleVoucherSummary(bundle)}</td>
                  <td>
                    <div>Đã bán/giữ: {quota.soldOrHeldCount} / {quota.maxSaleQuantity}</div>
                    <div>Còn lại: <strong>{quota.quotaRemaining}</strong></div>
                    {quota.hasSoldOrHeldRights && (
                      <p className={styles.muted}>Đang khóa chỉnh sửa thành phần & điều kiện ưu đãi để bảo vệ các đơn đã bán/giữ chỗ.</p>
                    )}
                  </td>
                  <td>
                    <Badge label={bundleStatusLabels[bundle.status]} tone={bundleStatusTones[bundle.status]} />
                    <p className={styles.muted}>Phiên bản thương mại {bundle.commercialRevision}</p>
                  </td>
                  {!readOnly && (
                    <td>
                      <Button tone="secondary" size="compact" disabled={Boolean(pendingMutation)} onClick={() => openEdit(bundle)}>
                        Chỉnh sửa
                      </Button>
                    </td>
                  )}
                </tr>
              )
            })}
          </DataTable>
        )}
      </div>

      {editor && !readOnly && (
        <Modal
          wide
          title={editor.existing ? `Chỉnh sửa gói ${editor.existing.packageCode}` : 'Tạo gói dịch vụ độc lập'}
          busy={busy}
          dirty={!pendingMutation}
          onClose={() => setEditor(null)}
          footer={
            <>
              <Button tone="secondary" disabled={busy} data-overlay-dismiss onClick={() => setEditor(null)}>Đóng</Button>
              {pendingMutation ? (
                <Button tone="secondary" disabled={busy} onClick={() => void reconcilePending(pendingMutation)}>
                  Đối chiếu lại (chỉ đọc)
                </Button>
              ) : (
                <Button type="submit" form={formId} busy={busy} disabled={busy || Boolean(staleConflict)}>
                  {editor.existing ? 'Lưu thay đổi' : 'Tạo gói dịch vụ'}
                </Button>
              )}
            </>
          }
        >
          <form id={formId} className={styles.form} noValidate onSubmit={submit}>
            {pendingMutation && (
              <Notice title="Đang chờ đối chiếu kết quả ghi (chỉ đọc)" tone="warning">
                <p>{pendingMutation.message}</p>
                <p className={styles.muted}>Các thao tác ghi bị khóa để tránh trùng lặp hoặc xung đột. Không tự gửi lại POST/PUT.</p>
              </Notice>
            )}

            {rightsLocked && editor.existing && (
              <Notice title="Bảo vệ quyền lợi đơn đã bán / đang giữ chỗ" tone="warning">
                <p>
                  Hiện có <strong>{editor.existing.soldOrHeldCount}</strong> gói đã bán hoặc đang giữ chỗ.
                  Vì máy chủ tải lại thành phần hiện tại của gói khi xác nhận đơn đang giữ chỗ, hệ thống tạm khóa thay đổi thành phần, số lượt, điều kiện ưu đãi và ngày bán.
                  Bạn chỉ có thể cập nhật tên/mô tả, tăng hạn mức bán (tối thiểu {editor.existing.soldOrHeldCount}) hoặc chuyển trạng thái sang <strong>Đã lưu trữ</strong> để ngừng mở bán mới.
                </p>
              </Notice>
            )}

            {submitError && <Notice title="Chưa lưu được gói dịch vụ" tone="error"><p>{submitError}</p></Notice>}

            {staleConflict && (
              <Notice title="Gói dịch vụ đã thay đổi trên máy chủ" tone="warning">
                <RecordFacts entries={[
                  ['Phiên bản thương mại mới nhất', String(staleConflict.commercialRevision)],
                  ['Trạng thái hiện hành', bundleStatusLabels[staleConflict.status]],
                  ['Đã bán / giữ chỗ hiện hành', `${staleConflict.soldOrHeldCount} / ${staleConflict.maxSaleQuantity}`],
                  ['Giá thuần hiện hành', formatMoney(staleConflict.netPrice, staleConflict.currency)],
                ]} />
                {staleDiffs.length > 0 && (
                  <div>
                    <p><strong>Khác biệt giữa bản nháp của bạn và dữ liệu máy chủ:</strong></p>
                    <ul>
                      {staleDiffs.map(d => (
                        <li key={d.field}><strong>{d.field}:</strong> Bản nháp [{d.yours}] ↔ Máy chủ [{d.server}]</li>
                      ))}
                    </ul>
                  </div>
                )}
                <p>Bản nháp của bạn vẫn được giữ. Chọn cách đối chiếu rõ ràng trước khi lưu lại (quyền lợi đơn đã bán/giữ chỗ sẽ được kiểm tra lại theo dữ liệu mới nhất).</p>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    onClick={() => {
                      setEditor({ existing: staleConflict, draft: bundleToDraft(staleConflict), expectedRevision: staleConflict.commercialRevision })
                      setStaleConflict(null)
                      setSubmitError('')
                      setFieldErrors({})
                    }}
                  >
                    Nạp lại hoàn toàn từ máy chủ
                  </Button>
                  <Button
                    type="button"
                    tone="secondary"
                    size="compact"
                    onClick={() => {
                      const nextErrors = validateBundleDraft(editor.draft, staleConflict)
                      setEditor(prev => (prev ? { ...prev, existing: staleConflict, expectedRevision: staleConflict.commercialRevision } : null))
                      setFieldErrors(nextErrors)
                      setStaleConflict(null)
                      setSubmitError('')
                    }}
                  >
                    Đối chiếu và áp dụng bản nháp lên phiên bản {staleConflict.commercialRevision}
                  </Button>
                </div>
              </Notice>
            )}

            <fieldset disabled={busy || Boolean(pendingMutation)} className={styles.formGrid}>
              <Field htmlFor={`${formId}-code`} label="Mã gói dịch vụ *" error={fieldErrors.packageCode}>
                <input
                  id={`${formId}-code`}
                  value={editor.draft.packageCode}
                  disabled={Boolean(editor.existing)}
                  maxLength={50}
                  onChange={e => updateDraft('packageCode', e.target.value)}
                />
              </Field>
              <Field htmlFor={`${formId}-name`} label="Tên gói dịch vụ *" error={fieldErrors.packageName}>
                <input
                  id={`${formId}-name`}
                  value={editor.draft.packageName}
                  maxLength={200}
                  onChange={e => updateDraft('packageName', e.target.value)}
                />
              </Field>
              <Field htmlFor={`${formId}-status`} label="Trạng thái mở bán *" hint="Trạng thái Đang mở bán yêu cầu giá bán chính thức đã được Điều hành duyệt và kiểm tra sức chứa chia sẻ.">
                <select
                  id={`${formId}-status`}
                  value={editor.draft.status}
                  onChange={e => updateDraft('status', e.target.value as BundleStatus)}
                >
                  <option value="INACTIVE">Nháp / Tạm ngừng</option>
                  <option value="ACTIVE">Đang mở bán</option>
                  <option value="ARCHIVED">Đã lưu trữ (ngừng bán mới)</option>
                </select>
              </Field>
              <Field htmlFor={`${formId}-quota`} label="Hạn mức bán tối đa *" error={fieldErrors.maxSaleQuantity}>
                <input
                  id={`${formId}-quota`}
                  inputMode="numeric"
                  value={editor.draft.maxSaleQuantity}
                  onChange={e => updateDraft('maxSaleQuantity', e.target.value)}
                />
              </Field>
              <Field htmlFor={`${formId}-start`} label="Ngày bắt đầu bán">
                <input id={`${formId}-start`} type="date" disabled={rightsLocked} value={editor.draft.startDate} onChange={e => updateDraft('startDate', e.target.value)} />
              </Field>
              <Field htmlFor={`${formId}-end`} label="Ngày kết thúc bán" error={fieldErrors.endDate}>
                <input id={`${formId}-end`} type="date" disabled={rightsLocked} value={editor.draft.endDate} onChange={e => updateDraft('endDate', e.target.value)} />
              </Field>
              <div className={styles.block}>
                <Field htmlFor={`${formId}-desc`} label="Mô tả gói">
                  <textarea id={`${formId}-desc`} rows={2} maxLength={2000} value={editor.draft.description} onChange={e => updateDraft('description', e.target.value)} />
                </Field>
              </div>

              {/* Components */}
              <div className={styles.block}>
                <h4>Thành phần gói (chỉ Dịch vụ & Hoạt động trên tàu)</h4>
                <p className={styles.muted}>
                  Mỗi dịch vụ chỉ xuất hiện một lần trong gói (không trùng dịch vụ khác khung giờ). Đơn vị tính được máy chủ tự đối chiếu theo biểu giá dịch vụ. Trạng thái hủy và khung vận hành của lịch dịch vụ do máy chủ xác minh khi lưu.
                </p>
                {fieldErrors.components && <Notice title="Thành phần chưa hợp lệ" tone="error"><p>{fieldErrors.components}</p></Notice>}
                {(servingWindows.error || activities.error) && (
                  <Notice title="Chưa tải đủ danh sách thành phần" tone="error">
                    <p>{(servingWindows.error ?? activities.error)?.message}</p>
                    <Button type="button" tone="secondary" size="compact" onClick={() => { servingWindows.retry(); activities.retry() }}>Thử lại</Button>
                  </Notice>
                )}
                {!rightsLocked && (
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                    <Field htmlFor={`${formId}-comp-kind`} label="Loại thành phần">
                      <select id={`${formId}-comp-kind`} value={pickerKind} onChange={e => { setPickerKind(e.target.value as BundleComponentKind); setPickerOccurrenceId('') }}>
                        <option value="SERVICE">Dịch vụ trên tàu</option>
                        <option value="ACTIVITY">Hoạt động trên tàu</option>
                      </select>
                    </Field>
                    <Field htmlFor={`${formId}-comp-item`} label={pickerKind === 'SERVICE' ? 'Chọn lịch dịch vụ' : 'Chọn hoạt động'}>
                      <select id={`${formId}-comp-item`} disabled={!activePickerFresh} value={pickerOccurrenceId} onChange={e => setPickerOccurrenceId(e.target.value)}>
                        <option value="">{activePickerFresh ? 'Chọn thành phần' : 'Đang tải danh sách…'}</option>
                        {pickerKind === 'SERVICE'
                          ? onboardServices.map(w => <option key={w.id} value={w.id}>{w.name}</option>)
                          : onboardActivities.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </select>
                    </Field>
                    <Field htmlFor={`${formId}-comp-qty`} label="Số lượt">
                      <input id={`${formId}-comp-qty`} inputMode="numeric" value={pickerQty} onChange={e => setPickerQty(e.target.value)} style={{ width: '80px' }} />
                    </Field>
                    <Button type="button" tone="secondary" size="compact" disabled={!pickerOccurrenceId || !activePickerFresh} onClick={addComponent}>
                      Thêm thành phần
                    </Button>
                  </div>
                )}
                {editor.draft.components.length > 0 && (
                  <ul>
                    {editor.draft.components.map(comp => {
                      const plannedUnits = plannedRequiredUnits(Number(comp.quantityLimit) || 0, Number(editor.draft.maxSaleQuantity) || 0)
                      return (
                        <li key={comp.key} style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '6px', flexWrap: 'wrap' }}>
                          <span>
                            {comp.kind === 'SERVICE' ? 'Dịch vụ' : 'Hoạt động'}: <strong>{comp.label}</strong> ({comp.quantityLimit} {comp.unitCode || 'theo đơn vị máy chủ'})
                            {plannedUnits > 0 ? ` · Dự kiến ${plannedUnits} lượt` : ''}
                          </span>
                          {!rightsLocked && (
                            <Button
                              type="button"
                              tone="text"
                              size="compact"
                              onClick={() => updateDraft('components', editor.draft.components.filter(c => c.key !== comp.key))}
                            >
                              Gỡ
                            </Button>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>

              {/* Voucher */}
              <div className={styles.block}>
                <h4>Ưu đãi / Voucher (chỉ giảm trên phần gói dịch vụ)</h4>
              </div>
              <Field htmlFor={`${formId}-vtype`} label="Loại ưu đãi">
                <select
                  id={`${formId}-vtype`}
                  disabled={rightsLocked}
                  value={editor.draft.voucherType}
                  onChange={e => updateDraft('voucherType', e.target.value as BundleVoucherType)}
                >
                  {(['NONE', 'PERCENT', 'FIXED'] as const).map(t => (
                    <option key={t} value={t}>{voucherTypeLabels[t]}</option>
                  ))}
                </select>
              </Field>
              {editor.draft.voucherType !== 'NONE' && (
                <>
                  <Field htmlFor={`${formId}-vval`} label={editor.draft.voucherType === 'PERCENT' ? 'Tỷ lệ giảm (%)' : 'Số tiền giảm (VND)'} error={fieldErrors.voucherValue}>
                    <input id={`${formId}-vval`} disabled={rightsLocked} inputMode="decimal" value={editor.draft.voucherValue} onChange={e => updateDraft('voucherValue', e.target.value)} />
                  </Field>
                  <Field htmlFor={`${formId}-vcode`} label="Mã ưu đãi (để trống = tự động áp dụng)" hint="Để trống để giảm giá tự động; nhập mã để yêu cầu khách nhập mã khi đặt.">
                    <input id={`${formId}-vcode`} disabled={rightsLocked} maxLength={50} value={editor.draft.voucherCode} onChange={e => updateDraft('voucherCode', e.target.value)} />
                  </Field>
                  <Field htmlFor={`${formId}-vmax`} label="Giảm tối đa (VND)" error={fieldErrors.voucherMaxDiscount}>
                    <input id={`${formId}-vmax`} disabled={rightsLocked} inputMode="numeric" value={editor.draft.voucherMaxDiscount} onChange={e => updateDraft('voucherMaxDiscount', e.target.value)} />
                  </Field>
                  <Field htmlFor={`${formId}-vfrom`} label="Hiệu lực từ (UTC)">
                    <input id={`${formId}-vfrom`} disabled={rightsLocked} type="datetime-local" value={editor.draft.voucherValidFrom} onChange={e => updateDraft('voucherValidFrom', e.target.value)} />
                  </Field>
                  <Field htmlFor={`${formId}-vto`} label="Hiệu lực đến (UTC)" error={fieldErrors.voucherValidTo}>
                    <input id={`${formId}-vto`} disabled={rightsLocked} type="datetime-local" value={editor.draft.voucherValidTo} onChange={e => updateDraft('voucherValidTo', e.target.value)} />
                  </Field>
                </>
              )}
            </fieldset>
          </form>
        </Modal>
      )}
    </Panel>
  )
}
