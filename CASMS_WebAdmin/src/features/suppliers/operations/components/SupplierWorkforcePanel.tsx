import { useSupplierReferenceOptions } from '../model/useSupplierReferenceOptions'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, Panel } from '@/shared/ui'
import controls from '@/shared/ui/Controls.module.css'
import { ApiError } from '@/shared/api/client'
import { supplierV3Api } from '../api/supplier-v3-api'
import {
  formatIsoDate,
  formatSupplierV3Error,
  hasWorkforceCapability,
  MEMBER_STATUS_LABELS,
  memberCredentialWarning,
  memberStatusTone,
  supplierPositionOptions, WORKFORCE_POSITION_LABELS,
  type SupplierClassificationDto,
  type SupplierMemberStatus,
  type SupplierWorkforceMemberDto,
} from '../model/supplier-v3'
import styles from './SupplierOperations.module.css'

export function SupplierWorkforcePanel({
  supplierId,
  classification,
  canUpdate,
  onChanged,
}: {
  supplierId: string
  classification: SupplierClassificationDto
  canUpdate: boolean
  onChanged?: () => Promise<void> | void
}) {
  const references = useSupplierReferenceOptions()
  const positions = supplierPositionOptions(references.data, classification.capabilities)
  const [statusFilter, setStatusFilter] = useState<SupplierMemberStatus | ''>('')
  const [reloadKey, setReloadKey] = useState(0)
  const queryKey = `${supplierId}|${statusFilter}|${reloadKey}`
  const [queryState, setQueryState] = useState<{
    key: string
    items: SupplierWorkforceMemberDto[]
    error: string | null
  }>({ key: '', items: [], error: null })

  const [createOpen, setCreateOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<SupplierWorkforceMemberDto | null>(null)

  const [draft, setDraft] = useState({
    memberCode: '',
    fullName: '',
    positionCode: '',
    credentialType: '',
    credentialReference: '',
    credentialValidUntil: '',
    status: 'PENDING' as SupplierMemberStatus,
    expectedRevision: 0,
  })

  const [busy, setBusy] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)
  const [panelSuccess, setPanelSuccess] = useState<string | null>(null)
  const inFlight = useRef(false)

  const hasCapability = hasWorkforceCapability(classification.capabilities)
  const supplierReadyForActive =
    classification.status === 'ACTIVE' && classification.verificationStatus === 'VERIFIED'

  useEffect(() => {
    const controller = new AbortController()
    void supplierV3Api
      .listWorkforce(supplierId, statusFilter, controller.signal)
      .then((rows) => {
        if (controller.signal.aborted) return
        setQueryState({ key: queryKey, items: rows, error: null })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setQueryState({
          key: queryKey,
          items: [],
          error: formatSupplierV3Error(err, 'Không thể tải danh sách nhân sự nhà cung cấp.'),
        })
      })
    return () => controller.abort()
  }, [supplierId, statusFilter, queryKey])

  const loading = queryState.key !== queryKey
  const members = queryState.items
  const error = loading ? null : queryState.error

  const openCreateModal = () => {
    setModalError(null)
    setDraft({
      memberCode: '',
      fullName: '',
      positionCode: '',
      credentialType: '',
      credentialReference: '',
      credentialValidUntil: '',
      status: 'PENDING',
      expectedRevision: 0,
    })
    setCreateOpen(true)
  }

  const openEditModal = (member: SupplierWorkforceMemberDto) => {
    setModalError(null)
    setDraft({
      memberCode: member.memberCode,
      fullName: member.fullName,
      positionCode: member.positionCode,
      credentialType: member.credentialType ?? '',
      credentialReference: member.credentialReference ?? '',
      credentialValidUntil: member.credentialValidUntil ?? '',
      status: member.status,
      expectedRevision: member.revision,
    })
    setEditTarget(member)
  }

  const validateCredentialFields = (): string | null => {
    const ref = draft.credentialReference.trim()
    const validUntil = draft.credentialValidUntil.trim()
    if ((ref && !validUntil) || (!ref && validUntil)) {
      return 'Khi khai báo chứng từ năng lực cần nhập đầy đủ cả mã tham chiếu và ngày hết hạn.'
    }
    if (!positions.includes(draft.positionCode)) return 'Chọn chức danh được máy chủ hỗ trợ cho năng lực nhà cung ứng.'
    if (draft.status === 'ACTIVE' && draft.positionCode.trim().toUpperCase() === 'CAPTAIN' && !ref) {
      return 'Chức danh CAPTAIN (Thuyền trưởng) bắt buộc có chứng từ năng lực còn hiệu lực khi chuyển sang Đang sử dụng.'
    }
    return null
  }

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault()
    if (!canUpdate || inFlight.current) return
    if (!draft.memberCode.trim() || !draft.fullName.trim() || !draft.positionCode.trim()) {
      setModalError('Vui lòng nhập đầy đủ mã nhân sự, họ tên và chức danh.')
      return
    }
    const credError = validateCredentialFields()
    if (credError) {
      setModalError(credError)
      return
    }

    setModalError(null)
    setPanelSuccess(null)
    setBusy(true)
    inFlight.current = true
    try {
      const created = await supplierV3Api.createWorkforceMember(supplierId, {
        memberCode: draft.memberCode.trim(),
        fullName: draft.fullName.trim(),
        positionCode: draft.positionCode.trim(),
        credentialType: draft.credentialType.trim() || null,
        credentialReference: draft.credentialReference.trim() || null,
        credentialValidUntil: draft.credentialValidUntil.trim() || null,
        status: 'PENDING',
        expectedRevision: 0,
      })
      const latest = await supplierV3Api.listWorkforce(supplierId, statusFilter)
      setQueryState({ key: queryKey, items: latest, error: null })
      await onChanged?.()
      setCreateOpen(false)
      setPanelSuccess(`Đã thêm nhân sự ${created.fullName} (${created.memberCode}) ở trạng thái Chờ kích hoạt.`)
    } catch (err: unknown) {
      setModalError(formatSupplierV3Error(err, 'Không thể thêm nhân sự vào danh sách.'))
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }

  const handleUpdate = async (event: FormEvent) => {
    event.preventDefault()
    if (!canUpdate || !editTarget || inFlight.current) return
    if (!positions.includes(draft.positionCode)) { setModalError('Chọn chức danh được máy chủ hỗ trợ cho năng lực nhà cung ứng.'); return }
    if (!draft.fullName.trim() || !draft.positionCode.trim()) {
      setModalError('Họ tên và chức danh không được để trống.')
      return
    }
    const credError = validateCredentialFields()
    if (credError) {
      setModalError(credError)
      return
    }

    setModalError(null)
    setPanelSuccess(null)
    setBusy(true)
    inFlight.current = true
    try {
      const updated = await supplierV3Api.updateWorkforceMember(supplierId, editTarget.memberId, {
        memberCode: editTarget.memberCode,
        fullName: draft.fullName.trim(),
        positionCode: draft.positionCode.trim(),
        credentialType: draft.credentialType.trim() || null,
        credentialReference: draft.credentialReference.trim() || null,
        credentialValidUntil: draft.credentialValidUntil.trim() || null,
        status: draft.status,
        expectedRevision: draft.expectedRevision,
      })
      const latest = await supplierV3Api.listWorkforce(supplierId, statusFilter)
      setQueryState({ key: queryKey, items: latest, error: null })
      await onChanged?.()
      setEditTarget(null)
      setPanelSuccess(`Đã cập nhật hồ sơ nhân sự ${updated.fullName} (phiên bản rev.${updated.revision}).`)
    } catch (err: unknown) {
      const isStale = err instanceof ApiError && (err.code === 'STALE_REVISION' || err.status === 409)
      if (isStale) {
        try {
          const latest = await supplierV3Api.listWorkforce(supplierId, statusFilter)
          setQueryState({ key: queryKey, items: latest, error: null })
          const fresh = latest.find((m) => m.memberId === editTarget.memberId)
          if (fresh) {
            setEditTarget(fresh)
            setDraft((prev) => ({ ...prev, expectedRevision: fresh.revision }))
          }
        } catch {
          // Keep error visible
        }
      }
      setModalError(formatSupplierV3Error(err, 'Không thể cập nhật thông tin nhân sự.'))
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }

  return (
    <div className={styles.tabPanel}>
      <Panel
        title="Danh mục nhân sự nhà cung cấp bên ngoài"
        subtitle="Quản lý roster nhân sự theo đối tác. Danh sách này không tạo tài khoản đăng nhập CASMS và chỉ hiển thị trong không gian OPS có quyền."
      >
        {!hasCapability && (
          <div style={{ marginBottom: 'var(--space-3)' }}>
            <Notice tone="warning" title="Thiếu năng lực cung ứng nhân sự">
              Nhà cung cấp chưa có năng lực Cung ứng thuyền viên (CREW_SUPPLY) hoặc Cung ứng nhân sự buồng phòng
              (HOUSEKEEPING_CREW). Cần cập nhật ở tab Phân loại năng lực trước khi thêm hoặc kích hoạt nhân sự.
            </Notice>
          </div>
        )}

        {hasCapability && !supplierReadyForActive && (
          <div style={{ marginBottom: 'var(--space-3)' }}>
            <Notice tone="info" title="Chưa thể chuyển nhân sự sang Đang sử dụng">
              Bạn có thể khai báo nhân sự ở trạng thái Chờ kích hoạt. Để chuyển sang Đang sử dụng (ACTIVE), nhà cung cấp
              phải ở trạng thái Đang hoạt động và Đã xác minh.
            </Notice>
          </div>
        )}

        <div className={styles.toolbarCompact} style={{ marginBottom: 'var(--space-4)' }}>
          <div style={{ minWidth: '220px' }}>
            <Field htmlFor="workforce-status-filter" label="Lọc theo trạng thái">
              <select
                id="workforce-status-filter"
                className={controls.select}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as SupplierMemberStatus | '')}
              >
                <option value="">Tất cả trạng thái</option>
                <option value="PENDING">{MEMBER_STATUS_LABELS.PENDING}</option>
                <option value="ACTIVE">{MEMBER_STATUS_LABELS.ACTIVE}</option>
                <option value="INACTIVE">{MEMBER_STATUS_LABELS.INACTIVE}</option>
              </select>
            </Field>
          </div>

          <div className={styles.actionRow}>
            <Button tone="secondary" onClick={() => setReloadKey((k) => k + 1)} disabled={loading}>
              Tải lại roster
            </Button>
            {canUpdate && (
              <Button onClick={openCreateModal} disabled={!hasCapability}>
                Thêm nhân sự ngoài
              </Button>
            )}
          </div>
        </div>

        {panelSuccess && (
          <div style={{ marginBottom: 'var(--space-3)' }}>
            <Notice tone="success" title="Đã cập nhật roster nhân sự">
              {panelSuccess}
            </Notice>
          </div>
        )}

        {loading ? (
          <Loading label="Đang tải danh mục nhân sự nhà cung cấp…" />
        ) : error ? (
          <Notice tone="error" title="Không tải được danh sách nhân sự">
            <p>{error}</p>
            <Button tone="secondary" size="compact" onClick={() => setReloadKey((k) => k + 1)}>
              Thử lại
            </Button>
          </Notice>
        ) : members.length === 0 ? (
          <Empty title="Chưa có nhân sự nào trong roster">
            <p className={styles.subtext}>
              {statusFilter
                ? 'Không có nhân sự phù hợp với bộ lọc trạng thái đang chọn.'
                : 'Thêm nhân sự từ hồ sơ năng lực đối tác để quản lý chứng từ và trạng thái sẵn sàng.'}
            </p>
          </Empty>
        ) : (
          <DataTable
            label="Danh sách nhân sự nhà cung cấp bên ngoài"
            headers={[
              'Mã nhân sự',
              'Họ tên',
              'Chức danh',
              'Chứng từ & thời hạn',
              'Trạng thái',
              'Revision',
              'Cảnh báo',
              '',
            ]}
            numericColumns={[5]}
          >
            {members.map((member) => {
              const warning = memberCredentialWarning(member)
              return (
                <tr key={member.memberId}>
                  <td className={styles.mono}>{member.memberCode}</td>
                  <td>
                    <strong>{member.fullName}</strong>
                  </td>
                  <td>{WORKFORCE_POSITION_LABELS[member.positionCode]??'Chức danh chưa xác định'}</td>
                  <td>
                    {member.credentialReference || member.credentialType ? (
                      <div className={styles.nameCell}>
                        {member.credentialType && (
                          <span className={styles.subtext}>{member.credentialType}</span>
                        )}
                        {member.credentialReference && (
                          <span className={styles.mono}>{member.credentialReference}</span>
                        )}
                        <span className={styles.subtext}>
                          Hiệu lực đến: {formatIsoDate(member.credentialValidUntil)}
                        </span>
                      </div>
                    ) : (
                      <span className={styles.subtext}>Chưa khai báo chứng từ</span>
                    )}
                  </td>
                  <td>
                    <Badge
                      label={MEMBER_STATUS_LABELS[member.status]}
                      tone={memberStatusTone(member.status)}
                    />
                  </td>
                  <td className={styles.numeric}>v{member.revision}</td>
                  <td>
                    {warning ? (
                      <span className={styles.warningText}>{warning}</span>
                    ) : (
                      <span className={styles.subtext}>Đầy đủ</span>
                    )}
                  </td>
                  <td>
                    {canUpdate && (
                      <Button tone="secondary" size="compact" onClick={() => openEditModal(member)}>
                        Cập nhật
                      </Button>
                    )}
                  </td>
                </tr>
              )
            })}
          </DataTable>
        )}
      </Panel>

      {/* Modal: Thêm nhân sự mới */}
      {createOpen && (
      <Modal
        title="Thêm nhân sự nhà cung cấp bên ngoài"
        busy={busy}
        onClose={() => !busy && setCreateOpen(false)}
      >
        <form onSubmit={handleCreate} className={styles.modalBody}>
          <Notice tone="info" title="Trạng thái khởi tạo">
            Nhân sự mới được tạo ở trạng thái Chờ kích hoạt (PENDING) và không tạo tài khoản đăng nhập CASMS.
          </Notice>
          {modalError && (
            <Notice tone="error" title="Không thể thêm nhân sự">
              {modalError}
            </Notice>
          )}
          <div className={styles.formGrid}>
            <Field htmlFor="wf-create-code" label="Mã nhân sự *" hint="Duy nhất theo nhà cung cấp, không đổi sau khi tạo">
              <input
                id="wf-create-code"
                className={controls.input}
                maxLength={80}
                value={draft.memberCode}
                onChange={(e) => setDraft((d) => ({ ...d, memberCode: e.target.value }))}
                required
              />
            </Field>
            <Field htmlFor="wf-create-name" label="Họ và tên *">
              <input
                id="wf-create-name"
                className={controls.input}
                maxLength={180}
                value={draft.fullName}
                onChange={(e) => setDraft((d) => ({ ...d, fullName: e.target.value }))}
                required
              />
            </Field>
            <Field htmlFor="wf-create-pos" label="Chức danh *" hint="Chọn chức danh phù hợp với năng lực nhà cung ứng.">
              <select id="wf-create-pos" className={controls.select} value={draft.positionCode} onChange={e => setDraft(d => ({ ...d, positionCode: e.target.value }))} required>
                <option value="">Chọn chức danh</option>
                {positions.map(code => <option key={code} value={code}>{WORKFORCE_POSITION_LABELS[code] ?? code}</option>)}
                {draft.positionCode && !positions.includes(draft.positionCode) && <option value={draft.positionCode}>{draft.positionCode} — giá trị cũ chưa được hỗ trợ</option>}
              </select>
              {references.error && <span role="alert">{references.error}</span>}
            </Field>
            <Field htmlFor="wf-create-cred-type" label="Loại chứng chỉ" hint="Mã loại chứng chỉ theo định biên (nếu có)">
              <input
                id="wf-create-cred-type"
                className={controls.input}
                maxLength={80}
                value={draft.credentialType}
                onChange={(e) => setDraft((d) => ({ ...d, credentialType: e.target.value }))}
              />
            </Field>
            <div />
            <Field htmlFor="wf-create-cred-ref" label="Số / tham chiếu chứng từ (tùy chọn)">
              <input
                id="wf-create-cred-ref"
                className={controls.input}
                maxLength={2000}
                value={draft.credentialReference}
                onChange={(e) => setDraft((d) => ({ ...d, credentialReference: e.target.value }))}
              />
            </Field>
            <Field htmlFor="wf-create-cred-date" label="Ngày hết hạn chứng từ" hint="Bắt buộc nếu có tham chiếu chứng từ">
              <input
                id="wf-create-cred-date"
                type="date"
                className={controls.input}
                value={draft.credentialValidUntil}
                onChange={(e) => setDraft((d) => ({ ...d, credentialValidUntil: e.target.value }))}
              />
            </Field>
          </div>
          <div className={styles.actionRowEnd}>
            <Button tone="secondary" data-overlay-dismiss onClick={() => setCreateOpen(false)} disabled={busy}>
              Hủy
            </Button>
            <Button type="submit" busy={busy}>
              Lưu nhân sự mới
            </Button>
          </div>
        </form>
      </Modal>
      )}

      {/* Modal: Cập nhật nhân sự */}
      {editTarget && (
      <Modal
        title={`Cập nhật nhân sự ${editTarget.memberCode}`}
        busy={busy}
        onClose={() => !busy && setEditTarget(null)}
      >
        <form onSubmit={handleUpdate} className={styles.modalBody}>
          {modalError && (
            <Notice tone="error" title="Không thể cập nhật nhân sự">
              {modalError}
            </Notice>
          )}
          <div className={styles.formGrid}>
            <Field htmlFor="wf-edit-code" label="Mã nhân sự" hint="Cố định sau khi tạo">
              <input id="wf-edit-code" className={controls.input} value={draft.memberCode} readOnly aria-readonly="true" />
            </Field>
            <Field htmlFor="wf-edit-rev" label="Phiên bản đồng bộ (expectedRevision)">
              <input
                id="wf-edit-rev"
                className={controls.input}
                value={String(draft.expectedRevision)}
                readOnly
                aria-readonly="true"
              />
            </Field>
            <Field htmlFor="wf-edit-name" label="Họ và tên *">
              <input
                id="wf-edit-name"
                className={controls.input}
                maxLength={180}
                value={draft.fullName}
                onChange={(e) => setDraft((d) => ({ ...d, fullName: e.target.value }))}
                required
              />
            </Field>
            <Field htmlFor="wf-edit-pos" label="Chức danh *">
              <select id="wf-edit-pos" className={controls.select} value={draft.positionCode} onChange={e => setDraft(d => ({ ...d, positionCode: e.target.value }))} required>
                <option value="">Chọn chức danh</option>
                {positions.map(code => <option key={code} value={code}>{WORKFORCE_POSITION_LABELS[code] ?? code}</option>)}
                {draft.positionCode && !positions.includes(draft.positionCode) && <option value={draft.positionCode}>{draft.positionCode} — giá trị cũ chưa được hỗ trợ</option>}
              </select>
              {references.error && <span role="alert">{references.error}</span>}
            </Field>
            <Field htmlFor="wf-edit-status" label="Trạng thái sử dụng *">
              <select
                id="wf-edit-status"
                className={controls.select}
                value={draft.status}
                onChange={(e) => setDraft((d) => ({ ...d, status: e.target.value as SupplierMemberStatus }))}
              >
                <option value="PENDING">{MEMBER_STATUS_LABELS.PENDING}</option>
                <option value="ACTIVE">{MEMBER_STATUS_LABELS.ACTIVE}</option>
                <option value="INACTIVE">{MEMBER_STATUS_LABELS.INACTIVE}</option>
              </select>
            </Field>
            <Field htmlFor="wf-edit-cred-type" label="Loại chứng chỉ">
              <input
                id="wf-edit-cred-type"
                className={controls.input}
                maxLength={80}
                value={draft.credentialType}
                onChange={(e) => setDraft((d) => ({ ...d, credentialType: e.target.value }))}
              />
            </Field>
            <Field htmlFor="wf-edit-cred-ref" label="Số / tham chiếu chứng từ">
              <input
                id="wf-edit-cred-ref"
                className={controls.input}
                maxLength={2000}
                value={draft.credentialReference}
                onChange={(e) => setDraft((d) => ({ ...d, credentialReference: e.target.value }))}
              />
            </Field>
            <Field htmlFor="wf-edit-cred-date" label="Ngày hết hạn chứng từ">
              <input
                id="wf-edit-cred-date"
                type="date"
                className={controls.input}
                value={draft.credentialValidUntil}
                onChange={(e) => setDraft((d) => ({ ...d, credentialValidUntil: e.target.value }))}
              />
            </Field>
          </div>
          <div className={styles.actionRowEnd}>
            <Button tone="secondary" data-overlay-dismiss onClick={() => setEditTarget(null)} disabled={busy}>
              Đóng
            </Button>
            <Button type="submit" busy={busy}>
              Lưu thay đổi
            </Button>
          </div>
        </form>
      </Modal>
      )}
    </div>
  )
}
